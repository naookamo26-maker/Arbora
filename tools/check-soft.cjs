const THREE=require('three'),assert=require('node:assert/strict'),fs=require('fs');
const read=n=>fs.readFileSync(__dirname+'/../src/js/'+n+'.js','utf8');
const ui={},noop=()=>{},$=id=>id==='seedhist'?null:ui[id]??={classList:{add:noop,remove:noop}};
const canvas={style:{},addEventListener(k,f){this[k]=f},setPointerCapture:noop,
  getBoundingClientRect:()=>({width:400,height:400,left:0,top:0})};
const camera=new THREE.OrthographicCamera(-5,5,10,0,.1,100);
camera.position.z=10;camera.updateMatrixWorld();
const scope={THREE,$,camera,canvas,document:{querySelectorAll:()=>[],createElement:()=>({getContext:()=>new Proxy({},{get:()=>noop})})},
  scene:new THREE.Scene(),controls:{},innerWidth:800,tcShow:noop,refresh:noop,
  // 履歴は本物（145）を使う。自動保存はしない（スマホ扱い）
  isMobile:()=>true,addEventListener:noop,rootEditor:{close:noop},stopGrowth:noop,treePreview:{end:noop,trunk:noop,live:noop,request:noop},
  tree:null,grownNow:()=>null,modeler:{base:null,dragging:false,reset:noop,synced:()=>TC.synced(),leave:noop}};
const {P,TC,treeProject,trunkWeights,editHistory,speciesDefaults}=new Function(...Object.keys(scope),
  ['010-params','011-edit-state','041-grown-tree','012-soft','145-history','155-trunk-curve'].map(read).join('\n')+
  '\nfunction schedule(){ editHistory.record(); }\nconst applyTreeChange=schedule;'+
  '\nreturn {P,TC,treeProject,trunkWeights,editHistory,speciesDefaults}')( ...Object.values(scope));
P.trunkCurveMode='guide';
P.trunkCurve=P.trunkCurveRest=[[0,0,0],[0,2,0],[0,4,0],[0,6,0],[0,8,0]];
assert.deepEqual(trunkWeights(P.trunkCurve,2,{back:50,front:50,carry:false}),[0,.5,1,.5,0]);
assert.deepEqual(trunkWeights(P.trunkCurve,2,{back:0,front:50,carry:false}),[0,0,1,.5,0]);
assert.deepEqual(trunkWeights(P.trunkCurve,2,{back:50,front:0,carry:true}),[0,.5,1,1,1]);
editHistory.record();
TC.open();
function drag(layer,x,cancel=false){
  $('tclayer').value=layer; $('tclayer').onchange();
  const e={pointerId:1,button:0,clientX:x,clientY:240,stopImmediatePropagation:noop,preventDefault:noop};
  canvas.pointerdown(e); canvas.pointermove({...e,clientX:x+40});
  const type=cancel?'pointercancel':'pointerup';
  canvas[type]({...e,type});
}
drag('local',200);
assert.equal(P.trunkCurve[2][0],1);
drag('base',240);
const saved=treeProject.save();
treeProject.restore(saved);
$('tcflatten').onclick();
assert.deepEqual(P.trunkCurve.map(q=>q[0]),[0,.5,1,.5,0]);
editHistory.back();
assert.equal(treeProject.save(),saved);
editHistory.forward();
assert.equal(P.trunkLocal,null);
drag('local',240,true);
assert.equal(P.trunkCurve[2][0],1);
console.log('局所・全体・復元・解除・履歴・キャンセル OK');
editHistory.back();
$('tcadd').onclick();
assert.equal(P.trunkLocal.length,6);
$('tcdel').onclick();
assert.equal(P.trunkLocal.length,5);
editHistory.back();
editHistory.back();
assert.equal(treeProject.save(),saved);
TC.close();
P.trunkLocal=null;
P.trunkCurve=P.trunkCurveRest=[[0,0,0],[0,2,0],[0,4,0],[0,6,0],[0,8,0]];
editHistory.record();
TC.open();
function mode(v){$('tcaction').value=v; $('tcaction').onchange();}
function tap(y){
  const e={pointerId:1,button:0,clientX:200,clientY:y,stopImmediatePropagation:noop,preventDefault:noop};
  canvas.pointerdown(e); canvas.pointerup({...e,type:'pointerup'});
}
mode('pin'); tap(320);
const pinned=treeProject.save();
treeProject.clear(); treeProject.restore(pinned);
assert.deepEqual(P.trunkPins,[1]);
mode('multi'); tap(240); tap(160);
drag('base',200);
assert.deepEqual(P.trunkCurve.map(q=>q[0]),[0,0,1,1,.5]);
editHistory.back();
assert.deepEqual(P.trunkCurve,P.trunkCurveRest);
$('tcadd').onclick();
assert.deepEqual(P.trunkPins,[2]);
editHistory.back();
assert.deepEqual(P.trunkPins,[1]);
mode('pin'); tap(320);
assert.deepEqual(P.trunkPins,[]);
// 視点の切り替えは画面共通のボタンへ移した（140-ui.js）
console.log('固定・複数選択 OK');
{
  // パネルの「戻す」のあとに上の ↶ を押しても、取り消した編集は復活しない。カーブを作る前へは1手で戻らない
  TC.close();
  P.trunkCurve=P.trunkCurveRest=null; P.trunkPins=[]; P.trunkProfile=null; P.trunkLocal=null; P.trunkCurveMode='guide';
  editHistory.record();
  P.trunkCurve=P.trunkCurveRest=[[0,0,0],[0,2,0],[0,4,0],[0,6,0],[0,8,0]];
  editHistory.amend();
  TC.open(); mode('move');
  const before=treeProject.save();
  drag('base',200); drag('base',240);
  const moved=treeProject.save();
  editHistory.back(); $('undo').onclick();
  assert.equal(treeProject.save(),before);
  $('redo').onclick(); editHistory.forward();
  assert.equal(treeProject.save(),moved);
  console.log('パネルと画面上の履歴の一本化 OK');
}
{ // シードを変えたら造形の編集はすべて外れ、樹齢と形の値は残る。戻すと編集ごと戻る
  TC.close();
  const seed=P.seed, bare=JSON.parse(treeProject.NO_EDITS);
  P.age=33; P.heightScale=1.2; P.trunkLean=40; P.trunkLeanDir=180; P.trunkPins=[1]; P.trunkProfile=P.trunkCurve.map((q,i)=>[i ? 20 : 0,0,0]);
  P.limbEdits=[{seed,id:3}]; P.branchAdds=[{seed,no:1}]; P.branchCuts=[{seed,cuts:[]}]; P.crownEdits=[{seed,key:1}]; P.rootEdits=[{seed,slot:1}]; P.woodSculpt={seed,age:33,strokes:[]};
  editHistory.record();
  const edited=treeProject.snapshot(), edits=treeProject.edits();
  assert.ok(treeProject.edited());
  const clean=()=>{ for(const k of Object.keys(bare)) assert.deepEqual(P[k],bare[k],k); assert.ok(!treeProject.edited()); assert.equal(P.age,33); assert.equal(P.heightScale,1.2); };
  editHistory.changeSeed(seed+1); assert.equal(P.seed,seed+1); clean();
  editHistory.back(); assert.equal(treeProject.snapshot(),edited);
  P.seed=seed+2; editHistory.changeSeed(seed+2); clean();   // スライダー・数値の入力（値はもう入っている）
  editHistory.changeSeed(seed,edits); assert.equal(treeProject.snapshot(),edited);   // 候補から編集した木へ戻る
  // 別の樹種を見て戻る：初期値のシードになるので、別のシードの編集は掛けない
  const visit=k=>{ P.species=k; Object.assign(P,speciesDefaults(k)); editHistory.speciesChanged(); };
  const home=P.species; visit('ケヤキ'); visit(home);
  assert.equal(treeProject.edited(),P.seed===seed);
  console.log('シードを変えたら造形をリセット OK');
}
const adjust=new Function(read('012-soft')+'\nreturn adjustTrunkBend')();
const curve=[[0,0,0],[1,2,0],[0,4,0],[0,8,0]];
const selection=new Set([0,1,2,3]);
for(const [factor,x] of [[.2,1.2],[-.2,.8]]){
  const out=adjust(curve,selection,[2],factor);
  assert.deepEqual(out,[curve[0],[x,2,0],curve[2],curve[3]]);
}
const line=[[0,0,0],[0,1,0],[0,7,0]];
assert.deepEqual(adjust(line,selection,[],.2),line);
console.log('曲がりの増減・固定・不等間隔の直線 OK');
