const fs=require('fs'),assert=require('node:assert/strict'),THREE=require('three');
const dir=__dirname+'/../src/js/';
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-8]|^110-leaf/.test(f))
  .map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const {P,treeProject,derive,generate,speciesDefaults,woundState,leafMatrices,buildBranches,windRigOf,woodRenderUV,growthFns}=
  new Function('THREE',src+'\nreturn {P,treeProject,derive,generate,speciesDefaults,woundState,leafMatrices,buildBranches,windRigOf,woodRenderUV,growthFns}')(THREE);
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
for(const species of ['サクラ','マツ','ケヤキ','スギ']){
  const params={...P,...speciesDefaults(species),species,blossom:false};
  const at=opt=>derive({...params,...opt});
  const young=generate(at({age:12}));
  assert.ok(!young.scars.some(w=>w.pruned));
  const cut=generate(at({age:30})).scars.find(w=>w.pruned);
  assert.ok(cut && cut.year===30,species);
  const p=at({}), t=generate(p);
  const healed=t.wounds.find(w=>w.pruned);
  assert.equal(healed?.id,cut.id,species);
  assert.ok(healed.close>0);
  assert.ok(t.wounds.every(w=>w.year<=p.age));
  for(const key of ['px','py','pz','dx','dy','dz','par','rad','cont','tips','kids','order','young','light'])
    if(t[key]) assert.equal(t[key].length,t.n,key);
  for(let j=1;j<t.n;j++) assert.ok(t.kids[t.par[j]].includes(j));
  const leaves=leafMatrices(t,p,6);
  assert.ok(!leaves.some(m=>t.deadWood.has(m.node)));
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
    assert.ok(views.some(w=>w.pruned));
    assert.ok(views.every(w=>w.depth<1.2*w.size));
    if(species==='サクラ') assert.ok(views.some(w=>w.depth>.5*w.size));
    console.log(species,'傷の数',views.length);
  }
  const off=generate(at({breakage:false,pruneYear:0,age:30}));
  assert.equal(off.broken.size,0);
  assert.ok(!off.scars.some(w=>w.pruned));
  console.log(species,'剪定履歴、枯れ枝、萌芽、枝折れの切替 OK');
}
