// 平滑化後の実寸に合わせて樹皮UVを緩和。切れ目の両側を別の点として解く。
// 点と面は番号で扱い、値は型付き配列に並べる（同じ近傍を100回以上読むため、オブジェクトをたどるより速い）。
function relaxWoodUV(pos,idx,start,uv,charts,weight,tile,rootSoil,rootReach=1.5,cut=null,even=false){
  const rootFaces=cut ? joinRootUV(cut,pos,idx,start,uv,charts,tile) : null;
  // 点：木部の頂点番号と元のUV。同じ頂点でUVが違う点は nextAt でつなぐ
  const vertexOf=[], startU=[], startW=[], sideOf=[], nextAt=[];
  const lookup=new Int32Array(pos.length/3).fill(-1);
  function corner(v,u,w,side){
    for(let p=lookup[v];p>=0;p=nextAt[p])
      if(sideOf[p]===side && Math.abs(startU[p]-u)<1e-6 && Math.abs(startW[p]-w)<1e-6) return p;
    const p=vertexOf.length;
    vertexOf.push(v); startU.push(u); startW.push(w); sideOf.push(side); nextAt.push(lookup[v]);
    lookup[v]=p;
    return p;
  }
  const rawFaces=[], rawCorners=[];
  for(let i=start;i<idx.length;i+=3){
    if(!weight[idx[i]]&&!weight[idx[i+1]]&&!weight[idx[i+2]]) continue;
    const chart=charts.get(i);
    rawFaces.push(i);
    // cut：縦に切り開く区画。区画の境目では、同じ頂点でも別の点にする。
    const sector=cut ? cut.sector(...[0,1,2].map(k=>(pos[3*idx[i]+k]+pos[3*idx[i+1]+k]+pos[3*idx[i+2]+k])/3)) : 0;
    const open=cut ? [0,1,2].map(j=>cut.open(pos[3*idx[i+j]],pos[3*idx[i+j]+1],pos[3*idx[i+j]+2])) : null;
    for(let j=0;j<3;j++){
      const v=idx[i+j];
      rawCorners.push(corner(v,chart?chart[2*j]:uv[2*v],chart?chart[2*j+1]:uv[2*v+1],open?.[j]?sector:0));
    }
  }
  const n=vertexOf.length, W=new Float64Array(n);
  const U0=Float64Array.from(startU), W0=Float64Array.from(startW), X=U0.slice(), Y=W0.slice();
  const P=new Float64Array(3*n), N=new Float64Array(3*n), U=new Float64Array(3*n), V=new Float64Array(3*n);
  for(let p=0;p<n;p++){
    const v=vertexOf[p];
    W[p]=weight[v]||0;
    for(let j=0;j<3;j++) P[3*p+j]=pos[3*v+j];
  }
  const foot=cut ? unrollFoot(cut,P,rawCorners,rawFaces.map(i=>rootFaces.has(i)),sideOf,X,tile) : null;
  const A=new THREE.Vector3(),B=A.clone(),normal=A.clone(),along=A.clone(),across=A.clone();
  const addTo=(data,p,v,s)=>{ data[3*p]+=v.x*s; data[3*p+1]+=v.y*s; data[3*p+2]+=v.z*s; };
  const normalizeAt=(data,i)=>{
    const s=1/(Math.sqrt(data[i]*data[i]+data[i+1]*data[i+1]+data[i+2]*data[i+2])||1);
    data[i]*=s; data[i+1]*=s; data[i+2]*=s;
  };
  // 面：面積のないものを除いて詰める
  const faceIndex=new Int32Array(rawFaces.length), corners=new Int32Array(rawCorners.length);
  const targets=new Float64Array(rawFaces.length), nearRoots=new Uint8Array(rawFaces.length);
  const linkFrom=new Int32Array(n+1);
  // 根とつないだ縁の点は幹の側だけで決め、根の面には固定点として渡す（根の曲がりで幹の帯を傾けない）。
  const rim=new Uint8Array(n), ofRoot=new Uint8Array(rawFaces.length);
  if(rootFaces){
    for(let k=0;k<rawFaces.length;k++) if(!rootFaces.has(rawFaces[k])) for(let j=0;j<3;j++) rim[rawCorners[3*k+j]]=1;
  }
  let faceCount=0;
  for(let k=0;k<rawFaces.length;k++){
    const a=rawCorners[3*k], b=rawCorners[3*k+1], c=rawCorners[3*k+2];
    A.set(P[3*b]-P[3*a],P[3*b+1]-P[3*a+1],P[3*b+2]-P[3*a+2]);
    B.set(P[3*c]-P[3*a],P[3*c+1]-P[3*a+1],P[3*c+2]-P[3*a+2]);
    normal.crossVectors(A,B);
    const area=normal.length();
    if(!area) continue;
    normal.divideScalar(area);
    // 成長方向を保つ局所回転を、三角形の二辺から求める。
    along.copy(A).multiplyScalar(W0[c]-W0[a]).addScaledVector(B,W0[a]-W0[b]);
    across.copy(B).multiplyScalar(U0[b]-U0[a]).addScaledVector(A,U0[a]-U0[c]);
    along.add(across.cross(normal)).normalize();
    // 裾が広がる所の元のUVは中央の列へ寄るので、横の向きを幹の周方向に取り直す。
    if(foot?.[a] && !rootFaces.has(rawFaces[k])){
      const x=(P[3*a]+P[3*b]+P[3*c])/3, y=(P[3*a+1]+P[3*b+1]+P[3*c+1])/3, z=(P[3*a+2]+P[3*b+2]+P[3*c+2])/3, amount=cut.follow(x,y,z);
      if(amount){
        cut.around(x,y,z,across);across.addScaledVector(normal,-across.dot(normal)).normalize();
        if(across.dot(along)<0) across.negate();
        along.lerp(across,amount).normalize();
      }
    }
    for(let j=0;j<3;j++){
      const p=rawCorners[3*k+j];
      corners[3*faceCount+j]=p;
      if(rim[p] && rootFaces.has(rawFaces[k])) continue;
      addTo(N,p,normal,area);
      addTo(U,p,along,area);
      linkFrom[p+1]+=2;
    }
    ofRoot[faceCount]=rootFaces?.has(rawFaces[k]) ? 1 : 0;
    faceIndex[faceCount]=rawFaces[k];
    targets[faceCount]=area/(tile*tile);
    nearRoots[faceCount]=rootSoil && Math.abs(rootSoil.f(P[3*a],P[3*a+1],P[3*a+2]))<rootReach ? 1 : 0;
    faceCount++;
  }
  // 隣の点：links の linkFrom[p] 〜 linkFrom[p+1]。面ごとに残りの2点を入れる（内側の辺は2回数える）
  for(let p=0;p<n;p++) linkFrom[p+1]+=linkFrom[p];
  const links=new Int32Array(6*faceCount), fill=linkFrom.slice();
  for(let k=0;k<faceCount;k++) for(let j=0;j<3;j++){
    const p=corners[3*k+j];
    if(ofRoot[k] && rim[p]) continue;
    links[fill[p]++]=corners[3*k+(j+1)%3];
    links[fill[p]++]=corners[3*k+(j+2)%3];
  }
  for(let p=0;p<n;p++){ normalizeAt(N,3*p); normalizeAt(U,3*p); }
  // 裾の幹の面は、ならしの間も縦の向きへ引き戻す。引き戻さないと、下の根や地中の向きに引かれ、裾全体が一方へ傾いて帯が渦を巻く。
  const hold=foot ? new Float64Array(n) : null, upright=foot ? U.slice() : null;
  if(foot) for(let p=0;p<n;p++) if(foot[p]) hold[p]=cut.follow(P[3*p],P[3*p+1],P[3*p+2]);
  // 近傍の向きを接平面に移し、細い三角形の向きのばらつきを抑える。
  for(let pass=0;pass<(cut ? 60 : 10);pass++){
    for(let p=0;p<n;p++){
      const i=3*p, from=linkFrom[p], to=linkFrom[p+1], count=to-from;
      const nx=N[i], ny=N[i+1], nz=N[i+2];
      let x=U[i]*(count*0.5), y=U[i+1]*(count*0.5), z=U[i+2]*(count*0.5);
      for(let k=from;k<to;k++){ const q=3*links[k]; x+=U[q]; y+=U[q+1]; z+=U[q+2]; }
      // 同じ位置で分かれたUV同士は面の向きが近いときだけ皮目をそろえる。
      for(let other=lookup[vertexOf[p]];other>=0;other=nextAt[other]){
        if(p===other) continue;
        const q=3*other;
        const agreement=THREE.MathUtils.smoothstep(nx*N[q]+ny*N[q+1]+nz*N[q+2],0.45,0.95)*count;
        x+=U[q]*agreement; y+=U[q+1]*agreement; z+=U[q+2]*agreement;
      }
      const lift=-(nx*x+ny*y+nz*z);
      V[i]=x+nx*lift; V[i+1]=y+ny*lift; V[i+2]=z+nz*lift;
      normalizeAt(V,i);
      if(hold?.[p]){
        for(let j=0;j<3;j++) V[i+j]+=hold[p]*(upright[i+j]-V[i+j])*.5;
        normalizeAt(V,i);
      }
    }
    U.set(V);
  }
  for(let i=0;i<3*n;i+=3){
    V[i]=N[i+1]*U[i+2]-N[i+2]*U[i+1];
    V[i+1]=N[i+2]*U[i]-N[i]*U[i+2];
    V[i+2]=N[i]*U[i+1]-N[i+1]*U[i];
  }
  // 各辺の目標のUV差を積分する。細枝へ移る境界は元の座標に固定する。
  const DU=new Float64Array(n), DV=new Float64Array(n);
  for(let p=0;p<n;p++) for(let k=linkFrom[p];k<linkFrom[p+1];k++){
    const i=3*p, q=3*links[k], s=0.5/tile;
    const x=(P[i]-P[q])*s, y=(P[i+1]-P[q+1])*s, z=(P[i+2]-P[q+2])*s;
    DU[p]+=(x*U[i]+y*U[i+1]+z*U[i+2])+(x*U[q]+y*U[q+1]+z*U[q+2]);
    DV[p]+=(x*V[i]+y*V[i+1]+z*V[i+2])+(x*V[q]+y*V[q+1]+z*V[q+2]);
  }
  // 円筒の縦の切れ目は整数タイルだけ離れたまま移動させる。
  const seams=[];
  for(let p=0;p<n;p++) for(let q=nextAt[p];q>=0;q=nextAt[q]){
    if(sideOf[p]!==sideOf[q] && sideOf[p] && sideOf[q]) continue;
    const d=Math.round(U0[p]-U0[q]);
    if(d && Math.abs(U0[p]-U0[q]-d)<1e-6 && Math.abs(W0[p]-W0[q])<1e-6) seams.push([p,q,d]);
  }
  function alignSeams(){
    for(const [p,q,d] of seams){
      X[p]=(X[p]+X[q]+d)*0.5; X[q]=X[p]-d;
      Y[p]=Y[q]=(Y[p]+Y[q])*0.5;
    }
  }
  for(let pass=0;pass<90;pass++){
    // 股の狭い切り口を無理に一周分まで伸ばさない。
    if(pass===10){
      for(let i=seams.length-1;i>=0;i--){
        const [p,q,d]=seams[i];
        if(Math.hypot(X[p]-X[q]-d,Y[p]-Y[q])>0.16) seams.splice(i,1);
      }
    }
    if(pass>=10) alignSeams();
    for(let p=0;p<n;p++){
      if(!W[p]) continue;
      const from=linkFrom[p], to=linkFrom[p+1], count=to-from;
      let x=DU[p], y=DV[p];
      for(let k=from;k<to;k++){ const q=links[k]; x+=X[q]; y+=Y[q]; }
      const t=W[p]*0.9999;
      X[p]+=1.55*(U0[p]+t*(x/count-U0[p])-X[p]);
      Y[p]+=1.55*(W0[p]+t*(y/count-W0[p])-Y[p]);
    }
  }
  // 実面の二辺の長さの2乗と内積は変わらないので、先に求めておく。
  const metric=new Float64Array(3*faceCount);
  const distanceSq=(p,q)=>{
    const x=P[3*p]-P[3*q], y=P[3*p+1]-P[3*q+1], z=P[3*p+2]-P[3*q+2];
    return x*x+y*y+z*z;
  };
  for(let k=0;k<faceCount;k++){
    const a=corners[3*k], b=corners[3*k+1], c=corners[3*k+2];
    const bb=distanceSq(b,a), cc=distanceSq(c,a);
    metric[3*k]=bb; metric[3*k+1]=cc; metric[3*k+2]=.5*(bb+cc-distanceSq(b,c));
  }
  if(even) evenPatches(X,Y,W,corners,faceCount,metric,tile,alignSeams);
  // マツと桜の地際を先に解き、全体の最初の8回で密度の外れを抑え、最後は反転と潰れだけを直す。固定点は動かさない。
  for(let pass=nearRoots.includes(1) ? -32 : 0;pass<12;pass++){
    alignSeams();
    let changed=false;
    for(let i=0;i<faceCount;i++){
      const nearRoot=nearRoots[i];
      if(pass<0 && !nearRoot) continue;
      const a=corners[3*i], b=corners[3*i+1], c=corners[3*i+2], targetArea=targets[i];
      const root=ofRoot[i], wa=root&&rim[a]?0:W[a], wb=root&&rim[b]?0:W[b], wc=root&&rim[c]?0:W[c];
      let area=(X[b]-X[a])*(Y[c]-Y[a])-(Y[b]-Y[a])*(X[c]-X[a]);
      // 面積が同じでも片軸だけ伸びる場合がある。UV変換の特異値比を
      // 2:1に近づけるように、三角形を共有する頂点へ補正を配分する。
      if(pass<8 && area>0){
        const x=X[b]-X[a], y=Y[b]-Y[a], z=X[c]-X[a], w=Y[c]-Y[a];
        const bb=metric[3*i], cc=metric[3*i+1], bc=metric[3*i+2];
        const k=2.5*targetArea*tile*tile;
        const error=(x*x+y*y)*cc+(z*z+w*w)*bb-2*(x*z+y*w)*bc-k*area;
        if(error>0){
          const ux=2*(x*cc-z*bc)-k*w, uy=2*(y*cc-w*bc)+k*z;
          const vx=2*(z*bb-x*bc)+k*y, vy=2*(w*bb-y*bc)-k*x;
          const norm=wa*((ux+vx)**2+(uy+vy)**2)+wb*(ux*ux+uy*uy)+wc*(vx*vx+vy*vy);
          if(norm>1e-26){
            const scale=.65*error/norm;
            X[a]+=scale*wa*(ux+vx); Y[a]+=scale*wa*(uy+vy);
            X[b]-=scale*wb*ux; Y[b]-=scale*wb*uy;
            X[c]-=scale*wc*vx; Y[c]-=scale*wc*vy;
            changed=true;
            area=(X[b]-X[a])*(Y[c]-Y[a])-(Y[b]-Y[a])*(X[c]-X[a]);
          }
        }
      }
      // 高くした地際では密度の許容幅を狭め、背の伸びが接地線に集中するのを抑える。
      const goal=pass<8 ? THREE.MathUtils.clamp(area,(nearRoot ? .86 : .78)*targetArea,(nearRoot ? 1.18 : 1.3)*targetArea) : Math.max(area,.12*targetArea);
      if(goal===area) continue;
      const ax=Y[b]-Y[c],ay=X[c]-X[b],bx=Y[c]-Y[a],by=X[a]-X[c],cx=Y[a]-Y[b],cy=X[b]-X[a];
      const norm=wa*(ax*ax+ay*ay)+wb*(bx*bx+by*by)+wc*(cx*cx+cy*cy);
      if(norm<1e-14) continue;
      const scale=(goal-area)/norm;
      X[a]+=scale*wa*ax; Y[a]+=scale*wa*ay;
      X[b]+=scale*wb*bx; Y[b]+=scale*wb*by;
      X[c]+=scale*wc*cx; Y[c]+=scale*wc*cy;
      changed=true;
    }
    if(!changed && pass>=0) break;
  }
  // 谷で切り開いた所は、片側の面に自分のUVを持たせる。
  if(cut){
    const own=new Int32Array(lookup.length).fill(-1);
    for(let k=0;k<faceCount;k++){
      if(charts.has(faceIndex[k])) continue;
      const ps=[0,1,2].map(j=>corners[3*k+j]);
      if(ps.some(p=>own[vertexOf[p]]>=0 && own[vertexOf[p]]!==p)) charts.set(faceIndex[k],new Array(6));
      else for(const p of ps) own[vertexOf[p]]=p;
    }
  }
  for(let k=0;k<faceCount;k++){
    const chart=charts.get(faceIndex[k]);
    for(let j=0;j<3;j++){
      const p=corners[3*k+j], to=chart ? 2*j : 2*vertexOf[p];
      (chart||uv)[to]=X[p]; (chart||uv)[to+1]=Y[p];
    }
  }
}

// 向きの場が合わさる谷や股では、樹皮が引き伸ばされたり細かく波打ったりする。伸びの強い面とその周りだけを選び、
// 面ごとに、いまの向きのまま実寸に戻した形を目標にして、頂点をその平均へ寄せる。
function evenPatches(X,Y,W,corners,faceCount,metric,tile,alignSeams){
  const near=new Uint8Array(X.length);
  for(let k=0;k<faceCount;k++){
    const a=corners[3*k], b=corners[3*k+1], c=corners[3*k+2], bb=metric[3*k], cc=metric[3*k+1], bc=metric[3*k+2];
    const x=X[b]-X[a], y=Y[b]-Y[a], z=X[c]-X[a], w=Y[c]-Y[a], size=x*w-y*z, area=Math.sqrt(Math.max(0,bb*cc-bc*bc));
    if(size<=0 || (x*x+y*y)*cc+(z*z+w*w)*bb-2*(x*z+y*w)*bc>2.15*area*size) near[a]=near[b]=near[c]=1;
  }
  for(let ring=2;ring<10;ring++) for(let k=0;k<faceCount;k++){
    const ps=[corners[3*k],corners[3*k+1],corners[3*k+2]];
    if(ps.some(p=>near[p] && near[p]<ring)) for(const p of ps) if(!near[p]) near[p]=ring;
  }
  const faces=[];
  for(let k=0;k<faceCount;k++) if(near[corners[3*k]] || near[corners[3*k+1]] || near[corners[3*k+2]]) faces.push(k);
  if(!faces.length) return;
  const sx=new Float64Array(X.length), sy=sx.slice(), count=sx.slice();
  for(let pass=0;pass<120;pass++){
    sx.fill(0); sy.fill(0); count.fill(0);
    for(const k of faces){
      const a=corners[3*k], b=corners[3*k+1], c=corners[3*k+2], l=Math.sqrt(metric[3*k])/tile;
      if(!(l>1e-7)) continue;
      // 三角形を平面に置いた形（a が原点、b が横軸の上）
      const cx=metric[3*k+2]/(tile*tile*l), cy=Math.sqrt(Math.max(0,metric[3*k+1]/(tile*tile)-cx*cx));
      const mx=(X[a]+X[b]+X[c])/3, my=(Y[a]+Y[b]+Y[c])/3, ox=(l+cx)/3, oy=cy/3;
      // いまの形に最も近い回転
      let p=0,q=0;
      for(const [v,u,w] of [[a,-ox,-oy],[b,l-ox,-oy],[c,cx-ox,cy-oy]]){
        p+=u*(X[v]-mx)+w*(Y[v]-my); q+=u*(Y[v]-my)-w*(X[v]-mx);
      }
      const r=Math.hypot(p,q); if(r<1e-14) continue;
      p/=r; q/=r;
      for(const [v,u,w] of [[a,-ox,-oy],[b,l-ox,-oy],[c,cx-ox,cy-oy]]){
        sx[v]+=mx+p*u-q*w; sy[v]+=my+q*u+p*w; count[v]++;
      }
    }
    for(let v=0;v<X.length;v++) if(near[v] && count[v] && W[v]){
      const t=1.5*Math.min(1,2*W[v])*(near[v]>7 ? .4 : 1);
      X[v]+=t*(sx[v]/count[v]-X[v]); Y[v]+=t*(sy[v]/count[v]-Y[v]);
    }
    alignSeams();
  }
}

// 区画の横のずれを、幹の縦の切れ目の両側で別々に平均した値 means（[合計, 個数] の2つ組）から選ぶ。
// 切れ目の片側に基準の点が無い区画では、反対側の値を一周ぶんずらして使う。どちらにも無ければ null
function sectorShift(means,half,wrap,near){
  if(means?.[half][1]) return means[half][0]/means[half][1];
  const other=means?.[1-half];
  if(!other?.[1]) return null;
  return [-wrap,0,wrap].map(d=>other[0]/other[1]+d).reduce((a,b)=>Math.abs(b-near)<Math.abs(a-near) ? b : a);
}

// 裾の区画ごとに、主根の列を中心にして横へ開いた座標を初期値にする。上の端では元のUVへつなぐ。
// 戻り値は幹の面の点に 1。根の面はUVが別なので触らない。
function unrollFoot(cut,P,corners,isRoot,sideOf,X,tile){
  const n=sideOf.length, group=Int32Array.from({length:n},(_,i)=>i);
  const find=i=>{ while(group[i]!==i) i=group[i]=group[group[i]]; return i; };
  for(let k=0;k<corners.length;k+=3) if(!isRoot[k/3]) for(const j of [1,2]) group[find(corners[k+j])]=find(corners[k]);
  const stem=new Set(), trunk=new Uint8Array(n), sums=new Map();
  for(let p=0;p<n;p++) if(cut.stem(P[3*p],P[3*p+1],P[3*p+2])) stem.add(find(p));
  const half=p=>X[p]<cut.wrap/2 ? 0 : 1;
  const unrolled=p=>cut.spread(sideOf[p],P[3*p],P[3*p+1],P[3*p+2])/tile;
  for(let p=0;p<n;p++){
    if(!stem.has(find(p))) continue;
    trunk[p]=1;
    if(!sideOf[p] || P[3*p+1]<.8*cut.top) continue;
    if(!sums.has(sideOf[p])) sums.set(sideOf[p],[[0,0],[0,0]]);
    const s=sums.get(sideOf[p])[half(p)];
    s[0]+=X[p]-unrolled(p); s[1]++;
  }
  const next=X.slice();
  for(let p=0;p<n;p++){
    if(!trunk[p] || !sideOf[p]) continue;
    const shift=sectorShift(sums.get(sideOf[p]),half(p),cut.wrap,X[p]-unrolled(p));
    if(shift!==null) next[p]=THREE.MathUtils.lerp(unrolled(p)+shift,X[p],THREE.MathUtils.smoothstep(P[3*p+1],.7*cut.top,cut.top));
  }
  X.set(next);
  return trunk;
}

// 主根の付け根で樹皮の帯を途切れさせない。根のUV全体を幹のUVへ平行移動し、付け根の上の縁では幹と同じ値にする。
// 縁の幅の差は、この後の緩和が根に沿ってならす。戻り値は動かした根の面。
function joinRootUV(cut,pos,idx,start,uv,charts,tile){
  const ids=new Map(), group=[], at=[], faces=[];
  const find=i=>{ while(group[i]!==i) i=group[i]=group[group[i]]; return i; };
  const value=(i,j)=>{ const chart=charts.get(i), v=idx[i+j]; return chart ? [chart[2*j],chart[2*j+1]] : [uv[2*v],uv[2*v+1]]; };
  const byVertex=new Map();
  for(let i=start;i<idx.length;i+=3){
    const ps=[0,1,2].map(j=>{
      const v=idx[i+j], [u,w]=value(i,j), key=v+','+u.toFixed(6)+','+w.toFixed(6);
      let p=ids.get(key);
      if(p===undefined){
        ids.set(key,p=group.length); group.push(p); at.push([v,u,w]);
        if(byVertex.has(v)) byVertex.get(v).push(p); else byVertex.set(v,[p]);
      }
      return p;
    });
    group[find(ps[1])]=find(ps[0]); group[find(ps[2])]=find(ps[0]);
    faces.push(ps[0]);
  }
  let stem=-1;
  for(const [v,ps] of byVertex) if(cut.stem(pos[3*v],pos[3*v+1],pos[3*v+2])){ stem=find(ps[0]); break; }
  // 裾の区画を開き直した後（unrollFoot）に、幹のUVが来る横の位置。
  const point=v=>[pos[3*v],pos[3*v+1],pos[3*v+2]], spread=v=>cut.spread(cut.sector(...point(v)),...point(v))/tile;
  const bases=new Map();
  for(const [v,ps] of byVertex) if(pos[3*v+1]>.8*cut.top && pos[3*v+1]<cut.top) for(const p of ps) if(find(p)===stem){
    const k=cut.sector(...point(v)), half=at[p][1]<cut.wrap/2 ? 0 : 1;
    if(!bases.has(k)) bases.set(k,[[0,0],[0,0]]);
    bases.get(k)[half][0]+=at[p][1]-spread(v); bases.get(k)[half][1]++;
  }
  const shared=new Map();
  for(const [v,ps] of byVertex){
    const trunk=ps.find(p=>find(p)===stem);
    if(trunk===undefined || pos[3*v+1]>.5*cut.top) continue;
    for(const p of ps) if(find(p)!==stem){
      const k=find(p);
      if(!shared.has(k)) shared.set(k,[]);
      shared.get(k).push({v,u:at[trunk][1],w:at[trunk][2],du:at[trunk][1]-at[p][1],dw:at[trunk][2]-at[p][2]});
    }
  }
  const moves=new Map(), median=a=>a.sort((x,y)=>x-y)[a.length>>1];
  for(const [k,list] of shared){
    const top=Math.max(...list.map(q=>q.w)), rim=list.filter(q=>q.w>top-.01);
    if(rim.length<3 || top<.1) continue;
    // 幹の縦の切れ目が根の上に来るときは、広い側につなぐ。
    const du=median(rim.map(q=>q.du)), dw=median(rim.map(q=>q.dw)), middle=rim.find(q=>q.du===du);
    const now=middle.u-spread(middle.v), base=sectorShift(bases.get(cut.sector(...point(middle.v))),middle.u<cut.wrap/2 ? 0 : 1,cut.wrap,now);
    const settle=base===null ? 0 : base-now;
    moves.set(k,{du:du+settle,dw,rim:new Map(rim.filter(q=>Math.abs(q.du-du)<.45).map(q=>[q.v,q]))});
  }
  const moved=new Set(), shifted=new Set();
  for(let i=start,n=0;i<idx.length;i+=3,n++){
    const m=moves.get(find(faces[n]));
    if(!m) continue;
    moved.add(i);
    const chart=charts.get(i), edge=[0,1,2].some(j=>m.rim.has(idx[i+j]));
    if(chart || edge){
      const next=[];
      for(let j=0;j<3;j++){
        const v=idx[i+j], q=m.rim.get(v), done=!chart && shifted.has(v), [u,w]=value(i,j);
        next.push(q ? q.u : u+(done ? 0 : m.du), q ? q.w : w+(done ? 0 : m.dw));
      }
      charts.set(i,next);
    }else for(let j=0;j<3;j++){
      const v=idx[i+j];
      if(shifted.has(v)) continue;
      shifted.add(v); uv[2*v]+=m.du; uv[2*v+1]+=m.dw;
    }
  }
  return moved;
}
