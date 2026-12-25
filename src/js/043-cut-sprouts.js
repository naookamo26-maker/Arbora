/* ---------- 切った後の芽吹き ----------
   ケヤキは、太い枝を切ると1年目に切り口の周りから十数本の細い枝がまとまって出て、年とともに勢いのある数本へ絞られる
   （街路樹の剪定の手引き）。桜とモミジは同じ出方で、数が少ない。松と杉は、葉のない古い枝を切っても芽が出ないので何もしない。
   新しい枝は骨格の節として足すので、太さ、葉、風、書き出しは元の枝と同じに扱われる。
   新しい枝は、折れて空いた所（元の枝が広がっていた範囲）へ伸びて止まる。枝ごとに、なくなった節の1つを行き先に選ぶので、
   年数を増やしても、元の樹冠から飛び出さない。
   ends は切り口の節（shapeTree で番号を付け直した後）、なくなった節の位置 space、切ってからの年数、乱数の種。
   桜は、伸びて1年目の枝には花を付けない */
const SPROUT={ケヤキ:{count:15,first:1.15,lift:.6},サクラ:{count:7,first:.95,lift:.4},モミジ:{count:6,first:.8,lift:.4}};
function cutSprouts(T,p,ends){
  const S=SPROUT[p.species], blooming=p.species==='サクラ' && p.blossom;
  if(!S) return;
  const V=i=>new THREE.Vector3(T.px[i],T.py[i],T.pz[i]), up=new THREE.Vector3(0,1,0), smooth=THREE.MathUtils.smoothstep;
  const rad=[], next=[], live=T.n, lists=['px','py','pz','dx','dy','dz','order','young','light','leafy','src','leafYaw','leafGain','home','par'], more=Object.fromEntries(lists.map(k=>[k,[]]));
  const rest=T.leafRest && Object.fromEntries(Object.keys(T.leafRest).map(k=>[k,[]]));
  let n=live;
  const at=i=>i<live ? V(i) : new THREE.Vector3(more.px[i-live],more.py[i-live],more.pz[i-live]);
  // 節 q の先に節を足す。from はその枝が出た元の節（値を引き継ぐ）
  function add(q,pt,r,from,{order,young,cont,gain=1}){
    const d=pt.clone().sub(at(q)).normalize(), i=n++;
    const value={px:pt.x,py:pt.y,pz:pt.z,dx:d.x,dy:d.y,dz:d.z,order,young,light:1,leafy:young<4 ? 1 : 0,src:-1,leafYaw:0,leafGain:gain,home:T.home[from],par:q};
    for(const k of lists) more[k].push(value[k]);
    // 葉を置く判定は編集前の位置で行うので、元の節からのずれを保つ
    if(rest) for(const k in rest) rest[k].push(k[0]==='p' ? value[k]-T[k][from]+T.leafRest[k][from] : value[k]);
    rad.push(r); next.push(-1); T.kids.push([]); T.kids[q].push(i);
    if(cont){ if(q<live) T.cont[q]=i; else next[q-live]=i; }
    return i;
  }
  // 1本の新しい枝。1年に1区間ずつ伸び、2年目からは前の年の区間に横枝が付く
  function shoot(R,q,start,dir,length,age,r,from,order,goal){
    let d=dir.clone(), pt=start.clone(), node=q;
    const total=age, sway=new THREE.Vector3(R()-.5,0,R()-.5).multiplyScalar(.5);
    let reach=0; for(let y=0;y<total;y++) reach+=length*.8**y;
    let gone=0;
    for(let y=0;y<total;y++){
      const l=length*.8**y, parts=Math.max(2,Math.round(l/.13)), old=total-1-y;
      for(let k=0;k<parts;k++){
        if(goal) d.addScaledVector(goal.clone().sub(pt).normalize(),.22);
        d.addScaledVector(up,S.lift*.13*(1-d.y)).addScaledVector(sway,.06).addScaledVector(new THREE.Vector3(R()-.5,R()-.5,R()-.5),.09).normalize();
        pt=pt.clone().addScaledVector(d,l/parts); gone+=l/parts;
        const width=Math.max(.0016,r*(1-.85*gone/reach));
        node=add(node,pt,width,from,{order,young:old,cont:node!==q,gain:!blooming ? .45 : age>1 ? (old ? .45 : .2) : 0});
        if(old>0 && order<6 && l>.2 && k>0 && k<parts-1 && R()<.4){
          const side=new THREE.Vector3().crossVectors(d,new THREE.Vector3(R()-.5,R()-.5,R()-.5)).normalize();
          shoot(R,node,pt,d.clone().multiplyScalar(.75).addScaledVector(side,.7).normalize(),l*(.25+.25*R())/Math.sqrt(old),old,width*.6,from,order+1);
        }
      }
    }
  }
  // 上に別の切り口が重なる所は日陰になり、伸びが鈍く、先に枯れる
  const cuts=ends.filter(e=>e.years && T.rad[e.node]>=.015).map(e=>V(e.node));
  const shadeOf=x=>{ let k=0; for(const y of cuts){ const h=y.y-x.y; if(h>.5 && Math.hypot(y.x-x.x,y.z-x.z)<.5*h+.3) k++; } return 1/(1+.18*k); };
  const all=ends.flatMap(e=>e.space);
  for(const {node:c,seed,years} of ends){
    const r=T.rad[c], q=T.par[c], R=rng(seed);
    if(!years || r<.015 || q<0) continue;
    // 切り口までの最後の節を短く分け、新しい枝の付け根を切り口の近くへ散らす。先端の印は、新しい端の節へ移す
    const a=V(q), b=V(c), length=a.distanceTo(b), axis=b.clone().sub(a).normalize(), step=Math.max(.05,r*.7);
    const parts=Math.max(1,Math.min(6,Math.floor(length/step)));
    const light=shadeOf(b), seats=[], rq=T.rad[q], cut=T.broken?.get(c);
    if(parts>1){
      const put=u=>a.clone().lerp(b,u), first=1/parts, p0=put(first);
      const shift=p0.clone().sub(b);
      if(T.leafRest){ T.leafRest.px[c]+=shift.x; T.leafRest.py[c]+=shift.y; T.leafRest.pz[c]+=shift.z; }
      T.px[c]=p0.x; T.py[c]=p0.y; T.pz[c]=p0.z; T.rad[c]=rq+(r-rq)*first;
      let last=c; seats.push([c,length*(1-first)]);
      for(let k=2;k<=parts;k++){
        last=add(last,put(k/parts),rq+(r-rq)*k/parts,c,{order:T.order?.[c] ?? 0,young:T.young?.[c] ?? p.age,cont:true});
        if(k<parts) seats.push([last,length*(1-k/parts)]);
      }
      if(cut){ T.broken.delete(c); T.broken.set(last,cut); }
    }
    // 折れて丸裸に残った長い枝では、途中からも出る
    let bare=length;
    for(let i=q;i>0 && bare<3.5 && (bare<.6 || T.rad[i]<2*r && T.tips[i]<=60);i=T.par[i]){ seats.push([i,bare]); bare+=V(i).distanceTo(V(T.par[i])); }
    const space=all.filter(v=>v.distanceToSquared(b)<16);
    // 太い切り口ほど数が多い。年とともに、勢いのある枝へ絞られる
    const born=Math.max(2,Math.round(S.count*(1-Math.exp(-r/.045)))), keep=years===1 ? born : Math.max(light>.45 ? Math.min(4,born) : light>.3 ? 1 : 0,Math.round(born*light*.74**(years-1)));
    const side=new THREE.Vector3().crossVectors(axis,Math.abs(axis.y)<.9 ? up : new THREE.Vector3(1,0,0)).normalize(), other=new THREE.Vector3().crossVectors(axis,side);
    const turn=R()*6.28, buds=[];
    for(let k=0;k<born;k++){
      const away=R()<.35 ? R()*bare : -Math.log(1-.95*R())*Math.max(.1,2.2*r), th=turn+k*2.39996;
      const out=side.clone().multiplyScalar(Math.cos(th)).addScaledVector(other,Math.sin(th));
      // 上を向いた芽ほど勢いがある
      buds.push({away,out,force:(.55+.45*R())*(.72+.28*out.y*Math.sqrt(1-axis.y**2))*(1-.2*smooth(away,.2,.9))});
    }
    buds.sort((x,y)=>y.force-x.force);
    for(const {away,out,force} of buds.slice(0,keep)){
      const seat=seats.reduce((x,y)=>Math.abs(y[1]-away)<Math.abs(x[1]-away) ? y : x,seats[0]);
      if(!seat) continue;
      let long=S.first*force*(.4+.6*light)*(.55+.45*smooth(r,.012,.08));
      const from=at(seat[0]), width=seat[0]<live ? T.rad[seat[0]] : rad[seat[0]-live];
      // 付け根は枝の中心から始め、最初の節を樹皮の外へ出す
      const skin=from.clone().addScaledVector(out,width*1.02);
      // 行き先は、芽の向きに近い所から選ぶ。新しい枝は、そこまでの8割で止まる
      let goal=null, best=-1;
      for(let k=0;k<24 && space.length;k++){
        const to=space[Math.floor(R()*space.length)], way=to.clone().sub(skin), far=way.length(), score=(way.dot(out)/far+1.2)*Math.min(1,far/3)*(.6+.4*R());
        if(score>best){ best=score; goal=to; }
      }
      if(!goal) continue;
      const far=goal.distanceTo(skin), dir=out.clone().addScaledVector(axis,.3).addScaledVector(goal.clone().sub(skin).normalize(),.6).normalize();
      let grown=0; for(let y=0;y<years;y++) grown+=long*.8**y;
      long*=Math.min(1,.8*far/grown);
      if(long*years<.12) continue;
      const wide=(.0042+.0028*(years-1))*Math.sqrt(long);
      const base=add(seat[0],skin,Math.min(wide*1.15,width*.6),c,{order:(T.order?.[c] ?? 0)+1,young:years,cont:false});
      shoot(R,base,skin,dir,long,years,Math.min(wide,width*.55),c,(T.order?.[c] ?? 0)+1,goal);
    }
  }
  if(n===live) return;
  const join=(a,b)=>Array.isArray(a) ? a.concat(b) : (()=>{ const x=new a.constructor(a.length+b.length); x.set(a); x.set(b,a.length); return x; })();
  for(const k of lists) if(T[k]) T[k]=join(T[k],more[k]);
  if(rest) for(const k in rest) T.leafRest[k]=join(T.leafRest[k],rest[k]);
  T.rad=join(T.rad,rad); T.cont=join(T.cont,next);
  if(T.masses){
    const id=[], old=T.masses.id;
    for(let i=live;i<n;i++) id.push(T.par[i]<live ? old[T.par[i]] : id[T.par[i]-live]);
    T.masses={...T.masses,weight:join(T.masses.weight,id.map(()=>1)),id:join(old,id)};
  }
  T.n=n; T.tips=new Int32Array(n);
  for(let i=n-1;i>=0;i--){ if(!T.kids[i].length) T.tips[i]=1; if(i) T.tips[T.par[i]]+=T.tips[i]; }
}
