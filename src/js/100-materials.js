const barkMat = scatterPatch(jointPatch(windPatch(new THREE.MeshStandardMaterial({ color: P.barkColor, roughness: 0.9 }), false)));
// 若い枝・若木の樹皮。古い樹皮と同じUVと同じ仕組みで、画像だけが違う（099-young-bark.js）。面の分け方は 085-bark-joint.js
// 樹皮の材質。先頭が老木、後ろほど若い（085-bark-joint.js の groupBarkStages の段階）
const BARK_MATS = [barkMat, ...[1, 2, 3].map(() => scatterPatch(jointPatch(windPatch(new THREE.MeshStandardMaterial({ color: P.barkColor, roughness: 0.9 }), false))))];
const leafMat = windPatch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, side: THREE.DoubleSide }), true, true);
const MAT = { key: '' };
// 樹皮は大きい（1024px）ので別スレッド（Worker）で作り、できたら貼り替える。その間も操作は止まらない
const bark2Cache = {};
function bark2Get(name){ return name ? imageBarkGet(name) : null; }
const IMAGE_BARK = {
  matsuImage:{color:'pine-color.jpg',normal:'pine-normal.jpg',ao:'pine-ao.jpg',rough:'pine-roughness.jpg'},
  sakuraImage:{color:'sakura-basecolor.jpg',normal:'sakura-normal.png',orm:'sakura-orm.png'},
  keyakiImage:{color:'keyaki-basecolor.jpg',normal:'keyaki-normal.png',orm:'keyaki-orm.png'},
  sugiImage:{color:'sugi-basecolor.jpg',normal:'sugi-normal.png',orm:'sugi-orm.png'}
};
const bark2Name = () => {
  const name=BARK2_OF[P.species];
  return name ? name+'Image' : null;
};
// External image sets are asynchronously decoded and cached as linear/sRGB canvases.
// The original procedural height field and geometry are independent of this material.
const imageBarkPending=new Map(), imageBarkFallback=new Set();
// 回線が遅いときや、木の計算で画面の処理が詰まっているときは、読み込みに何十秒もかかる。短い時間で打ち切らず、失敗したら少し待ってやり直す
async function loadBarkCanvas(file){
  for(let attempt=0;;attempt++){
    try{ return await readBarkCanvas(file); }
    catch(err){
      if(attempt===3) throw err;
      await new Promise(done=>setTimeout(done,1000*3**attempt));
    }
  }
}
function readBarkCanvas(file){
  return new Promise((resolve,reject)=>{
    const img=new Image(), timer=setTimeout(()=>reject(new Error('Bark image load timeout: '+file)),90000);
    img.onload=()=>{
      clearTimeout(timer);
      try{
        if(img.naturalWidth!==img.naturalHeight || img.naturalWidth<512) throw new Error('Unexpected bark dimensions: '+file);
        const c=document.createElement('canvas'); c.width=c.height=1024;
        c.getContext('2d').drawImage(img,0,0,1024,1024); resolve(c);
      }catch(err){reject(err)}
    };
    img.onerror=()=>{clearTimeout(timer);reject(new Error('Cannot load bark image: '+file));};
    img.src=window.__BARKTEX__?.[file] || 'bark/'+file;
  });
}
function imageBarkGet(name){
  if(Object.hasOwn(bark2Cache,name)) return bark2Cache[name];
  if(!imageBarkPending.has(name)){
    const d=IMAGE_BARK[name];
    const job=(async()=>{
      const [map,normal,orm0,ao,rough]=await Promise.all([loadBarkCanvas(d.color),d.normal?loadBarkCanvas(d.normal):null,d.orm?loadBarkCanvas(d.orm):null,d.ao?loadBarkCanvas(d.ao):null,d.rough?loadBarkCanvas(d.rough):null]);
      let orm=orm0;
      if(name==='matsuImage'){
        // クロマツの灰黒色に合わせ、赤みを抑える（彩度は明るい板で32%、割れの奥で50%）。剥がれたばかりの赤い面だけは色を少し多く残す。
        // 縦の割れは、形の側で面が落ち込む位置（086 の pineFissure）に合わせて暗い茶色に沈める
        const ctx=map.getContext('2d'), p=ctx.getImageData(0,0,1024,1024), a=p.data, S=THREE.MathUtils.smoothstep;
        const cells=256, crack=new Float32Array(cells*cells);
        for(let y=0,i=0;y<cells;y++) for(let x=0;x<cells;x++,i++) crack[i]=BARK2.pineFissure((x+.5)/cells,-(y+.5)/cells,.017);
        const crackAt=(x,y)=>{
          const fx=x/4-.375, fy=y/4-.375, x0=Math.floor(fx), y0=Math.floor(fy), tx=fx-x0, ty=fy-y0, m=cells-1;
          const at=(i,j)=>crack[(j&m)*cells+(i&m)];
          return (at(x0,y0)*(1-tx)+at(x0+1,y0)*tx)*(1-ty)+(at(x0,y0+1)*(1-tx)+at(x0+1,y0+1)*tx)*ty;
        };
        for(let i=0;i<a.length;i+=4){
          const k=i/4, l=.2126*a[i]+.7152*a[i+1]+.0722*a[i+2], fresh=S((a[i]-a[i+2])/(l+1),.55,.95), s=.50-.24*S(l,45,110)+.14*fresh;
          const c=crackAt(k%1024,Math.floor(k/1024)), shade=c*(1-.45*S(l,95,165)), dark=.89*(1-.45*shade), lift=20*(1-S(l,20,110));   // lift：日陰の幹で割れと板の差がつぶれないだけの明るさを残す
          for(let c=0;c<3;c++) a[i+c]=Math.min(255,Math.round((l+s*(a[i+c]-l))*dark*[1,1,.97-.12*shade][c]+lift));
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
        // 割れの底は形の側が落ち込むので、法線画像の傾きを弱め、つやを消す（斜めから見た底に白い点が光るのを防ぐ）
        const ctxN=normal.getContext('2d'), np=ctxN.getImageData(0,0,1024,1024), N=np.data, O=dst.data;
        for(let k=0;k<N.length/4;k++){
          const i=4*k, c=crackAt(k%1024,Math.floor(k/1024));
          let x=(N[i]/127.5-1)*(1-.45*c), y=(N[i+1]/127.5-1)*(1-.45*c);
          const l=Math.hypot(x,y), m=Math.min(1,.72/Math.max(l,1e-6));x*=m;y*=m;
          N[i]=(x+1)*127.5;N[i+1]=(y+1)*127.5;N[i+2]=(Math.sqrt(1-x*x-y*y)+1)*127.5;
          O[i]*=1-.22*c;O[i+1]=Math.max(O[i+1],170+70*c);
        }
        ctxN.putImageData(np,0,0);ctxO.putImageData(dst,0,0);
      }
      if(name==='sakuraImage') paintLichen(map,orm);
      return {map,normal,orm,younger:youngBark(name,{map,normal,orm})};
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
  syncInnerBark(trunk?.geometry);
  for(const m of BARK_MATS) m.color.copy(P.textures ? barkTint() : new THREE.Color(PLAIN_COLOR));
  leafMat.color.set(P.textures ? 0xffffff : PLAIN_COLOR);
  U.uPlain.value = P.textures ? 0 : 1;
  syncMossMaterial();
}
function barkTint(){
  return new THREE.Color(barkMat.map ? P.barkTintColor : P.barkColor);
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
function applyTextures(){
  const blooming=P.species==='サクラ' && P.blossom;
  U.uBloom.value=blooming ? 1 : 0;
  U.uGlow.value.fromArray(P.species==='ケヤキ' ? [.72,.95,.5] : [1.15,1.3,.75]);   // 葉を透ける光の色。ケヤキは葉が込むので控えめにする
  U.uScatter.value=P.species==='ケヤキ' ? 1 : 0;
  const photo = !blooming && !SPECIES[P.species].needle && SPECIES[P.species].kind === 'sim';   // 広葉樹だけが法線・粗さの画像を持つ
  const drawn = P.species==='マツ' ? pineLeafMap : P.species==='スギ' ? cedarLeafMap : null;   // 葉の色から描く画像
  const key = [P.textures, P.species, bark2Name(), blooming, photo, drawn ? P.leafColor : ''].join('|');
  if (key === MAT.key) { setMatColors(); return; }
  MAT.key = key;
  for (const [mat, kind, rough, ns] of [...BARK_MATS.map(m => [m, 'bark', 0.9, 1]), [leafMat, 'leaf', 0.7, 0.5]]) {
    for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap']) if (mat[k]) { if (!surfaceTextures.has(mat[k])) mat[k].dispose(); mat[k] = null; }
    mat.roughness = rough;
    if(P.textures && kind==='leaf' && blooming){
      mat.map=surfaceTexture('cherry-blossom.jpg',true);
      mat.needsUpdate=true;
      continue;
    }
    if (P.textures && kind === 'bark' && bark2Name()) {
      // 樹種ごとの専用の樹皮（1024px、実寸に合わせて貼る）。一度作った樹種は使い回す
      const set = bark2Get(bark2Name()), k = BARK_MATS.indexOf(mat), B = k ? set?.younger?.[k - 1] : set;
      if (B) {
        const tex = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = bark2Name()==='sakuraAtlas' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
        mat.map=tex(B.map,true);
        if(B.normal){mat.normalMap=tex(B.normal);mat.normalScale.setScalar(BARK_NORMAL[bark2Name()]??1);}
        if(B.orm){const orm=tex(B.orm);mat.roughnessMap=orm;mat.roughness=1;mat.aoMap=orm;}
        else mat.roughness=.89;
      }
    } else if(P.textures && kind==='leaf'){
      const leaf=BARK2_OF[P.species];
      mat.map=drawn ? drawn() : surfaceTexture(leaf+'-leaf.jpg',true);
      if(photo){
        mat.normalMap=surfaceTexture(leaf+'-leaf-normal.png',false);
        mat.normalScale.setScalar(P.species==='サクラ' || P.species==='ケヤキ' ? .8 : .36);
        mat.roughnessMap=surfaceTexture(leaf+'-leaf-rough.jpg',false);
        mat.roughness=P.species==='サクラ' ? .8 : 1;   // 桜の葉は表につやがある
      }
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
for (const m of BARK_MATS) WIRE.set(m, WIRE.get(barkMat));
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
function syncInnerBark(geo){
  const enabled=!!(geo?.attributes?.color && P.textures);
  for(const m of BARK_MATS) if(m.vertexColors!==enabled){m.vertexColors=enabled; m.needsUpdate=true;}
}
function displayedWoodMaterial(geo){
  syncInnerBark(geo);
  if(!uvChecker.cells) return geo?.groups?.length ? BARK_MATS : barkMat;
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
  const list = wireTargets(), saved = list.map(o => o.material), bg = scene.background, sv = sky.visible, gv = ground.visible, ac = renderer.autoClear;
  list.forEach(o => { o.material = WIRE.get([o.material].flat()[0]) || wirePlain; });
  scene.background = null; sky.visible = ground.visible = false; renderer.autoClear = false;
  renderer.shadowMap.needsUpdate = false;
  renderer.render(scene, camera);
  list.forEach((o, i) => { o.material = saved[i]; });
  scene.background = bg; sky.visible = sv; ground.visible = gv; renderer.autoClear = ac;
}
const depthMat = (leaf) => windPatch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: leaf ? THREE.DoubleSide : THREE.FrontSide }), leaf);
