/* ---------- シーン ---------- */
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const dark = () => (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
// 背景は晴れた草原で固定（画面の明暗テーマとは独立）
const HORIZON = new THREE.Color(0xd6e8f6);
function applyTheme(){ scene.background = HORIZON; } // フォグは使わない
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
const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x6f8f45, 0.15); scene.add(hemi);
// 環境光：HDRI（実際に撮影した空の明るさの画像）から、空と地面から回り込む光を作る。
// 軽さを優先し、画素ごとに環境マップを読むのではなく、球面調和（9個の係数）にまとめたライトプローブだけを使う。
// The background is generated imagery; an inferred linear probe supplies indirect light.
const HDRIS = { '晴れ時々くもりの空': 'sky-clouds.jpg', '草原の昼': 'sky-meadow.jpg', 'なだらかな丘': 'sky-hills.jpg', '内蔵の空（HDRIなし）': '' };
const envProbe = new THREE.LightProbe(); envProbe.intensity = P.envLight; scene.add(envProbe);
const ENV = { tex: null, rot: 0, status: '', backgroundIntensity: 1 };
const SKY_BACKGROUND_INTENSITY = { 'sky-clouds.jpg': 1.12, 'sky-meadow.jpg': 1.30, 'sky-hills.jpg': 1.30 };
// 球に空を描いてキューブマップにし、ライトプローブへまとめる。
// HDRI の太陽は画面の太陽（影を落とす平行光源）と二重にならないよう明るさを頭打ちにし、
// 太陽の方角が画面の太陽と合うように回す。地面側は草地の色を半分混ぜる
const envMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  uniforms: { sd: { value: new THREE.Vector3(8, 16, 6).normalize() }, map: { value: null }, useMap: { value: 0 }, rot: { value: 0 }, clampL: { value: 4 }, scale: { value: 1 } },
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec3 sd; uniform sampler2D map; uniform float useMap, rot, clampL, scale; varying vec3 vP;
    void main(){
      vec3 d = normalize(vP); float h = d.y;
      vec3 zen = vec3(0.20, 0.42, 0.95), hor = vec3(0.85, 0.92, 1.0), grd = vec3(0.30, 0.40, 0.17);
      vec3 c = h > 0.0 ? mix(hor, zen, pow(h, 0.6)) * 1.35 : mix(vec3(0.55, 0.6, 0.45), grd, smoothstep(0.0, 0.25, -h));
      float s = max(dot(d, sd), 0.0);
      c += vec3(1.0, 0.92, 0.78) * (pow(s, 12.0) * 1.6 + pow(s, 3.0) * 0.35) * step(0.0, h);
      if (useMap > 0.5) {
        float cr = cos(rot), sr = sin(rot);
        vec3 q = vec3(cr * d.x - sr * d.z, d.y, sr * d.x + cr * d.z);
        vec2 uv = vec2(atan(q.z, q.x) * 0.15915494 + 0.5, asin(clamp(q.y, -1.0, 1.0)) * 0.31830989 + 0.5);
        vec3 e = texture2D(map, uv).rgb;
        float L = dot(e, vec3(0.2126, 0.7152, 0.0722));
        if (L > clampL) e *= clampL / L;
        e *= scale;
        c = h > 0.0 ? e : mix(e, c, 0.5);
      }
      gl_FragColor = vec4(c, 1.0);
    }`
});
const envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), envMat));
function updateProbe(){
  const rt = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType });
  new THREE.CubeCamera(0.1, 100, rt).update(renderer, envScene);
  Promise.resolve(LightProbeGenerator.fromCubeRenderTarget(renderer, rt)).then(p => { envProbe.sh.copy(p.sh); rt.dispose(); });
}
updateProbe();   // HDRI が届くまでは内蔵の空で照らす
// HDRI の画素から、太陽の方角・明るさの頭打ち・全体の明るさの合わせ込みを求める
function analyzeHDR(tex){
  const { width: W, height: H } = tex.image, data = tex.userData.f || tex.image.data, n = W * H, lum = new Float32Array(n);
  let best = 0, bi = 0;
  for (let i = 0; i < n; i++) { const L = data[i*4] * 0.2126 + data[i*4+1] * 0.7152 + data[i*4+2] * 0.0722; lum[i] = L; if (L > best) { best = L; bi = i; } }
  const sample = []; for (let i = 0; i < n; i += 37) sample.push(lum[i]); sample.sort((a, b) => a - b);
  const clampL = Math.max(0.05, sample[Math.floor(sample.length * 0.985)] * 1.5);
  // 上半分（空）の平均の明るさを、内蔵の空とおおよそ同じ（約0.9）にそろえる
  let sum = 0, cnt = 0;
  for (let y = 0; y < H; y++) { const up = tex.flipY ? (H - 1 - y) / H : y / H; if (up < 0.5) continue; for (let x = 0; x < W; x += 2) { sum += Math.min(lum[y*W + x], clampL); cnt++; } }
  const scale = 0.9 / Math.max(1e-4, sum / Math.max(1, cnt));
  // 一番明るい画素の方位（u）を、画面の太陽の方位に合わせる回転角
  const u = ((bi % W) + 0.5) / W, hdrAz = (u - 0.5) * Math.PI * 2, sunAz = Math.atan2(6, 8);
  return { clampL, scale, rot: hdrAz - sunAz };
}
let hdrReq = 0;

// Keep the generated background in sRGB. A separate linear, exposure-calibrated
// approximation supplies the probe; direct light and shadows come from the sun light.
async function imageEnvironment(file){
  const image=new Image();
  image.src=surfaceURL(file);
  await image.decode();
  const W=512,H=256,c=document.createElement('canvas');c.width=W;c.height=H;
  const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(image,0,0,W,H);
  const px=g.getImageData(0,0,W,H).data,f=new Float32Array(W*H*4),h=new Uint16Array(f.length);
  const linear=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const i=4*(y*W+x),j=4*((H-y-1)*W+x);
    const r=linear(px[i]/255),g=linear(px[i+1]/255),b=linear(px[i+2]/255);
    const L=.2126*r+.7152*g+.0722*b, gain=1+.80*THREE.MathUtils.smoothstep(L,.28,.89);
    f[j]=r*gain;f[j+1]=g*gain;f[j+2]=b*gain;f[j+3]=1;
    for(let k=0;k<4;k++)h[j+k]=THREE.DataUtils.toHalfFloat(f[j+k]);
  }
  const tex=new THREE.DataTexture(h,W,H,THREE.RGBAFormat,THREE.HalfFloatType);
  tex.magFilter=tex.minFilter=THREE.LinearFilter;tex.generateMipmaps=false;tex.userData.f=f;tex.needsUpdate=true;
  // Use a separate sunny display panorama for the default environment.
  // Keep the original source for indirect light so changing the visible sky cannot relight the tree.
  let displayImage=image;
  if(file==='sky-clouds.jpg'){
    displayImage=new Image();
    displayImage.src=surfaceURL('sky-clear-display.jpg');
    await displayImage.decode();
  }
  const background=new THREE.Texture(displayImage);
  background.wrapS=THREE.RepeatWrapping;
  background.mapping=THREE.EquirectangularReflectionMapping;
  background.colorSpace=THREE.SRGBColorSpace;background.needsUpdate=true;
  return {tex,background};
}
async function setHDRI(name){
  const file=HDRIS[name],req=++hdrReq;
  if(!file){envMat.uniforms.useMap.value=0;ENV.status='内蔵の空';updateProbe();applyBackground();return;}
  ENV.status='読み込み中…';refreshEnvStatus();
  try{
    const {tex,background}=await imageEnvironment(file);
    if(req!==hdrReq){tex.dispose();background.dispose();return;}
    const a=analyzeHDR(tex);ENV.tex?.dispose();ENV.background?.dispose();
    ENV.tex=tex;ENV.background=background;
    // Display exposure only: the light probe continues to use the unmodified image.
    ENV.backgroundIntensity=SKY_BACKGROUND_INTENSITY[file] ?? 1;
    envMat.uniforms.map.value=tex;envMat.uniforms.useMap.value=1;
    envMat.uniforms.rot.value=0;envMat.uniforms.clampL.value=a.clampL;envMat.uniforms.scale.value=a.scale*1.08; // lift diffuse shadow fill without changing the sun or exposure
    ENV.status=name;
  }catch(e){
    if(req!==hdrReq)return;
    console.warn('Backdrop unavailable',e);
    envMat.uniforms.useMap.value=0;ENV.status='背景の画像を読み込めませんでした';
  }
  updateProbe();applyBackground();refreshEnvStatus();
}
let refreshEnvStatus = () => {};
// 背景に HDRI を出すかどうか（出さないときは従来の空のグラデーション）
function applyBackground(){
  const on = P.hdriBg && envMat.uniforms.useMap.value > 0.5 && ENV.tex;
  if(on){scene.background=ENV.background;scene.backgroundIntensity=ENV.backgroundIntensity;scene.backgroundRotation.set(0,0,0);}
  else {scene.backgroundIntensity=1;applyTheme();}
  sky.visible = false;
}
const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
sun.position.set(8, 16, 6); sun.castShadow = true;
const SM = Math.min(4096, renderer.capabilities.maxTextureSize);
sun.shadow.mapSize.set(SM, SM);
const SUN_DIR = new THREE.Vector3(8, 16, 6).normalize();
scene.add(sun.target);
// 影の範囲を木の大きさにぴったり合わせて、影マップの解像度を無駄なく使う
function fitShadow(top, w){
  const c = new THREE.Vector3(0, top / 2, 0), r = Math.hypot(w / 2 + 2, top / 2 + 0.5);
  sun.target.position.copy(c);
  sun.position.copy(c).addScaledVector(SUN_DIR, r * 3);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: r * 0.5, far: r * 6 });
  sun.shadow.camera.updateProjectionMatrix();
}
sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.025;
scene.add(sun);
// 空：天頂の濃い青から地平線の淡い水色へのグラデーション
const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
  uniforms: { top: { value: new THREE.Color(0x2f6fdc) }, mid: { value: new THREE.Color(0x7fb0ee) }, bot: { value: HORIZON } },
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h = max(normalize(vP).y, 0.0); vec3 c = mix(bot, mid, smoothstep(0.0, 0.18, h)); c = mix(c, top, smoothstep(0.18, 0.75, h)); gl_FragColor = vec4(c, 1.0); }'
}));
sky.renderOrder = -1; scene.add(sky);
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
const ground = (() => {
  const map=surfaceTexture('ground-grass.jpg',true);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  const g=new THREE.PlaneGeometry(3000,3000);
  g.rotateX(-Math.PI/2);
  const uv=g.attributes.uv;
  for(let i=0;i<uv.count;i++) uv.setXY(i,(uv.getX(i)-0.5)*750,(uv.getY(i)-0.5)*750);
  const material=new THREE.MeshStandardMaterial({map,bumpMap:map,bumpScale:0.006,roughness:1});
  const radius={value:1},floor={value:new THREE.Texture()},quality={value:1};
  material.userData.floorQuality=quality;
  floor.value.colorSpace=THREE.SRGBColorSpace;floor.value.wrapS=floor.value.wrapT=THREE.RepeatWrapping;
  material.userData.soilTile={texture:floor.value,fallback:floor.value.image,image:null};
  const soilImage=new Image();
  soilImage.onload=()=>{
    if(soilImage.naturalWidth!==1024 || soilImage.naturalHeight!==1024)return;
    material.userData.soilTile.image=soilImage;floor.value.image=soilImage;floor.value.needsUpdate=true;
  };
  soilImage.src=window.__GROUNDTEX__ || 'ground/neutral-soil.jpg';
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
applyTheme();
new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

// 大きさの目安：身長1.7mの人（簡単な形）
const person = (() => {
  const m = new THREE.MeshStandardMaterial({ color: 0x8a8f99, roughness: 0.8 }), g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 1.1, 4, 12), m); body.position.y = 0.72; body.scale.z = 0.7;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), m); head.position.y = 1.7 - 0.115;
  g.add(body, head); g.traverse(o => { o.castShadow = o.receiveShadow = true; });
  g.visible = P.person; scene.add(g); return g;
})();
