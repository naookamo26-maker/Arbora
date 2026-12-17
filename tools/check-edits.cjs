const fs=require('node:fs'), assert=require('node:assert/strict');
const dir=__dirname+'/../src/js/';
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-4]/.test(f))
  .map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const fresh=()=>new Function('THREE',src+'\nreturn {P,treeProject,speciesDefaults,make:()=>generate(derive(P))}')(require('three'));
function compare(a,b){
  for(const k of ['n','px','py','pz','par','rad']) assert.deepEqual(a[k],b[k],k);
}
for(const species of ['サクラ','マツ','スギ','ケヤキ']){
  const {P,treeProject:project,speciesDefaults,make}=fresh();
  Object.assign(P,{species},speciesDefaults(species));
  const initial=make();
  project.restore(project.save());
  compare(initial,make());
  const legacy={
    trunkCurveRest:[[0,0,0],[0,3,0],[0,9,0]],trunkCurve:[[0,0,0],[1,3,0],[2,9,1]],
    crown:species==='スギ'?null:{n:6,H:14,L:[0,2,4,5,4,1],R:[0,1,3,4,3,2],age:P.age}
  };
  project.restore(JSON.stringify(legacy));
  P.age=32; P.seed=42; P.widthScale=1.2;
  const edited=make();
  const file=project.save();
  const other=fresh();
  other.P.windOn=false;
  other.treeProject.restore(file);
  assert.equal(other.P.windOn,false);
  assert.equal(other.treeProject.save(),file);
  compare(edited,other.make());
  P.species=species==='マツ'?'スギ':'マツ';
  assert.equal(P.trunkCurve,null);
  P.species=species;
  assert.equal(project.save(),file);
  const crown=P.crown;
  P.useTrunkCurve=false;
  assert.notDeepEqual(make().px,edited.px);
  assert.equal(P.crown,crown);
  P.trunkCurveMode='guide'; P.useCrown=false;
  other.treeProject.restore(project.save());
  assert.equal(other.treeProject.save(),project.save());
  for(const corrupt of [d=>d.version++,d=>d.base.age=0,d=>d.edits.trunk.points.pop(),
    d=>d.edits.trunk.points[0][1]=1,d=>d.edits.crown.outline={n:5},d=>d.base.species='__proto__']){
    const d=JSON.parse(file);
    corrupt(d);
    const before=project.save();
    assert.throws(()=>project.restore(JSON.stringify(d)));
    assert.equal(project.save(),before);
  }
  project.clear();
  assert.equal(P.trunkCurve,null);
  assert.equal(P.crown,null);
  console.log(species,'復元・切替・不正入力 OK');
}
