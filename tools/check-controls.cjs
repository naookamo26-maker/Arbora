// 樹種の切り替えと無効なカーブが骨格に影響しないことを確認。
const fs = require('node:fs');
const assert = require('node:assert/strict');
const dir = __dirname + '/../src/js/';
const code = fs.readdirSync(dir).filter(n => /^0[1-4]/.test(n)).sort()
  .map(n => fs.readFileSync(dir+n,'utf8')).join('\n');
const {bendOldPine,P,SPECIES,shapeDefaults,speciesDefaults,derive,generate} =
  new Function('THREE',code+'\nreturn {bendOldPine,P,SPECIES,shapeDefaults,speciesDefaults,derive,generate}')(require('three'));
assert.equal(P.species,'サクラ');
assert.equal(P.seed,7784);
assert.ok(P.blossom && P.leaves && P.windOn && P.breakage);
Object.assign(P,{species:'ケヤキ'},speciesDefaults('ケヤキ'));
for (const species of Object.keys(SPECIES)) {
  const defaults = shapeDefaults(species);
  assert.equal(defaults.knobby,species==='マツ'?3:species==='サクラ'?2:1);
  const p = {...P,species,age:19,seed:55};
  for (const key of Object.keys(defaults)) p[key] = -1;
  Object.assign(p, speciesDefaults(species));
  for (const [key,value] of Object.entries(defaults)) assert.equal(p[key],value,key);
  Object.assign(p,{age:19,seed:55},defaults);
  assert.equal(p.age,19);
  assert.equal(p.seed,55);
  assert.equal(p.rootCount,SPECIES[species].rootN);
}
const p = {...P,age:25};
const base = generate(derive(p));
const curve = [[0,0,0],[1,3,0],[2,9,0]];
for (const trunkCurveMode of ['bend','guide']) {
  const off = generate(derive({...p,trunkCurveMode,trunkCurve:curve,trunkCurveRest:curve,useTrunkCurve:false}));
  for (const k of ['px','py','pz','rad']) assert.deepEqual(off[k],base[k]);
}
console.log('樹形の初期化・カーブ無効時の骨格 OK');
assert.deepEqual(Object.keys(SPECIES),['ケヤキ','サクラ','マツ','スギ']);
assert.equal(P.breakage,true);
assert.equal(generate(derive({...P,age:36,breakage:false})).broken.size,0);
const withBreaks=age=>generate(derive({...P,age,breakage:true}));
const mature=withBreaks(36);
assert.ok(mature.broken.size);
const first=Math.min(...[...mature.broken.values()].map(b=>b.year));
assert.equal(withBreaks(first-1).broken.size,0);
assert.ok(withBreaks(first).broken.size);
const replay=withBreaks(36);
assert.deepEqual(replay.broken,mature.broken);
assert.deepEqual(replay.px,mature.px);
assert.deepEqual(generate(derive(p)).px,base.px);
console.log('4樹種・枝折れの再生と無効化 OK');
{
  // 老松の曲がりは下幹に生じるので、測定点の上に樹頂を置く。
  const make=()=>({n:5,par:[-1,0,1,2,2],order:[0,0,0,1,0],px:[0,0,0,1,0],py:[0,1,2,2,8],pz:[0,0,0,0,0],dx:[],dy:[],dz:[]});
  const p={age:60,seed:7,trunkBend:1};
  for(const options of [{age:8},{trunkBend:0},{sim:{tc:{}}},{crown:{}}]){
    const t=make();
    bendOldPine(t,{...p,...options});
    assert.deepEqual(t,make());
  }
  const tree=make();
  bendOldPine(tree,p);
  assert.ok(Math.hypot(tree.px[2],tree.pz[2])>0.1);
  assert.equal(tree.px[3]-tree.px[2],1);
  assert.equal(tree.pz[3],tree.pz[2]);
  assert.deepEqual(tree.py,make().py);
}

// 造形操作で独立した寸法、節番号、太さを保つ。
for(const species of Object.keys(SPECIES)){
  const settings={...P,...speciesDefaults(species),species,age:25};
  const make=edit=>generate(derive({...settings,...edit}));
  const original=make({});
  const flat=make({barkRelief:0}), rough=make({barkRelief:2});
  for(const k of ['px','py','pz','rad','par']) assert.deepEqual(flat[k],rough[k]);
  const top=t=>Math.max(...t.py);
  const width=t=>Math.max(...['px','pz'].map(k=>Math.max(...t[k])-Math.min(...t[k])));
  const high=make({heightScale:1.35}),wide=make({widthScale:0.72});
  assert.deepEqual(high.px,original.px);
  assert.deepEqual(high.pz,original.pz);
  assert.deepEqual(wide.py,original.py);
  assert.ok(Math.abs(top(high)/top(original)-1.35)<1e-5,species);
  assert.ok(Math.abs(width(wide)/width(original)-0.72)<0.01,species);
  for(const edit of [{crownDepth:1.4},{branchDrop:1},{branchDrop:-1}]){
    const t=make(edit);
    assert.equal(width(t),width(original));
    assert.ok(Math.abs(top(t)-top(original))<1e-5);
    assert.deepEqual(t.rad,original.rad);
    assert.deepEqual(t.par,original.par);
    assert.ok(t.py.some((y,i)=>Math.abs(y-original.py[i])>0.01));
    assert.ok(t.py.every(y=>Number.isFinite(y) && y>=0));
  }
  console.log(species,'造形の寸法・分岐 OK');
}
