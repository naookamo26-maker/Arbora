/* ---------- GUI ---------- */
const gui = new GUI({ title: 'パラメータ' });
if (innerWidth < 600) gui.close();
const re = () => schedule(false), reF = () => schedule(true);
const refresh = () => gui.controllersRecursive().forEach(c => c.updateDisplay());
gui.add(P, 'species', Object.keys(SPECIES)).name('樹種').onChange(v => { Object.assign(P, speciesDefaults(v)); resetCrown(); resetTrunkCurve(); leaderCtl.show(SPECIES[v].kind !== 'conifer'); openCtl.show(SPECIES[v].kind !== 'conifer'); sunCtl.show(SPECIES[v].kind !== 'conifer'); crownBtn.show(SPECIES[v].kind !== 'conifer'); crownCtl.show(SPECIES[v].kind !== 'conifer' && !!P.crown); if (SPECIES[v].kind === 'conifer') SK.close(); refresh(); reF(); });
const ageCtl = gui.add(P, 'age', 1, 150, 1).name('樹齢（年）').onFinishChange(reF);
gui.add(P, 'seed', 1, 9999, 1).name('種（シード）').onFinishChange(() => { resetCrown(); resetTrunkCurve(); re(); });
gui.add(P, 'upright', 0, 1, 0.01).name('枝の立ち上がり（縦長さ）').onFinishChange(reF);
const leaderCtl = gui.add(P, 'leader', 0, 1, 0.01).name('主幹の強さ（円錐への近さ）').onFinishChange(reF);
const openCtl = gui.add(P, 'open', 0, 1, 0.01).name('孤立木（周りの開け具合）').onFinishChange(reF);
const sunCtl = gui.add(P, 'sunTop').name('太陽を真上に（回転して置いても自然）').onChange(reF);
leaderCtl.show(SPECIES[P.species].kind !== 'conifer'); sunCtl.show(SPECIES[P.species].kind !== 'conifer'); openCtl.show(SPECIES[P.species].kind !== 'conifer');
gui.add(P, 'rough', 0, 1, 0.01).name('輪郭の乱れ').onFinishChange(re);
gui.add(P, 'prune', 0, 1, 0.01).name('日陰の枝の枯れ落ち').onFinishChange(re);
gui.add(P, 'density', 0.4, 2, 0.01).name('枝の密度').onFinishChange(re);
gui.add(P, 'tipDensity', 0.5, 3, 0.01).name('枝先の密度（小枝の増え方）').onFinishChange(re);
gui.add(P, 'leafAmount', 0, 2.5, 0.01).name('葉の量').onFinishChange(re);
gui.add(P, 'photoLeaf').name('葉に写真素材を使う（卵形の葉）').onChange(() => rebuild());
gui.add(P, 'twigs').name('葉を小枝ごとに付ける').onChange(() => rebuild());
const bendCtl = gui.add(P, 'bend', 0, 1.5, 0.01).name('枝のしなり（重さで垂れる）').onFinishChange(reF);
gui.add(P, 'trunkBend', 0, 3, 0.01).name('幹の曲がり（ゆるい弧）').onFinishChange(re);
gui.add(P, 'knobby', 0, 3, 0.01).name('幹の凸凹（ふくらみ・ゆがみ）').onFinishChange(re);
const crownBtn = gui.add({ f: () => SK.open() }, 'f').name('樹冠の輪郭を描く…');
const crownCtl = gui.add(P, 'useCrown').name('描いた輪郭に合わせて育てる').onChange(reF);
crownBtn.show(SPECIES[P.species].kind !== 'conifer'); crownCtl.show(SPECIES[P.species].kind !== 'conifer' && !!P.crown);
// 幹のカーブ（155-trunk-curve.js）。針葉樹でも使える
gui.add({ f: () => TC.open() }, 'f').name('幹をカーブで調整する…');
const tcCtl = gui.add(P, 'useTrunkCurve').name('幹のカーブに沿って育てる').onChange(re);
const tcModeCtl = gui.add(P, 'trunkCurveMode', { '木全体を曲げる': 'bend', '幹の育ち方だけを導く': 'guide' }).name('カーブの効かせ方').onChange(() => { tcShow(); TC.redraw(); re(); });
const tcFollowCtl = gui.add(P, 'trunkFollow', 0, 1, 0.01).name('カーブに沿う強さ（幹の育ち方）').onFinishChange(re);
const tcShow = () => { const on = !!P.trunkCurve; tcCtl.show(on); tcModeCtl.show(on); tcFollowCtl.show(on && P.trunkCurveMode === 'guide'); };
tcShow();
// 根（055-roots.js）。値は樹種ごとの標準に掛ける倍率
const gR = gui.addFolder('根'); gR.close();
gR.add(P, 'roots').name('根を表示').onChange(re);
gR.add(P, 'rootExpose', 0, 3, 0.01).name('地表に見える範囲').onFinishChange(re);
gR.add(P, 'rootRise', 0, 3, 0.01).name('根張りが幹を上る高さ').onFinishChange(re);
gR.add(P, 'rootLift', 0, 2, 0.01).name('地面からの浮き上がり').onFinishChange(re);
gR.add(P, 'rootSurface', { '平らな地面': 'ground', '岩の上（試作）': 'rock' }).name('根を這わせる地形').onChange(() => { rockShow(); re(); });
const rockHCtl = gR.add(P, 'rockH', 0.3, 4, 0.05).name('岩の高さ（m）').onFinishChange(re);
const rockWCtl = gR.add(P, 'rockW', 0.8, 6, 0.05).name('岩の半径（m）').onFinishChange(re);
const rockShow = () => { rockHCtl.show(P.rootSurface === 'rock'); rockWCtl.show(P.rootSurface === 'rock'); };
rockShow();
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
g5.add(P, 'tropism', -0.5, 0.6, 0.01).name('枝の上向き傾向').onFinishChange(re);
g5.add(P, 'jitter', 0, 0.5, 0.01).name('枝のゆらぎ').onFinishChange(re);
g5.add(P, 'leaves').name('葉を表示').onChange(re);
g5.add(P, 'person').name('大きさの目安（1.7mの人）').onChange(v => { person.visible = v; shadowDirty = true; });
g5.add(P, 'leafSize', 0.05, 0.6, 0.01).name('葉の大きさ (m)').onFinishChange(re);
g5.add(P, 'clumpSize', 0.3, 2, 0.05).name('葉の房の大きさ (m)').onFinishChange(re);
g5.add(P, 'leafZone', 1, 8, 1).name('葉をつける範囲（枝先から）').onFinishChange(re);
g5.add(P, 'leafTilt', 10, 90, 1).name('葉と枝の角度 (°)').onFinishChange(re);
g5.add(P, 'leafDroop', 0, 1, 0.01).name('葉の垂れ下がり').onFinishChange(re);
g5.add(P, 'twig', 0.003, 0.03, 0.001).name('枝先の半径 (m)').onFinishChange(re);
g5.add(P, 'exponent', 1.8, 3.2, 0.05).name('パイプ指数（太さの増え方）').onFinishChange(re);
g5.add(P, 'flare', 0, 2, 0.05).name('根元の張り出し（樹種比）').onFinishChange(re);
g5.add(P, 'radial', 4, 16, 1).name('断面の分割数').onFinishChange(re);
g5.close();
const g6 = gui.addFolder('マテリアル（Tessera）');
g6.add(P, 'textures').name('樹皮と葉にテクスチャを使う').onChange(() => rebuild());
const openMat = kind => {
  const d = $('matdlg'); d.dataset.kind = kind; d.style.display = 'grid';
  $('matttl').textContent = (kind === 'bark' ? '樹皮' : '葉') + 'のノードグラフ（' + (MAT.custom[kind] ? '貼り付けたグラフ' : presetName(kind) ? 'Tessera の作例 ' + presetName(kind) : P.species + 'の標準') + '）';
  $('mattext').value = JSON.stringify(matGraph(kind), null, 1); $('matmsg').textContent = '';
};
g6.add({ f: () => openMat('bark') }, 'f').name('樹皮のグラフを見る・貼る');
g6.add({ f: () => openMat('leaf') }, 'f').name('葉のグラフを見る・貼る');
g6.close();
$('matclose').onclick = () => $('matdlg').style.display = 'none';
$('matcopy').onclick = async () => { try { await navigator.clipboard.writeText($('mattext').value); $('matmsg').textContent = 'コピーしました'; } catch { $('mattext').select(); $('matmsg').textContent = '選択しました。Ctrl+C でコピーしてください'; } };
$('matreset').onclick = () => { const k = $('matdlg').dataset.kind; MAT.custom[k] = null; P.textures = true; refresh(); rebuild(); openMat(k); $('matmsg').textContent = '樹種の標準に戻しました'; };
$('matapply').onclick = () => {
  const k = $('matdlg').dataset.kind;
  try {
    const g = JSON.parse($('mattext').value);
    if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.links)) throw new Error('nodes と links が必要です');
    TX.evaluate(g, 64);   // 先に小さく試して、未対応のノードがないか確かめる
    MAT.custom[k] = g; P.textures = true; refresh(); rebuild(); $('matmsg').textContent = '適用しました';
  } catch (e) { $('matmsg').textContent = '適用できませんでした：' + e.message; }
};

