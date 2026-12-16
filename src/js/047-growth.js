// 当年の骨格から各主枝の支える枝先数と水平の張り出しを推定する。
// 実際の応力計算ではなく、断面と根張りに共通の方向性を与える造形モデル。
function growthProfile(T,p){
  const R=T.rad[0], point=i=>new THREE.Vector3(T.px[i],T.py[i],T.pz[i]);
  const strength=(p.growthRelief??1)*THREE.MathUtils.smoothstep(p.age,4,42)**0.55;
  const parts=[], bias=new THREE.Vector3();
  if(p.species!=='ケヤキ'||!strength||!(R>0)) return null;
  const count=new Uint32Array(T.n), sx=new Float64Array(T.n), sz=new Float64Array(T.n);
  for(let i=T.n-1;i>=0;i--){
    if(!T.kids[i].length){count[i]=1;sx[i]=T.px[i];sz[i]=T.pz[i];}
    const q=T.par[i];
    if(q>=0){count[q]+=count[i];sx[q]+=sx[i];sz[q]+=sz[i];}
  }
  bias.set(sx[0]/count[0]-T.px[0],0,sz[0]/count[0]-T.pz[0]);
  bias.divideScalar(Math.max(bias.length(),R*3));
  let arc=0;
  for(let i=0;i>=0;i=T.cont[i]){
    const center=point(i);
    if(i) arc+=center.distanceTo(point(T.par[i]));
    for(const j of T.kids[i]){
      if(j===T.cont[i]||T.rad[j]<R*0.16) continue;
      let k=j;
      while(T.cont[k]>=0 && point(k).distanceTo(center)<R*3) k=T.cont[k];
      const d=point(k).sub(center);
      const arm=new THREE.Vector3(sx[j]/count[j]-center.x,0,sz[j]/count[j]-center.z);
      const load=Math.sqrt(count[j]/count[0])*Math.min(1,arm.length()/(R*9));
      d.y=0; d.normalize().lerp(arm.normalize(),0.25).normalize();
      parts.push({arc,angle:Math.atan2(d.z,d.x),power:Math.min(1,T.rad[j]/R+load),r:T.rad[j]});
    }
  }
  function root(angle){
    const x=Math.cos(angle),z=Math.sin(angle);
    let bearing=0,turn=0;
    for(const limb of parts){
      const a=limb.angle-angle;
      const affinity=limb.power*Math.max(0,Math.cos(a))**8;
      bearing+=affinity; turn+=affinity*Math.sin(a);
    }
    const lean=x*bias.x+z*bias.z;
    return {scale:THREE.MathUtils.clamp(1+strength*(0.3*(Math.min(1.6,bearing)-0.5)+0.23*lean),0.65,1.55),
      angle:angle+strength*THREE.MathUtils.clamp(turn*0.42,-0.12,0.12)};
  }
  function section(arc){
    const active=[];
    const u=arc/R;
    // 根張りの上から最初の大きな分岐にかけて、荷重の偏った側を太らせる。
    const axis=Math.atan2(bias.z,bias.x)+0.44*Math.sin(u*0.38+p.seed);
    const lower=THREE.MathUtils.smoothstep(u,0,4)*(1-THREE.MathUtils.smoothstep(u,15,26));
    const swell=0.048*Math.sin(u*0.81+p.seed*1.31)+0.027*Math.cos(u*1.45+p.seed);
    const bend=0.084*Math.sin(u*0.48+p.seed*0.83);
    for(const b of parts){
      const delta=b.arc-arc;
      if(delta< -3*b.r || delta>22*R) continue;
      const phase=b.angle+0.23*Math.sin(delta/(R*3)+b.angle)-0.23*Math.sin(b.angle);
      const k=b.power*(delta<0?Math.exp(delta/b.r):Math.exp(-delta/(8*R)));
      active.push([Math.cos(phase),Math.sin(phase),k]);
    }
    const fall=Math.exp(-Math.max(0,arc)/(8*R)), twist=0.4*Math.sin(arc/(R*3)+p.seed);
    return (nx,nz)=>{
      let ridge=0;
      for(const [x,z,k] of active) ridge+=k*(Math.max(0,x*nx+z*nz)**12-0.075);
      const a=Math.atan2(nz,nx)+twist;
      const th=Math.atan2(nz,nx)-axis;
      const grain=lower*(swell+bend*Math.cos(th)+0.078*Math.cos(2*th)+0.033*Math.cos(5*th+0.25*u));
      return 1+strength*THREE.MathUtils.clamp(grain+0.225*ridge+fall*(0.065*Math.cos(3*a)+0.04*Math.cos(5*a+p.seed)+0.055*(nx*bias.x+nz*bias.z)),-0.14,0.29);
    };
  }
  return {root,section,strength};
}

// 地際の稜線。主根の実際の軌道を半径ごとに追い、幹の側面から
// 根の上面へ変位の向きを回す。細分割後の共有頂点へ一度だけ適用する。
function basalRelief(roots,R,strength){
  const smooth=THREE.MathUtils.smoothstep;
  const paths=roots.filter(rt=>rt.y0).map(rt=>{
    const path=[];
    for(const v of rt.pts){
      const r=Math.hypot(v.x,v.z)/R;
      if(r>0.65 && (!path.length || r>path[path.length-1].r))
        path.push({r,x:v.x/(r*R),z:v.z/(r*R)});
      if(r>6) break;
    }
    return {path,weight:Math.min(1.2,rt.rs[0]/R*1.65)};
  }).filter(o=>o.path.length);
  return function(pos,v){
    const i=v*3, y=pos[i+1]/R;
    if(y< -0.25 || y>9) return false;
    const r=Math.hypot(pos[i],pos[i+2])/R;
    if(r<0.45 || r>6) return false;
    const x=pos[i]/(R*r),z=pos[i+2]/(R*r);
    const turn=0.14*Math.sin(0.73*y)*smooth(y,0,2);
    const c=Math.cos(turn),s=Math.sin(turn);
    let ridge=0;
    for(const {path,weight} of paths){
      let j=0;
      const sample=Math.max(1.55,r);
      while(j+1<path.length && path[j+1].r<sample) j++;
      const a=path[j], b=path[j+1]||a;
      const f=a===b?0:smooth(sample,a.r,b.r);
      const dx=a.x+(b.x-a.x)*f, dz=a.z+(b.z-a.z)*f;
      const dot=x*(dx*c-dz*s)+z*(dx*s+dz*c);
      if(dot<=0) continue;
      const d=(1-dot)*r*r;
      ridge=Math.max(ridge,weight*(0.6*Math.exp(-d*9)+0.4*Math.exp(-d*41)));
    }
    const lift=smooth(r,1.05,2.4);
    const amp=R*strength*(ridge-0.14)*smooth(y,-0.25,0.4)*(1-smooth(y,1,9))*(1-smooth(r,2,6));
    pos[i]+=amp*x*(1-lift);
    pos[i+1]+=amp*lift;
    pos[i+2]+=amp*z*(1-lift);
    return true;
  };
}
