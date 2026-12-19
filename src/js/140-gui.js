/* ---------- 育成・造形・手描き・環境 ---------- */
const gui=new GUI({title:'パラメータ'});
if(innerWidth<600) gui.close();
const re=()=>schedule(false), reF=()=>schedule(true);
const tabs=document.createElement('div');
tabs.className='arbora-tabs';
gui.$children.prepend(tabs);
const measures=$('treeMetrics');
const pages=[];
function page(name,hint){
  const group=gui.addFolder(name);
  group.$title.hidden=true;
  group.domElement.classList.add('arbora-page');
  const tip=document.createElement('div');
  tip.className='arbora-hint';
  tip.textContent=hint;
  group.$children.append(tip);
  const button=document.createElement('button');
  button.type='button';
  button.textContent=name;
  tabs.append(button);
  pages.push({group,button});
  button.onclick=()=>{
    for(const item of pages){
      const active=item.group===group;
      item.group.show(active);
      item.button.setAttribute('aria-pressed',String(active));
    }
  };
  return group;
}
const growthUI=page('育成','手描きは樹種ごとに保持されます。シードや樹齢を変えて比較できます。');
const shape=page('造形','1倍が自然な寸法です。枝のつながりと葉の配置を保ちます。');
const drawing=page('手描き','現在の木の育成・造形・手描きを保存できます。ページを閉じる前に保存してください。');
const sceneUI=page('環境','風・光・表示を調整します。');
function refresh(){
  syncOptions();
  gui.controllersRecursive().forEach(c=>c.updateDisplay());
}
const slider=(group,key,min,max,label,fn=re,step=0.01)=>
  group.add(P,key,min,max,step).name(label).onFinishChange(fn);
function applyTreeChange(keepNewAge=false){
  stopGrowth(!keepNewAge);
  rootEditor.close(); SK.close(); TC.close(); refresh(); reF();
}
growthUI.add(P,'species',Object.keys(SPECIES)).name('樹種').onChange(v=>{
  Object.assign(P,speciesDefaults(v));
  applyTreeChange(true);
});
const ageCtl=slider(growthUI,'age',1,150,'樹齢（年）',()=>applyTreeChange(true),1);
slider(growthUI,'seed',1,9999,'個体（シード）',()=>applyTreeChange(),1);
slider(growthUI,'density',0.5,1.6,'枝の密度',reF);
growthUI.add(P,'breakage').name('成長中の枝折れ').onChange(reF);
const blossomCtl=growthUI.add(P,'blossom').name('サクラの満開').onChange(()=>{syncOptions();re();});
slider(shape,'heightScale',0.65,1.5,'樹高（倍）');
slider(shape,'widthScale',0.55,1.65,'樹冠の幅（倍）');
slider(shape,'crownDepth',0.6,1.4,'樹冠の厚み');
slider(shape,'branchDrop',-1,1,'枝先（上げる ↔ 垂らす）');
const woodUI=shape.addFolder('幹と根').close();
slider(woodUI,'trunkThick',0.3,3,'幹の太さ（倍）');
const bendCtl=slider(woodUI,'trunkBend',0,3,'幹の曲がり');
slider(woodUI,'knobby',0,6,'幹と枝の節・うねり');
slider(woodUI,'barkRelief',0,2,'樹皮の凹凸（倍）');
slider(woodUI,'rootThick',0.2,3,'根張り');
slider(woodUI,'rootExpose',0,3,'根の露出');
const foliage=shape.addFolder('葉と花').close();
foliage.add(P,'leaves').name('葉・花を表示').onChange(()=>{syncOptions();re();});
const amountCtl=slider(foliage,'leafAmount',0,2.5,'葉の量');
const sizeCtl=slider(foliage,'leafSize',0.05,0.6,'葉の大きさ（m）');
shape.add({reset(){
  const defaults=speciesDefaults(P.species);
  for(const c of shape.controllersRecursive()) if(c.object===P) P[c.property]=defaults[c.property]??true;
  refresh(); reF();
}},'reset').name('造形だけを標準に戻す');
drawing.add({edit:()=>{rootEditor.close(); TC.open();}},'edit').name('幹のパスを編集');
const rootBtn=drawing.add({edit:()=>rootEditor.open()},'edit').name('主根を編集');
const tcCtl=drawing.add(P,'useTrunkCurve').name('パスを使う').onChange(()=>{tcShow();re();});
const tcModeCtl=drawing.add(P,'trunkCurveMode',{'枝葉を保つ':'bend','育て直す':'guide'}).name('パスの反映').onChange(()=>{tcShow();TC.redraw();re();});
const crownBtn=drawing.add({edit:()=>{rootEditor.close();if(innerWidth<600)gui.close();SK.open();}},'edit').name('樹冠の輪郭を描く');
const crownCtl=drawing.add(P,'useCrown').name('輪郭に合わせる').onChange(reF);
const projectFile=document.createElement('input');
projectFile.type='file';
projectFile.accept='.json,application/json';
projectFile.onchange=async()=>{
  const file=projectFile.files[0];
  projectFile.value='';
  if(!file) return;
  if(file.size>1024*1024) return alert('1 MB以下の樹形JSONを選んでください。');
  try {
    treeProject.restore(await file.text());
  } catch {
    return alert('樹形を読み込めませんでした。JSONの内容とバージョンを確認してください。');
  }
  applyTreeChange(true);
};
drawing.add({save(){
  const a=document.createElement('a');
  const blob=new Blob([treeProject.save()],{type:'application/json'});
  a.href=URL.createObjectURL(blob);
  a.download='Arbora-'+P.species+'-'+P.seed+'.json';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}},'save').name('現在の木を保存（JSON）');
drawing.add({load:()=>projectFile.click()},'load').name('木を読み込む（JSON）');
const clearDrawing=drawing.add({clear(){
  if(!confirm(P.species+'の全シードの根・幹・樹冠の編集を消しますか？')) return;
  treeProject.clear();
  applyTreeChange();
}},'clear').name('この樹種の手描きを消去');
function tcShow(){
  rootBtn.show(P.roots);
  clearDrawing.show(!!(P.trunkCurve || P.crown || P.rootEdits.length));
  const active=!!P.trunkCurve && P.useTrunkCurve;
  tcCtl.show(!!P.trunkCurve);
  tcModeCtl.show(active);
  bendCtl.show(!(active && P.trunkCurveMode==='guide'));
}
sceneUI.add(P,'person').name('人型（1.7m）').onChange(v=>{person.visible=v;shadowDirty=true;});
sceneUI.add(P,'roots').name('根を表示').onChange(()=>{rootEditor.close();syncOptions();re();});
sceneUI.add(P,'textures').name('樹皮と葉の質感').onChange(re);
sceneUI.add(P,'hdriBg').name('空を表示').onChange(applyBackground);
sceneUI.add(P,'hdri',Object.keys(HDRIS)).name('環境光').onChange(setHDRI);
sceneUI.add(P,'envLight',0,2,0.01).name('光の強さ').onChange(v=>envProbe.intensity=v);
const windUI=sceneUI.addFolder('風').close();
windUI.add(P,'windOn').name('風揺れ').onChange(v=>{U.uWind.value=v?P.wind:0;shadowDirty=true;});
windUI.add(P,'wind',0,2,0.01).name('強さ').onChange(v=>{U.uWind.value=P.windOn?v:0;shadowDirty=true;});
windUI.add(P,'windDir',0,360,1).name('風向き（°）').onChange(setDir);
function syncOptions(){
  const cherry=P.species==='サクラ', bloom=cherry && P.blossom;
  blossomCtl.show(cherry);
  amountCtl.name(bloom?'花の量':'葉の量').show(P.leaves);
  sizeCtl.show(P.leaves && !bloom);
  for(const c of woodUI.controllers) if(c.property.startsWith('root')) c.show(P.roots);
  crownBtn.show(SPECIES[P.species].kind!=='conifer');
  crownCtl.show(!!P.crown && SPECIES[P.species].kind!=='conifer');
  tcShow();
}
syncOptions();
pages[0].button.click();
