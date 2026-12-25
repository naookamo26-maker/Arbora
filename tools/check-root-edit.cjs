const fs=require('node:fs'),assert=require('node:assert/strict'),THREE=require('three');
const {shapeRoots,rootContacts}=new Function('THREE',fs.readFileSync(__dirname+'/../src/js/056-root-edit.js','utf8')+'\nreturn {shapeRoots,rootContacts}')(THREE);
function root(id,z){
  return {id,y0:1,pts:[0,1,2,3,4,5].map(x=>new THREE.Vector3(x,0,z)),rs:Array(6).fill(.22)};
}
const a=root(0,0),b=root(1,.15),c=root(2,1);
assert.equal(rootContacts([a,b,c],1).length,1);
assert.equal(rootContacts([a,c],1).length,0);
const edit={seed:7,slot:0,angle:0,length:100,thickness:100,bend:0,lift:0,dive:20};
shapeRoots([a,b],{seed:7,rootEdits:[edit]},1);
assert.equal(a.pts[1].y,0);
for(let i=2;i<6;i++) assert.ok(a.pts[i].y<a.pts[i-1].y,'先ほど深い');
assert.ok(b.pts.every(v=>v.y===0));
const raised=root(0,0);
shapeRoots([raised],{seed:7,rootEdits:[{...edit,dive:0,lift:80}]},1);
assert.ok(raised.pts[3].y>.1 && raised.pts[0].y===0 && root(0,0).pts[5].y===0);
console.log('主根の干渉・潜り方・盛り上がり OK');


// 一つの主根の中央が最も張り出し、二つの主根の間にだけ谷が残る。
const formRootCollar=new Function('THREE',fs.readFileSync(__dirname+'/../src/js/047-growth.js','utf8')+'\nreturn formRootCollar')(THREE);
function section(angles,lean=0){
  const roots=angles.map((a,i)=>{
    const rt=root(i,0);
    rt.flare={width:1.2,height:5,weight:1};
    for(const v of rt.pts) v.applyAxisAngle(new THREE.Vector3(0,1,0),-a);
    return rt;
  });
  const seg=40,pos=[],pts=[-.6,-.5,-.4,-.3,-.2,-.1,0,1,2,3,4,5,6,7]
    .map(y=>new THREE.Vector3(Math.max(0,y)*lean,y,0));
  for(const p of pts) for(let j=0;j<=seg;j++){
    const a=-2*Math.PI*j/seg;
    pos.push(p.x+Math.cos(a),p.y,Math.sin(a));
  }
  const grid={pts,rise:pts.map(p=>p.y),seg,base:0};
  formRootCollar(grid,roots,pos,1,1);
  const shared=grid.collar.sectors.flatMap(s=>s.ring);
  assert.equal(new Set(shared).size,16*roots.length);
  assert.ok(shared.every(v=>Number.isInteger(v)&&v>=0&&v<pts.length*(seg+1)));
  return (j,h=0)=>{
    const k=3*((6+h)*(seg+1)+(j+seg)%seg);
    return [pos[k]-lean*h,pos[k+1]];
  };
}
section([0,0,0]);
const single=section([0]),pair=section([-.63,.63]);
for(const side of [-1,1]){
  assert.ok(single(0)[1]>single(side*2)[1]);
  assert.ok(pair(side*4)[1]>pair(0)[1]+.2);
  const depth=h=>pair(side*4,h)[0]/Math.cos(Math.PI/5)-pair(0,h)[0];
  assert.ok(depth(0)>.3 && depth(0)<.5,"裾の張りを残す");
  assert.ok(depth(2)>.03 && depth(2)<.12,"地際より上の谷は浅く");
  for(let h=1;h<=3;h++) assert.ok(depth(h)<depth(h-1),"上へ向かって徐々に減衰");
  assert.ok(depth(3)<.02,"中腹の手前で稜を弱める");
  for(let h=4;h<=6;h++) assert.ok(Math.abs(depth(h))<1e-6,"幹へ合流");
}
const slope=(a,b)=>(b[1]-a[1])/(b[0]-a[0]);
assert.ok(slope(single(0,2),single(0,1))<slope(single(0,1),single(0)));
const lean=section([0],.7);
const brace=h=>lean(0,h)[0]-single(0,h)[0];
assert.ok(brace(0)-brace(1)>brace(1)-brace(2),"傾斜側の裾の反り");
assert.ok(lean(0,2)[0]>single(0,2)[0]+.5);
assert.ok(Math.abs(lean(20,2)[0]-single(20,2)[0])<1e-6);
assert.ok(Math.abs(lean(0,6)[0]-single(0,6)[0])<1e-6);
console.log('主根の共有頂点・谷・反り・傾斜側の厚み OK');

// 樹皮の変位を切っても、二股の手前から子根の側だけがより大きく張り出す。
const append=new Function('THREE','BARK2','BARK2_OF',
  fs.readFileSync(__dirname+'/../src/js/055-roots.js','utf8')+'\nreturn appendRoots'
)(THREE,{tile:()=>1},{});
function sectionAtFork(sign){
  const line=(id,pts,r)=>({id,pts,rs:pts.map(()=>r),depth:id,load:.5});
  const parent=line(0,Array.from({length:18},(_,i)=>new THREE.Vector3(i*.1,0,0)),.15);
  parent.y0=1;
  const child=line(1,[0,1,2,3].map(i=>new THREE.Vector3(.9+i*.06,0,sign*i*.1)),.06);
  Object.assign(child,{parent:0,forkRow:9});
  const mesh={pos:[],nor:[],col:[],swa:[],swb:[],uvs:[],uv2:[],skI:[],skW:[],joins:[]};
  append({rad:[.3]},{barkRelief:0,age:50},{roots:[parent,child]},mesh,[0,0,0]);
  assert.ok(mesh.pos.every(Number.isFinite));
  const seg=mesh.joins[0].seg;
  return (i,side)=>Math.abs(mesh.pos[3*(i*(seg+1)+(side>0?1:3)*seg/4)+2]);
}
const left=sectionAtFork(-1),right=sectionAtFork(1);
for(const i of [7,9]){
  assert.ok(left(i,-1)>right(i,-1)+.01);
  assert.ok(right(i,1)>left(i,1)+.01);
}
assert.equal(left(15,1),right(15,1));
console.log('二股の手前からの非対称な肥大と分岐後の減衰 OK');

// 幹の輪から押し出した主根は、輪の頂点を動かさず、断面が骨組みの太さから大きく外れない。樹齢だけでは形が変わらない
function extruded(species,age){
  const ring=Array.from({length:16},(_,i)=>i);
  const pos=ring.flatMap(i=>[.45,-.18*Math.cos(i*Math.PI/8),.18*Math.sin(i*Math.PI/8)]), fixed=pos.slice();
  const pts=Array.from({length:28},(_,i)=>new THREE.Vector3(.5+.05*i,0,0));
  const rt={pts,id:0,rs:pts.map(()=>.12),depth:0,load:.5,y0:1};
  const mesh={pos,nor:[],col:[],swa:[],swb:[],uvs:[],uv2:[],skI:[],skW:[],joins:[]};
  append({rad:[.3]},{species,barkRelief:0,age},{roots:[rt],exits:new Map([[rt,{ring,k:0}]])},mesh,[0,0,0]);
  assert.deepEqual(pos.slice(0,48),fixed);
  for(let i=0;i<pts.length;i++) for(let j=0;j<16;j++){
    const k=3*(16+i*17+j), r=Math.hypot(pos[k+1],pos[k+2])/.12;
    assert.ok(r>.7 && r<1.55,'断面の太さ '+r);
  }
  return pos;
}
for(const species of ['サクラ','マツ']) assert.deepEqual(extruded(species,50),extruded(species,12));
console.log('主根の共有輪の固定・断面の太さ OK');
