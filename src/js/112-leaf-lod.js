/* ---------- 葉・花の描画と細かさの切り替え ----------
   葉のデータは leaves（画面には出さない）にまとめて持ち、描画は樹冠を格子で区切った「区画」ごとの InstancedMesh で行う。
   区画ごとに、葉1枚（花1輪）が画面で何画素に見えるかで細かさ（110 の5段階）を選ぶ。画面に入らない区画は描かれない。
   5段階の頂点は1つのバッファに続けて入っているので、切り替えは描く範囲（drawRange）を変えるだけで済む。
   ・影には常に中景の形を使う（近づいても影の形が変わらず、影の描画も軽い）
   ・画面に入る三角形の合計が予算を超えるときは、遠い側から1段粗くする。スマホ（Pixel など）のGPUは
     1フレームに描ける三角形の量に限りがあり、超えると頂点が飛んで壊れるため */
let trunk = null, leaves = null, tree = null, lastTime = 0;
let leafChunks = [];
const leafView = { level: -1 };   // -1：距離で自動。2〜4：書き出しと同じ段に固定（環境 → 表示）
const LOD_PX = [26, 9, 3, 0.9];   // 葉・花がこの画素数より大きく見えるときに 0・1・2・3 段目を使う
const LOD_SHADOW = 2;
const CHUNK_TRIS = 3.6e5;         // 1区画を手元の形で描いたときの三角形数の上限（区画に入れる小枝は最大600）
const lodBudget = () => isMobile() ? 0.9e6 : 1.4e6;
// 葉の行列を区画の順に並べ替える。戻り値は区画ごとの [始まり, 数]
function groupLeaves(ms, width, near){   // near：小枝1つの、手元の形の三角形数
  const max = Math.min(600, Math.floor(CHUNK_TRIS / near));
  const cell = Math.max(1.6, width / 7), key = m => { const e = m.elements; return Math.floor(e[12] / cell) + ',' + Math.floor(e[13] / cell) + ',' + Math.floor(e[14] / cell); };
  const cells = new Map(); for (const m of ms) { const k = key(m); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(m); }
  const ranges = []; let o = 0;
  // 数の多い区画は長い辺の真ん中で分ける。1区画が大きいと、手元の細かい形がそれだけで三角形の上限を使い切る
  const put = list => {
    if (list.length > max) {
      const size = [12, 13, 14].map(a => { let lo = Infinity, hi = -Infinity; for (const m of list) { const v = m.elements[a]; if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo; });
      const a = 12 + size.indexOf(Math.max(...size)), half = list.length >> 1;
      list.sort((p, q) => p.elements[a] - q.elements[a]);
      put(list.slice(0, half)); put(list.slice(half)); return;
    }
    for (let j = 0; j < list.length; j++) ms[o + j] = list[j];
    ranges.push([o, list.length]); o += list.length;
  };
  for (const list of cells.values()) put(list);
  return ranges;
}
function clearLeafChunks(){ for (const m of leafChunks) { scene.remove(m); m.geometry.dispose(); m.dispose(); } leafChunks = []; }
function buildLeafChunks(ranges){
  lodScale = 1;
  clearLeafChunks(); if (!leaves) return;
  const g = leaves.geometry, lods = g.userData.lods, sh = lods[LOD_SHADOW];
  for (const [o, c] of ranges) {
    const cg = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(g.attributes)) cg.setAttribute(k, a.isInstancedBufferAttribute ? new THREE.InstancedBufferAttribute(new Float32Array(c * a.itemSize), a.itemSize) : a);
    const m = new THREE.InstancedMesh(cg, leaves.material, c);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(c * 3), 3);
    m.castShadow = m.receiveShadow = true; m.customDepthMaterial = leaves.customDepthMaterial;
    m.onBeforeShadow = () => cg.setDrawRange(sh.start, sh.count);
    m.onAfterShadow = () => { const l = lods[m.userData.lod]; cg.setDrawRange(l.start, l.count); };
    m.userData = { off: o, lod: 3 }; m.onAfterShadow();
    leafChunks.push(m); scene.add(m);
  }
  syncLeafChunks();
}
function syncLeafChunks(){
  if (!leaves) return;
  for (const m of leafChunks) {
    const o = m.userData.off, c = m.count;
    m.instanceMatrix.array.set(leaves.instanceMatrix.array.subarray(o * 16, (o + c) * 16)); m.instanceMatrix.needsUpdate = true;
    if (leaves.instanceColor) { m.instanceColor.array.set(leaves.instanceColor.array.subarray(o * 3, (o + c) * 3)); m.instanceColor.needsUpdate = true; }
    for (const [k, a] of Object.entries(leaves.geometry.attributes)) if (a.isInstancedBufferAttribute) {
      const b = m.geometry.attributes[k]; b.array.set(a.array.subarray(o * a.itemSize, (o + c) * a.itemSize)); b.needsUpdate = true; }
    m.computeBoundingSphere(); m.boundingSphere.radius += 0.6;   // 風で動く分の余裕
  }
}
// 書き出しの細かさ。level は葉・花の段（112-leaf-lod.js）
const EXPORT_LEVELS = { '近景（手前に置く木）': 2, '標準（全身が見える木）': 3, '遠景（並木や林の奥）': 4 };
let lodScale = 1, lodRaised = 0;   // 予算に合わせた細かさの倍率（1が本来）と、最後に細かくした時刻
const lodFrustum = new THREE.Frustum(), lodMatrix = new THREE.Matrix4();
// 毎フレーム、描く前に呼ぶ（180-loop.js）
function updateLeafLod(){
  if (!leaves || !leafChunks.length) return;
  const { lods, feature } = leaves.geometry.userData, size = feature * leaves.userData.unit;
  const px = size * canvas.clientHeight * BASE_DPR / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)), budget = lodBudget();
  camera.updateMatrixWorld();
  lodFrustum.setFromProjectionMatrix(lodMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const list = leafChunks.map(m => ({ m, seen: lodFrustum.intersectsSphere(m.boundingSphere),
    d: Math.max(0.3, camera.position.distanceTo(m.boundingSphere.center) - m.boundingSphere.radius * 0.6) }));
  // 倍率 k で各区画の段を決め、画面に入る三角形の合計を返す
  const pick = k => {
    let total = 0;
    for (const c of list) {
      const now = c.m.userData.lod, v = px * k / c.d;
      let l = 0;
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

function colorLeaves(){
  if (!leaves) return;
  const R = rng(P.seed * 17 + 3), base = new THREE.Color(P.leafColor), hsl = {}, c = new THREE.Color();
  base.getHSL(hsl);
  // 日なたの葉（樹冠の外側・上側）は黄緑で明るく、内側や下側の葉は濃い緑にする。明るさの目安は焼き込んだ自己遮蔽
  const ao = leaves.geometry.attributes.aAO, m4 = new THREE.Matrix4(), cid = leaves.userData.cid;
  // 色ムラは房ごとに決める（葉1枚ずつだと細かなざらつきになる）。葉ごとのムラは少しだけ残す
  const cH = id => { const r = rng(P.seed * 131 + id * 7 + 11); return [r() - 0.5, r() - 0.5, r() - 0.5]; };
  for (let i = 0; i < leaves.count; i++) {
    let t = 0;
    if (ao && P.sunTint > 0) {
      leaves.getMatrixAt(i, m4);
      const up = m4.elements[9] / (Math.hypot(m4.elements[8], m4.elements[9], m4.elements[10]) || 1);   // 葉の表が上を向くほど日なた
      t = THREE.MathUtils.clamp((ao.getX(i) - 0.55) * 2.6 + 0.25 * Math.abs(up), -1, 1) * P.sunTint;
    }
    const q = cid ? cH(cid[i]) : [R() - 0.5, R() - 0.5, R() - 0.5], wl = cid ? 0.35 : 0;
    c.setHSL(hsl.h - 0.035 * Math.max(t, 0) + 0.012 * Math.max(-t, 0) + (q[0] + wl * (R()-0.5)) * P.leafVar * 0.6,
      THREE.MathUtils.clamp(hsl.s + 0.06 * t + (q[1] + wl * (R()-0.5)) * P.leafVar, 0, 1),
      THREE.MathUtils.clamp(hsl.l * (1 + 0.28 * t) + (q[2] + wl * (R()-0.5)) * P.leafVar * 1.5, 0, 1));
    if(P.species==='サクラ' && P.blossom) c.setRGB(1,0.95+q[1]*0.1,0.98+q[2]*0.04);
    leaves.setColorAt(i, c);
  }
  leaves.instanceColor.needsUpdate = true;
  syncLeafChunks();
}

