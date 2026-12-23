/* Opaque moss mesh generation. The source timber geometry is read-only.
   Distribution is computed once in wood space; no material blend at runtime. */
function buildOpaqueMoss(sourceWood, hh, age, seed, spread=4, options={}){
 const started=performance.now();
 const R=Math.sqrt(hh.length/4),maxHeight=options.height??4.5,density=options.density??1,dryRidge=options.dryRidge??0;
 if(!sourceWood.index || !sourceWood.attributes.uv || !Number.isInteger(R)) throw Error('Invalid moss source');
 const maturity=THREE.MathUtils.smoothstep(age,15,options.fullAge??60);
 const hist=new Uint32Array(256);for(let i=0;i<hh.length;i+=4)hist[hh[i]]++;
 const rngOf=n=>{let x=(n|0)+0x6d2b79f5|0;return()=>{x=x+0x6d2b79f5|0;let t=Math.imul(x^x>>>15,1|x);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}};
 const quant=p=>{let ct=0;for(let i=0;i<256;i++){ct+=hist[i];if(ct>=p*R*R)return i/255}return 1};
 const low=quant(.27),high=quant(.72),rankOf=new Float32Array(256);{let ct=0;for(let i=0;i<256;i++){rankOf[i]=(ct+hist[i]/2)/(R*R);ct+=hist[i]}}
 const barkAt=(x,y)=>hh[(Math.floor(frac(-y)*R)%R*R+Math.floor(frac(x)*R)%R)*4];   // 樹皮の高さ（0〜255）。板の上ほど大きい
 const rot=sourceWood.attributes.aUV2,pA=sourceWood.attributes.position,nA=sourceWood.attributes.normal,uA=sourceWood.attributes.uv,ids=sourceWood.index.array;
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
  // 根の筋が立つ樹種では、乾きやすい筋の背を避けて谷に集める。背にもむらの濃い所だけは残す
  const fray=.6*sn(x*15+2,y*11,z*15+6)+.4*sn(x*31,y*23+9,z*31);
  const settle=1-dryRidge*(1-sm(dent+.55*(broad-.5)+.75*(fray-.5),-.02,.88))*(.62+.38*sm(y,.03,.35));
  const place=settle*sm(.50*wet+.24*top*wet+.30*dent*(.35+.65*wet)+.22*shade*(.3+.7*wet)+.70*(broad-.5),.10,1);
  if(place<=0)return 0;
  const h=barkAt(uv.x,uv.y)/255,crack=1-sm(h,low,high);
  const grain=.55*sn(x*46,y*46,z*46)+.45*sn(x*103,y*103,z*103);
  return place*(.52+.42*crack+.24*fray+.38*grain)*1.12*maturity*density*sm(y,-.02,.08)*(1-sm(hy,.85,1.35))*(1-sm(y,maxHeight-Math.min(.15,maxHeight*.25),maxHeight))}

 // 骨の重みは、実際に面へ使う頂点だけで計算する
 class Spot{constructor(p,n,uv,dent,bind){this.p=p;this.n=n;this.uv=uv;this.dent=dent;this.bind=bind;this.w=mossW(p,n,uv,dent)}get binding(){return this.bound??=this.bind()}}
 const vCache=new Map(),mixV=(a,b,t)=>new Spot(a.p.clone().lerp(b.p,t),a.n.clone().lerp(b.n,t).normalize(),a.uv.clone().lerp(b.uv,t),lerp(a.dent,b.dent,t),()=>mixBinding(a.binding,b.binding,t));
function sv(i){let v=vCache.get(i);if(v)return v;let p=new THREE.Vector3().fromBufferAttribute(pA,i),n=new THREE.Vector3().fromBufferAttribute(nA,i).normalize(),uv=new THREE.Vector2().fromBufferAttribute(uA,i);v=new Spot(p,n,uv,hollow(i),()=>vertexBinding(i));vCache.set(i,v);return v}
 const pos=[],norm=[],uvs=[],ind=[],bindings=[],levels=[],colors=[],tones=[];
 // 苔の色（0：谷や日陰の暗い緑、1：上面や日なたの明るい黄緑）と、枯れて茶色くなった割合。位置と形だけで決めるので、UVの継ぎ目で途切れない
 function shade(p,n,dent){const {x,y,z}=p,patch=.6*sn(x*3.7+11,y*3.7+5,z*3.7+2)+.4*sn(x*11+3,y*11,z*11+8);
  const tone=.42+1.15*(patch-.5)+.24*sm(n.y,-.1,.8)+.14*sm(-n.x*shadeX-n.z*shadeZ,-.3,.8)-.34*dent;
  return {tone:Math.min(1,Math.max(0,tone)),dry:sm(sn(x*5.3+21,y*5.3+17,z*5.3+4),.62,.86)}}
 const DARK=[.78,.80,.82],LIGHT=[1.75,1.62,1.05],DRY=[1.7,1.08,1.1];
 // 苔の濃さを4段階に分け、樹皮の面に沿って切り出す。UVは樹皮と同じ。段階の境目は同じ頂点を通るので隙間が出ない
 const COVER=options.cover??[.20,.36,.52,.68];
 // 濃い所ほど厚く、こんもりと盛る。縁は樹皮の面に戻る
 const lift=(w,p)=>.0006+sm(w,.38,.85)*(.0022+.0062*sm(.65*sn(p.x*8,p.y*8,p.z*8)+.35*sn(p.x*19,p.y*19,p.z*19),.28,.72));
function addShell(th,end){
 const cache=new Map(),begin=ind.length;
 function add(v){const p=v.p.clone().addScaledVector(v.n,lift(v.w,v.p)),key=[p.x,p.y,p.z,v.uv.x,v.uv.y,v.n.x,v.n.y,v.n.z].map(x=>Math.round(x*100000)).join(',');let id=cache.get(key);if(id===undefined){id=pos.length/3;cache.set(key,id);pos.push(p.x,p.y,p.z);norm.push(v.n.x,v.n.y,v.n.z);uvs.push(v.uv.x,v.uv.y);bindings.push(v.binding);levels.push(v.w);
   const {tone,dry}=shade(v.p,v.n,v.dent),full=sm(v.w,.36,.76);tones.push(tone,dry);for(let k=0;k<3;k++)colors.push(lerp(1,lerp(lerp(DARK[k],LIGHT[k],tone),DRY[k],.75*dry),full))}return id}
 function clip(poly,edge,sign){let result=[];for(let i=0;i<poly.length;i++){let a=poly[i],b=poly[(i+1)%poly.length],va=(a.w-edge)*sign,vb=(b.w-edge)*sign;if(va>=0)result.push(a);if((va<0&&vb>=0)||(va>=0&&vb<0)){let p=mixV(a,b,va/(va-vb));p.w=edge;result.push(p)}}return result}
 for(let i=0;i<ids.length;i+=3){
  const a=ids[i],b=ids[i+1],c=ids[i+2],mn=Math.min(pA.getY(a),pA.getY(b),pA.getY(c)),mx=Math.max(pA.getY(a),pA.getY(b),pA.getY(c));if(mn>Math.min(maxHeight,.30+1.05*spread)||mx<.01)continue;
  // 腐朽した空洞の内側はふさがない。若い萌芽（x=-9）と、樹皮の落ちる枯れ枝（x=9）にも付けない
  if(rot&&[a,b,c].some(i=>rot.getZ(i)>.5 ? Math.hypot(rot.getX(i),rot.getY(i))<1.25 : Math.abs(rot.getX(i))>5))continue;
  const tri=[sv(a),sv(b),sv(c)];if(tri.every(v=>v.w<th)||tri.every(v=>v.w>=end))continue;
  const poly=clip(clip(tri,th,1),end,-1);if(poly.length<3)continue;
  const u=add(poly[0]);for(let k=1;k<poly.length-1;k++){const v=add(poly[k]),w=add(poly[k+1]);if(u!==v&&u!==w&&v!==w){const e=new THREE.Vector3().fromArray(pos,3*v).sub(new THREE.Vector3().fromArray(pos,3*u)),f=new THREE.Vector3().fromArray(pos,3*w).sub(new THREE.Vector3().fromArray(pos,3*u));if(e.cross(f).lengthSq()>1e-15)ind.push(u,v,w)}}
 }
 return ind.length-begin;
}
 // 短い毛。表面に沿って寝かせた細い三角形1枚ずつ。苔の薄い所から短くまばらに生え、濃い所ほど長く密になる。
 // UVは毛だけの色見本（横：色、縦：根元から先）を指す。場所ごとの色むらは下の苔と同じ式（shade）で決める
// 盛り上がりに合わせて面の向きを作り直す。薄い所は樹皮の凹凸のまま残す
function reliefNormals(){
 const spots=new Map(),at=i=>[0,1,2].map(k=>Math.round(pos[3*i+k]*50000)).join(),near=levels.map((_,i)=>{const k=at(i);let v=spots.get(k);if(!v)spots.set(k,v=new THREE.Vector3());return v});
 const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
 for(let i=0;i<ind.length;i+=3){a.fromArray(pos,3*ind[i]);b.fromArray(pos,3*ind[i+1]).sub(a);c.fromArray(pos,3*ind[i+2]).sub(a);b.cross(c);for(let k=0;k<3;k++)near[ind[i+k]].add(b)}
 for(const v of spots.values())v.normalize();
 for(let i=0;i<levels.length;i++)a.fromArray(norm,3*i).lerp(near[i],.85*sm(levels[i],.40,.70)).normalize().toArray(norm,3*i);
}
function addPile(count){
 const rnd=rngOf(seed),a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),n=new THREE.Vector3(),t=new THREE.Vector3(),q=new THREE.Vector3(),area=[],level=i=>(levels[ind[i]]+levels[ind[i+1]]+levels[ind[i+2]])/3;
 let total=0;
 for(let i=0;i<count;i+=3){a.fromArray(pos,3*ind[i]);b.fromArray(pos,3*ind[i+1]);c.fromArray(pos,3*ind[i+2]);total+=area[i/3]=b.sub(a).cross(c.sub(a)).length()/2*(.06+.94*sm(level(i),.34,.74))}
 if(!total)return 0;
 const blades=Math.min(60000,total*56000),per=blades/total,begin=ind.length;let owed=rnd();
 for(let i=0;i<count;i+=3)for(owed+=area[i/3]*per;owed>=1;owed--){
  let r=Math.sqrt(rnd()),s=rnd();const k=[1-r,r*(1-s),r*s],at=(src,m,out)=>{for(let e=0;e<m;e++)out[e]=k[0]*src[m*ind[i]+e]+k[1]*src[m*ind[i+1]+e]+k[2]*src[m*ind[i+2]+e];return out};
  // 毛も割れの底から先に埋め、高い板は苔が濃い所まで残す
  const [u,v]=at(uvs,2,[]);if(rankOf[barkAt(u,v)]>.06+1.06*sm(level(i),.24,.86)+.16*(rnd()-.5))continue;
  a.fromArray(at(pos,3,[]));n.fromArray(at(norm,3,[])).normalize();
  // 数cmの束ごとに向きと長さをそろえ、束の間に濃淡を作る
  const tuft=sn(a.x*41+7,a.y*41,a.z*41),angle=(1.3*sn(a.x*13,a.y*13+5,a.z*13)+tuft+.55*rnd())*2*Math.PI,full=sm(level(i),.30,.95),long=(.005+.012*full)*(.45+.7*tuft+.5*rnd()),wide=(.0009+.0011*full)*(.7+.6*rnd());
  // 向きはばらけさせつつ、全体としては下へ垂らす
  t.set(Math.cos(angle),-.55,Math.sin(angle)).addScaledVector(n,-t.dot(n)).normalize();q.crossVectors(n,t);
  const id=pos.length/3,tip=Math.min(.45+.4*rnd(),.0099/long),[own,dry]=at(tones,2,[]);
  const tone=rnd()<.7*dry+.02 ? .86+.12*rnd() : .02+.74*Math.min(1,Math.max(0,own+.5*(tuft-.5)+.34*(rnd()-.5)));
  for(const [x,y,z,v] of [[wide,0,-.001,0],[-wide,0,-.001,0],[0,long*Math.sqrt(1-tip*tip),long*tip,1]]){b.copy(a).addScaledVector(q,x).addScaledVector(t,y).addScaledVector(n,z);pos.push(b.x,b.y,b.z);norm.push(n.x,n.y,n.z);uvs.push(tone,v);bindings.push(bindings[ind[i]]);colors.push(1,1,1)}
  ind.push(id,id+1,id+2);
 }
 return ind.length-begin;
}
 const counts=COVER.map((th,k)=>addShell(th,COVER[k+1]??Infinity));
 reliefNormals();
 counts.push(addPile(ind.length));
 const shell=new THREE.BufferGeometry();shell.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));shell.setAttribute('normal',new THREE.Float32BufferAttribute(norm,3));shell.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));shell.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));shell.setIndex(ind);shell.computeBoundingSphere();setBindings(shell,bindings);
 counts.reduce((start,n,k)=>{if(n)shell.addGroup(start,n,k);return start+n},0);
 shell.userData.mossBuildMs=performance.now()-started;
 return shell;
}
const mossHeightCache=new Map();
// 苔の付き方を決める樹皮の高さ。height（松の高さの画像）があればそれを、なければ形の側の樹皮の高さを使う
function mossBarkField({name,age,height}){
 if(height)return height;
 const key=BARK2.materialName(name,age);
 if(!mossHeightCache.has(key)){
  const size=128,h=BARK2.meshHeight(key,size),rgba=new Uint8Array(h.length*4);
  let min=Infinity,max=-Infinity;
  for(const v of h){if(v<min)min=v;if(v>max)max=v;}
  for(let i=0;i<h.length;i++)rgba[i*4]=Math.round((h[i]-min)/Math.max(1e-6,max-min)*255);
  mossHeightCache.set(key,rgba);
 }
 return mossHeightCache.get(key);
}
// 枝のメッシュ wood に付く苔。args の先頭は mossBarkField の引数（高さの配列をそのまま渡してもよい）
function mossOn(wood,[bark,...rest]){
 return buildOpaqueMoss(wood,bark.name?mossBarkField(bark):bark,...rest);
}
