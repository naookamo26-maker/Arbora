/* ---------- 枝のメッシュを作る Worker ----------
   build.py が、three.js・src/js の 01x〜08x（画面に依存しない生成の処理）・このファイルをつなげて
   Worker のソースにする（131-mesh-worker.js の MESH_WORKER）。
   受け取る：骨格（generate の結果。rig と関数は含まない）と P の値。
   返す：buildBranches → woodRenderUV のジオメトリと、buildBranches が木に足す値。
   preview の依頼（132-tree-preview.js）では P の値だけを受け取り、generate の骨格を
   節間ごとの円柱の行列（16個ずつ）にして返す。成長の結果は Worker の中に残るので、2回目からは速い。
   thumb の依頼（165-candidates.js）では、候補の小さな絵のための2Dの線と葉の点を返す。 */
postMessage({ ready: true });
function previewOf(id, p, leaf){
  Object.assign(P, p);
  const Q = derive(P), t = generate(Q, true);
  const skeleton = skeletonMatrices(t, Q);   // 根も同じ円柱で足す
  // 葉・花：本番と同じ配置（leaf は画面側から渡す葉1つの三角形数。null なら葉は出さない）
  const leaves = leaf ? leafCardMatrices(leafMatrices(t, Q, leaf.tri)) : new Float32Array(0);
  postMessage({ id, preview: true, ...skeleton, leaves }, [skeleton.matrices.buffer, leaves.buffer]);
}
// 候補の一覧（165-candidates.js）：P の値（シード違い）で骨格を作り、小さな絵のための2Dの線と葉の点を返す
function thumbOf(id, p, leafTri){
  Object.assign(P, p);
  const Q = derive(P), d = thumbData(generate(Q), Q, leafTri);
  postMessage({ id, thumb: true, ...d }, [d.seg.buffer, d.leaves.buffer]);
}
onmessage = e => {
  const { id, tree, p } = e.data;
  if (e.data.thumb) {
    try { thumbOf(id, p, e.data.leafTri); } catch (err) { postMessage({ id, thumb: true, error: String((err && err.stack) || err) }); }
    return;
  }
  if (e.data.preview) {
    try { previewOf(id, p, e.data.leaf); } catch (err) { postMessage({ id, preview: true, error: String((err && err.stack) || err) }); }
    return;
  }
  try {
    Object.assign(P, p);
    if (tree.growth) growthFns(tree.growth);
    const Q = derive(P);
    tree.rig = windRigOf(tree);
    const g = woodDisplayGeometry(buildBranches(tree, Q));
    const buffers = new Set(), attrs = {};
    for (const [k, a] of Object.entries(g.attributes)) {
      attrs[k] = { array: a.array, itemSize: a.itemSize, normalized: a.normalized };
      buffers.add(a.array.buffer);
    }
    const index = g.index ? g.index.array : null;
    if (index) buffers.add(index.buffer);
    if(g.userData.barkAtlas) buffers.add(g.userData.barkAtlas.repeat.buffer);
    postMessage({
      id,
      geo: { attrs, index, groups: g.groups, userData: g.userData },
      tree: { swA: tree.swA, swB: tree.swB, mainRoots: tree.mainRoots, rootContacts: tree.rootContacts, rootInfo: tree.rootInfo },
    }, [...buffers]);
  } catch (err) {
    postMessage({ id, error: String((err && err.stack) || err) });
  }
};
