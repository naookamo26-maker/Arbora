
// 生成は「骨格（このスレッド）→ 枝と苔のメッシュ（Worker、131-mesh-worker.js）→ 葉・影（このスレッド）」の順。
// メッシュを待つ間も画面は動く。待っている間に次の生成が始まったら、古い結果は捨てて null を返す。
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
  const ready = typeof candidates !== 'undefined' && !playback ? await candidates.skeleton() : null;
  if (run !== buildRun) return null;
  const next = ready || generate(Q);
  next.rig = windRigOf(next);   // 風の骨（幹と主枝）
  const t1 = performance.now();
  busy(true, '枝のメッシュを作成中…');
  // 成長の再生中は前の年の木を残したまま次へ進む（毎年骨格に切り替わるとちらつく）
  if (!playback) {
    treePreview.show(next, undefined, Q);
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
  const geo = await meshBuilder.build(next, Q, mossSpec.enabled);
  if (run !== buildRun) { geo.dispose(); return null; }
  let mossGeometry=null;
  if(mossSpec.enabled){try{const a=await mossTextures();if(run!==buildRun){geo.dispose();return null}const {name,age,seed,height,density}=mossSpec;const field=mossBarkField(name,age,a);mossGeometry=await meshBuilder.moss(geo,field,age,seed,4*height/1.8,{height,density:density*(MOSS_AMOUNT[name]??1),fullAge:name==="matsu"?60:50,dryRidge:MOSS_DRY_RIDGE[name],cover:name==='sakura'?[.15,.33,.51,.68]:undefined});}catch(e){console.warn("Moss generation skipped",e)}}
  if(run!==buildRun){geo.dispose();mossGeometry?.dispose();return null;}
  const t2 = performance.now();
  tree = next;
  for (const c of leanCtls) c.update();   // 自動のときに見せる傾きの値
  treePreview.clear();
  shadowDirty = true;
  TC.contacts(tree.contacts);
  if(ground.material.userData.soilRadius) ground.material.userData.soilRadius.value=Math.max(0.35,tree.rad[0]*5.2);
  clearMoss();
  if (trunk) { scene.remove(trunk); trunk.geometry.dispose(); }
  clearLeafChunks();
  if (leaves) { leaves.geometry.dispose(); leaves.dispose(); leaves = null; }
  trunk = new THREE.SkinnedMesh(geo, displayedWoodMaterial(geo));
  rootEditor.sync();
  windAttach(trunk, tree.rig);
  trunk.castShadow = trunk.receiveShadow = true; trunk.customDepthMaterial = depthMat(false);
  scene.add(trunk);
  attachMoss(mossGeometry,trunk);
  let lc = 0;
  if (P.leaves) {
    const ms = leafMatrices(tree, Q);
    let across = 0; for (let i = 0; i < tree.n; i++) across = Math.max(across, Math.abs(tree.px[i]), Math.abs(tree.pz[i]));
    const ranges = groupLeaves(ms, across * 2);
    lc = ms.length;
    if (lc) {
      const lg = speciesLeafGeo().clone(), LA = new Float32Array(lc * 3), LB = new Float32Array(lc * 3), LP = new Float32Array(lc * 2), PR = rng(P.seed * 7 + 1);
      const CN = new Float32Array(lc * 3), CID = new Int32Array(lc);
      ms.forEach((m, i) => { for (let c = 0; c < 3; c++) { LA[i*3+c] = tree.swA[m.node*3+c]; LB[i*3+c] = tree.swB[m.node*3+c]; CN[i*3+c] = m.cn[c]; } LP[i*2] = tree.rig.leafBone(m.node); LP[i*2+1] = PR() * Math.PI * 2; CID[i] = m.cid; });
      { const AC = new Float32Array(lc * 4); for (let i = 0; i < lc; i++) { AC[i*4] = 1; AC[i*4+1] = CN[i*3]; AC[i*4+2] = CN[i*3+1]; AC[i*4+3] = CN[i*3+2]; }
        lg.setAttribute('aAO', new THREE.InstancedBufferAttribute(AC, 4)); }   // x: 自己遮蔽（あとで焼き込む）、yzw: 房の法線
      lg.setAttribute('aA', new THREE.InstancedBufferAttribute(LA, 3)); lg.setAttribute('aB', new THREE.InstancedBufferAttribute(LB, 3)); lg.setAttribute('aSk', new THREE.InstancedBufferAttribute(LP, 2));   // x: 骨の番号、y: そよぎの位相
      leaves = new THREE.InstancedMesh(lg, leafMat, lc); leaves.userData.cid = CID; leaves.userData.unit = P.species === 'サクラ' && P.blossom ? BLOOM_UNIT : P.leafSize;
      ms.forEach((m, i) => leaves.setMatrixAt(i, m));
      leaves.castShadow = leaves.receiveShadow = true; leaves.customDepthMaterial = depthMat(true);
      colorLeaves();
      buildLeafChunks(ranges);
    }
  }
  // 自己遮蔽を焼き込む
  {
    const ms = [];
    if (leaves) for (let i = 0; i < leaves.count; i++) { const m = new THREE.Matrix4(); leaves.getMatrixAt(i, m); ms.push(m); }
    const aoAt = bakeAO(tree, ms, leaves ? geoArea(sprigLod(leaves.geometry, 2)) : 0);
    const tp = trunk.geometry.attributes.position, ta = new Float32Array(tp.count);
    const tn = trunk.geometry.attributes.normal;
    for (let i = 0; i < tp.count; i++) ta[i] = aoAt(tp.getX(i) + tn.getX(i) * 0.15, tp.getY(i) + tn.getY(i) * 0.15, tp.getZ(i) + tn.getZ(i) * 0.15);
    trunk.geometry.setAttribute('aAO', new THREE.Float32BufferAttribute(ta, 1));
    if(mossMesh){const g=mossMesh.geometry,p=g.attributes.position,n=g.attributes.normal,a=new Float32Array(p.count);for(let i=0;i<p.count;i++)a[i]=aoAt(p.getX(i)+n.getX(i)*.15,p.getY(i)+n.getY(i)*.15,p.getZ(i)+n.getZ(i)*.15);g.setAttribute("aAO",new THREE.Float32BufferAttribute(a,1));}
    if (leaves) { const a = leaves.geometry.attributes.aAO; ms.forEach((m, i) => a.setX(i, aoAt(m.elements[12], m.elements[13], m.elements[14]))); a.needsUpdate = true; colorLeaves(); }
  }
  let top = 0; for (const y of tree.py) top = Math.max(top, y);
  let w = 0; for (let i = 0; i < tree.n; i++) w = Math.max(w, Math.abs(tree.px[i]), Math.abs(tree.pz[i]));
  w = w * 2 + P.leafSize * 2; tree.width = w; fitShadow(top, w);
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
      rows.push(['枯れ枝',tree.wounds.filter(w=>w.dry).length+witheredLimbs(tree)+' 本'],['剪定跡',marks.filter(w=>w.pruned).length+' か所'],
        ['空洞',marks.filter(w=>w.depth>.3*w.size).length+' か所'],['傷の周囲の萌芽',tree.wounds.reduce((n,w)=>n+Number(w.bud||0),0)+' 本']);
    }
    if(P.breakage) rows.push(['折れ跡',tree.broken.size+' か所']);
    $('stats').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${typeof v === 'number' ? v.toLocaleString() : v}</dd>`).join('');
  };
  leavesBuilt = P.leaves;
  showTreeStats();
  return top;
}

/* ---------- 葉・花の表示の切り替え ----------
   葉の配置は木の形と葉の設定だけで決まり、表示のオン・オフでは変わらない。なので、作ってある葉は隠す・出すだけにして
   木は作り直さない（以前は切り替えのたびに骨格から作り直していた）。
   葉を作らずに生成した木（葉を切ったまま作り直した木）で表示をオンにしたときだけ、葉を作るために作り直す。
   幹の自己遮蔽は葉を作ったときの値（葉の陰を含む）のまま残す。 */
let leavesBuilt = false, showTreeStats = () => {};
function setLeavesShown(){
  if (P.leaves && !leavesBuilt) { schedule(false); return; }
  editHistory.record();   // 表示の切り替えも履歴と自動保存に残す（schedule と同じ）
  if (!playback) candidates.sync();   // 候補の絵も葉の有無に合わせる
  for (const m of leafChunks) m.visible = P.leaves && (!trunk || trunk.visible);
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
  // 成長の再生中に値を変えたら、再生をやめて元の樹齢で作り直す（再生の最後の年の生成は rebuild を直接呼ぶので、ここは通らない）。
  // やめないと、作りかけの最後の年が中止されたまま再生中の印が残り、簡易表示も候補の更新も止まっていた
  if (playback) stopGrowth();
  editHistory.record();   // 戻す・やり直すの履歴と自動保存（145-history.js）
  if (typeof candidates !== 'undefined' && !playback) candidates.sync();   // 候補の一覧（165）
  clearTimeout(pending);
  wantFrame ||= frame;
  busy(true, '骨格を計算中…');
  pending = setTimeout(() => requestAnimationFrame(async () => {
    try {
      const top = await rebuild();
      if (top === null) return;   // 新しい生成に置き換わった
      busy(false);
      const note = editHistory.takeNote(); if (note) $('msg').textContent = note;
      if (wantFrame) frameTree(top);
      wantFrame = false;
      treePreview.warm();
    } catch (e) {
      if (e === BUILD_CANCELLED) return;
      console.error(e); busy(false); wantFrame = false; treePreview.clear();
      $('msg').textContent = '生成できませんでした：' + e.message;
    }
  }), 30);
}
// 中止：作りかけのメッシュを捨て、前の木を表示したままにする
function cancelBuild(){
  clearTimeout(pending);
  buildRun++; wantFrame = false;
  meshBuilder.cancel();
  treePreview.clear();
  stopGrowth(false);
  busy(false);
  $('msg').textContent = '生成を中止しました。表示は前の木のままです';
}

