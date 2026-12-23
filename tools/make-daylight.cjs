// 空の画像から、環境光の係数（球面調和の9個×RGB）と、画像が届くまで表示する小さな空を作り、src/js/090-daylight.js に書き出す。
// アプリは起動のたびに計算せず、この値をすぐに使う。空の画像か下の計算を変えたときだけ実行する。
//   node tools/make-daylight.cjs   （headless Chromium と Playwright が要る）
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
// key：設定の名前（090-scene.js の SKIES）。light：環境光を求める画像。shown：背景に出す画像
const LIST = [
  { key: 'clouds', light: 'sky-source/sky-clouds.jpg', shown: 'surface/sky-clear-display.jpg' },
  { key: 'meadow', light: 'surface/sky-meadow.jpg', shown: 'surface/sky-meadow.jpg' },
  { key: 'hills', light: 'surface/sky-hills.jpg', shown: 'surface/sky-hills.jpg' },
  { key: 'builtin' },
];
const TYPES = { '.js': 'text/javascript', '.jpg': 'image/jpeg' };
const server = http.createServer((q, r) => {
  if (q.url === '/') { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<!DOCTYPE html><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>'); return; }
  const file = q.url.startsWith('/three/') ? path.join(ROOT, 'node_modules', q.url) : path.join(ROOT, 'assets', q.url);
  if (!fs.existsSync(file)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); r.end(fs.readFileSync(file));
});

async function compute(list){
  const THREE = await import('three'), { LightProbeGenerator } = await import('three/addons/lights/LightProbeGenerator.js');
  const renderer = new THREE.WebGLRenderer();
  const envMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { sd: { value: new THREE.Vector3(8, 16, 6).normalize() }, map: { value: null }, useMap: { value: 0 }, clampL: { value: 4 }, scale: { value: 1 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    // 画像の太陽は、影を落とす平行光源と二重にならないよう明るさを頭打ちにし、地面側は草地の色を半分混ぜる
    fragmentShader: `uniform vec3 sd; uniform sampler2D map; uniform float useMap, clampL, scale; varying vec3 vP;
      void main(){
        vec3 d = normalize(vP); float h = d.y;
        vec3 zen = vec3(0.20, 0.42, 0.95), hor = vec3(0.85, 0.92, 1.0), grd = vec3(0.30, 0.40, 0.17);
        vec3 c = h > 0.0 ? mix(hor, zen, pow(h, 0.6)) * 1.35 : mix(vec3(0.55, 0.6, 0.45), grd, smoothstep(0.0, 0.25, -h));
        float s = max(dot(d, sd), 0.0);
        c += vec3(1.0, 0.92, 0.78) * (pow(s, 12.0) * 1.6 + pow(s, 3.0) * 0.35) * step(0.0, h);
        if (useMap > 0.5) {
          vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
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
  const pixels = async (file, W, H) => {
    const image = new Image(); image.src = file; await image.decode();
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(image, 0, 0, W, H);
    return g.getImageData(0, 0, W, H).data;
  };
  // sRGB の画像を線形の光に直し、白く飛んだ所を少し明るくする
  async function lightOf(file){
    const W = 512, H = 256, px = await pixels(file, W, H), f = new Float32Array(W * H * 4), half = new Uint16Array(f.length), lum = new Float32Array(W * H);
    const linear = x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = 4 * (y * W + x), k = (H - y - 1) * W + x, j = 4 * k;
      const c = [0, 1, 2].map(n => linear(px[i + n] / 255)), L = .2126 * c[0] + .7152 * c[1] + .0722 * c[2], gain = 1 + .80 * THREE.MathUtils.smoothstep(L, .28, .89);
      for (let n = 0; n < 3; n++) f[j + n] = c[n] * gain;
      f[j + 3] = 1; lum[k] = L * gain;
      for (let n = 0; n < 4; n++) half[j + n] = THREE.DataUtils.toHalfFloat(f[j + n]);
    }
    const sample = []; for (let i = 0; i < lum.length; i += 37) sample.push(lum[i]); sample.sort((a, b) => a - b);
    const clampL = Math.max(0.05, sample[Math.floor(sample.length * 0.985)] * 1.5);
    // 上半分（空）の平均の明るさを約0.9にそろえる
    let sum = 0, cnt = 0; for (let y = H / 2; y < H; y++) for (let x = 0; x < W; x += 2) { sum += Math.min(lum[y * W + x], clampL); cnt++; }
    const map = new THREE.DataTexture(half, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
    map.magFilter = map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
    return { map, clampL, scale: 1.08 * 0.9 / Math.max(1e-4, sum / cnt) };   // 1.08：影の中を少し持ち上げる
  }
  const out = {};
  for (const { key, light, shown } of list) {
    const u = envMat.uniforms; u.useMap.value = light ? 1 : 0;
    if (light) { const l = await lightOf(light); u.map.value = l.map; u.clampL.value = l.clampL; u.scale.value = l.scale; }
    const rt = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType });
    new THREE.CubeCamera(0.1, 100, rt).update(renderer, envScene);
    const probe = await LightProbeGenerator.fromCubeRenderTarget(renderer, rt);
    out[key] = { sh: probe.sh.toArray().map(v => +v.toFixed(5)) };
    if (shown) {   // 32×16 の空。RGB を下の行から並べる（DataTexture の並び）
      const W = 32, H = 16, px = await pixels(shown, W, H); let s = '';
      for (let y = H - 1; y >= 0; y--) for (let x = 0; x < W; x++) for (let n = 0; n < 3; n++) s += String.fromCharCode(px[4 * (y * W + x) + n]);
      out[key].tiny = btoa(s);
    }
  }
  return out;
}

server.listen(0, async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage(); page.on('pageerror', e => console.error(e));
    await page.goto('http://localhost:' + server.address().port + '/');
    const out = await page.evaluate(compute, LIST);
    const rows = Object.entries(out).map(([k, v]) => '  ' + k + ': ' + JSON.stringify(v).replace(/"(sh|tiny)":/g, '$1: ')).join(',\n');
    fs.writeFileSync(path.join(ROOT, 'src/js/090-daylight.js'),
`/* ---------- 空ごとの環境光 ----------
   tools/make-daylight.cjs が作る（手で書き換えない）。
   sh：環境光の係数（球面調和の9個×RGB）。tiny：空の画像が届くまで背景に出す 32×16 の空（RGB、下の行から） */
const DAYLIGHT = {
${rows}
};
`);
    console.log(Object.keys(out).join(' '), 'を書き出しました');
  } finally { await browser.close(); server.close(); }
});
