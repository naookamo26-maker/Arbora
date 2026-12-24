/* ---------- 枝の付け根を動かす ----------
   主枝の編集（042）の seat と turn を骨格に掛ける。枝を、親の別の所や、ほかの枝・幹へ付け替え、先の枝ごと平行に運ぶ。
   付ける所に節がなければ足す。親が子より前に並ぶ決まりを守るために、節の番号は付け直す。
   戻り値の骨格 S は、動かす前の骨格を raw に持つ。
     from  今の節 → 動かす前の節（足した節は、分けた区間の先側の節）、to はその逆
     lo・hi 今の節の区間が、動かす前の区間のどこからどこまでか（切る所の割合を直すのに使う）
     spin  回した節の回転、moved は付け替えた枝の番号 */
const SEAT_PIPE=2.3;    // 太さは、断面の足し算（040 のパイプモデル）で付け替える
const SEAT_LEAST=.5;    // 付けられる所の細さの下限（付ける枝の太さに対する比）
// 付け根を動かせる枝か。幹や親の枝の続きになっている枝は動かせない
const seatFree=(B,id)=>{ const raw=B.raw || B, l=mainLimbs(raw).find(l=>l.id===id); return !!l && raw.cont[raw.par[l.start]]!==l.start; };
// 節 start から先の枝を付けられる区間（先側の節の番号で答える）。自分の先、細すぎる枝、枝先、根張り、枝の付け根の中を除く
function seatSpots(B,start){
  const {n,par,cont,px,py,pz,rad}=B, ok=new Uint8Array(n), under=new Uint8Array(n), run=new Float32Array(n), foot=new Float32Array(n), low=Math.max(.3,1.6*rad[0]);
  under[start]=1;
  for(let i=1;i<n;i++){
    const q=par[i], side=cont[q]!==i;
    if(under[q]) under[i]=1;
    run[i]=(side ? 0 : run[q])+Math.hypot(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]);
    foot[i]=side ? 1.5*rad[q] : foot[q];
    ok[i]=!under[i] && cont[i]>=0 && !B.sick[i] && rad[i]>=SEAT_LEAST*rad[start] && (foot[i] ? run[i]>foot[i] : py[i]>low) ? 1 : 0;
  }
  return ok;
}

function seated(base,p){
  const raw=branched(base.raw || base,p), moved=limbEditsOf(p).filter(e=>e.seat || e.turn);
  if(!moved.length) return raw;
  const id=JSON.stringify(moved.map(e=>[e.id,e.seat,e.turn]));
  if(raw.seat?.id===id) return raw.seat.B;
  const start=new Map();
  for(let i=1;i<raw.n;i++) if(raw.key[i]>=0) start.set(raw.key[i],i);
  const jobs=moved.map(e=>({e,start:start.get(e.id)})).filter(j=>j.start!==undefined).sort((a,b)=>a.start-b.start);
  const spots=[raw,raw.rest].map(o=>[Array.from(o.px),Array.from(o.py),Array.from(o.pz)]);
  const par=Array.from(raw.par), cont=Array.from(raw.cont), rad=Array.from(raw.rad), from=par.map((_,i)=>i), lo=par.map(()=>0), hi=par.map(()=>1), spin=new Map();
  const V=(P,i)=>new THREE.Vector3(P[0][i],P[1][i],P[2][i]), kidsOf=()=>{ const k=par.map(()=>[]); par.forEach((q,i)=>{ if(q>=0) k[q].push(i); }); return k; };
  const under=limb=>{ const kids=kidsOf(), list=[limb]; for(let k=0;k<list.length;k++) list.push(...kids[list[k]]); return list; }, shifted=[];
  // 付け先の枝も動かすときは、その枝が自分の先から離れるまで待つ。互いの先に付け合う編集は効かない
  let wait=jobs.filter(j=>cont[par[j.start]]!==j.start);
  for(let last=0;wait.length!==last;){
    last=wait.length;
    wait=wait.filter(j=>!move(j.e,j.start));
  }
  function move(e,limb){
    const q=par[limb], length=(a,b)=>V(spots[0],a).distanceTo(V(spots[0],b)), f=e.seat?.[1];
    let host=q, b=e.seat ? cutNode(raw,e.seat) : -1;
    if(b>0){
      while(lo[b]>f) b=par[b];
      for(let i=b;i>=0;i=par[i]) if(i===limb) return false;
      const a=par[b], u=(f-lo[b])/(hi[b]-lo[b]), l=length(a,b);
      if(u*l<.02) host=a; else if((1-u)*l<.02) host=b;
      else {
        host=par.length;
        for(const P of spots) for(const x of P) x.push(x[a]+(x[b]-x[a])*u);
        par.push(a); cont.push(b); rad.push(rad[a]+(rad[b]-rad[a])*u); from.push(from[b]); lo.push(lo[b]); hi.push(f);
        par[b]=host; lo[b]=f; if(cont[a]===b) cont[a]=host;
        if(spin.has(b)) spin.set(host,spin.get(b));
      }
    }
    shifted.push(e.id);
    const list=under(limb);
    if(host!==q) par[limb]=host;
    if(host!==q && e.id<ADD_STEP){   // 足した枝は、元の幹の太さに含まれていない
      // 枝の分の断面を、新しい通り道に足し、通らなくなった区間から引く。両方が通る根元側は変わらない
      const was=rad.slice(), r=rad[limb]**SEAT_PIPE, kids=kidsOf(), line=new Set();
      for(let i=host;i>=0;i=par[i]) line.add(i);
      let meet=q;
      for(;!line.has(meet);meet=par[meet]) rad[meet]=Math.min(rad[meet],Math.max(...kids[meet].map(c=>rad[c]),Math.max(0,rad[meet]**SEAT_PIPE-r)**(1/SEAT_PIPE)));
      for(let i=host;i!==meet;i=par[i]) rad[i]=(rad[i]**SEAT_PIPE+r)**(1/SEAT_PIPE);
      for(let i=host;i>0;i=par[i]) rad[par[i]]=Math.max(rad[par[i]],rad[i]*Math.min(1,was[par[i]]/was[i]));
    }
    const ahead=cont[host]>=0 ? cont[host] : host, axis=V(spots[0],ahead).sub(V(spots[0],par[host]>=0 ? par[host] : host)).normalize();
    // 立った幹のまわりは、枝の起き上がる角度が変わらないように、鉛直の軸で回す。寝た枝のまわりは、その枝の軸で回す
    axis.multiplyScalar(axis.y<0 ? -1 : 1).lerp(new THREE.Vector3(0,1,0),THREE.MathUtils.smoothstep(Math.abs(axis.y),.35,.75)).normalize();
    const turn=new THREE.Quaternion().setFromAxisAngle(axis,THREE.MathUtils.degToRad(e.turn));
    const v=new THREE.Vector3();
    for(const P of spots){
      const a=V(P,q), b=V(P,host);
      for(const i of list){ v.set(P[0][i],P[1][i],P[2][i]).sub(a).applyQuaternion(turn).add(b); P[0][i]=v.x; P[1][i]=v.y; P[2][i]=v.z; }
    }
    if(e.turn) for(const i of list) spin.set(i,spin.has(i) ? turn.clone().multiply(spin.get(i)) : turn);
    return true;
  }
  if(!shifted.length) return raw;
  // 元の並びのまま、親が後ろにある節だけ、親を先に置く
  const order=[], map=new Int32Array(par.length).fill(-1);
  for(let i=0;i<par.length;i++){
    const line=[];
    for(let j=i;j>=0 && map[j]<0;j=par[j]){ map[j]=0; line.push(j); }
    while(line.length){ const j=line.pop(); map[j]=order.length; order.push(j); }
  }
  const pick=a=>Float32Array.from(order,i=>a[i]), link=a=>Int32Array.from(order,i=>a[i]<0 ? -1 : map[a[i]]);
  const [now,rest]=spots.map(P=>({px:pick(P[0]),py:pick(P[1]),pz:pick(P[2])}));
  const S={...raw,n:order.length,par:link(par),cont:link(cont),...now,rad:pick(rad),rest,key:Int32Array.from(order,i=>i<raw.n ? raw.key[i] : -1),sick:Uint8Array.from(order,i=>raw.sick[from[i]]),
    raw,from:Int32Array.from(order,i=>from[i]),to:map.slice(0,raw.n),lo:pick(lo),hi:pick(hi),spin:new Map([...spin].map(([i,q])=>[map[i],q])),
    moved:shifted,limbs:null,sprays:null,map:null,shellCache:null,seat:null,added:null};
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
