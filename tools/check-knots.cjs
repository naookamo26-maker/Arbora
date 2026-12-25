// 枝の節（037・053-knots.js）：同じ所に残るか、量の設定が効くか、面にすき間や裏返りを作らないか
const fs=require('fs'),assert=require('node:assert/strict'),THREE=require('three');
const dir=__dirname+'/../src/js/';
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-8]|^110-leaf/.test(f)).map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const {P,derive,generate,speciesDefaults,buildBranches,windRigOf,formKnots,KNOT_LOOK}=
  new Function('THREE',src+'\nreturn {P,derive,generate,speciesDefaults,buildBranches,windRigOf,formKnots,KNOT_LOOK}')(THREE);
for(const [species,seed,age] of [['サクラ',7784,50],['ケヤキ',12,50],['マツ',7,60],['スギ',7,60]]){
  const at=opt=>derive({...P,...speciesDefaults(species),species,seed,age,...opt});
  const tree=generate(at()), place=t=>t.knots.map(k=>[...k.center,...k.out].map(v=>v.toFixed(4)).join());
  assert.ok(tree.knots.length>=(species==='スギ' ? 10 : 150),species+'の節の数 '+tree.knots.length);
  assert.equal(generate(at({knobby:0})).knots.length,0,species+'：量が0なら節はない');
  generate(at({age:age-10}));
  assert.deepEqual(place(generate(at())),place(tree),species+'の樹齢の往復');
  for(const k of tree.knots) assert.ok([...k.center,...k.axis,...k.out,k.R,k.limb,k.wide,k.closed,k.amount].every(Number.isFinite) && k.limb<=k.R);
}
// 一続きの筒に節を付けても、穴も裏返りもできない
const seg=10, rows=30, pos=[], nor=[], idx=[], uv=[], bones=[], weights=[];
for(let i=0;i<rows;i++) for(let j=0;j<seg;j++){
  const a=2*Math.PI*j/seg; pos.push(.06*Math.cos(a),1+.05*i,.06*Math.sin(a)); nor.push(Math.cos(a),0,Math.sin(a));
  uv.push(j,i); bones.push(0,0,0,0); weights.push(1,0,0,0);
  if(i+1<rows){ const p=i*seg+j, q=i*seg+(j+1)%seg; idx.push(p,p+seg,q,q,p+seg,q+seg); }
}
const knot=(y,a)=>({center:[0,y,0],axis:[0,1,0],out:[Math.cos(a),0,Math.sin(a)],R:.06,limb:.025,turn:1,wide:.035,closed:.5,amount:1,share:1});
for(const species of Object.keys(KNOT_LOOK)){
  const g={p:pos.slice(),n:nor.slice(),i:idx.slice()}, shade=Array(rows*seg).fill(0), channels=[[uv.slice(),2],[shade,1],[bones.slice(),4],[weights.slice(),4]];
  formKnots({knots:[knot(1.4,.3),knot(1.8,2)]},{species},g.p,g.n,g.i,channels,null,shade);
  assert.ok(g.i.length>idx.length && g.p.every(Number.isFinite) && channels.every(([a,n])=>a.length/n===g.p.length/3));
  assert.ok(Math.max(...shade)>.3 && shade.every(x=>x>=0 && x<=1),'跡の暗さ');
  const edges=new Map(); let flips=0, high=0;
  for(let f=0;f<g.i.length;f+=3){
    const v=[0,1,2].map(j=>new THREE.Vector3().fromArray(g.p,3*g.i[f+j]));
    const face=v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0]));
    if(face.x*(v[0].x+v[1].x+v[2].x)+face.z*(v[0].z+v[1].z+v[2].z)<=0) flips++;
    for(const q of v) high=Math.max(high,Math.hypot(q.x,q.z));
    for(let j=0;j<3;j++){ const k=[g.i[f+j],g.i[f+(j+1)%3]].sort((a,b)=>a-b).join(); edges.set(k,(edges.get(k)||0)+1); }
  }
  assert.equal(flips,0,species+'の面の裏返り');
  assert.equal([...edges.values()].filter(n=>n===1).length,2*seg,species+'の節のまわりのすき間');
  assert.ok(high>.066 && high<.1,species+'のふくらみ '+high);
}
console.log('合格：枝の節');
