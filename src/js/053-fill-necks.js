/* ---------- 接合部のならしで細った枝を、元の太さへ戻す ---------- */
// 接合部は幹・枝・根の面を何十回も平均してならすので、周りの頂点が少ない細い枝ほど内側へ縮み、付け根がくびれる。
// 枝の軸に沿った管（樹形で決めた太さ）の内側に入った頂点を、面の向きに沿って管の表面まで押し戻す。
// 管の外にある頂点には触れないので、股の丸みや枝襟はそのまま残る。親の幹や枝の面も動かさない。
// 細分割した直後に、頂点がどの枝のものかを控える。親の面と枝をつなぐ帯の中点は、枝の側に数える
function limbVertices(grids, mid, count){
  const owner=new Map(), order=new Map(grids.map((g,i)=>[g,i])), lists=new Map();
  for(const g of grids){
    for(let i=g.ring ? 1 : g.first;i<=g.last;i++) for(let j=0;j<g.seg;j++) owner.set(g.at(i,j),[g,i]);
    if(g.neck) for(const v of g.neck) owner.set(v,[g,g.first]);
  }
  for(const [key,v] of mid){
    const a=owner.get(Math.floor(key/count)), b=owner.get(key%count);
    const o=!a || !b ? a||b : order.get(a[0])>order.get(b[0]) ? a : b;
    if(o) owner.set(v,o);
  }
  // 枝ごとに、頂点とその近くの断面の番号
  for(const [v,[g,i]] of owner){ let l=lists.get(g); if(!l) lists.set(g,l=[]); l.push(v,i); }
  return lists;
}
function fillNecks(grids, pos, idx, start, blend, formed, belongs){
  const limbs=grids.filter(g=>!g.root && g!==grids[0] && g.origin && g.first<g.last);
  if(!limbs.length) return 0;
  // 面の向きと隣の頂点。幹と根だけの所は読まない
  const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity];
  for(const g of limbs) for(const p of [g.origin,...g.pts]) for(const [k,v] of [p.x,p.y,p.z].entries()){
    lo[k]=Math.min(lo[k],v-.4); hi[k]=Math.max(hi[k],v+.4);
  }
  const total=pos.length/3, normal=new Float32Array(pos.length), links=new Map();
  const near=v=>{ for(let k=0;k<3;k++) if(pos[3*v+k]<lo[k] || pos[3*v+k]>hi[k]) return false; return true; };
  const face=()=>{
    normal.fill(0);
    for(let i=start;i<idx.length;i+=3){
      const a=3*idx[i], b=3*idx[i+1], c=3*idx[i+2];
      const ux=pos[b]-pos[a], uy=pos[b+1]-pos[a+1], uz=pos[b+2]-pos[a+2], vx=pos[c]-pos[a], vy=pos[c+1]-pos[a+1], vz=pos[c+2]-pos[a+2];
      const x=uy*vz-uz*vy, y=uz*vx-ux*vz, z=ux*vy-uy*vx;
      for(const o of [a,b,c]){ normal[o]+=x; normal[o+1]+=y; normal[o+2]+=z; }
    }
  };
  for(let i=start;i<idx.length;i+=3) if(near(idx[i])) for(let j=0;j<3;j++){
    const v=idx[i+j]; let l=links.get(v); if(!l) links.set(v,l=[]);
    l.push(idx[i+(j+1)%3],idx[i+(j+2)%3]);
  }
  // 断面の輪は元の位置がわかっているので、つぶれた分だけ直接戻す。股を埋めるために外へ出た頂点は動かさない
  const rows=new Set();
  for(const g of limbs) for(let i=g.first+1;i<=g.last;i++){
    const c=g.pts[i], r=g.rs[i], w=THREE.MathUtils.smoothstep(c.distanceTo(g.pts[g.first]),0,.8*g.radius);
    // 輪ごと親の側へ引き寄せられてつぶれた所は、軸からの距離では見つからない。輪そのものの太さでも調べる
    let size=0, m=[0,0,0];
    for(let j=0;j<g.seg;j++) for(let k=0;k<3;k++) m[k]+=pos[3*g.at(i,j)+k]/g.seg;
    for(let j=0;j<g.seg;j++){ const v=3*g.at(i,j); size+=Math.hypot(pos[v]-m[0],pos[v+1]-m[1],pos[v+2]-m[2])/g.seg; }
    for(let j=0;j<g.seg;j++){
      if(w===1) rows.add(g.at(i,j));
      const v=3*g.at(i,j), d=Math.hypot(pos[v]-c.x,pos[v+1]-c.y,pos[v+2]-c.z);
      if(d>=.93*r && size>=.88*r) continue;
      for(let k=0;k<3;k++) pos[v+k]+=(formed[v+k]-pos[v+k])*w;
      blend.add(v/3);
    }
  }
  const touched=new Uint8Array(total);
  const o=new THREE.Vector3(), e=new THREE.Vector3(), ax=new THREE.Vector3();
  function push(g){
    // 親の軸から出る所を始点に、枝の軸を折れ線で持つ。付け根の輪の膨らみ（親へ沈める分）は太さに数えない
    const axis=[[g.origin,Math.min(g.radius*1.1,g.rs[g.first]*1.2)]];
    const lead=Math.min(g.first,1);
    for(let i=lead;i<=g.last;i++) axis.push([g.pts[i],Math.min(g.rs[i],g.radius*1.12)]);
    // 幹の太い二股（neck）は肩と股の形を別に作ってあるので、付け根から離れた所だけを直す
    let from=g.first;
    if(g.neck) while(from<g.last && g.pts[from].distanceTo(g.pts[g.first])<1.5*g.radius) from++;
    const free=g.neck ? g.pts[from].distanceTo(g.origin) : 0;
    const own=belongs.get(g)||[], out=[];
    for(let q=0;q<own.length;q+=2){
      const v=own[q], near=own[q+1]-lead+1;
      if(rows.has(v)) continue;
      o.fromArray(pos,3*v);
      let best=Infinity, R=0, end=false, bx=0, by=0, bz=0;
      // 付け根では枝の軸が親の中から続くので、始めまでさかのぼって比べる
      for(let i=own[q+1]<=g.first+2 ? 1 : Math.max(1,near-2);i<Math.min(axis.length,near+4);i++){
        const [a,ra]=axis[i-1], [b,rb]=axis[i];
        const dx=b.x-a.x, dy=b.y-a.y, dz=b.z-a.z, l2=dx*dx+dy*dy+dz*dz; if(l2<1e-12) continue;
        const raw=((o.x-a.x)*dx+(o.y-a.y)*dy+(o.z-a.z)*dz)/l2, t=Math.max(0,Math.min(1,raw));
        const x=o.x-a.x-t*dx, y=o.y-a.y-t*dy, z=o.z-a.z-t*dz, d=Math.hypot(x,y,z);
        if(d<best){ best=d; R=ra+(rb-ra)*t; bx=x; by=y; bz=z; ax.set(dx,dy,dz).divideScalar(Math.sqrt(l2)); end=(i===1 && raw<0) || (i===axis.length-1 && raw>=1); }
      }
      if(end || best>1.6*R || (free && o.distanceTo(g.origin)<free)) continue;
      R*=.95;                                      // 樹皮のうねりで少し凹む所は残す
      if(best>=R) continue;
      // 押す向き：面の向きを軸に直交させたもの。軸に沿った面（親の側面）では軸から外へ
      e.fromArray(normal,3*v).normalize(); e.addScaledVector(ax,-e.dot(ax));
      const side=e.length();
      if(best>1e-6){ const w=Math.max(0,1-side/.6); e.addScaledVector(o.set(bx,by,bz).divideScalar(best),w); }
      if(e.lengthSq()<1e-8) continue;
      e.normalize();
      const p=bx*e.x+by*e.y+bz*e.z, t=-p+Math.sqrt(Math.max(0,p*p+R*R-best*best)), s=Math.min(1,.45*R/Math.max(1e-9,t));
      out.push(v,e.x*t*s,e.y*t*s,e.z*t*s);
    }
    return out;
  }
  let count=0;
  for(let pass=0;pass<4;pass++){
    face();
    const moved=new Set();
    for(const g of limbs){
      const out=push(g), rate=pass<3 ? .8 : 1;
      for(let i=0;i<out.length;i+=4){ const v=out[i]; for(let k=0;k<3;k++) pos[3*v+k]+=rate*out[i+1+k]; moved.add(v); }
    }
    for(const v of moved){ if(!touched[v]) count++; touched[v]=1; blend.add(v); }
    if(pass===3) break;
    // 押し戻した頂点の並びを面に沿ってならす。細らせないよう、縮んだ分は次の押し戻しで戻る
    const soft=new Set(moved); for(const v of moved) for(const u of links.get(v)||[]) soft.add(u);
    const next=[];
    for(const v of soft){
      if(rows.has(v)) continue;                    // 断面の輪は戻した位置のまま
      const l=links.get(v); if(!l) continue;
      let x=0,y=0,z=0; for(const u of l){ x+=pos[3*u]; y+=pos[3*u+1]; z+=pos[3*u+2]; }
      const w=moved.has(v) ? .45 : .15, n=l.length;
      next.push(v,pos[3*v]+(x/n-pos[3*v])*w,pos[3*v+1]+(y/n-pos[3*v+1])*w,pos[3*v+2]+(z/n-pos[3*v+2])*w);
    }
    for(let i=0;i<next.length;i+=4) for(let k=0;k<3;k++) pos[3*next[i]+k]=next[i+1+k];
  }
  return count;
}
