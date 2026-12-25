/* ---------- 枝の節：面 ----------
   037-knots が決めた場所の面を細かく分け、ふくらみと跡の形に押し出す */
// 細い枝の節は、離れて見ると枝のふくらみだけが見える。跡の細部は太さ KNOT_FINE より太い枝にだけ作る
const KNOT_FINE=.034;
// 節の高さ（m）。u：跡の中心から枝の周りに沿った距離、v：枝に沿った距離
function knotOutline(k,u,v){
  const {limb:b,wide:a,turn}=k;
  // 跡の輪郭をゆがめる。左右も上下もそろった目の形は、作り物に見える
  const y=v/(1.05*b)-.10*Math.sin(turn+2*u/a), x=u/a+.18*y*Math.cos(turn), angle=Math.atan2(y,x);
  const t=Math.hypot(x,y)*(1+.10*Math.sin(2*angle+turn)+.06*Math.sin(3*angle+2.3*turn));
  return {x,y,t,angle};
}
function knotHeight(k,look,u,v){
  const {limb:b,closed,amount,R,turn,share}=k, bell=x=>Math.exp(-x*x), {x,y,t,angle}=knotOutline(k,u,v);
  let h=share*R*look.swell*bell(v/(1.5*R+b))*(.62+.38*Math.cos(u/R))*Math.min(1,b/(.22*R));
  if(t<4) h+=b*look.mound*bell(t/1.75);
  if(t<2.4 && R>KNOT_FINE){
    h+=b*look.lip*(1+.45*Math.sin(angle+3*turn))*bell((t-1)/.52);
    // 新しい跡は丸くくぼみ、巻き込みが進むと浅い横長のくぼみになる
    const edge=1-THREE.MathUtils.smoothstep(t,.15,.95);
    h-=b*look.pit*edge*THREE.MathUtils.lerp(1,.5*bell(y/.6),closed);
  }
  if(look.brow && R>KNOT_FINE){
    const s=Math.abs(x);
    if(s<2.6) h-=b*look.brow*bell((y-1.75+.62*s)/.24)*(1-THREE.MathUtils.smoothstep(s,1.4,2.6));
  }
  return amount*h;
}
// 跡の暗さ（0〜1）。くぼみの底には光が届かず、縁の外側の巻き込みの線には汚れがたまる
function knotShade(k,u,v){
  if(k.R<=KNOT_FINE) return 0;
  const {t,angle,y}=knotOutline(k,u,v), bell=x=>Math.exp(-x*x), smooth=THREE.MathUtils.smoothstep;
  const pit=(1-smooth(t,.1,.85))*THREE.MathUtils.lerp(1,bell(y/.45),k.closed), rim=bell((t-1.75)/.28)*(.65+.35*Math.sin(angle+k.turn));
  return Math.min(1,k.amount)*Math.min(1,pit+.3*rim);
}

// 節の周りだけ面を細かく分けてから押し出す。pos などは buildBranches の並び。stats は trunkJunctions の結果、shade は頂点ごとの跡の暗さ
function formKnots(T,p,pos,nor,idx,channels,stats,shade){
  const knots=T.knots, look=KNOT_LOOK[p.species];
  if(!knots?.length) return;
  const CELL=.25, cellOf=v=>Math.floor(v/CELL), cells=new Map(), smooth=THREE.MathUtils.smoothstep;
  const key=(x,y,z)=>((x+2048)*4096+(y+512))*4096+z+2048;
  knots.forEach((k,n)=>{
    k.reach=Math.max(2.6*k.wide,3.2*k.limb,3*k.R+2*k.limb);
    const c=k.at=k.center.map((v,j)=>v+k.out[j]*k.R);
    const [a,b]=[-1,1].map(s=>c.map(v=>cellOf(v+s*k.reach)));
    for(let x=a[0];x<=b[0];x++) for(let y=a[1];y<=b[1];y++) for(let z=a[2];z<=b[2];z++){
      const id=key(x,y,z); if(!cells.has(id)) cells.set(id,[]); cells.get(id).push(n);
    }
    k.far=(2.2*k.R+k.limb)**2+(1.7*k.R)**2+k.R**2;
    k.side=[k.axis[1]*k.out[2]-k.axis[2]*k.out[1],k.axis[2]*k.out[0]-k.axis[0]*k.out[2],k.axis[0]*k.out[1]-k.axis[1]*k.out[0]];
  });
  // 面ごとに、届く節を調べる
  const near=new Map(), low=[0,0,0], high=[0,0,0];
  for(let i=0;i<idx.length;i+=3){
    for(let j=0;j<3;j++){
      const a=pos[3*idx[i]+j], b=pos[3*idx[i+1]+j], c=pos[3*idx[i+2]+j];
      low[j]=cellOf(Math.min(a,b,c)); high[j]=cellOf(Math.max(a,b,c));
    }
    let found;
    // 面を囲む箱が、節の届く球に触れるときだけ残す
    const touches=k=>{
      let d=0;
      for(let j=0;j<3;j++){
        const a=pos[3*idx[i]+j], b=pos[3*idx[i+1]+j], c=pos[3*idx[i+2]+j], q=k.at[j], o=Math.max(Math.min(a,b,c)-q,q-Math.max(a,b,c),0);
        d+=o*o;
      }
      return d<k.reach*k.reach;
    };
    for(let x=low[0];x<=high[0];x++) for(let y=low[1];y<=high[1];y++) for(let z=low[2];z<=high[2];z++){
      const list=cells.get(key(x,y,z));
      if(list) for(const n of list) if(!found?.includes(n) && touches(knots[n])) (found??=[]).push(n);
    }
    if(found) near.set(i,found);
  }
  // 節から見た点の位置：枝の周りの距離 u、枝に沿った距離 v、枝の芯からの距離 rho
  function local(k,x,y,z){
    const dx=x-k.center[0], dy=y-k.center[1], dz=z-k.center[2];
    const v=dx*k.axis[0]+dy*k.axis[1]+dz*k.axis[2], o=dx*k.out[0]+dy*k.out[1]+dz*k.out[2], s=dx*k.side[0]+dy*k.side[1]+dz*k.side[2];
    return {v,rho:Math.hypot(o,s),u:k.R*Math.atan2(s,o),o,s};
  }
  // その場所で欲しい辺の長さ。跡の上は細かく、離れるほど粗く
  function wanted(k,q){
    const t=Math.hypot(q.u/k.wide,q.v/k.limb), fine=k.R>KNOT_FINE ? Math.max(.006,(k.R>.07 ? .26 : .34)*k.limb) : 1.1*k.R;
    if(Math.abs(q.v)>2.2*k.R+k.limb || q.rho>1.7*k.R || q.rho<.4*k.R) return Infinity;
    return THREE.MathUtils.lerp(fine,Math.max(fine,1.2*k.R),smooth(t,1.1,2.1));
  }
  // 分けた辺は両側の面で同じ点を使う。辺を分けるかどうかは辺だけで決まるので、すき間は開かない
  const mid=new Map();
  function middle(a,b,list){
    const lo=Math.min(a,b), hi=Math.max(a,b), id=lo*0x4000000+hi, known=mid.get(id);
    if(known!==undefined) return known;
    const ax=pos[3*lo], ay=pos[3*lo+1], az=pos[3*lo+2], dx=pos[3*hi]-ax, dy=pos[3*hi+1]-ay, dz=pos[3*hi+2]-az, L=Math.hypot(dx,dy,dz);
    let v=-1;
    if(L>.005) for(const n of list){
      // 節にいちばん近い所で比べる。長い辺の途中に節があっても見落とさない
      const k=knots[n], c=k.at, t=Math.min(1,Math.max(0,((c[0]-ax)*dx+(c[1]-ay)*dy+(c[2]-az)*dz)/(L*L)));
      const x=ax+t*dx, y=ay+t*dy, z=az+t*dz;
      if((x-c[0])**2+(y-c[1])**2+(z-c[2])**2>k.far || L<=1.6*wanted(k,local(k,x,y,z))) continue;
      v=pos.length/3;
      woodMidpoint(lo,hi,pos,nor,channels);
      // 角ばった筒の面の上に点を足すと、平らな面が残る。両端の法線から丸みを補う
      let e1=0, e2=0, l=0;
      for(let j=0;j<3;j++){ e1+=(pos[3*lo+j]-pos[3*v+j])*nor[3*lo+j]; e2+=(pos[3*hi+j]-pos[3*v+j])*nor[3*hi+j]; l+=(nor[3*lo+j]+nor[3*hi+j])**2; }
      const limit=.12*L; e1=Math.min(limit,Math.max(-limit,e1)); e2=Math.min(limit,Math.max(-limit,e2)); l=Math.sqrt(l);
      for(let j=0;j<3;j++){
        const n1=nor[3*lo+j], n2=nor[3*hi+j];
        pos[3*v+j]+=.25*(e1*n1+e2*n2);
        nor[3*v+j]=l>1e-6 ? (n1+n2)/l : n1;
      }
      break;
    }
    mid.set(id,v);
    return v;
  }
  // 節に届く面だけを取り出して分ける。どの辺も分かれなくなった面から done へ移す。
  // 節の届く範囲の端では細長い面が際限なく分かれるので、回数で止める
  const own=stats?.charts, start=stats?.start ?? idx.length, done=[];
  let work=[...near].map(([i,list])=>({f:[idx[i],idx[i+1],idx[i+2]],uv:own?.get(i),list,core:i>=start}));
  for(let pass=0;pass<5 && work.length;pass++){
    const next=[];
    for(const w of work){
      let [a,b,c]=w.f, uv=w.uv, x=middle(a,b,w.list), y=middle(b,c,w.list), z=middle(c,a,w.list);
      const n=(x>=0)+(y>=0)+(z>=0);
      if(!n){ done.push(w); continue; }
      // 1つなら x、2つなら x と y が分かれる向きへ回す
      while(n<3 && !(x>=0 && z<0)){ [a,b,c]=[b,c,a]; [x,y,z]=[y,z,x]; if(uv) uv=[uv[2],uv[3],uv[4],uv[5],uv[0],uv[1]]; }
      // 頂点の番号ではなく、角（0〜2）と辺の中点（3〜5）で書く
      const v=[a,b,c,x,y,z], half=(s,t)=>[(uv[2*s]+uv[2*t])/2,(uv[2*s+1]+uv[2*t+1])/2];
      const at=uv && [uv.slice(0,2),uv.slice(2,4),uv.slice(4),half(0,1),half(1,2),half(2,0)];
      for(const f of n===3 ? [[0,3,5],[3,1,4],[5,4,2],[3,4,5]] : n===2 ? [[3,1,4],[0,3,4],[0,4,2]] : [[0,3,2],[3,1,2]])
        next.push({f:f.map(q=>v[q]),uv:at && f.flatMap(q=>at[q]),list:w.list,core:w.core});
    }
    work=next;
  }
  for(const w of work) done.push(w);
  // 細い枝の面、一体の面の順に詰め直す
  const faces=idx.slice(), charts=own && new Map(own);
  own?.clear(); idx.length=0;
  for(const core of [false,true]){
    if(core && stats) stats.start=idx.length;
    for(let i=core ? start : 0, end=core ? faces.length : start;i<end;i+=3){
      if(near.has(i)) continue;
      const uv=charts?.get(i); if(uv) own.set(idx.length,uv);
      idx.push(faces[i],faces[i+1],faces[i+2]);
    }
    for(const w of done) if(w.core===core){ if(w.uv) own.set(idx.length,w.uv); idx.push(...w.f); }
  }
  const touch=new Map();
  for(const {f,list} of done) for(const v of f){
    if(!touch.has(v)) touch.set(v,new Set());
    for(const n of list) touch.get(v).add(n);
  }
  for(const [v,list] of touch){
    const x=pos[3*v], y=pos[3*v+1], z=pos[3*v+2], n=[nor[3*v],nor[3*v+1],nor[3*v+2]];
    let rise=0; const slope=[0,0,0], move=[0,0,0];
    for(const m of list){
      const k=knots[m], q=local(k,x,y,z);
      if(q.rho<1e-6 || Math.abs(q.v)>k.reach*1.6) continue;
      const c=q.o/q.rho, s=q.s/q.rho, radial=k.out.map((o,j)=>o*c+k.side[j]*s);
      const facing=n[0]*radial[0]+n[1]*radial[1]+n[2]*radial[2];
      // 近くを通る別の枝や、付いている枝には掛けない
      const mask=(1-smooth(Math.abs(q.rho/k.R-1),.22,.5))*smooth(facing,.7,.93);
      if(!mask) continue;
      shade[v]=Math.max(shade[v],mask*knotShade(k,q.u,q.v));
      const h=knotHeight(k,look,q.u,q.v), e=.12*k.limb;
      if(Math.abs(h)<1e-5) continue;
      // 頂点の法線は分かれ目で細かくばらつくので、枝の芯から外へ押し出す（法線の向きへ動かすと面が突き抜ける）
      rise+=mask*h;
      for(let j=0;j<3;j++) move[j]+=mask*h*radial[j];
      const du=mask*(knotHeight(k,look,q.u+e,q.v)-knotHeight(k,look,q.u-e,q.v))/(2*e), dv=mask*(knotHeight(k,look,q.u,q.v+e)-knotHeight(k,look,q.u,q.v-e))/(2*e);
      for(let j=0;j<3;j++) slope[j]+=du*(k.side[j]*c-k.out[j]*s)+dv*k.axis[j];
    }
    if(!rise && !slope.some(Boolean)) continue;
    const along=slope[0]*n[0]+slope[1]*n[1]+slope[2]*n[2], m=n.map((q,j)=>q-(slope[j]-along*q)), l=Math.hypot(...m);
    for(let j=0;j<3;j++){ pos[3*v+j]+=move[j]; nor[3*v+j]=m[j]/l; }
  }
}
