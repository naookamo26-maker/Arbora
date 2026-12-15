/* ---------- 風（骨）：幹と主枝を骨で大きくゆっくり揺らす ----------
   風の揺れは2段に分ける。
   - 骨（ここ）：幹と主枝クラスだけに骨を入れ、CPU で毎フレーム骨を回す。大きく、ゆっくり揺れる。
     骨の数は全部で WIND_MAX_BONES 本まで（スマホでも軽い）。骨は THREE.Bone の親子構造で、
     glb 書き出しでもそのまま skin（JOINTS_0 / WEIGHTS_0）として出せる。
   - 頂点シェーダー（080-wind.js）：細い枝と葉を、骨の動きの上に細かく速くそよがせる。
   枝メッシュは THREE.SkinnedMesh（頂点ごとに最大2本の骨を混ぜる）。
   葉は InstancedMesh のままなので、葉ごとに1本の骨の番号を持たせ、シェーダーで骨の行列を読む。 */
const WIND_MAX_BONES = 48, WIND_MAX_LIMBS = 12;

// 木の形から骨の配置を決める（THREE のオブジェクトは作らない。書き出しでも同じ配置から骨を作り直す）
function windRigOf(T){
  const { n, px, py, pz, par, cont, rad } = T;
  const R0 = rad[0];
  const chains = [];                // 骨の通る枝：{ start, nodes, Q(折れ線), A(累積長), L, bones[], pb(ぶら下がる骨) }
  const chainOf = new Map();        // 枝の始点の節 → chains の番号
  const bones = [{ p: [px[0], 0, pz[0]], parent: -1, kind: 'root', name: 'root' }];
  const mkChain = (s, kind) => {
    const nodes = []; for (let k = s; k >= 0; k = cont[k]) nodes.push(k);
    const Q = [], q = par[s];
    if (q >= 0) Q.push([px[q], py[q], pz[q]]);   // 枝メッシュと同じく、親の節から始める
    for (const k of nodes) Q.push([px[k], py[k], pz[k]]);
    const A = [0]; for (let i = 1; i < Q.length; i++) A.push(A[i - 1] + Math.hypot(Q[i][0] - Q[i-1][0], Q[i][1] - Q[i-1][1], Q[i][2] - Q[i-1][2]));
    const c = { start: s, kind, nodes, Q, A, L: A[A.length - 1], bones: [], pb: 0, rad: rad[s] };
    chainOf.set(s, chains.length); chains.push(c); return c;
  };
  const at = (c, a) => {               // 枝に沿った長さ a の位置
    let i = 1; while (i < c.A.length - 1 && c.A[i] < a) i++;
    const a0 = c.A[i - 1], a1 = c.A[i], t = a1 > a0 ? Math.min(1, Math.max(0, (a - a0) / (a1 - a0))) : 0;
    return [0, 1, 2].map(k => c.Q[i - 1][k] + (c.Q[i][k] - c.Q[i - 1][k]) * t);
  };
  const addBones = (c, nb, parentBone, tag) => {
    c.pb = parentBone; c.nb = nb;
    let pbi = parentBone;
    for (let k = 0; k < nb; k++) {
      const a = c.L * k / nb, p = at(c, a), e = at(c, c.L * (k + 1) / nb);
      const d = [e[0] - p[0], e[1] - p[1], e[2] - p[2]], dl = Math.hypot(...d) || 1;
      bones.push({ p, parent: pbi, kind: c.kind, chain: chains.indexOf(c), k, nb, len: dl, dir: d.map(v => v / dl), name: tag + '_' + k });
      pbi = bones.length - 1; c.bones.push(pbi);
    }
  };
  // 幹（太い子をたどる筋）。長さに応じて2〜5本
  const trunk = mkChain(0, 'trunk');
  addBones(trunk, Math.min(5, Math.max(2, Math.ceil(trunk.L / 5))), 0, 'trunk');
  const onTrunk = new Uint8Array(n); for (const k of trunk.nodes) onTrunk[k] = 1;
  // 主枝：幹から直接出る枝のうち太いものから順に。細すぎる枝には骨を入れない（頂点シェーダーに任せる）
  const cand = [];
  for (let s = 1; s < n; s++) if (onTrunk[par[s]] && cont[par[s]] !== s && rad[s] >= Math.max(0.025, R0 * 0.16)) cand.push(s);
  cand.sort((a, b) => rad[b] - rad[a]);
  for (const s of cand.slice(0, WIND_MAX_LIMBS)) {
    const c = mkChain(s, 'limb'), nb = Math.min(3, Math.max(1, Math.ceil(c.L / 4)));
    if (bones.length + nb > WIND_MAX_BONES) { chainOf.delete(s); chains.pop(); break; }
    // ぶら下がる骨：幹のうち、付け根を含む区間の骨
    const ai = trunk.nodes.indexOf(par[s]), arc = trunk.A[ai + (trunk.Q.length - trunk.nodes.length)];
    const tb = trunk.bones[Math.min(trunk.nb - 1, Math.floor(arc / trunk.L * trunk.nb))];
    addBones(c, nb, tb, 'limb' + (chains.length - 1));
  }
  // 骨の重み：骨の区間の中央では1本、継ぎ目に近づくほど隣の骨と半々に混ぜる（継ぎ目で折れない）
  const skinAt = (ci, a) => {
    const c = chains[ci], u = Math.min(c.nb - 1e-6, Math.max(0, a / c.L * c.nb)), k = Math.floor(u), t = u - k;
    if (t < 0.5) return [c.bones[k], k > 0 ? c.bones[k - 1] : c.pb, 0.5 - t];
    if (k < c.nb - 1) return [c.bones[k], c.bones[k + 1], t - 0.5];
    return [c.bones[k], c.bones[k], 0];
  };
  // 節ごとの骨：骨の通る枝の上ではその位置の重み、それ以外の細い枝は、付け根（骨の通る枝との接点）の重みをそのまま使う
  const nA = new Uint8Array(n), nB = new Uint8Array(n), nW = new Float32Array(n), on = new Uint8Array(n);
  for (const [ci, c] of chains.entries()) {
    const off = c.Q.length - c.nodes.length;
    c.nodes.forEach((k, i) => { const [a, b, w] = skinAt(ci, c.A[i + off]); nA[k] = a; nB[k] = b; nW[k] = w; on[k] = 1; });
  }
  for (let i = 1; i < n; i++) if (!on[i]) { const q = par[i]; nA[i] = nA[q]; nB[i] = nB[q]; nW[i] = nW[q]; }   // 親は子より番号が小さい
  // 揺れ方：骨の通る枝ごとに位相と固有の速さを決める（長い枝ほどゆっくり）
  const R = rng(((T.px.length * 7919) ^ 0x5bd1) >>> 0);
  //    位相は枝の場所で決める（風下へ流れる波。隣り合う主枝はほぼ同じ向きに揺れる）。乱数は ±0.5 rad だけ足す
  for (const c of chains) { c.ph = (R() - 0.5); c.ph2 = R() * Math.PI * 2; c.ctr = [0, 1, 2].map(k => c.Q.reduce((a, q) => a + q[k], 0) / c.Q.length); c.w = c.kind === 'trunk' ? 0.9 : Math.min(1.5, Math.max(1.0, 1.25 * Math.sqrt(6 / Math.max(1, c.L)))); c.flex = c.kind === 'trunk' ? 1 : Math.min(1.6, Math.max(0.6, 0.3 * R0 / Math.max(1e-3, c.rad))); }
  // 枝メッシュの1つの輪（枝 s 上の点）の骨。骨の通る枝なら折れ線に投影した位置、そうでなければ付け根の節の骨
  const ringSkin = (s, x, y, z, hint) => {
    const ci = chainOf.get(s);
    if (ci === undefined) { const q = par[s] >= 0 ? par[s] : s; return [nA[q], nB[q], nW[q], 0]; }
    const c = chains[ci]; let best = Infinity, ba = 0, bi = hint || 1;
    for (let i = Math.max(1, (hint || 1) - 1); i < c.Q.length; i++) {
      const p = c.Q[i - 1], e = c.Q[i], dx = e[0] - p[0], dy = e[1] - p[1], dz = e[2] - p[2], l2 = dx * dx + dy * dy + dz * dz || 1;
      const t = Math.min(1, Math.max(0, ((x - p[0]) * dx + (y - p[1]) * dy + (z - p[2]) * dz) / l2));
      const d = (p[0] + dx * t - x) ** 2 + (p[1] + dy * t - y) ** 2 + (p[2] + dz * t - z) ** 2;
      if (d < best - 1e-9) { best = d; ba = c.A[i - 1] + (c.A[i] - c.A[i - 1]) * t; bi = i; }
      else if (d > best * 4 + 1) break;   // 離れていく一方になったら打ち切る
    }
    const [a, b, w] = skinAt(ci, ba); return [a, b, w, bi];
  };
  // 葉は骨1本で足りる（継ぎ目付近でも、骨の付け根に近いので位置の差はごく小さい）
  const leafBone = node => nW[node] > 0.5 ? nB[node] : nA[node];
  return { bones, chains, chainOf, ringSkin, leafBone, isBoneChain: s => chainOf.has(s) };
}

// 配置から THREE.Bone の親子を作る。位置は親からの相対（glTF でもそのまま使える）
function windSkeletonOf(rig){
  const B = rig.bones.map(b => { const o = new THREE.Bone(); o.name = b.name; return o; });
  rig.bones.forEach((b, i) => {
    const pp = b.parent >= 0 ? rig.bones[b.parent].p : [0, 0, 0];
    B[i].position.set(b.p[0] - pp[0], b.p[1] - pp[1], b.p[2] - pp[2]);
    if (b.parent >= 0) B[b.parent].add(B[i]);
  });
  B[0].updateMatrixWorld(true);
  return { root: B[0], bones: B, skeleton: new THREE.Skeleton(B) };
}

// 枝メッシュを SkinnedMesh にして骨をつなぐ。葉のシェーダーにも同じ骨のテクスチャを渡す
let windSk = null, windHelper = null;
function windAttach(mesh, rig){
  if (windSk) { windSk.skeleton.dispose(); windSk = null; }
  if (windHelper) { scene.remove(windHelper); windHelper.traverse(o => { if (o.geometry) { o.geometry.dispose(); o.material.dispose(); } }); windHelper = null; }
  windSk = windSkeletonOf(rig);
  mesh.add(windSk.root); mesh.updateMatrixWorld(true);
  mesh.bind(windSk.skeleton);
  windSk.skeleton.computeBoneTexture();
  U.uBones.value = windSk.skeleton.boneTexture;
  windSk.rig = rig;
  windHelper = windBoneView(rig); windHelper.visible = !!P.showBones;
  scene.add(windHelper);
  windShowBones();
}

/* 骨の表示：骨を線（幹は赤、主枝は黄）、継ぎ目を点で、葉や枝に隠れないよう手前に描く。
   SkeletonHelper は線が細く色も1色で、樹冠の中では見分けにくかったので自前で描く */
function windBoneView(rig){
  const nb = rig.bones.length, col = new Float32Array(nb * 6), pc = new Float32Array(nb * 3);
  const C = { root: [1, 1, 1], trunk: [1, 0.25, 0.2], limb: [1, 0.85, 0.1] };
  rig.bones.forEach((b, i) => { const c = C[b.kind]; col.set(c, i * 6); col.set(c, i * 6 + 3); pc.set(c, i * 3); });
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nb * 6), 3)); lg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nb * 3), 3)); pg.setAttribute('color', new THREE.BufferAttribute(pc, 3));
  const opt = { vertexColors: true, depthTest: false, depthWrite: false, transparent: true };
  const L = new THREE.LineSegments(lg, new THREE.LineBasicMaterial(opt)), Pn = new THREE.Points(pg, new THREE.PointsMaterial({ ...opt, size: 7, sizeAttenuation: false }));
  const G = new THREE.Group(); G.add(L, Pn); G.renderOrder = L.renderOrder = Pn.renderOrder = 10;
  L.frustumCulled = Pn.frustumCulled = false;
  G.userData = { L, Pn };
  return G;
}
// 骨の今の位置（揺れたあと）で、表示の線と点を描き直す。骨の終点は、次の継ぎ目（最後の骨は枝先）
function windShowBones(){
  if (!windHelper || !windHelper.visible || !windSk) return;
  const { rig, bones } = windSk, { L, Pn } = windHelper.userData, lp = L.geometry.attributes.position, pp = Pn.geometry.attributes.position;
  const w = new THREE.Vector3(), e = new THREE.Vector3();
  windSk.root.updateMatrixWorld(true);
  rig.bones.forEach((b, i) => {
    w.setFromMatrixPosition(bones[i].matrixWorld); pp.setXYZ(i, w.x, w.y, w.z);
    if (b.kind === 'root') { lp.setXYZ(i * 2, w.x, w.y, w.z); lp.setXYZ(i * 2 + 1, w.x, w.y, w.z); return; }
    // 終点：骨の局所座標で、静止時の向き×長さの点
    e.set(b.dir[0] * b.len, b.dir[1] * b.len, b.dir[2] * b.len);
    const r = new THREE.Vector3().setFromMatrixPosition(bones[i].matrixWorld);
    e.applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(bones[i].matrixWorld)).add(r);
    lp.setXYZ(i * 2, w.x, w.y, w.z); lp.setXYZ(i * 2 + 1, e.x, e.y, e.z);
  });
  lp.needsUpdate = pp.needsUpdate = true;
}

// 毎フレーム：骨を回す。回転は「世界の軸まわりの小さな回転」を親の向きで割って、骨の局所回転にする
const _wq = new THREE.Quaternion(), _wi = new THREE.Quaternion(), _wv = new THREE.Vector3(), _wa = new THREE.Vector3(), _wc1 = new THREE.Vector3(), _wc2 = new THREE.Vector3(), _wY = new THREE.Vector3(0, 1, 0), _wp = [];
function windUpdate(t){
  if (!windSk) return;
  windShowBones();
  const { rig, bones } = windSk, on = P.windOn && P.wind > 0 && !still;
  if (!on) { if (!windSk.rest) { for (const b of bones) b.quaternion.identity(); windSk.rest = true; } return; }
  windSk.rest = false;
  const D = U.uDir.value, s = P.wind * (0.5 + 0.5 * P.wind);   // 風の力は風速の2乗に近い増え方（強さ 0.5 で 0.375、1 で 1、2 で 3）
  const ax = _wa, Y = _wY;
  for (let i = 0; i < bones.length; i++) {
    const b = rig.bones[i], o = bones[i];
    const Wp = i ? _wp[b.parent] : null;
    if (b.kind === 'root') { o.quaternion.identity(); _wp[i] = (_wp[i] || new THREE.Quaternion()).identity(); continue; }
    const c = rig.chains[b.chain], xw = c.ctr[0] * D.x + c.ctr[2] * D.z, w = c.w;
    const gust = windGustJS(t - xw / 7);                    // シェーダーと同じ突風（風下へ流れる）
    const ph = c.ph - 0.35 * xw - 0.3 * b.k;                // 風下ほど遅れて揺れる。先の骨ほど少し遅れる
    let rx, ry, rz;
    if (b.kind === 'trunk') {
      // 幹：風下へ押されて傾き、その位置を中心にゆっくり揺れ戻る。上の骨ほど少し遅れて動く
      const a = 0.016 * s * P.trunkSway * gust * (0.6 + 0.3 * Math.sin(t * w + ph) + 0.1 * Math.sin(t * w * 2.3 + c.ph2));
      const sd = 0.016 * s * P.trunkSway * gust * 0.12 * Math.sin(t * w + ph - 1.6);   // 横揺れは同じ速さで少しずらすだけ（違う速さにすると円を描いてねじれて見える）
      ax.set(Y.y * D.z - Y.z * D.y, Y.z * D.x - Y.x * D.z, Y.x * D.y - Y.y * D.x).normalize();   // Y×D：上向きを風下へ倒す軸
      rx = ax.x * a + D.x * sd; ry = ax.y * a + D.y * sd; rz = ax.z * a + D.z * sd;
    } else {
      // 主枝：枝の向きと風向きに直交する軸で風下へしなり、上下にもゆっくり弾む。細い主枝ほどよく動く
      const d = _wv.set(b.dir[0], b.dir[1], b.dir[2]);
      const f = 0.017 * s * P.limbSway * c.flex * gust;
      const a = f * (0.5 + 0.4 * Math.sin(t * w + ph) + 0.1 * Math.sin(t * w * 2.1 + c.ph2));
      const v = f * 0.25 * Math.sin(t * w + ph - 1.2);      // 上下の弾みも同じ速さ（別の速さだと楕円を描いてねじれて見える）
      const c1 = _wc1.crossVectors(d, D), c2 = _wc2.crossVectors(d, Y);
      if (c2.lengthSq() > 1e-6) c2.normalize();
      rx = c1.x * a + c2.x * v; ry = c1.y * a + c2.y * v; rz = c1.z * a + c2.z * v;
    }
    // 回転ベクトル（軸×角度）→ 四元数。親の世界の向き Wp で局所へ直す：q = Wp⁻¹ R Wp
    const ang = Math.hypot(rx, ry, rz);
    if (ang > 1e-9) _wq.setFromAxisAngle(ax.set(rx / ang, ry / ang, rz / ang), ang); else _wq.identity();
    o.quaternion.copy(_wi.copy(Wp).invert()).multiply(_wq).multiply(Wp);
    _wp[i] = (_wp[i] || new THREE.Quaternion()).copy(Wp).multiply(o.quaternion);
  }
}
