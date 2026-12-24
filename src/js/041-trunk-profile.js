// P.trunkProfile：幹のパスの点ごとの [太さの増減%, ねじれ°, 角ばり%]。角ばりは 040 の trunkBend が使う。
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
  // 側枝は分岐からの枝沿い距離で幹の影響を減らす。幹に戻る枝にも再適用しない。
  const travel=new Float64Array(T.n), reach=new Float64Array(T.n);
  const originalRadius=rad.slice();
  rad[0]*=1+profile[0][0]/100;
  const twist=profile.some(([,angle])=>angle!==0);
  if(twist) T.leafYaw=new Float32Array(T.n);
  if(twist && !T.leafRest) saveLeafRest(T);
  for(let i=1;i<T.n;i++){
    const parent=par[i], point=old[i];
    if(reach[parent] || T.cont[parent]!==i){
      reach[i]=reach[parent] || Math.max(.65,originalRadius[parent]*4);
      travel[i]=travel[parent]+point.distanceTo(old[parent]);
    }
    const support=reach[i]?1-THREE.MathUtils.smoothstep(travel[i],0,reach[i]):1;
    let best=Infinity,k=0,u=0;
    for(let j=0;support && j<segments.length;j++){
      const seg=segments[j];
      const t=seg.closestPointToPointParameter(point,true)||0;
      const d=seg.at(t,nearest).distanceTo(point);
      if(d<best){best=d;k=j;u=t;}
    }
    const weight=support*(1-THREE.MathUtils.smoothstep(best,.6,2.2));
    const base=THREE.MathUtils.smoothstep(point.y,collar,collar*2.5);
    const sample=c=>THREE.MathUtils.lerp(profile[k][c],profile[k+1][c],u*u*(3-2*u));
    // 太くする場合、側枝への伝達は半分に抑える。細くする場合は親との径比を保護。
    const change=weight*sample(0)/100;
    const gain=change>0 && reach[i] ? change*.5 : change;
    const ratio=originalRadius[i]/Math.max(originalRadius[parent],1e-6);
    // 幹は、点の所だけを太くも細くもできる
    rad[i]=reach[i] ? Math.min(originalRadius[i]*(1+gain),rad[parent]*Math.max(.96,ratio)) : originalRadius[i]*(1+gain);
    if(!twist) continue;
    axis.copy(axes[k]).lerp(axes[k+1],u).normalize();
    const rot=rotations[parent].clone();
    if(weight && axis.lengthSq()>.5)
      rot.slerp(new THREE.Quaternion().setFromAxisAngle(axis,sample(1)*base*Math.PI/180),weight);
    rotations.push(rot);
    // 親からのベクトルを回すことで節間長を維持。
    // 同じ分岐から出る全ての節間に共通の回転を使い、股の開き角を保つ。
    const outgoing=rotations[parent];
    // Y軸の回転だけを葉に渡し、日照方向に対する傾きは保つ。
    T.leafYaw[i]=2*Math.atan2(outgoing.y,outgoing.w);
    v.subVectors(point,old[parent]).applyQuaternion(outgoing);
    px[i]=px[parent]+v.x; py[i]=py[parent]+v.y; pz[i]=pz[parent]+v.z;
    v.set(dx[i],dy[i],dz[i]).applyQuaternion(outgoing);
    dx[i]=v.x; dy[i]=v.y; dz[i]=v.z;
  }
}
