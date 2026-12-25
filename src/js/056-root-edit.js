// 主根とその子孫に同じ空間変換を適用。生成順や未編集の根の乱数には触れない。
function shapeRoots(roots,p,R){
  if(!p.rootEdits?.length) return;
  const edits=new Map(p.rootEdits.filter(e=>e.seed===p.seed).map(e=>[e.slot,e]));
  const owner=new Map();
  for(const root of roots){
    const edit=root.y0?edits.get(root.id):owner.get(root.parent);
    if(!edit) continue;
    owner.set(root.id,edit);
    const {angle,length,lift,thickness,bend,dive}=edit;
    root.pts.forEach((v,i)=>{
      const r=Math.hypot(v.x,v.z), t=r/Math.max(.02,R);
      const w=THREE.MathUtils.smoothstep(t,.6,2.6);
      const a=(angle+bend*THREE.MathUtils.smoothstep(t,1.4,5))*Math.PI/180;
      const c=Math.cos(a),s=Math.sin(a),x=v.x,z=v.z;
      const scale=1+w*(length-100)/100;
      v.x=(x*c-z*s)*scale;
      v.z=(x*s+z*c)*scale;
      root.rs[i]*=1+w*(thickness-100)/100;
      // 裾を離れた所だけを上下し、先には残さない。
      v.y+=w*(1-THREE.MathUtils.smoothstep(t,3,7))*lift*.004*R;
      // 潜り方：付け根から先へ、距離に比例して下げる（負なら上げる）
      v.y-=Math.max(0,Math.hypot(v.x,v.z)-1.6*R)*Math.tan(dive*Math.PI/180);
    });
  }
}

// 接合部を除き、根元の高さの近くで中心線が互いの半径内に入った主根を一組一回表示。
function rootContacts(roots,R){
  const hits=[];
  for(let i=0;i<roots.length;i++) for(let j=0;j<i;j++){
    let best=.85, center;
    const a=roots[i],b=roots[j];
    a.pts.forEach((v,k)=>{
      if(v.y < -a.rs[k] || Math.hypot(v.x,v.z)<1.7*R)return;
      b.pts.forEach((u,l)=>{
        if(u.y < -b.rs[l] || Math.hypot(u.x,u.z)<1.7*R)return;
        const gap=v.distanceTo(u)/(a.rs[k]+b.rs[l]);
        if(gap<best){best=gap;center=v.clone().lerp(u,.5);}
      });
    });
    if(center) hits.push({a:a.id,b:b.id,center});
  }
  return hits;
}
