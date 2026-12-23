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
  const old=JSON.parse(project.save());
  delete old.base.barkRelief;
  delete old.base.groundRelief;
  P.barkRelief=0;
  project.restore(JSON.stringify(old));
  assert.equal(P.barkRelief,1);
  assert.equal(P.groundRelief,0);
  P.groundRelief=.4;
  P.barkRelief=1.6;
  project.restore(project.save());
  assert.equal(P.barkRelief,1.6);
  assert.equal(P.groundRelief,.4);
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
for(const species of ['サクラ','マツ','ケヤキ','スギ']){
  const {P,treeProject,make,speciesDefaults}=fresh();
  Object.assign(P,{species},speciesDefaults(species),{age:25});
  P.trunkCurve=P.trunkCurveRest=[[0,0,0],[0,2,0],[0,6,0]];
  const a=make();
  P.trunkProfile=[[0,0],[40,0],[0,0]];
  const thick=make();
  for(const k of ["px","py","pz"]) assert.deepEqual(a[k],thick[k]);
  P.trunkProfile=[[0,0],[40,45],[0,0]];
  const b=make();
  assert.equal(a.rad[0],b.rad[0]);
  assert.deepEqual(a.par,b.par);
  assert.ok(b.rad.some((r,i)=>r>a.rad[i]*1.05));
  assert.notDeepEqual(a.px,b.px);
  for(let i=1;i<a.n;i++){
    const len=t=>Math.hypot(...['px','py','pz'].map(k=>t[k][i]-t[k][t.par[i]]));
    assert.ok(Math.abs(len(a)-len(b))<.00001);
  }
  const other=fresh();
  other.treeProject.restore(treeProject.save());
  compare(b,other.make());
  P.useTrunkCurve=false;
  compare(a,make());
  console.log(species,'断面・ねじれ・節間長・復元 OK');
}
// 強いねじれでも同じ股から伸びる枝同士の角度は維持する。
for(const species of ['マツ','サクラ','スギ','ケヤキ']){
  const {P,make,speciesDefaults}=fresh();
  Object.assign(P,{species},speciesDefaults(species),{age:25});
  P.trunkCurve=P.trunkCurveRest=[[0,0,0],[0,2,0],[0,5,0],[0,10,0]];
  const a=make();
  P.trunkProfile=[[0,0],[60,90],[-30,-90],[0,0]];
  const b=make();
  let error=0,count=0;
  for(let q=0;q<a.n;q++){
    const kids=a.kids[q];
    for(let j=1;j<kids.length;j++){
      function cosine(t){
        const vec=i=>['px','py','pz'].map(k=>t[k][i]-t[k][q]);
        const u=vec(kids[0]),v=vec(kids[j]);
        const norm=Math.hypot(...u)*Math.hypot(...v);
        return norm<1e-8?0:u.reduce((s,x,i)=>s+x*v[i],0)/norm;
      }
      error=Math.max(error,Math.abs(cosine(a)-cosine(b)));
      count++;
    }
  }
  console.log(species,count,'分岐角の最大cos差',error);
  assert.ok(count && error<1e-4);
}
{
  const {P,treeProject}=fresh();
  P.rootEdits=[{seed:P.seed,slot:1,angle:15,length:130,lift:35,thickness:110,bend:-5}];
  const file=treeProject.save(), other=fresh();
  other.treeProject.restore(file);
  assert.deepEqual(other.P.rootEdits,P.rootEdits);
  assert.throws(()=>treeProject.restore(file.replace('"lift": 35','"lift": 500')));
  assert.equal(treeProject.save(),file);
  console.log('主根の復元・不正な露出値の拒否 OK');
}
{
  const {P,treeProject}=fresh();
  P.rootEdits=[{seed:P.seed,slot:2,angle:18,length:148,lift:0,thickness:100,bend:0,burial:2.7}];
  const other=fresh();
  other.treeProject.restore(treeProject.save());
  assert.deepEqual(other.P.rootEdits,P.rootEdits);
  P.rootEdits[0].burial=-4;
  assert.throws(()=>other.treeProject.restore(treeProject.save()));
}
{
  // 葉の大きさが実寸でなかった頃のデータは、標準値に対する倍率を保って換算する。新しいデータはそのまま
  const {P,treeProject,speciesDefaults}=fresh(), now=speciesDefaults(P.species).leafSize, old=.115;
  for(const [size,want] of [[old,now],[old*2,now*2]]){
    const file=JSON.parse(treeProject.save()), snap=JSON.parse(treeProject.snapshot());
    delete file.foliage; delete snap.foliage;
    file.base.leafSize=snap.base.leafSize=size;
    treeProject.restore(JSON.stringify(file)); assert.ok(Math.abs(P.leafSize-want)<1e-9);
    treeProject.load(JSON.stringify(snap)); assert.ok(Math.abs(P.leafSize-want)<1e-9);
    const again=treeProject.snapshot(); treeProject.load(again); treeProject.restore(treeProject.save());
    assert.ok(Math.abs(P.leafSize-want)<1e-9,'二重に換算しない');
  }
  console.log('以前の葉の大きさの換算 OK');
}
{
  // 自動保存・戻す：別の樹種の状態から読み込んでも、保存していない値（根の本数・色）が前の樹種のまま残らない
  const a=fresh();
  for(const species of ['マツ','スギ','ケヤキ','サクラ']){
    Object.assign(a.P,{species},a.speciesDefaults(species));
    const want=JSON.stringify(a.P), text=a.treeProject.snapshot();
    for(const from of ['サクラ','マツ']){
      const b=fresh();
      Object.assign(b.P,{species:from},b.speciesDefaults(from));
      b.treeProject.load(text);
      assert.equal(JSON.stringify(b.P),want,from+'→'+species);
      assert.equal(b.treeProject.snapshot(),text);
    }
  }
  console.log('樹種をまたぐ自動保存の復元 OK');
}

// 幹の傾き：自動・固定の保存と復元、以前のデータの扱い
{
  const {P,treeProject:project,speciesDefaults,make}=fresh();
  for(const species of ['サクラ','マツ','スギ','ケヤキ']){
    P.species=species; Object.assign(P,speciesDefaults(species),{trunkLean:0});
    assert.ok(make().lean.deg<3,'固定した0°');
    Object.assign(P,{trunkLean:20,trunkLeanDir:90});
    const fixed=make();
    assert.ok(Math.abs(fixed.lean.deg-20)<4 && Math.abs(fixed.lean.dir-90)<10,species+'の固定した傾き');
    const file=project.save(), other=fresh();
    other.treeProject.restore(file);
    assert.equal(other.treeProject.save(),file);
    compare(fixed,other.make());
    const snap=project.snapshot();
    Object.assign(P,{trunkLean:null,trunkLeanDir:null});
    project.load(snap);
    assert.equal(P.trunkLean,20);
    // 印のない以前のデータ：自動のまま、傾きの大きさが固定だった頃の形で開き、もう一度保存しても変わらない
    const old=JSON.parse(file);
    for(const k of ['trunkLean','trunkLeanDir','trunkForm']) delete old.base[k];
    project.restore(JSON.stringify(old));
    assert.deepEqual([P.trunkLean,P.trunkLeanDir,P.trunkForm],[null,null,0]);
    const before=make();
    project.restore(project.save());
    assert.equal(P.trunkForm,0);
    compare(before,make());
    const bad=JSON.parse(file); bad.base.trunkLean=90;
    assert.throws(()=>project.restore(JSON.stringify(bad)));
  }
}
