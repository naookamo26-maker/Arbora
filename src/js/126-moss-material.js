/* Moss assets are shared across generated trees and retained across rebuilds. */
const mossMat = windPatch(new THREE.MeshStandardMaterial({color:0xffffff,roughness:.97,metalness:0,normalScale:new THREE.Vector2(.85,.85),side:THREE.DoubleSide}),false);
// 苔が薄く付いた樹皮。樹皮と同じUVで、割れの底ほど緑にした樹皮の画像を貼る
const mossThinMat = windPatch(new THREE.MeshStandardMaterial({color:0xffffff,roughness:.95,metalness:0,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}),false);
mossThinMat.userData.faceOffset = -1;
const MOSS_MATS = [mossMat,mossThinMat];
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
  const tex=(canvas,color)=>{const t=new THREE.CanvasTexture(canvas);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=4;if(color)t.colorSpace=THREE.SRGBColorSpace;return t};
  const carpet=mossCarpet(base,normal);
  mossAssets={base:tex(carpet.base,true),normal:tex(carpet.normal,false),height:height.getContext('2d').getImageData(0,0,1024,1024).data};
  syncMossMaterial();return mossAssets;
 })().finally(()=>{mossPending=null;});
 return mossPending;
}
// 厚い苔の画像。同じ模様を4×4枚並べ、大きな色むら（明るい新芽、枯れた茶色、湿った暗い緑）を重ねる
const MOSS_REPEAT=4;
function mossCarpet(base,normal){
 const size=1024,step=size/MOSS_REPEAT,tile=src=>{const c=document.createElement('canvas');c.width=c.height=size;const g=c.getContext('2d',{willReadFrequently:true});for(let y=0;y<MOSS_REPEAT;y++)for(let x=0;x<MOSS_REPEAT;x++)g.drawImage(src,x*step,y*step,step,step);return {c,g}};
 const {c,g}=tile(base),px=g.getImageData(0,0,size,size),d=px.data,w=2*Math.PI/size;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const i=4*(y*size+x),a=x*w,b=y*w;
  const m=.5+.3*Math.sin(a+1.7*Math.sin(b)+.4)+.2*Math.sin(2*b+1.9*Math.sin(a+1)+2.1);
  const l=.2126*d[i]+.7152*d[i+1]+.0722*d[i+2],dry=THREE.MathUtils.smoothstep(m,.62,1)*.2,gain=.76+.36*m;
  const tint=[.86+.42*dry,.98-.08*dry,.95+.2*dry];
  for(let k=0;k<3;k++)d[i+k]=Math.min(255,(l+.86*(d[i+k]-l))*gain*tint[k]);
 }
 g.putImageData(px,0,0);
 return {base:c,normal:tile(normal).c};
}
const mossThinCache=new WeakMap();
function mossyBark(map){
 if(mossThinCache.has(map))return mossThinCache.get(map);
 const size=map.width,c=document.createElement('canvas');c.width=c.height=size;
 const g=c.getContext('2d',{willReadFrequently:true});
 for(let y=0;y<4;y++)for(let x=0;x<4;x++)g.drawImage(mossAssets.base.image,x*size/4,y*size/4,size/4,size/4);
 const moss=g.getImageData(0,0,size,size).data;g.drawImage(map,0,0);
 const px=g.getImageData(0,0,size,size),d=px.data,lum=new Float32Array(size*size);
 for(let i=0;i<lum.length;i++)lum[i]=.2126*d[4*i]+.7152*d[4*i+1]+.0722*d[4*i+2];
 const around=tileBlur(lum,size,12,12);
 for(let i=0;i<lum.length;i++){
  const t=.22+.62*THREE.MathUtils.smoothstep(around[i]-lum[i],-14,20);
  for(let k=0;k<3;k++)d[4*i+k]+=(moss[4*i+k]*.8+[.30,.34,.12][k]*lum[i]*.5-d[4*i+k])*t;
 }
 g.putImageData(px,0,0);
 const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=8;t.colorSpace=THREE.SRGBColorSpace;
 mossThinCache.set(map,t);return t;
}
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
 const textured=P.textures && mossAssets;
 const base=textured?mossAssets.base:null,normal=textured?mossAssets.normal:null;
 if(mossMat.map!==base||mossMat.normalMap!==normal){mossMat.map=base;mossMat.normalMap=normal;mossMat.needsUpdate=true;}
 const bark=P.textures && barkMat.map,thin=textured&&bark?mossyBark(bark.image):null,relief=thin?barkMat.normalMap:null;
 if(mossThinMat.map!==thin||mossThinMat.normalMap!==relief){mossThinMat.map=thin;mossThinMat.normalMap=relief;mossThinMat.normalScale.copy(barkMat.normalScale);mossThinMat.needsUpdate=true;}
 for(const m of MOSS_MATS)m.color.set(textured?0xffffff:PLAIN_COLOR);
 if(mossMesh)mossMesh.visible=!uvChecker.cells;
}
function clearMoss(){
 if(!mossMesh)return;
 mossMesh.removeFromParent();mossMesh.geometry.dispose();mossMesh=null;
}
function attachMoss(geometry,wood){
 if(!geometry)return;
 if(!geometry.index?.count){geometry.dispose();return}
 mossMesh=new THREE.SkinnedMesh(geometry,MOSS_MATS);
 wood.add(mossMesh);mossMesh.updateMatrixWorld(true);mossMesh.bind(wood.skeleton,wood.bindMatrix);
 mossMesh.frustumCulled=false;mossMesh.castShadow=false;mossMesh.receiveShadow=true;mossMesh.customDepthMaterial=mossDepth;
 syncMossMaterial();
}
