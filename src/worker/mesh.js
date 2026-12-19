/* ---------- 枝のメッシュを作る Worker ----------
   build.py が、three.js・src/js の 01x〜08x（画面に依存しない生成の処理）・このファイルをつなげて
   Worker のソースにする（131-mesh-worker.js の MESH_WORKER）。
   受け取る：骨格（generate の結果。rig と関数は含まない）と P の値。
   返す：buildBranches → woodRenderUV のジオメトリと、buildBranches が木に足す値。
   preview の依頼（132-tree-preview.js）では P の値だけを受け取り、generate の骨格を
   節間ごとの円柱の行列（16個ずつ）にして返す。成長の結果は Worker の中に残るので、2回目からは速い。 */
postMessage({ ready: true });
function previewOf(id, p){
  Object.assign(P, p);
  const t = generate(derive(P)), { n, px, py, pz, par, rad } = t;
  const m = new Float32Array(n * 16);
  let k = 0;
  for (let i = 1; i < n; i++) {
    const q = par[i], dx = px[i] - px[q], dy = py[i] - py[q], dz = pz[i] - pz[q];
    if (dx * dx + dy * dy + dz * dz < 1e-10) continue;
    // 円柱（半径1・高さ1、y が軸）を、節間の向き・長さ・太さに合わせる。
    // 曲がり目で隙間が出ないよう、両端を半径の半分ずつ延ばして隣と重ねる
    const r = Math.max(rad[i], 0.003), l = Math.hypot(dx, dy, dz), ax = dx / l, ay = dy / l, az = dz / l, e = Math.min(r * 0.5, l), L = l + 2 * e;
    let ux = -az, uy = 0, uz = ax;                                    // 軸 × (0,1,0) の向き
    if (ux * ux + uz * uz < 1e-6) { ux = 1; uy = 0; uz = 0; }       // 軸がほぼ真上・真下のとき
    const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    const wx = ay * uz - az * uy, wy = az * ux - ax * uz, wz = ax * uy - ay * ux;
    m.set([ux * r, uy * r, uz * r, 0, ax * L, ay * L, az * L, 0, wx * r, wy * r, wz * r, 0, px[q] - ax * e, py[q] - ay * e, pz[q] - az * e, 1], k * 16);
    k++;
  }
  postMessage({ id, preview: true, matrices: m, count: k }, [m.buffer]);
}
onmessage = e => {
  const { id, tree, p } = e.data;
  if (e.data.preview) {
    try { previewOf(id, p); } catch (err) { postMessage({ id, preview: true, error: String((err && err.stack) || err) }); }
    return;
  }
  try {
    Object.assign(P, p);
    if (tree.growth) growthFns(tree.growth);
    const Q = derive(P);
    tree.rig = windRigOf(tree);
    const g = woodRenderUV(buildBranches(tree, Q));
    const buffers = new Set(), attrs = {};
    for (const [k, a] of Object.entries(g.attributes)) {
      attrs[k] = { array: a.array, itemSize: a.itemSize, normalized: a.normalized };
      buffers.add(a.array.buffer);
    }
    const index = g.index ? g.index.array : null;
    if (index) buffers.add(index.buffer);
    postMessage({
      id,
      geo: { attrs, index, groups: g.groups, userData: g.userData },
      tree: { swA: tree.swA, swB: tree.swB, mainRoots: tree.mainRoots, rootContacts: tree.rootContacts, rootInfo: tree.rootInfo },
    }, [...buffers]);
  } catch (err) {
    postMessage({ id, error: String((err && err.stack) || err) });
  }
};
