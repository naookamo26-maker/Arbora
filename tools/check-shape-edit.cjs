// 造形の編集（主枝のパスと樹冠の塊）：動かした所だけが動くか、切る・消す・写すで枝が浮かないか、保存して同じ形に戻るか、
// 葉の量が効くか、枝の面を作れるか。引数に樹種を渡すと、その樹種だけ調べる
const fs=require('node:fs'), assert=require('node:assert/strict');
const dir=__dirname+'/../src/js/';
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-8]/.test(f)).map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const fresh=()=>new Function('THREE',src+`\nreturn {P,LIMB_AT,treeProject,speciesDefaults,mainLimbs,clumpLayout,clumpBalls,clumpMembers,shapeMove,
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
  const a=fresh(), {P,mainLimbs,clumpLayout,clumpBalls,shapeMove,clumpMembers}=a;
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

  /* 塊：並びはいつも同じ。動かした塊が目標へ動き、離れた塊と根元は動かない */
  const list=clumpLayout(B);
  assert.deepEqual(list,clumpLayout(a.make().shapeBase));
  const balls=clumpBalls(B,list), copyList=()=>structuredClone(list);
  const out=balls.map((b,k)=>b && [Math.hypot(b.center[0],b.center[2]),k]).filter(Boolean).sort((x,y)=>y[0]-x[0])[0][1];
  const put=f=>{ const c=copyList(); f(c); P.clumpEdits=[{seed,grain:1,clumps:c}]; return c; };
  const push=balls[out].center.map((v,c)=>c===1 ? .02 : .1*v/Math.hypot(balls[out].center[0],balls[out].center[2]));
  let c=put(c=>{ c[out].move=push; });
  M=shapeMove(B,P);
  const after=clumpBalls(B,c,M), want=balls[out].center.map((v,k)=>v+push[k]*B.top), size=Math.hypot(...push)*B.top;
  assert.ok(dist(after[out].center,want)<.12*size,'塊が目標へ動いていない');
  const apart=balls.map((b,k)=>b && k!==out ? dist(b.center,after[k].center)/size : 0);
  assert.ok(Math.max(...apart)<.25,'ほかの塊が一緒に動きすぎる '+Math.max(...apart));
  for(let i=0;i<B.n;i++) if(B.py[i]<.6 && B.rad[i]>.5*B.rad[0]) assert.ok(dist([M.px[i],M.py[i],M.pz[i]],[B.px[i],B.py[i],B.pz[i]])<.02,'根元が動いた');
  sound(a.make(),'塊を動かす');
  c=put(c=>{ c[out].size=1.4; });
  const grown=clumpBalls(B,c,shapeMove(B,P))[out];
  assert.ok(grown.radius[0]>1.15*balls[out].radius[0],'塊が大きくなっていない');
  /* 葉の量・消す・写して足す */
  put(c=>c.forEach(q=>{ q.leaf=.5; }));
  const half=a.leaves(a.make());
  assert.ok(half<.75*leaves && half>.2*leaves,'葉の量が効いていない '+half/leaves);
  put(c=>{ c[out].off=true; });
  let t=a.make(); sound(t,'塊を消す');
  assert.ok(t.n<plain.n && a.leaves(t)<leaves);
  put(c=>c.forEach(q=>{ q.off=true; }));
  t=a.make(); sound(t,'全部の塊を消す'); a.wood(t);
  put(c=>{ c.push({...c[out],c:balls[out].center.map((v,k)=>(k===1 ? .8 : -.6)*v/B.top),copy:out}); });
  t=a.make(); sound(t,'塊を写す');
  assert.ok(t.n>plain.n && a.leaves(t)>leaves,'写した塊に枝と葉がない');

  /* 全部を重ねて、枝の面を作る・保存して同じ形に戻す */
  P.limbEdits=[edit(l,{bend:[[0,.02,0],[0,.05,0],[0,.1,0],[0,.15,0]],length:1.2,thick:1.3}),edit(limbs.find(x=>x!==l && !below[x.start]) || limbs[0],{cut:.5})];
  put(c=>{ c[out].move=push; c[out].size=1.2; c[out].leaf=1.3; c[(out+1)%c.length].off=true; c.push({...c[out],c:balls[out].center.map((v,k)=>(k===1 ? .8 : -.6)*v/B.top),move:[0,0,0],copy:out}); });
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
  for(const y of [3,8,age+30]){ P.age=y; const u=a.make(); sound(u,y+'年'); clumpBalls(u.shapeBase,clumpLayout(u.shapeBase)); mainLimbs(u.shapeBase); }
  P.age=age;
  for(const spoil of [d=>d.edits.limbs[0].bend.pop(),d=>{d.edits.limbs[0].length=9;},d=>{d.edits.limbs[0].cut=2;},d=>{d.edits.limbs.push(d.edits.limbs[0]);},d=>{delete d.edits.limbs;},
    d=>{d.edits.crown[0].clumps[0].size=0;},d=>{d.edits.crown[0].clumps[0].c=[0,'1',0];},d=>{d.edits.crown[0].clumps.at(-1).copy=99;},d=>{d.edits.crown[0].grain=7;},d=>{d.edits.crown={};}]){
    const d=JSON.parse(file); spoil(d);
    assert.throws(()=>a.treeProject.restore(JSON.stringify(d)));
    assert.equal(a.treeProject.save(),file);
  }
  console.log(species,'主枝',limbs.length,'塊',list.length,'写しと切りを含めた保存・復元 OK');
}
