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
// 地面：明るい草地。色むらと、ところどころの白い花を頂点色で描く
const ground = (() => {
  const g = new THREE.PlaneGeometry(3000, 3000, 160, 160); g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
  const a = new THREE.Color(0x7fae4a), b = new THREE.Color(0xa6c766);
  const GR = rng(99);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const n = 0.5 + 0.25 * Math.sin(x * 0.11 + Math.sin(z * 0.07) * 2) + 0.25 * Math.sin(z * 0.13 + Math.cos(x * 0.05) * 2);
    c.copy(a).lerp(b, Math.min(1, Math.max(0, n)));
    c.offsetHSL(0, 0, (GR() - 0.5) * 0.03);
    col[i*3] = c.r; col[i*3+1] = c.g; col[i*3+2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  m.receiveShadow = true; return m;
})();
scene.add(ground);
// 草地は環境光を控えめに（白っぽく飛ばず、木の影も見えるように）
ground.material.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= 0.35;'); };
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
