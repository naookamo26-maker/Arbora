/* ---------- 枝の付け根を動かす ----------
   主枝の編集（042）の slide と turn を骨格に掛ける。枝を、親の幹や枝の別の所へ付け替え、先の枝ごと平行に運ぶ。
   親は、根元側の端から「続きの枝」（cont）をたどった1本の筋。幹から出る枝は、分かれ目を越えて、幹の続きになっている主枝の上へも動かせる。
   付ける所に節がなければ足す。親が子より前に並ぶ決まりを守るために、節の番号は付け直す。
   戻り値の骨格 S は、動かす前の骨格を raw に持つ。
     from  今の節 → 動かす前の節（足した節は、分けた区間の先側の節）、to はその逆
     lo・hi 今の節の区間が、動かす前の区間のどこからどこまでか（切る所の割合を直すのに使う）
     spin  回した節の回転 */
const SEAT_PIPE=2.3;   // 太さは、断面の足し算（040 のパイプモデル）で付け替える
const seatOf=(B,id)=>{ const raw=B.raw || B, l=mainLimbs(raw).find(l=>l.id===id); return l ? seatRail(raw,l.start) : null; };
// 付け根が乗っている親の筋。nodes と、根元からの長さ arc、今の付け根の位置 home、動ける範囲。幹の続きの枝は動かせない（null）
function seatRail(B,start){
  const {par,cont,px,py,pz,rad}=B, q=par[start];
  if(cont[q]===start) return null;
  let head=q;
  while(head>0 && cont[par[head]]===head) head=par[head];
  const nodes=head>0 ? [par[head]] : [], arc=[], r=rad[start];
  for(let i=head;i>=0;i=cont[i]) nodes.push(i);
  let s=0;
  nodes.forEach((i,k)=>{ if(k){ const a=nodes[k-1]; s+=Math.hypot(px[i]-px[a],py[i]-py[a],pz[i]-pz[a]); } arc.push(s); });
  const home=arc[nodes.indexOf(q)];
  // 根張りと、親の枝の付け根の中へは入れない。親が細くなりすぎる先へも出さない
  let last=nodes.length-2;
  while(last>0 && rad[nodes[last]]<.45*r) last--;
  const from=Math.min(home,head>0 ? 1.5*rad[nodes[0]] : Math.max(.3,1.6*rad[0])), to=Math.max(home,arc[Math.max(0,last)]);
  return {nodes,arc,home,length:s,from,to};
}
const slideIn=(rail,slide)=>THREE.MathUtils.clamp(rail.home+slide*rail.length,rail.from,rail.to);

function seated(base,p){
  const raw=base.raw || base, moved=limbEditsOf(p).filter(e=>e.slide || e.turn);
  if(!moved.length) return raw;
  const id=JSON.stringify(moved.map(e=>[e.id,e.slide,e.turn]));
  if(raw.seat?.id===id) return raw.seat.B;
  const start=new Map();
  for(let i=1;i<raw.n;i++) if(raw.key[i]>=0) start.set(raw.key[i],i);
  const jobs=moved.map(e=>({e,start:start.get(e.id)})).filter(j=>j.start!==undefined).sort((a,b)=>a.start-b.start);
  const spots=[raw,raw.rest].map(o=>[Array.from(o.px),Array.from(o.py),Array.from(o.pz)]);
  const par=Array.from(raw.par), cont=Array.from(raw.cont), rad=Array.from(raw.rad), from=par.map((_,i)=>i), lo=par.map(()=>0), hi=par.map(()=>1), spin=new Map();
  const V=(P,i)=>new THREE.Vector3(P[0][i],P[1][i],P[2][i]), kidsOf=()=>{ const k=par.map(()=>[]); par.forEach((q,i)=>{ if(q>=0) k[q].push(i); }); return k; };
  let done=0;
  for(const {e,start:limb} of jobs){
    const rail=seatRail(raw,limb); if(!rail) continue;
    const q=raw.par[limb], s=slideIn(rail,e.slide), length=(a,b)=>V(spots[0],a).distanceTo(V(spots[0],b));
    let host=q;
    if(Math.abs(s-rail.home)>.02){
      let k=1; while(k<rail.nodes.length-1 && rail.arc[k]<s) k++;
      const f=(s-rail.arc[k-1])/((rail.arc[k]-rail.arc[k-1]) || 1);
      let b=rail.nodes[k]; while(lo[b]>f) b=par[b];
      const a=par[b], u=(f-lo[b])/(hi[b]-lo[b]), l=length(a,b);
      if(u*l<.02) host=a; else if((1-u)*l<.02) host=b;
      else {
        host=par.length;
        for(const P of spots) for(const x of P) x.push(x[a]+(x[b]-x[a])*u);
        par.push(a); cont.push(b); rad.push(rad[a]+(rad[b]-rad[a])*u); from.push(from[b]); lo.push(lo[b]); hi.push(f);
        par[b]=host; lo[b]=f; if(cont[a]===b) cont[a]=host;
      }
    }
    done++;
    if(host!==q){
      par[limb]=host;
      // 枝の分の断面を、通り道になる区間に足し、通らなくなった区間から引く
      const up=s>rail.home, r=rad[limb]**SEAT_PIPE, kids=kidsOf();
      for(let i=up ? host : q, stop=up ? q : host;i!==stop && i>=0;i=par[i])
        rad[i]=up ? (rad[i]**SEAT_PIPE+r)**(1/SEAT_PIPE) : Math.max(...kids[i].map(c=>rad[c]),Math.max(0,rad[i]**SEAT_PIPE-r)**(1/SEAT_PIPE));
      for(let i=host;i>0;i=par[i]) rad[par[i]]=Math.max(rad[par[i]],rad[i]);
    }
    const ahead=cont[host]>=0 ? cont[host] : host, axis=V(spots[0],ahead).sub(V(spots[0],par[host]>=0 ? par[host] : host)).normalize();
    // 立った幹のまわりは、枝の起き上がる角度が変わらないように、鉛直の軸で回す。寝た枝のまわりは、その枝の軸で回す
    axis.multiplyScalar(axis.y<0 ? -1 : 1).lerp(new THREE.Vector3(0,1,0),THREE.MathUtils.smoothstep(Math.abs(axis.y),.35,.75)).normalize();
    const turn=new THREE.Quaternion().setFromAxisAngle(axis,THREE.MathUtils.degToRad(e.turn));
    const under=new Uint8Array(raw.n); under[limb]=1;
    for(let i=limb+1;i<raw.n;i++) if(under[raw.par[i]]) under[i]=1;
    const v=new THREE.Vector3();
    for(const P of spots){
      const a=V(P,q), b=V(P,host);
      for(let i=limb;i<raw.n;i++) if(under[i]){ v.set(P[0][i],P[1][i],P[2][i]).sub(a).applyQuaternion(turn).add(b); P[0][i]=v.x; P[1][i]=v.y; P[2][i]=v.z; }
    }
    if(e.turn) for(let i=limb;i<raw.n;i++) if(under[i]) spin.set(i,spin.has(i) ? turn.clone().multiply(spin.get(i)) : turn);
  }
  if(!done) return raw;
  // 元の並びのまま、親が後ろにある節だけ、親を先に置く
  const order=[], map=new Int32Array(par.length).fill(-1);
  for(let i=0;i<par.length;i++){
    const line=[];
    for(let j=i;j>=0 && map[j]<0;j=par[j]){ map[j]=0; line.push(j); }
    while(line.length){ const j=line.pop(); map[j]=order.length; order.push(j); }
  }
  const pick=a=>Float32Array.from(order,i=>a[i]), link=a=>Int32Array.from(order,i=>a[i]<0 ? -1 : map[a[i]]);
  const [now,rest]=spots.map(P=>({px:pick(P[0]),py:pick(P[1]),pz:pick(P[2])}));
  const S={...raw,n:order.length,par:link(par),cont:link(cont),...now,rad:pick(rad),rest,key:Int32Array.from(order,i=>i<raw.n ? raw.key[i] : -1),
    raw,from:Int32Array.from(order,i=>from[i]),to:map.slice(0,raw.n),lo:pick(lo),hi:pick(hi),spin:new Map([...spin].map(([i,q])=>[map[i],q])),
    limbs:null,sprays:null,map:null,shellCache:null,seat:null};
  raw.seat={id,B:S};
  return S;
}
// 生成した木 T の節を、付け替えた骨格 S の並びにする。位置と太さは、この後 shapeTree が書き込む
function seatTree(T,S){
  pickNodes(T,Array.from(S.from),S.to);
  T.par=T.par.constructor.from(S.par); T.cont=T.cont.constructor.from(S.cont);
  T.kids=Array.from({length:S.n},()=>[]);
  for(let i=1;i<S.n;i++) T.kids[S.par[i]].push(i);
  countTips(T);
  const v=new THREE.Vector3();
  for(const [i,q] of S.spin){ v.set(T.dx[i],T.dy[i],T.dz[i]).applyQuaternion(q); T.dx[i]=v.x; T.dy[i]=v.y; T.dz[i]=v.z; }
}
