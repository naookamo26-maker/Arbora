/* Opaque moss mesh generation. The source timber geometry is read-only.
   Distribution is computed once in wood space; no material blend at runtime. */
function buildOpaqueMoss(sourceWood, hh, age, seed, spread=4, options={}){
 const started=performance.now();
 const R=Math.sqrt(hh.length/4),maxHeight=options.height??4.5,density=options.density??1,uvScale=options.uvScale??8.6;
 if(!sourceWood.index || !sourceWood.attributes.uv || !Number.isInteger(R)) throw Error('Invalid moss source');
 const maturity=THREE.MathUtils.smoothstep(age,15,options.fullAge??60);
 const hist=new Uint32Array(256);for(let i=0;i<hh.length;i+=4)hist[hh[i]]++;
 const rngOf=n=>{let x=(n|0)+0x6d2b79f5|0;return()=>{x=x+0x6d2b79f5|0;let t=Math.imul(x^x>>>15,1|x);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}};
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
 // 根の谷と枝の股のくぼみ。樹皮の割れより大きな起伏だけを見るため、周りの頂点でならした面との差を使う
 const limit=Math.min(maxHeight,.30+1.05*spread)+.3, weld=new Map(), group=new Int32Array(pA.count).fill(-1), first=[];
 for(let i=0;i<pA.count;i++){const y=pA.getY(i);if(y>limit||y<-.4)continue;const key=[pA.getX(i),y,pA.getZ(i)].map(x=>Math.round(x*20000)).join();let j=weld.get(key);if(j===undefined){weld.set(key,j=first.length);first.push(i)}group[i]=j}
 const links=[];for(let i=0;i<ids.length;i+=3){const a=group[ids[i]],b=group[ids[i+1]],c=group[ids[i+2]];if(a>=0&&b>=0&&c>=0)links.push(a,b,b,c,c,a)}
 const m=first.length,degree=new Uint16Array(m);for(const j of links)degree[j]++;
 function smooth(src,n,times){let from=src;for(let t=0;t<times;t++){const sum=new Float32Array(src.length);for(let e=0;e<links.length;e+=2){const a=links[e]*n,b=links[e+1]*n;for(let k=0;k<n;k++){sum[a+k]+=from[b+k];sum[b+k]+=from[a+k]}}for(let j=0;j<m;j++)for(let k=0;k<n;k++)sum[j*n+k]=degree[j]?sum[j*n+k]/degree[j]:from[j*n+k];from=sum}return from}
 const point=new Float32Array(m*3);first.forEach((i,j)=>{for(let k=0;k<3;k++)point[3*j+k]=attr(pA,i,k)});
 const even=smooth(point,3,14);
 const dip=smooth(Float32Array.from(first,(i,j)=>(even[3*j]-point[3*j])*nA.getX(i)+(even[3*j+1]-point[3*j+1])*nA.getY(i)+(even[3*j+2]-point[3*j+2])*nA.getZ(i)),1,5);
 const ranked=Float32Array.from(dip.filter((_,j)=>point[3*j+1]>.02)).sort(),rank=q=>ranked[Math.floor(q*(ranked.length-1))]??0;
 const flat=rank(.5),deep=Math.max(flat+1e-5,rank(.93));
 const hollow=i=>group[i]<0?0:sm(dip[group[i]],flat,deep);
 // 苔の付きやすさ（場所）に、樹皮の割れと細かなむら（縁の形）を掛ける。付きにくい所ほど割れの底だけに残り、縁がまばらになる
 const shadeX=-.8,shadeZ=-.6;   // 日の当たらない側（太陽の水平方向の逆）
 function mossW(p,n,uv,dent){const {x,y,z}=p,hy=y<=.30?y:.30+(y-.30)/spread;if(y<.018||y>=maxHeight||hy>1.35)return 0;
  const wet=1-sm(hy,.05,.85),shade=sm(n.x*shadeX+n.z*shadeZ,-.55,.75),top=sm(n.y,.05,.75);
  const broad=.68*sn(x*3.1+4,y*2.3+1,z*3.1+7)+.32*sn(x*9,y*7,z*9);
  const place=sm(.50*wet+.24*top*wet+.30*dent*(.35+.65*wet)+.22*shade*(.3+.7*wet)+.70*(broad-.5),.20,.84);
  if(place<=0)return 0;
  const u=frac(uv.x),v=frac(-uv.y),h=hh[(Math.floor(v*R)%R*R+Math.floor(u*R)%R)*4]/255,crack=1-sm(h,low,high);
  const grain=.55*sn(x*46,y*46,z*46)+.45*sn(x*103,y*103,z*103);
  return place*(.42+.48*crack+.72*grain)*1.12*maturity*density*sm(y,-.02,.08)*(1-sm(hy,.85,1.35))*(1-sm(y,maxHeight-Math.min(.15,maxHeight*.25),maxHeight))}

 // 骨の重みは、実際に面へ使う頂点だけで計算する
 let spots=0;
 class Spot{constructor(p,n,uv,dent,bind){this.id=spots++;this.p=p;this.n=n;this.uv=uv;this.dent=dent;this.bind=bind;this.w=mossW(p,n,uv,dent)}get binding(){return this.bound??=this.bind()}}
 const vCache=new Map(),middles=new Map(),mixV=(a,b,t)=>new Spot(a.p.clone().lerp(b.p,t),a.n.clone().lerp(b.n,t).normalize(),a.uv.clone().lerp(b.uv,t),lerp(a.dent,b.dent,t),()=>mixBinding(a.binding,b.binding,t));
 function middle(a,b){if(a.id>b.id)[a,b]=[b,a];const key=a.id*0x4000000+b.id;let v=middles.get(key);if(!v)middles.set(key,v=mixV(a,b,.5));return v}
function sv(i){let v=vCache.get(i);if(v)return v;let p=new THREE.Vector3().fromBufferAttribute(pA,i),n=new THREE.Vector3().fromBufferAttribute(nA,i).normalize(),uv=new THREE.Vector2().fromBufferAttribute(uA,i);v=new Spot(p,n,uv,hollow(i),()=>vertexBinding(i));vCache.set(i,v);return v}
 const pos=[],norm=[],uvs=[],ind=[],bindings=[],levels=[];
 // th以上（endがあればendまで）の範囲を、樹皮の面に沿って切り出す。縁の近くだけを細かく分ける
function addShell({th,end=Infinity,step,maxDepth,scale,lift}){
 const cache=new Map(),begin=ind.length;
 function add(v){let up=lift(v.w),p=v.p.clone().addScaledVector(v.n,up),u=v.uv.x*scale,w=v.uv.y*scale,key=[p.x,p.y,p.z,u,w,v.n.x,v.n.y,v.n.z].map(x=>Math.round(x*100000)).join(',');let id=cache.get(key);if(id===undefined){id=pos.length/3;cache.set(key,id);pos.push(p.x,p.y,p.z);norm.push(v.n.x,v.n.y,v.n.z);uvs.push(u,w);bindings.push(v.binding);levels.push(v.w)}return id}
 function clip(poly,edge,sign){let result=[];for(let i=0;i<poly.length;i++){let a=poly[i],b=poly[(i+1)%poly.length],va=(a.w-edge)*sign,vb=(b.w-edge)*sign;if(va>=0)result.push(a);if((va<0&&vb>=0)||(va>=0&&vb<0)){let p=mixV(a,b,va/(va-vb));p.w=edge;result.push(p)}}return result}
 function emit(a,b,c){let poly=clip([a,b,c],th,1);if(end<Infinity&&poly.length>2)poly=clip(poly,end,-1);if(poly.length<3)return;let u=add(poly[0]);for(let k=1;k<poly.length-1;k++){let v=add(poly[k]),w=add(poly[k+1]);if(u!==v&&u!==w&&v!==w){let e=new THREE.Vector3().fromArray(pos,3*v).sub(new THREE.Vector3().fromArray(pos,3*u)),f=new THREE.Vector3().fromArray(pos,3*w).sub(new THREE.Vector3().fromArray(pos,3*u));if(e.cross(f).lengthSq()>1e-15)ind.push(u,v,w)}}}
 function process(a,b,c,depth){const ab=middle(a,b),bc=middle(b,c),ca=middle(c,a),max=Math.max(a.w,b.w,c.w,ab.w,bc.w,ca.w),min=Math.min(a.w,b.w,c.w,ab.w,bc.w,ca.w);if(max<th-.2||min>end)return;
 const size=Math.max(a.p.distanceTo(b.p),b.p.distanceTo(c.p),c.p.distanceTo(a.p));
 if(depth<maxDepth&&size>step&&min<th+.15){process(a,ab,ca,depth+1);process(ab,b,bc,depth+1);process(ca,bc,c,depth+1);process(ab,bc,ca,depth+1);return}
 if(max<th)return;
 if(Math.max(a.w,b.w,c.w)<th){emit(a,ab,ca);emit(ab,b,bc);emit(ca,bc,c);emit(ab,bc,ca);return}
 emit(a,b,c)}
 for(let i=0;i<ids.length;i+=3){let a=ids[i],b=ids[i+1],c=ids[i+2],mn=Math.min(pA.getY(a),pA.getY(b),pA.getY(c)),mx=Math.max(pA.getY(a),pA.getY(b),pA.getY(c));if(mn>Math.min(maxHeight,.30+1.05*spread)||mx<.01)continue;process(sv(a),sv(b),sv(c),0)}
 return ind.length-begin;
}
 // 短い毛。表面に沿って寝かせた細い三角形1枚ずつで、縁ほど多く置いて輪郭を崩す。盛り上がった塊にはしない
function addPile(count){
 const rnd=rngOf(seed),a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),n=new THREE.Vector3(),t=new THREE.Vector3(),q=new THREE.Vector3(),area=[];
 let total=0;
 for(let i=0;i<count;i+=3){a.fromArray(pos,3*ind[i]);b.fromArray(pos,3*ind[i+1]);c.fromArray(pos,3*ind[i+2]);const w=(levels[ind[i]]+levels[ind[i+1]]+levels[ind[i+2]])/3;total+=area[i/3]=b.sub(a).cross(c.sub(a)).length()/2*(1.7-sm(w,.66,.95))}
 if(!total)return 0;
 const blades=Math.min(34000,total*26000),per=blades/total,begin=ind.length;let owed=rnd();
 for(let i=0;i<count;i+=3)for(owed+=area[i/3]*per;owed>=1;owed--){
  let r=Math.sqrt(rnd()),s=rnd();const k=[1-r,r*(1-s),r*s],at=(src,m,out)=>{for(let e=0;e<m;e++)out[e]=k[0]*src[m*ind[i]+e]+k[1]*src[m*ind[i+1]+e]+k[2]*src[m*ind[i+2]+e];return out};
  a.fromArray(at(pos,3,[]));n.fromArray(at(norm,3,[])).normalize();const uv=at(uvs,2,[]),angle=rnd()*2*Math.PI,long=.007+.010*rnd()*rnd(),wide=.0011+.0010*rnd();
  // 向きはばらけさせつつ、全体としては下へ垂らす
  t.set(Math.cos(angle),-.55,Math.sin(angle)).addScaledVector(n,-t.dot(n)).normalize();q.crossVectors(n,t);
  const id=pos.length/3,tip=.45+.35*rnd();
  for(const [x,y,z] of [[wide,0,-.001],[-wide,0,-.001],[0,long*Math.sqrt(1-tip*tip),long*tip]]){b.copy(a).addScaledVector(q,x).addScaledVector(t,y).addScaledVector(n,z);pos.push(b.x,b.y,b.z);norm.push(n.x,n.y,n.z);bindings.push(bindings[ind[i]]);levels.push(1)}
  const du=.0035;uvs.push(uv[0],uv[1],uv[0]+du,uv[1],uv[0]+du/2,uv[1]+du*3);
  ind.push(id,id+1,id+2);
 }
 return ind.length-begin;
}
 // 厚い苔と、その外側の「苔が薄く付いた樹皮」（樹皮と同じUV）。後者が縁をぼかし、苔と樹皮をつなぐ
 let thick=addShell({th:.64,step:.016,maxDepth:0,scale:uvScale,lift:w=>.0012+.0048*sm(w,.64,1.0)});
 thick+=addPile(thick);
 const thin=addShell({th:.24,end:.70,step:.05,maxDepth:0,scale:1,lift:()=>.0006});
 const shell=new THREE.BufferGeometry();shell.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));shell.setAttribute('normal',new THREE.Float32BufferAttribute(norm,3));shell.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));shell.setIndex(ind);shell.computeBoundingSphere();setBindings(shell,bindings);
 if(thick)shell.addGroup(0,thick,0);
 if(thin)shell.addGroup(thick,thin,1);
 shell.userData.mossBuildMs=performance.now()-started;
 return shell;
}
