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
 const mossSpread=spread; function mossW(p,uv){let {x,y,z}=p,hy=y<=.30?y:.30+(y-.30)/mossSpread;if(y<.018||y>=maxHeight||hy>1.35||!uv)return 0;let l=Math.hypot(x+.001,z+.001),asp=.57+.43*sm(((x+.001)*.65+(z+.001)*.76)/Math.max(.001,l),-.6,.65),wet=1-sm(hy,.14,.88),noise=.62*sn(x*3.7+4,y*3.7+1,z*3.7+7)+.28*sn(x*10,y*10,z*10)+.1*sn(x*29,y*29,z*29),brush=sm(wet*.57+noise*.58,.46,.76)*asp,fine=sn(x*37,y*37,z*37),u=frac(uv.x),v=frac(-uv.y),h=hh[(Math.floor(v*R)*R+Math.floor(u*R))*4]/255,valley=1-sm(h,low,high);return sm((valley*.85+fine*.15)*brush*1.46*maturity*density,.20,.71)*sm(y,-.02,.08)*(1-sm(hy,.85,1.35))*(1-sm(y,maxHeight-Math.min(.15,maxHeight*.25),maxHeight))}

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

 // Only the thin surface-following shell is retained.
 const shell=buildShell(.14,0).geometry;
 shell.userData.mossBuildMs=performance.now()-started;
 return shell;
}
