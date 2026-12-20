const fs=require('fs'),assert=require('node:assert/strict'),THREE=require('three');
const dir=__dirname+'/../src/js/';
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-8]|^110-leaf/.test(f))
  .map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const {P,treeProject,derive,generate,speciesDefaults,woundState,ageWood,pruningProfile,leafMatrices,buildBranches,windRigOf,woodRenderUV,growthFns}=
  new Function('THREE',src+'\nreturn {P,treeProject,derive,generate,speciesDefaults,woundState,ageWood,pruningProfile,leafMatrices,buildBranches,windRigOf,woodRenderUV,growthFns}')(THREE);
const old=JSON.parse(treeProject.save());
delete old.base.veteran; delete old.base.pruneYear;
P.veteran=true; P.pruneYear=30;
const saved=treeProject.save();
treeProject.restore(JSON.stringify(old));
assert.equal(P.veteran,false); assert.equal(P.pruneYear,0);
treeProject.restore(saved);
assert.equal(P.veteran,true); assert.equal(P.pruneYear,30);
const state=(life,age)=>woundState({year:20,life},{species:'サクラ',age});
assert.equal(state(20,20).decay,0);
assert.ok(state(20,50).decay>.9);
assert.ok(state(6,50).opening<.05 && !state(6,50).decay);
// 他の枝に隠れない単純な骨格で、剪定直後の木口の中心法線とUVを調べる。
{
  const p=derive({...P,age:30,pruneYear:30,roots:false,knobby:0});
  const n=10, ids=Array.from({length:n},(_,i)=>i), zeros=()=>ids.map(()=>0);
  const t={n,px:zeros(),py:ids.map(i=>.35*i),pz:zeros(),dx:zeros(),dy:ids.map(()=>1),dz:zeros(),
    par:ids.map(i=>i-1),kids:ids.map(i=>i===n-1?[]:[i+1]),order:zeros(),young:zeros(),
    cont:Int32Array.from(ids,i=>i===n-1?-1:i+1),rad:new Float32Array(n).fill(.16),
    tips:new Int32Array(n).fill(1),broken:new Map(),
    scars:[{node:5,life:14,id:3,pruned:true,year:30,x:1,y:0,z:0}]};
  ageWood(t,p);
  const g=woodRenderUV(buildBranches(t,p)), {aUV2,normal,uv}=g.attributes;
  const ix=g.index.array;
  let triangles=0;
  for(let i=0;i<ix.length;i+=3){
    const a=ix[i],b=ix[i+1],c=ix[i+2];
    if(Math.max(aUV2.getZ(a),aUV2.getZ(b),aUV2.getZ(c))>-.99) continue;
    const area=(uv.getX(b)-uv.getX(a))*(uv.getY(c)-uv.getY(a))-
               (uv.getX(c)-uv.getX(a))*(uv.getY(b)-uv.getY(a));
    assert.ok(Math.abs(area)>1e-10,'木口のUV面積');
    for(const v of [a,b,c]) assert.ok(normal.getX(v)>.5,'木口の法線が外向き');
    triangles++;
  }
  assert.ok(triangles>=12,'剪定面の三角形');
}
for(const species of ['サクラ','マツ','ケヤキ','スギ']){
  const params={...P,...speciesDefaults(species),species,blossom:false};
  const at=opt=>derive({...params,...opt});
  const young=generate(at({age:12}));
  assert.ok(!young.scars.some(w=>w.pruned));
  const fresh=generate(at({age:30}));
  const cut=fresh.wounds.find(w=>w.pruned);
  assert.ok(cut && cut.year===30,species);
  const p=at({}), t=generate(p);
  const healed=t.wounds.find(w=>w.pruned);
  assert.equal(healed?.id,cut.id,species);
  assert.ok(healed.close>0);
  for(const [tree,w] of [[fresh,cut],[t,healed]]){
    assert.equal(tree.par[w.tip],w.node);
    assert.equal(tree.cont[w.tip],-1);
    const v=new THREE.Vector3(tree.px[w.tip],tree.py[w.tip],tree.pz[w.tip]);
    const reach=v.sub(w.center).dot(w.out)/tree.rad[w.tip];
    assert.ok(reach>1 && reach<2.5,species+'の枝襟の外に切り口を残す');
  }
  assert.ok(pruningProfile(healed).at(-2)[1]<pruningProfile(cut).at(-2)[1]);
  assert.ok(t.wounds.every(w=>w.year<=p.age));
  for(const key of ['px','py','pz','dx','dy','dz','par','rad','cont','tips','kids','order','young','light'])
    if(t[key]) assert.equal(t[key].length,t.n,key);
  for(let j=1;j<t.n;j++) assert.ok(t.kids[t.par[j]].includes(j));
  const leaves=leafMatrices(t,p,6);
  assert.ok(!leaves.some(m=>t.deadWood.has(m.node) || m.node===healed.tip));
  if(!p.needle){
    assert.ok(t.sprouts.size>0);
    for(const i of t.sprouts) if(!t.kids[i].length) assert.ok(leaves.some(m=>m.node===i));
  }
  else assert.equal(t.sprouts.size,0);
  if(process.argv.includes('--mesh')){
    const copy=structuredClone(t);
    if(copy.growth) growthFns(copy.growth);
    copy.rig=windRigOf(copy);
    const g=woodRenderUV(buildBranches(copy,p));
    assert.ok(!g.hasAttribute("color"));
    for(const [k,a] of Object.entries(g.attributes)) assert.ok(a.array.every(Number.isFinite),k);
    assert.ok(g.index.array.every(i=>i<g.attributes.position.count));
    const views=g.userData.woundViews;
    const face=views.find(w=>w.pruned);
    assert.ok(face);
    const {position,aUV2}=g.attributes;
    let wood=0;
    for(let i=0;i<position.count;i++){
      if(aUV2.getZ(i)>-.6) continue;
      const v=new THREE.Vector3().fromBufferAttribute(position,i);
      if(v.distanceTo(face.center)>face.size*1.2) continue;
      assert.ok(v.sub(healed.center).dot(healed.out)>.5*face.size);
      wood++;
    }
    if(healed.opening>.1) assert.ok(wood>=12,species+'の木口の面');
    assert.ok(views.every(w=>w.depth>=0 && w.depth<=.62*w.size));
    if(species==='サクラ') assert.ok(views.some(w=>w.depth>.2*w.size));
    console.log(species,'傷の数',views.length);
  }
  const off=generate(at({breakage:false,pruneYear:0,age:30}));
  assert.equal(off.broken.size,0);
  assert.ok(!off.scars.some(w=>w.pruned));
  console.log(species,'剪定履歴、枯れ枝、萌芽、枝折れの切替 OK');
}
