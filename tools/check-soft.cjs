const THREE=require('three'),assert=require('node:assert/strict'),fs=require('fs');
const read=n=>fs.readFileSync(__dirname+'/../src/js/'+n+'.js','utf8');
const ui={},noop=()=>{},$=id=>ui[id]??={classList:{add:noop,remove:noop}};
const canvas={style:{},addEventListener(k,f){this[k]=f},setPointerCapture:noop,
  getBoundingClientRect:()=>({width:400,height:400,left:0,top:0})};
const camera=new THREE.OrthographicCamera(-5,5,10,0,.1,100);
camera.position.z=10;camera.updateMatrixWorld();
const scope={THREE,$,camera,canvas,document:{createElement:()=>({getContext:()=>new Proxy({},{get:()=>noop})})},
  scene:new THREE.Scene(),controls:{},innerWidth:800,SK:{close:noop},tcShow:noop,refresh:noop,schedule:noop};
const {P,TC,treeProject,trunkWeights}=new Function(...Object.keys(scope),
  ['010-params','011-edit-state','012-soft','155-trunk-curve'].map(read).join('\n')+
  '\nreturn {P,TC,treeProject,trunkWeights}')( ...Object.values(scope));
P.trunkCurveMode='guide';
P.trunkCurve=P.trunkCurveRest=[[0,0,0],[0,2,0],[0,4,0],[0,6,0],[0,8,0]];
assert.deepEqual(trunkWeights(P.trunkCurve,2,.5),[0,.5,1,.5,0]);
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
$('tcundo').onclick();
assert.equal(treeProject.save(),saved);
$('tcredo').onclick();
assert.equal(P.trunkLocal,null);
drag('local',240,true);
assert.equal(P.trunkCurve[2][0],1);
console.log('局所・全体・復元・解除・履歴・キャンセル OK');
$('tcundo').onclick();
$('tcadd').onclick();
assert.equal(P.trunkLocal.length,6);
$('tcdel').onclick();
assert.equal(P.trunkLocal.length,5);
$('tcundo').onclick();
$('tcundo').onclick();
assert.equal(treeProject.save(),saved);
TC.close();
P.trunkLocal=null;
P.trunkCurve=P.trunkCurveRest=[[0,0,0],[0,2,0],[0,4,0],[0,6,0],[0,8,0]];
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
$('tcundo').onclick();
assert.deepEqual(P.trunkCurve,P.trunkCurveRest);
$('tcadd').onclick();
assert.deepEqual(P.trunkPins,[2]);
$('tcundo').onclick();
assert.deepEqual(P.trunkPins,[1]);
mode('pin'); tap(320);
assert.deepEqual(P.trunkPins,[]);
scope.controls.target=new THREE.Vector3();
scope.controls.update=noop;
for(const [id,key] of [['tcside','x'],['tctop','y'],['tcfront','z']]){
  $(id).onclick();
  assert.ok(Math.abs(camera.position[key]-10)<1e-6);
}
console.log('固定・複数選択・視点切替 OK');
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
