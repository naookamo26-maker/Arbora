/* ---------- GUI ---------- */
const gui = new GUI({ title: 'パラメータ' });
if (innerWidth < 600) gui.close();
const re = () => schedule(false), reF = () => schedule(true);
function refresh(){
  syncOptions();
  gui.controllersRecursive().forEach(c => c.updateDisplay());
}
gui.add(P, 'species', Object.keys(SPECIES)).name('樹種').onChange(v => {
  Object.assign(P, speciesDefaults(v));
  resetCrown(); resetTrunkCurve();
  if (SPECIES[v].kind === 'conifer') SK.close();
  refresh(); reF();
});
const ageCtl = gui.add(P, 'age', 1, 150, 1).name('樹齢（年）').onFinishChange(reF);
gui.add(P, 'seed', 1, 9999, 1).name('種（シード）').onFinishChange(() => { resetCrown(); resetTrunkCurve(); re(); });
gui.add({ resetShape(){
  Object.assign(P, shapeDefaults(P.species));
  refresh(); reF();
} }, 'resetShape').name('樹形の数値を標準に戻す');
const blossomCtl=gui.add(P,'blossom').name('サクラの開花').onChange(()=>{syncOptions(); re();});
const growthUI = gui.addFolder('樹形と成長');
growthUI.add(P, 'upright', 0, 1, 0.01).name('枝の立ち上がり（縦長さ）').onFinishChange(reF);
growthUI.add(P, 'open', 0, 1, 0.01).name('孤立木（周りの開け具合）').onFinishChange(reF);
growthUI.add(P, 'density', 0.4, 2, 0.01).name('枝の密度').onFinishChange(re);
growthUI.add(P, 'leader', 0, 1, 0.01).name('主幹の強さ（円錐への近さ）').onFinishChange(reF);
growthUI.add(P, 'bend', 0, 1.5, 0.01).name('枝のしなり（重さで垂れる）').onFinishChange(reF);
growthUI.add(P, 'tropism', -0.5, 0.6, 0.01).name('枝の上向き傾向').onFinishChange(re);
growthUI.add(P, 'rough', 0, 1, 0.01).name('輪郭の乱れ').onFinishChange(re);
growthUI.add(P, 'prune', 0, 1, 0.01).name('日陰の枝の枯れ落ち').onFinishChange(re);
growthUI.add(P, 'tipDensity', 0.5, 3, 0.01).name('枝先の密度（小枝の増え方）').onFinishChange(re);
growthUI.add(P, 'sunTop').name('太陽を真上に（回転して置いても自然）').onChange(reF);
growthUI.add(P, 'breakage').name('成長中の枝折れ').onChange(re);
growthUI.close();
const woodUI = gui.addFolder('幹と主枝');
woodUI.add(P, 'trunkThick', 0.3, 3, 0.01).name('幹の太さ（倍率）').onFinishChange(re);
woodUI.add(P, 'trunkBend', 0, 3, 0.01).name('幹の曲がり（ゆるい弧）').onFinishChange(re);
woodUI.add(P, 'growthRelief', 0, 1.6, 0.05).name('ケヤキの成長による隆起').onFinishChange(re);
woodUI.add(P, 'knobby', 0, 6, 0.01).name('幹の凸凹（ふくらみ・ゆがみ）').onFinishChange(re);
woodUI.add(P, 'flare', 0, 2, 0.05).name('根元の張り出し（樹種比）').onFinishChange(re);
woodUI.add(P, 'twig', 0.003, 0.03, 0.001).name('枝先の半径 (m)').onFinishChange(re);
woodUI.close();
const drawing = gui.addFolder('手描き調整');
drawing.close();
const crownBtn = drawing.add({ f: () => SK.open() }, 'f').name('樹冠の輪郭を描く…');
const crownCtl = drawing.add(P, 'useCrown').name('描いた輪郭に合わせて育てる').onChange(reF);
drawing.add({ f: () => TC.open() }, 'f').name('幹をカーブで調整する…');
const tcCtl = drawing.add(P, 'useTrunkCurve').name('幹のカーブに沿って育てる').onChange(() => { tcShow(); re(); });
const tcModeCtl = drawing.add(P, 'trunkCurveMode', { '木全体を曲げる': 'bend', '幹の育ち方だけを導く': 'guide' }).name('カーブの効かせ方').onChange(() => { tcShow(); TC.redraw(); re(); });
const tcFollowCtl = drawing.add(P, 'trunkFollow', 0, 1, 0.01).name('カーブに沿う強さ（幹の育ち方）').onFinishChange(re);
function tcShow(){
  const active = !!P.trunkCurve && P.useTrunkCurve;
  tcCtl.show(!!P.trunkCurve);
  tcModeCtl.show(active);
  tcFollowCtl.show(active && P.trunkCurveMode === 'guide');
  woodUI.controllers.find(c => c.property === 'trunkBend').show(!(active && P.trunkCurveMode === 'guide'));
}
// 根（055-roots.js）。値は樹種ごとの標準に掛ける倍率
const gR = gui.addFolder('根'); gR.close();
gR.add(P, 'roots').name('根を表示').onChange(() => { syncOptions(); re(); });
gR.add(P, 'rootCount', 0, 16, 1).name('根の本数').onFinishChange(re);
gR.add(P, 'rootThick', 0.2, 3, 0.01).name('根の太さ（倍率）').onFinishChange(re);
gR.add(P, 'rootDownMul', 0, 3, 0.01).name('下へ向かう根の量（倍率）').onFinishChange(re);
gR.add(P, 'rootExpose', 0, 3, 0.01).name('地表に見える範囲').onFinishChange(re);
gR.add(P, 'rootRise', 0, 3, 0.01).name('根張りが幹を上る高さ').onFinishChange(re);
gR.add(P, 'rootLift', 0, 2, 0.01).name('地面からの浮き上がり').onFinishChange(re);
gR.add(P, 'rootDepth', 0, 3, 0.01).name('地中の根の深さ（倍率）').onFinishChange(re);
gR.add(P, 'rootUnder', 0, 3, 0.01).name('地中の根の長さ（倍率）').onFinishChange(re);
gR.add(P, 'rootSurface', { '平らな地面': 'ground', '岩の上（試作）': 'rock' }).name('根を這わせる地形').onChange(() => { rockShow(); re(); });
const rockHCtl = gR.add(P, 'rockH', 0.3, 4, 0.05).name('岩の高さ（m）').onFinishChange(re);
const rockWCtl = gR.add(P, 'rockW', 0.8, 6, 0.05).name('岩の半径（m）').onFinishChange(re);
function rockShow(){
  const show = P.rootSurface === 'rock';
  rockHCtl.show(show); rockWCtl.show(show);
}
const foliage = gui.addFolder('葉');
foliage.close();
foliage.add(P, 'leaves').name('葉を表示').onChange(() => { syncOptions(); re(); });
foliage.add(P, 'leafAmount', 0, 2.5, 0.01).name('葉の量').onFinishChange(re);
foliage.add(P, 'photoLeaf').name('葉に写真素材を使う（卵形の葉）').onChange(() => rebuild());
foliage.add(P, 'twigs').name('葉を小枝ごとに付ける').onChange(() => rebuild());
foliage.add(P, 'leafSize', 0.05, 0.6, 0.01).name('葉の大きさ (m)').onFinishChange(re);
foliage.add(P, 'clumpSize', 0.3, 2, 0.05).name('葉の房の大きさ (m)').onFinishChange(re);
foliage.add(P, 'leafZone', 1, 8, 1).name('葉をつける範囲（枝先から）').onFinishChange(re);
foliage.add(P, 'leafTilt', 10, 90, 1).name('葉と枝の角度 (°)').onFinishChange(re);
foliage.add(P, 'leafDroop', 0, 1, 0.01).name('葉の垂れ下がり').onFinishChange(re);

function syncOptions(){
  const S = SPECIES[P.species], cone = S.kind === 'conifer';
  blossomCtl.show(P.species==='サクラ' && P.leaves);
  const blooming=P.species==='サクラ' && P.blossom;
  const needle = cone || S.needle;
  const visible = {
    leader: !cone, open: !cone, sunTop: !cone, bend: !cone, tipDensity: !cone,
    tropism: cone, growthRelief: P.species === 'ケヤキ',
    leafSize: !blooming, leafZone: cone, leafTilt: !needle, twigs: !needle && !blooming,
    photoLeaf: !blooming && P.textures && PHOTO_SHAPES.includes(S.leafShape)
  };
  for (const c of [...growthUI.controllers, ...woodUI.controllers, ...foliage.controllers]) {
    c.show((c.parent !== foliage || c.property === 'leaves' || P.leaves) && (visible[c.property] ?? true));
  }
  for (const c of gR.controllers) c.show(P.roots || ['roots','rootRise','rootSurface'].includes(c.property));
  for (const c of g3.controllers) {
    if (['leafColor','leafVar','sunTint','clump','translucency'].includes(c.property)) c.show(P.leaves && !(blooming && ['leafColor','leafVar','sunTint'].includes(c.property)));
  }
  crownBtn.show(!cone); crownCtl.show(!cone && !!P.crown);
  tcShow(); rockShow();
}
const g3 = gui.addFolder('色と光');
g3.addColor(P, 'barkColor').name('枝の色').onChange(() => barkMat.color.copy(barkTint()));
g3.addColor(P, 'leafColor').name('葉の色').onChange(colorLeaves);
g3.add(P, 'leafVar', 0, 0.3, 0.01).name('葉の色ムラ').onChange(colorLeaves);
g3.add(P, 'sunTint', 0, 1, 0.01).name('日なたと日陰の葉色差').onChange(colorLeaves);
g3.add(P, 'clump', 0, 1, 0.01).name('葉の房のまとまり（陰影）').onChange(v => U.uClump.value = v);
g3.add(P, 'translucency', 0, 1.5, 0.01).name('葉の透け感').onChange(v => U.uTrans.value = v);
g3.add(P, 'hdri', Object.keys(HDRIS)).name('環境光のHDRI').onChange(setHDRI);
g3.add(P, 'hdriBg').name('背景にHDRIを表示').onChange(applyBackground);
const envStatusCtl = g3.add(ENV, 'status').name('HDRIの状態').disable();
refreshEnvStatus = () => envStatusCtl.updateDisplay();
g3.add(P, 'envLight', 0, 2, 0.01).name('環境光（空・地面）').onChange(v => envProbe.intensity = v);
g3.add(P, 'selfAO', 0, 1, 0.01).name('樹冠の内側の暗さ').onChange(v => U.uAOs.value = v);
const g4 = gui.addFolder('風');
// 幹と主枝は骨で大きくゆっくり、細い枝と葉は頂点シェーダーで細かく速く揺らす（080・085）
g4.add(P, 'windOn').name('風を吹かせる').onChange(v => { U.uWind.value = v ? P.wind : 0; shadowDirty = true; });
g4.add(P, 'wind', 0, 2, 0.01).name('風の強さ').onChange(v => { U.uWind.value = P.windOn ? v : 0; shadowDirty = true; });
g4.add(P, 'windSpeed', 0, 3, 0.01).name('風の速さ');
g4.add(P, 'gust', 0, 1, 0.01).name('突風の強弱').onChange(v => U.uGust.value = v);
g4.add(P, 'windDir', 0, 360, 1).name('風向き (°)').onChange(setDir);
g4.add(P, 'trunkSway', 0, 3, 0.01).name('幹のしなり（骨）');
g4.add(P, 'limbSway', 0, 3, 0.01).name('主枝の揺れ（骨）');
g4.add(P, 'branchSway', 0, 3, 0.01).name('細い枝のそよぎ').onChange(v => U.uBranch.value = v);
g4.add(P, 'leafFlutter', 0, 2, 0.01).name('葉のそよぎ').onChange(v => U.uLeaf.value = v);
g4.add(P, 'showBones').name('骨を表示').onChange(v => { if (windHelper) { windHelper.visible = v; windShowBones(); } });
g4.add(P, 'exportBones').name('glb に骨を含める');
const g5 = gui.addFolder('詳細設定');
g5.add(P, 'person').name('大きさの目安（1.7mの人）').onChange(v => { person.visible = v; shadowDirty = true; });
g5.add(P, 'radial', 4, 16, 1).name('断面の分割数').onFinishChange(re);
g5.close();
g3.add(P, 'textures').name('樹皮と葉の質感').onChange(() => { syncOptions(); rebuild(); });
g3.close(); g4.close();
syncOptions();
