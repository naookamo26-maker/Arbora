
// 生成は「骨格と葉の配置 → 枝と苔のメッシュ（どちらも Worker、131-mesh-worker.js）」の順。葉と遮蔽は、枝のメッシュを待つ間に
// このスレッドで作り（breathe で少しずつ）、できしだい簡易表示の枝に付けて見せる。
// どの段階でも画面は動く。待っている間に次の生成が始まったら、古い結果は捨てて null を返す。
// それまでは前の木を表示したままにし、tree も完成してから入れ替える。
let buildRun = 0;
// 人型は最初の視点から見て右側の、いちばん外まで伸びた枝先の真下（樹冠の端）に立たせる。幹を隠さず、枝張りと比べやすい。
// 骨格だけで決まるので、簡易表示の時点（起動直後を含む）で置いておく
function placePerson(t){
  let r = t.rad[0] * 3 + 1.2;
  for (let i = 0; i < t.n; i++) r = Math.max(r, 0.85 * t.px[i] - 0.55 * t.pz[i]);
  person.position.set(0.85 * r, 0, -0.55 * r);
  shadowDirty = true;
}
async function rebuild(){
  const run = ++buildRun;
  try { applyTextures(); } catch (e) { console.error(e); $('msg').textContent = 'テクスチャを作れませんでした：' + e.message; }
  const t0 = performance.now();
  const Q = derive(P);
  const mossSpec={enabled:P.mossEnabled && P.mossDensity>0 && P.age>15,name:BARK2_OF[P.species],height:P.mossHeight,density:P.mossDensity/100,age:P.age,seed:P.seed};
  // 候補の一覧（165）から選んだ木は、候補の絵を作ったときの骨格をそのまま使う。待つ間も画面は動く
  const ready = typeof candidates !== 'undefined' ? await candidates.skeleton() : null;
  if (run !== buildRun) return null;
  const grown = ready ? { tree: ready, ...skeletonMatrices(ready, Q), pack: P.leaves ? packLeaves(leafMatrices(ready, Q)) : null } : await growTree(Q);
  if (run !== buildRun) return null;
  const next = grown.tree;
  next.rig = windRigOf(next);   // 風の骨（幹と主枝）
  modeler.grown(next, grown);
  const t1 = performance.now();
  busy(true, '枝のメッシュを作成中…');
  if (mossSpec.enabled) mossTextures().catch(() => {});   // 苔の画像は、枝を待つ間に読んでおく
  {
    growthShow.ready(grown);
    if (!growthShow.running) treePreview.show(grown);
    placePerson(next);
    // 視点を合わせるのも骨格の時点で済ませる（完成を待つ間にカメラを動かしても、あとで戻さない）
    if (wantFrame) {
      let top = 0, w = 0;
      for (let i = 0; i < next.n; i++) { top = Math.max(top, next.py[i]); w = Math.max(w, Math.abs(next.px[i]), Math.abs(next.pz[i])); }
      frameTree(top, w * 2 + P.leafSize * 2); wantFrame = false;
    }
    // 同じスレッドでメッシュを作るときは画面が止まるので、先に骨格を1回描いておく
    if (!meshBuilder.inWorker) await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    if (run !== buildRun) return null;
  }
  // 幹・苔・遮蔽は、すべて裏で作ってから一度に入れ替える。途中で次の生成が始まったら捨てる
  let geo = null, mossGeometry = null, made = null, aoAt = null;
  const withLeaves = P.leaves;
  const stale = () => {
    if (run === buildRun) return false;
    geo?.dispose(); mossGeometry?.dispose();
    if (made && made.leaves !== leaves) disposeLeaves(made);   // 先に出した葉は、簡易表示を消すときに捨てる（112 の dropEarlyLeaves）
    return true;
  };
  // 枝のメッシュを Worker で作る間に、葉を作って先に出す。同じスレッドで作るときは、画面が止まる前に葉を出しておく
  const wooden = meshBuilder.inWorker ? meshBuilder.build(next, Q, mossSpec.enabled) : null;
  wooden?.catch(() => {});   // 葉を作っている間に中止されたとき。結果は下の await で受け取る
  ({ made, aoAt } = await makeFoliage(next, grown, Q, withLeaves));
  if (stale()) return null;
  if (made) {
    await prepareShaders(null, null, made);
    if (stale()) return null;
    treePreview.foliage(made, next); growthShow.sync();
    if (!wooden) await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
  }
  geo = await (wooden ?? meshBuilder.build(next, Q, mossSpec.enabled));
  if (stale()) return null;
  if (mossSpec.enabled) {
    try {
      const { height: heights } = await mossTextures(); if (stale()) return null;
      const { name, age, seed, height, density } = mossSpec, bark = { name, age, height: name === 'matsu' ? heights : null };
      mossGeometry = await meshBuilder.moss(geo, bark, age, seed, 4*height/1.8, { height, density: density*(MOSS_AMOUNT[name] ?? 1), fullAge: name === 'matsu' ? 60 : 50, dryRidge: MOSS_DRY_RIDGE[name], cover: name === 'sakura' ? [.15,.33,.51,.68] : undefined });
      if (mossGeometry.index?.count) await readyMoss(lowBarkStage(geo));
    } catch (e) { console.warn('Moss generation skipped', e); }
  }
  if (stale()) return null;
  const t2 = performance.now();
  const wood = new THREE.SkinnedMesh(geo, displayedWoodMaterial(geo));
  wood.castShadow = wood.receiveShadow = true; wood.customDepthMaterial = depthMat(false);
  // 描く範囲の判定用。決めておかないと、three.js が最初のコマで全頂点を骨で動かして求める（数百ミリ秒止まる）。余裕は風で動く分
  geo.computeBoundingSphere(); wood.boundingSphere = geo.boundingSphere.clone(); wood.boundingSphere.radius += 0.6;
  await bakeVertexAO(geo, aoAt);
  if (mossGeometry?.index?.count) await bakeVertexAO(mossGeometry, aoAt);
  if (stale()) return null;
  await prepareShaders(wood, mossGeometry, null);
  if (stale()) return null;

  tree = next;
  if (made) swayLeaves(made, tree);
  showLeaves(made);   // 簡易表示を消す前に、先に出した葉をこの木の葉として引き取る
  for (const c of leanCtls) c.update();   // 自動のときに見せる傾きの値
  treePreview.clear();
  shadowDirty = true;
  TC.contacts(tree.contacts);
  groundMat.userData.soilRadius.value = Math.max(0.35, tree.rad[0]*5.2);
  clearMoss();
  if (trunk) { scene.remove(trunk); trunk.geometry.dispose(); }
  trunk = wood; trunk.material = displayedWoodMaterial(geo);   // 準備の間に樹皮の画像が届いていれば反映する
  windAttach(trunk, tree.rig);
  scene.add(trunk);
  attachMoss(mossGeometry, trunk);
  growthShow.finished(grown);
  const lc = made ? made.leaves.count : 0;
  let top = 0; for (const y of tree.py) top = Math.max(top, y);
  let w = 0; for (let i = 0; i < tree.n; i++) w = Math.max(w, Math.abs(tree.px[i]), Math.abs(tree.pz[i]));
  w = w * 2 + P.leafSize * 2; tree.width = w; fitShadow(top, w); backdrop.apply();
  placePerson(tree);
  syncSurfaceScene(Q);   // 地面・岩の表示（055-roots.js）
  petals.reset(leaves, rootSurface(Q));   // 桜の花びら（175-petals.js）
  const span=a=>a.reduce((s,x)=>Math.max(s,x),-Infinity)-a.reduce((s,x)=>Math.min(s,x),Infinity);
  const crownWidth=Math.max(span(tree.px),span(tree.pz));
  // 樹木のみ。葉と花はインスタンス数を掛け、影・地面・人型は含めない。
  const triangles=g=>(g.index?.count ?? g.attributes.position.count)/3;
  const woodTris=triangles(trunk.geometry),mossTris=mossMesh?triangles(mossMesh.geometry):0,tris=woodTris+mossTris;
  // 葉・花は細かさが距離で変わるので、標準の書き出しと同じ全景の形で数える
  const canopyAt=l=>leaves ? leaves.geometry.userData.lods[l].count/3*leaves.count : 0, allCanopyTris=canopyAt(3);
  const genTime=Math.round(performance.now() - t0) + ' ms（骨格 ' + Math.round(t1 - t0) + '・枝 ' + Math.round(t2 - t1) + (meshBuilder.inWorker ? '' : '・同じスレッド') + '）';
  const marks=geo.userData.woundViews||[];
  // 葉・花を隠したときも作り直さずに数字だけ書き直せるように、表示は関数にしておく（setLeavesShown）
  showTreeStats = () => {
    const shown = P.leaves, canopyTris = shown ? allCanopyTris : 0;
    measures.textContent='樹高 '+top.toFixed(1)+' m　幅 '+crownWidth.toFixed(1)+' m　△ '+(tris+canopyTris).toLocaleString('ja-JP');
    const rows = [['樹種', P.species + '：' + SPECIES[P.species].note], ['樹齢', P.age + ' 年'], ['節点', tree.n], ['幹・枝・根の三角形', woodTris],['苔の三角形',mossTris],['葉・花の三角形',canopyTris],['葉・花の三角形（遠景）',shown ? canopyAt(4) : 0], [P.species==='サクラ' && P.blossom ? '花の小枝' : '葉の小枝', shown ? lc : 0], ['樹高', top.toFixed(1) + ' m'], ['幹の太さ（直径）', (tree.rad[0] * 200).toFixed(0) + ' cm'], ['生成時間', genTime], ['別スレッド', meshWorkerInfo.status]];
    if(tree.wounds){
      rows.push(['枯れ枝',tree.wounds.filter(w=>w.dry).length+witheredLimbs(tree)+' 本'],
        ['空洞',marks.filter(w=>w.depth>.3*w.size).length+' か所']);
    }
    if(P.breakage) rows.push(['折れ跡',tree.broken.size+' か所']);
    $('stats').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${typeof v === 'number' ? v.toLocaleString() : v}</dd>`).join('');
  };
  leavesBuilt = withLeaves;
  showTreeStats();
  if (P.leaves !== withLeaves) setLeavesShown();   // 仕上げの間に葉の表示が切り替わった
  if (ready) treePreview.warm();
  return top;
}
// 葉・花と、葉と枝による遮蔽。骨格だけで決まるので、枝のメッシュを待たずに作れる
async function makeFoliage(T, grown, Q, on){
  const pack = on ? grown.pack ?? packLeaves(leafMatrices(T, Q)) : null;   // 途中で葉の表示をオンにしたときは、ここで配置を作る
  let twigs = null, ranges = null;
  if (pack?.count) {
    let across = 0; for (let i = 0; i < T.n; i++) across = Math.max(across, Math.abs(T.px[i]), Math.abs(T.pz[i]));
    const g = groupLeaves(pack, across * 2);
    ranges = g.ranges; twigs = await makeLeaves(T, pack, g.order);
  }
  const aoAt = await bakeAO(T, pack, twigs ? geoArea(sprigLod(twigs.geometry, 2)) : 0);
  if (!twigs) return { made: null, aoAt };
  const a = twigs.geometry.attributes.aAO, M = twigs.instanceMatrix.array;
  for (let i = 0; i < twigs.count; i++) { a.setX(i, aoAt(M[i*16+12], M[i*16+13], M[i*16+14])); if (i % 4096 === 4095) await breathe(); }
  await colorLeaves(twigs);
  return { made: await buildLeafChunks(twigs, ranges), aoAt };
}
// 新しい木のシェーダーを、画面に出す前に裏で用意する（対応するブラウザーでは GPU 側で並行して進む）。出したコマで止まるのを防ぐ
async function prepareShaders(wood, mossGeometry, made){
  const group = new THREE.Group();
  if (wood) group.add(wood);
  if (mossGeometry?.index?.count) group.add(new THREE.SkinnedMesh(mossGeometry, MOSS_MATS));
  if (made) group.add(made.chunks[0]);
  try { await Promise.race([renderer.compileAsync(group, camera, scene), new Promise(r => setTimeout(r, 5000))]); }
  catch (e) { console.warn(e); }
  group.clear();
}

/* ---------- 葉・花の表示の切り替え ----------
   葉の配置は木の形と葉の設定だけで決まり、表示のオン・オフでは変わらない。なので、作ってある葉は隠す・出すだけにして
   木は作り直さない（以前は切り替えのたびに骨格から作り直していた）。
   葉を作らずに生成した木（葉を切ったまま作り直した木）で表示をオンにしたときだけ、葉を作るために作り直す。
   幹の自己遮蔽は葉を作ったときの値（葉の陰を含む）のまま残す。 */
// 造形で幹と枝を直す間だけ、葉を隠す（157）。表示だけの切り替えで、設定・履歴・書き出しには残さない
let leafVeil = false;
const leavesVeiled = () => leafVeil;
function veilLeaves(on){
  leafVeil = on;
  syncLeavesShown();
  treePreview.veil();
  shadowDirty = true; invalidate();
}
let leavesBuilt = false, showTreeStats = () => {};
function setLeavesShown(){
  if (P.leaves && !leavesBuilt) { schedule(false); return; }
  editHistory.record();   // 表示の切り替えも履歴と自動保存に残す（schedule と同じ）
  candidates.sync();   // 候補の絵も葉の有無に合わせる
  syncLeavesShown(); growthShow.sync();
  petals.sync();
  shadowDirty = true;
  showTreeStats();
}

// 木の全体が画面に収まる斜め前からの視点（140-ui.js の「全体」ボタンでも使う）
function frameTree(top, width = tree.width){
  // 木（高さ top・幅 width）が画面に収まる最短の距離を、縦横の画角から求める。少しだけ余白を残す
  const h = top / 2, w = width / 2;
  const v = THREE.MathUtils.degToRad(camera.fov) / 2, hz = Math.atan(Math.tan(v) * camera.aspect);
  const d = Math.max(h / Math.tan(v), w / Math.tan(hz)) * 1.08 + w * 0.6;   // 奥行き（樹冠の手前側）のぶんを足す
  // 目の高さは以前と同じ樹高の35%（中心より少し下から、わずかに見上げる）。水平方向は斜め前
  const dir = new THREE.Vector3(0.55, 0, 0.85).normalize();
  controls.target.set(0, h, 0);
  camera.position.copy(controls.target).addScaledVector(dir, d);
  camera.position.y = top * 0.35;
  controls.update();
}
// 状態バーの「生成中」の表示と中止ボタン
function busy(on, text){
  $('busy').classList.toggle('on', on);
  if (text) $('busytext').textContent = text;
}
let pending = 0, wantFrame = false;
function schedule(frame){
  still.close();
  growthShow.changed();   // 成長の再生中に値を変えたら、再生をやめて作り直す
  editHistory.record();   // 戻す・やり直すの履歴と自動保存（145-history.js）
  if (typeof candidates !== 'undefined') candidates.sync();   // 候補の一覧（165）
  clearTimeout(pending);
  wantFrame ||= frame;
  busy(true, '骨格を計算中…');
  pending = setTimeout(() => requestAnimationFrame(async () => {
    try {
      const top = await rebuild();
      if (top === null) return;   // 新しい生成に置き換わった
      busy(false); editHistory.built();
      const note = editHistory.takeNote(); if (note) $('msg').textContent = note;
      if (wantFrame) frameTree(top);
      wantFrame = false;
    } catch (e) {
      if (e === BUILD_CANCELLED) return;
      console.error(e); busy(false); wantFrame = false; growthShow.cancelled(); treePreview.clear();
      $('msg').textContent = '生成できませんでした：' + e.message;
    }
  }), 30);
}
// 中止：作りかけのメッシュを捨て、前の木を表示したままにする
function cancelBuild(){
  clearTimeout(pending);
  buildRun++; wantFrame = false;
  meshBuilder.cancel();
  growthShow.cancelled(); treePreview.clear();
  busy(false);
  $('msg').textContent = '生成を中止しました。表示は前の木のままです';
}

