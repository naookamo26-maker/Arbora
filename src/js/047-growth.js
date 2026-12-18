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
      let ridge=0, rib=0;
      for(const [x,z,k] of active) ridge+=k*(Math.max(0,x*nx+z*nz)**12-0.075);
      const a=Math.atan2(nz,nx)+twist;
      const th=Math.atan2(nz,nx)-axis;
      const grain=lower*(swell+bend*Math.cos(th)+0.078*Math.cos(2*th)+0.033*Math.cos(5*th+0.25*u));
      return 1+strength*THREE.MathUtils.clamp(grain+0.225*ridge+fall*(0.065*Math.cos(3*a)+0.04*Math.cos(5*a+p.seed)+0.055*(nx*bias.x+nz*bias.z)),-0.14,0.29);
    };
  }
  return {root,section,strength};
}

// 地際の幹を主根ごとの扇形に分配する。根を編集して方角が重なっても
// 円周上の順を守り、隣の根との間に少なくとも一列を残す。
function rootSectors(roots,seg,angle0,R){
  const wrap=x=>((x%seg)+seg)%seg;
  const sectors=roots.filter(r=>r.y0).map(root=>{
    const end=root.pts.length-1;
    let k=1;
    while(k<end && Math.hypot(root.pts[k].x,root.pts[k].z)<2.35*R) k++;
    const p=root.pts[k], angle=Math.atan2(p.z,p.x);
    return {root,k,want:wrap((angle0-angle)*seg/(2*Math.PI))};
  }).sort((a,b)=>a.want-b.want);
  if(!sectors.length) return sectors;
  let gap=-1, start=0;
  for(let i=0;i<sectors.length;i++){
    const d=wrap(sectors[i].want-sectors[(i+sectors.length-1)%sectors.length].want);
    if(d>gap){gap=d; start=i;}
  }
  sectors.push(...sectors.splice(0,start));
  const origin=Math.round(sectors[0].want);
  let next=0;
  sectors.forEach((s,i)=>{
    const target=Math.round(wrap(s.want-sectors[0].want));
    const slot=Math.min(seg-5*(sectors.length-i),Math.max(next,target));
    s.col=wrap(origin+slot);
    next=slot+5;
  });
  return sectors;
}

// 幹の断面に主根の稜を作り、その下端の四辺を主根の第一断面とする。
// 幹の接線が急に変わっても、地際の輪は水平を保って上から順に積む。
function formRootCollar(grid,roots,pos,R,strength){
  const {pts,base,seg}=grid, smooth=THREE.MathUtils.smoothstep;
  const at=(i,j)=>base+i*(seg+1)+(j+seg)%seg;
  // 地下に追加した6段を基準にする。幹の軸が地表を複数回横切る場合もある。
  const top=6, bottom=top-4;
  if(pts.length<=top+1) return;
  const a0=Math.atan2(pos[3*at(top,0)+2],pos[3*at(top,0)]);
  const sectors=rootSectors(roots,seg,a0,R);
  if(!sectors.length) return;
  const end=pts.findIndex(p=>p.y>=4.5*R);
  const head=pts[end];
  const length=head ? Math.hypot(head.x,head.z) : 0;
  const lean=smooth(length/R,.4,3.2);
  for(const s of sectors){
    const rim=[];
    for(let j=0;j<4;j++) rim.push(at(bottom,s.col-2+j));
    for(let i=bottom;i<top;i++) rim.push(at(i,s.col+2));
    for(let j=0;j<4;j++) rim.push(at(top,s.col+2-j));
    for(let i=top;i>bottom;i--) rim.push(at(i,s.col-2));
    // prepare() は根の下面を周方向の原点にする。
    s.ring=rim.slice(2).concat(rim.slice(0,2));
  }
  grid.collar={sectors,top,bottom};
  for(let j=0;j<seg;j++){
    const angle=a0-2*Math.PI*j/seg, x=Math.cos(angle), z=Math.sin(angle);
    const side=lean ? Math.max(0,(x*head.x+z*head.z)/length) : 0;
    for(let i=bottom-1;i<pts.length-1;i++){
      // 地際に集中した断面を、傾斜した幹の軸に沿って配分し直す。
      const t=head && i<=end ? Math.max(0,(i-top)/(end-top)) : 1;
      const h=i<top ? .14*(i-top) : t<1 ? t*head.y/R : pts[i].y/R;
      if(h>=6) break;
      const v=3*at(i,j);
      const d=Math.max(0,h);
      let ridge=0, rib=0;
      for(const {root,col} of sectors){
        const {width,height,weight}=root.flare;
        const diff=Math.abs(j-col), arc=Math.min(diff,seg-diff)*2*Math.PI/seg;
        // 稜は幹の中ほどまで残し、隣の稜との間に元の幹面を残す。
        const spread=.25*width/(1+.055*d);
        const taper=(1-smooth(d,.5,2.8+.58*height))/(1+.21*d);
        ridge=Math.max(ridge,weight*Math.exp(-.5*(arc/spread)**2)*taper);
        // 幹の中心軸が元に戻る高さと、各主根の稜が消える高さを分ける。
        const falloff=1-smooth(d,.9,Math.min(5.9,4.3+.33*height));
        const breadth=Math.max(2*Math.PI/seg,.94*spread);
        rib=Math.max(rib,weight**.65*falloff*Math.exp(-.5*(arc/breadth)**2));
      }
      const fade=1-smooth(d,1.45,5.8);
      const scale=smooth(i,0,bottom+1);
      const radius=scale*(1+strength*(.28/(1+.85*d)));
      const lift=smooth(i,bottom,top)*strength*(.09+.94*ridge)/(1+.23*d);
      // 傾斜の内側を支え、地面へ近づくほど速く裾を広げる。
      const arc=Math.max(0,1-d/5);
      const support=lean*side*side*scale*Math.min(1.49,.45*length/R)*arc*arc;
      // 幹の傾きが戻る高さまで内側の厚みを保ち、裾との間のくびれを抑える。
      const brace=lean*side*side*.49*smooth(d,2,3.65)*(1-smooth(d,3.65,5.6));
      const px=(t<1 ? t*head.x : pts[i].x)+R*(radius*x+(lean?support*head.x/length:0));
      const pz=(t<1 ? t*head.z : pts[i].z)+R*(radius*z+(lean?support*head.z/length:0));
      // 地際の幅を維持し、上部は二重に減衰させず細い稜へ移行する。
      const w=smooth(d,0,1.8);
      const crest=scale*strength*((1-w)*.73*ridge+w*.62*rib);
      pos[v]+=fade*(px-pos[v])+R*(brace+crest)*x;
      pos[v+1]+=fade*(R*(h+lift)-pos[v+1]);
      pos[v+2]+=fade*(pz-pos[v+2])+R*(brace+crest)*z;
    }
  }
  // 広がった裾の内側へ主根が折り返さないよう、出口を背の先に移す。
  for(const s of sectors){
    const v=3*s.ring[8], reach=Math.hypot(pos[v],pos[v+2])+.15*R;
    const path=s.root.pts;
    while(s.k<path.length-1 && Math.hypot(path[s.k].x,path[s.k].z)<reach) s.k++;
  }
}
