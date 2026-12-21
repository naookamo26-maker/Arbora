/* Opaque moss mesh generation. The source timber geometry is read-only.
   Distribution is computed once in wood space; no material blend at runtime. */
function buildOpaqueMoss(sourceWood, hh, age, seed, spread=4, options={}){
 const started=performance.now();
 const R=Math.sqrt(hh.length/4),maxHeight=options.height??4.5,density=options.density??1,uvScale=options.uvScale??8.6;
 if(!sourceWood.index || !sourceWood.attributes.uv || !Number.isInteger(R)) throw Error('Invalid moss source');
 const maturity=THREE.MathUtils.smoothstep(age,15,options.fullAge??60);
 const hist=new Uint32Array(256);for(let i=0;i<hh.length;i+=4)hist[hh[i]]++;
 const quant=p=>{let ct=0;for(let i=0;i<256;i++){ct+=hist[i];if(ct>=p*R*R)return i/255}return 1};
 const low=quant(.27),high=quant(.72);
 const pA=sourceWood.attributes.position,nA=sourceWood.attributes.normal,uA=sourceWood.attributes.uv,ids=sourceWood.index.array;
 // Interpolate skin influence and the original wind attributes over clipped edges.
 const sa=sourceWood.attributes, attr=(a,i,k)=>a?.array[i*a.itemSize+k]??0;
 function vertexBinding(i){const bones=new Map();for(let k=0;k<4;k++){const j=attr(sa.skinIndex,i,k),w=attr(sa.skinWeight,i,k);if(w>0)bones.set(j,(bones.get(j)||0)+w)}return {bones,a:[0,1,2].map(k=>attr(sa.aA,i,k)),b:[0,1,2].map(k=>attr(sa.aB,i,k))}}
 function mixBinding(a,b,t){const bones=new Map();for(const [j,w] of a.bones)bones.set(j,w*(1-t));for(const [j,w] of b.bones)bones.set(j,(bones.get(j)||0)+w*t);return {bones,a:a.a.map((x,k)=>THREE.MathUtils.lerp(x,b.a[k],t)),b:a.b.map((x,k)=>THREE.MathUtils.lerp(x,b.b[k],t))}}
 function setBindings(g,bindings){const si=[],sw=[],a=[],b=[];for(const v of bindings){const pairs=[...v.bones].sort((x,y)=>y[1]-x[1]).slice(0,4);if(!pairs.length)pairs.push([0,1]);let sum=pairs.reduce((s,p)=>s+p[1],0)||1;for(let k=0;k<4;k++){si.push(pairs[k]?.[0]??0);sw.push((pairs[k]?.[1]??0)/sum)}a.push(...v.a);b.push(...v.b)}g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(si,4));g.setAttribute('skinWeight',new THREE.Float32BufferAttribute(sw,4));g.setAttribute('aA',new THREE.Float32BufferAttribute(a,3));g.setAttribute('aB',new THREE.Float32BufferAttribute(b,3));}
 const frac=x=>x-Math.floor(x),sm=(x,a,b)=>THREE.MathUtils.smoothstep(x,a,b),lerp=THREE.MathUtils.lerp;
 function hash(x,y,z){x=frac(x*.1031);y=frac(y*.1031);z=frac(z*.1031);let d=x*(y+33.33)+y*(z+33.33)+z*(x+33.33);x+=d;y+=d;z+=d;return frac((x+y)*z)}
 function sn(x,y,z){let a=Math.floor(x),b=Math.floor(y),c=Math.floor(z),u=frac(x),v=frac(y),w=frac(z);u=u*u*(3-2*u);v=v*v*(3-2*v);w=w*w*(3-2*w);let h=(j,k,l)=>hash(a+j,b+k,c+l);return lerp(lerp(lerp(h(0,0,0),h(1,0,0),u),lerp(h(0,1,0),h(1,1,0),u),v),lerp(lerp(h(0,0,1),h(1,0,1),u),lerp(h(0,1,1),h(1,1,1),u),v),w)}
 let mossSpread=1; function mossW(p,uv){let {x,y,z}=p,hy=y<=.30?y:.30+(y-.30)/mossSpread;if(y<.018||y>=maxHeight||hy>1.35||!uv)return 0;let l=Math.hypot(x+.001,z+.001),asp=.57+.43*sm(((x+.001)*.65+(z+.001)*.76)/Math.max(.001,l),-.6,.65),wet=1-sm(hy,.14,.88),noise=.62*sn(x*3.7+4,y*3.7+1,z*3.7+7)+.28*sn(x*10,y*10,z*10)+.1*sn(x*29,y*29,z*29),brush=sm(wet*.57+noise*.58,.46,.76)*asp,fine=sn(x*37,y*37,z*37),u=frac(uv.x),v=frac(-uv.y),h=hh[(Math.floor(v*R)*R+Math.floor(u*R))*4]/255,valley=1-sm(h,low,high);return sm((valley*.85+fine*.15)*brush*1.46*maturity*density,.20,.71)*sm(y,-.02,.08)*(1-sm(hy,.85,1.35))*(1-sm(y,maxHeight-Math.min(.15,maxHeight*.25),maxHeight))}

const vCache=new Map(),mixV=(a,b,t)=>{const p=a.p.clone().lerp(b.p,t),n=a.n.clone().lerp(b.n,t).normalize(),uv=a.uv.clone().lerp(b.uv,t);return {p,n,uv,w:mossW(p,uv),binding:mixBinding(a.binding,b.binding,t)}};
function sv(i){let v=vCache.get(i);if(v)return v;let p=new THREE.Vector3().fromBufferAttribute(pA,i),n=new THREE.Vector3().fromBufferAttribute(nA,i).normalize(),uv=new THREE.Vector2().fromBufferAttribute(uA,i);v={p,n,uv,w:mossW(p,uv),binding:vertexBinding(i)};vCache.set(i,v);return v}
function buildShell(step,maxDepth){
 const pos=[],norm=[],uvs=[],ind=[],bindings=[],cache=new Map(),th=.64;let touched=0,split=0,baseHits=0;
 function add(v){let lift=.0018+.0045*sm(v.w,.48,.98),p=v.p.clone().addScaledVector(v.n,lift),u=v.uv.x*uvScale,w=v.uv.y*uvScale,key=[p.x,p.y,p.z,u,w,v.n.x,v.n.y,v.n.z].map(x=>Math.round(x*100000)).join(',');let id=cache.get(key);if(id===undefined){id=pos.length/3;cache.set(key,id);pos.push(p.x,p.y,p.z);norm.push(v.n.x,v.n.y,v.n.z);uvs.push(u,w);bindings.push(v.binding)}return id}
 function clip(poly){let result=[];for(let i=0;i<poly.length;i++){let a=poly[i],b=poly[(i+1)%poly.length],va=a.w-th,vb=b.w-th;if(va>=0)result.push(a);if((va<0&&vb>=0)||(va>=0&&vb<0)){let t=va/(va-vb),p=mixV(a,b,t);p.w=th;result.push(p)}}return result}
 function emit(a,b,c){let poly=clip([a,b,c]);if(poly.length<3)return;let u=add(poly[0]);for(let k=1;k<poly.length-1;k++){let v=add(poly[k]),w=add(poly[k+1]);if(u!==v&&u!==w&&v!==w){let e=new THREE.Vector3().fromArray(pos,3*v).sub(new THREE.Vector3().fromArray(pos,3*u)),f=new THREE.Vector3().fromArray(pos,3*w).sub(new THREE.Vector3().fromArray(pos,3*u));if(e.cross(f).lengthSq()>1e-15)ind.push(u,v,w)}}}
 function process(a,b,c,depth){const ab=mixV(a,b,.5),bc=mixV(b,c,.5),ca=mixV(c,a,.5),cen=mixV(ab,c,1/3),max=Math.max(a.w,b.w,c.w,ab.w,bc.w,ca.w,cen.w),min=Math.min(a.w,b.w,c.w,ab.w,bc.w,ca.w,cen.w);if(max<.40)return;let size=Math.max(a.uv.distanceTo(b.uv),b.uv.distanceTo(c.uv),c.uv.distanceTo(a.uv));if(depth<maxDepth&&size>step&&min<.87){split++;process(a,ab,ca,depth+1);process(ab,b,bc,depth+1);process(ca,bc,c,depth+1);process(ab,bc,ca,depth+1);return}if(max<th)return;
 if(a.w<th&&b.w<th&&c.w<th&&cen.w>=th){emit(a,b,cen);emit(b,c,cen);emit(c,a,cen);return}
 if(Math.max(a.w,b.w,c.w)<th&&Math.max(ab.w,bc.w,ca.w)>=th){emit(a,ab,ca);emit(ab,b,bc);emit(ca,bc,c);emit(ab,bc,ca);return}
 emit(a,b,c)}
 for(let i=0;i<ids.length;i+=3){let a=ids[i],b=ids[i+1],c=ids[i+2],mn=Math.min(pA.getY(a),pA.getY(b),pA.getY(c)),mx=Math.max(pA.getY(a),pA.getY(b),pA.getY(c));if(mn>Math.min(maxHeight,.30+1.05*mossSpread)||mx<.01)continue;let before=ind.length;process(sv(a),sv(b),sv(c),0);if(ind.length>before)baseHits++}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(norm,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));g.setIndex(ind);g.computeBoundingSphere();setBindings(g,bindings);return {geometry:g,faces:ind.length/3,verts:pos.length/3,sourceFaces:baseHits,splits:split};
}

 function buildCushions(){
  let rnd=(918+Math.imul(seed-7,1013904223))>>>0;
  const R=()=>{rnd=(Math.imul(rnd,1664525)+1013904223)>>>0;return rnd/4294967296};
  // Preserve the selected preview's random sequence (its generated noise grids).
  for(let i=0;i<7*7+16*16+39*39+95*95+105*105+52*52;i++)R();
  const patchLimit=Math.round(130*maturity*density),clusterLimit=Math.round(32*maturity*density);
  function hitBinding(h){const q=h.barycoord,{a,b,c}=h.face,t=q.y+q.x;const ab=t>1e-8?mixBinding(vertexBinding(a),vertexBinding(b),q.y/t):vertexBinding(c);return mixBinding(ab,vertexBinding(c),q.z)}
 const geom=sourceWood,pa=geom.attributes.position,na=geom.attributes.normal,uv0=geom.attributes.uv,ix0=geom.index.array;

 const selected=[];for(let i=0;i<ix0.length;i+=3){let a=ix0[i],b=ix0[i+1],c=ix0[i+2];let min=Math.min(pa.getY(a),pa.getY(b),pa.getY(c)),max=Math.max(pa.getY(a),pa.getY(b),pa.getY(c));if(min<.75&&max>.01)selected.push(a,b,c)}
 // Uniform spatial grid for bounded projection queries. The previous preview
 // raycast tested every root triangle per cushion vertex.
 const cell=.12,bins=new Map(),V=(x,y,z)=>new THREE.Vector3(x,y,z),qcell=x=>Math.floor(x/cell);
 const va=V(),vb=V(),vc=V(),tmp=V(),end=V(),bary=V(),n=V(),r=new THREE.Ray();
 const key=(x,y,z)=>x+','+y+','+z;
 function vertices(i){va.fromBufferAttribute(pa,selected[i]);vb.fromBufferAttribute(pa,selected[i+1]);vc.fromBufferAttribute(pa,selected[i+2]);}
 for(let i=0;i<selected.length;i+=3){
  vertices(i);
  const xa=qcell(Math.min(va.x,vb.x,vc.x)),xb=qcell(Math.max(va.x,vb.x,vc.x)),ya=qcell(Math.min(va.y,vb.y,vc.y)),yb=qcell(Math.max(va.y,vb.y,vc.y)),za=qcell(Math.min(va.z,vb.z,vc.z)),zb=qcell(Math.max(va.z,vb.z,vc.z));
  for(let z=za;z<=zb;z++)for(let y=ya;y<=yb;y++)for(let x=xa;x<=xb;x++){const k=key(x,y,z);if(!bins.has(k))bins.set(k,[]);bins.get(k).push(i)}
 }
 const seen=new Uint32Array(selected.length/3);let query=0;
 function hit(origin,dir,far=3){
  r.origin.copy(origin);r.direction.copy(dir).normalize();end.copy(origin).addScaledVector(r.direction,far);query++;let best=far+1,bestId=-1,point=null;
  const xa=qcell(Math.min(origin.x,end.x)),xb=qcell(Math.max(origin.x,end.x)),ya=qcell(Math.min(origin.y,end.y)),yb=qcell(Math.max(origin.y,end.y)),za=qcell(Math.min(origin.z,end.z)),zb=qcell(Math.max(origin.z,end.z));
  for(let zz=za;zz<=zb;zz++)for(let yy=ya;yy<=yb;yy++)for(let xx=xa;xx<=xb;xx++)for(const i of bins.get(key(xx,yy,zz))||[]){
    if(seen[i/3]===query)continue;seen[i/3]=query;vertices(i);
    if(!r.intersectTriangle(va,vb,vc,false,tmp))continue;
    const d=origin.distanceTo(tmp);if(d>far||d>best||(d===best&&i>bestId))continue;best=d;bestId=i;point=tmp.clone();
  }
  if(bestId<0)return null;vertices(bestId);THREE.Triangle.getBarycoord(point,va,vb,vc,bary);
  const a=selected[bestId],b=selected[bestId+1],c=selected[bestId+2],face={a,b,c};
  const uv=THREE.Triangle.getInterpolatedAttribute(uv0,a,b,c,bary,new THREE.Vector2());
  THREE.Triangle.getInterpolatedAttribute(na,a,b,c,bary,n);n.normalize();if(n.dot(dir)>0)n.negate();
  return {p:point,n:n.clone(),uv,w:mossW(point,uv),binding:hitBinding({face,barycoord:bary})};
 }
 function stem(a,y){return hit(V(Math.cos(a)*2,y,Math.sin(a)*2),V(-Math.cos(a),0,-Math.sin(a)),2.3)}
 function root(a,r){return hit(V(Math.cos(a)*r,1.6,Math.sin(a)*r),V(0,-1,0),1.6)}
 const patches=[],centers=[],clusters=[];
 for(let i=0;i<420&&clusters.length<clusterLimit;i++){let a=R()*Math.PI*2,h=i%2?stem(a,.035+Math.pow(R(),1.8)*.46):root(a,.36+R()*.97);if(!h||h.w<.65||clusters.some(c=>c.p.distanceTo(h.p)<.075))continue;clusters.push(h)}
 const basis=n=>{let a=(Math.abs(n.y)<.88?V(0,1,0):V(1,0,0)).cross(n).normalize(),b=n.clone().cross(a).normalize();return [a,b]};
 function makePatch(h,rx,ry){if(!h||h.w<.53||centers.some(p=>p.distanceTo(h.p)<.014))return false;let [a,b]=basis(h.n),rot=R()*Math.PI*2,x=a.clone().multiplyScalar(Math.cos(rot)).addScaledVector(b,Math.sin(rot)),y=h.n.clone().cross(x).normalize(),p=h.p,n=h.n,z=[],q=[],ind=[],bind=[],m=10,phase=R()*6.28,offsetU=R(),offsetV=R();
 function sample(dx,dy,lift){let p0=p.clone().addScaledVector(x,dx).addScaledVector(y,dy),k=hit(p0.clone().addScaledVector(n,.09),n.clone().negate(),.21);if(!k||k.p.distanceTo(p)>Math.max(rx,ry)*2.1+.02||k.n.dot(n)<.20||k.p.y<.015)return false;p0=k.p.clone().addScaledVector(k.n,lift*(.2+.8*sm(k.w,.12,.7)));if(p0.y>maxHeight-.018)return false;z.push(p0.x,p0.y,p0.z);bind.push(k.binding);q.push(dx/.10+offsetU,dy/.10+offsetV);return true}
 const tip=.021+R()*.034;
 if(!sample(0,0,tip))return false;
 const ring=[];for(let j=0;j<m;j++){let a=j/m*6.283,scale=.64+.34*R()+.14*Math.sin(3*a+phase);ring.push([Math.cos(a)*rx*scale,Math.sin(a)*ry*scale])}
 for(const [u,v] of ring)if(!sample(u*.50,v*.50,tip*(.65+.25*R())))return false;
 for(const [u,v] of ring)if(!sample(u,v,.0015+.0015*R()))return false;
 for(let j=0;j<m;j++){let k=(j+1)%m;ind.push(0,1+j,1+k,1+j,1+m+j,1+m+k,1+j,1+m+k,1+k)}
 // A few tiny ragged moss shoots per cushion, modeled opaque, not alpha cards.
 for(let l=0;l<5;l++){const angle=R()*6.28,r=R()*.35,dx=Math.cos(angle)*rx*r,dy=Math.sin(angle)*ry*r;let base=p.clone().addScaledVector(x,dx).addScaledVector(y,dy).addScaledVector(n,tip*.82),x1=x.clone().multiplyScalar(Math.cos(angle)).addScaledVector(y,Math.sin(angle)),up=base.clone().addScaledVector(n,.004+R()*.008).addScaledVector(x1,.003+R()*.004);let side=n.clone().cross(x1).normalize().multiplyScalar(.0015+R()*.0015),off=z.length/3,u=dx/.1+offsetU,v=dy/.1+offsetV;const A=base.clone().add(side),B=base.clone().sub(side);z.push(A.x,A.y,A.z,B.x,B.y,B.z,up.x,up.y,up.z);bind.push(h.binding,h.binding,h.binding);q.push(u-.012,v,u+.012,v,u,v+.04);ind.push(off,off+1,off+2)}
 centers.push(p.clone());patches.push({pos:z,uv:q,ind,bind});return true;}
 // Cushions clustered inside the already selected dense moss field, not independent disks on bark.
 for(let step=0;step<22&&patches.length<patchLimit;step++)for(const c of clusters){let [a,b]=basis(c.n),theta=R()*6.28,r=step===0?0:.012+R()*.065;let p=c.p.clone().addScaledVector(a,Math.cos(theta)*r).addScaledVector(b,Math.sin(theta)*r),h=hit(p.clone().addScaledVector(c.n,.11),c.n.clone().negate(),.25),s=.023+R()*.030;if(h&&h.w>.58)makePatch(h,s*(.75+R()*.5),s*(.8+R()*.5));if(patches.length>=patchLimit)break;}

  const pos=[],uv=[],idx=[],bindings=[];
  for(const p of patches){let k=pos.length/3;pos.push(...p.pos);uv.push(...p.uv);idx.push(...p.ind.map(i=>i+k));bindings.push(...p.bind)}

  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();setBindings(g,bindings);return g;
 }
 const mats=[buildCushions()];
 mossSpread=spread;
 const shell=buildShell(.14,0).geometry;
 // Single geometry and material, with both thin and raised moss.
 mats.unshift(shell);
 const merged=new THREE.BufferGeometry(),indices=[];
 for(const [key,Type] of [['position',Float32Array],['normal',Float32Array],['uv',Float32Array],['skinIndex',Uint16Array],['skinWeight',Float32Array],['aA',Float32Array],['aB',Float32Array]]){
   const size=mats[0].attributes[key].itemSize,total=mats.reduce((n,g)=>n+g.attributes[key].array.length,0),data=new Type(total);let off=0;
   for(const g of mats){const a=g.attributes[key].array;data.set(a,off);off+=a.length}merged.setAttribute(key,new THREE.BufferAttribute(data,size));
 }
 let off=0;for(const g of mats){for(const i of g.index.array)indices.push(i+off);off+=g.attributes.position.count;g.dispose()}
 merged.setIndex(indices);merged.computeBoundingSphere();merged.userData.mossBuildMs=performance.now()-started;return merged;
}
