/* ---------- 枝を足す ----------
   P.branchAdds：足した枝の並び { seed, no, from, yaw, on }。
     no    足した枝の番号（1〜）。from は写し元の枝、on は付ける所（どちらも 042 の cutAddress の形）、yaw は鉛直の軸で回す角度（度）
   新しい枝は、同じ木の側枝を先の小枝ごと写して作る。枝ぶり、太さの減り方、葉と花の付き方が、その木のほかの枝とそろう。
   起き上がる角度を保つために、鉛直の軸でだけ回す。写した節は骨格の最後に並べるので、元の節の番号は変わらない。
   写した枝の番号は no×ADD_STEP＋元の番号。元からある主枝と同じように、曲げる・付け根を動かす・切ることができる */
const ADD_STEP=1e7, ADD_MAX=40, ADD_SIZE={'小さい':.3,'ふつう':.5,'大きい':.75};
const branchAddsOf=p=>(p.branchAdds||[]).filter(e=>e.seed===p.seed);
// 枝を足した骨格。B は足す前か、足したあとの骨格（origin が足す前）
function branched(B,p){
  return branchAddsOf(p).reduce((A,e)=>addBranch(A,e),B.origin || B);
}
// 節 i から先の節を、番号の順に並べる
function branchNodes(B,i){
  const under=new Uint8Array(B.n), list=[i]; under[i]=1;
  for(let k=i+1;k<B.n;k++) if(under[B.par[k]]){ under[k]=1; list.push(k); }
  return list;
}
// 付ける所にいちばん近い節。枝先と根元は避ける
function addSeat(B,on){
  const i=cutNode(B,on); if(i<1) return -1;
  let q=on[1]<.5 || B.cont[i]<0 ? B.par[i] : i;
  while(q>=0 && B.py[q]<.4) q=B.cont[q];
  return q>0 && B.cont[q]>=0 ? q : -1;
}
function addBranch(B,e){
  const id=JSON.stringify([e.no,e.from,e.yaw,e.on]);
  if(B.added?.id===id) return B.added.B;
  const root=cutNode(B,e.from), host=addSeat(B,e.on);
  let A=B;
  if(root>0 && host>0){
    const list=branchNodes(B,root), n=B.n, m=list.length, at=new Map(list.map((i,k)=>[i,n+k])), q=B.par[root];
    const cs=Math.cos(e.yaw*Math.PI/180), sn=Math.sin(e.yaw*Math.PI/180);
    const join=(a,b)=>{ const x=new a.constructor(a.length+b.length); x.set(a); x.set(b,a.length); return x; };
    // 位置の並び S の、写した枝の位置
    const place=S=>{
      const out={px:[],py:[],pz:[]};
      for(const i of list){
        const x=S.px[i]-S.px[q], z=S.pz[i]-S.pz[q];
        out.px.push(S.px[host]+cs*x+sn*z); out.py.push(S.py[host]+S.py[i]-S.py[q]); out.pz.push(S.pz[host]+cs*z-sn*x);
      }
      return Object.fromEntries(['px','py','pz'].map(k=>[k,join(S[k],out[k])]));
    };
    // 親より太い枝は、親に合わせて細くする。小枝の太さは変えない
    const thin=Math.min(1,.8*B.rad[host]/B.rad[root]), smooth=THREE.MathUtils.smoothstep;
    A={...B,n:n+m,origin:B.origin || B,copies:[...B.copies||[],{no:e.no,start:n,nodes:list,host,cs,sn,from:q}],
      par:join(B.par,list.map((i,k)=>k ? at.get(B.par[i]) : host)),cont:join(B.cont,list.map(i=>B.cont[i]<0 ? -1 : at.get(B.cont[i]))),
      ...place(B),rest:place(B.rest),rad:join(B.rad,list.map(i=>B.rad[i]*(1-(1-thin)*smooth(B.rad[i],.004,.02)))),
      key:join(B.key,list.map(i=>B.key[i]<0 ? -1 : e.no*ADD_STEP+B.key[i]%ADD_STEP)),sick:join(B.sick,new Uint8Array(m)),
      limbs:null,sprays:null,map:null,shellCache:null,seat:null,added:null};
  }
  B.added={id,B:A};
  return A;
}
// 足した枝と、その先の枝。mainLimbs の並びに加える
function addedLimbs(A){
  const limbs=mainLimbs(A.origin).slice(), owner=new Map();
  const own=l=>{ for(const i of l.nodes.slice(1)) if(!owner.has(i)) owner.set(i,l.id); };
  limbs.forEach(own);
  for(const c of A.copies){
    let q=c.host; while(q>=0 && !owner.has(q)) q=A.par[q];
    const top={...limbPath(A,c.start),parent:q<0 ? null : owner.get(q),added:c.no,top:true}, inside=new Map(c.nodes.map((i,k)=>[i,c.start+k])), found=[];
    // 写し元で選べた枝は、写した枝でも選べる
    for(const l of limbs) if(l.start!==c.nodes[0] && inside.has(l.start)){
      const start=inside.get(l.start), base=limbs.find(x=>x.id===l.parent);
      found.push({...limbPath(A,start),parent:base && inside.has(base.start) ? A.key[inside.get(base.start)] : top.id,added:c.no});
    }
    limbs.push(top,...found); [top,...found].forEach(own);
  }
  return limbs;
}
// 生成した木 T に、写した枝の節を足す
function addNodes(T,A){
  for(const c of A.copies){
    const n=T.n, all=Array.from({length:n},(_,i)=>i).concat(c.nodes), map=Int32Array.from({length:n},(_,i)=>i), rest=T.leafRest;
    const q=c.from, turn=(x,z)=>[c.cs*x+c.sn*z,c.cs*z-c.sn*x];
    pickNodes(T,all,map);
    // 葉を置く判定に使う、編集前の位置
    c.nodes.forEach((i,k)=>{
      const o=n+k, [x,z]=turn(rest.px[i]-rest.px[q],rest.pz[i]-rest.pz[q]);
      T.leafRest.px[o]=rest.px[c.host]+x; T.leafRest.py[o]=rest.py[c.host]+rest.py[i]-rest.py[q]; T.leafRest.pz[o]=rest.pz[c.host]+z;
      for(const S of [T,T.leafRest]){ const d=turn(S.dx[o],S.dz[o]); S.dx[o]=d[0]; S.dz[o]=d[1]; }
      if(T.masses && T.masses.id[o]>=0) T.masses.id[o]+=c.no*ADD_STEP/100;
    });
    T.par=T.par.constructor.from(A.par.subarray(0,T.n)); T.cont=T.cont.constructor.from(A.cont.subarray(0,T.n));
    T.kids=Array.from({length:T.n},()=>[]);
    for(let i=1;i<T.n;i++) T.kids[T.par[i]].push(i);
    countTips(T);
  }
}
/* 足す枝の候補。付ける所の太さと大きさ（ADD_SIZE）に合う側枝を写し元に選び、まわりの枝が少ない方へ向ける。良い順に返す。
   M は今の形（shapeMove の戻り値か、編集前の骨格） */
function branchOffers(M,on,size){
  const S=M.B || M, A=S.raw || S, host=addSeat(A,on); if(host<0) return [];
  const spot=S.to ? S.to[host] : host, want=THREE.MathUtils.clamp(size*A.rad[host],.006,.14);
  const O=A.origin || A, tips=new Int32Array(O.n), reach=new Float32Array(O.n), ill=new Uint8Array(O.n);
  for(let i=O.n-1;i>0;i--){
    const q=O.par[i]; if(!tips[i]) tips[i]=1;
    tips[q]+=tips[i]; if(O.sick[i] || ill[i]) ill[q]=1;
    reach[q]=Math.max(reach[q],reach[i]+Math.hypot(O.px[i]-O.px[q],O.py[i]-O.py[q],O.pz[i]-O.pz[q]));
  }
  const pool=[];
  for(let i=1;i<O.n;i++) if(O.key[i]>=0 && O.cont[O.par[i]]!==i && tips[i]>3 && !O.sick[i])
    pool.push({i,score:Math.abs(Math.log(O.rad[i]/want))+.25*ill[i]-.08*Math.log(tips[i])});
  pool.sort((a,b)=>a.score-b.score || a.i-b.i);
  // 細い枝の込み具合
  const cell=.7, crowd=new Map(), box=(x,y,z)=>Math.floor(x/cell)+','+Math.floor(y/cell)+','+Math.floor(z/cell);
  for(let i=1;i<S.n;i++) if(S.rad[i]<.02 && !M.gone?.[i]){ const k=box(M.px[i],M.py[i],M.pz[i]); crowd.set(k,(crowd.get(k)||0)+1); }
  const base=[M.px[spot],M.py[spot],M.pz[spot]], c=A.cont[host], ahead=new THREE.Vector3(A.px[c]-A.px[host],A.py[c]-A.py[host],A.pz[c]-A.pz[host]).normalize();
  // 幹から離れた所では、外へ向かう枝を選ぶ
  const wide=Math.hypot(base[0]-M.px[0],base[2]-M.pz[0]), away=[(base[0]-M.px[0])/(wide||1),(base[2]-M.pz[0])/(wide||1),Math.min(1,wide)];
  const offers=[];
  for(const {i,score} of pool.slice(0,14)){
    const list=branchNodes(O,i), q=O.par[i], ends=list.filter(k=>O.cont[k]<0), step=Math.ceil(ends.length/40), line=limbPath(O,i), far=line.nodes[Math.min(line.nodes.length-1,Math.ceil(line.nodes.length*.4))];
    for(let yaw=-180;yaw<180;yaw+=30){
      const cs=Math.cos(yaw*Math.PI/180), sn=Math.sin(yaw*Math.PI/180);
      const at=k=>{ const x=O.px[k]-O.px[q], z=O.pz[k]-O.pz[q]; return [base[0]+cs*x+sn*z,base[1]+O.py[k]-O.py[q],base[2]+cs*z-sn*x]; };
      let full=0, low=0, m=0;
      for(let k=0;k<ends.length;k+=step){ const e=at(ends[k]); full+=Math.min(6,Math.sqrt(crowd.get(box(...e))||0)); if(e[1]<.8) low++; m++; }
      const out=new THREE.Vector3(...at(far)).sub(new THREE.Vector3(...base)).normalize();
      // 親の枝に重なる向きと、地面へ入る向きを避ける
      offers.push({from:cutAddress(O,i,.5),yaw,source:i,score:score+.5*away[2]*(1-(out.x*away[0]+out.z*away[1]))/2+.35*full/m+3*low/m+1.6*Math.max(0,Math.abs(out.dot(ahead))-.6)});
    }
  }
  offers.sort((a,b)=>a.score-b.score);
  // 続けて選んだときに違う枝ぶりが出るように、同じ写し元は間を空ける
  const seen=new Map();
  return offers.map(o=>{ const k=seen.get(o.source)||0; seen.set(o.source,k+1); return {...o,score:o.score+.5*k}; }).sort((a,b)=>a.score-b.score).slice(0,24).map(({from,yaw})=>({from,yaw}));
}
