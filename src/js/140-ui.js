/* ---------- モード・パラメータ欄・ツールバー・視点 ----------
   画面の右端のモード（生成・幹・樹冠・根・環境）を選ぶと、パラメータ欄がそのモードのページに切り替わる。
   スマホではモードが下のタブ、パラメータ欄が下から引き出すシートになる（style.css）。 */
// 作り直してもカメラはそのまま（視点を合わせるのは起動直後と「全体」ボタンだけ）
const re=()=>schedule(false);
const measures=$('treeMetrics');
const K=UIKit;
const isMobile=()=>matchMedia('(max-width:760px)').matches;
// モードのアイコン（24×24、線は文字色）
const MODE_ICONS=Object.fromEntries(Object.entries({
  generate:'<path d="M12 21v-9"/><path d="M12 12c0-4 3-6 7-6 0 4-3 6-7 6z"/><path d="M12 14c0-3-2.5-5-6-5 0 3 2.5 5 6 5z"/>',
  trunk:'<path d="M10 3c0 6-1 11-4 17"/><path d="M14 3c0 6 1 11 4 17"/><path d="M4 21h16"/><path d="M12 9l3-3"/>',
  crown:'<path d="M7 16a4 4 0 0 1-.5-8A5.5 5.5 0 0 1 17 7.5a4.25 4.25 0 0 1 0 8.5z"/><path d="M12 16v5"/><path d="M12 18l-2-2"/>',
  roots:'<path d="M2 9h20" stroke-dasharray="2 2.5"/><path d="M10.5 3v6M13.5 3v6"/><path d="M11 9c-1 3-4 5-8 6"/><path d="M13 9c1 3 4 5 8 6"/><path d="M11.5 9c0 4-1 8-3 11"/><path d="M12.5 9c0 4 1 8 3 11"/>',
  scene:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
}).map(([k,d])=>[k,'<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>']));
const UI=(()=>{
  const modes=[], inspector=$('inspector');
  let current=null, ready=false;
  // 別のモードへ移るときは、そのモード以外の編集画面を閉じる（start のあとだけ。TC などはこのファイルより後で定義する）
  const editors={trunk:()=>TC.close(), crown:()=>SK.close(), roots:()=>rootEditor.close()};
  function mode(id,label,hint){
    const page=K.el('section',{className:'page'});
    if(hint) page.append(K.el('p',{className:'hint',textContent:hint}));
    $('pages').append(page);
    // PCはアイコンだけ（名前はツールチップと読み上げ）、スマホはアイコンの下に小さく名前を出す
    const button=K.el('button',{type:'button',title:label});
    button.innerHTML=MODE_ICONS[id]+'<span>'+label+'</span>';
    button.setAttribute('aria-label',label);
    button.setAttribute('aria-pressed','false');
    button.onclick=()=>{
      // 選択中のモードをもう一度押すと、パラメータ欄を畳む・開く
      if(current?.id===id) return sheet(inspector.classList.contains('closed'));
      setMode(id); sheet(true);
    };
    $('modes').append(button);
    modes.push({id,label,page,button});
    return page;
  }
  function setMode(id){
    const m=modes.find(x=>x.id===id);
    if(!m) return;
    if(ready) for(const [key,close] of Object.entries(editors)) if(key!==id) close();
    current=m;
    for(const x of modes){
      x.page.classList.toggle('on',x===m);
      x.button.setAttribute('aria-pressed',String(x===m));
    }
    $('modetitle').textContent=m.label;
  }
  function sheet(open){
    inspector.classList.toggle('closed',!open);
    const b=$('sheetbtn');
    b.setAttribute('aria-expanded',String(open));
    b.textContent=open?'▾':'▴';
    b.title=open?'畳む':'開く';
    // PCでは畳むと3Dビューを右端まで広げる（style.css の .panel-closed）
    document.documentElement.classList.toggle('panel-closed',!open);
  }
  $('sheetbtn').onclick=()=>sheet(inspector.classList.contains('closed'));
  // スマホでは、シートの高さだけ3Dビューを縮めて、木がシートに隠れないようにする
  new ResizeObserver(()=>document.documentElement.style.setProperty('--sheet',isMobile()?inspector.offsetHeight+'px':'0px')).observe(inspector);
  // 編集画面を開くときは、そのモードへ移ってシートを開き、パネルが見える位置まで送る
  function reveal(id,panel){
    setMode(id); sheet(true);
    requestAnimationFrame(()=>panel.scrollIntoView({block:'nearest'}));
  }
  return {mode,setMode,sheet,reveal,start(){ ready=true; }};
})();

function refresh(){
  syncOptions();
  K.refreshAll();
}
function applyTreeChange(keepNewAge=false){
  stopGrowth(!keepNewAge);
  rootEditor.close(); SK.close(); TC.close(); refresh(); re();
}
// 標準値は樹種ごとの初期値（010-params.js の speciesDefaults）
const def=key=>()=>speciesDefaults(P.species)[key];
// 骨格か葉の配置が変わる値は、ドラッグ中に簡易表示で追従する（132-tree-preview.js）。節・樹皮・根は対象外
const SKELETON_KEYS=new Set(['age','seed','density','heightScale','widthScale','trunkThick','trunkBend','trunkLean','trunkLeanDir','crownDepth','branchDrop','leafAmount','leafSize']);
const slider=(page,key,min,max,label,onChange=re,step=0.01,useDefault=true)=>
  K.slider(page,P,key,{min,max,step,label,onChange,onDrag:SKELETON_KEYS.has(key)?treePreview.drag(key):null,def:useDefault?def(key):null});
function resetButton(page,keys){
  K.button(page,'このページの形を標準に戻す',()=>{
    const d=speciesDefaults(P.species);
    for(const k of keys) if(k in d) P[k]=d[k];
    refresh(); re();
  });
}

/* ---------- 生成 ---------- */
const generateUI=UI.mode('generate','生成','樹種と樹齢を決め、「別のシード」で気に入る個体を探します。');
K.select(generateUI,P,'species',{label:'樹種',options:Object.keys(SPECIES),onChange:v=>{
  Object.assign(P,speciesDefaults(v));
  applyTreeChange(true);
}});
const ageCtl=slider(generateUI,'age',1,150,'樹齢（年）',()=>applyTreeChange(true),1);
slider(generateUI,'seed',1,9999,'シード',()=>editHistory.seedSlid(),1,false);
generateUI.append(K.el('div',{id:'seedhist',className:'chips',hidden:true}));
slider(generateUI,'density',0.5,1.6,'枝の密度',re);
K.toggle(generateUI,P,'breakage',{label:'成長中の枝折れ',onChange:re});
const blossomCtl=K.toggle(generateUI,P,'blossom',{label:'満開にする（サクラ）',onChange:()=>{syncOptions();re();}});
const veteranUI=K.section(generateUI,'経年変化と剪定');
const agedHint=K.el('p',{className:'hint'});
veteranUI.append(agedHint);
// 以前の保存データは、当時の「古木」のオン・オフのまま開く。樹齢に連動させるかは、ここで選んでもらう
const agedButton=K.button(veteranUI,'樹齢に合わせて変化させる',()=>{
  if(!P.veteran) P.pruneYear=0;   // オフの木では使われていなかった剪定の年を、急に効かせない
  P.veteran='age';
  refresh(); re();
},{main:true});
const pruneCtl=slider(veteranUI,'pruneYear',0,150,'剪定する樹齢（0で無効）',re,1,false);
const woundHint=K.el('p',{className:'hint',textContent:'指定した年に下枝を1本選びます。適した枝がない場合は剪定しません。大きな傷は年数が経つと空洞になることがあります。'});
veteranUI.append(woundHint);
const sizeUI=K.section(generateUI,'大きさ');
slider(sizeUI,'heightScale',0.65,1.5,'樹高（倍）');
slider(sizeUI,'widthScale',0.55,1.65,'樹冠の幅（倍）');
resetButton(sizeUI,['heightScale','widthScale','density']);
const dataUI=K.section(generateUI,'編集データ',{open:false});
dataUI.append(K.el('p',{className:'hint',textContent:'幹と樹冠の編集は樹種ごと、主根の編集はシードごとに残ります。'+(isMobile()?'スマホでは自動保存しないので、開き直すと最初からです。':'作業は自動で保存され、開き直すと続きから始まります。')+'別の環境へ持っていくときは、PCの「保存」でJSONに残してください。'}));
const clearDrawing=K.button(dataUI,'この樹種の編集をすべて消す',async()=>{
  if(!await K.ask(P.species+'の全シードの根・幹・樹冠の編集を消しますか？',{ok:'消す',danger:true})) return;
  treeProject.clear(); SK.discard(P.species);
  applyTreeChange();
});
if(!isMobile()) K.button(dataUI,'最初からやり直す（自動保存を消す）',()=>editHistory.reset());

/* ---------- 幹 ---------- */
const trunkUI=UI.mode('trunk','幹','幹の太さ・傾き・曲がりを決め、カーブで大きなラインを描きます。傾きと向き（度）は、自動ならシードで変わり、動かすと固定します。');
slider(trunkUI,'trunkThick',0.3,3,'幹の太さ（倍）');
// 自動の間は、出来上がった木で測った値を見せる。動かすと固定し、シードを変えても残る（039-trunk-lean.js）
const leanSlider=(key,max,label,part)=>K.slider(trunkUI,P,key,{min:0,max,step:1,label,onChange:re,onDrag:treePreview.drag(key),auto:()=>tree?.lean?.[part]??0});
const leanCtls=[leanSlider('trunkLean',40,'幹の傾き','deg'),leanSlider('trunkLeanDir',360,'傾く向き','dir')];
const bendCtl=slider(trunkUI,'trunkBend',0,3,'幹の曲がり');
slider(trunkUI,'knobby',0,6,'幹と枝の節・うねり');
slider(trunkUI,'barkRelief',0,2,'樹皮の凹凸（倍）');
resetButton(trunkUI,['trunkThick','trunkBend','trunkLean','trunkLeanDir','knobby','barkRelief']);
const curveUI=K.section(trunkUI,'幹のカーブ');
K.button(curveUI,'カーブを編集',()=>{ UI.reveal('trunk',$('tcpanel')); TC.open(); },{main:true});
const tcCtl=K.toggle(curveUI,P,'useTrunkCurve',{label:'カーブを使う',onChange:()=>{tcShow();re();}});
const tcModeCtl=K.select(curveUI,P,'trunkCurveMode',{label:'カーブの反映',options:{'枝葉を保つ':'bend','育て直す':'guide'},
  onChange:()=>{tcShow();TC.redraw();re();}});
curveUI.append($('tcpanel'));

/* ---------- 樹冠 ---------- */
const crownUI=UI.mode('crown','樹冠','樹冠の厚みと枝先の向き、葉と花の量を調整します。');
slider(crownUI,'crownDepth',0.6,1.4,'樹冠の厚み');
slider(crownUI,'branchDrop',-1,1,'枝先（上げる ↔ 垂らす）');
resetButton(crownUI,['crownDepth','branchDrop','leafAmount','leafSize']);
const foliage=K.section(crownUI,'葉と花');
// 作ってある葉は隠す・出すだけで、木は作り直さない（130-rebuild.js の setLeavesShown）
K.toggle(foliage,P,'leaves',{label:'葉・花を表示',onChange:()=>{syncOptions();setLeavesShown();}});
const amountCtl=slider(foliage,'leafAmount',0,2.5,'葉の量');
const sizeCtl=slider(foliage,'leafSize',0.02,0.6,'葉の大きさ（m）',undefined,0.005);
const outlineUI=K.section(crownUI,'樹冠の輪郭');
outlineUI.append(K.el('p',{className:'hint',textContent:'正面から見た外形を描くと、その内側だけで枝を育てます（広葉樹のみ）。'}));
K.button(outlineUI,'輪郭を描く',()=>{ rootEditor.close(); UI.reveal('crown',$('sketch')); SK.open(); },{main:true});
const crownCtl=K.toggle(outlineUI,P,'useCrown',{label:'輪郭に合わせる',onChange:()=>{tcShow();re();}});
outlineUI.append($('sketch'));

/* ---------- 根 ---------- */
const rootsUI=UI.mode('roots','根','根張りと地表への露出を決め、主根を1本ずつ調整します。');
K.toggle(rootsUI,P,'roots',{label:'根を表示',onChange:()=>{rootEditor.close();syncOptions();re();}});
const rootCtls=[slider(rootsUI,'rootThick',0.2,3,'根張り'),slider(rootsUI,'rootExpose',0,3,'根の露出')];
const mossUI=K.section(rootsUI,'苔');
K.toggle(mossUI,P,'mossEnabled',{label:'苔を生成',onChange:re});
K.slider(mossUI,P,'mossHeight',{min:.2,max:4,step:.1,label:'苔が届く高さ（m）',def:()=>1.8,onChange:re});
K.slider(mossUI,P,'mossDensity',{min:0,max:150,step:5,label:'苔の密度（%）',def:()=>100,onChange:re});
const rootEditUI=K.section(rootsUI,'主根の編集');
const rootBtn=K.button(rootEditUI,'主根を編集',()=>{ TC.close(); SK.close(); UI.reveal('roots',rootEditUI); rootEditor.open(); },{main:true});

/* ---------- 環境 ---------- */
const sceneUI=UI.mode('scene','環境','地面・風・光・表示を調整します。地面の起伏は根の形に効くので木の設定として保存し、風・光・表示は保存しません。');
K.toggle(sceneUI,P,'person',{label:'人型（1.7m）',onChange:v=>{person.visible=v;shadowDirty=true;}});
K.toggle(sceneUI,P,'hdriBg',{label:'空を表示',onChange:()=>setHDRI(P.hdri)});
K.select(sceneUI,P,'hdri',{label:'環境光',options:Object.keys(HDRIS),onChange:setHDRI});
K.slider(sceneUI,P,'envLight',{min:0,max:2,label:'光の強さ',onChange:v=>envProbe.intensity=v});
// 表示：テクスチャの有無（なしは質感も色も外した無彩色）と、ワイヤーフレーム（面の上に辺の線を重ねる）を別々に切り替える。
// どちらもマテリアルと描き方だけを変える（木は作り直さない）
const displayUI=K.section(sceneUI,'表示');
K.toggle(displayUI,P,'textures',{label:'テクスチャ',onChange:()=>{ applyTextures(); treePreview.recolor(); petals.recolor(); }});
K.select(displayUI,uvChecker,'cells',{label:'UVチェッカー',options:{
  'オフ':0,'矢印 3×3':3,'矢印 6×6':6,'矢印 12×12':12
},onChange:updateChecker});
// 書き出す形を画面で確かめる（112-leaf-lod.js）
K.select(displayUI,leafView,'level',{label:'葉・花の細かさ',options:{'距離で自動':-1,...EXPORT_LEVELS}});
K.toggle(displayUI,P,'wire',{label:'ワイヤーフレーム',onChange:applyShading});
K.toggle(displayUI,P,'shadows',{label:'影',onChange:applyShading});
// 満開のサクラのときだけ出す。木は作り直さない（175-petals.js）
const petalCtl=K.toggle(displayUI,P,'petals',{label:'花びらを舞わせる',onChange:()=>petals.sync()});
// 地面の起伏：根は地面に沿って伸びる（055-roots.js の ROOT_SURFACES.ground）ので、変えると根を作り直す
const groundUI=K.section(sceneUI,'地面');
slider(groundUI,'groundRelief',0,1,'地面の起伏');
const windUI=K.section(sceneUI,'風');
K.toggle(windUI,P,'windOn',{label:'風揺れ',onChange:v=>{U.uWind.value=v?P.wind:0;shadowDirty=true;}});
K.slider(windUI,P,'wind',{min:0,max:2,label:'強さ',onChange:v=>{U.uWind.value=P.windOn?v:0;shadowDirty=true;}});
K.slider(windUI,P,'windDir',{min:0,max:360,step:1,label:'風向き（°）',onChange:setDir});

function tcShow(){
  rootBtn.show(P.roots);
  clearDrawing.show(!!(P.trunkCurve || P.crown || P.rootEdits.length));
  const active=!!P.trunkCurve && P.useTrunkCurve;
  tcCtl.show(!!P.trunkCurve);
  tcModeCtl.show(active);
  const guided=active && P.trunkCurveMode==='guide';
  bendCtl.show(!guided);
  // 道しるべのカーブと樹冠の輪郭は、幹の向きを自分で決める
  for(const c of leanCtls) c.show(!guided && !(P.crown && P.useCrown));
}
function syncOptions(){
  const cherry=P.species==='サクラ', bloom=cherry && P.blossom;
  const conifer=SPECIES[P.species].kind==='conifer';
  blossomCtl.show(cherry);
  petalCtl.show(bloom && P.leaves);
  amountCtl.name(bloom?'花の量':'葉の量').show(P.leaves);
  sizeCtl.name(conifer?'小枝の長さ（m）':P.species==='マツ'?'針葉の長さ（m）':'葉の大きさ（m）').show(P.leaves && !bloom);
  const linked=P.veteran==='age';
  agedHint.textContent=linked ? '樹齢が進むと、枯れ枝・枝の落ちた跡・空洞・萌芽が少しずつ増えます。始まる樹齢の目安は'+P.species+'で'+VETERAN_AGES[P.species][0]+'年ごろです。' :
    '以前の設定（古木'+(P.veteran?'オン':'オフ')+'）のまま表示しています。';
  agedButton.show(!linked);
  pruneCtl.show(!!P.veteran); woundHint.hidden=!P.veteran;
  for(const c of rootCtls) c.show(P.roots);
  rootEditUI.hidden=!P.roots;
  outlineUI.hidden=conifer;
  crownCtl.show(!!P.crown);
  tcShow();
}

/* ---------- ファイル（PCのみ） ---------- */
const projectFile=K.el('input',{type:'file',accept:'.json,application/json'});
projectFile.onchange=async()=>{
  const file=projectFile.files[0];
  projectFile.value='';
  if(!file) return;
  if(file.size>1024*1024) return K.tell('1 MB以下の樹形JSONを選んでください。');
  try {
    treeProject.restore(await file.text());
  } catch {
    return K.tell('樹形を読み込めませんでした。JSONの内容とバージョンを確認してください。');
  }
  SK.discard(P.species);
  applyTreeChange(true);
  $('msg').textContent=file.name+' を開きました';
};
$('open').onclick=()=>projectFile.click();
$('save').onclick=()=>{
  const a=document.createElement('a');
  const blob=new Blob([treeProject.save()],{type:'application/json'});
  a.href=URL.createObjectURL(blob);
  a.download='Arbora-'+P.species+'-'+P.seed+'.json';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  $('msg').textContent=a.download+' を保存しました';
};

/* ---------- 視点 ---------- */
const treeTop=()=>{ let t=0; if(tree) for(const y of tree.py) t=Math.max(t,y); return t; };
function viewFrom(axis){
  const distance=camera.position.distanceTo(controls.target);
  camera.position.set(...axis).setLength(distance).add(controls.target);
  controls.update();
}
const views={
  fit:()=>{ if(tree) frameTree(treeTop()); },
  front:()=>viewFrom([0,0,1]),
  side:()=>viewFrom([1,0,0]),
  top:()=>viewFrom([0,1,.00001]),
  up:()=>{
    if(!tree) return;
    const top=treeTop(), r=Math.max(1.2,(tree.width||4)*.16);
    controls.target.set(0,top*.62,0);
    camera.position.set(r*.8,1.6,r*.6);
    controls.update();
  },
};
for(const b of $('views').querySelectorAll('button')) b.onclick=()=>views[b.dataset.view]();

/* ---------- 状態バーの詳細・使い方 ---------- */
$('detailbtn').onclick=()=>{
  const d=$('details'); d.hidden=!d.hidden;
  $('detailbtn').setAttribute('aria-expanded',String(!d.hidden));
};
$('helpbtn').onclick=()=>$('help').showModal();
$('cancelbuild').onclick=()=>cancelBuild();

$('autosavehelp').textContent=isMobile()?'スマホでは自動保存しないので、開き直すと最初からです。':'作業は自動で保存され、開き直すと続きから始まります。';

syncOptions();
UI.setMode('generate');
UI.sheet(!isMobile());
