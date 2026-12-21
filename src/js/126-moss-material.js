/* Moss assets are shared across generated trees and retained across rebuilds. */
const mossMat = windPatch(new THREE.MeshStandardMaterial({color:0xffffff,roughness:.97,metalness:0,normalScale:new THREE.Vector2(.85,.85),side:THREE.DoubleSide}),false);
const mossDepth = windPatch(new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,side:THREE.DoubleSide}),false);
WIRE.set(mossMat,wireFade(windPatch(new THREE.MeshBasicMaterial({...wireOpt,side:THREE.DoubleSide}),false)));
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
  mossAssets={base:tex(base,true),normal:tex(normal,false),height:height.getContext('2d').getImageData(0,0,1024,1024).data};
  syncMossMaterial();return mossAssets;
 })().finally(()=>{mossPending=null;});
 return mossPending;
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
 mossMat.color.set(textured?0xffffff:PLAIN_COLOR);
 if(mossMesh)mossMesh.visible=!uvChecker.cells;
}
function clearMoss(){
 if(!mossMesh)return;
 mossMesh.removeFromParent();mossMesh.geometry.dispose();mossMesh=null;
}
function attachMoss(geometry,wood){
 if(!geometry)return;
 if(!geometry.index?.count){geometry.dispose();return}
 mossMesh=new THREE.SkinnedMesh(geometry,mossMat);
 wood.add(mossMesh);mossMesh.updateMatrixWorld(true);mossMesh.bind(wood.skeleton,wood.bindMatrix);
 mossMesh.frustumCulled=false;mossMesh.castShadow=false;mossMesh.receiveShadow=true;mossMesh.customDepthMaterial=mossDepth;
 syncMossMaterial();
}
