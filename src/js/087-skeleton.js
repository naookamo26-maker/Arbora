/* ---------- 骨格の簡易表示用の行列 ----------
   generate の骨格を、節間ごとの円柱（半径1・高さ1、y が軸。132-tree-preview.js）の行列にする。
   Worker（src/worker/mesh.js）と、Worker が使えないときの画面側の両方で使う。 */
function skeletonMatrices(t){
  const { n, px, py, pz, par, rad } = t;
  const m = new Float32Array(n * 16);
  let k = 0, top = 0, radius2 = 0;
  for (let i = 1; i < n; i++) {
    top = Math.max(top, py[i]);
    radius2 = Math.max(radius2, px[i]*px[i] + pz[i]*pz[i]);
    const q = par[i], dx = px[i] - px[q], dy = py[i] - py[q], dz = pz[i] - pz[q];
    if (dx * dx + dy * dy + dz * dz < 1e-10) continue;
    // 円柱（半径1・高さ1、y が軸）を、節間の向き・長さ・太さに合わせる。
    // 曲がり目で隙間が出ないよう、両端を半径の半分ずつ延ばして隣と重ねる
    const r = Math.max(rad[i], 0.003), l = Math.hypot(dx, dy, dz), ax = dx / l, ay = dy / l, az = dz / l, e = Math.min(r * 0.5, l), L = l + 2 * e;
    let ux = -az, uy = 0, uz = ax;                                    // 軸 × (0,1,0) の向き
    if (ux * ux + uz * uz < 1e-6) { ux = 1; uy = 0; uz = 0; }       // 軸がほぼ真上・真下のとき
    const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    // x 列 × y 列 = z 列（右手系）にする。逆だと鏡に映した形になり、面の裏表（法線）が反転する
    const wx = uy * az - uz * ay, wy = uz * ax - ux * az, wz = ux * ay - uy * ax;
    m.set([ux * r, uy * r, uz * r, 0, ax * L, ay * L, az * L, 0, wx * r, wy * r, wz * r, 0, px[q] - ax * e, py[q] - ay * e, pz[q] - az * e, 1], k * 16);
    k++;
  }
  return { matrices: m, count: k, top, radius: Math.sqrt(radius2) };
}
// 葉の配置（leafMatrices の Matrix4 の配列）を、行列16個ずつの配列に詰める
function leafCardMatrices(ms){
  const a = new Float32Array(ms.length * 16);
  ms.forEach((m, i) => a.set(m.elements, i * 16));
  return a;
}
// 候補の一覧（165-candidates.js）の小さな絵に使う、最初の視点から見た2Dの骨格と葉の位置。
// 横は最初の視点の右向き（人型を置く向き (0.85, 0, -0.55)）、縦は高さ。単位はメートル
function thumbData(t, Q, leafTri){
  const { n, px, py, pz, par, rad } = t, rx = 0.85, rz = -0.55;
  const seg = new Float32Array((n - 1) * 5);
  let k = 0, top = 0, w = 0, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 1; i < n; i++) {
    const q = par[i];
    seg.set([rx * px[q] + rz * pz[q], py[q], rx * px[i] + rz * pz[i], py[i], rad[i]], k * 5); k++;
    top = Math.max(top, py[i]); w = Math.max(w, Math.abs(px[i]), Math.abs(pz[i]));
  }
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, px[i]); x1 = Math.max(x1, px[i]); z0 = Math.min(z0, pz[i]); z1 = Math.max(z1, pz[i]); }
  const ms = leafTri ? leafMatrices(t, Q, leafTri) : [];
  const leaves = new Float32Array(ms.length * 2);
  ms.forEach((m, i) => { const e = m.elements; leaves[i * 2] = rx * e[12] + rz * e[14]; leaves[i * 2 + 1] = e[13]; });
  // half は絵の縮尺用（幹からいちばん遠い枝先まで）。crown は状態バー（130）と同じ測り方の樹冠の幅
  return { seg: seg.subarray(0, k * 5), leaves, top, half: w + P.leafSize, crown: Math.max(x1 - x0, z1 - z0) };
}
