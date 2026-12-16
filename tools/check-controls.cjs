// 樹種の切り替えと無効なカーブが骨格に影響しないことを確認。
const fs = require('node:fs');
const assert = require('node:assert/strict');
const dir = __dirname + '/../src/js/';
const code = fs.readdirSync(dir).filter(n => /^0[1-4]/.test(n)).sort()
  .map(n => fs.readFileSync(dir+n,'utf8')).join('\n');
const {P,SPECIES,shapeDefaults,speciesDefaults,derive,generate} =
  new Function('THREE',code+'\nreturn {P,SPECIES,shapeDefaults,speciesDefaults,derive,generate}')(require('three'));
for (const species of Object.keys(SPECIES)) {
  const defaults = shapeDefaults(species);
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
