// 各節を近いパス区間へ投影。幹から離れた枝は付け根の回転を引き継ぐ。
function applyTrunkProfile(T,p){
  const profile=p.trunkProfile;
  if(!p.useTrunkCurve || !profile?.some(([r,a])=>r||a)) return;
  const V=THREE.Vector3, path=p.trunkCurve.map(q=>new V(...q));
  const segments=path.slice(1).map((q,i)=>new THREE.Line3(path[i],q));
  const axes=path.map((q,i)=>path[Math.min(path.length-1,i+1)].clone().sub(path[Math.max(0,i-1)]).normalize());
  const rotations=[new THREE.Quaternion()], v=new V(), nearest=new V(), axis=new V();
  const {px,py,pz,rad,par,dx,dy,dz}=T;
  const origin=i=>new V(px[i],py[i],pz[i]);
  const old=Array.from({length:T.n},(_,i)=>origin(i));
  const collar=Math.max(.32,rad[0]*1.65);
  const twist=profile.some(([,angle])=>angle!==0);
  if(twist && !T.leafRest) saveLeafRest(T);
  for(let i=1;i<T.n;i++){
    const parent=par[i], point=old[i];
    let best=Infinity,k=0,u=0;
    for(let j=0;j<segments.length;j++){
      const seg=segments[j];
      const t=seg.closestPointToPointParameter(point,true)||0;
      const d=seg.at(t,nearest).distanceTo(point);
      if(d<best){best=d;k=j;u=t;}
    }
    const weight=1-THREE.MathUtils.smoothstep(best,.6,2.2);
    const base=THREE.MathUtils.smoothstep(point.y,collar,collar*2.5);
    const sample=c=>THREE.MathUtils.lerp(profile[k][c],profile[k+1][c],u*u*(3-2*u))*base;
    rad[i]*=1+weight*sample(0)/100;
    if(!twist) continue;
    axis.copy(axes[k]).lerp(axes[k+1],u).normalize();
    const rot=rotations[parent].clone();
    if(weight && axis.lengthSq()>.5)
      rot.slerp(new THREE.Quaternion().setFromAxisAngle(axis,sample(1)*Math.PI/180),weight);
    rotations.push(rot);
    // 親からのベクトルを回すことで節間長を維持。
    v.subVectors(point,old[parent]).applyQuaternion(rot);
    px[i]=px[parent]+v.x; py[i]=py[parent]+v.y; pz[i]=pz[parent]+v.z;
    v.set(dx[i],dy[i],dz[i]).applyQuaternion(rot);
    dx[i]=v.x; dy[i]=v.y; dz[i]=v.z;
  }
}
