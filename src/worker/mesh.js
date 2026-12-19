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
  const { matrices, count } = skeletonMatrices(generate(derive(P)));
  postMessage({ id, preview: true, matrices, count }, [matrices.buffer]);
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
