/* Moss assets are shared across generated trees and retained across rebuilds. */
// 苔の材質。縁（薄い所をアルファ抜き）、濃い所（不透明）、短い毛の順。縁と濃い所は同じ画像を、樹皮と同じUVで貼る
const MOSS_CUT=.5, MOSS_MATS = [MOSS_CUT,0,0].map(alphaTest=>windPatch(new THREE.MeshStandardMaterial({color:0xffffff,roughness:.95,metalness:0,alphaTest,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}),false));
for(const m of MOSS_MATS)m.userData.faceOffset=-1;
const mossFullMat = MOSS_MATS[1], mossBladeMat = MOSS_MATS[2];
const mossDepth = windPatch(new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,side:THREE.DoubleSide}),false);
{const wire=wireFade(windPatch(new THREE.MeshBasicMaterial({...wireOpt,side:THREE.DoubleSide}),false));for(const m of MOSS_MATS)WIRE.set(m,wire);}
let mossMesh=null,mossAssets=null,mossPending=null;
async function mossCanvas(file,size){
 const img=await loadPicture(window.__BARKTEX__?.[file]||'bark/'+file);
 if(img.width!==size||img.height!==size)throw Error('Invalid moss image: '+file);
 return drawSquare(img,size);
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
// 樹皮の画像（canvas）ごとの苔のテクスチャ { map, normal }。抜き模様を樹皮の割れに合わせるため、樹皮ごとに作る。作っている間は null
const mossBarkCache=new WeakMap();
async function mossOnBark(map){
 if(!mossBarkCache.has(map))mossBarkCache.set(map,{look:null,job:paintPictures('moss',P.species,async()=>{
  const [a,b,c]=await Promise.all([map,mossAssets.base,mossAssets.normal].map(x=>createImageBitmap(x)));
  return {map:a,moss:b,mossNormal:c};
 }).then(async ([made])=>{
  const look={map:barkTexture(made.map,true),normal:barkTexture(made.normal)};
  await uploadTextures([look.map,look.normal]);
  mossBarkCache.get(map).look=look;
 })});
 await mossBarkCache.get(map).job;
}
// 樹皮の段階 stage に合わせた苔の画像を用意する。樹皮の画像がまだなら何もしない（届いたときに syncMossMaterial が頼む）
async function readyMoss(stage){
 const bark=BARK_MATS[stage],map=(bark.map||barkMat.map)?.image;
 if(P.textures&&mossAssets&&map)await mossOnBark(map);
}
// 乾きやすい根の筋の背を避けて、谷に苔を集める度合い（125）
const MOSS_DRY_RIDGE={sakura:.9,matsu:.85,keyaki:.9,sugi:.72,momiji:.9};
// 苔の付く量の倍率。なめらかなケヤキの樹皮には薄くまばらに付ける
const MOSS_AMOUNT={keyaki:.45,sugi:.72,momiji:.35};
function syncMossMaterial(){
 const textured=!!(P.textures && mossAssets && barkMat.map);
 const bark=textured&&mossMesh&&BARK_MATS[mossMesh.userData.barkStage];
 const made=bark?mossBarkCache.get((bark.map||barkMat.map).image):null, look=made?.look??null;
 if(bark&&!made)readyMoss(mossMesh.userData.barkStage).then(()=>{syncMossMaterial();invalidate();},e=>console.warn('Moss texture unavailable',e));
 for(const m of MOSS_MATS){
  const blade=m===mossBladeMat,slot=blade?'mossBlade':'moss',map=mapSwap.use(slot,'map',look&&(blade?mossAssets.blades:look.map)),normal=mapSwap.use(slot,'normalMap',blade?null:look?.normal??null);
  if(m.map===map&&m.normalMap===normal)continue;
  m.map=map;m.normalMap=normal;m.normalScale.copy(barkMat.normalScale);m.needsUpdate=true;
 }
 for(const m of MOSS_MATS)m.color.set(!textured?PLAIN_COLOR:m===mossBladeMat&&P.species==='マツ'?0xc4c8bc:0xffffff);
 if(mossMesh)mossMesh.visible=!uvChecker.cells&&(!P.textures||!!look);   // 画像が届くまでは真っ白なので出さない
}
// 根元で一番広く使われている樹皮の段階。苔の下に見える樹皮を、周りの樹皮とそろえる
function lowBarkStage(g){
 const count=[0,0,0,0],p=g.attributes.position,ids=g.index.array;
 for(const {start,count:n,materialIndex} of g.groups)for(let i=start;i<start+n;i+=3){const y=p.getY(ids[i]);if(materialIndex<4&&y>0&&y<.5)count[materialIndex]++}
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
 mossMesh.frustumCulled=false;mossMesh.boundingSphere=wood.boundingSphere;mossMesh.castShadow=false;mossMesh.receiveShadow=true;mossMesh.customDepthMaterial=mossDepth;
 syncMossMaterial();
}
