/* ---------- 葉・花の描画と細かさの切り替え ----------
   葉のデータは leaves（画面には出さない）にまとめて持ち、描画は樹冠を格子で区切った「区画」ごとの InstancedMesh で行う。
   区画ごとに、葉1枚（花1輪）が画面で何画素に見えるかで細かさ（110 の5段階）を選ぶ。画面に入らない区画は描かれない。
   5段階の頂点は1つのバッファに続けて入っているので、切り替えは描く範囲（drawRange）を変えるだけで済む。
   ・影には常に中景の形を使う（近づいても影の形が変わらず、影の描画も軽い）
   ・画面に入る三角形の合計が予算を超えるときは、遠い側から1段粗くする。スマホ（Pixel など）のGPUは
     1フレームに描ける三角形の量に限りがあり、超えると頂点が飛んで壊れるため */
let trunk = null, leaves = null, tree = null, lastTime = 0;
let leafChunks = [];
const leafView = { level: -1 };   // -1：距離で自動。0〜4：その段に固定（LOD の確認。136-lod-view.js）
const LOD_PX = [16, 9, 3, 0.9];   // 葉・花がこの画素数より大きく見えるときに 0・1・2・3 段目を使う
const LOD_SHADOW = 2;
let leafShadow = LOD_SHADOW;           // 影に使う段。高品質の静止画（176）だけが変える
const setLeafShadow = level => { leafShadow = level; };
const CHUNK_MAX = 600;            // 1区画に入れる小枝の数の上限
const CLOSE_SHARE = 0.35;         // 三角形の予算のうち、手元の小枝（0段目）に使ってよい割合
const lodBudget = () => isMobile() ? 0.9e6 : 1.4e6;
// 葉の配置 pack（087 の packLeaves）を区画に分ける。戻り値は、区画の順に並べた葉の番号と、区画ごとの [始まり, 数]
function groupLeaves({ m, count }, width){
  const cell = Math.max(1.6, width / 7), cells = new Map(), order = new Int32Array(count), ranges = []; let o = 0;
  for (let i = 0; i < count; i++) {
    const k = Math.floor(m[i*16+12] / cell) + ',' + Math.floor(m[i*16+13] / cell) + ',' + Math.floor(m[i*16+14] / cell), list = cells.get(k);
    if (list) list.push(i); else cells.set(k, [i]);
  }
  // 数の多い区画は長い辺の真ん中で分ける
  const put = list => {
    if (list.length > CHUNK_MAX) {
      const size = [12, 13, 14].map(a => { let lo = Infinity, hi = -Infinity; for (const i of list) { const v = m[i*16+a]; if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo; });
      const a = 12 + size.indexOf(Math.max(...size)), half = list.length >> 1;
      list.sort((p, q) => m[p*16+a] - m[q*16+a]);
      put(list.slice(0, half)); put(list.slice(half)); return;
    }
    order.set(list, o); ranges.push([o, list.length]); o += list.length;
  };
  for (const list of cells.values()) put(list);
  return { order, ranges };
}
// 葉・花のデータ（InstancedMesh。画面には出さない）を作る。配置 pack を区画の順に並べ替え、小枝ごとの値を付ける。
// 色と遮蔽はあとで入れる。枝先のそよぎ（aA・aB）は幹のメッシュと一緒に決まるので、0 にしておき swayLeaves で入れる
async function makeLeaves(T, pack, order){
  const lc = pack.count, g = speciesLeafGeo().clone(), R = rng(P.seed * 7 + 1);
  const A = new Float32Array(lc * 3), B = new Float32Array(lc * 3), S = new Float32Array(lc * 2), O = new Float32Array(lc * 4), cid = new Int32Array(lc);
  const mesh = new THREE.InstancedMesh(g, leafMat, lc), M = mesh.instanceMatrix.array, nodes = new Int32Array(lc);
  for (let i = 0; i < lc; i++) {
    const s = order[i], node = pack.node[s];
    for (let c = 0; c < 16; c++) M[i*16+c] = pack.m[s*16+c];
    for (let c = 0; c < 3; c++) O[i*4+1+c] = pack.cn[s*3+c];
    nodes[i] = node;
    O[i*4] = 1; S[i*2] = T.rig.leafBone(node); S[i*2+1] = R() * Math.PI * 2; cid[i] = pack.cid[s];
    if (i % 2048 === 2047) await breathe();
  }
  g.setAttribute('aAO', new THREE.InstancedBufferAttribute(O, 4));   // x: 自己遮蔽（あとで焼き込む）、yzw: 房の法線
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(A, 3)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(B, 3));
  g.setAttribute('aSk', new THREE.InstancedBufferAttribute(S, 2));   // x: 骨の番号、y: そよぎの位相
  mesh.userData = { cid, nodes, unit: P.species === 'サクラ' && P.blossom ? BLOOM_UNIT : P.leafSize };
  mesh.castShadow = mesh.receiveShadow = true; mesh.customDepthMaterial = depthMat(true);
  return mesh;
}
// 幹のメッシュができたら、枝先のそよぎを入れる
function swayLeaves({ leaves, chunks }, T){
  const { aA, aB } = leaves.geometry.attributes, nodes = leaves.userData.nodes;
  for (let i = 0; i < nodes.length; i++) for (let c = 0; c < 3; c++) { aA.array[i*3+c] = T.swA[nodes[i]*3+c]; aB.array[i*3+c] = T.swB[nodes[i]*3+c]; }
  aA.needsUpdate = aB.needsUpdate = true;
  for (const m of chunks) for (const [k, all] of [['aA', aA], ['aB', aB]]) {
    const a = m.geometry.attributes[k];
    a.array.set(all.array.subarray(m.userData.off * 3, (m.userData.off + m.count) * 3)); a.needsUpdate = true;
  }
  closeKey = '';   // 手元の小枝も並べ直す
}
function clearLeafChunks(){ for (const m of leafChunks) { scene.remove(m); m.geometry.dispose(); m.dispose(); } leafChunks = [];
  if (closeUp) { scene.remove(closeUp); closeUp.geometry.dispose(); closeUp.dispose(); closeUp = null; }
  U.uNear.value = 0;
}
// 表示する区画と手元用のメッシュを作る。まだ画面には出さない（showLeaves が出す）
async function buildLeafChunks(leaves, ranges){
  const g = leaves.geometry, lods = g.userData.lods, attrs = Object.entries(g.attributes), chunks = [];
  for (const [o, c] of ranges) {
    const part = a => new THREE.InstancedBufferAttribute(a.array.slice(o * a.itemSize, (o + c) * a.itemSize), a.itemSize);
    const cg = new THREE.BufferGeometry();
    for (const [k, a] of attrs) cg.setAttribute(k, a.isInstancedBufferAttribute ? part(a) : a);
    const m = new THREE.InstancedMesh(cg, leaves.material, c);
    m.instanceMatrix = part(leaves.instanceMatrix); m.instanceColor = part(leaves.instanceColor);
    m.castShadow = m.receiveShadow = true; m.customDepthMaterial = leaves.customDepthMaterial;
    m.onBeforeShadow = () => { const l = lods[leafShadow]; cg.setDrawRange(l.start, l.count); };
    m.onAfterShadow = () => { const l = lods[m.userData.lod]; cg.setDrawRange(l.start, m.userData.skip ? 0 : l.count); };   // skip：影だけ落とす（176）
    m.userData = { off: o, lod: 3 }; m.onAfterShadow();
    m.computeBoundingSphere(); m.boundingSphere.radius += 0.6;   // 風で動く分の余裕
    chunks.push(m); await breathe();
  }
  // 手元の小枝用。区画ではなく1本ずつ選ぶので、上限の小さいスマホでも目の前の花や葉は一番細かい形になる
  const n = Math.min(leaves.count, Math.ceil(1.4e6 * CLOSE_SHARE / (lods[0].count / 3))), cg = new THREE.BufferGeometry();
  for (const [k, a] of attrs) cg.setAttribute(k, a.isInstancedBufferAttribute ? new THREE.InstancedBufferAttribute(new Float32Array(n * a.itemSize), a.itemSize) : a);
  cg.setDrawRange(lods[0].start, lods[0].count);
  const near = new THREE.InstancedMesh(cg, leaves.material, n);
  near.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
  near.count = 0; near.visible = false; near.frustumCulled = false; near.receiveShadow = true;   // 影は区画の側が落とす
  return { leaves, chunks, near };
}
// 前の木の葉を捨て、作っておいた葉（なければ null）を画面に出す
function showLeaves(made){
  if (held && made && made.leaves === leaves) {   // 先に出してある葉を、そのまま完成した木の葉にする
    disposeLeaves(held); held = null; earlyTree = null;
    return;
  }
  dropEarlyLeaves();
  clearLeafChunks();
  if (leaves) { leaves.geometry.dispose(); leaves.dispose(); }
  setLeaves(made);
}
function setLeaves(made){
  leaves = made?.leaves ?? null; lodScale = 1; closeKey = '';
  leafChunks = made?.chunks ?? []; closeUp = made?.near ?? null;
  U.uNear.value = 0;
  if (made) scene.add(...leafChunks, closeUp);
}
function disposeLeaves(made){
  if (made.leaves) for (const m of [made.leaves, ...made.chunks, made.near]) { scene.remove(m); m.geometry.dispose(); m.dispose(); }
}
/* 幹のメッシュを待つ間に、できた葉を先に出す。前の木の葉は held に控え、生成をやめたら戻す。
   簡易表示の木は揺れないので、骨は動かないもの（085 の restBones）を使う */
let held = null, earlyTree = null;
function previewLeaves(made, T){
  dropEarlyLeaves();
  held = { leaves, chunks: leafChunks, near: closeUp }; earlyTree = T;
  if (leaves) scene.remove(...leafChunks, closeUp);
  windRest(true); setLeaves(made);
}
function dropEarlyLeaves(){
  if (!held) return;
  const old = held, early = { leaves, chunks: leafChunks, near: closeUp };
  held = null; earlyTree = null;
  disposeLeaves(early); windRest(false); setLeaves(old.leaves ? old : null);
}
// 完成している木（tree）の葉。先に出した葉があるときも、書き出しは tree とそろったものを使う
const finishedLeaves = () => held ? held.leaves : leaves;
// 葉を画面に出すか：葉の表示を切っていない、造形で隠していない（130 の leavesVeiled）、かつ、木か先に出した葉が見えている
const syncLeavesShown = () => { const on = P.leaves && !leavesVeiled() && (!!held || !trunk || trunk.visible); for (const m of leafChunks) m.visible = on; if (closeUp && !on) closeUp.visible = false; };
let lodScale = 1, lodRaised = 0;   // 予算に合わせた細かさの倍率（1が本来）と、最後に細かくした時刻
const lodFrustum = new THREE.Frustum(), lodMatrix = new THREE.Matrix4();
let closeUp = null, closeKey = '';
const closeBall = new THREE.Sphere();
// 視点に近い小枝を近い順に選び、closeUp に0段目の形で並べる。区画の側は、同じ小枝をシェーダーで消す（uEye から uNear 以内）。
// far：花・葉が LOD_PX[0] 画素より大きく見える距離。戻り値は使った三角形の数
function updateCloseUp(far, budget){
  const g = leaves.geometry, tris = g.userData.lods[0].count / 3, max = Math.min(closeUp.instanceMatrix.count, Math.floor(budget * CLOSE_SHARE / tris));
  const E = leaves.instanceMatrix.array, eye = camera.position, near = [];
  if (leafView.level < 0 && leafChunks[0].visible) for (const m of leafChunks) {
    if (eye.distanceTo(m.boundingSphere.center) - m.boundingSphere.radius > far) continue;
    for (let i = m.userData.off, e = i + m.count; i < e; i++) {
      const d = Math.hypot(E[i*16+12] - eye.x, E[i*16+13] - eye.y, E[i*16+14] - eye.z);
      if (d >= far) continue;
      closeBall.center.set(E[i*16+12], E[i*16+13], E[i*16+14]); closeBall.radius = 0.6;   // 小枝の長さと風で動く分
      if (lodFrustum.intersectsSphere(closeBall)) near.push([d, i]);
    }
  }
  near.sort((a, b) => a[0] - b[0]);
  // 数が上限を超えるときは、最後に入る小枝と次の小枝の間で区切る
  U.uEye.value.copy(eye);
  U.uNear.value = near.length > max ? (near[max - 1][0] + near[max][0]) / 2 : near.length ? far : 0;
  if (near.length > max) near.length = max;
  const ids = near.map(v => v[1]).sort((a, b) => a - b), key = ids.join();
  closeUp.count = ids.length; closeUp.visible = ids.length > 0;
  if (key !== closeKey) {
    closeKey = key;
    const put = (to, from) => { if (!from) return; const n = from.itemSize; ids.forEach((id, k) => { for (let c = 0; c < n; c++) to.array[k*n+c] = from.array[id*n+c]; }); to.needsUpdate = true; };
    put(closeUp.instanceMatrix, leaves.instanceMatrix); put(closeUp.instanceColor, leaves.instanceColor);
    for (const [k, a] of Object.entries(g.attributes)) if (a.isInstancedBufferAttribute) put(closeUp.geometry.attributes[k], a);
    const sk = closeUp.geometry.attributes.aSk; for (let k = 0; k < ids.length; k++) sk.array[k*2] = -sk.array[k*2] - 1;   // 負の番号：手元用の印（080-wind.js）
  }
  return ids.length * tris;
}
// 毎フレーム、描く前に呼ぶ（180-loop.js）
function updateLeafLod(){
  if (!leaves || !leafChunks.length) return;
  const { lods, feature } = leaves.geometry.userData, size = feature * leaves.userData.unit;
  const px = size * canvas.clientHeight * BASE_DPR / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  camera.updateMatrixWorld();
  lodFrustum.setFromProjectionMatrix(lodMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const budget = lodBudget() - updateCloseUp(px / LOD_PX[0], lodBudget());
  const list = leafChunks.map(m => ({ m, seen: lodFrustum.intersectsSphere(m.boundingSphere),
    d: Math.max(0.3, camera.position.distanceTo(m.boundingSphere.center) - m.boundingSphere.radius * 0.6) }));
  // 倍率 k で各区画の段を決め、画面に入る三角形の合計を返す
  const pick = k => {
    let total = 0;
    for (const c of list) {
      const now = c.m.userData.lod, v = px * k / c.d;
      let l = 1;   // 0段目は closeUp が受け持つ
      if (leafView.level >= 0) l = leafView.level;
      else while (l < 4 && v < LOD_PX[l] * (now <= l ? 0.85 : 1)) l++;   // 境目で行き来しないよう、粗くするときは少し待つ
      c.l = l; if (c.seen) total += lods[l].count / 3 * c.m.count;
    }
    return total;
  };
  // 倍率は前のコマから引き継ぐ。超えたらすぐ下げ、戻すのは余裕があるときに少しずつにする
  // （毎コマ決め直すと、カメラを回すあいだ樹冠の細かさが行き来してちらつく）
  let total = pick(lodScale);
  if (leafView.level < 0) {
    for (let i = 0; i < 24 && total > budget; i++) total = pick(lodScale *= 0.88);
    const t = performance.now(), up = Math.min(1, lodScale * 1.06);
    if (lodScale < 1 && t - lodRaised > 120) {
      lodRaised = t;
      if (pick(up) < budget * 0.95) lodScale = up; else pick(lodScale);
    }
  }
  let turned = false;
  for (const { m, l } of list) if (m.userData.lod !== l) { m.userData.lod = l; m.onAfterShadow(); turned = true; }
  if (turned) invalidate();   // 視点が止まったあとに細かくした分も、すぐ描き直す
}

async function colorLeaves(leaves){
  const R = rng(P.seed * 17 + 3), base = new THREE.Color(P.leafColor), hsl = {}, c = new THREE.Color();
  base.getHSL(hsl);
  // 日なたの葉（樹冠の外側・上側）は黄緑で明るく、内側や下側の葉は濃い緑にする。明るさの目安は焼き込んだ自己遮蔽
  const ao = leaves.geometry.attributes.aAO, m4 = new THREE.Matrix4(), cid = leaves.userData.cid;
  // 色ムラは房ごとに決める（葉1枚ずつだと細かなざらつきになる）。葉ごとのムラは少しだけ残す
  const cH = id => { const r = rng(P.seed * 131 + id * 7 + 11); return [r() - 0.5, r() - 0.5, r() - 0.5]; };
  // ケヤキは房ごとの色の差と日なたの黄みが強いと、近くで黄緑や白っぽい房がまだらに見える。目標モデルに合わせて差を抑える
  const calm = P.species==='ケヤキ' ? .4 : 1;
  for (let i = 0; i < leaves.count; i++) {
    let t = 0;
    if (ao && P.sunTint > 0) {
      leaves.getMatrixAt(i, m4);
      const up = m4.elements[9] / (Math.hypot(m4.elements[8], m4.elements[9], m4.elements[10]) || 1);   // 葉の表が上を向くほど日なた
      t = THREE.MathUtils.clamp((ao.getX(i) - 0.55) * 2.6 + 0.25 * Math.abs(up), -1, 1) * P.sunTint;
    }
    const q = cid ? cH(cid[i]) : [R() - 0.5, R() - 0.5, R() - 0.5], wl = cid ? 0.35 : 0;
    c.setHSL(hsl.h - 0.035 * calm * Math.max(t, 0) + 0.012 * calm * Math.max(-t, 0) + (q[0] + wl * (R()-0.5)) * P.leafVar * 0.6 * calm,
      THREE.MathUtils.clamp(hsl.s + 0.06 * t + (q[1] + wl * (R()-0.5)) * P.leafVar, 0, 1),
      THREE.MathUtils.clamp(hsl.l * (1 + 0.28 * (.5 + .5 * calm) * t) + (q[2] + wl * (R()-0.5)) * P.leafVar * 1.5 * (.4 + .6 * calm), 0, 1));
    if(P.species==='マツ' || P.species==='スギ'){ c.lerp(base,.45); c.r/=base.r; c.g/=base.g; c.b/=base.b; }   // 葉の色は画像に入っているので、差だけを掛ける。房ごとの明暗は控えめにする
    if(P.species==='サクラ' && P.blossom) c.setRGB(1-0.03*(q[2]+0.5),0.925+q[1]*0.14,0.955+q[1]*0.07+q[2]*0.04);
    if(P.species==='サクラ' && P.blossom && ao){
      // 花の塊の下側と奥は、まわりの花の照り返しで赤みのある陰になる
      const lit=THREE.MathUtils.smoothstep(ao.getZ(i)+.9*(ao.getX(i)-.6),-.35,.75), k=.9*(1-lit)*P.sunTint*2, sun=.55*lit;
      c.g+=(1-c.g)*sun; c.b+=(1-c.b)*sun;   // 日の当たる側の花は白く見える
      c.r*=1-.3*k; c.g*=1-.43*k; c.b*=1-.33*k;
    }
    if (autumnOf(P) > 0) {
      // 日の当たる外側と上の葉から色づく（113-autumn.js）。上を向く葉ほど、房の外側の葉ほど進む
      const sun = THREE.MathUtils.clamp((ao.getX(i) - .62) * 2.4 + .55 * ao.getZ(i), -1, 1);
      autumnColor(autumnStage(sun, q[0], R() - .5), c).multiplyScalar(1 + .10 * sun + .30 * q[2]);
    }
    leaves.setColorAt(i, c);
    if (i % 1024 === 1023) await breathe();
  }
}

