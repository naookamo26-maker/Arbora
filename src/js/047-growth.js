// 当年の骨格から各主枝の支える枝先数と水平の張り出しを推定する。
// 実際の応力計算ではなく、断面と根張りに共通の方向性を与える造形モデル。
function growthProfile(T,p){
  const R=T.rad[0], point=i=>new THREE.Vector3(T.px[i],T.py[i],T.pz[i]);
  const strength=THREE.MathUtils.smoothstep(p.age,4,42)**0.55;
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
  return growthFns({parts,bias:{x:bias.x,z:bias.z},strength,R,seed:p.seed});
}
// root と section は列挙しないプロパティにする。木を Worker へ送ると関数は structuredClone で
// 落ちるので、受け側（131-mesh-worker.js）で growthFns を呼び直してデータから作り直す。
function growthFns(g){
  const {parts,bias,strength,R,seed}=g;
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
    const axis=Math.atan2(bias.z,bias.x)+0.44*Math.sin(u*0.38+seed);
    const lower=THREE.MathUtils.smoothstep(u,0,4)*(1-THREE.MathUtils.smoothstep(u,15,26));
    const swell=0.048*Math.sin(u*0.81+seed*1.31)+0.027*Math.cos(u*1.45+seed);
    const bend=0.084*Math.sin(u*0.48+seed*0.83);
    for(const b of parts){
      const delta=b.arc-arc;
      if(delta< -3*b.r || delta>22*R) continue;
      const phase=b.angle+0.23*Math.sin(delta/(R*3)+b.angle)-0.23*Math.sin(b.angle);
      const k=b.power*(delta<0?Math.exp(delta/b.r):Math.exp(-delta/(8*R)));
      active.push([Math.cos(phase),Math.sin(phase),k]);
    }
    const fall=Math.exp(-Math.max(0,arc)/(8*R)), twist=0.4*Math.sin(arc/(R*3)+seed);
    return (nx,nz)=>{
      let ridge=0;
      for(const [x,z,k] of active) ridge+=k*(Math.max(0,x*nx+z*nz)**12-0.075);
      const a=Math.atan2(nz,nx)+twist;
      const th=Math.atan2(nz,nx)-axis;
      const grain=lower*(swell+bend*Math.cos(th)+0.078*Math.cos(2*th)+0.033*Math.cos(5*th+0.25*u));
      return 1+strength*THREE.MathUtils.clamp(grain+0.225*ridge+fall*(0.065*Math.cos(3*a)+0.04*Math.cos(5*a+seed)+0.055*(nx*bias.x+nz*bias.z)),-0.14,0.29);
    };
  }
  return Object.defineProperties(g,{root:{value:root},section:{value:section}});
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

// 列は数が限られ、主根が多いと付け根が等間隔に固定される。根の伸びる向きとずれると、根が出た直後に折れて稜線が途切れるので、
// 主根の列を根の向きへ回す角度を返す（間の列は比例で分ける）。混み合う所では、隣の根と等間隔の6割までしか近づけない。
function spreadColumns(sectors,seg){
  const TAU=2*Math.PI, n=sectors.length, turned=new Float64Array(seg);
  const col=sectors.map(s=>(s.col-sectors[0].col+seg)%seg*TAU/seg);
  const goal=sectors.map((s,i)=>{
    const miss=(s.want-sectors[0].col)*TAU/seg-col[i], d=miss-TAU*Math.round(miss/TAU);
    return col[i]+d*THREE.MathUtils.smoothstep(Math.abs(d),.07,.16);   // 数度のずれは根の曲がりに紛れるので、列は動かさない
  });
  const least=.6*TAU/Math.max(n,6);
  for(let pass=0;pass<80;pass++) for(let i=0;i<n;i++){
    const j=(i+1)%n, short=least-(goal[j]+(j ? 0 : TAU)-goal[i]);
    if(n>1 && short>0){ goal[i]-=short/2; goal[j]+=short/2; }
  }
  for(let i=0;i<n;i++){
    const next=i+1<n ? col[i+1] : TAU, a=goal[i]-col[i], b=i+1<n ? goal[i+1]-next : goal[0];
    for(let k=Math.round(col[i]*seg/TAU);k<Math.round(next*seg/TAU);k++)
      turned[(sectors[0].col+k)%seg]=THREE.MathUtils.lerp(a,b,(k*TAU/seg-col[i])/(next-col[i]));
  }
  return turned;
}

// 付け根の余裕と樹齢に応じて裾を太らせ、上部は緩く絞る。
function pineStemScale(distance,length,relativeRadius,maturity,room){
  const smooth=THREE.MathUtils.smoothstep;
  const t=distance/Math.max(.001,length);
  const base=.30*room*(1-smooth(t,0,.32))**2;
  const crown=.10*smooth(t,.16,.55)*smooth(relativeRadius,.045,.24);
  return 1+maturity*(base-crown);
}

// 幹の断面に主根の稜を作り、その下端の四辺を主根の第一断面とする。
// 幹の接線が急に変わっても、地際の輪は水平を保って上から順に積む。
function formRootCollar(grid,roots,pos,R,strength,load){
  const {pts,base,seg}=grid, smooth=THREE.MathUtils.smoothstep;
  const at=(i,j)=>base+i*(seg+1)+(j+seg)%seg;
  // 地下に追加した6段を基準にする。幹の軸が地表を複数回横切る場合もある。
  const top=6, bottom=top-4;
  if(pts.length<=top+1) return;
  const a0=Math.atan2(pos[3*at(top,0)+2],pos[3*at(top,0)]);
  const sectors=rootSectors(roots,seg,a0,R);
  if(!sectors.length) return;
  const end=grid.rise.findIndex(h=>h>=4.5*R);   // 高さではなく、幹に沿った隔たり（050 の riseOf）で測る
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
  const turned=spreadColumns(sectors,seg);
  // サクラは主根の出口径と荷重に応じて下幹の丸い肩を作る。
  const cherry=(grid.cherryShoulder||0)*smooth(R,.08,.26)*strength;
  if(cherry) for(const s of sectors){
    const size=smooth(s.root.rs[s.k]/R,.18,.68);
    s.shoulder={power:.55+.3*size+.25*s.root.load,width:.235+.085*size};
  }
  const cedar=(grid.cedarFoot||0)*smooth(R,.08,.24);
  // 断面を水平へ寄せるのは、幹が立っている所だけ。横へ寝た所まで寄せると、幹がつぶれる
  const upright=pts.map((p,i)=>{
    let a=i, b=i;
    while(a>top && p.distanceTo(pts[a])<R) a--;
    while(b<pts.length-1 && p.distanceTo(pts[b])<R) b++;
    return Math.max(smooth((pts[b].y-pts[a].y)/(pts[b].distanceTo(pts[a]) || 1),.1,.6),1-smooth(grid.rise[i]/R,1,3));
  });
  for(let j=0;j<seg;j++){
    for(let i=bottom-1;i<pts.length-1;i++){
      // 地際に集中した断面を、傾斜した幹の軸に沿って配分し直す。
      const t=head && i<=end ? Math.max(0,(i-top)/(end-top)) : 1;
      const h=i<top ? .14*(i-top) : t<1 ? t*head.y/R : pts[i].y/R;
      const d=i<top ? 0 : (t<1 ? t*grid.rise[end] : grid.rise[i])/R;
      if(d>=6) break;
      const v=3*at(i,j);
      // 地際では、主根の列をその根が伸びる向きへ寄せる。上では等間隔に戻す。
      const swing=1-smooth(d,.6,4), direction=k=>a0-2*Math.PI*k/seg-swing*turned[k];
      const angle=direction(j), x=Math.cos(angle), z=Math.sin(angle);
      const side=lean ? Math.max(0,(x*head.x+z*head.z)/length) : 0;
      let ridge=0, rib=0, rising=0, shoulder=0;
      for(const {root,col,shoulder:round} of sectors){
        const {width,height,weight,cover=0}=root.flare;
        const arc=Math.abs(angle-direction(col)-2*Math.PI*Math.round((angle-direction(col))/(2*Math.PI)));
        // 裾で稜を広げ、隣の稜との間に深い谷を作らない。
        // 早く潜る側では裾を共有し、露出側は地際だけ稜を分ける。
        const foot=1-smooth(d,.15,1.65);
        const spread=.31*width*(1+foot*(.43*cover-.09*smooth(R,.085,.29)))/(1+.06*d);
        const taper=(1-smooth(d,.5,1.6+.28*height))/(1+.21*d);
        ridge=Math.max(ridge,weight*(1-.22*cover*foot)*Math.exp(-.5*(arc/spread)**2)*taper);
        // 幹の中心軸が元に戻る高さと、各主根の稜が消える高さを分ける。
        const falloff=1-smooth(d,.55,1.85+.27*height);
        const breadth=Math.max(2*Math.PI/seg,.94*spread);
        rib=Math.max(rib,weight**.65*falloff*Math.exp(-.5*(arc/breadth)**2));
        // 根の間は滑らかな谷にし、隣り合う太い根の高さを重ねすぎない。
        if(round){
          const span=round.width+.055*smooth(d,.3,3);
          const end=3.25+.24*height;
          const flow=round.power*(1-smooth(d,.85,end))*Math.exp(-.5*(arc/span)**2);
          shoulder+=flow**3;
        }
        // マツは支持根ごとに幅・到達高を変え、荷重側の稜を幹の曲がりまで残す。
        // 出口の輪と谷底は動かさない。
        if(grid.pineSupport){
          const tail=smooth(d,.35,1.65)*(1-smooth(d,1.65,Math.min(5.8,3+.58*height)));
          rising=Math.max(rising,weight*tail*Math.exp(-.5*(arc/(.82*breadth))**2));
        }
      }
      // スギの裾は根ごとの稜が低く、全周がなだらかに広がって土に入る（写真）。
      ridge*=1-.45*cedar; rib*=1-.45*cedar;
      const fade=(1-smooth(d,1.45,5.8))*upright[i];
      const scale=smooth(i,0,bottom+1);
      const extra=(grid.pineMaturity||0)*(.32-.22*smooth(d,0,5))+cedar*.78*Math.exp(-d/.75);
      const radius=scale*(1+extra+.16*(load?.support(x,z)??0)+strength*(.28/(1+.85*d)));
      const lift=smooth(i,bottom,top)*strength*(.09+.64*ridge)/(1+.23*d);
      // 傾斜の内側を支え、地面へ近づくほど速く裾を広げる。
      const arc=Math.max(0,1-d/5);
      const support=lean*side*side*scale*Math.min(1.49,.45*length/R)*arc*arc;
      // 幹の傾きが戻る高さまで内側の厚みを保ち、裾との間のくびれを抑える。
      const brace=lean*side*side*.49*smooth(d,2,3.65)*(1-smooth(d,3.65,5.6));
      const px=(t<1 ? t*head.x : pts[i].x)+R*(radius*x+(lean?support*head.x/length:0));
      const pz=(t<1 ? t*head.z : pts[i].z)+R*(radius*z+(lean?support*head.z/length:0));
      // 主根の出口から浅い稜へ移行し、幹の裾の広がりは別に保つ。
      const w=smooth(d,0,1.8);
      const extension=rising ? grid.pineSupport*rising*(.21+.12*(load?.support(x,z)??0)) : 0;
      // 肩は地際の輪まで続けて太らせる。輪の上だけを太らせると、幹が根の上に棚のように張り出す。傾いた幹の内側は控える。
      const swell=shoulder ? cherry*scale*(.8+.2*smooth(d,0,1.05))*(1-.35*lean*side)*(.055*fade+.34*Math.cbrt(shoulder)) : 0;
      const crest=scale*strength*((1-w)*.52*ridge+w*.19*rib+extension)+swell;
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

// 主根が幹から出る位置の方位
function ringAngle(g,pos){
  const sum=k=>g.ring.reduce((a,v)=>a+pos[3*v+k],0);
  return Math.atan2(sum(2),sum(0));
}

// 桜・松・ケヤキ・スギの成木：主根の背を細い筋として幹の上まで延ばし、筋の間を谷にする。
// 接合部を平滑化した後の頂点に使う。筋は根の向きから立ち上がり、広く空いた所には短い筋を足す。
function fluteTrunk(trunk,grids,pos,vertices){
  const R=trunk.rs[0], smooth=THREE.MathUtils.smoothstep, TAU=2*Math.PI;
  // 松は樹皮が厚いぶん谷を浅く、筋を広くとる。板の割れより大きな、根から続く起伏だけを受け持つ。
  const pine=trunk.barkName==='matsu';
  const strength=(pine ? .62*(trunk.pineSupport||0) : trunk.flute||0)*(trunk.barkName==='momiji' ? smooth(R,.04,.12) : smooth(R,.1,.26));   // モミジは成木でも幹が細い
  if(!strength) return null;
  const wrap=a=>a-TAU*Math.round(a/TAU);
  // 同じ木では常に同じ揺れになるよう、根の向きから値を作る。
  const vary=a=>.5+.5*Math.sin(a*7.31+R*41);
  const ribs=[];
  for(const g of grids) if(g.ring){
    let k=1;
    while(k<g.last && Math.hypot(g.pts[k].x,g.pts[k].z)<1.9*R) k++;
    // 筋の下端は、根の先の向きではなく幹から出る位置に合わせる。ずれると、谷が根の付け根を押しつぶす
    const a=ringAngle(g,pos), size=smooth(g.rs[k]/R,.12,.5);
    ribs.push({a,power:.72+.28*size,width:(pine ? .25 : .19)+.09*size,top:(pine ? 3.2 : 4)+2.6*vary(a)+size});
  }
  if(ribs.length<3) return null;
  ribs.sort((p,q)=>p.a-q.a);
  for(let i=0,n=ribs.length;i<n;i++){
    const from=ribs[i].a, gap=(ribs[(i+1)%n].a-from+TAU)%TAU, extra=Math.min(2,Math.floor(gap/(pine ? .98 : .78))-1);
    for(let k=1;k<=extra;k++){
      const a=from+gap*(k+.24*(vary(from+k)-.5))/(extra+1);
      ribs.push({a:wrap(a),power:.5+.25*vary(a),width:.16,top:2.3+1.8*vary(a+1)});
    }
  }
  // 寝た幹では、下り始める手前まで
  const axis=trunk.pts.filter((q,i,a)=>q.y>=0 && trunk.rise[i]<10*R && !a.some((o,k)=>k<i && o.y>q.y+.02*R));
  if(axis.length<2) return null;
  const center=y=>{
    let i=1;
    while(i<axis.length-1 && axis[i].y<y) i++;
    const a=axis[i-1], b=axis[i], t=THREE.MathUtils.clamp((y-a.y)/Math.max(1e-6,b.y-a.y),0,1);
    return [a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t];
  };
  // 松は最初の太い枝の股に届く前に谷を消す。股の向かい合う面を引き寄せると突き抜けるため。
  let fork=Infinity;
  if(pine) for(const g of grids) if(!g.root && g.origin && !g.parentLimb && g.radius>=.2*R) fork=Math.min(fork,g.origin.y);
  const moved=new Map();
  for(const v of vertices){
    const y=pos[3*v+1], h=y/R;
    if(h<=.02 || h>=7.6) continue;
    const [cx,cz]=center(y), x=pos[3*v]-cx, z=pos[3*v+2]-cz, d=Math.hypot(x,z);
    const near=(1-smooth(d/R,1.7,2.4))*(fork<Infinity ? 1-smooth(y,.5*fork,.92*fork) : 1);
    if(!near || d<.3*R) continue;
    const angle=Math.atan2(z,x);
    let crest=0;
    for(const {a,power,width,top} of ribs){
      // 筋は上へ行くほど細く、ゆるく曲がりながら消える。
      const bend=.07*h*Math.sin(5*a+R*17)+.05*Math.sin(1.7*h+9*a);
      const arc=Math.abs(wrap(angle-a-bend));
      if(arc>1.2) continue;
      const w=width*(1+.1*h), fade=1-smooth(h,.35*top,top);
      crest=Math.max(crest,power*fade*Math.exp(-.5*(arc/w)**2));
    }
    // 谷は根元で最も深く、筋の消える高さで元の断面へ戻る。
    // スギは裾の広がりが消える前に谷も浅くし、裾のすぐ上が幹より細くくびれるのを防ぐ。
    const reach=smooth(h,.02,.38)*(trunk.cedarFoot ? (1-.82*smooth(h,1.5,3.3))*(1-smooth(h,3,5.4)) :
      (1-.55*smooth(h,1.7,3.4))*(1-smooth(h,3.6,7.6)));
    const depth=(trunk.cedarFoot ? .3 : .54)*reach*(1-crest)**1.35-.13*reach*crest;
    const shift=-strength*near*depth*Math.min(d,1.6*R);
    if(Math.abs(shift)<1e-5) continue;
    pos[3*v]+=x/d*shift; pos[3*v+2]+=z/d*shift;
    moved.set(v,Math.min(1,reach*near*strength*2));
  }
  return moved;
}

// 広がった裾のUVは、一枚のまま開くと円錐の展開と同じで、樹皮の割れ目が端ほど横へ流れ、根の背でぶつかってねじれて見える。
// 主根の間の谷で縦に切り開き、どの面でも割れ目を幹の軸に沿わせる（054）。切れ目は苔の集まる谷に隠れる。
// 幹が傾いたり曲がったりした木でも効くように、角度と距離は、その高さの幹の軸から測る。
function rootFlareCuts(trunk,grids,pos){
  const R=trunk.rs[0], TAU=2*Math.PI, angles=[], smooth=THREE.MathUtils.smoothstep;
  // 根の先の向きではなく、幹から出る位置で測る。根が混み合うと、付け根は隣とずらして並ぶ
  for(const g of grids) if(g.ring) angles.push(ringAngle(g,pos));
  if(angles.length<3) return null;
  const top=4.4*R, path=trunk.pts.filter(q=>q.y>=0), line=[];
  if(path.length<2) return null;
  // 地面から裾の上までの幹の軸。0.1R ごとに、前後をならした位置と向きを持つ
  const at=y=>{
    let i=1;
    while(i<path.length-1 && path[i].y<y) i++;
    const a=path[i-1], b=path[i];
    return a.clone().lerp(b,THREE.MathUtils.clamp((y-a.y)/Math.max(1e-6,b.y-a.y),0,1));
  };
  for(let k=0;k<=80;k++){
    const y=.1*R*k, center=new THREE.Vector3();
    for(let q=-2;q<=2;q++) center.addScaledVector(at(Math.max(0,y+.35*R*q)),.2);
    const low=at(Math.max(0,y-.9*R)), axis=at(y+.9*R).sub(low).normalize();
    // 地際の裾は、傾いた幹でもまっすぐ土へ下りる
    line.push({center,axis:axis.lerp(new THREE.Vector3(0,1,0),1-smooth(y,.4*R,1.8*R)).normalize()});
  }
  const row=y=>line[THREE.MathUtils.clamp(Math.round(y/(.1*R)),0,80)];
  const from=(x,y,z)=>{ const {center}=row(y); return [x-center.x,z-center.z]; };
  angles.sort((a,b)=>a-b);
  const valleys=angles.map((a,i)=>{ const next=i+1<angles.length ? angles[i+1] : angles[0]+TAU; return (a+next)/2; });
  const radius=(x,y,z)=>Math.hypot(...from(x,y,z));
  return {
    top, wrap:trunk.wrap,
    // 幹の面か（主根と枝を除く）
    stem:(x,y,z)=>y>top && y<1.4*top && radius(x,y,z)<1.5*R,
    // 最後の谷は一周を越えることがあるので、最初の谷からの角度で数える。
    sector(x,y,z){
      const [dx,dz]=from(x,y,z), a=(Math.atan2(dz,dx)-valleys[0]+2*TAU)%TAU;
      return valleys.reduce((k,v,i)=>a>=v-valleys[0] ? i+1 : k,1);
    },
    // 区画の中央（主根の向き）から横へ測った長さ。UVの横と同じ向きを正とする
    spread(k,x,y,z){
      const [dx,dz]=from(x,y,z), a=Math.atan2(dz,dx)-angles[k%angles.length];
      return (TAU*Math.round(a/TAU)-a)*Math.hypot(dx,dz);
    },
    // 幹の周方向（軸と、軸からの向きに直交する）
    around(x,y,z,to){ const [dx,dz]=from(x,y,z); return to.set(dx,0,dz).cross(row(y).axis); },
    open:(x,y,z)=>y<top && radius(x,y,z)<3.6*R,
    follow:(x,y,z)=>(1-smooth(y,top,7*R))*(1-smooth(radius(x,y,z),2.8*R,3.6*R)),
  };
}

// 編集後の骨格から木部と葉群の水平一次モーメントを集計する。
// 木部は円錐台、葉群は折損していない枝先に分配する造形用の近似。
// 葉の表示・非表示や描画用の間引きでは幹を変えない。
function crownLoad(T,p){
  const {n,px,py,pz,rad,par,kids,cont}=T, R=rad[0], smooth=THREE.MathUtils.smoothstep;
  const maturity=smooth(p.age,5,44)*(T.growth?.strength ? .5 : 1);
  if(!maturity || !(R>0)) return null;
  const mass=new Float64Array(n), mx=new Float64Array(n), mz=new Float64Array(n);
  const length=i=>Math.hypot(px[i]-px[par[i]],py[i]-py[par[i]],pz[i]-pz[par[i]]);
  const live=i=>!kids[i].length && !T.broken?.has(i) && !T.deadWood?.has(i);
  let wood=0,tips=0;
  for(let i=1;i<n;i++){
    const q=par[i], a=rad[q], b=rad[i];
    // 横枝の始点には太い親の半径をそのまま使わない。
    const r=cont[q]===i ? a : b;
    mass[i]=length(i)*(r*r+r*b+b*b)/3;
    mx[i]=mass[i]*(px[q]+px[i])*.5; mz[i]=mass[i]*(pz[q]+pz[i])*.5;
    wood+=mass[i];
    if(live(i)) tips++;
  }
  if(!wood) return null;
  const leaf=wood*.22*(p.leafAmount??1)/Math.max(1,tips);
  for(let i=n-1;i>0;i--){
    const q=par[i], foliage=live(i)?leaf:0;
    mass[i]+=foliage;
    mx[i]+=foliage*px[i]; mz[i]+=foliage*pz[i];
    mass[q]+=mass[i]; mx[q]+=mx[i]; mz[q]+=mz[i];
  }
  const sections=[];
  let s=0;
  for(let i=0;i>=0;i=cont[i]){
    if(i) s+=length(i);
    const x=mx[i]-px[i]*mass[i], z=mz[i]-pz[i]*mass[i];
    const moment=Math.hypot(x,z);
    const scale=maturity*smooth(rad[i]/R,.16,.6)/Math.hypot(moment,4*R*wood);
    sections.push({s,x:x*scale,z:z*scale});
    if(rad[i]<.16*R) break;
  }
  // 枝股の上下で急に断面が変わらないよう、幹に沿った距離で補間。
  function at(arc){
    let x=0,z=0,total=0;
    for(const row of sections){
      const w=1/(1+((row.s-arc)/(2*R))**2)**2;
      x+=row.x*w; z+=row.z*w; total+=w;
    }
    return {x:x/total,z:z/total};
  }
  const base=at(0);
  function support(x,z){
    return Math.max(0,(base.x*x+base.z*z)/(Math.hypot(x,z)||1));
  }
  return {at,support};
}
