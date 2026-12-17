// 接合・細分割後の共有頂点で処理し、根と幹の境に別の面を足さない。
function weatherWood(g,T,p,flare,age){
  const {position:pos,color,normal}=g.attributes;
  const R=T.rad[0], smooth=THREE.MathUtils.smoothstep;
  const amount=age*Math.sqrt(Math.min(4,p.knobby)/2);
  if(!amount || R<0.07) return;
  const point=new THREE.Vector3(), delta=point.clone();
  const scars=[];
  for(const a of T.scars){
    const i=a.node,r=T.rad[i];
    if(r<0.24*R || T.py[i]<1.15*R) continue;
    const axis=new THREE.Vector3(T.dx[i],T.dy[i],T.dz[i]).normalize();
    const outward=new THREE.Vector3(a.x,a.y,a.z);
    outward.addScaledVector(axis,-axis.dot(outward));
    if(outward.lengthSq()<0.06) continue;
    outward.normalize();
    const strength=smooth(a.life,3,23);
    const size=r*(0.29+0.40*strength);
    const center=new THREE.Vector3(T.px[i],T.py[i],T.pz[i]).addScaledVector(outward,r*1.03);
    scars.push({center,axis,outward,side:axis.clone().cross(outward),size,
      healing:smooth(p.age-a.year,1,36),year:a.year,weight:size*(1+strength)});
  }
  scars.sort((a,b)=>b.weight-a.weight);
  scars.length=Math.min(12,scars.length);
  const centers=new Map();
  const changed=new Set();
  const ribs=p.roots && p.rootSurface==='ground' ? flare?.ribs : null;
  for(let i=0;i<pos.count;i++){
    point.fromBufferAttribute(pos,i);
    const h=point.y/R;
    let stain=0, moved=false;
    if(ribs?.length && h>0 && h<5){
      const r=Math.hypot(point.x,point.z)/R;
      if(r>0.55 && r<4.8){
        const angle=Math.atan2(point.z,point.x);
        let crest=0;
        for(const rib of ribs){
          const dir=rib.a+0.15*Math.sin(h*0.88+rib.a)*smooth(h,0,2);
          const d=(1-Math.cos(angle-dir))*Math.max(1,r*r*0.54);
          crest=Math.max(crest,rib.strength*Math.exp(-d*13));
        }
        const fade=smooth(h,0,0.42)*(1-smooth(h,0.8,5))*(1-smooth(r,2,4.8));
        const lift=smooth(r,1.05,2.25);
        const rise=R*amount*fade*(0.37*crest-0.033);
        point.x+=Math.cos(angle)*rise*(1-lift);
        point.z+=Math.sin(angle)*rise*(1-lift);
        point.y+=rise*lift;
        stain=0.23*fade*(1-crest);
        moved=true;
      }
    }
    for(const a of scars){
      const d=a.size;
      if(Math.abs(point.y-a.center.y)>2.4*d) continue;
      delta.subVectors(point,a.center);
      const depth=Math.abs(delta.dot(a.outward))/d;
      if(depth>=1) continue;
      const face=normal.getX(i)*a.outward.x+normal.getY(i)*a.outward.y+normal.getZ(i)*a.outward.z;
      const mask=(1-smooth(depth,0.54,1))*smooth(face,0,0.5);
      const x=delta.dot(a.side)/d, y=delta.dot(a.axis)/(1.37*d);
      const t=Math.hypot(x+0.11*Math.sin(4*y+a.year),y);
      if(t>=1.65) continue;
      const lip=Math.exp(-((t-0.84)**2)/0.095);
      const inner=1-smooth(t,0.12,0.78-0.30*a.healing);
      if(mask>0.35 && t<0.85 && t<(centers.get(a)?.distance??1))
        centers.set(a,{distance:t,center:point.clone(),outward:a.outward,size:d});
      point.addScaledVector(a.outward,amount*d*mask*(0.23*lip-0.13*inner*(1-a.healing)));
      stain=Math.max(stain,mask*(inner*(0.72-0.38*a.healing)+0.14*lip));
      moved=true;
    }
    if(!moved) continue;
    pos.setXYZ(i,point.x,point.y,point.z);
    color.setXYZ(i,color.getX(i)*(1-0.83*stain),color.getY(i)*(1-stain),color.getZ(i)*(1-stain));
    changed.add(i);
  }
  g.userData.scarViews=scars.filter(a=>centers.has(a)).map(a=>centers.get(a));
  g.userData.scarCount=g.userData.scarViews.length;
  if(changed.size){
    const original=normal.array.slice();
    g.computeVertexNormals();
    for(let i=0;i<pos.count;i++) if(!changed.has(i))
      normal.setXYZ(i,original[3*i],original[3*i+1],original[3*i+2]);
  }
}
