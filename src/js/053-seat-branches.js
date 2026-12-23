/* ---------- 枝の付け根を、出来上がった親の表面へ着ける ---------- */
// 幹・主枝・太い枝は一体の面にしてからならすので、節の位置と太さで決めた表面より細ったり、横へ寄ったりする。
// 細い枝の付け根の輪は元の表面の位置に作られているため、そのままでは親との間が空き、枝が宙に浮く。
// 形が確定した親の面を実際に調べ、面の外にある付け根の頂点だけを、枝の向きに沿って親の中まで延ばす。
// chains：一体の面に入らない枝。親が先。{base, S1, rings, parent（親の鎖。null は一体の面）, center（親の節）, r, idx:[始め,終わり]}
function seatBranches(chains, pos, uvs, idx, start, tile){
  if(!chains.length) return 0;
  const CELL=.16, key=(x,y,z)=>((x+2048)*4096+(y+512))*4096+z+2048, at=v=>Math.floor(v/CELL);
  const boxes=chains.map(c=>{
    if(c.parent) return null;
    const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity];
    const add=(p,o)=>{ for(let k=0;k<3;k++){ lo[k]=Math.min(lo[k],p[o+k]); hi[k]=Math.max(hi[k],p[o+k]); } };
    for(let j=0;j<c.S1;j++) add(pos,3*(c.base+c.dome*c.S1+j));
    add(c.center,0);
    return [lo.map(v=>at(v)-1),hi.map(v=>at(v)+1)];
  });
  // 一体の面の三角形は細かいので、重心だけで格子に分ける。枝の付け根の周りの格子だけを集める
  const cells=new Map();
  for(const b of boxes) if(b) for(let x=b[0][0];x<=b[1][0];x++) for(let y=b[0][1];y<=b[1][1];y++) for(let z=b[0][2];z<=b[1][2];z++){
    const k=key(x,y,z); if(!cells.has(k)) cells.set(k,[]);
  }
  for(let i=start;i<idx.length;i+=3){
    const a=3*idx[i], b=3*idx[i+1], c=3*idx[i+2];
    cells.get(key(at((pos[a]+pos[b]+pos[c])/3),at((pos[a+1]+pos[b+1]+pos[c+1])/3),at((pos[a+2]+pos[b+2]+pos[c+2])/3)))?.push(i);
  }
  // いちばん手前の面までの距離。表から当たれば正、裏から当たれば負（始点が親の中にある）
  const cast=(tris,ox,oy,oz,dx,dy,dz)=>{
    let best=Infinity, sign=1;
    for(const i of tris){
      const a=3*idx[i], b=3*idx[i+1], c=3*idx[i+2];
      const ux=pos[b]-pos[a], uy=pos[b+1]-pos[a+1], uz=pos[b+2]-pos[a+2];
      const vx=pos[c]-pos[a], vy=pos[c+1]-pos[a+1], vz=pos[c+2]-pos[a+2];
      const px=dy*vz-dz*vy, py=dz*vx-dx*vz, pz=dx*vy-dy*vx, det=ux*px+uy*py+uz*pz;
      if(Math.abs(det)<1e-14) continue;
      const tx=ox-pos[a], ty=oy-pos[a+1], tz=oz-pos[a+2], u=(tx*px+ty*py+tz*pz)/det;
      if(u< -1e-6 || u>1+1e-6) continue;
      const qx=ty*uz-tz*uy, qy=tz*ux-tx*uz, qz=tx*uy-ty*ux, v=(dx*qx+dy*qy+dz*qz)/det;
      if(v< -1e-6 || u+v>1+1e-6) continue;
      const t=(vx*qx+vy*qy+vz*qz)/det;
      if(t>=0 && t<best){ best=t; sign=det>0 ? 1 : -1; }
    }
    return best===Infinity ? null : sign*best;
  };
  // 点が親の中にあるか（どちら向きに見ても、最初に面の裏へ当たる）
  // スギの幹は長く真っすぐで、斜め上下へ見ると集めた面の範囲を抜けてしまう。幹の軸から外へ向けて見る。
  const within=(tris,p,c)=>{
    if(c.outward){
      const x=p[0]-c.center[0], z=p[2]-c.center[2], l=Math.hypot(x,z);
      if(l<1e-6) return true;
      const hit=cast(tris,...p,x/l,0,z/l); return hit!==null && hit<0;
    }
    return [1,-1].every(s=>{ const hit=cast(tris,...p,.31*s,.87*s,.39*s); return hit!==null && hit<0; });
  };
  // 点からいちばん近い面上の点
  const tri=new THREE.Triangle(), probe3=new THREE.Vector3(), found=new THREE.Vector3(), best3=new THREE.Vector3(), inward=new THREE.Vector3();
  const closest=(tris,p)=>{
    probe3.fromArray(p); let d=Infinity;
    for(const i of tris){
      tri.a.fromArray(pos,3*idx[i]); tri.b.fromArray(pos,3*idx[i+1]); tri.c.fromArray(pos,3*idx[i+2]);
      const e=tri.closestPointToPoint(probe3,found).distanceTo(probe3);
      if(e<d){ d=e; best3.copy(found); tri.getNormal(inward).negate(); }
    }
    return d;
  };
  let moved=0;
  chains.forEach((c,n)=>{
    let tris;
    if(c.parent){ tris=[]; for(let i=c.parent.idx[0];i<c.parent.idx[1];i+=3) tris.push(i); }
    else{
      tris=[]; const [lo,hi]=boxes[n];
      for(let x=lo[0];x<=hi[0];x++) for(let y=lo[1];y<=hi[1];y++) for(let z=lo[2];z<=hi[2];z++) for(const i of cells.get(key(x,y,z))) tris.push(i);
    }
    if(!tris.length) return;
    const middle=row=>{ const m=[0,0,0]; for(let j=0;j<c.S1-1;j++) for(let k=0;k<3;k++) m[k]+=pos[3*(c.base+row*c.S1+j)+k]/(c.S1-1); return m; };
    const from=middle(c.dome), to=middle(c.dome+1);
    const back=from.map((v,k)=>v-to[k]), len=Math.hypot(...back);
    if(len<1e-6) return;
    const dir=back.map(v=>v/len), depth=Math.max(.0025,.22*c.r,Math.min(.014,.06*c.R));   // 太い幹は、このあと樹皮の凹凸でも表面が動く
    // 太い枝の出口で親の面が節を通らない所や、親の細い枝が節を間引いた所：いちばん近い面へ付け根ごと寄せる
    const pull=aim=>{
      closest(tris,aim);
      // 中心が親の中に入る深さを選ぶ。親が細くて突き抜けるときは、面の上に置く（輪の半分が親に入る）
      const w=best3.clone().sub(probe3), deep=[.8,.4,.15].find(t=>within(tris,aim.map((v,k)=>v+w.getComponent(k)+t*c.r*inward.getComponent(k)),c));
      if(deep) w.addScaledVector(inward,deep*c.r);
      for(let j=0;j<c.S1*(c.dome+1);j++) for(let k=0;k<3;k++) pos[3*(c.base+j)+k]+=w.getComponent(k);
      moved+=c.S1-1;
    };
    // 口を閉じた枝は、中心が親の中にあればよい
    if(c.dome){
      if(!within(tris,from,c)) pull(from);
      return;
    }
    const steps=[];
    let lost=0;
    for(let j=0;j<c.S1;j++){
      const o=3*(c.base+j), p=[pos[o],pos[o+1],pos[o+2]];
      let aim=dir, reach=Math.hypot(...c.center.map((v,k)=>v-p[k]))+2*c.r;
      const probe=()=>cast(tris,p[0]-aim[0]*depth,p[1]-aim[1]*depth,p[2]-aim[2]*depth,...aim);
      let hit=probe();
      if(hit!==null && hit<0) continue;            // もう親の中にある
      if(hit===null || hit>reach){                 // 枝の向きに延ばしても親の横を通り過ぎる所は、親の軸へ向ける
        const w=c.center.map((v,k)=>v-p[k]), l=Math.hypot(...w);
        if(l<1e-6){ lost++; continue; }
        aim=w.map(v=>v/l); hit=probe();
        if(hit===null){ lost++; continue; }
        if(hit<0) continue;
      }
      steps.push([j,o,p,aim,hit]);                 // 始点を depth だけ手前に置いたので、hit だけ動かすと面から depth 沈む
    }
    if(lost>1){ pull(from); return; }
    for(const [j,o,p,aim,step] of steps){
      for(let k=0;k<3;k++) pos[o+k]=p[k]+aim[k]*step;
      const next=2*(c.base+c.S1+j), uv=2*(c.base+j);
      uvs[uv+1]+=Math.sign(uvs[uv+1]-uvs[next+1])*step/tile;
      if(j<c.S1-1) moved++;
    }
    // 面の折れ目などで、動かしても親に入らなかったとき
    if(steps.length){
      const inside=j=>{ const o=3*(c.base+j); return within(tris,[pos[o],pos[o+1],pos[o+2]],c); };
      let any=false; for(let j=0;j<c.S1-1 && !any;j++) any=inside(j);
      if(!any){ pull(middle(0)); return; }
    }
    // 剪定の跡の短い枝は、向きに延ばすだけでは届かないことがある。親も細い枝のとき、その管は付け根を延ばした所で平たくつぶれたり、口が開いていたりして、内と外を取り違える。
    // 枝の辺が親の面を一度も横切らなければ離れているので、いちばん近い面の上へ付け根の中心を置く
    const crosses=(i,j)=>{
      const a=3*(c.base+i), b=3*(c.base+j), d=[0,1,2].map(k=>pos[b+k]-pos[a+k]), l=Math.hypot(...d);
      if(l<1e-7) return false;
      const hit=cast(tris,pos[a],pos[a+1],pos[a+2],d[0]/l,d[1]/l,d[2]/l);
      return hit!==null && Math.abs(hit)<=l;
    };
    let joined=false;
    for(let i=0;i<=c.last && !joined;i++) for(let j=0;j<c.S1-1 && !joined;j++)
      joined=crosses(i*c.S1+j,i*c.S1+j+1) || (i<c.last && crosses(i*c.S1+j,(i+1)*c.S1+j));
    const center=middle(0);
    if(joined || (!c.parent && within(tris,center,c))) return;     // 太い幹の中に埋まった小枝は、外から見えないのでそのまま
    closest(tris,center);
    for(let j=0;j<c.S1;j++) for(let k=0;k<3;k++) pos[3*(c.base+j)+k]+=best3.getComponent(k)-center[k];
    moved+=c.S1-1;
  });
  return moved;
}
