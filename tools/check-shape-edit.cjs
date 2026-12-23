// 造形の編集（主枝のパスと樹冠の形）：動かした所だけが動くか、枝が浮かないか、離した枝の形が分かれるか、保存して同じ形に戻るか、
// 葉の量が効くか、枝の面を作れるか。引数に樹種を渡すと、その樹種だけ調べる
const fs=require('node:fs'), assert=require('node:assert/strict');
const dir=__dirname+'/../src/js/';
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-8]/.test(f)).map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const fresh=()=>new Function('THREE',src+`\nreturn {P,LIMB_AT,treeProject,speciesDefaults,mainLimbs,crownBlank,crownNow,ringAt,shellPoint,shapeMove,
  make:()=>generate(derive(P)),leaves:t=>leafMatrices(t,derive(P)).length,wood:t=>woodMaterialGeometry(t,derive(P))}`)(require('three'));
const KEYS=['n','px','py','pz','par','rad','cont'];
const same=(a,b)=>{ for(const k of KEYS) assert.deepEqual(a[k],b[k],k); };
// 親は必ず自分より前にあり、一続きで、値が有限で、子が親より太くない
function sound(t,what){
  for(let i=1;i<t.n;i++){
    assert.ok(t.par[i]>=0 && t.par[i]<i,what+'：枝が浮いている');
    assert.ok([t.px[i],t.py[i],t.pz[i],t.rad[i]].every(Number.isFinite) && t.rad[i]>0,what+'：値が壊れている');
    if(t.cont[i]>=0) assert.equal(t.par[t.cont[i]],i,what+'：続きの枝が子ではない');
  }
}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
for(const [species,seed,age] of [['ケヤキ',12,40],['サクラ',7784,40],['マツ',7,60],['スギ',7,45]]){
  if(process.argv[2] && process.argv[2]!==species) continue;
  const a=fresh(), {P,mainLimbs,crownBlank,crownNow,ringAt,shellPoint,shapeMove}=a;
  Object.assign(P,{species},a.speciesDefaults(species),{seed,age});
  const plain=a.make(), B=plain.shapeBase, limbs=mainLimbs(B), leaves=a.leaves(plain);
  assert.ok(limbs.length>=5,'選べる主枝が少ない');
  assert.equal(new Set(limbs.map(l=>l.id)).size,limbs.length,'主枝の番号が重なる');
  const edit=(l,more)=>({seed,id:l.id,bend:a.LIMB_AT.map(()=>[0,0,0]),length:1,thick:1,cut:null,...more});
  const l=limbs.slice().sort((x,y)=>y.length-x.length).find(x=>x.nodes.length>4);
  const below=new Uint8Array(B.n);
  for(let i=1;i<B.n;i++) below[i]=i===l.start || below[B.par[i]] ? 1 : 0;

  /* 主枝：曲げる・伸ばす・太くする */
  P.limbEdits=[edit(l,{bend:[[.02,.05,0],[.05,.1,0],[.08,.2,0],[.1,.3,0]],thick:1.4})];
  let M=shapeMove(B,P), tip=l.nodes.at(-1);
  assert.ok(Math.abs(M.py[tip]-B.py[tip]-.3*l.length)<.02*l.length+.01,'枝先が指定した所へ動いていない');
  for(let i=0;i<B.n;i++) if(!below[i]) assert.ok(M.px[i]===B.px[i] && M.py[i]===B.py[i] && M.pz[i]===B.pz[i],'選んでいない枝が動いた');
  sound(a.make(),'曲げ');
  P.limbEdits=[edit(l,{length:1.5})]; M=shapeMove(B,P);
  const long=l.nodes.slice(1).reduce((s,i)=>s+dist([M.px[i],M.py[i],M.pz[i]],[M.px[B.par[i]],M.py[B.par[i]],M.pz[B.par[i]]]),0);
  assert.ok(Math.abs(long/l.length-1.5)<.02,'長さの倍率');
  /* 主枝：途中で切る・付け根から切る */
  for(const cut of [.5,0]){
    P.limbEdits=[edit(l,{cut})];
    const t=a.make(); sound(t,'切る');
    assert.ok(t.n<plain.n,'枝が減っていない');
    if(cut===0) assert.deepEqual(shapeMove(B,P).gone,below,'付け根から先だけを落とす');
  }
  P.limbEdits=[];

  /* 樹冠の形：葉全体を包み、引いた所だけがふくらむ。根元と幹の付け根は動かない */
  const list=crownNow(B,P).shells, s0=list[0];
  assert.deepEqual(list.map(s=>s.key),crownNow(a.make().shapeBase,P).shells.map(s=>s.key));
  assert.equal(s0.key,0);
  const nodes=[...crownNow(B,P).group.keys()].filter(i=>crownNow(B,P).group[i]===0);
  const inside=nodes.filter(i=>{ const u=ringAt((B.py[i]-s0.bottom)/s0.height), v=(Math.atan2(B.pz[i]-s0.center[1],B.px[i]-s0.center[0])/(2*Math.PI)+1)*8, q=shellPoint(s0,null,u,v);
    return Math.hypot(B.px[i]-s0.center[0],B.pz[i]-s0.center[1])<=1.15*Math.hypot(q[0]-s0.center[0],q[2]-s0.center[1])+.3; }).length/nodes.length;
  assert.ok(inside>.8,'形が葉を包んでいない '+inside);
  const crown=f=>{ const e=crownBlank(seed,0); f(e); P.crownEdits=[e]; return e; };
  const turnOf=i=>((Math.atan2(B.pz[i]-s0.center[1],B.px[i]-s0.center[0])/(2*Math.PI)*8)%8+8)%8, off=i=>Math.hypot(B.px[i]-s0.center[0],B.pz[i]-s0.center[1]);
  const far=nodes.filter(i=>off(i)>.6*s0.radius[2][0] && ringAt((B.py[i]-s0.bottom)/s0.height)>1);
  const gain=(M,ks)=>ks.reduce((s,i)=>s+Math.hypot(M.px[i]-s0.center[0],M.pz[i]-s0.center[1])/off(i),0)/ks.length;
  // 縦の線：その側だけが張り出し、反対側は動かない
  crown(e=>e.swell.forEach(r=>{ r[0]=1.5; }));
  M=shapeMove(B,P);
  const front=far.filter(i=>Math.min(turnOf(i),8-turnOf(i))<.3), back=far.filter(i=>Math.abs(turnOf(i)-4)<1.5);
  assert.ok(gain(M,front)>1.3,'引いた側がふくらまない'); assert.ok(Math.abs(gain(M,back)-1)<.05,'反対側も動いた');
  for(let i=0;i<B.n;i++) if(B.py[i]<.6 && B.rad[i]>.5*B.rad[0]) assert.ok(dist([M.px[i],M.py[i],M.pz[i]],[B.px[i],B.py[i],B.pz[i]])<.02,'根元が動いた');
  sound(a.make(),'縦の線');
  // 上の端：樹冠が高くなる
  crown(e=>{ e.rise[6]=.3; }); M=shapeMove(B,P);
  assert.ok(Math.max(...nodes.map(i=>M.py[i]))>Math.max(...nodes.map(i=>B.py[i]))+.15*s0.height,'上へ伸びない');
  // 葉の量
  P.crownEdits=list.map(s=>({...crownBlank(seed,s.key),leaf:.5}));
  const half=a.leaves(a.make());
  assert.ok(half<.75*leaves && half>.2*leaves,'葉の量が効いていない '+half/leaves);
  // 大きくしても、葉の数の上限で途中から先が裸にならない
  crown(e=>e.swell.forEach(r=>r.fill(1.8)));
  assert.ok(a.leaves(a.make())<60000,'葉が上限で打ち切られた');
  P.crownEdits=[];
  /* 枝を樹冠の外へ離すと、形も分かれる。離した枝の形は、枝をさらに動かしても同じ番号のまま */
  const away=(q,g)=>{ const e=q.nodes.at(-1), x=B.px[e]-B.px[q.start], z=B.pz[e]-B.pz[q.start], d=Math.hypot(x,z)||1; return edit(q,{bend:[.15,.4,.75,1].map(t=>[x/d*t*g,-g*t,z/d*t*g]),length:1.1}); };
  const stray=limbs.filter(q=>q.parent===null).find(q=>{ P.limbEdits=[away(q,.6)]; return crownNow(B,P).shells.some(s=>s.key===q.id); });
  assert.ok(stray,'離した枝の形が分かれない');
  P.limbEdits=[away(stray,.7)]; assert.ok(crownNow(B,P).shells.some(s=>s.key===stray.id));
  P.crownEdits=[{...crownBlank(seed,stray.id),swell:Array.from({length:5},()=>Array(8).fill(1.4))}];
  let t=a.make(); sound(t,'離した枝の形');
  P.limbEdits=[];

  /* 全部を重ねて、枝の面を作る・保存して同じ形に戻す */
  P.limbEdits=[edit(l,{bend:[[0,.02,0],[0,.05,0],[0,.1,0],[0,.15,0]],length:1.2,thick:1.3}),edit(limbs.find(x=>x!==l && !below[x.start]) || limbs[0],{cut:.5})];
  crown(e=>{ e.swell[2].fill(1.3); e.swell[1][3]=.7; e.rise[6]=.1; e.leaf=1.2; });
  t=a.make(); sound(t,'全部');
  const g=a.wood(t);
  assert.ok(g.index.count>0 && g.attributes.position.array.every(Number.isFinite),'枝の面が作れない');
  const file=a.treeProject.save(), other=fresh();
  other.treeProject.restore(file);
  assert.equal(other.treeProject.save(),file);
  same(t,other.make());
  const snap=fresh(); snap.treeProject.load(a.treeProject.snapshot()); same(t,snap.make());
  // 別のシードには効かず、元のシードに戻すと残っている
  P.seed=seed+1; const next=a.make(); assert.equal(shapeMove(next.shapeBase,P),null);
  P.seed=seed; same(t,a.make());
  // 若い木・老いた木にしても壊れない
  for(const y of [3,8,age+30]){ P.age=y; const u=a.make(); sound(u,y+'年'); crownNow(u.shapeBase,P); mainLimbs(u.shapeBase); }
  P.age=age;
  for(const spoil of [d=>d.edits.limbs[0].bend.pop(),d=>{d.edits.limbs[0].length=9;},d=>{d.edits.limbs[0].cut=2;},d=>{d.edits.limbs.push(d.edits.limbs[0]);},d=>{delete d.edits.limbs;},
    d=>{d.edits.crown[0].swell[0][0]=9;},d=>{d.edits.crown[0].swell.pop();},d=>{d.edits.crown[0].rise[0]='1';},d=>{d.edits.crown[0].key=-1;},d=>{d.edits.crown.push(d.edits.crown[0]);},d=>{d.edits.crown={};}]){
    const d=JSON.parse(file); spoil(d);
    assert.throws(()=>a.treeProject.restore(JSON.stringify(d)));
    assert.equal(a.treeProject.save(),file);
  }
  console.log(species,'主枝',limbs.length,'樹冠の形',list.length,'離した枝',stray.id,'保存・復元 OK');
}
