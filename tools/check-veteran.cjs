const fs=require('fs'),assert=require('node:assert/strict'),THREE=require('three');
// 樹種を絞るとき：node tools/check-veteran.cjs --mesh サクラ
const names=['サクラ','マツ','ケヤキ','スギ'], only=names.filter(k=>process.argv.includes(k)), targets=only.length ? only : names;
const dir=__dirname+'/../src/js/';
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-8]|^110-leaf/.test(f))
  .map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const {P,derive,generate,speciesDefaults,woundState,leafMatrices,buildBranches,windRigOf,woodRenderUV,growthFns,veteranLevel}=
  new Function('THREE',src+'\nreturn {P,derive,generate,speciesDefaults,woundState,leafMatrices,buildBranches,windRigOf,woodRenderUV,growthFns,veteranLevel}')(THREE);
const state=(life,age)=>woundState({year:20,life},{species:'サクラ',age});
assert.equal(state(20,20).decay,0);
assert.ok(state(20,50).decay>.9);
assert.ok(state(6,50).opening<.05 && !state(6,50).decay);
// 樹齢に連動する表現
for(const species of targets){
  const base={...P,...speciesDefaults(species),species,blossom:false};
  const at=opt=>derive({...base,...opt});
  const same=(a,b,why)=>{ for(const k of ['px','py','pz','rad','par','cont']) assert.deepEqual(Array.from(a[k]),Array.from(b[k]),species+why+k); };
  const young=generate(at({age:25}));
  assert.equal(young.wounds.length+young.deadWood.size,0,species+'の若木には傷みがない');
  for(let age=1,last=0;age<=150;age++){ const v=veteranLevel(species,age); assert.ok(v>=last && v-last<.06); last=v; }
  assert.equal(generate(at({age:30,breakage:false})).broken.size,0);
  // 樹齢を直接指定しても、行き来しても同じ木になる
  const old=generate(at({age:90}));
  generate(at({age:60})); same(old,generate(at({age:90})),'の樹齢の往復');
  assert.ok(old.wounds.length>0,species+'の老木の傷');
  assert.ok(old.wounds.every(w=>w.year<=90 && w.show>=0 && w.show<=1));
  for(const key of ['px','py','pz','dx','dy','dz','par','rad','cont','tips','kids','order','young','light'])
    if(old[key]) assert.equal(old[key].length,old.n,key);
  for(let j=1;j<old.n;j++) assert.ok(old.kids[old.par[j]].includes(j));
  // 枯れ枝の先に生きた枝や葉を残さない
  for(let j=1;j<old.n;j++) if(old.deadWood.has(old.par[j])) assert.ok(old.deadWood.has(j),species+'の枯れ枝の先');
  const p=at({age:90}), leaves=leafMatrices(old,p,6);
  assert.ok(!leaves.some(m=>old.deadWood.has(m.node)));
  for(const i of old.sprouts) if(!old.kids[i].length) assert.ok(leaves.some(m=>m.node===i),species+'の萌芽の葉');
  if(species==='サクラ'||species==='ケヤキ') assert.ok(old.sprouts.size>0,species+'の萌芽');
  else assert.equal(old.sprouts.size,0);
  // 桜の幹から出る芽は、花が1〜2房付く短い小枝にとどめる
  if(species==='サクラ') for(const m of [old,generate(at({seed:5,age:80}))]) for(const i of m.sprouts){
    let j=i,l=0; for(;m.par[m.par[j]]>=m.liveNodeCount;j=m.par[j]) l+=Math.hypot(...['px','py','pz'].map(k=>m[k][j]-m[k][m.par[j]]));
    assert.ok(l<.16,`サクラの萌芽が長すぎる（${l.toFixed(2)}m）`);
  }
  // 空洞は、サクラでは老木に開き、ほかの樹種では150年まで目立たない（根拠は 036-veteran.js の CAVITY_AGES）
  if(species==='サクラ') assert.ok(old.wounds.some(w=>w.decay>.3),'サクラの空洞');
  if(species==='マツ'||species==='スギ') assert.ok(generate(at({age:150})).wounds.every(w=>!w.decay),species+'の空洞は早すぎる');
  // 伸びが衰えても、150年まで木が残る
  for(const seed of [5,7,17,42]) for(const age of [130,150]){
    const t=generate(at({seed,age})), top=t.py.reduce((a,b)=>Math.max(a,b),0);
    assert.ok(top>8 && t.tips[0]>150,`${species}${seed}・${age}年が枯れて消える（高さ${top.toFixed(1)}m、枝先${t.tips[0]}）`);
  }
  if(process.argv.includes('--mesh')){
    const copy=structuredClone(old);
    if(copy.growth) growthFns(copy.growth);
    copy.rig=windRigOf(copy);
    const g=woodRenderUV(buildBranches(copy,p));
    // 風で揺れても、幹から出る芽の付け根が樹皮の上を滑らない
    for(const i of copy.sprouts){
      let j=i; while(copy.par[j]>=copy.liveNodeCount) j=copy.par[j];
      assert.ok(Math.hypot(...copy.swA.slice(3*j,3*j+3),...copy.swB.slice(3*j,3*j+3))<=Math.hypot(...copy.swA.slice(3*copy.par[j],3*copy.par[j]+3),...copy.swB.slice(3*copy.par[j],3*copy.par[j]+3))+1e-6,species+'の萌芽の付け根が滑る');
    }
    // 頂点の色は、サクラのはがれた内皮の色だけに使う（050-branch-mesh.js）
    assert.ok(!g.hasAttribute('color') || g.userData.junctions?.peel?.added);
    assert.ok(g.index.array.every(i=>i<g.attributes.position.count));
    for(const [k,a] of Object.entries(g.attributes)) assert.ok(a.array.every(Number.isFinite),k);
    const uv2=g.attributes.aUV2;
    // 085-bark-joint.js は x>2 を枯れ枝とみなす。空洞の座標と混ざらないこと
    for(let i=0;i<uv2.count;i++) if(uv2.getZ(i)>.8) assert.ok(Math.hypot(uv2.getX(i),uv2.getY(i))<2);
    const views=g.userData.woundViews;
    assert.ok(views.every(w=>w.depth>=0 && w.depth<=.62*w.size));
    if(species==='サクラ') assert.ok(views.some(w=>w.depth>.2*w.size),'サクラの空洞');
    console.log(species,'傷の数',views.length);
  }
  console.log(species,'樹齢との連動 OK');
}
