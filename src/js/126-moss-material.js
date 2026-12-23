/* Moss assets are shared across generated trees and retained across rebuilds. */
// 苔の材質。先の4つは樹皮と同じUVで、苔が割れの底から順に広がった樹皮の画像（薄い順）。最後は短い毛
const MOSS_COVER = [.2,.45,.7,.96];
const MOSS_MATS = [...MOSS_COVER,0].map(thick=>(thick?scatterPatch:m=>m)(windPatch(new THREE.MeshStandardMaterial({color:0xffffff,roughness:.95,metalness:0,vertexColors:true,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}),false)));
for(const m of MOSS_MATS)m.userData.faceOffset=-1;
const mossBladeMat = MOSS_MATS.at(-1);
const mossDepth = windPatch(new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,side:THREE.DoubleSide}),false);
{const wire=wireFade(windPatch(new THREE.MeshBasicMaterial({...wireOpt,side:THREE.DoubleSide}),false));for(const m of MOSS_MATS)WIRE.set(m,wire);}
let mossMesh=null,mossAssets=null,mossPending=null;
async function mossCanvas(file,size){
 const img=new Image();img.src=window.__BARKTEX__?.[file]||'bark/'+file;
 await img.decode();
 if(img.naturalWidth!==size||img.naturalHeight!==size)throw Error('Invalid moss image: '+file);
 const c=document.createElement('canvas');c.width=c.height=size;c.getContext('2d').drawImage(img,0,0);
 return c;
}
function mossTextures(){
 if(mossAssets)return Promise.resolve(mossAssets);
 if(!mossPending)mossPending=(async()=>{
  const [base,normal,height]=await Promise.all([mossCanvas('moss-base.png',512),mossCanvas('moss-normal.png',512),mossCanvas('moss-pine-height.jpg',1024)]);
  const tex=(canvas,color)=>{const t=new THREE.CanvasTexture(canvas);t.anisotropy=4;if(color)t.colorSpace=THREE.SRGBColorSpace;return t};
  mossAssets={base,normal,blades:tex(mossBladeColors(),true),height:height.getContext('2d').getImageData(0,0,1024,1024).data};
  syncMossMaterial();return mossAssets;
 })().finally(()=>{mossPending=null;});
 return mossPending;
}
// 毛の色見本。横は暗い緑から明るい緑、右端で枯れ色。縦は根元（下）ほど暗い
function mossBladeColors(){
 const c=document.createElement('canvas');c.width=128;c.height=32;
 const g=c.getContext('2d'),px=g.createImageData(128,32),stops=[[30,44,16],[52,74,20],[88,112,30],[134,152,52],[124,104,56]];
 for(let y=0;y<32;y++)for(let x=0;x<128;x++){
  const s=x/127*(stops.length-1),k=Math.min(stops.length-2,Math.floor(s)),gain=1.18-.68*(y/31);
  for(let e=0;e<3;e++)px.data[4*(128*y+x)+e]=THREE.MathUtils.lerp(stops[k][e],stops[k+1][e],s-k)*gain;
  px.data[4*(128*y+x)+3]=255;
 }
 g.putImageData(px,0,0);return c;
}
// 樹皮の画像に苔を重ねた4段階の画像。覆う順番はどの段階も同じ（暗い割れの底から）なので、段階の境目が線にならない
const MOSS_REPEAT=8, mossBarkCache=new WeakMap();
function mossyBarks(map,normal){
 if(mossBarkCache.has(map))return mossBarkCache.get(map);
 const size=map.width,n=size*size;
 const canvas=()=>{const c=document.createElement('canvas');c.width=c.height=size;return c};
 const read=draw=>{const g=canvas().getContext('2d',{willReadFrequently:true});draw(g);return g.getImageData(0,0,size,size)};
 const tile=src=>read(g=>{const w=size/MOSS_REPEAT;for(let y=0;y<MOSS_REPEAT;y++)for(let x=0;x<MOSS_REPEAT;x++)g.drawImage(src,x*w,y*w,w,w)}).data;
 const moss=tile(mossAssets.base),bark=read(g=>g.drawImage(map,0,0)).data,lum=new Float32Array(n);
 const mossN=tile(mossAssets.normal),barkN=normal&&read(g=>g.drawImage(normal,0,0,size,size)).data;
 for(let i=0;i<n;i++)lum[i]=.2126*bark[4*i]+.7152*bark[4*i+1]+.0722*bark[4*i+2];
 const near=tileBlur(lum,size,2,2),wide=tileBlur(lum,size,30,30),field=near.map((v,i)=>wide[i]-v+.35*(moss[4*i+1]-90));
 const sorted=Float32Array.from({length:4096},(_,i)=>field[Math.floor(i*n/4096)]).sort(),soft=(sorted[3480]-sorted[615])*.3;
 const texture=(data,srgb)=>{const c=canvas();c.getContext('2d',{willReadFrequently:true}).putImageData(new ImageData(data,size,size),0,0);const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=8;if(srgb)t.colorSpace=THREE.SRGBColorSpace;return t};
 // 松は割れが深いので、一番厚い所でも板の背を残し、緑を暗めにして割れの陰になじませる
 const cherry=P.species==='サクラ', pine=P.species==='マツ', tone=pine||P.species==='スギ'?[.68,.76,.74]:[.80,.91,.90];
 // 桜は、苔の縁が樹皮の割れ目から少しずつ始まるよう、薄い段ほど少なくし、下地の染みも弱める
 const list=(cherry?[.13,.4,.68,.96]:MOSS_COVER).map(thick=>{
  const cover=pine?thick*.76:P.species==='スギ'?thick*.72:thick;
  const d=new Uint8ClampedArray(4*n),N=new Uint8ClampedArray(4*n),edge=cover<1?sorted[Math.floor((1-cover)*4095)]:-Infinity;
  for(let i=0;i<n;i++){
   const t=THREE.MathUtils.smoothstep(field[i],edge-soft,edge+soft),stain=cherry?.42*cover+.03:.34*cover+.14;   // 苔の手前は、湿った土っぽい茶緑の樹皮
   for(let k=0;k<3;k++){
    const damp=bark[4*i+k]+(lum[i]*[.66,.60,.34][k]-bark[4*i+k])*stain;
    const green=(moss[4*i+k]*.86+moss[4*i+1]*.06)*tone[k];
    d[4*i+k]=damp+(green-damp)*t;
    N[4*i+k]=(barkN?barkN[4*i+k]:[128,128,255][k])*(1-.7*t)+mossN[4*i+k]*.7*t;
   }
   d[4*i+3]=N[4*i+3]=255;
  }
  return {map:texture(d,true),normal:texture(N,false)};
 });
 mossBarkCache.set(map,list);return list;
}
// 乾きやすい根の筋の背を避けて、谷に苔を集める度合い（125）
const MOSS_DRY_RIDGE={sakura:.9,matsu:.85,keyaki:.9,sugi:.72};
// 苔の付く量の倍率。なめらかなケヤキの樹皮には薄くまばらに付ける
const MOSS_AMOUNT={keyaki:.45,sugi:.72};
const mossHeightCache=new Map();
function mossBarkField(name,age,assets){
 if(name==='matsu')return assets.height;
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
function syncMossMaterial(){
 const textured=!!(P.textures && mossAssets && barkMat.map);
 const bark=textured&&mossMesh&&BARK_MATS[mossMesh.userData.barkStage];
 const barks=bark?mossyBarks((bark.map||barkMat.map).image,(bark.normalMap||barkMat.normalMap)?.image):null;
 MOSS_MATS.forEach((m,k)=>{
  const map=m===mossBladeMat?(barks?mossAssets.blades:null):barks?.[k].map??null,normal=barks?.[k]?.normal??null;
  if(m.map===map&&m.normalMap===normal)return;
  m.map=map;m.normalMap=normal;m.normalScale.copy(barkMat.normalScale);m.needsUpdate=true;
 });
 for(const m of MOSS_MATS)m.color.set(!textured?PLAIN_COLOR:m===mossBladeMat&&P.species==='マツ'?0xc4c8bc:0xffffff);
 if(mossMesh)mossMesh.visible=!uvChecker.cells;
}
// 根元で一番広く使われている樹皮の段階。苔の下に見える樹皮を、周りの樹皮とそろえる
function lowBarkStage(g){
 const count=[0,0,0,0],p=g.attributes.position,ids=g.index.array;
 for(const {start,count:n,materialIndex} of g.groups)for(let i=start;i<start+n;i+=3){const y=p.getY(ids[i]);if(y>0&&y<.5)count[materialIndex]++}
 return count.indexOf(Math.max(...count));
}
function clearMoss(){
 if(!mossMesh)return;
 mossMesh.removeFromParent();mossMesh.geometry.dispose();mossMesh=null;
}
function attachMoss(geometry,wood){
 if(!geometry)return;
 if(!geometry.index?.count){geometry.dispose();return}
 mossMesh=new THREE.SkinnedMesh(geometry,MOSS_MATS);
 mossMesh.userData.barkStage=lowBarkStage(wood.geometry);
 wood.add(mossMesh);mossMesh.updateMatrixWorld(true);mossMesh.bind(wood.skeleton,wood.bindMatrix);
 mossMesh.frustumCulled=false;mossMesh.castShadow=false;mossMesh.receiveShadow=true;mossMesh.customDepthMaterial=mossDepth;
 syncMossMaterial();
}
