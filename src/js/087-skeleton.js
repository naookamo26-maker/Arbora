/* ---------- 骨格の簡易表示用の行列 ----------
   generate の骨格を、節間ごとの円柱（半径1・高さ1、y が軸。132-tree-preview.js）の行列にする。
   Worker（src/worker/mesh.js）と、Worker が使えないときの画面側の両方で使う。 */
// 円柱（半径1・高さ1、y が軸）を、a→b の向き・長さ・太さ r に合わせた行列を m の k 番目に書く。
// 曲がり目で隙間が出ないよう、両端を半径の半分ずつ延ばして隣と重ねる
function segmentMatrix(m, k, ax0, ay0, az0, dx, dy, dz, r){
  const l = Math.hypot(dx, dy, dz), ax = dx / l, ay = dy / l, az = dz / l, e = Math.min(r * 0.5, l), L = l + 2 * e;
  let ux = -az, uy = 0, uz = ax;                                    // 軸 × (0,1,0) の向き
  if (ux * ux + uz * uz < 1e-6) { ux = 1; uy = 0; uz = 0; }       // 軸がほぼ真上・真下のとき
  const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
  // x 列 × y 列 = z 列（右手系）にする。逆だと鏡に映した形になり、面の裏表（法線）が反転する
  const wx = uy * az - uz * ay, wy = uz * ax - ux * az, wz = ux * ay - uy * ax;
  m.set([ux * r, uy * r, uz * r, 0, ax * L, ay * L, az * L, 0, wx * r, wy * r, wz * r, 0, ax0 - ax * e, ay0 - ay * e, az0 - az * e, 1], k * 16);
}
// Q を渡すと、根（Q.roots が true のとき）も同じ円柱で足す（previewRoots）
function skeletonMatrices(t, Q = null){
  const { n, px, py, pz, par, rad } = t;
  const { roots, scale: rs0 = 1 } = Q && Q.roots ? previewRoots(t, Q) : {};
  let rootSegs = 0;
  if (roots) for (const rt of roots) rootSegs += rt.pts.length - 1;
  const m = new Float32Array((n + rootSegs) * 16);
  let k = 0, top = 0, radius2 = 0;
  for (let i = 1; i < n; i++) {
    top = Math.max(top, py[i]);
    radius2 = Math.max(radius2, px[i]*px[i] + pz[i]*pz[i]);
    const q = par[i], dx = px[i] - px[q], dy = py[i] - py[q], dz = pz[i] - pz[q];
    if (dx * dx + dy * dy + dz * dz < 1e-10) continue;
    segmentMatrix(m, k++, px[q], py[q], pz[q], dx, dy, dz, Math.max(rad[i], 0.003));
  }
  const wood = k;   // ここから後ろは根
  if (roots) for (const rt of roots) {
    const { pts, rs } = rt;
    for (let i = 1; i < pts.length; i++) {
      // 高さはそのまま（地表に沿ったまま）、幹からの距離と太さだけ伸び縮みさせる
      const a = pts[i - 1], b = pts[i], ax = a.x * rs0, az = a.z * rs0, bx = b.x * rs0, bz = b.z * rs0;
      const dx = bx - ax, dy = b.y - a.y, dz = bz - az;
      radius2 = Math.max(radius2, bx * bx + bz * bz);
      if (dx * dx + dy * dy + dz * dz < 1e-10) continue;
      segmentMatrix(m, k++, ax, a.y, az, dx, dy, dz, Math.max(rs[i] * rs0, 0.003));
    }
  }
  return { matrices: m, count: k, wood, top, radius: Math.sqrt(radius2) };
}
/* ---------- 簡易表示の根 ----------
   本番（050 の buildBranches → 055 の growRoots）と同じ手がかり（rootBasis・flareStrength）で根を育てる。
   根は数十〜数百ミリ秒かかるので、ドラッグ中に毎回は作らない。
   - 根に効かない値（樹高・幅・傾き・曲がり・樹冠・枝先・葉）だけが変わったときは、前の根をそのまま使う
   - 幹の太さ・樹齢で根元の半径が変わっても、前の根を作った時の 0.8〜1.25 倍の間なら、前の根を
     幹からの距離と太さだけ半径の比で伸び縮みさせて使う（成長の再生でも年ごとに作り直さずに済む）
   - それ以外（シード・樹種・根の設定・根の編集が変わった、半径が大きく変わった）は作り直す
   つまみを離すと本番の木（根も本番どおり）に入れ替わるので、伸び縮みのずれはドラッグ中だけ。 */
const ROOT_FREE_KEYS = new Set(['age', 'heightScale', 'widthScale', 'trunkThick', 'trunkBend', 'trunkLean', 'trunkLeanDir', 'crownDepth', 'branchDrop', 'leafAmount', 'leafSize']);
let previewRootCache = { key: '', R0: 0, roots: null };
function previewRootKey(Q){
  const parts = [];
  for (const k of Object.keys(Q).sort()) {
    const v = Q[k];
    if (ROOT_FREE_KEYS.has(k) || typeof v === 'function' || (v && typeof v === 'object' && k !== 'rootEdits')) continue;
    parts.push(k + '=' + (k === 'rootEdits' ? JSON.stringify(v) : v));
  }
  return parts.join('|');
}
// 主根は幹の中心の高い所（根張りが幹を上る高さ）から育つ。本番は幹の裾（047 の formRootCollar）が
// その部分を包み、出口から先だけを描く（055 の appendRoots）。簡易表示の幹はただの円柱なので、
// そのまま描くと幹の中から太い根が突き出して根元の形が分からなくなる。
// そこで、幹の表面より内側は描かず、幹の近くは本番の appendRoots と同じ考え方で背を地表へ下げる。
// 幹の表面から少し内側に1点足して、根が幹から出ているように見せる。
function rootDisplayPaths(roots, R0, S){
  const out = [];
  for (const rt of roots) {
    if (!rt.y0) { out.push({ pts: rt.pts, rs: rt.rs }); continue; }
    const end = rt.pts.length - 1;
    let k = 1;
    while (k < end && Math.hypot(rt.pts[k].x, rt.pts[k].z) < R0) k++;
    const pts = [], rs = [];
    for (let i = k; i <= end; i++) {
      const v = rt.pts[i], d = Math.hypot(v.x, v.z) / R0;
      const ceiling = 0.8 * R0 / (1 + 0.55 * Math.max(0, d - 1.65));
      const drop = Math.max(0, S.f(v.x, v.y, v.z) + 0.84 * rt.rs[i] - ceiling);
      pts.push(v.clone().setY(v.y - drop)); rs.push(rt.rs[i]);
    }
    if (!pts.length) continue;
    const a = pts[0], d = Math.hypot(a.x, a.z) || 1, inner = 0.6 * R0 / d;
    pts.unshift(a.clone().set(a.x * inner, a.y, a.z * inner)); rs.unshift(rs[0]);
    out.push({ pts, rs });
  }
  return out;
}
// 根の配列と、幹からの距離と太さに掛ける倍率（作り直したときは 1）
function previewRoots(t, Q){
  const key = previewRootKey(Q), R0 = t.rad[0], c = previewRootCache, s = c.R0 ? R0 / c.R0 : 0;
  if (c.key === key && s >= 0.8 && s <= 1.25) return { roots: c.roots, scale: s };
  const FL = flareStrength(Q) > 0.01 ? rootBasis(t, Q) : null;
  const roots = rootDisplayPaths(growRoots(t, Q, FL), R0, rootSurface(Q));
  previewRootCache = { key, R0, roots };
  return { roots, scale: 1 };
}

// 葉の配置（leafMatrices の Matrix4 の配列）を、行列16個ずつの配列に詰める
function leafCardMatrices(ms){
  const a = new Float32Array(ms.length * 16);
  ms.forEach((m, i) => a.set(m.elements, i * 16));
  return a;
}
// 本番の葉を作る（130 の growLeaves）ための配置。Worker から送れるよう、ただの配列にする
// m：行列16個ずつ、node：付く節、cid：房の番号、cn：房の法線
function packLeaves(ms){
  const n = ms.length, node = new Int32Array(n), cid = new Int32Array(n), cn = new Float32Array(n * 3);
  ms.forEach((m, i) => { node[i] = m.node; cid[i] = m.cid; cn.set(m.cn, i * 3); });
  return { count: n, m: leafCardMatrices(ms), node, cid, cn };
}
// 候補の一覧（165-candidates.js）の小さな絵に使う、最初の視点から見た2Dの骨格と葉の位置。
// 横は最初の視点の右向き（人型を置く向き (0.85, 0, -0.55)）、縦は高さ。単位はメートル
function thumbData(t, Q, withLeaves){
  const { n, px, py, pz, par, rad } = t, rx = 0.85, rz = -0.55;
  const seg = new Float32Array((n - 1) * 5);
  let k = 0, top = 0, w = 0, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 1; i < n; i++) {
    const q = par[i];
    seg.set([rx * px[q] + rz * pz[q], py[q], rx * px[i] + rz * pz[i], py[i], rad[i]], k * 5); k++;
    top = Math.max(top, py[i]); w = Math.max(w, Math.abs(px[i]), Math.abs(pz[i]));
  }
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, px[i]); x1 = Math.max(x1, px[i]); z0 = Math.min(z0, pz[i]); z1 = Math.max(z1, pz[i]); }
  const ms = withLeaves ? leafMatrices(t, Q) : [];
  const leaves = new Float32Array(ms.length * 2);
  ms.forEach((m, i) => { const e = m.elements; leaves[i * 2] = rx * e[12] + rz * e[14]; leaves[i * 2 + 1] = e[13]; });
  // half は絵の縮尺用（幹からいちばん遠い枝先まで）。crown は状態バー（130）と同じ測り方の樹冠の幅
  return { seg: seg.subarray(0, k * 5), leaves, top, half: w + P.leafSize, crown: Math.max(x1 - x0, z1 - z0) };
}
