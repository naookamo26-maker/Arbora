/* ---------- 手で直した形：主枝のパス、枝を切る所、樹冠の形 ----------
   生成の仕上げ（040 の generate）の最後に、骨格へ掛ける。成長の計算はやり直さないので、直した所以外は動かない。
   画面（157-modeler.js）のドラッグ中も、本番の生成も、API も、同じ shapeMove を使う。

   P.limbEdits：主枝ごとの編集。{ seed, id, slide, turn, hold, points, length, thick }
     id     枝の番号。広葉樹とマツは成長計算の節の番号（src）、スギは枝の出た年と順番（030 の limb）
     slide  付け根を、親の幹や枝に沿って動かす量（親の長さに対する比）、turn は親のまわりに回す角度（度）。044 が枝を付け替える
     points 操作点の並び { at, move, pin }。at は付け根（0）から先（1）までの割合、move はずれ [x,y,z]。
            枝の長さに対する比なので、樹齢を変えても合う。最後の点は必ず先（at が 1）
     pin と hold は、点と付け根を固定する印。画面で動かすときだけに使い、形には効かない
     length 長さの倍率、thick 太さの倍率
   P.branchCuts：枝を切る所。{ seed, cuts }。cuts は [番号, 割合, 道順…] の並び（cutAddress）。どの枝のどこでも切れる
   P.crownEdits：樹冠の形の編集。{ seed, key, rise, swell, leaf }
     key は葉のまとまりの番号（crownShells）、rise は下端・5本の輪・上端の高さのずれ（形の高さに対する比）、
     swell は輪と縦の線の交点ごとの半径の倍率、leaf は葉・花の量の倍率 */
const LIMB_AT=[.25,.5,.75,1], LIMB_POINTS=10, LIMB_GAP=.04;   // 初めの操作点、点の数の上限、点どうしの間隔の下限
const limbBlank=(seed,id)=>({seed,id,slide:0,turn:0,hold:false,points:LIMB_AT.map(at=>({at,move:[0,0,0],pin:false})),length:1,thick:1});
const LIMB_MAX=[12,5,30];   // 選べる枝の数：幹から出る主枝、1本の枝から出る枝、全部で

// 編集を掛ける前の骨格の控え。rest は、幹のカーブや樹高・幅の倍率を掛ける前の位置（葉の束の分け方に使う）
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
// 画面で選べる枝。幹から出る太く長い主枝（parent は null。幹の分かれ目から先で幹の続きになっている枝も含む）と、その先の枝
function mainLimbs(B){
  if(B.limbs) return B.limbs;
  if(B.raw) return B.limbs=mainLimbs(B.raw).map(l=>({...limbPath(B,B.to[l.start]),parent:l.parent}));   // 枝の付け根を動かしても、選べる枝は同じ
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
  const least=.1*(found[0]?.score||0), owner=new Map(), taken=new Map(), limbs=[];
  for(const f of found){
    if(f.score<least || limbs.length>=LIMB_MAX[2]) break;
    let q=par[f.i];
    while(q>=0 && !owner.has(q)) q=par[q];
    const parent=q<0 ? null : owner.get(q), count=taken.get(parent)||0;
    if(count>=LIMB_MAX[parent===null ? 0 : 1]) continue;
    taken.set(parent,count+1);
    const limb={...limbPath(B,f.i),parent};
    for(const i of limb.nodes.slice(1)) if(!owner.has(i)) owner.set(i,limb.id);
    limbs.push(limb);
  }
  return B.limbs=limbs.sort((a,b)=>py[a.nodes[0]]-py[b.nodes[0]]);
}
// 操作点のずれを、割合 t の位置でなめらかにつなぐ（付け根は動かない）。1点を動かして変わるのは、両側2区間ずつだけ
function limbOffset(points,t){
  const m=points.length, at=k=>k ? points[k-1].at : 0, v=(k,c)=>k ? points[k-1].move[c] : 0;
  let k=0;
  while(k<m-1 && t>at(k+1)) k++;
  const h=at(k+1)-at(k), u=(t-at(k))/h, slope=(j,c)=>(v(j+1,c)-v(j,c))/(at(j+1)-at(j));
  // 点での傾き。間隔の違う両隣の傾きを、近い側を重く見て平均する
  const lean=(j,c)=>{
    if(!j) return slope(0,c);
    if(j===m) return slope(m-1,c);
    const a=at(j)-at(j-1), b=at(j+1)-at(j);
    return (b*slope(j-1,c)+a*slope(j,c))/(a+b);
  };
  return [0,1,2].map(c=>(2*u**3-3*u*u+1)*v(k,c)+(u**3-2*u*u+u)*h*lean(k,c)+(3*u*u-2*u**3)*v(k+1,c)+(u**3-u*u)*h*lean(k+1,c));
}
// 今の曲線の上に点を足す。形はほとんど変わらない。足せないときは null
function limbPointAdd(points,at){
  if(points.length>=LIMB_POINTS || at<LIMB_GAP || points.some(p=>Math.abs(p.at-at)<LIMB_GAP)) return null;
  return [...points,{at:+at.toFixed(4),move:limbOffset(points,at).map(v=>+v.toFixed(4)),pin:false}].sort((a,b)=>a.at-b.at);
}
// 点を消す。消す前の曲線にいちばん近くなるように、固定していない両隣の点のずれを直す（最小二乗）。先の点は消せない
function limbPointDrop(points,k){
  if(k<0 || k>=points.length-1) return null;
  const rest=points.filter((_,j)=>j!==k).map(p=>({...p,move:p.move.slice()})), free=[k-1,k].filter(j=>rest[j] && !rest[j].pin);
  const ts=Array.from({length:60},(_,i)=>(i+1)/60);
  // 点 j だけを1動かしたときの曲線
  const unit=free.map(j=>{ const one=rest.map((p,i)=>({at:p.at,move:[+(i===j),0,0]})); return ts.map(t=>limbOffset(one,t)[0]); });
  const miss=ts.map(t=>{ const a=limbOffset(points,t), b=limbOffset(rest,t); return a.map((v,c)=>v-b[c]); });
  const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
  const [a,b]=unit, aa=a && dot(a,a), bb=b && dot(b,b), ab=b && dot(a,b);
  for(let c=0;c<3 && a;c++){
    const e=miss.map(v=>v[c]), x=dot(a,e), y=b ? dot(b,e) : 0, d=b ? aa*bb-ab*ab : aa;
    const add=b ? [(x*bb-y*ab)/d,(y*aa-x*ab)/d] : [x/d];
    free.forEach((j,i)=>{ rest[j].move[c]=+THREE.MathUtils.clamp(rest[j].move[c]+add[i],-3,3).toFixed(4); });
  }
  return rest;
}
// 点 k を動かしたときの、それぞれの点の付いてくる割合。range は一緒に動く範囲（枝の長さに対する比。0 なら1点だけ）、
// carry なら、先側の点は範囲によらずそのまま一緒に動く。固定した点は動かず、その向こう側にも伝えない
function limbPull(points,k,range,carry){
  const here=points[k].at, back=points.findLast((p,j)=>j<k && p.pin)?.at ?? 0, front=points.find((p,j)=>j>k && p.pin)?.at ?? Infinity;
  return points.map((p,j)=>{
    if(j===k) return 1;
    if(p.pin || p.at<=back || p.at>=front) return 0;
    if(j>k && carry) return front===Infinity ? 1 : (front-p.at)/(front-here);
    const near=range ? 1-THREE.MathUtils.smoothstep(Math.abs(p.at-here)/range,0,1) : 0;
    return near*(j<k ? (p.at-back)/(here-back) : front===Infinity ? 1 : (front-p.at)/(front-here));
  });
}

/* ---------- 樹冠の形 ----------
   密に茂った葉のまとまりを1つの形として、縦軸のまわりの楕円体のような格子（横の輪 RINGS 本・縦の線 SIDES 本）で包む。
   丸い木は球に、スギは円錐に近い形に、輪ごとの半径が決まる。編集は、輪と線の交点の半径の倍率と、輪の高さのずれで持つ。
   主枝を曲げて離れた所へ出た葉は、別の形に分ける。番号 key は、その葉を支える枝の番号（いちばん大きいまとまりは 0） */
const RINGS=5, SIDES=8, SHELL_MAX=5;
const RING_T=Array.from({length:RINGS+2},(_,j)=>(1-Math.cos(Math.PI*j/(RINGS+1)))/2);   // 下端・輪・上端の高さの割合
const SWELL=[.3,2.6], RISE=[-.8,1];
const crownBlank=(seed,key)=>({seed,key,rise:Array(RINGS+2).fill(0),swell:Array.from({length:RINGS},()=>Array(SIDES).fill(1)),leaf:1});
const crownPlain=e=>e.leaf===1 && e.rise.every(v=>!v) && e.swell.every(r=>r.every(v=>v===1));

// 枝先のまとまり（小枝の束）
function crownSprays(B){
  if(B.sprays) return B.sprays;
  const {n,par,rest:{px,py,pz}}=B, reach=new Float32Array(n), size=Math.max(.35,.075*B.top);
  for(let i=n-1;i>0;i--) reach[par[i]]=Math.max(reach[par[i]],reach[i]+Math.hypot(px[i]-px[par[i]],py[i]-py[par[i]],pz[i]-pz[par[i]]));
  const of=new Int32Array(n).fill(-1), list=[];
  for(let i=1;i<n;i++){
    if(of[par[i]]>=0) of[i]=of[par[i]];
    else if(reach[i]<=size){ of[i]=list.length; list.push({root:i,n:0}); }
    if(of[i]>=0) list[of[i]].n++;
  }
  return B.sprays={of,list};
}
// 主枝の編集で、ほかの葉から明らかに離れた束。枝の番号（1〜）を返し、離れていない束は 0
function strayed(B,M,at,gap){
  const {of,list}=crownSprays(B), free=new Uint8Array(list.length);
  (M.bent||[]).forEach((start,l)=>{
    const under=new Uint8Array(B.n), mine=[], rest=[];
    under[start]=1; for(let i=start+1;i<B.n;i++) if(under[B.par[i]]) under[i]=1;
    list.forEach((s,k)=>{ if(at[k][3] && !free[k]) (under[s.root] ? mine : rest).push(k); });
    const away=mine.filter(k=>rest.every(j=>(at[j][0]-at[k][0])**2+(at[j][1]-at[k][1])**2+(at[j][2]-at[k][2])**2>(.45*gap)**2));
    if(away.length<=.4*mine.length) return;
    // 広がりに比べて中心が離れていなければ、形が重なって編集しにくいので分けない
    const spread=ks=>{
      const c=[0,1,2].map(a=>ks.reduce((s,k)=>s+at[k][a],0)/ks.length);
      return { c, r:Math.sqrt(ks.reduce((s,k)=>s+(at[k][0]-c[0])**2+(at[k][1]-c[1])**2+(at[k][2]-c[2])**2,0)/ks.length) };
    };
    const a=spread(away), b=spread(rest);
    if(rest.length && Math.hypot(...a.c.map((v,i)=>v-b.c[i]))>.75*(a.r+b.r)) for(const k of away) free[k]=l+1;
  });
  return free;
}
// 葉のまとまりを、すき間で分ける。編集で離した枝は、枝ごとに1つのまとまりにする。戻り値の own は束ごとのまとまりの番号（大きい順）
function sprayGroups(B,M){
  const {of,list}=crownSprays(B), m=list.length;
  const middle=S=>{
    const at=list.map(()=>[0,0,0,0]);
    for(let i=1;i<B.n;i++) if(of[i]>=0){ const a=at[of[i]]; a[0]+=S.px[i]; a[1]+=S.py[i]; a[2]+=S.pz[i]; a[3]++; }
    for(const a of at) for(let c=0;c<3;c++) a[c]/=a[3]||1;
    return at;
  };
  // つながりは編集前の位置で調べる。1本の枝を離しても、残りの樹冠は分かれない
  const at=middle(M), home=M===B ? at : middle(B);
  const gap=Math.max(1.1,.13*B.top), up=Int32Array.from({length:m},(_,k)=>k), cells=new Map(), free=strayed(B,M,at,gap);
  const find=k=>{ while(up[k]!==k) k=up[k]=up[up[k]]; return k; };
  const lead=[];
  home.forEach((a,k)=>{
    if(free[k]){ up[k]=lead[free[k]]??=k; return; }
    const c=a.slice(0,3).map(v=>Math.floor(v/gap));
    for(let x=-1;x<=1;x++) for(let y=-1;y<=1;y++) for(let z=-1;z<=1;z++) for(const j of cells.get(`${c[0]+x},${c[1]+y},${c[2]+z}`)||[]){
      if(find(j)!==find(k) && (home[j][0]-a[0])**2+(home[j][1]-a[1])**2+(home[j][2]-a[2])**2<gap*gap) up[find(j)]=find(k);
    }
    const id=c.join();
    if(cells.has(id)) cells.get(id).push(k); else cells.set(id,[k]);
  });
  const size=new Map();
  at.forEach((a,k)=>{ if(a[3]) size.set(find(k),(size.get(find(k))||0)+a[3]); });
  const all=[...size.values()].reduce((s,v)=>s+v,0), order=[...size].sort((a,b)=>b[1]-a[1] || a[0]-b[0]);
  const keep=order.filter(([r,v],k)=>!k || (k<SHELL_MAX && v>=20 && (free[r] || v>.05*all))).map(v=>v[0]);
  // 小さすぎるまとまりは、いちばん近いまとまりに入れる
  const near=new Map();
  for(const [r] of order) if(!keep.includes(r)){
    let best=0, d=Infinity;
    for(let k=0;k<m;k++) if(at[k][3] && find(k)===r) for(let j=0;j<m;j++){
      const g=at[j][3] ? keep.indexOf(find(j)) : -1; if(g<0) continue;
      const e=(at[j][0]-at[k][0])**2+(at[j][1]-at[k][1])**2+(at[j][2]-at[k][2])**2;
      if(e<d){ d=e; best=g; }
    }
    near.set(r,best);
  }
  // 離した枝のまとまりは、その枝の番号で覚える。枝をさらに動かしても、掛けた形の編集が残る
  return { own:at.map((_,k)=>near.get(find(k)) ?? keep.indexOf(find(k))), keys:keep.map(r=>free[r] ? B.key[M.bent[free[r]-1]] : -1) };
}
// 高さの割合 t の、輪の並びの上での位置（0：下端、RINGS+1：上端）
const ringAt=t=>Math.acos(1-2*Math.min(1,Math.max(0,t)))/Math.PI*(RINGS+1);
// 格子の値を、輪の位置 u と線の位置 v（どちらも番号。小数でよい）でなめらかにつなぐ
function onGrid(grid,u,v){
  const mix=(a,b,c,d,t)=>b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)));
  const row=j=>{ const r=grid[Math.min(RINGS-1,Math.max(0,j))], k=Math.floor(v), at=i=>r[((k+i)%SIDES+SIDES)%SIDES]; return mix(at(-1),at(0),at(1),at(2),v-k); };
  const x=Math.min(RINGS-1,Math.max(0,u-1)), j=Math.floor(x);
  return mix(row(j-1),row(j),row(j+1),row(j+2),x-j);
}
// 輪の高さのずれ。輪の順番が入れ替わらないように、単調な曲線でつなぐ
function riseAt(rise,t){
  let k=0; while(k<RINGS && t>RING_T[k+1]) k++;
  const y=j=>RING_T[j]+rise[j], h=j=>RING_T[j+1]-RING_T[j], s=j=>(y(j+1)-y(j))/h(j);
  const slope=j=>j<=0 ? s(0) : j>RINGS ? s(RINGS) : s(j-1)*s(j)<=0 ? 0 : 2/(1/s(j-1)+1/s(j));
  const u=Math.min(1,Math.max(0,(t-RING_T[k])/h(k))), w=u*u, q=w*u;
  return (2*q-3*w+1)*y(k)+(q-2*w+u)*h(k)*slope(k)+(3*w-2*q)*y(k+1)+(q-w)*h(k)*slope(k+1)-RING_T[k]-u*h(k);
}
// 樹冠の形の並び。M は主枝の編集まで済んだ骨格。戻り値の group は節ごとの番号（枝先の束の外は -1）
function crownShells(B,M=B){
  const {of}=crownSprays(B), {own,keys}=sprayGroups(B,M), group=new Int16Array(B.n).fill(-1), sets=[];
  for(let i=1;i<B.n;i++) if(of[i]>=0 && own[of[i]]>=0){ group[i]=own[of[i]]; (sets[group[i]]??=[]).push(i); }
  const pick=(a,q)=>a[Math.min(a.length-1,Math.floor(q*a.length))], used=new Set([0,...keys.filter(k=>k>=0)]);
  const shells=sets.map((nodes,k)=>{
    const ys=Float32Array.from(nodes,i=>M.py[i]).sort(), pad=.03*(pick(ys,.99)-pick(ys,.01))+.05;
    const bottom=pick(ys,.01)-pad, height=pick(ys,k ? .985 : .9995)+pad-bottom, c=[0,0];
    for(const i of nodes){ c[0]+=M.px[i]/nodes.length; c[1]+=M.pz[i]/nodes.length; }
    const bins=Array.from({length:RINGS},()=>Array.from({length:SIDES},()=>[])), step=Math.ceil(nodes.length/6000);
    for(let q=0;q<nodes.length;q+=step){
      const i=nodes[q], x=M.px[i]-c[0], z=M.pz[i]-c[1], u=ringAt((M.py[i]-bottom)/height), v=(Math.atan2(z,x)/(2*Math.PI)+1)*SIDES;
      const r=Math.hypot(x,z)/Math.max(.4,Math.sin(Math.PI*u/(RINGS+1)));
      const j=Math.min(RINGS,Math.max(1,Math.round(u)));
      for(const m of new Set([Math.floor(v),Math.ceil(v)])) bins[j-1][m%SIDES].push(r);
    }
    const raw=bins.map(r=>r.map(b=>b.length>4 ? pick(b.sort((x,y)=>x-y),.95) : 0)), known=raw.flat().filter(Boolean);
    const mean=known.reduce((s,v)=>s+v,0)/(known.length||1) || .3;
    const at=(j,m)=>raw[Math.min(RINGS-1,Math.max(0,j))][(m+SIDES)%SIDES] || .5*mean;
    const radius=raw.map((r,j)=>r.map((_,m)=>Math.max(.3*mean,.5*at(j,m)+.15*(at(j-1,m)+at(j+1,m))+.1*(at(j,m-1)+at(j,m+1)))));
    return { key:!k ? 0 : keys[k]>=0 ? keys[k] : stemOf(B,nodes,used), center:c, bottom, height, radius, count:nodes.length };
  });
  return { shells, group };
}
// まとまりの葉をほとんど支えている、いちばん先の枝の番号
function stemOf(B,nodes,used){
  const held=new Int32Array(B.n);
  for(const i of nodes) held[i]=1;
  for(let i=B.n-1;i>0;i--) held[B.par[i]]+=held[i];
  let key=-1;
  for(let i=1;i<B.n;i++) if(held[i]>=.8*nodes.length && B.key[i]>=0 && !used.has(B.key[i])) key=B.key[i];
  if(key<0) for(key=1;used.has(key);) key++;
  used.add(key);
  return key;
}
// 格子の上の点（輪の位置 u、線の位置 v）。e は編集（なければ元の形）
function shellPoint(s,e,u,v){
  const t=(1-Math.cos(Math.PI*u/(RINGS+1)))/2, a=2*Math.PI*v/SIDES;
  const r=onGrid(s.radius,u,v)*Math.sin(Math.PI*u/(RINGS+1))*(e ? Math.max(.1,onGrid(e.swell,u,v)) : 1);
  return [s.center[0]+r*Math.cos(a),s.bottom+s.height*(t+(e ? riseAt(e.rise,t) : 0)),s.center[1]+r*Math.sin(a)];
}

const limbEditsOf=p=>(p.limbEdits||[]).filter(e=>e.seed===p.seed);
const crownEditsOf=p=>(p.crownEdits||[]).filter(e=>e.seed===p.seed && !crownPlain(e));

/* ---------- 形を動かす ----------
   B は shapeBase の控え。元の配列は変えず、動かした後の位置・太さと、なくなる節（gone）、葉の量（gain）を返す。
   枝の付け根を動かすと節の並びが変わるので、戻り値の番号は、付け替えた後の骨格 M.B（044 の seated）のもの */
function shapeMove(base,p){
  const B=seated(base,p), low=B.raw || B, limbs=limbEditsOf(p), crowns=crownEditsOf(p), cuts=branchCutsOf(p);
  if(!limbs.length && !crowns.length && !cuts.length) return null;
  const {n,par,rad:r0}=B, smooth=THREE.MathUtils.smoothstep;
  const M={ B, px:B.px.slice(), py:B.py.slice(), pz:B.pz.slice(), rad:r0.slice(), gone:new Uint8Array(n), gain:new Float32Array(n).fill(1), turn:new Map(), cuts:new Map() };
  const {px,py,pz,rad,gone}=M;
  if(limbs.length) bendLimbs(B,M,limbs);
  if(crowns.length) warpCrown(B,M,crowns,shellsFor(B,limbs,M));
  if(cuts.length) cutBranches(B,M,cuts);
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
  for(let i=1;i<n;i++) if(py[i]<.25) py[i]=Math.max(py[i],Math.min(low.py[B.from ? B.from[i] : i],.25));
  return M;
}
// 樹冠の形は主枝の編集だけで決まる。枝を切っても、残った枝が動かないように形は変えない。
// 樹冠をドラッグしている間は、同じ結果を使い回す
function shellsFor(B,limbs,M){
  const id=JSON.stringify(limbs);
  if(B.shellCache?.id!==id) B.shellCache={id,...crownShells(B,M)};
  return B.shellCache;
}
// 今の編集での樹冠の形（表示と選択に使う）
function crownNow(base,p){
  const B=seated(base,p), limbs=limbEditsOf(p), id=JSON.stringify(limbs);
  if(B.shellCache?.id===id) return B.shellCache;
  return shellsFor(B,limbs,limbs.length ? shapeMove(B,{...p,crownEdits:[],branchCuts:[]}) : B);
}

function bendLimbs(B,M,edits){
  const {n,par}=B, {px,py,pz,rad,turn}=M, V=THREE.Vector3, find=new Map();
  for(let i=1;i<n;i++) if(B.key[i]>=0) find.set(B.key[i],i);
  const jobs=edits.map(e=>({e,start:find.get(e.id)})).filter(j=>j.start!==undefined).sort((a,b)=>a.start-b.start);
  M.bent=jobs.filter(j=>j.e.points.some(q=>q.move.some(Boolean))).map(j=>j.start);
  for(const {e,start} of jobs){
    const {nodes,at,length}=limbPath(B,start,M), m=nodes.length;
    const old=nodes.map(i=>new V(px[i],py[i],pz[i])), base=old[0];
    const now=old.map((v,k)=>v.clone().sub(base).multiplyScalar(e.length).add(base).addScaledVector(new V(...limbOffset(e.points,at[k])),length));
    // 側枝は、付いている所の向きの変わり方と同じだけ回す。節ごとの細かな折れを拾わないように、前後2節の向きを使う
    const way=(a,k)=>a[Math.min(m-1,k+2)].clone().sub(a[Math.max(0,k-2)]).normalize();
    const spin=old.map((_,k)=>new THREE.Quaternion().setFromUnitVectors(way(old,k),way(now,k)));
    const spot=new Int32Array(n).fill(-1);
    for(let k=1;k<m;k++) spot[nodes[k]]=k;
    const root=spot.slice(), v=new V();
    for(let i=start;i<n;i++){
      const own=root[i]>=0;
      if(!own){ spot[i]=spot[par[i]]; if(spot[i]<0) continue; }
      const k=spot[i];
      if(own) v.copy(now[k]);
      else v.set(px[i],py[i],pz[i]).sub(old[k]).applyQuaternion(spin[k]).add(now[k]);
      px[i]=v.x; py[i]=v.y; pz[i]=v.z;
      turn.set(i,turn.has(i) ? spin[k].clone().multiply(turn.get(i)) : spin[k]);
      if(e.thick!==1) rad[i]*=1+(e.thick-1)*THREE.MathUtils.smoothstep(B.rad[i],.004,.025);
    }
  }
}

/* ---------- 枝を切る ----------
   切る所は、骨格の節 i（親から i までの1節）と、その中の割合で決まる。節は「番号の分かる節から、続きの枝を何節進み、
   何番目の横枝へ移り…」という道順で覚える。成長計算の番号がある節なら道順は空で、樹齢を変えても同じ所を指す。
   番号のない枝（スギの横枝、足した枝）は、樹齢を変えて道順がたどれなくなると、その樹齢では切らない */
const CUT_MAX=4000;
// 切れる枝の半径の下限。細い枝まで切りそろえると、刈り込んだように不自然になる。根元の太さに合わせ、直径 1.2〜3 cm の間で決める
const cutLeast=B=>THREE.MathUtils.clamp(.05*B.rad[B.cont[0]>=0 ? B.cont[0] : 0],.006,.015);
const branchCutsOf=p=>(p.branchCuts||[]).find(e=>e.seed===p.seed)?.cuts || [];
// 切り口：ふつうは自然に折れた見た目。saw なら、のこぎりで切ったように平らにする
const sawnOf=p=>!!(p.branchCuts||[]).find(e=>e.seed===p.seed)?.saw;
const CUT_YEARS=10;   // 切ってからの年数の上限（芽吹き。043）
const cutPlace=c=>c[0]+':'+c.slice(3).join('.');
// 切る所の、今の骨格での節 i と、その中の割合 u。見つからなければ i は -1
function cutSpot(B,c){
  const i=cutNode(B,c), u=c[1];
  if(i<0 || !B.raw) return {i,u};
  let j=B.to[i];
  while(B.lo[j]>=u && B.lo[j]>0) j=B.par[j];
  return {i:j,u:(u-B.lo[j])/(B.hi[j]-B.lo[j])};
}
function branchMap(B){
  if(B.map) return B.map;
  const {n,par,cont,key}=B, find=new Map([[0,0]]), side=Array.from({length:n},()=>[]), turn=new Int32Array(n);
  for(let i=1;i<n;i++){
    if(key[i]>0) find.set(key[i],i);
    if(cont[par[i]]!==i) turn[i]=side[par[i]].push(i)-1;
  }
  return B.map={find,side,turn};
}
// 節 i の中の割合 at と、切ってからの年数を、保存する形 [番号, 割合, 年数, 道順…] にする
function cutAddress(B,i,at,years=0){
  if(B.raw) return cutAddress(B.raw,B.from[i],B.lo[i]+at*(B.hi[i]-B.lo[i]),years);
  const {turn}=branchMap(B), way=[];
  let steps=0;
  while(i>0 && B.key[i]<=0){
    if(B.cont[B.par[i]]===i) steps++; else { way.unshift(turn[i],steps); steps=0; }
    i=B.par[i];
  }
  if(steps || way.length) way.unshift(steps);
  return [i>0 ? B.key[i] : 0,+at.toFixed(3),years,...way];
}
// 付け根を動かす前の骨格での節
function cutNode(B,[id,,,...way]){
  B=B.raw || B;
  const {find,side}=branchMap(B);
  let i=find.get(id) ?? -1;
  for(let k=0;k<way.length && i>=0;k++){
    if(k%2) i=side[i][way[k]] ?? -1; else for(let s=way[k];s>0 && i>=0;s--) i=B.cont[i];
  }
  return i>0 ? i : -1;
}
// 切った先の節を落とし、残った端を切った所まで縮める。M.cuts は残った端の節から、切ってからの年数
function cutBranches(B,M,cuts){
  const {n,par,cont}=B, {px,py,pz,rad,gone}=M, where=new Map(), end=new Uint8Array(n);
  for(const c of cuts){ const s=cutSpot(B,c); if(s.i>0) where.set(s.i,{u:s.u,years:c[2]}); }
  for(let i=1;i<n;i++){
    const q=par[i], c=where.get(i);
    if(gone[q] || end[q]){ gone[i]=1; continue; }
    if(!c) continue;
    const u=c.u, length=Math.hypot(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]), side=cont[q]!==i;
    // 付け根の近くで切った枝は、短い切り株を残さずに付け根から落とす
    if(side ? u*length<rad[q]+rad[i] : u<.15){ gone[i]=1; if(!side) M.cuts.set(q,c.years); continue; }
    px[i]=px[q]+(px[i]-px[q])*u; py[i]=py[q]+(py[i]-py[q])*u; pz[i]=pz[q]+(pz[i]-pz[q])*u;
    if(!side) rad[i]=rad[q]+(rad[i]-rad[q])*u;
    end[i]=1; M.cuts.set(i,c.years);
  }
}

/* 樹冠の形の編集を、枝へ掛ける。空間のゆがみとして全部の枝に効かせるので、小枝だけが引き伸ばされることはない。
   幹は横へ動かさず、樹冠の下では地面へ向かって効きを消す。離れたまとまりがあるときは、それぞれの葉を自分の形に合わせ、
   間をつなぐ枝は、太く短いほど硬いばねとみなして釣り合いを解く（木の形なので、先からと根元からの2回の計算で厳密に解ける） */
function warpCrown(B,M,edits,{shells,group}){
  const {n,par}=B, {px,py,pz,gain}=M, smooth=THREE.MathUtils.smoothstep, at=[px,py,pz];
  const edit=shells.map(s=>edits.find(e=>e.key===s.key));
  if(!edit.some(Boolean)) return;
  const trunk=[0];
  for(let i=B.cont[0],s=0;i>=0;i=B.cont[i]){ const q=par[i]; s+=Math.hypot(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]); if(s>B.axisLength+.01) break; if(py[i]>py[trunk.at(-1)]) trunk.push(i); }
  const axis=y=>{
    let k=1; while(k<trunk.length-1 && py[trunk[k]]<y) k++;
    if(trunk.length<2) return [px[0],pz[0]];
    const a=trunk[k-1], b=trunk[k], u=Math.min(1,Math.max(0,(y-py[a])/((py[b]-py[a])||1)));
    return [px[a]+(px[b]-px[a])*u,pz[a]+(pz[b]-pz[a])*u];
  };
  const end=py[trunk.at(-1)];
  // 節 i の、まとまり k の形によるずれ
  const pull=(i,k)=>{
    const e=edit[k]; if(!e) return [0,0,0,1];
    const s=shells[k], x=px[i]-s.center[0], z=pz[i]-s.center[1], t=(py[i]-s.bottom)/s.height, u=ringAt(t);
    let wide=Math.max(.1,onGrid(e.swell,u,(Math.atan2(z,x)/(2*Math.PI)+1)*SIDES))-1, up=riseAt(e.rise,Math.min(1,Math.max(0,t)))*s.height;
    const gain=(1+wide)**1.5*Math.max(.5,1+(e.rise[RINGS+1]-e.rise[0]));
    if(!k){
      const low=smooth(py[i],.3*s.bottom,Math.max(.3*s.bottom+.01,s.bottom)), [ax,az]=axis(py[i]);
      up*=low; wide*=low*smooth(Math.hypot(px[i]-ax,pz[i]-az)+Math.max(0,py[i]-end),0,.3*s.radius[RINGS>>1][0]);
    }
    return [x*wide,up,z*wide,gain];
  };
  const move=[0,1,2].map(()=>new Float64Array(n)), fixed=new Float64Array(n);
  const held=new Float32Array(n), main=new Float32Array(n);
  for(let i=n-1;i>0;i--){ if(group[i]>=0){ held[i]++; if(!group[i]) main[i]++; } held[par[i]]+=held[i]; main[par[i]]+=main[i]; }
  for(let i=1;i<n;i++){
    const k=group[i]>=0 ? group[i] : !held[i] || main[i]>=.5*held[i] ? 0 : -1;
    if(k<0) continue;
    const d=pull(i,k); fixed[i]=1;
    for(let c=0;c<3;c++) move[c][i]=d[c];
    if(group[i]>=0) gain[i]=(edit[k]?.leaf ?? 1)*Math.min(3,Math.max(.4,d[3]));
  }
  if(shells.length>1){
    const g=new Float64Array(n);
    for(let i=1;i<n;i++){
      const q=par[i]; g[i]=3*(B.rad[i]/.01)/Math.max(.02,Math.hypot(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]));
      // 太い枝も自分の形に合うように、硬さに応じて強く引く
      if(fixed[i]){ fixed[i]+=.15*g[i]; for(const x of move) x[i]*=fixed[i]; }
    }
    fixed[0]=1e9;
    for(let i=n-1;i>0;i--){
      const q=par[i], w=g[i]/(fixed[i]+g[i]);
      for(const x of move) x[q]+=x[i]*w;
      fixed[q]+=fixed[i]*w;
    }
    for(const x of move){ x[0]=0; for(let i=1;i<n;i++) x[i]=(x[i]+g[i]*x[par[i]])/(fixed[i]+g[i]); }
  }
  for(let i=1;i<n;i++) for(let c=0;c<3;c++) at[c][i]+=move[c][i];
}

// 生成の最後に、編集を骨格へ書き込む。控え（shapeBase）は画面での編集に使うので、編集がなくても持たせる
function shapeTree(T,p,rest){
  const M=shapeMove(T.shapeBase=shapeBase(T,rest,p),p);
  if(!M) return;
  const B=M.B, n=B.n, resized=M.gone.some(x=>x), was=resized && leafMatrices(T,p,true);
  if(!T.leafRest) saveLeafRest(T);
  if(B.raw) seatTree(T,B);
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
  T.leafGain=M.gain; T.home=Int32Array.from({length:n},(_,i)=>i);
  for(const [c,years] of M.cuts){
    // 細い枝先は、切り口を作っても見えないので、ふつうの枝先として閉じる
    if(T.rad[c]>.005){ if(!T.broken) T.broken=new Map(); T.broken.set(c,{year:p.age-1-years,load:4,cut:true,saw:sawnOf(p)}); }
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
  if([...M.cuts.values()].some(years=>years)){
    // 折れてなくなった節の位置を、折れ口ごとに集める
    const now=new Map(), space=new Map([...M.cuts.keys()].map(c=>[c,[]])), from=new Int32Array(n);
    T.home.forEach((h,i)=>now.set(h,i));
    for(let i=1;i<n;i++) if(M.gone[i]){ const q=B.par[i]; from[i]=M.gone[q] ? from[q] : q; space.get(from[i])?.push(new THREE.Vector3(M.px[i],M.py[i],M.pz[i])); }
    cutSprouts(T,p,[...space].filter(([c])=>now.has(c)).map(([c,space])=>({node:now.get(c),space,years:M.cuts.get(c),seed:p.seed*7919+c})));
  }
  // 枝の数が変わっても、残りの葉を増やしたり減らしたりしない（060）
  if(was){
    const now=leafMatrices(T,p,true);
    if(now) T.leafEven=was.map((x,k)=>now[k]>0 ? x/now[k] : 1);
  }
  // home は、付け根を動かす前の骨格の番号で残す。画面の編集で付け根がさらに動いても、葉を追える
  if(B.raw) T.home=T.home.map(i=>B.from[i]);
}
