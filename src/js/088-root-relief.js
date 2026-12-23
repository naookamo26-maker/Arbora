/* ---------- 簡易表示の根元 ----------
   幹の裾と根の盛り上がりを、幹を囲む1枚の面で見せる。本番の面（050〜055）は作るのに数秒かかるので、
   育てた根の点列から、上から見た高さだけを求める。根の筋・太さ・向き・潜る所は本番と同じ点列で決まる。
   面は幹のまわりの RELIEF_SIDES × RELIEF_ROWS の格子で、つなぎ方はいつも同じ（reliefIndex）。
   離れた所の細い根は格子では途切れるので、ROOT_TUBE から先は円柱（rootSegments）で見せ、面の側は細らせて円柱の中へ隠す */
const RELIEF_SIDES=144, RELIEF_ROWS=44, RELIEF_REACH=3.4, ROOT_TUBE=1.5;   // REACH：幹の半径の何倍まで面で見せるか
function reliefIndex(){
  const out=[];
  for(let j=0;j<RELIEF_ROWS-1;j++) for(let i=0;i<RELIEF_SIDES;i++){
    const a=j*RELIEF_SIDES+i, b=j*RELIEF_SIDES+(i+1)%RELIEF_SIDES, c=a+RELIEF_SIDES, d=b+RELIEF_SIDES;
    out.push(a,b,c,b,d,c);
  }
  return out;
}
// 幹から離れた所の根を、節ごとの円柱の行列にする（087 の segmentMatrix）
function rootSegments(roots,R,grow=1){
  const out=[], one=new Float32Array(16);
  let radius2=0;
  for(const {pts,rs} of roots) for(let i=1;i<pts.length;i++){
    // 高さはそのまま（地表に沿ったまま）、幹からの距離と太さだけ伸び縮みさせる
    const a=pts[i-1], b=pts[i], ax=a.x*grow, az=a.z*grow, bx=b.x*grow, bz=b.z*grow, dx=bx-ax, dy=b.y-a.y, dz=bz-az;
    radius2=Math.max(radius2,bx*bx+bz*bz);
    if(dx*dx+dy*dy+dz*dz<1e-10 || Math.hypot(bx,bz)<ROOT_TUBE*R) continue;
    segmentMatrix(one,0,ax,a.y,az,dx,dy,dz,Math.max(rs[i]*grow,.003));
    out.push(...one);
  }
  return { matrices:new Float32Array(out), radius2 };
}
// roots：rootDisplayPaths（087）の点列。grow は、幹の太さに合わせて根を伸び縮みさせる倍率
function rootRelief(t,roots,p,grow=1){
  const R=t.rad[0], S=rootSurface(p), N=RELIEF_SIDES, K=RELIEF_ROWS, soft=.12*R, top=new Float32Array(N*K).fill(-1e3);
  const far=Array.from({length:K},(_,j)=>R*(.9+(RELIEF_REACH-.9)*(j/(K-1))**1.7));
  const row=r=>Math.pow(Math.max(0,(r/R-.9)/(RELIEF_REACH-.9)),1/1.7)*(K-1);
  // 根の1節ごとに、真上から見て根が覆う格子点だけ高さを上げる
  for(const {pts,rs} of roots) for(let k=1;k<pts.length;k++){
    const a=pts[k-1], b=pts[k], ax=a.x*grow, az=a.z*grow, dx=b.x*grow-ax, dz=b.z*grow-az, l2=dx*dx+dz*dz, r0=rs[k-1]*grow, r1=rs[k]*grow, most=Math.max(r0,r1);
    const d0=Math.hypot(ax,az), d1=Math.hypot(ax+dx,az+dz), near=Math.min(d0,d1)-most;
    if(near>far[K-1]) continue;
    const mid=Math.atan2(az+dz/2,ax+dx/2), dist=Math.max(.5*R,Math.min(d0,d1)), wide=Math.min(Math.PI,(most+Math.sqrt(l2)/2)/dist*1.3);
    const j0=Math.max(0,Math.floor(row(near))), j1=Math.min(K-1,Math.ceil(row(Math.max(d0,d1)+most)));
    const i0=Math.floor((mid-wide)/(2*Math.PI)*N), i1=Math.ceil((mid+wide)/(2*Math.PI)*N);
    for(let i=i0;i<=i1;i++){
      const w=2*Math.PI*i/N, c=Math.cos(w), s=Math.sin(w), at=((i%N)+N)%N;
      for(let j=j0;j<=j1;j++){
        const x=far[j]*c-ax, z=far[j]*s-az, u=l2 ? Math.min(1,Math.max(0,(x*dx+z*dz)/l2)) : 0, r=r0+(r1-r0)*u;
        const off=Math.hypot(x-dx*u,z-dz*u);
        const sink=R*.35*Math.max(0,far[j]/R-ROOT_TUBE-.3);
        if(off<r) top[j*N+at]=Math.max(top[j*N+at],a.y+(b.y-a.y)*u+Math.sqrt(r*r-off*off)-sink);
      }
    }
  }
  // 幹の裾。根と、なめらかな最大値で合わせる。面の内側の端は幹の傾きに沿わせる
  let up=0; while(t.cont[up]>=0 && t.py[up]<2.5*R) up=t.cont[up];
  const lean=[t.px[up]/Math.max(R,t.py[up]),t.pz[up]/Math.max(R,t.py[up])], flare=.25+.9*Math.min(1,flareStrength(p)), out=new Float32Array(N*K*3);
  for(let j=0;j<K;j++) for(let i=0;i<N;i++){
    const w=2*Math.PI*i/N, r=far[j], x=r*Math.cos(w), z=r*Math.sin(w), ground=S.height?.(x,z)??0, o=j*N+i;
    const skirt=ground-.04*R+(1+flare)*R*Math.exp(-Math.max(0,r/R-.9)/(.1+.22*flare))-.05*R*Math.min(1,Math.max(0,r/R-1.5)), h=top[o];
    const y=h<-100 ? skirt : Math.max(skirt,h)+soft*.5*Math.exp(-Math.abs(skirt-h)/soft);
    const tilt=Math.max(0,y)*Math.max(0,1-(r/R-.9)/1.2);
    out.set([x+lean[0]*tilt,y,z+lean[1]*tilt],o*3);
  }
  return out;
}
// 面の高さ（造形の点と線を面の上に置く）
function reliefHeight(base,R,x,z){
  const j=Math.min(1,Math.max(0,(Math.hypot(x,z)/R-.9)/(RELIEF_REACH-.9)))**(1/1.7)*(RELIEF_ROWS-1), j0=Math.min(RELIEF_ROWS-2,Math.floor(j));
  const i=(Math.round(Math.atan2(z,x)/(2*Math.PI)*RELIEF_SIDES)+RELIEF_SIDES)%RELIEF_SIDES, at=k=>base[3*(k*RELIEF_SIDES+i)+1];
  return at(j0)+(at(j0+1)-at(j0))*(j-j0);
}
// 造形で主根を動かす間の簡易表示。draft は手直し前の根で、動かすたびに finishRoots からやり直す
function rootDraft(t,p){
  const FL=flareStrength(p)>.01 ? rootBasis(t,p) : null, roots=draftRoots(t,p,FL), T={...t};
  return edits=>{
    const q={...p,rootEdits:edits}, now=finishRoots(T,q,FL,roots.map(r=>({...r,flare:r.flare && {...r.flare},pts:r.pts.map(v=>v.clone()),rs:r.rs.slice(),nrm:r.nrm.slice()})));
    const paths=rootDisplayPaths(now,t.rad[0],rootSurface(q));
    return { base:rootRelief(t,paths,q), segments:rootSegments(paths,t.rad[0]).matrices, mains:T.mainRoots, contacts:T.rootContacts };
  };
}
