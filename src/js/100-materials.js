const barkMat = windPatch(new THREE.MeshStandardMaterial({ color: P.barkColor, roughness: 0.9 }), false);
// 若い枝・若木の樹皮。古い樹皮と同じUVと同じ仕組みで、画像だけが違う（099-young-bark.js）。面の分け方は 085-bark-joint.js
// 樹皮の材質。先頭が老木、後ろほど若い（085-bark-joint.js の groupBarkStages の段階）
const BARK_MATS = [barkMat, ...[1, 2, 3].map(() => windPatch(new THREE.MeshStandardMaterial({ color: P.barkColor, roughness: 0.9 }), false))];
// 切り口と空洞、枯れ枝の材質。画像は 099-bare-wood.js
const cutMat = windPatch(new THREE.MeshStandardMaterial({ roughness: 0.92 }), false), deadMat = windPatch(new THREE.MeshStandardMaterial({ roughness: 0.92 }), false);
const leafMat = windPatch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, side: THREE.DoubleSide }), true, true);
const MAT = { key: '' };
// 樹皮は大きい（1024px）ので別スレッド（Worker）で作り、できたら貼り替える。その間も操作は止まらない
const bark2Cache = {};
function bark2Get(name){ return name ? imageBarkGet(name) : null; }
const IMAGE_BARK = {
  matsuImage:{color:'pine-color.jpg',normal:'pine-normal.jpg',ao:'pine-ao.jpg',rough:'pine-roughness.jpg'},
  sakuraImage:{color:'sakura-basecolor.jpg',normal:'sakura-normal.png',orm:'sakura-orm.png'},
  keyakiImage:{color:'keyaki-basecolor.jpg',normal:'keyaki-normal.png',orm:'keyaki-orm.png'},
  sugiImage:{color:'sugi-basecolor.jpg',normal:'sugi-normal.png',orm:'sugi-orm.png'},
  momijiImage:{color:'momiji-basecolor.jpg',normal:'momiji-normal.jpg',orm:'momiji-orm.jpg'}
};
const bark2Name = () => {
  const name=BARK2_OF[P.species];
  return name ? name+'Image' : null;
};
// External image sets are asynchronously decoded and cached as linear/sRGB canvases.
// The original procedural height field and geometry are independent of this material.
const imageBarkPending=new Map(), imageBarkFallback=new Set();
// 回線が遅いときや、木の計算で画面の処理が詰まっているときは、読み込みに何十秒もかかる。短い時間で打ち切らず、失敗したら少し待ってやり直す
async function loadBarkImage(file){
  const url=window.__BARKTEX__?.[file] || 'bark/'+file;
  for(let attempt=0;;attempt++){
    let timer;
    try{
      const img=await Promise.race([loadPicture(url),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Bark image load timeout: '+file)),90000);})]);
      if(img.width!==img.height || img.width<512) throw new Error('Unexpected bark dimensions: '+file);
      return img;
    }catch(err){
      if(attempt===3) throw err;
      await new Promise(done=>setTimeout(done,1000*3**attempt));
    }finally{clearTimeout(timer);}
  }
}
// 樹皮の画像の加工（099-young-bark.js）を Worker に頼む。load は元の画像を用意する関数。Worker へは画像を移して渡すので、
// Worker が使えずにこちらで作り直すときは、もう一度用意する。戻り値は {map,normal,orm}（canvas）の配列
async function paintPictures(kind,name,load){
  if(!sideWorker.broken){
    try{
      const images=await load();
      const made=await sideWorker.ask({paint:kind,name,images},Object.values(images).filter(isBitmap)), out=[];
      for(const set of made.sets){
        const c={};
        for(const [k,data] of Object.entries(set)){ c[k]=data&&newCanvas(made.size); if(data) paintOn(c[k]).putImageData(new ImageData(data,made.size,made.size),0,0); await breathe(); }
        out.push(c);
      }
      return out;
    }catch(e){ console.warn('画像の加工をこのスレッドで行います',e); }
  }
  const images=await load();
  return kind==='bark' ? paintBark(name,images) : paintMoss(name,images);
}
function barkTexture(canvas,srgb){
  const t=new THREE.CanvasTexture(canvas); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.anisotropy=8;
  if(srgb) t.colorSpace=THREE.SRGBColorSpace;
  return t;
}
// GPU へ1コマに1枚ずつ送っておく。木を出すコマに全部が重なって止まるのを防ぐ
async function uploadTextures(list){
  for(const t of new Set(list)) if(t?.image){ renderer.initTexture(t); await new Promise(r=>requestAnimationFrame(r)); }
}
function imageBarkGet(name){
  if(Object.hasOwn(bark2Cache,name)) return bark2Cache[name];
  if(!imageBarkPending.has(name)){
    const job=(async()=>{
      const sets=await paintPictures('bark',name,async()=>{
        const files=Object.entries(IMAGE_BARK[name]);
        return Object.fromEntries(await Promise.all(files.map(async([k,file])=>[k,await loadBarkImage(file)])));
      });
      const [old,...younger]=sets.map(s=>({map:barkTexture(s.map,true),normal:barkTexture(s.normal),orm:barkTexture(s.orm)}));
      if(bark2Name()===name) await uploadTextures([old,...younger].flatMap(s=>[s.map,s.normal,s.orm]));
      return {...old,younger,dead:{...old,map:barkTexture(deadBarkImage(old.map.image),true)},cut:barkTexture(cutWoodImage(old.map.image),true)};
    })().catch(e=>{
      console.warn('Image bark unavailable; using plain material:',name,e);
      imageBarkFallback.add(name);
      return null;
    }).then(value=>{
      bark2Cache[name]=value;imageBarkPending.delete(name);
      if(bark2Name()===name){MAT.key='';applyTextures();if(imageBarkFallback.has(name)) $('msg').textContent='樹皮の画像を読み込めなかったため、簡易な樹皮で表示しています。通信を確かめて、ページを開き直してください。';}
    });
    imageBarkPending.set(name,job);
  }
  return null;
}
// テクスチャなし表示の色。PBRの質感確認用に、樹皮・葉・花を同じ無彩色にする（樹種の色・葉の色・色ムラは入れない）
const PLAIN_COLOR = 0xbdbdbd;
// 画面の樹皮の色。テクスチャなしは無彩色。barkTint() は書き出し（FBX）用の本来の色なので変えない
function setMatColors(){
  for(const m of [...BARK_MATS,deadMat]) m.color.copy(P.textures ? barkTint() : new THREE.Color(PLAIN_COLOR));
  const cut=mapSwap.use('cut','map',(P.textures && bark2Get(bark2Name())?.cut) || null);
  if(cutMat.map!==cut){ cutMat.map=cut; cutMat.needsUpdate=true; }
  cutMat.color.set(!P.textures ? PLAIN_COLOR : cut ? 0xffffff : P.barkColor);
  leafMat.color.set(P.textures ? 0xffffff : PLAIN_COLOR);
  U.uPlain.value = P.textures ? 0 : 1;
  syncMossMaterial();
}
function barkTint(){
  return new THREE.Color(barkMat.map ? '#ffffff' : P.barkColor);
}
/* 松の枝先の画像。針葉・軸・冬芽は1つの材質なので、1枚に並べて塗り分ける（桜の花の画像と同じ考え方。透過は使わない）。
   左の4分の3が針葉で、色味の違う3列。基部は葉鞘の淡い茶、先はわずかに黄ばむ。右端は下から若い軸の赤茶、枯れた古い針葉の茶、冬芽の白。
   ここに葉の色まで入れておき、小枝ごとの色ムラ（112 の colorLeaves）はこの画像への倍率として掛ける */
const pineLeafMaps=new Map();
function pineLeafMap(){
  if(pineLeafMaps.has(P.leafColor)) return pineLeafMaps.get(P.leafColor);
  const c=document.createElement('canvas'), size=256, g=c.getContext('2d'), R=rng(77);
  c.width=c.height=size;
  const mix=(hex,to,k)=>'#'+new THREE.Color(hex).lerp(new THREE.Color(to),k).getHexString();
  const tones=[mix(P.leafColor,'#26402a',.55),mix(P.leafColor,'#2f4a2c',.3),mix(P.leafColor,'#6d7c40',.25)];
  tones.forEach((tone,k)=>{
    const f=g.createLinearGradient(0,size,0,0);
    f.addColorStop(0,'#6f5e48');f.addColorStop(.04,'#6f5e48');f.addColorStop(.09,mix(tone,'#223a22',.25));f.addColorStop(.5,tone);f.addColorStop(.93,mix(tone,'#93a05a',.16));f.addColorStop(1,'#8f8450');
    g.fillStyle=f;g.fillRect(k*size/4,0,size/4,size);
  });
  for(let i=0;i<150;i++){g.fillStyle=R()<.5?'rgba(255,255,230,.05)':'rgba(0,20,0,.06)';g.fillRect(Math.floor(.75*size*R()),0,1+Math.floor(2*R()),size*.93);}
  g.fillStyle='#d9d0c0';g.fillRect(.75*size,0,size/4,size/3);
  g.fillStyle='#7a6142';g.fillRect(.75*size,size/3,size/4,size/3);
  g.fillStyle='#5d4738';g.fillRect(.75*size,size*2/3,size/4,size/3);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;
  pineLeafMaps.set(P.leafColor,t);surfaceTextures.add(t);
  return t;
}
/* 杉の小枝の画像。左の4分の1が針葉2色（下が基部、先はわずかに黄ばむ）、中央の半分が針葉で覆われた枝の面、右端の下半分が若い軸、上半分が雄花。
   枝の面は、先を向いた針葉を1本ずつ描き、奥を暗くする。遠目に1枚の帯で描いても、のっぺりした笹の葉に見えないようにする */
const cedarLeafMaps=new Map();
function cedarLeafMap(){
  if(cedarLeafMaps.has(P.leafColor)) return cedarLeafMaps.get(P.leafColor);
  const c=document.createElement('canvas'), size=256, g=c.getContext('2d'), R=rng(91);
  c.width=c.height=size;
  const mix=(hex,to,k)=>'#'+new THREE.Color(hex).lerp(new THREE.Color(to),k).getHexString(), base=P.leafColor;
  [mix(base,'#24381f',.35),mix(base,'#7f9048',.12)].forEach((tone,k)=>{
    const f=g.createLinearGradient(0,size,0,0);
    f.addColorStop(0,mix(tone,'#1d2c18',.45));f.addColorStop(.35,tone);f.addColorStop(.85,mix(tone,'#a3ad62',.12));f.addColorStop(1,'#7c7f45');
    g.fillStyle=f;g.fillRect(k*size/8,0,size/8,size);
  });
  g.fillStyle=mix(base,'#18240f',.34);g.fillRect(size/4,0,size/2,size);
  g.save();g.beginPath();g.rect(size/4,0,size/2,size);g.clip();
  for(let i=0;i<230;i++){   // 根元側から順に重ねる
    const y=size*(1.04-1.1*i/230), side=R()*2-1, x=size*(.5+.13*side), len=26+12*R(), lean=(.75*side+.25*(R()-.5))*len;
    const f=g.createLinearGradient(x,y,x+lean,y-len), tone=mix(mix(base,'#24381f',.25*R()),'#8a9a4c',.30*R());
    f.addColorStop(0,mix(tone,'#18240f',.28));f.addColorStop(.6,tone);f.addColorStop(1,mix(tone,'#a3ad62',.3));
    g.fillStyle=f;g.beginPath();g.moveTo(x-3.2,y);g.quadraticCurveTo(x+lean*.75-3,y-len*.45,x+lean,y-len);g.quadraticCurveTo(x+lean*.75+4,y-len*.35,x+3.2,y);g.fill();
  }
  g.restore();
  g.fillStyle='#7f7a42';g.fillRect(.75*size,0,size/4,size/2);
  g.fillStyle=mix(base,'#4a4526',.45);g.fillRect(.75*size,size/2,size/4,size/2);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;
  cedarLeafMaps.set(P.leafColor,t);surfaceTextures.add(t);
  return t;
}
const BARK_NORMAL={matsuImage:1.3};
// 葉の画像：photo は法線・粗さの画像を持つ広葉樹、drawn は葉の色から描く針葉
const leafLook = () => ({ photo: !(P.species==='サクラ' && P.blossom) && !SPECIES[P.species].needle && SPECIES[P.species].kind === 'sim',
  drawn: P.species==='マツ' ? pineLeafMap : P.species==='スギ' ? cedarLeafMap : null });
// 材質の見え方を決める値。これが同じなら、材質を作り直さない
const materialKey = (textured = P.textures) => { const { photo, drawn } = leafLook(); return [textured, P.species, bark2Name(), P.species==='サクラ' && P.blossom, photo, drawn ? P.leafColor : '', mapSwap.stamp].join('|'); };
// 葉を透ける光の色。uGlow は日光、uSky は空の光。ケヤキは葉が込むので控えめにする
function setLeafGlow(){
  U.uGlow.value.fromArray(P.species==='ケヤキ' ? [.72,.95,.5] : [1.15,1.3,.75]);
  U.uSky.value.set(.75,.95,.55);
  autumnGlow();
}
function applyTextures(){
  const blooming=P.species==='サクラ' && P.blossom;
  U.uBloom.value=blooming ? 1 : 0;
  setLeafGlow();
  const { photo, drawn } = leafLook(), key = materialKey();
  if (key === MAT.key) { setMatColors(); return; }
  MAT.key = key;
  for (const [mat, kind, rough] of [...[...BARK_MATS, deadMat].map(m => [m, 'bark', 0.9]), [leafMat, 'leaf', 0.7]]) {
    for (const k of MAP_KINDS) if (mat[k]) { if (!surfaceTextures.has(mat[k])) mat[k].dispose(); mat[k] = null; }
    mat.roughness = rough;
    if(P.textures && kind==='leaf' && blooming){
      mat.map=surfaceTexture('cherry-blossom.jpg',true);
    } else if (P.textures && kind === 'bark' && bark2Name()) {
      // 樹種ごとの専用の樹皮（1024px、実寸に合わせて貼る）。一度作った樹種は使い回す
      const set = bark2Get(bark2Name()), k = BARK_MATS.indexOf(mat), B = mat === deadMat ? set?.dead : k ? set?.younger?.[k - 1] : set;
      if (B) {
        // テクスチャは樹種ごとに1度だけ作る。樹種を替えて捨てたもの（dispose）も、また使えば送り直される
        mat.map=B.map;
        mat.normalMap=B.normal;mat.normalScale.setScalar(BARK_NORMAL[bark2Name()]??1);
        mat.roughnessMap=mat.aoMap=B.orm;mat.roughness=1;
      }
    } else if(P.textures && kind==='leaf'){
      const leaf=BARK2_OF[P.species];
      mat.map=drawn ? drawn() : surfaceTexture(leaf+'-leaf.jpg',true);
      if(photo){
        mat.normalMap=surfaceTexture(leaf+(leaf==='momiji' ? '-leaf-normal.jpg' : '-leaf-normal.png'),false);
        mat.normalScale.setScalar(P.species==='サクラ' || P.species==='ケヤキ' ? .8 : .36);
        mat.roughnessMap=surfaceTexture(leaf+'-leaf-rough.jpg',false);
        mat.roughness=P.species==='サクラ' ? .8 : 1;   // 桜の葉は表につやがある
      }
    }
    for (const k of MAP_KINDS) mat[k] = mapSwap.use(mat === leafMat ? 'leaf' : mat === deadMat ? 'dead' : 'bark' + BARK_MATS.indexOf(mat), k, mat[k]);
    mat.needsUpdate = true;
  }
  setMatColors();
  shadowDirty = true;
}
// 表示の切り替え。ワイヤーフレームは、ふつうに描いた面の上に辺の線を重ねる（drawWireframe）。
// 影を切るとライトの影の数が変わるので、three.js がマテリアルを作り直す（初回だけ少し止まる）
function applyShading(){
  sun.castShadow = P.shadows;
  shadowDirty = true;
}
// 線のマテリアル。木は風で動くので、面と同じ頂点シェーダー（windPatch）で線も揺らす
const wireOpt = { color: 0x101010, wireframe: true, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false, fog: false };
// 遠くでは辺が密集して真っ黒に見えるので、カメラからの距離の2乗に応じて線を薄くする（5m までは濃さそのまま）
function wireFade(mat){
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(mat, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'float wf = 5.0 * gl_FragCoord.w; diffuseColor.a *= clamp(wf * wf, 0.03, 1.0);\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey.call(mat) : '') + '-wirefade';
  return mat;
}
const WIRE = new Map([
  [barkMat, wireFade(windPatch(new THREE.MeshBasicMaterial(wireOpt), false))],
  [leafMat, wireFade(windPatch(new THREE.MeshBasicMaterial({ ...wireOpt, side: THREE.DoubleSide }), true))],
]);
for (const m of [...BARK_MATS, cutMat, deadMat]) WIRE.set(m, WIRE.get(barkMat));
// 表示専用。保存データとFBX用のbarkMatには触れない。
const uvChecker = {cells:0, material:null};
function checkerTexture(){
  // DataTexture の先頭行は V=0。矢印の先端が +V を指す。
  const size=256, data=new Uint8Array(size*size*4);
  const grid=[65,127,115,255], ink=[23,59,55,255], mint=[177,236,215,255];
  for(let y=0;y<size;y++) for(let x=0;x<size;x++){
    const u=Math.abs((x+.5)/size-.5), v=(y+.5)/size;
    const arrow=(v>.18 && v<.56 && u<.06) || (v>.52 && u<(.83-v)*.75);
    const border=u>.48 || v<.02 || v>.98;
    data.set(arrow?ink:border?grid:mint,4*(y*size+x));
  }
  const map=new THREE.DataTexture(data,size,size);
  map.colorSpace=THREE.SRGBColorSpace;
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.generateMipmaps=true;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.magFilter=THREE.LinearFilter;
  map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  map.needsUpdate=true;
  return map;
}
function displayedWoodMaterial(geo){
  if(!uvChecker.cells) return geo?.groups?.length ? LOD_WOOD_MATS : barkMat;
  if(!uvChecker.material){
    uvChecker.material=windPatch(new THREE.MeshStandardMaterial({map:checkerTexture(),roughness:1}),false);
    WIRE.set(uvChecker.material,WIRE.get(barkMat));
  }
  uvChecker.material.map.repeat.setScalar(uvChecker.cells);
  return uvChecker.material;
}
function updateChecker(){
  if(trunk) trunk.material=displayedWoodMaterial(trunk.geometry);
  lodView.recheck();
  syncMossMaterial();
  invalidate();
}
const wirePlain = wireFade(new THREE.MeshBasicMaterial(wireOpt));
// 面を描いたあと、木・人型・岩・簡易表示だけを線のマテリアルに差し替えてもう一度描く（地面と空は描かない）。
// 線が面に埋もれないよう、ワイヤーフレームの間は面を少し奥へずらす（polygonOffset）
function wireTargets(){
  const list = [];
  scene.traverse(o => { if (o.visible && o.isMesh && o !== ground && !o.userData.noWire && [o.material].flat()[0]?.isMeshStandardMaterial) list.push(o); });
  return list;
}
function setFaceOffset(on){
  // userData.faceOffset：もとから手前へずらしている材質（樹皮に重なる薄い苔）
  for (const o of wireTargets()) for (const m of [o.material].flat()) {
    const shift = (m.userData.faceOffset || 0) + (on ? 1 : 0);
    if (m.polygonOffsetFactor !== shift) { m.polygonOffset = shift !== 0; m.polygonOffsetFactor = m.polygonOffsetUnits = shift; }
  }
}
function drawWireframe(){
  const list = wireTargets(), saved = list.map(o => o.material), bg = scene.background, gv = ground.visible, ac = renderer.autoClear;
  list.forEach(o => { o.material = WIRE.get([o.material].flat()[0]) || wirePlain; });
  const wv = backdrop.wall.visible;
  scene.background = null; ground.visible = backdrop.wall.visible = false; renderer.autoClear = false;
  renderer.shadowMap.needsUpdate = false;
  renderer.render(scene, camera);
  list.forEach((o, i) => { o.material = saved[i]; });
  scene.background = bg; ground.visible = gv; backdrop.wall.visible = wv; renderer.autoClear = ac;
}
const depthMat = (leaf) => windPatch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: leaf ? THREE.DoubleSide : THREE.FrontSide }), leaf);
