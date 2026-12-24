// 造形の編集（主枝のパス、枝を切る所、樹冠の形）：動かした所だけが動くか、枝が浮かないか、離した枝の形が分かれるか、保存して同じ形に戻るか、
// 葉の量が効くか、枝の面を作れるか。引数に樹種を渡すと、その樹種だけ調べる
const fs=require('node:fs'), assert=require('node:assert/strict');
const dir=__dirname+'/../src/js/';
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-8]/.test(f)).map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const fresh=()=>new Function('THREE',src+`\nreturn {P,LIMB_AT,treeProject,speciesDefaults,mainLimbs,crownBlank,crownNow,cutAddress,cutNode,ringAt,shellPoint,shapeMove,seated,limbPull,limbPointAdd,limbPointDrop,limbOffset,cutSpot,seatOf,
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
  const a=fresh(), {P,mainLimbs,crownBlank,crownNow,cutAddress,cutNode,ringAt,shellPoint,shapeMove}=a;
  Object.assign(P,{species},a.speciesDefaults(species),{seed,age});
  const plain=a.make(), B=plain.shapeBase, limbs=mainLimbs(B), leaves=a.leaves(plain);
  assert.ok(limbs.length>=5,'選べる主枝が少ない');
  assert.equal(new Set(limbs.map(l=>l.id)).size,limbs.length,'主枝の番号が重なる');
  const edit=(l,{bend,...more})=>({seed,id:l.id,slide:0,turn:0,hold:false,points:a.LIMB_AT.map((at,k)=>({at,move:bend?.[k] || [0,0,0],pin:false})),length:1,thick:1,...more});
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
  P.limbEdits=[];

  /* 操作点：足しても消しても形が大きく変わらない。範囲0なら1点だけ、固定した点とその先は動かない */
  const bent=edit(l,{bend:[[.02,.05,0],[.05,-.1,0],[-.08,.2,0],[.1,.3,0]]}).points;
  const apart=(x,y)=>Math.max(...Array.from({length:101},(_,k)=>dist(a.limbOffset(x,k/100),a.limbOffset(y,k/100))));
  let more=bent; for(const at of [.12,.37,.62,.9]){ const next=a.limbPointAdd(more,at); assert.ok(apart(more,next)<.02,'点を足すと形が変わる'); more=next; }
  assert.equal(a.limbPointAdd(more,.38),null); assert.equal(a.limbPointDrop(more,more.length-1),null);
  assert.ok(apart(a.limbPointDrop(more,2),more)<.02,'足した点を消すと形が変わる');
  assert.deepEqual(a.limbPull(bent,2,0,false),[0,0,1,0]);
  assert.deepEqual(a.limbPull(bent.map((q,k)=>({...q,pin:k===1})),2,1,true),[0,0,1,1]);
  assert.deepEqual(a.limbPull(bent.map((q,k)=>({...q,pin:k===2})),1,1,true).slice(1),[1,0,0]);

  /* 付け根：親の筋の上へ付け替わり、枝は形を保って運ばれ、ほかの枝は動かない */
  const loose=limbs.filter(x=>a.seatOf(B,x.id)).slice(0,2);
  assert.ok(loose.length,'付け根を動かせる枝がない');
  for(const [k,x] of loose.entries()){
    const [slide,turn]=k%2 ? [.11,50] : [-.1,0];
    P.limbEdits=[edit(x,{slide,turn})];
    const S=a.seated(B,P), rail=a.seatOf(B,x.id), start=S.to[x.start], t=a.make(), carried=new Uint8Array(B.n); sound(t,'付け根');
    assert.equal(S.key[start],x.id); assert.ok(S.par[start]<start);
    assert.ok(rail.nodes.includes(S.from[S.par[start]]),'親の筋から外れた');
    for(let i=1;i<B.n;i++){
      carried[i]=i===x.start || carried[B.par[i]] ? 1 : 0;
      const k=S.to[i], q=B.par[i];
      if(carried[i]) assert.ok(Math.abs(dist([S.px[k],S.py[k],S.pz[k]],[S.px[S.par[k]],S.py[S.par[k]],S.pz[S.par[k]]])-dist([B.px[i],B.py[i],B.pz[i]],[B.px[q],B.py[q],B.pz[q]]))<1e-4,'枝の形が変わった');
      else assert.ok(Math.abs(S.px[k]-B.px[i])+Math.abs(S.py[k]-B.py[i])+Math.abs(S.pz[k]-B.pz[i])<1e-6,'ほかの枝が動いた');
    }
    for(let i=1;i<S.n;i+=7){ const c=a.cutSpot(S,cutAddress(S,i,.5)); assert.ok(c.i===i && Math.abs(c.u-.5)<.05,'付け根を動かすと、切る所がずれる'); }
    if(!k) assert.ok(a.wood(t).attributes.position.array.every(Number.isFinite),'付け根：枝の面が作れない');
    assert.ok(Math.abs(a.leaves(t)-leaves)<.02*leaves,'付け根：葉の量が変わった');
  }
  P.limbEdits=[];

  /* 枝を切る：どの節も道順から見つかる。切った先だけがなくなり、残りは動かない */
  for(let i=1;i<B.n;i++) assert.equal(cutNode(B,cutAddress(B,i,.5)),i,'切る所の道順');
  const cutAt=(...list)=>{ P.branchCuts=[{seed,saw:false,cuts:list}]; }, half_=l.nodes[l.at.findIndex(t=>t>.5)];
  const past=new Uint8Array(B.n);
  for(let i=1;i<B.n;i++) past[i]=past[B.par[i]] || B.par[i]===half_ ? 1 : 0;
  cutAt(cutAddress(B,half_,.6)); M=shapeMove(B,P);
  assert.deepEqual(M.gone,past,'切った先だけを落とす');
  for(let i=0;i<B.n;i++) if(!past[i] && i!==half_) assert.ok(M.px[i]===B.px[i] && M.py[i]===B.py[i] && M.rad[i]===B.rad[i],'切った所以外が変わった');
  const stump=a.make(); sound(stump,'途中で切る'); assert.ok(stump.n<plain.n); a.wood(stump);
  const own=t=>[...t.broken.values()].filter(w=>w.cut).length;
  assert.equal(own(stump),1,'切り口がない');
  // 横枝を付け根で切ると、切り株を残さない
  const twig=limbs.find(x=>x.start>0 && B.cont[B.par[x.start]]!==x.start);
  cutAt(cutAddress(B,twig.start,0)); assert.ok(shapeMove(B,P).gone[twig.start]); const clean=a.make(); sound(clean,'付け根で切る'); assert.equal(own(clean),0);
  // 幹ごと高さをそろえて、まとめて切る
  const level=[]; for(let i=1;i<B.n;i++) if(B.py[i]>.6*B.top && B.py[B.par[i]]<=.6*B.top) level.push(cutAddress(B,i,(.6*B.top-B.py[B.par[i]])/(B.py[i]-B.py[B.par[i]])));
  cutAt(...level); const flat=a.make(); sound(flat,'まとめて切る'); a.wood(flat);
  assert.ok(level.length>1 && a.leaves(flat)<leaves,'まとめて切る');
  /* 切った後の芽吹き：年数を付けた切り口だけから出る。0年と、葉のない所から芽の出ない松・杉では何も変わらない */
  const thick=limbs.filter(x=>B.rad[x.nodes[x.nodes.length>>1]]>.02).slice(0,2).map(x=>x.nodes[x.nodes.length>>1]);
  assert.equal(thick.length,2,'太い枝がない');
  const years=(...y)=>{ cutAt(...thick.map((i,k)=>cutAddress(B,i,.5,y[k]))); return a.make(); };
  const still=years(0,0), grows=species==='ケヤキ' || species==='サクラ';
  for(const y of [[3,0],[0,8],[1,10]]){
    const t=years(...y); sound(t,'芽吹き'); a.wood(t);
    if(!grows){ same(t,still); continue; }
    assert.ok(t.n>still.n+5,'芽吹いていない');
    // 新しい枝は home に切り口の節を持つ。年数が0の切り口から出ていないこと、なくなった枝の長さより伸びないこと
    const M=shapeMove(B,P);
    for(let k=0;k<2;k++){
      const i=thick[k], stump=[M.px[i],M.py[i],M.pz[i]]; let far=0, reach=0;
      for(let j=0;j<t.n;j++) if(t.home[j]===i) far=Math.max(far,dist([t.px[j],t.py[j],t.pz[j]],stump));
      const lost=new Uint8Array(B.n); for(let j=i+1;j<B.n;j++) if(B.par[j]===i || lost[B.par[j]]){ lost[j]=1; reach=Math.max(reach,dist([B.px[j],B.py[j],B.pz[j]],stump)); }
      if(!y[k]) assert.ok(far<1e-6,'年数が0の切り口から出た'); else assert.ok(far>.1 && far<Math.max(1.5,1.1*reach),'新しい枝が飛び出した '+far.toFixed(2)+' / '+reach.toFixed(2));
    }
  }
  P.branchCuts=[];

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
  P.limbEdits=[edit(l,{bend:[[0,.02,0],[0,.05,0],[0,.1,0],[0,.15,0]],length:1.2,thick:1.3}),edit(loose[0]===l ? loose[1] : loose[0],{slide:.05,turn:-30,hold:true})];
  { const x=limbs.find(x=>x!==l && !below[x.start]) || limbs[0]; cutAt(cutAddress(B,x.nodes[x.nodes.length>>1],.5,4),cutAddress(B,B.n-1,.5)); }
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
  for(const spoil of [d=>d.edits.limbs[0].points.pop(),d=>{d.edits.limbs[0].points[1].at=.25;},d=>{d.edits.limbs[0].slide=2;},d=>{d.edits.limbs[0].length=9;},d=>{d.edits.cuts[0].cuts[0][1]=2;},d=>{d.edits.cuts[0].cuts[0][2]=11;},d=>{d.edits.cuts[0].cuts.push(d.edits.cuts[0].cuts[0]);},d=>{d.edits.cuts[0].cuts=[];},d=>{delete d.edits.cuts;},d=>{delete d.edits.cuts[0].saw;},d=>{d.edits.limbs.push(d.edits.limbs[0]);},d=>{delete d.edits.limbs;},
    d=>{d.edits.crown[0].swell[0][0]=9;},d=>{d.edits.crown[0].swell.pop();},d=>{d.edits.crown[0].rise[0]='1';},d=>{d.edits.crown[0].key=-1;},d=>{d.edits.crown.push(d.edits.crown[0]);},d=>{d.edits.crown={};}]){
    const d=JSON.parse(file); spoil(d);
    assert.throws(()=>a.treeProject.restore(JSON.stringify(d)));
    assert.equal(a.treeProject.save(),file);
  }
  console.log(species,'主枝',limbs.length,'樹冠の形',list.length,'離した枝',stray.id,'保存・復元 OK');
}
