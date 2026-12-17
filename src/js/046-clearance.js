// 太い節間をカプセルで近似。変形前から近い股や隣接部を除外する。
function editedLimbContacts(tree,rest){
  const {n,par,rad}=tree;
  const threshold=Math.max(.035,rad[0]*.14);
  const V=THREE.Vector3, ray=new THREE.Ray(), hit=new V(), near=new V();
  function segment(t,i){
    const point=j=>new V(t.px[j],t.py[j],t.pz[j]);
    const a=point(par[i]), b=point(i);
    return {a,b,mid:a.clone().lerp(b,.5),half:a.distanceTo(b)/2};
  }
  function distance(a,b){
    ray.origin.copy(a.a);
    ray.direction.subVectors(a.b,a.a).normalize();
    const d=ray.distanceSqToSegment(b.a,b.b,hit,near);
    if(hit.distanceToSquared(a.a)<=4*a.half*a.half+1e-8) return Math.sqrt(Math.max(0,d));
    hit.copy(a.b);
    new THREE.Line3(b.a,b.b).closestPointToPoint(hit,true,near);
    return hit.distanceTo(near);
  }
  const list=[], contacts=[];
  for(let i=1;i<n;i++){
    if(rad[i]<threshold) continue;
    const cur=segment(tree,i), old=segment(rest,i);
    if(Math.min(cur.half,old.half)<1e-6) continue;
    for(const other of list){
      const j=other.i, span=rad[i]+rad[j];
      if(par[i]===j || par[i]===par[j] || cur.mid.distanceTo(other.cur.mid)>cur.half+other.cur.half+span) continue;
      if(distance(cur,other.cur)>.8*span) continue;
      const center=hit.clone().lerp(near,.5);
      if(distance(old,other.old)<1.1*span || contacts.some(p=>p.distanceTo(center)<2*span)) continue;
      contacts.push(center);
    }
    list.push({i,cur,old});
  }
  return contacts;
}
