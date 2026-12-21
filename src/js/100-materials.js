const barkMat = jointPatch(windPatch(new THREE.MeshStandardMaterial({ color: P.barkColor, roughness: 0.9 }), false));
const leafMat = windPatch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, side: THREE.DoubleSide }), true, true);
const MAT = { key: '' };
// 樹皮は大きい（1024px）ので別スレッド（Worker）で作り、できたら貼り替える。その間も操作は止まらない
function barkCanvases({C,N,O,R,H}){
  return {map:BARK2.toCanvas(C,R,H),normal:BARK2.toCanvas(N,R,H),orm:BARK2.toCanvas(O,R,H)};
}
const bark2Worker = (() => {
  try {
    const src = `const B = (${BARK2_FACTORY.toString()})(); onmessage = e => { const r = B.build(e.data.name, e.data.R); postMessage({ name: e.data.name, C: r.C, N: r.N, O: r.O, R: r.R, H:r.H }, [r.C.buffer, r.N.buffer, r.O.buffer]); };`;
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = e => { const d = e.data; bark2Cache[d.name] = barkCanvases(d); delete bark2Pending[d.name]; if (bark2Name() === d.name) { MAT.key = ''; applyTextures(); } };
    w.onerror = () => { bark2Fail = true; for (const k in bark2Pending) delete bark2Pending[k]; MAT.key = ''; applyTextures(); };
    return w;
  } catch (e) { return null; }
})();
let bark2Fail = false; const bark2Pending = {};
function bark2Get(nm){
  if(IMAGE_BARK[nm]) return imageBarkGet(nm);
  if (bark2Cache[nm]) return bark2Cache[nm];
  if (bark2Worker && !bark2Fail) {
    if (!bark2Pending[nm]) {
      bark2Pending[nm] = 1; bark2Worker.postMessage({ name: nm, R: 1024 });
      // 埋め込み表示などで Worker が黙って止められている場合に備え、返事がなければこのスレッドで作る
      setTimeout(() => { if (bark2Pending[nm] && !bark2Cache[nm]) { bark2Fail = true; for (const k in bark2Pending) delete bark2Pending[k]; MAT.key = ''; applyTextures(); } }, nm==='sakuraAtlas' ? 30000 : 15000);
    }
    return null;
  }
  const r = BARK2.build(nm, 1024);
  return (bark2Cache[nm] = barkCanvases(r));
}
const bark2Cache = {};
const IMAGE_BARK = {
  matsuImage:{color:'pine-color.jpg',normal:'pine-normal.jpg',ao:'pine-ao.jpg',rough:'pine-roughness.jpg',fallback:'matsu'},
  sakuraImage:{color:'sakura-basecolor.jpg',normal:'sakura-normal.png',orm:'sakura-orm.png',fallback:'sakura'}
};
const bark2Name = () => {
  const name=BARK2_OF[P.species];
  return name==='matsu' ? 'matsuImage' : name==='sakura' ? 'sakuraImage' : BARK2.materialName(name,P.age);
};
// External image sets are asynchronously decoded and cached as linear/sRGB canvases.
// The original procedural height field and geometry are independent of this material.
const imageBarkPending=new Map(), imageBarkFallback=new Set();
function loadBarkCanvas(file){
  return new Promise((resolve,reject)=>{
    const img=new Image(), timer=setTimeout(()=>reject(new Error('Bark image load timeout: '+file)),12000);
    img.onload=()=>{
      clearTimeout(timer);
      try{
        if(img.naturalWidth!==1024 || img.naturalHeight!==1024) throw new Error('Unexpected bark dimensions: '+file);
        const c=document.createElement('canvas'); c.width=c.height=1024;
        c.getContext('2d').drawImage(img,0,0); resolve(c);
      }catch(err){reject(err)}
    };
    img.onerror=()=>{clearTimeout(timer);reject(new Error('Cannot load bark image: '+file));};
    img.src=window.__BARKTEX__?.[file] || 'bark/'+file;
  });
}
function imageBarkGet(name){
  if(bark2Cache[name]) return bark2Cache[name];
  if(!imageBarkPending.has(name)){
    const d=IMAGE_BARK[name];
    const job=(async()=>{
      const [map,normal,orm0,ao,rough]=await Promise.all([loadBarkCanvas(d.color),loadBarkCanvas(d.normal),d.orm?loadBarkCanvas(d.orm):null,d.ao?loadBarkCanvas(d.ao):null,d.rough?loadBarkCanvas(d.rough):null]);
      let orm=orm0;
      if(name==='matsuImage'){
        // Match approved preview: saturation 80%, preserving Rec.709 sRGB luma.
        const ctx=map.getContext('2d'), p=ctx.getImageData(0,0,1024,1024), a=p.data;
        for(let i=0;i<a.length;i+=4){
          const l=.2126*a[i]+.7152*a[i+1]+.0722*a[i+2];
          for(let c=0;c<3;c++) a[i+c]=Math.round(l+.8*(a[i+c]-l));
        }
        ctx.putImageData(p,0,0);
        orm=document.createElement('canvas');orm.width=orm.height=1024;
        const ctxO=orm.getContext('2d'), dst=ctxO.createImageData(1024,1024);
        const ar=ao.getContext('2d').getImageData(0,0,1024,1024).data, rr=rough.getContext('2d').getImageData(0,0,1024,1024).data;
        for(let i=0;i<dst.data.length;i+=4){
          dst.data[i]=.299*ar[i]+.587*ar[i+1]+.114*ar[i+2];
          dst.data[i+1]=.299*rr[i]+.587*rr[i+1]+.114*rr[i+2];
          dst.data[i+2]=0;dst.data[i+3]=255;
        }
        ctxO.putImageData(dst,0,0);
      }
      return {map,normal,orm};
    })().catch(e=>{
      console.warn('Image bark unavailable; using procedural bark:',name,e);
      imageBarkFallback.add(name);
      return barkCanvases(BARK2.build(d.fallback,1024));
    }).then(value=>{
      bark2Cache[name]=value;imageBarkPending.delete(name);
      if(bark2Name()===name){MAT.key='';applyTextures();if(imageBarkFallback.has(name)) $('msg').textContent='画像樹皮を読み込めなかったため、従来の材質を表示しています。';}
    });
    imageBarkPending.set(name,job);
  }
  return null;
}
// テクスチャなし表示の色。PBRの質感確認用に、樹皮・葉・花を同じ無彩色にする（樹種の色・葉の色・色ムラは入れない）
const PLAIN_COLOR = 0xbdbdbd;
// 画面の樹皮の色。テクスチャなしは無彩色。barkTint() は書き出し（FBX）用の本来の色なので変えない
function setMatColors(){
  barkMat.color.copy(P.textures ? barkTint() : new THREE.Color(PLAIN_COLOR));
  leafMat.color.set(P.textures ? 0xffffff : PLAIN_COLOR);
  U.uPlain.value = P.textures ? 0 : 1;
  syncMossMaterial();
}
function barkTint(){
  return new THREE.Color(barkMat.map ? P.barkTintColor : P.barkColor);
}
function applyTextures(){
  const blooming=P.species==='サクラ' && P.blossom;
  U.uBloom.value=blooming ? 1 : 0;
  const photo = !blooming && photoLeafOn(SPECIES[P.species]);
  const key = [P.textures, P.species, bark2Name(), blooming, photo, !!LEAFTEX.tex].join('|');
  if (key === MAT.key) { setMatColors(); return; }
  MAT.key = key;
  for (const [mat, kind, rough, ns] of [[barkMat, 'bark', 0.9, 1], [leafMat, 'leaf', 0.7, 0.5]]) {
    for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap']) if (mat[k]) { if (!LEAFTEX.tex || !Object.values(LEAFTEX.tex).includes(mat[k])) mat[k].dispose(); mat[k] = null; }
    mat.roughness = rough;
    if(P.textures && kind==='leaf' && blooming){
      mat.map=blossomMap();
      mat.needsUpdate=true;
      continue;
    }
    if (P.textures && kind === 'bark' && bark2Name()) {
      // 樹種ごとの専用の樹皮（1024px、実寸に合わせて貼る）。一度作った樹種は使い回す
      const B = bark2Get(bark2Name());
      if (B) {
        const tex = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = bark2Name()==='sakuraAtlas' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
        mat.map = tex(B.map, true); mat.normalMap = tex(B.normal); mat.normalScale.set(1, 1);
        const orm = tex(B.orm); mat.roughnessMap = orm; mat.roughness = 1; mat.aoMap = orm;
      }
    } else if (P.textures && kind === 'leaf' && photo) {
      // 写真の葉：明暗（色は「葉の色」と1枚ごとの色ムラで決める）・法線・粗さを写真素材から使う
      const T = photoLeafTex();
      if (T) { mat.map = T.map; mat.normalMap = T.normal; mat.normalScale.set(0.8, 0.8); mat.roughnessMap = T.rough; mat.roughness = 1; }
    } else if (P.textures) {
      // 写真を使わない葉の中肋と側脈。針葉は繊維を長手方向に走らせる。
      const S=SPECIES[P.species], cv=document.createElement('canvas');
      cv.width=cv.height=128;
      const ctx=cv.getContext('2d'), pixels=ctx.createImageData(128,128);
      for(let i=0;i<128*128;i++){
        const u=Math.abs((i%128)/127-0.5), v=(i>>7)/127;
        const vein=Math.pow(Math.max(0,Math.cos(2*Math.PI*(v-0.55*u)*(S.veins||8))),8);
        const g=S.needle||S.kind==='conifer' ? 224+19*Math.cos(32*u) : 212+14*v+vein*14+26*Math.exp(-u*90);
        pixels.data.set([g,g,g,255],4*i);
      }
      ctx.putImageData(pixels,0,0);
      mat.map=new THREE.CanvasTexture(cv); mat.map.colorSpace=THREE.SRGBColorSpace;
    }
    mat.needsUpdate = true;
  }
  setMatColors();
  shadowDirty = true;
}
// 表示の切り替え（環境 → 表示）。ワイヤーフレームは、ふつうに描いた面の上に辺の線を重ねる（drawWireframe）。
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
  if(!uvChecker.cells) return barkMat;
  // The checker diagnoses the original repeating layout, not the packed export UV.
  // Allocate the optional attribute only when the diagnostic view is first used.
  const repeat=geo?.userData.barkAtlas?.repeat;
  const slot=repeat ? 'atlasMaterial' : 'material';
  if(repeat && !geo.attributes.uv1) geo.setAttribute('uv1',new THREE.BufferAttribute(repeat,2));
  if(!uvChecker[slot]){
    const map=checkerTexture();
    map.channel=repeat ? 1 : 0;
    uvChecker[slot]=windPatch(new THREE.MeshStandardMaterial({map,roughness:1}),false);
    WIRE.set(uvChecker[slot],WIRE.get(barkMat));
  }
  uvChecker[slot].map.repeat.setScalar(uvChecker.cells);
  return uvChecker[slot];
}
function updateChecker(){
  if(trunk) trunk.material=displayedWoodMaterial(trunk.geometry);
  syncMossMaterial();
  invalidate();
}
const wirePlain = wireFade(new THREE.MeshBasicMaterial(wireOpt));
// 面を描いたあと、木・人型・岩・簡易表示だけを線のマテリアルに差し替えてもう一度描く（地面と空は描かない）。
// 線が面に埋もれないよう、ワイヤーフレームの間は面を少し奥へずらす（polygonOffset）
function wireTargets(){
  const list = [];
  scene.traverse(o => { if (o.visible && o.isMesh && o !== ground && !o.userData.noWire && o.material && o.material.isMeshStandardMaterial) list.push(o); });
  return list;
}
function setFaceOffset(on){
  for (const o of wireTargets()) { const m = o.material; if (m.polygonOffset !== on) { m.polygonOffset = on; m.polygonOffsetFactor = on ? 1 : 0; m.polygonOffsetUnits = on ? 1 : 0; } }
}
function drawWireframe(){
  const list = wireTargets(), saved = list.map(o => o.material), bg = scene.background, sv = sky.visible, gv = ground.visible, ac = renderer.autoClear;
  list.forEach(o => { o.material = WIRE.get(o.material) || wirePlain; });
  scene.background = null; sky.visible = ground.visible = false; renderer.autoClear = false;
  renderer.shadowMap.needsUpdate = false;
  renderer.render(scene, camera);
  list.forEach((o, i) => { o.material = saved[i]; });
  scene.background = bg; sky.visible = sv; ground.visible = gv; renderer.autoClear = ac;
}
const depthMat = (leaf) => windPatch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: leaf ? THREE.DoubleSide : THREE.FrontSide }), leaf);
