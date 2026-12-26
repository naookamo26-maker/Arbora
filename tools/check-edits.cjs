const fs=require('node:fs'), assert=require('node:assert/strict');
const dir=__dirname+'/../src/js/';
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-4]/.test(f))
  .map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const pattern=fs.readFileSync(dir+'086-bark-pattern.js','utf8')+'\n', form=Buffer.from(Uint8Array.from({length:128*128},(_,i)=>i%251)).toString('base64');
const fresh=()=>new Function('THREE',pattern+src+'\nreturn {P,treeProject,speciesDefaults,make:()=>generate(derive(P))}')(require('three'));
function compare(a,b){
  for(const k of ['n','px','py','pz','par','rad']) assert.deepEqual(a[k],b[k],k);
}
for(const species of ['サクラ','マツ','スギ','ケヤキ','モミジ']){
  const {P,treeProject:project,speciesDefaults,make}=fresh();
  Object.assign(P,{species},speciesDefaults(species));
  const initial=make();
  P.groundRelief=.4;
  P.barkRelief=1.6;
  project.restore(project.save());
  assert.equal(P.barkRelief,1.6);
  assert.equal(P.groundRelief,.4);
  compare(initial,make());
  P.trunkCurveRest=[[0,0,0],[0,3,0],[0,9,0]]; P.trunkCurve=[[0,0,0],[1,3,0],[2,9,1]];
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
  P.useTrunkCurve=false;
  assert.notDeepEqual(make().px,edited.px);
  P.trunkCurveMode='guide';
  other.treeProject.restore(project.save());
  assert.equal(other.treeProject.save(),project.save());
  for(const corrupt of [d=>d.version++,d=>d.version--,d=>delete d.version,d=>delete d.base.trunkLean,d=>delete d.base.mossHeight,d=>delete d.edits.roots,d=>d.base.age=0,d=>d.edits.trunk.points.pop(),
    d=>d.edits.trunk.points[0][1]=1,d=>d.base.species='__proto__']){
    const d=JSON.parse(file);
    corrupt(d);
    const before=project.save();
    assert.throws(()=>project.restore(JSON.stringify(d)));
    assert.equal(project.save(),before);
  }
  // 凹凸の形の画像は樹種ごとに持ち、編集を消しても残り、保存と履歴に入る
  P.barkForm=form;
  project.clear();
  assert.equal(P.barkForm,form);
  const past=project.snapshot(), withForm=project.save();
  P.species=species==='マツ'?'スギ':'マツ';
  assert.equal(P.barkForm,null);
  P.species=species;
  P.barkForm=null;
  project.load(past);
  assert.equal(P.barkForm,form);
  other.treeProject.restore(withForm);
  assert.equal(other.P.barkForm,form);
  for(const bad of [form.slice(4),'?',7,undefined]) assert.throws(()=>project.restore(JSON.stringify({...JSON.parse(withForm),barkForm:bad})));
  other.treeProject.restore(file);
  assert.equal(other.P.barkForm,null);
  assert.equal(P.trunkCurve,null);
  console.log(species,'復元・切替・不正入力 OK');
}
for(const species of ['サクラ','マツ','ケヤキ','スギ','モミジ']){
  const {P,treeProject,make,speciesDefaults}=fresh();
  Object.assign(P,{species},speciesDefaults(species),{age:25});
  P.trunkCurve=P.trunkCurveRest=[[0,0,0],[0,2,0],[0,6,0]];
  const a=make();
  P.trunkProfile=[[0,0,0],[40,0,0],[0,0,0]];
  const thick=make();
  for(const k of ["px","py","pz"]) assert.deepEqual(a[k],thick[k]);
  P.trunkProfile=[[0,0,0],[40,45,0],[0,0,0]];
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
for(const species of ['マツ','サクラ','スギ','ケヤキ','モミジ']){
  const {P,make,speciesDefaults}=fresh();
  Object.assign(P,{species},speciesDefaults(species),{age:25});
  P.trunkCurve=P.trunkCurveRest=[[0,0,0],[0,2,0],[0,5,0],[0,10,0]];
  const a=make();
  P.trunkProfile=[[0,0,0],[60,90,0],[-30,-90,0],[0,0,0]];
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
  P.rootEdits=[{seed:P.seed,slot:1,angle:15,length:130,lift:35,thickness:110,bend:-5,dive:0}];
  const file=treeProject.save(), other=fresh();
  other.treeProject.restore(file);
  assert.deepEqual(other.P.rootEdits,P.rootEdits);
  assert.throws(()=>treeProject.restore(file.replace('"lift": 35','"lift": 500')));
  assert.equal(treeProject.save(),file);
  console.log('主根の復元・不正な露出値の拒否 OK');
}
{
  const {P,treeProject}=fresh();
  P.rootEdits=[{seed:P.seed,slot:2,angle:18,length:148,lift:0,thickness:100,bend:0,dive:12}];
  const other=fresh();
  other.treeProject.restore(treeProject.save());
  assert.deepEqual(other.P.rootEdits,P.rootEdits);
  P.rootEdits[0].dive=-40;
  assert.throws(()=>other.treeProject.restore(treeProject.save()));
}
{
  // 自動保存・戻す：別の樹種の状態から読み込んでも、保存していない値（根の本数・色）が前の樹種のまま残らない
  const a=fresh();
  for(const species of ['マツ','スギ','ケヤキ','サクラ','モミジ']){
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

// 幹の傾き：自動・固定の保存と復元
{
  const {P,treeProject:project,speciesDefaults,make}=fresh();
  for(const species of ['サクラ','マツ','スギ','ケヤキ','モミジ']){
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
    const bad=JSON.parse(file); bad.base.trunkLean=90;
    assert.throws(()=>project.restore(JSON.stringify(bad)));
  }
}
// 保存ファイルの骨組み：成長の計算があとで変わっても、保存した木は同じ形で開く
for(const [species,age] of [['サクラ',50],['ケヤキ',40],['マツ',60],['スギ',30],['モミジ',50]]){
  const a=fresh(), KEYS=['n','px','py','pz','par','rad','cont'];
  Object.assign(a.P,{species},a.speciesDefaults(species),{age,heightScale:1.1});
  const t=a.make(), file=a.treeProject.save(t.grown);
  // 成長の計算が違う版の代わりに、詰める前の骨格を動かしたものを使う
  const later=new Function('THREE',src.replace('packGrown(raiseTree(p,quick))','packGrown(((t)=>{ for(let i=1;i<t.n;i++) t.px[i]+=.01*i%.3; return t; })(raiseTree(p,quick)))')+
    '\nreturn {P,treeProject,speciesDefaults,make:()=>generate(derive(P))}')(require('three'));
  Object.assign(later.P,{species},later.speciesDefaults(species),{age,heightScale:1.1});
  assert.notDeepEqual(later.make().px,t.px);
  later.treeProject.restore(file);
  const same=(u,v)=>{ for(const k of KEYS) assert.deepEqual(u[k],v[k],species+' '+k); };
  same(later.make(),t);
  assert.equal(later.treeProject.save(),file);   // 開いてそのまま保存しても、骨組みは変わらない
  later.P.age=age+1; assert.notEqual(later.make().n,t.n); later.P.age=age; same(later.make(),t);   // 樹齢を変えると育て直し、戻すと元の形
  const data=JSON.parse(file), before=later.treeProject.save();
  for(const spoil of [d=>{d.skeleton.data=d.skeleton.data.slice(0,400);},d=>{d.skeleton.head='{}';},d=>{d.skeleton.head=d.skeleton.head.replace(/"n":\d+/,'"n":99999999');}]){
    const d=structuredClone(data); spoil(d); assert.throws(()=>later.treeProject.restore(JSON.stringify(d))); assert.equal(later.treeProject.save(),before);
  }
  console.log(species,'骨組みの保存・復元',Math.round(file.length/1024)+'KB OK');
}
