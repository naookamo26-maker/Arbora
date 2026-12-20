// 平滑化後の実寸に合わせて樹皮UVを緩和。切れ目の両側を別の点として解く。
function relaxWoodUV(pos,idx,start,uv,charts,weight,tile,rootSoil){
  const vertices=[], lookup=[], faces=[];
  function corner(v,u,w){
    for(let p=lookup[v];p;p=p.next)
      if(Math.abs(p.u-u)<1e-6 && Math.abs(p.w-w)<1e-6) return p;
    const p={v,u,w,x:u,y:w,next:lookup[v],links:[],P:new THREE.Vector3().fromArray(pos,3*v),
      N:new THREE.Vector3(),U:new THREE.Vector3(),V:new THREE.Vector3()};
    vertices.push(p);
    lookup[v]=p;
    return p;
  }
  const A=new THREE.Vector3(),B=A.clone(),N=A.clone(),U=A.clone(),V=A.clone();
  for(let i=start;i<idx.length;i+=3){
    if(!weight[idx[i]]&&!weight[idx[i+1]]&&!weight[idx[i+2]]) continue;
    const chart=charts.get(i), f=[];
    for(let j=0;j<3;j++){
      const v=idx[i+j];
      f.push(corner(v,chart?chart[2*j]:uv[2*v],chart?chart[2*j+1]:uv[2*v+1]));
    }
    const [a,b,c]=f;
    A.subVectors(b.P,a.P); B.subVectors(c.P,a.P);
    N.crossVectors(A,B);
    const area=N.length();
    if(!area) continue;
    N.divideScalar(area);
    // 成長方向を保つ局所回転を、三角形の二辺から求める。
    U.copy(A).multiplyScalar(c.w-a.w).addScaledVector(B,a.w-b.w);
    V.copy(B).multiplyScalar(b.u-a.u).addScaledVector(A,a.u-c.u);
    U.add(V.cross(N)).normalize();
    for(let j=0;j<3;j++){
      const p=f[j];
      p.N.addScaledVector(N,area);
      p.U.addScaledVector(U,area);
      p.links.push(f[(j+1)%3],f[(j+2)%3]);
    }
    const nearRoot=rootSoil && Math.abs(rootSoil.f(a.P.x,a.P.y,a.P.z))<1.5;
    faces.push({i,f,targetArea:area/(tile*tile),nearRoot});
  }
  for(const p of vertices){p.N.normalize();p.U.normalize();}
  // 近傍の向きを接平面に移し、細い三角形の向きのばらつきを抑える。
  for(let pass=0;pass<10;pass++){
    for(const p of vertices){
      p.V.copy(p.U).multiplyScalar(p.links.length*0.5);
      for(const q of p.links) p.V.add(q.U);
      // 同じ位置で分かれたUV同士は面の向きが近いときだけ皮目をそろえる。
      for(let q=lookup[p.v];q;q=q.next){
        if(p===q) continue;
        const agreement=THREE.MathUtils.smoothstep(p.N.dot(q.N),0.45,0.95);
        p.V.addScaledVector(q.U,agreement*p.links.length);
      }
      p.V.addScaledVector(p.N,-p.N.dot(p.V)).normalize();
    }
    for(const p of vertices) p.U.copy(p.V);
  }
  for(const p of vertices) p.V.crossVectors(p.N,p.U);
  // 各辺の目標のUV差を積分する。細枝へ移る境界は元の座標に固定する。
  for(const p of vertices){
    p.du=p.dv=0;
    for(const q of p.links){
      A.subVectors(p.P,q.P).multiplyScalar(0.5/tile);
      p.du+=A.dot(p.U)+A.dot(q.U);
      p.dv+=A.dot(p.V)+A.dot(q.V);
    }
  }
  // 円筒の縦の切れ目は整数タイルだけ離れたまま移動させる。
  const seams=[];
  for(const p of vertices) for(let q=p.next;q;q=q.next){
    const d=Math.round(p.u-q.u);
    if(d && Math.abs(p.u-q.u-d)<1e-6 && Math.abs(p.w-q.w)<1e-6) seams.push([p,q,d]);
  }
  function alignSeams(){
    for(const [p,q,d] of seams){
      p.x=(p.x+q.x+d)*0.5; q.x=p.x-d;
      p.y=q.y=(p.y+q.y)*0.5;
    }
  }
  for(let pass=0;pass<90;pass++){
    // 股の狭い切り口を無理に一周分まで伸ばさない。
    if(pass===10){
      for(let i=seams.length-1;i>=0;i--){
        const [p,q,d]=seams[i];
        if(Math.hypot(p.x-q.x-d,p.y-q.y)>0.16) seams.splice(i,1);
      }
    }
    if(pass>=10) alignSeams();
    for(const p of vertices){
      if(!weight[p.v]) continue;
      let x=p.du,y=p.dv;
      for(const q of p.links){x+=q.x;y+=q.y;}
      const t=weight[p.v]*0.9999;
      p.x+=1.55*(p.u+t*(x/p.links.length-p.u)-p.x);
      p.y+=1.55*(p.w+t*(y/p.links.length-p.w)-p.y);
    }
  }
  // マツの地際を先に解き、全体の最初の8回で密度の外れを抑え、最後は反転と潰れだけを直す。固定点は動かさない。
  const local=rootSoil ? faces.filter(f=>f.nearRoot) : [];
  for(let pass=local.length ? -32 : 0;pass<12;pass++){
    alignSeams();
    let changed=false;
    for(const {f,targetArea,nearRoot} of (pass<0 ? local : faces)){
      const a=f[0],b=f[1],c=f[2];
      let area=(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
      // 面積が同じでも片軸だけ伸びる場合がある。UV変換の特異値比を
      // 2:1に近づけるように、三角形を共有する頂点へ補正を配分する。
      if(pass<8 && area>0){
        const x=b.x-a.x, y=b.y-a.y, z=c.x-a.x, w=c.y-a.y;
        const bb=b.P.distanceToSquared(a.P), cc=c.P.distanceToSquared(a.P);
        const bc=.5*(bb+cc-b.P.distanceToSquared(c.P));
        const k=2.5*targetArea*tile*tile;
        const error=(x*x+y*y)*cc+(z*z+w*w)*bb-2*(x*z+y*w)*bc-k*area;
        if(error>0){
          const ux=2*(x*cc-z*bc)-k*w, uy=2*(y*cc-w*bc)+k*z;
          const vx=2*(z*bb-x*bc)+k*y, vy=2*(w*bb-y*bc)-k*x;
          const wa=weight[a.v]||0,wb=weight[b.v]||0,wc=weight[c.v]||0;
          const norm=wa*((ux+vx)**2+(uy+vy)**2)+wb*(ux*ux+uy*uy)+wc*(vx*vx+vy*vy);
          if(norm>1e-26){
            const scale=.65*error/norm;
            a.x+=scale*wa*(ux+vx);a.y+=scale*wa*(uy+vy);
            b.x-=scale*wb*ux;b.y-=scale*wb*uy;
            c.x-=scale*wc*vx;c.y-=scale*wc*vy;
            changed=true;
            area=(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
          }
        }
      }
      // 高くした地際では密度の許容幅を狭め、背の伸びが接地線に集中するのを抑える。
      const goal=pass<8 ? THREE.MathUtils.clamp(area,(nearRoot ? .86 : .78)*targetArea,(nearRoot ? 1.18 : 1.3)*targetArea) : Math.max(area,.12*targetArea);
      if(goal===area) continue;
      const ax=b.y-c.y,ay=c.x-b.x,bx=c.y-a.y,by=a.x-c.x,cx=a.y-b.y,cy=b.x-a.x;
      const wa=weight[a.v]||0, wb=weight[b.v]||0, wc=weight[c.v]||0;
      const norm=wa*(ax*ax+ay*ay)+wb*(bx*bx+by*by)+wc*(cx*cx+cy*cy);
      if(norm<1e-14) continue;
      const scale=(goal-area)/norm;
      a.x+=scale*wa*ax; a.y+=scale*wa*ay;
      b.x+=scale*wb*bx; b.y+=scale*wb*by;
      c.x+=scale*wc*cx; c.y+=scale*wc*cy;
      changed=true;
    }
    if(!changed && pass>=0) break;
  }
  for(const {i,f} of faces){
    const chart=charts.get(i);
    for(let j=0;j<3;j++){
      const p=f[j],k=chart?2*j:2*p.v;
      (chart||uv)[k]=p.x;(chart||uv)[k+1]=p.y;
    }
  }
}
