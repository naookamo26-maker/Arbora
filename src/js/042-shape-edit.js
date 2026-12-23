/* ---------- 手で直した形：主枝のパスと、樹冠の塊 ----------
   生成の仕上げ（040 の generate）の最後に、骨格へ掛ける。成長の計算はやり直さないので、直した所以外は動かない。
   画面（157-modeler.js）のドラッグ中も、本番の生成も、API も、同じ shapeMove を使う。

   P.limbEdits：主枝ごとの編集。{ seed, id, bend, length, thick, cut }
     id     枝の番号。広葉樹とマツは成長計算の節の番号（src）、スギは枝の出た年と順番（030 の limb）
     bend   付け根から先まで4つの点（LIMB_AT）のずれ [x,y,z]。枝の長さに対する比なので、樹齢を変えても合う
     length 長さの倍率、thick 太さの倍率、cut 残す長さの割合（null は切らない、0 は付け根から落とす）
   P.clumpEdits：シードごとの塊の並び。{ seed, grain, clumps:[{ c, move, size, leaf, off, copy }] }
     c は元の中心、move は動かした量。どちらも編集前の樹高に対する比。leaf は葉・花の量の倍率、off は消した塊。
     copy は写し元の塊の番号で、これがある塊は写して足した塊（c は足した場所） */
const LIMB_AT=[.25,.5,.75,1], LIMB_MAX=24;
// 塊の数の目安と平たさ（幅÷高さ）。ケヤキは大きな房、サクラは横に広い雲、マツは平たい枝棚、スギは幹を囲む小さめの房
const CLUMP_GRAIN={ 'ケヤキ':{n:11,flat:1.15}, 'サクラ':{n:13,flat:1.5}, 'マツ':{n:15,flat:2}, 'スギ':{n:16,flat:1} };
const CLUMP_STEPS=[.55,1,1.8];   // 塊の細かさ（大きく・標準・細かく）

// 編集を掛ける前の骨格の控え。rest は、幹のカーブや樹高・幅の倍率を掛ける前の位置（塊の分け方に使う）
function shapeBase(T,rest,p){
  const n=T.n, F=a=>Float32Array.from(a), key=new Int32Array(n).fill(-1);
  for(let i=1;i<n;i++) key[i]=(T.src ? T.src[i] : T.limb?.get(i)) ?? -1;
  let top=1;
  for(let i=0;i<n;i++) top=Math.max(top,rest.py[i]);
  return { n, par:Int32Array.from(T.par), cont:Int32Array.from(T.cont), px:F(T.px), py:F(T.py), pz:F(T.pz), rad:F(T.rad),
    rest, key, top, species:p.species, seed:p.seed, axisLength:T.axisLength ?? Infinity };
}

// 枝の付け根から先までの節と、付け根からの距離の割合
function limbPath(B,start,P=B){
  const nodes=[B.par[start]], at=[0];
  let length=0;
  for(let i=start;i>=0;i=B.cont[i]){
    const q=nodes[nodes.length-1];
    length+=Math.hypot(P.px[i]-P.px[q],P.py[i]-P.py[q],P.pz[i]-P.pz[q]);
    nodes.push(i); at.push(length);
  }
  return { id:B.key[start], start, nodes, at:at.map(s=>s/(length||1)), length };
}
// 画面で選べる主枝。幹から出る太く長い枝と、幹の分かれ目から先で幹の続きになっている枝
function mainLimbs(B){
  if(B.limbs) return B.limbs;
  const {n,par,cont,px,py,pz,rad,key}=B, reach=new Float32Array(n), found=[];
  const step=i=>Math.hypot(px[i]-px[par[i]],py[i]-py[par[i]],pz[i]-pz[par[i]]);
  for(let i=n-1;i>0;i--) if(cont[i]>=0) reach[i]=reach[cont[i]]+step(cont[i]);
  let height=0;
  for(let i=0;i<n;i++) height=Math.max(height,py[i]);
  let lead=-1;
  for(let i=cont[0],s=0;i>=0;i=cont[i]){ s+=step(i); if(s>B.axisLength+.01){ lead=i; break; } }
  for(let i=1;i<n;i++){
    if(key[i]<0 || (cont[par[i]]===i && i!==lead)) continue;
    const length=reach[i]+step(i);
    if(length<Math.max(.6,.1*height)) continue;
    found.push({i,score:rad[i]*Math.sqrt(length)});
  }
  found.sort((a,b)=>b.score-a.score || a.i-b.i);
  const least=.12*(found[0]?.score||0);
  return B.limbs=found.filter(f=>f.score>=least).slice(0,LIMB_MAX).map(f=>limbPath(B,f.i)).sort((a,b)=>py[a.nodes[0]]-py[b.nodes[0]]);
}
// 4つの点のずれを、割合 t の位置でなめらかにつなぐ（付け根は動かない）
function limbOffset(bend,t){
  const at=[0,...LIMB_AT], v=[[0,0,0],...bend];
  let k=0;
  while(k<at.length-2 && t>at[k+1]) k++;
  const u=(t-at[k])/(at[k+1]-at[k]), out=[0,0,0];
  for(let c=0;c<3;c++){
    const a=v[k][c], b=v[k+1][c];
    const m0=k ? (b-v[k-1][c])/2 : b-a, m1=k+2<v.length ? (v[k+2][c]-a)/2 : b-a;
    out[c]=(2*u**3-3*u*u+1)*a+(u**3-2*u*u+u)*m0+(3*u*u-2*u**3)*b+(u**3-u*u)*m1;
  }
  return out;
}

/* ---------- 塊の分け方 ----------
   枝先のまとまり（小枝の束）を単位にし、近い束どうしを樹種ごとの細かさでまとめる。束は途中で分けない */
function crownSprays(B){
  if(B.sprays) return B.sprays;
  const {n,par,rest:{px,py,pz}}=B, reach=new Float32Array(n), size=Math.max(.35,.075*B.top);
  for(let i=n-1;i>0;i--) reach[par[i]]=Math.max(reach[par[i]],reach[i]+Math.hypot(px[i]-px[par[i]],py[i]-py[par[i]],pz[i]-pz[par[i]]));
  const of=new Int32Array(n).fill(-1), list=[];
  for(let i=1;i<n;i++){
    if(of[par[i]]>=0) of[i]=of[par[i]];
    else if(reach[i]<=size){ of[i]=list.length; list.push({root:i,n:0,x:0,y:0,z:0}); }
    if(of[i]<0) continue;
    const s=list[of[i]];
    s.n++; s.x+=px[i]; s.y+=py[i]; s.z+=pz[i];
  }
  for(const s of list){ s.x/=s.n; s.y/=s.n; s.z/=s.n; }
  return B.sprays={of,list};
}
// 初めの塊の並び。同じ木なら必ず同じ結果になる
function clumpLayout(B,grain=1){
  const {n:count,flat}=CLUMP_GRAIN[B.species], {list}=crownSprays(B), top=B.top;
  if(!list.length) return [];
  const want=Math.min(list.length,Math.max(3,Math.round(count*CLUMP_STEPS[grain]*THREE.MathUtils.clamp(list.length/60,.3,1))));
  const gap=(s,c)=>(s.x-c.x)**2+((s.y-c.y)*flat)**2+(s.z-c.z)**2;
  let first=list[0];
  for(const s of list) if(s.y>first.y) first=s;
  let mids=[first];
  const near=list.map(s=>gap(s,first));
  while(mids.length<want){
    let best=0, score=-1;
    // 遠さに束の大きさを掛け、1本だけ離れた小枝が塊を取らないようにする
    list.forEach((s,k)=>{ const v=near[k]*Math.sqrt(s.n); if(v>score){ score=v; best=k; } });
    const c=list[best]; mids.push(c);
    list.forEach((s,k)=>{ near[k]=Math.min(near[k],gap(s,c)); });
  }
  for(let pass=0;pass<16;pass++){
    const sum=mids.map(()=>[0,0,0,0]);
    for(const s of list){
      let k=0, d=Infinity;
      mids.forEach((c,j)=>{ const g=gap(s,c); if(g<d){ d=g; k=j; } });
      sum[k][0]+=s.x*s.n; sum[k][1]+=s.y*s.n; sum[k][2]+=s.z*s.n; sum[k][3]+=s.n;
    }
    mids=mids.map((c,j)=>sum[j][3] ? {x:sum[j][0]/sum[j][3],y:sum[j][1]/sum[j][3],z:sum[j][2]/sum[j][3]} : c);
  }
  return mids.sort((a,b)=>a.y-b.y).map(c=>({c:[c.x,c.y,c.z].map(v=>+(v/top).toFixed(4)),move:[0,0,0],size:1,leaf:1}));
}
// 節ごとの塊の番号（どの束にも入らない太い枝は -1）。blend は束ごとの [塊, 割合] で、塊の境目の束は隣の塊にも少し従う。
// 境目で動き方を急に変えると、隣り合う小枝だけが長く引き伸ばされるため
function clumpMembers(B,clumps){
  const {flat}=CLUMP_GRAIN[B.species], {of,list}=crownSprays(B), id=new Int16Array(B.n).fill(-1);
  id.blend=list.map(s=>{
    const near=[];
    clumps.forEach((q,j)=>{ if(q.copy==null) near.push([j,Math.hypot(s.x/B.top-q.c[0],(s.y/B.top-q.c[1])*flat,s.z/B.top-q.c[2])]); });
    near.sort((a,b)=>a[1]-b[1] || a[0]-b[0]);
    const own=near[0][1]+.01, part=near.map(([j,d])=>[j,Math.exp(-7*((d+.01)/own-1))]).filter(v=>v[1]>.02);
    const all=part.reduce((t,v)=>t+v[1],0);
    return part.map(([j,w])=>[j,w/all]);
  });
  for(let i=1;i<B.n;i++) if(of[i]>=0) id[i]=id.blend[of[i]][0][0];
  return id;
}
// 塊ごとの中心と広がり（表示と選択に使う）。M は動かした後の骨格（shapeMove の結果か、同じ形の物）
function clumpBalls(B,clumps,M=B,id=clumpMembers(B,clumps)){
  const acc=clumps.map(()=>new Float64Array(7));
  const put=(a,x,y,z)=>{ a[0]++; a[1]+=x; a[2]+=y; a[3]+=z; a[4]+=x*x; a[5]+=y*y; a[6]+=z*z; };
  for(let i=1;i<B.n;i++) if(id[i]>=0 && !M.lost?.[i]) put(acc[id[i]],M.px[i],M.py[i],M.pz[i]);
  for(const c of M.copies||[]) for(const v of c.nodes) if(v.leafy) put(acc[c.clump],v.x,v.y,v.z);
  return acc.map(a=>{
    if(a[0]<2) return null;
    const center=[a[1]/a[0],a[2]/a[0],a[3]/a[0]];
    return { center, radius:center.map((m,k)=>1.75*Math.sqrt(Math.max(0,a[4+k]/a[0]-m*m))+.02*B.top), count:a[0] };
  });
}

const limbEditsOf=p=>(p.limbEdits||[]).filter(e=>e.seed===p.seed);
const clumpEditOf=p=>(p.clumpEdits||[]).find(e=>e.seed===p.seed);
const clumpTouched=q=>q.off || q.copy!=null || q.size!==1 || q.leaf!==1 || q.move.some(v=>v);

/* ---------- 形を動かす ----------
   B は shapeBase の控え。元の配列は変えず、動かした後の位置・太さと、なくなる節（gone）、葉の量（gain）、写して足す枝（copies）を返す。
   lost は、消した塊も球として見せるために、枝の切り落としでなくなった節だけを持つ */
function shapeMove(B,p){
  const limbs=limbEditsOf(p), clumps=clumpEditOf(p)?.clumps;
  const active=!!clumps && clumps.some(clumpTouched);
  if(!limbs.length && !active) return null;
  const {n,par,rad:r0}=B, smooth=THREE.MathUtils.smoothstep;
  const M={ px:B.px.slice(), py:B.py.slice(), pz:B.pz.slice(), rad:r0.slice(), gone:new Uint8Array(n), lost:null, gain:new Float32Array(n).fill(1), turn:new Map(), cuts:[], copies:[] };
  const {px,py,pz,rad,gone,gain}=M;
  if(limbs.length) bendLimbs(B,M,limbs);
  M.lost=gone.slice();
  if(active) moveClumps(B,M,clumps);
  // 伸びた枝は支えられるように太くし、親が子より細くならないように根元へ伝える
  const before=new Float32Array(n), after=new Float32Array(n);
  for(let i=n-1;i>0;i--){
    const q=par[i];
    before[q]=Math.max(before[q],before[i]+Math.hypot(B.px[i]-B.px[q],B.py[i]-B.py[q],B.pz[i]-B.pz[q]));
    if(!gone[i]) after[q]=Math.max(after[q],after[i]+Math.hypot(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]));
  }
  for(let i=1;i<n;i++) if(before[i]>.3 && after[i]>1.03*before[i])
    rad[i]*=1+(Math.min(1.35,Math.sqrt(after[i]/before[i]))-1)*smooth(r0[i],.006,.03);
  for(let i=n-1;i>0;i--) if(!gone[i] && rad[i]>r0[i] && rad[par[i]]<rad[i]) rad[par[i]]=rad[i];
  // 枝を地面の下へ入れない
  for(let i=1;i<n;i++) if(py[i]<.25) py[i]=Math.max(py[i],Math.min(B.py[i],.25));
  if(active) clumps.forEach((q,k)=>{ if(q.copy!=null && !q.off) copyClump(B,M,clumps,k); });
  return M;
}

function bendLimbs(B,M,edits){
  const {n,par}=B, {px,py,pz,rad,gone,turn}=M, V=THREE.Vector3, find=new Map();
  for(let i=1;i<n;i++) if(B.key[i]>=0) find.set(B.key[i],i);
  const jobs=edits.map(e=>({e,start:find.get(e.id)})).filter(j=>j.start!==undefined).sort((a,b)=>a.start-b.start);
  for(const {e,start} of jobs){
    const {nodes,at,length}=limbPath(B,start,M), m=nodes.length;
    const old=nodes.map(i=>new V(px[i],py[i],pz[i])), base=old[0];
    const now=old.map((v,k)=>v.clone().sub(base).multiplyScalar(e.length).add(base).addScaledVector(new V(...limbOffset(e.bend,at[k])),length));
    // 側枝は、付いている所の向きの変わり方と同じだけ回す。節ごとの細かな折れを拾わないように、前後2節の向きを使う
    const way=(a,k)=>a[Math.min(m-1,k+2)].clone().sub(a[Math.max(0,k-2)]).normalize();
    const spin=old.map((_,k)=>new THREE.Quaternion().setFromUnitVectors(way(old,k),way(now,k)));
    const spot=new Int32Array(n).fill(-1);
    for(let k=1;k<m;k++) spot[nodes[k]]=k;
    const root=spot.slice(), v=new V();
    let kept=0;
    for(let i=start;i<n;i++){
      const own=root[i]>=0;
      if(!own){ spot[i]=spot[par[i]]; if(spot[i]<0) continue; }
      const k=spot[i];
      if(own) v.copy(now[k]);
      else v.set(px[i],py[i],pz[i]).sub(old[k]).applyQuaternion(spin[k]).add(now[k]);
      px[i]=v.x; py[i]=v.y; pz[i]=v.z;
      turn.set(i,turn.has(i) ? spin[k].clone().multiply(turn.get(i)) : spin[k]);
      if(e.thick!==1) rad[i]*=1+(e.thick-1)*THREE.MathUtils.smoothstep(B.rad[i],.004,.025);
      if(e.cut!=null && (gone[par[i]] || (own && at[k]>e.cut+1e-6))) gone[i]=1;
      else if(own) kept=k;
    }
    if(e.cut!=null) M.cuts.push({node:nodes[kept],stub:kept>0,from:start});
  }
}

/* 塊を動かしたときの枝の付いて行き方。塊の中の小枝は目標の位置へ、根元は元の位置へ引かれるとし、
   間の枝は太く短いほど硬いばねでつながっているとみなして釣り合いを解く（木の形なので、先からと根元からの2回の計算で厳密に解ける）。
   幹はほとんど動かず、塊を支える枝が付け根から先へなだらかに動く */
function moveClumps(B,M,clumps){
  const {n,par}=B, {px,py,pz,gone,gain}=M, id=clumpMembers(B,clumps), top=B.top;
  const balls=clumpBalls(B,clumps,M,id);
  const still=clumps.every(q=>q.copy!=null || (q.size===1 && !q.move.some(v=>v)));
  if(!still){
    const A=new Float64Array(n), X=[0,1,2].map(()=>new Float64Array(n)), g=new Float64Array(n), at=[px,py,pz];
    // 境目の束が付いてこない分だけ大きめに引き、塊の中心がちょうど動かした量だけ動くようにする
    const {of}=crownSprays(B), sum=clumps.map(()=>[0,0]);
    for(let i=1;i<n;i++) if(id[i]>=0 && !gone[i]){ const s=sum[id[i]]; s[0]++; s[1]+=id.blend[of[i]][0][1]; }
    const reach=sum.map(([c,w])=>c ? Math.min(1.4,1.02*c/w) : 1);
    const collar=Math.max(.32,B.rad[0]*1.65)*2.4;
    for(let i=1;i<n;i++){
      const q=par[i], l=Math.hypot(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]);
      g[i]=3*(B.rad[i]/.01)/Math.max(.02,l);
      if(gone[i]) continue;
      if(id[i]>=0 && balls[id[i]]){
        A[i]=1;
        for(const [j,w] of id.blend[of[i]]) if(balls[j]) for(let k=0;k<3;k++)
          X[k][i]+=w*(clumps[j].move[k]*top*reach[j]+(clumps[j].size-1)*(at[k][i]-balls[j].center[k]));
      }
      if(py[i]<collar && B.rad[i]>.5*B.rad[0]){ A[i]=1e9; for(const x of X) x[i]=0; }
    }
    for(let i=n-1;i>0;i--){
      const q=par[i], w=g[i]/(A[i]+g[i]);
      A[q]+=A[i]*w;
      for(const x of X) x[q]+=x[i]*w;
    }
    for(const x of X){
      x[0]=0;
      for(let i=1;i<n;i++) x[i]=(x[i]+g[i]*x[par[i]])/(A[i]+g[i]);
    }
    for(let i=1;i<n;i++) for(let k=0;k<3;k++) at[k][i]+=X[k][i];
  }
  // 葉の量。塊を広げた分は葉も増やし、すけて見えないようにする
  for(let i=1;i<n;i++) if(id[i]>=0) gain[i]=clumps[id[i]].leaf*Math.min(3,clumps[id[i]].size**1.5);
  // 消した塊だけを支える枝は、付け根からなくす
  if(clumps.some(q=>q.off)){
    const alive=new Uint8Array(n);
    for(let i=n-1;i>0;i--){
      if(gone[i]) continue;
      if(id[i]>=0 && !clumps[id[i]].off) alive[i]=1;
      if(alive[i]) alive[par[i]]=1;
    }
    for(let i=1;i<n;i++) if(!gone[i] && (gone[par[i]] || !alive[i])){
      if(!gone[par[i]]) M.cuts.push({node:par[i],stub:false,from:i});
      gone[i]=1;
    }
  }
}

// 塊を写して足す。写し元の塊を支える枝を、足す場所に近い枝から生やす。左右を裏返し、同じ形が並んで見えないようにする
function copyClump(B,M,clumps,k){
  const {n,par,cont}=B, q=clumps[k], id=clumpMembers(B,clumps), top=B.top, inside=new Int32Array(n);
  for(let i=n-1;i>0;i--){ if(id[i]===q.copy) inside[i]++; inside[par[i]]+=inside[i]; }
  if(!inside[0]) return;
  const heavy=Math.max(.02,.3*B.rad[0]), all=inside[0];
  let a=0;
  for(;;){
    let best=-1;
    for(let i=a+1;i<n;i++) if(par[i]===a && inside[i] && (best<0 || inside[i]>inside[best])) best=i;
    if(best<0 || (a && B.rad[a]<=heavy && inside[best]<.6*all)) break;
    a=best;
    if(B.rad[a]<=heavy && inside[a]<.6*all) break;
  }
  if(!a) return;
  const base=par[a], pick=[], mid=[0,0,0], within=new Uint8Array(n);
  let count=0;
  for(let i=a;i<n;i++) if(inside[i] && (i===a || within[par[i]])){
    within[i]=1; pick.push(i);
    if(id[i]===q.copy){ count++; mid[0]+=B.px[i]; mid[1]+=B.py[i]; mid[2]+=B.pz[i]; }
  }
  if(!count) return;
  const v=[mid[0]/count-B.px[base],mid[1]/count-B.py[base],mid[2]/count-B.pz[base]], span=Math.hypot(...v)||.1;
  const goal=q.c.map((c,j)=>(c+q.move[j])*top);
  goal[1]=Math.max(goal[1],.6);
  // 生やす枝：足す塊を支えられる太さで、無理のない向きと長さになる所
  let at=-1, score=Infinity;
  for(let i=1;i<n;i++){
    if(M.gone[i] || M.rad[i]<Math.max(.012,.55*B.rad[a]) || cont[i]<0) continue;
    const ex=goal[0]-M.px[i], ey=goal[1]-M.py[i], ez=goal[2]-M.pz[i], l=Math.hypot(ex,ey,ez), o=par[i];
    if(l<.3*span) continue;
    const dx=M.px[i]-M.px[o], dy=M.py[i]-M.py[o], dz=M.pz[i]-M.pz[o], c=(ex*dx+ey*dy+ez*dz)/(l*(Math.hypot(dx,dy,dz)||1));
    const s=Math.abs(Math.log(l/span))+2*l/top+1.4*Math.max(0,.15-c)+Math.max(0,c-.94)+1.2*Math.max(0,-ey/l-.1);
    if(s<score){ score=s; at=i; }
  }
  if(at<0) return;
  const to=[goal[0]-M.px[at],goal[1]-M.py[at],goal[2]-M.pz[at]], size=THREE.MathUtils.clamp(Math.hypot(...to)/span,.6,1.5);
  const yaw=Math.atan2(to[2],to[0]), own=Math.atan2(v[2],v[0]), flat=u=>Math.hypot(u[0],u[2]);
  const lift=THREE.MathUtils.clamp(Math.atan2(to[1],flat(to))-Math.atan2(v[1],flat(v)),-.7,.7);
  const c0=Math.cos(own), s0=Math.sin(own), c1=Math.cos(lift), s1=Math.sin(lift), c2=Math.cos(yaw), s2=Math.sin(yaw);
  const spin=(x,y,z)=>{ const f=x*c0+z*s0, g=x*s0-z*c0, h=f*c1-y*s1; return [h*c2-g*s2,f*s1+y*c1,h*s2+g*c2]; };
  const got=spin(...v).map(x=>x*size), rest=to.map((x,j)=>x-got[j]);
  const thin=Math.min(1,.8*M.rad[at]/B.rad[a]), local=new Map([[base,-1]]), way=new Map([[base,0]]), nodes=[];
  for(const i of pick){
    const o=par[i], arc=way.get(o)+Math.hypot(B.px[i]-B.px[o],B.py[i]-B.py[o],B.pz[i]-B.pz[o]);
    way.set(i,arc); local.set(i,nodes.length);
    const u=THREE.MathUtils.smoothstep(arc/span,0,1);
    const s=spin(B.px[i]-B.px[base],B.py[i]-B.py[base],B.pz[i]-B.pz[base]).map((x,j)=>{
      const w=[M.px,M.py,M.pz][j][at]+x*size+rest[j]*u;
      return w+(q.size-1)*(w-goal[j])*u;
    });
    nodes.push({from:i,up:local.get(o),x:s[0],y:Math.max(.25,s[1]),z:s[2],r:B.rad[i]*(1+(thin-1)*THREE.MathUtils.smoothstep(B.rad[i],.004,.015)),
      next:i!==a && cont[o]===i,leafy:id[i]===q.copy});
  }
  M.copies.push({clump:k,at,nodes,gain:q.leaf*Math.min(3,q.size**1.5)});
}

// 生成の最後に、編集を骨格へ書き込む。控え（shapeBase）は画面での編集に使うので、編集がなくても持たせる
function shapeTree(T,p,rest){
  const B=T.shapeBase=shapeBase(T,rest,p), M=shapeMove(B,p);
  if(!M) return;
  const n=T.n, resized=M.copies.length || M.gone.some(x=>x), was=resized && leafMatrices(T,p,true);
  if(!T.leafRest) saveLeafRest(T);
  const v=new THREE.Vector3(), u=new THREE.Vector3(), q=new THREE.Quaternion();
  for(let i=1;i<n;i++){
    const o=T.par[i];
    const turned=M.turn.get(i);
    v.set(T.dx[i],T.dy[i],T.dz[i]);
    if(turned) v.applyQuaternion(turned);
    else {
      u.set(B.px[i]-B.px[o],B.py[i]-B.py[o],B.pz[i]-B.pz[o]).normalize();
      const w=new THREE.Vector3(M.px[i]-M.px[o],M.py[i]-M.py[o],M.pz[i]-M.pz[o]).normalize();
      if(u.lengthSq()>.5 && w.lengthSq()>.5 && u.distanceToSquared(w)>1e-8) v.applyQuaternion(q.setFromUnitVectors(u,w));
    }
    T.dx[i]=v.x; T.dy[i]=v.y; T.dz[i]=v.z;
  }
  for(let i=0;i<n;i++){ T.px[i]=M.px[i]; T.py[i]=M.py[i]; T.pz[i]=M.pz[i]; T.rad[i]=M.rad[i]; }
  const gain=Array.from(M.gain), home=Array.from({length:n},(_,i)=>i);
  if(M.copies.length){
    const {add,finish}=extendWood(T), made=[];
    for(const c of M.copies){
      const local=[];
      for(const s of c.nodes){
        const j=add(s.up<0 ? c.at : local[s.up],new THREE.Vector3(s.x,s.y,s.z),s.r,false,s.next);
        local.push(j); made.push([j,s.from]);
        gain[j]=c.gain; home[j]=-2-c.clump;   // 画面のドラッグ中に、葉がどの塊に付いて動くかを知るため
      }
    }
    finish();
    // 年数・日当たりなど、葉の付き方を決める値は写し元に合わせる
    for(const k of ['order','young','light']) if(T[k]) for(const [j,i] of made) T[k][j]=T[k][i];
    for(const k of ['leafy','leafYaw']) if(T[k]){ const a=new T[k].constructor(T.n); a.set(T[k]); for(const [j,i] of made) a[j]=T[k][i]; T[k]=a; }
    if(T.masses) for(const k of ['weight','id']) for(const [j,i] of made) T.masses[k][j]=T.masses[k][i];
    for(let i=T.n-1;i>=0;i--){ if(i>=n) T.tips[i]=T.kids[i].length ? 0 : 1; }
    for(let i=T.n-1;i>=n;i--) T.tips[T.par[i]]+=T.tips[i];
  }
  T.leafGain=Float32Array.from(gain); T.home=Int32Array.from(home);
  for(const c of M.cuts){
    if(c.stub){ if(!T.broken) T.broken=new Map(); T.broken.set(c.node,{year:p.age-1,load:4,cut:true}); }
  }
  if(M.gone.some(x=>x)){
    const drop=new Uint8Array(T.n);
    for(let i=1;i<T.n;i++) drop[i]=(i<n && M.gone[i]) || drop[T.par[i]] ? 1 : 0;
    dropNodes(T,drop);
    // 続きの枝を失った節では、残った枝のうち太いものを続きにする
    for(let i=0;i<T.n;i++) if(T.cont[i]<0 && T.kids[i].length && !T.broken?.has(i)){
      let best=T.kids[i][0];
      for(const k of T.kids[i]) if(T.rad[k]>T.rad[best]) best=k;
      T.cont[i]=best;
    }
  }
  // 枝の数が変わっても、残りの葉を増やしたり減らしたりしない（060）
  if(was){
    const now=leafMatrices(T,p,true);
    if(now) T.leafEven=was.map((x,k)=>now[k]>0 ? x/now[k] : 1);
  }
}
