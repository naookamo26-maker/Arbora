// ケヤキの主枝の展開。年ごとの成長履歴を保持し、その年の枝先の分布から
// 骨格の姿勢を求める。手描きの輪郭・幹は指定された形を優先する。
function spreadZelkova(T,p){
  const smooth=THREE.MathUtils.smoothstep;
  const maturity=smooth(p.age,8,38);
  if(!maturity || p.crown || (p.trunkCurve && p.useTrunkCurve)) return;
  const {n,par,kids,px,py,pz,dx,dy,dz,tips}=T;
  const pos=Array.from({length:n},(_,i)=>new THREE.Vector3(px[i],py[i],pz[i]));
  const centers=pos.map((v,i)=>kids[i].length ? new THREE.Vector3() : v.clone());
  // 子孫の枝先を同じ重みで集計し、枝が支える樹冠の中心を求める。
  for(let i=n-1;i>0;i--){
    centers[par[i]].add(centers[i]);
    centers[i].divideScalar(tips[i]);
  }
  // 枝先のうち幹の軸に近い側の1割を境に、中央の空きの大きさを測る。
  const slopes=[];
  for(let i=1;i<n;i++) if(!kids[i].length)
    slopes.push(Math.hypot(px[i],pz[i])/Math.max(1,py[i]-p.sim.forkH));
  slopes.sort((a,b)=>a-b);
  const gap=smooth(slopes[Math.floor(slopes.length*0.1)] ?? 0,0.30,0.58);
  const opening=maturity*(0.45+0.75*p.open)*(1.4-0.8*p.upright);
  const tilt=Array.from({length:n},()=>new THREE.Vector3());
  const edge=new THREE.Vector3(), axis=new THREE.Vector3();
  for(let i=1;i<n;i++){
    const q=par[i];
    edge.subVectors(pos[i],pos[q]);
    const len=edge.length();
    const height=(pos[i].y+pos[q].y)*0.5-p.sim.forkH;
    if(!len || height<=0.6){
      px[i]=px[q]+edge.x; py[i]=py[q]+edge.y; pz[i]=pz[q]+edge.z;
      continue;
    }
    // 内側の主枝ほど早く空間を確保し、横に伸びた部分からは再び上を向く。
    // 樹冠上部の枝群は幹からの仰角に応じて上空の空間を使う。
    // 個々の枝先が急に向きを変えないよう、親から続く傾きに混ぜる。
    const center=centers[i];
    const slope=Math.hypot(center.x,center.z)/Math.max(1,center.y-p.sim.forkH);
    const inner=1-smooth(slope,0.22+0.19*gap,0.80+0.1*gap);
    const arm=centers[i].sub(pos[q]);
    const reach=Math.hypot(arm.x,arm.z);
    const load=smooth(reach,0,4)*smooth(tips[i],2,80);
    const spread=opening*smooth(height,0.6,1.5)*load*(0.48+0.18*p.bend)*(1-smooth(height,1,6));
    axis.set(arm.x,0,arm.z).normalize().multiplyScalar(spread*(1-inner));
    const pull=maturity*inner*smooth(height,1,4)*(0.26+0.35*gap);
    const r=Math.max(1.5,Math.hypot(pos[i].x,pos[i].z));
    axis.x-=pull*pos[i].x/r;
    axis.z-=pull*pos[i].z/r;
    tilt[i].copy(tilt[q]).lerp(axis,
      1-Math.exp(-len/1.15));
    const lift=maturity*0.16*(1-smooth(tips[i],1,22))*smooth(height,0.6,3);
    edge.divideScalar(len).add(tilt[i]);
    edge.y+=lift;
    edge.normalize();
    dx[i]=edge.x; dy[i]=edge.y; dz[i]=edge.z;
    px[i]=px[q]+len*dx[i]; py[i]=py[q]+len*dy[i]; pz[i]=pz[q]+len*dz[i];
  }
}
