const fs=require('node:fs'),assert=require('node:assert/strict'),THREE=require('three');
const {shapeRoots,rootContacts}=new Function('THREE','surfNormal',fs.readFileSync(__dirname+'/../src/js/056-root-edit.js','utf8')+'\nreturn {shapeRoots,rootContacts}')(THREE,()=>new THREE.Vector3(0,1,0));
function root(id,z){
  return {id,y0:1,pts:[0,1,2,3,4,5].map(x=>new THREE.Vector3(x,0,z)),rs:Array(6).fill(.22),nrm:[]};
}
const a=root(0,0),b=root(1,.15),c=root(2,1);
assert.equal(rootContacts([a,b,c],1).length,1);
assert.equal(rootContacts([a,c],1).length,0);
const edit={seed:7,slot:0,angle:0,length:100,thickness:100,bend:0,lift:0,burial:3};
shapeRoots([a,b],{seed:7,rootEdits:[edit]},1,{});
assert.equal(a.pts[1].y,0);
assert.ok(a.pts[3].y < -a.rs[3]);
assert.ok(b.pts.every(v=>v.y===0));
console.log('主根の干渉と再入位置 OK');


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
  const grid={pts,seg,base:0};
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
  assert.ok(pair(side*4,2)[0]/Math.cos(Math.PI/5)>pair(0,2)[0]+.2,"地際より上の稜と谷");
  const depth=h=>pair(side*4,h)[0]/Math.cos(Math.PI/5)-pair(0,h)[0];
  assert.ok(depth(3)>.3 && depth(4)>.1,"幹の中腹まで続く稜");
  for(let h=1;h<=6;h++) assert.ok(depth(h)<depth(h-1),"上へ向かって徐々に減衰");
  assert.ok(Math.abs(depth(6))<1e-6,"上部の幹へ合流");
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
