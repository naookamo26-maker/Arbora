/* ---------- 差し込んだ枝を、幹の面とひとつながりにする ---------- */
// スギは細い横枝が何段も付くので、すべてを052の接合で作ると張り出しが重なって幹が太る。
// ここでは幹の面を動かさず、枝の出口を枝の太さに合わせて丸く切り抜き、口の縁と枝の筒を小さな丸みの面でつなぐ。
// 口の縁の頂点は幹と共有するので、幹・丸み・枝は切れ目のない1枚の面になる。UVだけは枝の側の値を面ごとに持つ（charts）。
// chains：seatBranches と同じ枝。幹から出る枝（outward）だけを扱う。口をきれいに開けられない枝は、差し込みのまま残す。
function weldBranches(chains, pos, nor, idx, channels, stats, tile){
  const {start,charts}=stats, CELL=.12, at=v=>Math.floor(v/CELL), key=(x,y,z)=>((x+2048)*4096+(y+512))*4096+z+2048;
  const list=chains.filter(c=>c.outward && !c.parent && c.r>=.008 && c.S1>4).sort((a,b)=>b.r-a.r);
  stats.welded=0; stats.inserted=list.length;
  if(!list.length) return;
  const uvs=channels.find(([,n])=>n===2)[0], bones=channels.slice(-2).map(([a])=>a);
  const smooth=THREE.MathUtils.smoothstep, lerp=THREE.MathUtils.lerp;
  const get=v=>[pos[3*v],pos[3*v+1],pos[3*v+2]], sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]], dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]], size=a=>Math.sqrt(a[0]*a[0]+a[1]*a[1]+a[2]*a[2]), mix=(a,b,t)=>a.length===2 ? [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t] : [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
  const mean=a=>{ const s=[0,0,0]; for(const p of a) for(let k=0;k<3;k++) s[k]+=p[k]/a.length; return s; };
  const unit=a=>{ const l=size(a)||1; return [a[0]/l,a[1]/l,a[2]/l]; };
  const TAU=2*Math.PI;
  // 枝の出口の近くにある、一体の面の三角形
  const cells=new Map(), row=(c,i)=>mean(Array.from({length:c.S1-1},(_,j)=>get(c.base+i*c.S1+j)));
  const around=c=>{
    const base=c.foot=row(c,0), lead=c.lead=unit(sub(row(c,Math.min(3,c.last)),base)), far=1.5*c.R+4*c.r, room=2*c.r+.17, out=[];
    const [lo,hi]=[Math.min,Math.max].map((f,s)=>[0,1,2].map(k=>at(f(c.center[k],c.center[k]+lead[k]*far,base[k])+(s ? room : -room))));
    for(let x=lo[0];x<=hi[0];x++) for(let y=lo[1];y<=hi[1];y++) for(let z=lo[2];z<=hi[2];z++) out.push(key(x,y,z));
    return out;
  };
  for(const c of list) for(const k of c.keys=around(c)) if(!cells.has(k)) cells.set(k,[]);
  // 面を足す・抜く。足した面は idx の末尾に置き、最後に並べ直す
  const removed=new Set(), gone=new Set(), shade=new Set();
  const middle=new Map();   // 三角形の重心
  const enter=i=>{
    const a=3*idx[i], b=3*idx[i+1], c=3*idx[i+2], m=[(pos[a]+pos[b]+pos[c])/3,(pos[a+1]+pos[b+1]+pos[c+1])/3,(pos[a+2]+pos[b+2]+pos[c+2])/3];
    const l=cells.get(key(at(m[0]),at(m[1]),at(m[2]))); if(l){ l.push(i); middle.set(i,m); }
  };
  for(let i=start;i<idx.length;i+=3) enter(i);
  const add=(ids,uv)=>{ const i=idx.length; idx.push(...ids); if(uv) charts.set(i,uv); enter(i); return i; };
  // 線分 p→q が面を横切る所（0〜1）。いちばん q に近いもの。front は面ごとに [頂点a, 辺u, 辺v, 重心, 大きさ] を並べた配列
  const pack=tris=>{
    const out=new Float64Array(13*tris.length); let o=0;
    for(const i of tris){
      const a=3*idx[i], b=3*idx[i+1], c=3*idx[i+2], m=middle.get(i); let r=0;
      for(let k=0;k<3;k++){ out[o+k]=pos[a+k]; out[o+3+k]=pos[b+k]-pos[a+k]; out[o+6+k]=pos[c+k]-pos[a+k]; out[o+9+k]=m[k]; }
      for(const v of [a,b,c]) r=Math.max(r,Math.sqrt((pos[v]-m[0])**2+(pos[v+1]-m[1])**2+(pos[v+2]-m[2])**2));
      out[o+12]=r; o+=13;
    }
    return out;
  };
  const crossing=(F,p,q)=>{
    const dx=q[0]-p[0], dy=q[1]-p[1], dz=q[2]-p[2], half=.5*Math.sqrt(dx*dx+dy*dy+dz*dz), hx=p[0]+.5*dx, hy=p[1]+.5*dy, hz=p[2]+.5*dz; let best=-1;
    for(let o=0;o<F.length;o+=13){
      const gx=F[o+9]-hx, gy=F[o+10]-hy, gz=F[o+11]-hz, g=half+F[o+12]; if(gx*gx+gy*gy+gz*gz>g*g) continue;
      const ux=F[o+3], uy=F[o+4], uz=F[o+5], vx=F[o+6], vy=F[o+7], vz=F[o+8], nx=dy*vz-dz*vy, ny=dz*vx-dx*vz, nz=dx*vy-dy*vx, det=ux*nx+uy*ny+uz*nz;
      if(Math.abs(det)<1e-16) continue;
      const wx=p[0]-F[o], wy=p[1]-F[o+1], wz=p[2]-F[o+2], s=(wx*nx+wy*ny+wz*nz)/det; if(s<-1e-6 || s>1+1e-6) continue;
      const mx=wy*uz-wz*uy, my=wz*ux-wx*uz, mz=wx*uy-wy*ux, t=(dx*mx+dy*my+dz*mz)/det; if(t<-1e-6 || s+t>1+1e-6) continue;
      const h=(vx*mx+vy*my+vz*mz)/det; if(h>=0 && h<=1 && h>best) best=h;
    }
    return best;
  };
  const vertex=(p,read)=>{
    const v=pos.length/3;
    pos.push(...p); nor.push(0,0,0);
    for(const [data,n] of channels) for(let k=0;k<n;k++) data.push(read(data,n,k));
    shade.add(v);
    return v;
  };
  const between=(a,b,t)=>(data,n,k)=>bones.includes(data) ? data[(t<.5 ? a : b)*n+k] : lerp(data[a*n+k],data[b*n+k],t);

  // 辺の途中に頂点を置く。隣の面と同じ頂点を使う
  const onEdge=(cache,a,b,t)=>{
    const k=Math.min(a,b)*0x4000000+Math.max(a,b); let v=cache.get(k);
    if(v===undefined){
      if(a>b){ [a,b]=[b,a]; t=1-t; }
      const n=unit([0,1,2].map(q=>lerp(nor[3*a+q],nor[3*b+q],t)));
      v=pos.length/3; pos.push(...mix(get(a),get(b),t)); nor.push(...n);
      for(const [data,size] of channels){ const read=between(a,b,t); for(let q=0;q<size;q++) data.push(read(data,size,q)); }
      if(shade.has(a) && shade.has(b)) shade.add(v);
      cache.set(k,v); share.set(v,[a,b,t]);
    }
    return v;
  };
  let stale=null, swept=0;
  const share=new Map();   // 辺の途中に置いた頂点：[a, b, 位置]
  // 面の角のUV。辺の途中の頂点は、その面の両端の値から求める
  const cornerUV=(i,v)=>{
    const chart=charts.get(i), end=q=>{ const k=[0,1,2].find(k=>idx[i+k]===q); return chart ? [chart[2*k],chart[2*k+1]] : [uvs[2*q],uvs[2*q+1]]; };
    if(idx[i]===v || idx[i+1]===v || idx[i+2]===v) return end(v);
    const [a,b,t]=share.get(v); return mix(end(a),end(b),t);
  };
  const piece=(i,...ids)=>add(ids,charts.has(i) ? ids.flatMap(v=>cornerUV(i,v)) : null);
  const linked=near=>{
    const map=new Map();
    for(const i of near) if(!removed.has(i)) for(let k=0;k<3;k++){ const v=idx[i+k]; let l=map.get(v); if(!l) map.set(v,l=[]); l.push(i); }
    return map;
  };

  for(const c of list){
    const seg=c.S1-1, V=(i,j)=>c.base+i*c.S1+j, keys=c.keys;
    // 直前の枝が抜いた面を、その枝の格子から外しておく
    if(stale && removed.size>swept){ for(const k of stale){ const l=cells.get(k); if(l.some(i=>removed.has(i))) cells.set(k,l.filter(i=>!removed.has(i))); } swept=removed.size; }
    stale=keys;
    // 枝の軸に沿った円筒の中の面だけを見る
    const base=c.foot, lead=c.lead, room=(2*c.r+.14)**2, far=c.R+8*c.r+.25;
    let near=[];
    for(const k of keys) for(const i of cells.get(k)){
      const m=middle.get(i), x=m[0]-base[0], y=m[1]-base[1], z=m[2]-base[2], h=x*lead[0]+y*lead[1]+z*lead[2];
      if(h<far && h>-far && x*x+y*y+z*z-h*h<room) near.push(i);
    }
    // 各母線が幹の面から出る所（H）と、そこから枝に沿って少し進んだ所（B）
    const rise=Math.min(.7*c.r+.003,.04), H=[], B=[];
    let from=0, ok=true;
    // 母線と交わりうる面だけを調べる
    const front=pack(near);
    for(let j=0;j<seg && ok;j++){
      let hit=null, run=0;
      for(let i=0;i<c.last && run<c.R+8*c.r+.1;i++){
        const p=get(V(i,j)), q=get(V(i+1,j)), t=crossing(front,p,q);
        if(t>=0) hit=[i,t];
        run+=size(sub(q,p));
      }
      let i=0, t=0, left=rise;
      if(hit){ [i,t]=hit; H.push(mix(get(V(i,j)),get(V(i+1,j)),t)); }
      else{   // 付け根の輪が幹の外にある所は、枝の軸に沿って幹の中まで延ばして探す
        const p=get(V(0,j)), q=p.map((v,k)=>v-lead[k]*(c.R+2*c.r)), s=crossing(front,q,p);
        if(s<0){ ok=false; break; }
        H.push(mix(q,p,s)); left=Math.max(.001,rise-size(sub(p,H[j])));
      }
      for(;;){
        const l=size(sub(get(V(i+1,j)),get(V(i,j))));
        if(l*(1-t)>left){ t+=left/l; break; }
        left-=l*(1-t); t=0;
        if(++i>=c.last){ ok=false; break; }
      }
      B.push([i,t]); from=Math.max(from,Math.min(c.last,i+(t>.75 ? 2 : 1)));
    }
    if(!ok) continue;
    const ring=B.map(([i,t],j)=>mix(get(V(i,j)),get(V(i+1,j)),t));
    const foot=mean(H), axis=unit(sub(mean(ring),foot)), out=unit([foot[0]-c.center[0],0,foot[2]-c.center[2]]);
    if(dot(axis,out)<.2) continue;                       // 幹に沿って立つ枝は口が長く裂ける
    const wide=Math.max(...H.map(p=>{ const d=sub(p,foot), h=dot(d,axis); return Math.sqrt(Math.max(0,dot(d,d)-h*h)); }));
    const off=p=>{ const x=p[0]-foot[0], y=p[1]-foot[1], z=p[2]-foot[2], h=x*axis[0]+y*axis[1]+z*axis[2]; return Math.sqrt(Math.max(0,x*x+y*y+z*z-h*h)); };
    // 口のまわりの長い辺を、枝の太さに見合う長さまで2つに分ける
    const longest=Math.max(.012,.9*wide);
    const face=i=>cross(sub(get(idx[i+1]),get(idx[i])),sub(get(idx[i+2]),get(idx[i])));
    const judged=new Map(), ahead=i=>{
      let q=judged.get(i); if(q===undefined){ const n=face(i); judged.set(i,q=size(sub(middle.get(i),foot))<c.R+6*c.r+.05 && dot(n,out)>-.3*size(n)); }
      return q;
    };
    const close=list=>list.filter(i=>{ const m=middle.get(i); return off(m)<1.45*wide+.1 && size(sub(m,foot))<c.R+6*c.r+.2; });
    near=close(near); let grown=idx.length;
    for(let pass=0;pass<5;pass++){
      const long=new Set(), once=new Set(), id=(a,b)=>Math.min(a,b)*0x4000000+Math.max(a,b), cache=new Map();
      for(const i of near) if(off(middle.get(i))<1.45*wide+.1 && ahead(i)) for(let k=0;k<3;k++){
        const v=idx[i+k], w=idx[i+(k+1)%3], a=get(v), b=get(w);
        if(size(sub(a,b))<=longest || ![0,.25,.5,.75,1].some(t=>off(mix(a,b,t))<(1.45*wide+.004))) continue;
        // 両側の面がそろっている辺だけを分ける
        const e=id(v,w); if(once.has(e)) long.add(e); else once.add(e);
      }
      if(!long.size) break;
      for(const i of near){
        const v=[idx[i],idx[i+1],idx[i+2]], hit=long.has(id(v[0],v[1])) || long.has(id(v[1],v[2])) || long.has(id(v[2],v[0]));
        if(!hit) continue;
        const m=v.map((a,k)=>long.has(id(a,v[(k+1)%3])) ? onEdge(cache,a,v[(k+1)%3],.5) : -1), n=m.filter(q=>q>=0).length;
        removed.add(i);
        if(n===3){ piece(i,v[0],m[0],m[2]); piece(i,m[0],v[1],m[1]); piece(i,m[2],m[1],v[2]); piece(i,m[0],m[1],m[2]); continue; }
        const k=n===1 ? m.findIndex(q=>q>=0) : (m.findIndex(q=>q<0)+1)%3, [A,B,C]=[v[k],v[(k+1)%3],v[(k+2)%3]], x=m[k];
        if(n===1){ piece(i,A,x,C); piece(i,x,B,C); }
        else { const y=m[(k+1)%3]; piece(i,x,B,y); piece(i,A,x,y); piece(i,A,y,C); }
      }
      near=near.filter(i=>!removed.has(i)); for(let i=grown;i<idx.length;i+=3) if(middle.has(i)) near.push(i);
      grown=idx.length;
    }
    // 口：枝の軸から limit までの面を、出口からつながる範囲で切り抜く
    const byVertex=linked(near);
    let loop=[], set, plan, limit;
    for(const [grow,room] of [[1.32,.004],[1.2,.0025],[1.08,.0015],[1.02,.0008]]){
      limit=wide*grow+room;
      // 頂点を口の中・縁の上・外に分ける。縁のすぐ近くの頂点は、細い切れ端を作らないようにそのまま縁に使う
      const known=new Map(), place=v=>{
        let q=known.get(v); if(q!==undefined) return q;
        const d=off(get(v))-limit; q=d<0 ? -1 : 1;
        for(const i of byVertex.get(v)) for(let k=0;k<3 && q;k++){ const e=off(get(idx[i+k]))-limit; if(e*d<0 && d/(d-e)<.22) q=0; }
        known.set(v,q); return q;
      }, test=v=>place(v)<0;
      let first=-1, d0=Infinity;
      for(const i of near){ const l=size(sub(middle.get(i),foot)); if(l<d0 && test(idx[i])+test(idx[i+1])+test(idx[i+2])){ d0=l; first=i; } }
      if(first<0) continue;
      set=new Set([first]); const todo=[first];
      while(todo.length){ const i=todo.pop(); for(let k=0;k<3;k++) if(test(idx[i+k])) for(const o of byVertex.get(idx[i+k])) if(!set.has(o)){ set.add(o); todo.push(o); } }
      if([...set].some(i=>!ahead(i))) continue;
      plan=[]; const open=new Map(), cache=new Map(), edgeAt=(a,b)=>{   // a が口の中、b が外
        const x=off(get(a)), y=off(get(b)); return onEdge(cache,a,b,(limit-x)/(y-x));
      };
      let broken=false;
      const paired=(a,b)=>byVertex.get(a).reduce((n,i)=>n+(idx[i]===b || idx[i+1]===b || idx[i+2]===b ? 1 : 0),0)===2;
      for(const i of set){
        for(let k=0;k<3 && !broken;k++) broken=!paired(idx[i+k],idx[i+(k+1)%3]);
        if(broken) break;
        const cut=[], rest=[];
        for(let k=0;k<3;k++){
          const a=idx[i+k], b=idx[i+(k+1)%3], p=place(a), q=place(b);
          if(p<=0) cut.push(a);
          if(p>=0) rest.push(a);
          if(p*q<0){ const x=p<0 ? edgeAt(a,b) : edgeAt(b,a); cut.push(x); rest.push(x); }
        }
        for(let k=2;k<rest.length;k++) plan.push([i,rest[0],rest[k-1],rest[k]]);
        for(let k=0;k<cut.length;k++){
          const a=cut[k], b=cut[(k+1)%cut.length];
          if(open.get(b)?.has(a)) open.get(b).delete(a); else { if(!open.has(a)) open.set(a,new Set()); open.get(a).add(b); }
        }
      }
      if(broken) continue;
      const rim=[...open].filter(([,s])=>s.size), nextOf=new Map(rim.map(([a,s])=>[a,[...s][0]]));
      if(rim.length>3 && rim.every(([a,s])=>s.size===1 && known.get(a)!==-1)){
        loop=[rim[0][0]];
        while(loop.length<=rim.length && nextOf.get(loop.at(-1))!==loop[0]) loop.push(nextOf.get(loop.at(-1)));
      }
      if(loop.length===rim.length && loop.length) break;
      loop=[];
    }
    if(!loop.length) continue;
    // 口の縁の頂点と、枝の母線の対応。枝の軸のまわりの角度で決め、縁の順番は入れ替えない
    const side=unit(sub(ring[0],mean(ring))), ex=unit(sub(side,axis.map(v=>v*dot(side,axis)))), ey=cross(axis,ex);
    const angle=p=>{ const d=sub(p,foot); return Math.atan2(dot(d,ey),dot(d,ex)); };
    const turn=(a,b)=>{ let d=(a-b)%TAU; if(d>Math.PI) d-=TAU; if(d<-Math.PI) d+=TAU; return d; };
    const spin=Math.sign(ring.reduce((s,p,j)=>s+turn(angle(ring[(j+1)%seg]),angle(p)),0))||1;
    let sum=loop.reduce((s,v,k)=>s+turn(angle(get(loop[(k+1)%loop.length])),angle(get(v))),0);
    if(Math.abs(Math.abs(sum)-TAU)>.01) continue;
    if(Math.sign(sum)!==spin) loop.reverse();
    // 母線0にいちばん近い頂点から始める
    let s0=0, best=Infinity;
    loop.forEach((v,k)=>{ const d=Math.abs(turn(angle(get(v)),angle(ring[0]))); if(d<best){ best=d; s0=k; } });
    loop=[...loop.slice(s0),...loop.slice(0,s0)];
    const M=loop.length, turns=(points,zero)=>{   // 0〜1。必ず増えるように並べる
      let a=turn(angle(points[0]),zero)*spin; const out=[a];
      for(let k=1;k<points.length;k++) out.push(a+=turn(angle(points[k]),angle(points[k-1]))*spin);
      return out.map(v=>v/TAU);
    };
    const zero=angle(ring[0]), column=turns(ring,zero), param=turns(loop.map(get),zero), gap=.25/M;
    for(let k=1;k<M;k++) param[k]=Math.max(param[k],param[k-1]+gap);
    if(param[M-1]>param[0]+1-gap){ const top=param[0]+1-gap, low=param[0]; const f=(top-low)/(param[M-1]-low); for(let k=1;k<M;k++) param[k]=low+(param[k]-low)*f; }
    if(column.some((v,j)=>j && v<=column[j-1]) || column[seg-1]>=1) continue;
    // 縁の上で、角度 s にあたる点
    const onLoop=s=>{
      while(s<param[0]) s+=1; while(s>=param[0]+1) s-=1;
      let k=M-1; while(k>0 && param[k]>s) k--;
      const hi=k===M-1 ? param[0]+1 : param[k+1], t=(s-param[k])/(hi-param[k]), a=loop[k], b=loop[(k+1)%M];
      return {a,b,t,p:mix(get(a),get(b),t)};
    };
    // UV：枝の筒の値を、付け根へ向けて延ばす。母線の最後の列は、画像1周分ずれた同じ点
    const uvAt=(v)=>[uvs[2*v],uvs[2*v+1]], uvB=[], dirV=Math.sign(uvs[2*V(1,0)+1]-uvs[2*V(0,0)+1])||1;
    for(let j=0;j<=seg;j++){ const [i,t]=B[j%seg]; uvB.push(mix(uvAt(V(i,j)),uvAt(V(i+1,j)),t)); }
    const K=2, rows=[], rowUV=[], ringIds=[];
    for(let j=0;j<seg;j++){ const [i,t]=B[j]; ringIds.push(vertex(ring[j],between(V(i,j),V(i+1,j),t))); }
    // 丸み：口の縁では幹の面に沿い、枝の側では枝に沿う曲線
    const edge=column.map(onLoop);
    const curve=(j,t)=>H[j].map((h,k)=>(1-t)*(1-t)*edge[j].p[k]+2*t*(1-t)*h+t*t*ring[j][k]);
    const back=column.map((_,j)=>{ const d=[0]; let p=ring[j]; for(let k=1;k<=K;k++){ const q=curve(j,1-k/K); d.push(d.at(-1)+size(sub(p,q))); p=q; } return d; });
    rows.push(ringIds); rowUV.push(uvB);
    for(let k=1;k<K;k++){
      const t=1-k/K;
      rows.push(column.map((_,j)=>{ const {a,b,t:q}=edge[j]; return vertex(curve(j,t),between(q<.5 ? a : b,ringIds[j],t)); }));
      rowUV.push(uvB.map(([u,v],j)=>[u,v-dirV*back[j%seg][k]/tile]));
    }
    for(const [i,...ids] of plan) piece(i,...ids);
    for(const i of set) removed.add(i);
    // 枝の筒を、最後の列を最初の列へ重ねて付け直す
    const cell=(lo,uvLo,hi,uvHi)=>{ for(let j=0;j<seg;j++){
      const n=(j+1)%seg, a=lo[j], b=lo[n], d=hi[j], e=hi[n], A=uvLo[j], Bq=uvLo[j+1], D=uvHi[j], E=uvHi[j+1];
      add([a,b,d],[...A,...Bq,...D]); add([b,e,d],[...Bq,...E,...D]);
    } };
    const tube=i=>Array.from({length:seg},(_,j)=>V(i,j)), tubeUV=i=>Array.from({length:seg+1},(_,j)=>uvAt(V(i,j)));
    for(let k=K-1;k>0;k--) cell(rows[k],rowUV[k],rows[k-1],rowUV[k-1]);
    cell(rows[0],rowUV[0],tube(from),tubeUV(from));
    // 枝先を閉じる。先が1点に集まる枝は、最後の輪を1つの頂点にする
    const tip=mean(tube(c.last).map(get)), point=size(sub(get(V(c.last,0)),tip))<1e-4 && from<c.last, end=point ? c.last-1 : c.last;
    for(let i=from;i<end;i++) cell(tube(i),tubeUV(i),tube(i+1),tubeUV(i+1));
    const endUV=tubeUV(end), lid=point ? V(c.last,0) : vertex(mix(tip,mean(tube(c.last-1).map(get)),-.02),(data,n,k)=>data[V(end,0)*n+k]);
    for(let j=0;j<seg;j++) add([V(end,j),V(end,(j+1)%seg),lid],[...endUV[j],...endUV[j+1],(endUV[j][0]+endUV[j+1][0])/2,endUV[j][1]+dirV*Math.max(.002,size(sub(get(lid),get(V(end,j)))))/tile]);
    // 口の縁と、丸みのいちばん外の輪の間を、角度の順に三角形で埋める
    const outer=rows[K-1], outerUV=rowUV[K-1];
    const rimUV=k=>{
      const s=param[k%M]+Math.floor(k/M); let q=s, lapse=0; while(q<0){ q+=1; lapse--; } while(q>=1){ q-=1; lapse++; }
      let j=seg-1; while(j>0 && column[j]>q) j--;
      const hi=j===seg-1 ? 1 : column[j+1], t=(q-column[j])/(hi-column[j]), A=outerUV[j], E=outerUV[j+1], p=mix(get(outer[j]),get(outer[(j+1)%seg]),t);
      return [lerp(A[0],E[0],t)+lapse*(outerUV[seg][0]-outerUV[0][0]),lerp(A[1],E[1],t)-dirV*Math.max(.001,size(sub(p,get(loop[k%M]))))/tile];
    };
    for(let i=0,j=0;i<M || j<seg;){
      // 角度の順から大きく外れない範囲で、短い対角線のほうへ進む
      const p=i<M ? (i+1===M ? param[0]+1 : param[i+1]) : 9, q=j<seg ? (j+1===seg ? 1 : column[j+1]) : 9;
      const stepLoop=j>=seg || (i<M && (Math.abs(p-q)>1.2/seg ? p<q : size(sub(get(loop[(i+1)%M]),get(outer[j%seg])))<size(sub(get(loop[i%M]),get(outer[(j+1)%seg])))));
      const a=loop[i%M], b=outer[j%seg], A=rimUV(i), E=outerUV[j];
      if(stepLoop){
        i++; const F=rimUV(i), low=dirV*E[1]-.001/tile;       // 斜めの口で縁の側が高くなる所は、面の中の上下だけを守る
        if(!(((F[0]-A[0])*(E[1]-A[1])-(E[0]-A[0])*(F[1]-A[1]))>1e-9)) A[1]=F[1]=dirV*Math.min(dirV*A[1],dirV*F[1],low);
        add([a,loop[i%M],b],[...A,...F,...E]);
      }
      else { j++; add([a,outer[j%seg],b],[...A,...outerUV[j],...E]); }
    }
    for(const v of loop) shade.add(v);
    for(let j=0;j<seg;j++) shade.add(V(from,j));
    gone.add(c); stats.welded++;
  }
  stats.inserted=list.length-stats.welded;
  if(!stats.welded) return;
  // 差し込みの枝 → 一体の面 → 付け直した枝 の順に並べ直す
  const drop=[...gone].map(c=>c.idx).sort((a,b)=>a[0]-b[0]), next=[], map=new Map();
  let k=0;
  for(let i=0;i<start;i+=3){
    while(k<drop.length && i>=drop[k][1]) k++;
    if(k<drop.length && i>=drop[k][0]) continue;
    next.push(idx[i],idx[i+1],idx[i+2]);
  }
  stats.start=next.length;
  for(let i=start;i<idx.length;i+=3) if(!removed.has(i)){
    if(charts.has(i)) map.set(next.length,charts.get(i));
    next.push(idx[i],idx[i+1],idx[i+2]);
  }
  idx.length=0; for(const v of next) idx.push(v);
  charts.clear(); for(const [i,uv] of map) charts.set(i,uv);
  // 縁と丸みの向きは、両側の面の平均にする
  const soft=new Uint8Array(pos.length/3);
  for(const v of shade){ soft[v]=1; nor[3*v]=nor[3*v+1]=nor[3*v+2]=0; }
  for(let i=stats.start;i<idx.length;i+=3){
    if(!soft[idx[i]] && !soft[idx[i+1]] && !soft[idx[i+2]]) continue;
    const a=get(idx[i]), n=cross(sub(get(idx[i+1]),a),sub(get(idx[i+2]),a));
    for(let j=0;j<3;j++) if(soft[idx[i+j]]) for(let q=0;q<3;q++) nor[3*idx[i+j]+q]+=n[q];
  }
  for(const v of shade){ const n=unit([nor[3*v],nor[3*v+1],nor[3*v+2]]); for(let q=0;q<3;q++) nor[3*v+q]=n[q]; }
}
