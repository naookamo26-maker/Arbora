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
controls.enableDamping = true; controls.target.set(0, 4, 0); controls.maxPolarAngle = Math.PI * 0.97; controls.maxDistance = 120;   // 下から見上げられるようにする（地面に潜ってもよい）
const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x6f8f45, 0.15); scene.add(hemi);
// 環境光：HDRI（実際に撮影した空の明るさの画像）から、空と地面から回り込む光を作る。
// 軽さを優先し、画素ごとに環境マップを読むのではなく、球面調和（9個の係数）にまとめたライトプローブだけを使う。
// HDRI は Poly Haven の CC0 素材（1K）を、このページに同梱した PNG（RGBE 形式で詰めたもの）から読む。読めないときは内蔵の空で代用する
const HDRI_BASE = 'hdri/';
const HDRIS = { '晴れ時々くもりの空': 'kloofendal_48d_partly_cloudy_puresky_1k', '草原の昼': 'meadow_2_1k', 'なだらかな丘': 'rolling_hills_1k', '内蔵の空（HDRIなし）': '' };
const envProbe = new THREE.LightProbe(); envProbe.intensity = P.envLight; scene.add(envProbe);
const ENV = { tex: null, rot: 0, status: '' };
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
// 同梱の HDRI は PNG に詰めてある（上半分 = RGBE の色の仮数、下半分 = 共通の指数）。
// アルファを使わないので、ブラウザの乗算済みアルファで値が崩れない。ここで浮動小数のテクスチャに戻す
async function loadRGBEPng(url){
  let bmp;
  if (url.startsWith('data:')) {
    // 単体HTML版：埋め込み画像は fetch を使わず画像要素で読み込む（fetch が止められる表示環境でも動くように）
    const img = new Image(); img.src = url; await img.decode();
    bmp = await createImageBitmap(img, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  } else {
    const blob = await (await fetch(url)).blob();
    bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  }
  const W = bmp.width, H2 = bmp.height, H = H2 / 2, cv = document.createElement('canvas'); cv.width = W; cv.height = H2;
  const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(bmp, 0, 0);
  const px = cx.getImageData(0, 0, W, H2).data, out = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, e = px[((y + H) * W + x) * 4], o = ((H - 1 - y) * W + x) * 4;   // 下の行から並べる（flipY なし）
    const f = e ? Math.pow(2, e - 136) : 0;
    out[o] = (px[i] + 0.5) * f; out[o+1] = (px[i+1] + 0.5) * f; out[o+2] = (px[i+2] + 0.5) * f; out[o+3] = 1;
  }
  // 表示用は半精度（なめらかに補間できる）。解析用に単精度も残す
  const half = new Uint16Array(out.length); for (let i = 0; i < out.length; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.min(out[i], 65000));
  const tex = new THREE.DataTexture(half, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.magFilter = THREE.LinearFilter; tex.userData.f = out; tex.needsUpdate = true; return tex;
}
async function setHDRI(name){
  const file = HDRIS[name], req = ++hdrReq;   // 続けて切り替えたときは最後の選択だけを使う
  if (!file) { envMat.uniforms.useMap.value = 0; ENV.status = '内蔵の空'; updateProbe(); applyBackground(); return; }
  ENV.status = '読み込み中…'; refreshEnvStatus();
  try {
    // 単体HTML版では、HDRIの画像をページに埋め込んである（window.__HDRI__）
    const tex = await loadRGBEPng((window.__HDRI__ && window.__HDRI__[file]) || HDRI_BASE + file + '.rgbe.png');
    if (req !== hdrReq) { tex.dispose(); return; }
    tex.mapping = THREE.EquirectangularReflectionMapping; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    if (ENV.tex) ENV.tex.dispose();
    const a = analyzeHDR(tex);
    ENV.tex = tex; ENV.rot = a.rot;
    envMat.uniforms.map.value = tex; envMat.uniforms.useMap.value = 1; envMat.uniforms.rot.value = a.rot; envMat.uniforms.clampL.value = a.clampL; envMat.uniforms.scale.value = a.scale;
    ENV.status = 'HDRI：' + name;
  } catch (e) {
    if (req !== hdrReq) return;
    console.warn('HDRI を読み込めませんでした', e);
    envMat.uniforms.useMap.value = 0; ENV.status = 'HDRI を読み込めず、内蔵の空を使用中';
  }
  updateProbe(); applyBackground(); refreshEnvStatus();
}
let refreshEnvStatus = () => {};
// 背景に HDRI を出すかどうか（出さないときは従来の空のグラデーション）
function applyBackground(){
  const on = P.hdriBg && envMat.uniforms.useMap.value > 0.5 && ENV.tex;
  if (on) { scene.background = ENV.tex; scene.backgroundIntensity = envMat.uniforms.scale.value * 1.1; scene.backgroundRotation.set(0, -ENV.rot, 0); }
  else applyTheme();
  sky.visible = !on;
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
function forestFloorTile(){
 const n=1024,c=document.createElement('canvas');c.width=c.height=n;
 const g=c.getContext('2d'),r=rng(3892),tones=['#3d342b','#544638','#806c53','#988367','#655442'];
 const wrap=(x,y,w,draw)=>{for(const u of [0,x<w?n:x>n-w?-n:null])for(const v of [0,y<w?n:y>n-w?-n:null])if(u!==null&&v!==null)draw(x+u,y+v)};
 g.fillStyle='#675746';g.fillRect(0,0,n,n);
 for(let i=0;i<26000;i++){const x=r()*n,y=r()*n,b=.25+4.1*r()**3;g.globalAlpha=.10+r()*.38;g.fillStyle=tones[Math.floor(r()*tones.length)];wrap(x,y,b*1.5,(u,v)=>{g.beginPath();g.ellipse(u,v,b*1.5,b,.45,0,6.283);g.fill()})}
 for(let i=0;i<105;i++){const x=r()*n,y=r()*n,b=.8+5.6*r()**2,a=r()*6.283;g.globalAlpha=.19+r()*.29;wrap(x,y,b+2,(u,v)=>{g.fillStyle='#423b32';g.beginPath();g.ellipse(u,v+.65,b*1.14,b*.65,a,0,6.283);g.fill();g.fillStyle='#91877a';g.beginPath();for(let j=0;j<7;j++){const t=a+j*6.283/7,d=b*(.73+.23*Math.cos(j*17.7+a));g.lineTo(u-.3+Math.cos(t)*d,v-.55+Math.sin(t)*d*.65)}g.closePath();g.fill()})}
 const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());return t;
}
const ground = (() => {
  const canvas=document.createElement('canvas'), size=768;
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d'), random=rng(934);
  ctx.fillStyle='#788254';
  ctx.fillRect(0,0,size,size);
  const palette=['#3c5030','#566b38','#82934e','#657940','#a0a65f','#b7ac72','#5c613b'];
  for(let i=0;i<12000;i++){
    const x=size*random(),y=size*random(),angle=6.28*random();
    const color=palette[Math.floor(random()*palette.length)];
    const blade=5+12*random();
    // 境界に掛かる株は反対側にも描く。
    const path=new Path2D();
    for(let j=0;j<6;j++){
      const a=angle+2.6*(random()-0.5),len=blade*(0.45+random()*0.55);
      const u=Math.cos(a),v=Math.sin(a),w=0.45+random()*0.95;
      path.moveTo(-w*v,w*u);
      path.quadraticCurveTo(len*u*0.5-2*w*v,len*v*0.5+2*w*u,len*u,len*v);
      path.lineTo(w*v,-w*u);path.closePath();
    }
    ctx.fillStyle=color;
    for(const dx of [0,x<20?size:x>size-20?-size:null]){
      for(const dy of [0,y<20?size:y>size-20?-size:null]){
        if(dx===null||dy===null) continue;
        ctx.setTransform(1,0,0,1,x+dx,y+dy);
        ctx.fill(path);
      }
    }
  }
  const map=new THREE.CanvasTexture(canvas);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  const g=new THREE.PlaneGeometry(3000,3000);
  g.rotateX(-Math.PI/2);
  const uv=g.attributes.uv;
  for(let i=0;i<uv.count;i++) uv.setXY(i,(uv.getX(i)-0.5)*750,(uv.getY(i)-0.5)*750);
  const material=new THREE.MeshStandardMaterial({map,bumpMap:map,bumpScale:0.006,roughness:1});
  const radius={value:1},floor={value:forestFloorTile()},quality={value:1};
  material.userData.floorQuality=quality;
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
