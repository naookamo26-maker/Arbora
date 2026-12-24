/* ---------- シーン ---------- */
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const HORIZON = new THREE.Color(0xd6e8f6);   // 空の画像を出さないときの背景。画面の明暗テーマとは独立
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 4000);
camera.position.set(9, 6, 12);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 4, 0); controls.maxPolarAngle = Math.PI * 0.97; controls.maxDistance = 120;   // 下から見上げられるようにする（地面に潜ってもよい）
// マウスは Maya と同じ割り当て（左：回転、中：移動、右：ズーム。Alt を押しても同じ）。Shift＋左でも移動。慣性は付けない
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.DOLLY };
// マウスではカーソルの位置へズームする。タッチは画面の中心のまま
controls.zoomToCursor = true;
canvas.addEventListener('pointerdown', e => { controls.zoomToCursor = e.pointerType !== 'touch'; }, true);
canvas.addEventListener('wheel', () => { controls.zoomToCursor = true; }, { capture: true, passive: true });
canvas.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });   // 中ボタンの自動スクロールを止める
const HEMI = 0.15, hemi = new THREE.HemisphereLight(0xcfe4ff, 0x6f8f45, HEMI); scene.add(hemi);
// 環境光：空の画像から求めた球面調和（9個の係数）のライトプローブ。画素ごとに環境マップを読むより軽い。
// 係数は tools/make-daylight.cjs で求めてあり（090-daylight.js の DAYLIGHT）、起動した最初のコマから正しい明るさになる
// file：背景に出す画像。gain：背景の明るさ（表示だけで、木を照らす光には影響しない）
const SKIES = {
  clouds: { file: 'sky-clear-display.jpg', gain: 1.12 },
  meadow: { file: 'sky-meadow.jpg', gain: 1.30 },
  hills: { file: 'sky-hills.jpg', gain: 1.30 },
  builtin: null,
};
const HDRIS = { '晴れ時々くもりの空': 'clouds', '草原の昼': 'meadow', 'なだらかな丘': 'hills', '内蔵の空（HDRIなし）': 'builtin' };
const envProbe = new THREE.LightProbe(); envProbe.intensity = P.envLight; scene.add(envProbe);
// 画像を読み込む。展開は別スレッドで済ませ（createImageBitmap）、GPU へ送るときに画面を止めない。使えない環境では Image のまま返す。
// flip：上下を反転しておく（ImageBitmap は送るときに反転できない）
async function loadPicture(url, flip = false){
  const opt = flip ? { imageOrientation: 'flipY' } : undefined;
  try {
    const r = await fetch(url); if (!r.ok) throw new Error(r.status);
    return await createImageBitmap(await r.blob(), opt);
  } catch (e) {
    const image = new Image(); image.src = url; await image.decode();
    try { return await createImageBitmap(image, opt); } catch (e) { return image; }
  }
}
const isBitmap = image => typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap;
// 読み込んだ画像をテクスチャに入れる。大きさが変わるので、送ってあった分は捨てる
function setPicture(texture, image){
  texture.dispose();
  texture.image = image; texture.flipY = !isBitmap(image); texture.needsUpdate = true;
}
function skyTexture(image, texture = new THREE.Texture()){
  if (image) setPicture(texture, image);
  texture.wrapS = THREE.RepeatWrapping; texture.mapping = THREE.EquirectangularReflectionMapping; texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
// 画像が届くまでの、ぼけた小さな空
function tinySky(code){
  const rgb = atob(code), W = 32, H = 16, px = new Uint8Array(W * H * 4).fill(255);
  for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) px[4 * i + c] = rgb.charCodeAt(3 * i + c);
  const t = skyTexture(null, new THREE.DataTexture(px, W, H));
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
let skyReq = 0;
function setBackground(texture, gain = 1){
  if (scene.background?.isTexture) scene.background.dispose();
  scene.background = texture || HORIZON; scene.backgroundIntensity = gain;
}
async function setHDRI(name){
  const key = HDRIS[name] ?? 'builtin', light = DAYLIGHT[key], show = SKIES[key], req = ++skyReq;
  backdrop.apply();
  if (!show || !P.hdriBg) { setBackground(null); return; }
  setBackground(tinySky(light.tiny), show.gain);
  try {
    const image = await loadPicture(surfaceURL(show.file), true);
    if (req === skyReq) setBackground(skyTexture(image), show.gain);
  } catch (e) { console.warn('Backdrop unavailable', e); }
}
const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
sun.position.set(8, 16, 6); sun.castShadow = true;
const SM = Math.min(4096, renderer.capabilities.maxTextureSize);
sun.shadow.mapSize.set(SM, SM);
const SUN_DIR = new THREE.Vector3(8, 16, 6).normalize(), sunDir = SUN_DIR.clone();   // sunDir：いまの背景での向き（092）
scene.add(sun.target);
// 影の範囲を木の大きさにぴったり合わせて、影マップの解像度を無駄なく使う
function fitShadow(top, w){
  const c = new THREE.Vector3(0, top / 2, 0), r = Math.hypot(w / 2 + 2, top / 2 + 0.5);
  sun.target.position.copy(c);
  sun.position.copy(c).addScaledVector(sunDir, r * 3);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: r * 0.5, far: r * 6 });
  sun.shadow.camera.updateProjectionMatrix();
}
function aimSun(d){ sunDir.copy(d); sun.position.copy(sun.target.position).addScaledVector(d, sun.shadow.camera.right * 3); }
sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.025;
scene.add(sun);
// 4m四方の草と枯れ葉を一度だけ描く。細い葉はミップマップで遠景に馴染ませる。
// Opaque image materials are bundled by the offline build; no drawn texture fallback.
const surfaceMaps=new Map(),surfaceTextures=new Set();
function surfaceURL(file){return window.__SURFACETEX__?.[file] || 'surface/'+file;}
function surfaceTexture(file,srgb){
 const key=file+'|'+srgb;
 if(surfaceMaps.has(key))return surfaceMaps.get(key);
 let done;
 const ready=new Promise(resolve=>{done=resolve;});
 const t=new THREE.TextureLoader().load(surfaceURL(file),()=>done(true),undefined,()=>{console.warn('Material image unavailable:',file);done(false);});
 t.userData.ready=ready;
 if(srgb)t.colorSpace=THREE.SRGBColorSpace;
 t.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
 surfaceMaps.set(key,t);surfaceTextures.add(t);return t;
}
// 地面の画像。届くまでは平均の色（color）で塗っておく。地面が黒く見える時間を作らない
function groundTexture(url, color){
  const c = document.createElement('canvas'); c.width = c.height = 2;
  const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 2, 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  loadPicture(url, true).then(image => { setPicture(t, image); invalidate(); }, () => console.warn('Material image unavailable:', url));
  return t;
}
const ground = (() => {
  const map=groundTexture(surfaceURL('ground-grass.jpg'),'rgb(108,118,65)');
  map.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  const g=new THREE.PlaneGeometry(3000,3000);
  g.rotateX(-Math.PI/2);
  const uv=g.attributes.uv;
  for(let i=0;i<uv.count;i++) uv.setXY(i,(uv.getX(i)-0.5)*750,(uv.getY(i)-0.5)*750);
  const material=new THREE.MeshStandardMaterial({map,bumpMap:map,bumpScale:0.006,roughness:1});
  const radius={value:1},floor={value:groundTexture(window.__GROUNDTEX__ || 'ground/neutral-soil.jpg','rgb(97,87,65)')},quality={value:1};
  material.userData.floorQuality=quality;
  material.userData.soilRadius=radius;
  material.onBeforeCompile=sh=>{
    sh.uniforms.soilRadius=radius;sh.uniforms.forestFloor=floor;sh.uniforms.floorQuality=quality;
    sh.fragmentShader=`
      uniform float soilRadius;uniform float floorQuality;uniform sampler2D forestFloor;
      float grassHash(vec2 p){
        vec3 v=fract(p.xyx*vec3(0.1031,0.1030,0.0973));
        v+=dot(v,v.yzx+33.33);
        return fract((v.x+v.y)*v.z);
      }
      float grassNoise(vec2 p){
        vec2 i=floor(p),u=fract(p);
        u=u*u*(3.0-2.0*u);
        return mix(mix(grassHash(i),grassHash(i+vec2(1,0)),u.x),
                   mix(grassHash(i+vec2(0,1)),grassHash(i+vec2(1,1)),u.x),u.y);
      }
    `+sh.fragmentShader.replace('#include <map_fragment>',`
      vec2 p=vMapUv*4.0;
      float meadow=grassNoise(p*0.16+5.3);
      float grassPatch=grassNoise(p*0.87)+0.5*grassNoise(p*3.2)+0.23*grassNoise(p*11.7);
      float turf=smoothstep(0.35,1.45,grassPatch+0.43*(meadow-0.5));
      vec3 grain=texture2D(map,vMapUv).rgb;
      vec3 thatch=texture2D(map,mat2(0.57,0.83,-0.83,0.57)*vMapUv*1.73).rgb;
      vec3 grass=mix(grain,thatch,0.34)*mix(vec3(0.72,0.80,0.78),vec3(1.16,1.25,1.20),turf);
      grass*=mix(vec3(0.74,0.89,1.22),vec3(0.98,1.04,1.07),meadow);
      float edge=length(p)/soilRadius+0.52*(grassPatch-0.85);
      float cover=smoothstep(0.43,1.28,edge);
      vec3 soil=vec3(0.135,0.084,0.049)*(0.44+0.58*grassPatch+1.15*grain.r);
      vec3 oldFloor=mix(soil,grass,cover)*(0.57+0.43*smoothstep(0.08,0.88,edge));
      // Soil, litter and grass transition by uneven patches rather than a clear ring.
      float organic=grassNoise(p*.66+24.7)*.62+grassNoise(p*2.25-13.1)*.27+grassNoise(p*8.9)*.11;
      float soilEdge=length(p)/max(.35,soilRadius)+(organic-.49)*2.0;
      float meadowCover=smoothstep(.46,1.48,soilEdge+(meadow-.53)*.48);
      vec3 forest=texture2D(forestFloor,p*.53+vec2(.21,.53)).rgb;
      float damp=grassNoise(p*1.13+14.4)*.61+grassNoise(p*4.7)*.39;
      forest*=mix(vec3(.62,.65,.69),vec3(1.20,1.15,1.06),smoothstep(.19,.83,damp));
      vec3 meadowColor=mix(vec3(dot(grass,vec3(.2126,.7152,.0722))),grass,.67)*vec3(.91,.89,.84);
      float contact=mix(.67,1.0,smoothstep(.10,.68,length(p)/max(.35,soilRadius)));
      diffuseColor.rgb=mix(oldFloor,mix(forest,meadowColor,meadowCover)*contact,floorQuality);
    `).replace('#include <aomap_fragment>',`#include <aomap_fragment>
       reflectedLight.indirectDiffuse*=0.51;`)
      .replace('#include <opaque_fragment>',`
       outgoingLight=mix(outgoingLight,vec3(0.51,0.58,0.62),0.52*smoothstep(60.0,420.0,length(vViewPosition)));
       #include <opaque_fragment>`);
  };
  const mesh=new THREE.Mesh(g,material);
  mesh.receiveShadow=true;
  return mesh;
})();
scene.add(ground);
const groundMat = ground.material;   // 背景がスタジオの間は、床の材質に替わる（092）

// 大きさの目安：身長1.7mの人（簡単な形）
const person = (() => {
  const m = new THREE.MeshStandardMaterial({ color: 0x8a8f99, roughness: 0.8 }), g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 1.1, 4, 12), m); body.position.y = 0.72; body.scale.z = 0.7;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), m); head.position.y = 1.7 - 0.115;
  g.add(body, head); g.traverse(o => { o.castShadow = o.receiveShadow = true; });
  g.visible = P.person; scene.add(g); return g;
})();
