/* ---------- 枝のメッシュを作る Worker ----------
   build.py が、three.js・src/js の 01x〜08x と 099・125（画面に依存しない生成の処理）・このファイルをつなげて
   Worker のソースにする（131-mesh-worker.js の MESH_WORKER）。
   受け取る：骨格（generate の結果。rig と関数は含まない）と P の値。
   返す：buildBranches → woodRenderUV のジオメトリと、buildBranches が木に足す値。
   moss の依頼では、直前に作った枝のメッシュから苔のメッシュを作って返す。
   preview の依頼（132-tree-preview.js）では P の値だけを受け取り、generate の骨格を
   節間ごとの円柱の行列（16個ずつ）にして返す。成長の結果は Worker の中に残るので、2回目からは速い。
   grow の依頼（131 の growTree）では本番の骨格と葉の配置を、paint の依頼（100 の paintPictures）では加工した画像の画素を返す。
   simplify の依頼（133-lod.js）では、面を減らした木部を返す。
   thumb の依頼（165-candidates.js）では、候補の小さな絵のための2Dの線と葉の点を返す。
   絵は2回に分けて返す。先に年ごとの形の履歴を省いた粗い絵、次に仕上げた絵とその骨格（選んだときに本体がそのまま使う）。 */
postMessage({ ready: true });
function previewOf(id, p, leaf){
  Object.assign(P, p);
  const Q = derive(P), t = generate(Q, true);
  const skeleton = skeletonMatrices(t, Q);   // 根も同じ円柱で足す
  // 葉・花：本番と同じ配置（leaf が false なら葉は出さない）
  const leaves = leaf ? leafCardMatrices(leafMatrices(t, Q)) : new Float32Array(0);
  postMessage({ id, preview: true, ...skeleton, leaves }, [skeleton.matrices.buffer, leaves.buffer]);
}
// 本番の木の骨格（131 の growTree）。簡易表示の円柱と葉の配置も一緒に作り、画面側の計算を減らす
function growOf(id, p, leaf){
  Object.assign(P, p);
  const Q = derive(P), tree = generate(Q), skeleton = skeletonMatrices(tree, Q), pack = leaf ? packLeaves(leafMatrices(tree, Q)) : null;
  postMessage({ id, tree, ...skeleton, pack }, [skeleton.matrices.buffer, ...(pack ? [pack.m, pack.node, pack.cid, pack.cn].map(a => a.buffer) : [])]);
}
// 樹皮・苔の画像の加工（099-young-bark.js）。canvas は送れないので画素にして返す
function paintOf({ id, paint, name, images }){
  const sets = (paint === 'bark' ? paintBark(name, images) : paintMoss(name, images)), size = 1024, buffers = [];
  for (const image of Object.values(images)) image?.close?.();
  const pixels = c => { const { data } = paintOn(c).getImageData(0, 0, size, size); buffers.push(data.buffer); return data; };
  postMessage({ id, size, sets: sets.map(s => Object.fromEntries(Object.entries(s).map(([k, c]) => [k, c && pixels(c)]))) }, buffers);
}
/* 候補の一覧（165-candidates.js）：P の値（シード違い）で骨格を作り、小さな絵のための2Dの線と葉の点を返す。
   粗い絵を作った成長の結果は run（一覧を並べ直すたびに変わる番号）の間だけ控え、仕上げではその続きから作る。
   老木は1本で100MB を超えることがあるので、控えが KEEP を超える分は控えずに、続けて仕上げまで作る。 */
const KEEP = 180e6;
const kept = new Map();
let keptRun = 0, keptBytes = 0;
const simBytes = st => 24 * (st.snaps || []).reduce((s, q) => s + (q ? q.pos.length / 3 : 0), 0) + 400 * st.T.px.length;
function thumbOf({ id, p, leaf, run, rough }){
  if (run !== keptRun) { kept.clear(); keptBytes = 0; keptRun = run; }
  Object.assign(P, p);
  const Q = derive(P);
  function send(tree, last){
    const d = thumbData(tree, Q, leaf);
    postMessage({ id, thumb: true, last, tree: last === 'done' ? tree : undefined, ...d }, [d.seg.buffer, d.leaves.buffer]);
  }
  if (rough && !Q.conifer) {   // 針葉樹には履歴がないので、はじめから仕上げた形になる
    simCache = null;
    const tree = generate(Q, true), bytes = simBytes(simCache.st);
    if (keptBytes + bytes <= KEEP) {
      simCache.st.G = null;   // 影の計算の作業用。この樹齢より先へは育てないので使わない
      kept.set(P.seed, simCache); keptBytes += bytes; simCache = null;
      send(tree, 'later');
      return;
    }
    send(tree, 'soon');
  } else {
    simCache = kept.get(P.seed) || null;
    if (simCache) { keptBytes -= simBytes(simCache.st); kept.delete(P.seed); }
  }
  const tree = generate(Q);
  simCache = null;
  send(tree, 'done');
}
// 苔は樹皮の高さの画像を待ってから頼まれるので、枝のメッシュのうち苔が使う値だけを控えておく
let mossWood = null;
function keepForMoss(id, g){
  const wood = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv', 'aUV2', 'skinIndex', 'skinWeight', 'aA', 'aB']) if (g.attributes[k]) wood.setAttribute(k, g.attributes[k].clone());
  if (g.index) wood.setIndex(g.index.clone());
  mossWood = { id, wood };
}
// 送れる形にしたジオメトリと、コピーせずに渡すバッファー
function packGeometry(g){
  const buffers = new Set(), attrs = {};
  for (const [k, a] of Object.entries(g.attributes)) {
    attrs[k] = { array: a.array, itemSize: a.itemSize, normalized: a.normalized };
    buffers.add(a.array.buffer);
  }
  const index = g.index ? g.index.array : null;
  if (index) buffers.add(index.buffer);
  return { geo: { attrs, index, groups: g.groups, userData: g.userData }, buffers };
}
onmessage = e => {
  const { id, tree, p, grown } = e.data;
  if (grown) { grownStore.clear(); grownStore.set(grown.id, grown); }   // 保存したときの骨組みの控え（041-grown-tree）
  if (e.data.simplify) {   // LOD の木部（133-lod.js）
    try { postMessage({ levels: simplifyWood(e.data.simplify, e.data.goals, e.data.tight) }); } catch (err) { postMessage({ error: String((err && err.stack) || err) }); }
    return;
  }
  if (e.data.thumb) {
    try { thumbOf(e.data); } catch (err) { postMessage({ id, thumb: true, error: String((err && err.stack) || err) }); }
    return;
  }
  if (e.data.preview) {
    try { previewOf(id, p, e.data.leaf); } catch (err) { postMessage({ id, preview: true, error: String((err && err.stack) || err) }); }
    return;
  }
  if (e.data.grow || e.data.paint) {
    try { if (e.data.grow) growOf(id, p, e.data.leaf); else paintOf(e.data); }
    catch (err) { postMessage({ id, error: String((err && err.stack) || err) }); }
    return;
  }
  if (e.data.moss) {
    try {
      const wood = mossWood?.id === e.data.of ? mossWood.wood : null;
      mossWood = null;
      if (!wood) throw Error('枝のメッシュの控えがない');
      const { geo, buffers } = packGeometry(mossOn(wood, e.data.moss));
      postMessage({ id, geo }, [...buffers]);
    } catch (err) { postMessage({ id, error: String((err && err.stack) || err) }); }
    return;
  }
  try {
    Object.assign(P, p);
    if (tree.growth) growthFns(tree.growth);
    const Q = derive(P);
    tree.rig = windRigOf(tree);
    const g = woodMaterialGeometry(tree,Q);
    mossWood = null;
    if (e.data.keep) keepForMoss(id, g);
    const { geo, buffers } = packGeometry(g);
    postMessage({
      id,
      geo,
      tree: { swA: tree.swA, swB: tree.swB, mainRoots: tree.mainRoots, rootContacts: tree.rootContacts, rootInfo: tree.rootInfo },
    }, [...buffers]);
  } catch (err) {
    postMessage({ id, error: String((err && err.stack) || err) });
  }
};
