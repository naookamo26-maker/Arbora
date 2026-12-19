// 主根とその子孫に同じ空間変換を適用。生成順や未編集の根の乱数には触れない。
function shapeRoots(roots,p,R,S){
  if(S.rock || !p.rootEdits?.length) return;
  const edits=new Map(p.rootEdits.filter(e=>e.seed===p.seed).map(e=>[e.slot,e]));
  const owner=new Map();
  for(const root of roots){
    const edit=root.y0?edits.get(root.id):owner.get(root.parent);
    if(!edit) continue;
    owner.set(root.id,edit);
    const {angle,length,lift,thickness,bend}=edit;
    root.pts.forEach((v,i)=>{
      const r=Math.hypot(v.x,v.z), t=r/Math.max(.02,R);
      const w=THREE.MathUtils.smoothstep(t,.6,2.6);
      const a=(angle+bend*THREE.MathUtils.smoothstep(t,1.4,5))*Math.PI/180;
      const c=Math.cos(a),s=Math.sin(a),x=v.x,z=v.z;
      const scale=1+w*(length-100)/100;
      v.x=(x*c-z*s)*scale;
      v.z=(x*s+z*c)*scale;
      root.rs[i]*=1+w*(thickness-100)/100;
      // 地表付近だけを上下し、地中の先端には変位を残さない。
      const near=1-THREE.MathUtils.smoothstep(Math.abs(v.y)/R,.35,1.3);
      v.y+=w*near*lift*.002*R;
      if(edit.burial){
        const reach=Math.hypot(v.x,v.z)/R;
        const sink=THREE.MathUtils.smoothstep(reach,edit.burial-1,edit.burial+.35);
        v.y+=sink*Math.min(0,-.65*R-v.y);
      }
      root.nrm[i]=surfNormal(S,v.x,v.y,v.z);
    });
  }
}

// 接合部を除き、地表付近で中心線が互いの半径内に入った主根を一組一回表示。
function rootContacts(roots,R,height){
  const hits=[];
  for(let i=0;i<roots.length;i++) for(let j=0;j<i;j++){
    let best=.85, center;
    const a=roots[i],b=roots[j];
    a.pts.forEach((v,k)=>{
      if(v.y-(height?.(v.x,v.z)??0) < -a.rs[k] || Math.hypot(v.x,v.z)<1.7*R)return;
      b.pts.forEach((u,l)=>{
        if(u.y-(height?.(u.x,u.z)??0) < -b.rs[l] || Math.hypot(u.x,u.z)<1.7*R)return;
        const gap=v.distanceTo(u)/(a.rs[k]+b.rs[l]);
        if(gap<best){best=gap;center=v.clone().lerp(u,.5);}
      });
    });
    if(center) hits.push({a:a.id,b:b.id,center});
  }
  return hits;
}
