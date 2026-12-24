// 樹冠の左右を反転して、支持側も反転することを確認する。
const assert=require('node:assert/strict'), fs=require('node:fs'), THREE=require('three');
const source=fs.readFileSync(__dirname+'/../src/js/047-growth.js','utf8');
const load=new Function('THREE',source+'\nreturn crownLoad')(THREE);
function sample(x,options={},broken=false){
  const tree={n:5,px:[0,0,0,x,-1],py:[0,2,4,3,3],pz:[0,0,0,0,0],
    rad:[.32,.28,.18,.13,.13],kids:[[1],[2,3,4],[],[],[]],par:[-1,0,1,1,1],
    cont:[1,2,-1,-1,-1],broken:new Map(broken?[[3,{}]]:[])};
  return load(tree,{age:60,leafAmount:1,...options});
}
const balanced=sample(1), short=sample(2), long=sample(4);
assert.equal(balanced.support(1,0),0);
assert.ok(long.support(1,0)>short.support(1,0));
assert.equal(long.support(-1,0),0);
assert.ok(long.at(1).x>0 && long.at(1).z===0);
assert.ok(sample(.2).support(-1,0)>0);
assert.ok(sample(1,{},true).support(-1,0)>0);
assert.ok(sample(4,{leafAmount:2}).support(1,0)>sample(4,{leafAmount:0}).support(1,0));
assert.deepEqual(sample(4,{leaves:false}).at(0),long.at(0));
assert.ok(sample(4,{age:12}).support(1,0)<long.support(1,0));
assert.equal(sample(4,{age:5}),null);
console.log('左右の荷重、張り出し、折損、葉量、表示切替、樹齢 OK');

// 実際の主根と地際の共有断面でも、向きと本数を保ったまま荷重側だけ太くなる。
const dir=__dirname+'/../src/js/';
const code=fs.readdirSync(dir).sort().filter(f=>/^0[1-5]/.test(f))
  .map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const {P,derive,speciesDefaults,growRoots,formRootCollar}=new Function('THREE',code+
  '\nreturn {P,derive,speciesDefaults,growRoots,formRootCollar}')(THREE);
const p=derive({...P,...speciesDefaults('サクラ'),species:'サクラ',rootSurface:'ground'});
function base(load){
  const t={rad:[.32]};
  growRoots(t,p,{supports:[],pineAge:0,load});
  return t.mainRoots;
}
const original=base(null), supported=base(long);
assert.equal(original.length,supported.length);
let changed=0;
for(const [i,r] of supported.entries()){
  const old=original[i], v=r.pts[r.handle];
  assert.deepEqual(r.pts,old.pts);
  if(v.x>0){
    assert.ok(r.rs[r.handle]>old.rs[r.handle] && r.flare.width>old.flare.width);
    changed++;
  }else assert.deepEqual(r.rs,old.rs);
}
assert.ok(changed>0 && changed<original.length);
console.log('支持根の選択と主根の経路維持 OK');
function collar(roots,load,pineSupport=0,cherryShoulder=0){
  const pts=Array.from({length:14},(_,i)=>new THREE.Vector3(0,i<6?(i-6)*.032:(i-6)*.32,0));
  const pos=[],seg=40;
  for(const v of pts) for(let j=0;j<=seg;j++){
    const a=-2*Math.PI*j/seg;
    pos.push(.32*Math.cos(a),v.y,.32*Math.sin(a));
  }
  formRootCollar({base:0,pts,rise:pts.map(v=>v.y),seg,pineSupport,cherryShoulder},roots,pos,.32,1,load);
  return (j,i=7,k=0)=>pos[3*(i*(seg+1)+j)+k];
}
const neutral=collar(original,null), biased=collar(supported,long);
assert.ok(biased(0)>neutral(0));
assert.equal(biased(20),neutral(20));
console.log('地際の断面と支持根の連動 OK');
const pine=collar(supported,long,1);
const rise=Array.from({length:40},(_,j)=>{
  assert.equal(pine(j,6),biased(j,6),'主根の出口を維持');
  assert.equal(pine(j,12),biased(j,12),'下幹の上で減衰');
  return Math.hypot(pine(j,8),pine(j,8,2))-Math.hypot(biased(j,8),biased(j,8,2));   // 列は根の向きへ回るので、軸からの距離で比べる
});
assert.ok(Math.min(...rise)>=-1e-9 && Math.max(...rise)>.03+Math.min(...rise));
console.log('マツの支持根から下幹への非対称な隆起 OK');

const cherry=collar(supported,long,0,1), young=collar(supported,long,0,.25);
const shoulders=Array.from({length:40},(_,j)=>{
  assert.equal(cherry(j,12),biased(j,12),'サクラの下幹より上を維持');
  const radius=at=>Math.hypot(at(j,8),at(j,8,2)), gain=radius(cherry)-radius(biased);
  for(const k of [0,2]) assert.ok(Math.abs(young(j,8,k)-biased(j,8,k)-.25*(cherry(j,8,k)-biased(j,8,k)))<1e-8);
  return gain;
});
assert.ok(Math.min(...shoulders)>=-1e-9 && Math.max(...shoulders)>.04);
// 地際の輪も肩と一緒に太る。輪の上だけが太ると、幹が根の上に棚のように張り出す
const widest=i=>Math.max(...Array.from({length:40},(_,j)=>{
  const radius=at=>Math.hypot(at(j,i),at(j,i,2));
  return radius(cherry)-radius(biased);
}));
assert.ok(widest(6)>.7*widest(7),'サクラの肩が地際の輪まで続く');
console.log('サクラの主根の肩・樹齢差・地際の輪までの連続 OK');
