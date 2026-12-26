/* ---------- インポスター（どの向きからも見られる板） ----------
   LOD のいちばん遠い段。木を半球の grid × grid 方向から平行投影で焼いて1枚に並べ、いつもカメラを向く板1枚に、
   見る向きに近い3方向の絵を混ぜて映す（octahedral impostor と呼ばれる方式）。木は地面の下から見ないので、
   全球ではなく上半分だけに画素を使う。向きの並べ方は、八面体の上半分を正方形に開いた形で、縁が真横、中央が真上になる。
     color：A が切り抜き、normal と mask は半分の大きさ（使う大きさでは見分けがつかず、メモリが半分になる）。
     normal：木の座標での向きと、A に奥行き（その向きの手前が明るい）、mask：R 遮蔽、G 葉・花の所、B 粗さ
   奥行きは、焼いた向きと見る向きのずれで絵が動く分（視差）を補うのに使う。
   材質には専用のシェーダーが要る。計算の部分（IMPOSTOR_CORE）は GLSL と HLSL のどちらでも読める書き方にし、画面と書き出しで同じものを使う */
const CARD = { over: 3, cut: .5 };   // 縮小前の倍率、切り抜きのしきい値
// 1辺に並べる向きの数 grid（撮影の数は grid × grid）と、色の画像の1辺 size は lodSettings で選ぶ。
// 1方向の絵の1辺 cell は、画像を割り切れないときは切り捨てる（12方向なら画像の 21/256）。余りは右と上の端に残り、pad が埋める
const cardLook = () => { const { cardGrid: grid, cardSize: size } = lodSettings.value; return { grid, size, cell: Math.floor(256 / grid) * size / 256 }; };
const IMPOSTOR_CORE = `
// 並びの (列, 行) に焼いてある向き。木の中心から見る側へ向かう。Y が上
float3 arboraFrame(float2 cell) {
  float2 e = cell / (ARBORA_GRID - 1.0) * 2.0 - 1.0;
  float2 p = float2(e.x + e.y, e.x - e.y) * 0.5;
  return normalize(float3(p.x, 1.0 - abs(p.x) - abs(p.y), p.y));
}
// 向き d から見たときの、画面の右 x と上 y
void arboraAxes(float3 d, out float3 x, out float3 y) {
  float l = length(d.xz);
  x = l > 0.0001 ? float3(d.z / l, 0.0, -d.x / l) : float3(1.0, 0.0, 0.0);
  y = cross(d, x);
}
// 見る向き d を囲む3方向と、混ぜる割合
void arboraPick(float3 d, out float2 a, out float2 b, out float2 c, out float3 w) {
  float up = max(d.y, 0.0);
  float2 p = d.xz / max(abs(d.x) + up + abs(d.z), 0.0001);
  float2 g = clamp(float2(p.x + p.y, p.x - p.y) * 0.5 + 0.5, 0.0, 1.0) * (ARBORA_GRID - 1.0);
  a = min(floor(g), float2(ARBORA_GRID - 2.0, ARBORA_GRID - 2.0));
  float2 f = g - a;
  bool right = f.x > f.y;
  b = a + (right ? float2(1.0, 0.0) : float2(0.0, 1.0));
  c = a + float2(1.0, 1.0);
  w = right ? float3(1.0 - f.x, f.x - f.y, f.y) : float3(1.0 - f.y, f.y - f.x, f.x);
  w = w * w;   // いちばん近い向きを強めて、ぼけを抑える
  w /= w.x + w.y + w.z;
}
// 1方向の絵から読む所。from：木の中心から見たカメラの位置、ray：そこから画素へ向かう向き。どちらも木の座標で、radius で割った大きさ
float2 arboraAim(float2 cell, float3 from, float3 ray, float depth) {
  float3 d = arboraFrame(cell);
  float3 x;
  float3 y;
  arboraAxes(d, x, y);
  float3 q = from + ray * ((depth - dot(from, d)) / min(dot(ray, d), -0.05));
  return clamp(float2(dot(q, x), dot(q, y)) * 0.5 + 0.5, 0.5 / ARBORA_CELL, 1.0 - 0.5 / ARBORA_CELL);
}
void arboraAdd(float2 cell, float weight, float3 from, float3 ray, inout float4 color, inout float3 normal, inout float3 mask) {
  float2 flat0 = (cell + arboraAim(cell, from, ray, 0.0)) * ARBORA_STEP;
  float2 dx = ddx(flat0);
  float2 dy = ddy(flat0);
  // 奥行きは、1方向の絵の 1/32 の幅をならして読む。葉1枚ずつの凹凸でずらすと、近くで絵が渦を巻く
  float2 wx = float2(ARBORA_STEP / 32.0, 0.0);
  float2 wy = wx.yx;
  float depth = ARBORA_NORMAL(flat0, wx, wy).a * 2.0 - 1.0;
  float2 uv = (cell + arboraAim(cell, from, ray, depth)) * ARBORA_STEP;
  depth = ARBORA_NORMAL(uv, wx, wy).a * 2.0 - 1.0;
  uv = (cell + arboraAim(cell, from, ray, depth)) * ARBORA_STEP;
  float4 c = ARBORA_COLOR(uv, dx, dy);
  float a = c.a * weight;
  color += float4(c.rgb * a, a);
  normal += (ARBORA_NORMAL(uv, dx, dy).rgb * 2.0 - 1.0) * a;
  mask += ARBORA_MASK(uv, dx, dy).rgb * a;
}
// 画素の色（A は切り抜き）・法線（木の座標）・mask。view：木の中心からカメラへの向き。板の全体で同じ値を渡す
void arboraImpostor(float3 view, float3 from, float3 ray, out float4 color, out float3 normal, out float3 mask) {
  float2 a;
  float2 b;
  float2 c;
  float3 w;
  arboraPick(view, a, b, c, w);
  color = float4(0.0, 0.0, 0.0, 0.0);
  normal = float3(0.0, 0.0, 0.0);
  mask = float3(0.0, 0.0, 0.0);
  arboraAdd(a, w.x, from, ray, color, normal, mask);
  arboraAdd(b, w.y, from, ray, color, normal, mask);
  arboraAdd(c, w.z, from, ray, color, normal, mask);
  float s = max(color.a, 0.0001);
  color.rgb /= s;
  mask /= s;
  normal = normalize(normal + view * 0.0001);
}
// 板の角（corner は -1〜1）の位置。木の中心が原点、radius で割った大きさ。view：木の中心からカメラへの向き、far：カメラまでの距離
float3 arboraCorner(float2 corner, float3 view, float far) {
  float3 x;
  float3 y;
  arboraAxes(view, x, y);
  return (x * corner.x + y * corner.y) * min(1.5, far / sqrt(max(far * far - 1.0, 0.0001)));
}
`;
// 焼く向きの (列, 行) から向きを求める。IMPOSTOR_CORE の arboraFrame と同じ式
const frameDir = (i, j, grid) => { const n = grid - 1, u = i / n * 2 - 1, v = j / n * 2 - 1, x = (u + v) / 2, z = (u - v) / 2; return V3(x, 1 - Math.abs(x) - Math.abs(z), z).normalize(); };
// 画面の材質と同じ計算で、光を当てる前の値だけを出す材質。3枚の画像へ一度に書く
function bakeMaterial(source, sphere){
  const m = source.clone(), leaf = source === leafMat;
  m.onBeforeCompile = (sh, r) => {
    source.onBeforeCompile.call(source, sh, r);
    sh.uniforms.uBall = { value: sphere };
    sh.fragmentShader = 'layout(location = 1) out highp vec4 bakeNormal;\nlayout(location = 2) out highp vec4 bakeMask;\nuniform vec4 uBall;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', `
      vec3 spot = (vec4(-vViewPosition - viewMatrix[3].xyz, 0.0) * viewMatrix).xyz;
      if (spot.y < -0.05) discard;   // 地中の根は写さない
      vec3 bare = diffuseColor.rgb${leaf ? ' * (0.6 + 0.6 * abs(dot(normalize(vNormal), vec3(0.3, 0.8, 0.5))))' : ''};   // 葉は1枚ずつの向きの明暗を残す
      gl_FragColor = vec4(mix(bare * 12.92, 1.055 * pow(max(bare, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, bare)), 1.0);
      bakeNormal = vec4((vec4(normal, 0.0) * viewMatrix).xyz * 0.5 + 0.5, (viewMatrix * vec4(spot - uBall.xyz, 0.0)).z / uBall.w * 0.5 + 0.5);
      bakeMask = vec4(vAO, ${leaf ? '1.0' : '0.0'}, roughnessFactor, 1.0);`);
  };
  m.customProgramCacheKey = () => source.customProgramCacheKey() + '-bake';
  return m;
}
// 画像 at を、cover（色の画像）で写っている画素だけの平均で 1/k に縮める。alpha なら A は写った割合、そうでなければ A も平均する
function shrinkCells(at, cover, w, h, k, alpha){
  const W = w / k, H = h / k, out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, a = 0, c = 0;
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) { const o = 4 * ((y*k + j) * w + x*k + i); if (cover[o+3] > 127) { r += at[o]; g += at[o+1]; b += at[o+2]; a += at[o+3]; c++; } }
    const o = 4 * (y*W + x);
    if (c) { out[o] = r / c; out[o+1] = g / c; out[o+2] = b / c; out[o+3] = alpha ? 255 * c / (k*k) : a / c; }
  }
  return out;
}
// 何も写っていない画素（cover の A が 0）へ、まわりの値を channels 個だけ広げる。縮小した画像（ミップマップ）の縁に黒が混ざるのと、奥行きが急に変わるのを防ぐ。
// 隣の向きの絵が混ざらないよう、1方向の中だけで広げる
function bleed(px, cover, n, cell, channels){
  for (let cy = 0; cy < n; cy += cell) for (let cx = 0; cx < n; cx += cell) {
    const at = (x, y) => 4 * ((cy + y) * n + cx + x), base = new Float32Array(cell * cell * 5);
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) { const o = at(x, y), q = 5 * (y*cell + x); if (cover[o+3]) { for (let c = 0; c < channels; c++) base[q+c] = px[o+c]; base[q+4] = 1; } }
    const levels = [{ n: cell, d: base }];
    while (levels.at(-1).n > 1) {
      const { n: s, d } = levels.at(-1), h = (s + 1) >> 1, e = new Float32Array(h * h * 5);
      for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) for (let c = 0; c < 5; c++) e[5*((y>>1)*h+(x>>1))+c] += d[5*(y*s+x)+c];
      levels.push({ n: h, d: e });
    }
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const o = at(x, y); if (cover[o+3]) continue;
      for (let l = 1; l < levels.length; l++) { const { n: s, d } = levels[l], q = 5 * ((y >> l) * s + (x >> l)); if (d[q+4] > 0) { for (let c = 0; c < channels; c++) px[o+c] = d[q+c] / d[q+4]; break; } }
    }
  }
}
// n 画素の画像を、端の画素を延ばして size 画素に広げる
function pad(px, n, size){
  if (n === size) return px;
  const out = new Uint8Array(size * size * 4), from = new Uint32Array(px.buffer), to = new Uint32Array(out.buffer);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) to[y*size+x] = from[Math.min(y, n-1) * n + Math.min(x, n-1)];
  return out;
}
// 遠くで写る大きさ（block 画素ずつの平均）での葉の明暗を強める。小さく縮むと明暗がならされ、のっぺりした塊に見えるため
function rough(color, mask, n, block){
  const m = Math.ceil(n / block), sum = new Float32Array(m * m), many = new Float32Array(m * m); let all = 0, count = 0;
  const each = f => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = 4 * (y*n + x); if (color[i+3] && mask[i+1] > 127) f(i, Math.floor(y / block) * m + Math.floor(x / block)); } };
  each((i, b) => { const l = color[i] + 2 * color[i+1] + color[i+2]; sum[b] += l; many[b]++; all += l; count++; });
  each((i, b) => { const f = Math.min(1.35, Math.max(.6, (sum[b] / many[b] / (all / count)) ** .6)); for (let c = 0; c < 3; c++) color[i+c] = Math.min(255, color[i+c] * f); });
}
// 切り抜いた後に残る広さが、もとの木の写る広さと同じになるよう、A を調整する。細かい葉がまばらに写る樹冠は、そのまま切り抜くと詰まって見える
// 細い枝は、かすかに写っているだけの所も残るように濃くする
function keepCover(color, mask){
  const many = new Uint32Array(256); let sum = 0; for (let i = 3; i < color.length; i += 4) { many[color[i]]++; sum += color[i] / 255; }
  let t = 255, n = many[255]; while (t > 1 && n + many[t-1] <= sum) n += many[--t];
  for (let i = 3; i < color.length; i += 4) if (color[i]) color[i] = Math.max(1, Math.min(255, color[i] * CARD.cut * 255 / t * (mask[i-2] < 90 ? 1.6 : 1)));
}
const impostor = (() => {
  // 焼いた結果は、写るもの（木部・苔・葉の形と色、材質）が同じなら使い回す。葉の表示や「テクスチャ」を切り替えて戻したときも焼き直さない
  const kept = [];   // 新しく使った順の { mark, value }
  let job = null;    // 焼いている途中の { mark, done }
  const woodMark = g => g ? shapeMark(g, ['position', 'normal', 'uv', 'aAO', 'color']) : '';
  function body(){
    const canopy = P.leaves ? finishedLeaves() : null;
    return [lodSettings.value.cardGrid, lodSettings.value.cardSize, woodMark(trunk.geometry), woodMark(mossMesh?.geometry), canopy ? [canopy.instanceMatrix.array, canopy.instanceColor?.array, canopy.geometry.attributes.aAO.array].map(a => a ? dataMark(a) : '').join() : 'bare', P.barkColor].join('|');
  }
  const markOf = (textured = P.textures) => body() + '|' + materialKey(textured);
  // 「テクスチャ」を切った表示では、画面のシェーダーが色を外すので、テクスチャ付きで焼いた物もそのまま使える。exact は書き出し用で、色も今の表示と同じ物だけ
  const marks = exact => exact || P.textures ? [markOf()] : [markOf(), markOf(true)];
  function find(exact){
    const list = marks(exact), i = kept.findIndex(k => list.includes(k.mark)); if (i < 0) return null;
    if (i) kept.unshift(...kept.splice(i, 1));
    return kept[0].value;
  }
  async function bake(mine){
    await Promise.all([...imageBarkPending.values()]);
    await Promise.all([...surfaceTextures].map(t => t.userData.ready));
    if (mossMesh) await readyMoss(mossMesh.userData.barkStage).then(syncMossMaterial).catch(() => {});
    // 1方向の 128 画素は、標準の LOD2 を使う大きさと同じくらいなので、その形で焼く。設定で段を変えても、焼く形は変えない（明るさの係数を合わせてあるため）
    const woods = await lodWood.get(); if (!woods || job !== mine || mine.mark !== markOf()) return null;   // 待つ間に木や表示が替わった。ここから先は材質を写し取るので、表示を切り替えても焼き続けられる
    const canopy = P.leaves ? finishedLeaves() : null, geo = woods.far, box = [];
    // 木の全体が入る球。地中の根は写さない
    const pos = geo.attributes.position; for (let i = 0; i < pos.count; i++) if (pos.getY(i) > -.05) box.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    if (canopy) { const M = canopy.instanceMatrix.array; for (let i = 0; i < canopy.count; i++) box.push(M[i*16+12], M[i*16+13], M[i*16+14]); }
    const bounds = new THREE.Box3().setFromArray(box), center = bounds.getCenter(V3()); let radius = 0;
    for (let i = 0; i < box.length; i += 3) radius = Math.max(radius, Math.hypot(box[i] - center.x, box[i+1] - center.y, box[i+2] - center.z));
    radius = (radius + (canopy ? .25 : .05)) * 1.03;

    const sphere = new THREE.Vector4(center.x, center.y, center.z, radius), mats = new Map(), swap = m => Array.isArray(m) ? m.map(swap) : mats.get(m) ?? mats.set(m, bakeMaterial(m, sphere)).get(m);
    const stage = new THREE.Scene(), wood = new THREE.Mesh(geo, swap(LOD_WOOD_MATS)); wood.frustumCulled = false; stage.add(wood);
    if (geo.userData.moss) { const moss = new THREE.Mesh(geo.userData.moss, swap(MOSS_MATS)); moss.frustumCulled = false; stage.add(moss); }
    const crown = canopy && sprigMesh(canopy, sprigsFor(canopy, { canopy: SPECIES[P.species].needle ? LOD_BAKE.needles : LOD_BAKE.canopy }), swap(leafMat)); if (crown) stage.add(crown);
    // 1行ずつ、横に並べて描く
    const { grid, cell, size } = mine.look, N = grid * cell, over = Math.max(1, Math.min(cell > 128 ? 2 : CARD.over, Math.floor(renderer.capabilities.maxTextureSize / N))), big = cell * over, W = grid * big, maps = [0, 1, 2].map(() => new Uint8Array(N * N * 4));
    const target = new THREE.WebGLRenderTarget(W, big, { count: 3, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), px = maps.map(() => new Uint8Array(W * big * 4));
    const cam = new THREE.OrthographicCamera(-radius, radius, radius, -radius, .1, 4 * radius), gl = renderer.getContext(); cam.matrixAutoUpdate = false;
    try {
      for (let j = 0; j < grid; j++) {
        // 画面の描画と交互に進むので、変えた状態は1行ごとに戻す
        const keep = [U.uWind.value, U.uNear.value, U.uOpen.value, U.uPlain.value, U.uBones.value], color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), shadow = renderer.shadowMap.needsUpdate, auto = renderer.autoClear;
        U.uWind.value = U.uNear.value = U.uPlain.value = 0; U.uOpen.value = 1; windRest(true); renderer.shadowMap.needsUpdate = false; renderer.autoClear = false;
        renderer.setClearColor(0, 0); target.viewport.set(0, 0, W, big); renderer.setRenderTarget(target); renderer.clear();
        for (let i = 0; i < grid; i++) {
          const z = frameDir(i, j, grid), x = V3(z.z, 0, -z.x).normalize();
          cam.matrix.makeBasis(x, V3().crossVectors(z, x), z).setPosition(V3().copy(center).addScaledVector(z, 2 * radius)); cam.updateMatrixWorld(true);
          target.viewport.set(i * big, 0, big, big); renderer.setRenderTarget(target); renderer.render(stage, cam);
        }
        for (let k = 0; k < 3; k++) { gl.readBuffer(gl.COLOR_ATTACHMENT0 + k); gl.readPixels(0, 0, W, big, gl.RGBA, gl.UNSIGNED_BYTE, px[k]); }
        gl.readBuffer(gl.COLOR_ATTACHMENT0);
        renderer.setRenderTarget(null); renderer.setClearColor(color, alpha); renderer.shadowMap.needsUpdate = shadow; renderer.autoClear = auto;
        windRest(false); [U.uWind.value, U.uNear.value, U.uOpen.value, U.uPlain.value, U.uBones.value] = keep;
        maps.forEach((m, k) => m.set(shrinkCells(px[k], px[0], W, big, over, !k), 4 * N * cell * j));
        await new Promise(done => setTimeout(done, 0));
        if (job !== mine) return null;
      }
    } finally { target.dispose(); for (const m of mats.values()) m.dispose(); if (crown) { crown.geometry.dispose(); crown.dispose(); } }
    let [color, full, marks] = maps;
    // 板1枚では枝葉が落とし合う影が付かないので、樹冠の中と幹の暗さを、色に焼き込む
    const [base, open] = SPECIES[P.species].needle || SPECIES[P.species].kind === 'conifer' ? [.3, .95] : P.species === 'サクラ' && P.blossom ? [.55, .8] : [.42, .6];   // LOD3 と並べて、同じ明るさに見える値
    const dim = (i, leaf) => { const ao = marks[i] / 255; return leaf ? base + open * ao : canopy ? .38 + .5 * ao : 1; };
    for (let i = 0; i < color.length; i += 4) if (color[i+3]) { const f = Math.min(1, dim(i, marks[i+1] > 127)) ** (1 / 2.2); for (let c = 0; c < 3; c++) color[i+c] *= f; }
    if (canopy) rough(color, marks, N, Math.max(1, Math.round(cell / 32)));
    const half = N / 2, some = shrinkCells(color, color, N, N, 2, true); let normal = shrinkCells(full, color, N, N, 2), mask = shrinkCells(marks, color, N, N, 2);
    bleed(normal, some, half, cell / 2, 4); bleed(mask, some, half, cell / 2, 3); bleed(color, color, N, cell, 3);
    for (let i = 3; i < mask.length; i += 4) mask[i] = 255;
    keepCover(color, marks);
    color = pad(color, N, size); normal = pad(normal, half, size / 2); mask = pad(mask, half, size / 2);
    const texture = (data, srgb) => { const n = Math.sqrt(data.length / 4), t = new THREE.DataTexture(data, n, n); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
    // 板。頂点の位置はシェーダーが決める。シェーダーのない所でも大きさが分かるよう、正面を向いた板の位置を入れておく
    const geometry = new THREE.PlaneGeometry(2 * radius, 2 * radius).translate(center.x, center.y, center.z); geometry.boundingSphere = new THREE.Sphere(center, radius * 1.5);
    return { grid, cell, size, color, normal, mask, center, radius, geometry, textures: [texture(color, true), texture(normal), texture(mask)] };
  }
  return {
    get ready(){ return trunk ? find() : null; },
    get(exact = false){
      const value = find(exact); if (value) return Promise.resolve(value);
      if (job && marks(exact).includes(job.mark)) return job.done;
      const mine = job = { mark: markOf(), look: cardLook() };
      return mine.done = bake(mine).then(made => {
        if (made) {
          kept.unshift({ mark: mine.mark, value: made });
          // 控えるのは、標準の大きさで3つ分（スマホは2つ分）の画素まで。大きな画像では数を減らす
          const room = (isMobile() ? 2 : 3) * 2048 ** 2, area = v => v.size ** 2; let used = 0, n = 0;
          while (n < kept.length && n < 4 && (!n || used + area(kept[n].value) <= room)) used += area(kept[n++].value);
          for (const { value } of kept.splice(n)) { value.geometry.dispose(); value.textures.forEach(t => t.dispose()); }
        }
        return made;
      }).finally(() => { if (job === mine) job = null; });
    },
  };
})();
// 画面で確かめるための材質。葉・花の所だけ、画面の葉（080）と同じ透ける光を足す（樹冠の中で遮られる分だけ弱める）
const CARD_U = { cardColor: { value: null }, cardNormal: { value: null }, cardMask: { value: null }, cardGrid: { value: 16 }, cardCell: { value: 128 }, cardStep: { value: 1 / 16 }, cardBall: { value: new THREE.Vector4(0, 0, 0, 1) } };
const CARD_GLSL = `#define float2 vec2
#define float3 vec3
#define float4 vec4
#define ddx dFdx
#define ddy dFdy
#define ARBORA_COLOR(uv, dx, dy) textureGrad(cardColor, uv, dx, dy)
#define ARBORA_NORMAL(uv, dx, dy) textureGrad(cardNormal, uv, dx, dy)
#define ARBORA_MASK(uv, dx, dy) textureGrad(cardMask, uv, dx, dy)
uniform sampler2D cardColor; uniform sampler2D cardNormal; uniform sampler2D cardMask; uniform float cardGrid; uniform float cardCell; uniform float cardStep;
#define ARBORA_GRID cardGrid
#define ARBORA_CELL cardCell
#define ARBORA_STEP cardStep
`;
const CARD_VARY = 'varying vec3 cardFrom; varying vec3 cardRay; varying vec3 cardView; uniform vec4 cardBall;\n';
function cardPatch(sh){
  Object.assign(sh.uniforms, CARD_U);
  // 頂点では画像を読まないので、板の角を決める関数だけを使う
  const corner = IMPOSTOR_CORE.slice(IMPOSTOR_CORE.indexOf('// 向き d から見たとき'), IMPOSTOR_CORE.indexOf('// 見る向き d を囲む')) + IMPOSTOR_CORE.slice(IMPOSTOR_CORE.indexOf('// 板の角'));
  sh.vertexShader = '#define float2 vec2\n#define float3 vec3\n' + CARD_VARY + corner + sh.vertexShader.replace('#include <begin_vertex>', `
    // カメラの位置と向きは、影を描くとき（平行投影の光）にも同じ式で求まるよう、行列から取り出す
    mat4 look = viewMatrix * modelMatrix; mat3 turn = transpose(mat3(look));
    bool parallel = projectionMatrix[3][3] > 0.5;
    vec3 eye = parallel ? turn[2] * 1000.0 : (-(turn * look[3].xyz) - cardBall.xyz) / cardBall.w;
    float far = length(eye); cardView = eye / far;
    vec3 spot = arboraCorner(uv * 2.0 - 1.0, cardView, far);
    cardRay = parallel ? -cardView * 1000.0 : spot - eye; cardFrom = parallel ? spot + cardView * 1000.0 : eye;
    // 見上げると板の下が奥へ傾き、幹の付け根が地面に隠れるので、見える位置は変えずに手前へ寄せる
    if (!parallel) spot = eye + (spot - eye) * (1.0 - min(0.9, max(0.0, -cardView.y)) / far);
    vec3 transformed = cardBall.xyz + spot * cardBall.w;`);
  sh.fragmentShader = CARD_VARY + CARD_GLSL + IMPOSTOR_CORE + sh.fragmentShader.replace('#include <map_fragment>', `
    vec4 cardC; vec3 cardN, cardM; arboraImpostor(normalize(cardView), cardFrom, cardRay, cardC, cardN, cardM);
    #ifdef STANDARD
      diffuseColor = vec4(mix(cardC.rgb, vec3(0.51), uPlain), cardC.a);
    #else
      diffuseColor.a = cardC.a;
    #endif`);
}
// 縁は、画素の中の写る割合（alphaToCoverage）でなめらかにする。画面のキャンバスの透明度まで書き換えると縁が白く抜けるので、色だけを書く
const impostorMat = new THREE.MeshStandardMaterial({ alphaTest: CARD.cut, alphaToCoverage: true, shadowSide: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
impostorMat.onBeforeCompile = sh => {
  Object.assign(sh.uniforms, { uTrans: U.uTrans, uGlow: U.uGlow, uSky: U.uSky, uBloom: U.uBloom, uPlain: U.uPlain, uAOs: U.uAOs, uFill: U.uFill, uBarkLift: U.uBarkLift });
  cardPatch(sh);
  const glow = 'uTrans * cardM.g * material.diffuseColor * ';
  // 板には影が付かない。高品質の静止画（176）が空の光の代わりに足す2つ目の光は、ふだんの環境光と同じく、焼き込んだ遮蔽（open）で弱め、つやは付けない。
  // 静止画では、ほかの段の葉が主光源の柔らかい影でも暗くなるので、葉の所は主光源も同じ割合で弱める
  // 幹の明るさも、静止画の樹皮（080 の uBarkLift）にそろえる
  // 光の計算の関数は main の外にあるので、葉の所かどうかは材質の構造体に近い大域の変数で渡す
  sh.fragmentShader = 'uniform float uTrans; uniform vec3 uGlow; uniform vec3 uSky; uniform float uBloom; uniform float uPlain; uniform float uAOs; uniform float uFill; uniform float uBarkLift; uniform mat3 normalMatrix; float cardLeaf = 0.0, cardOpen = 1.0;\n' + sh.fragmentShader
    .replace('#include <normal_fragment_maps>', 'normal = normalize(normalMatrix * cardN); cardLeaf = cardM.g; cardOpen = mix(1.0, cardM.r, uAOs); diffuseColor.rgb *= mix(uBarkLift, 1.0, cardLeaf);')
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = cardM.b;')
    .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );', `float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
      float back = 0.7 * saturate( dot( -geometryNormal, directLight.direction ) ) + 0.8 * pow( saturate( dot( -geometryViewDir, directLight.direction ) ), 4.0 );
      float open = 1.0; bool sky = false;
      #if NUM_DIR_LIGHTS > 1
        sky = directLight.direction == directionalLights[1].direction; open = sky ? cardOpen : mix(1.0, cardOpen, cardLeaf);
      #endif
      reflectedLight.directDiffuse += open * uTrans * cardLeaf * material.diffuseColor * back * directLight.color * mix(mix(uGlow, vec3(1.2, 0.92, 1.04), uBloom), vec3(1.0), uPlain);`)
      .replace('vec3 irradiance = dotNL * directLight.color;', 'vec3 irradiance = open * dotNL * directLight.color;').replace('reflectedLight.directSpecular += irradiance *', 'if (!sky) reflectedLight.directSpecular += irradiance *'))
    .replace('#include <aomap_fragment>', `float occ = mix(1.0, cardM.r, uAOs); reflectedLight.indirectDiffuse *= occ; reflectedLight.indirectSpecular *= occ * occ;
      reflectedLight.indirectDiffuse += uFill * ${glow} mix(mix(0.35 * occ * uSky, (0.32 + 0.32 * occ) * vec3(1.0, 0.78, 0.94), uBloom), vec3(0.35 * occ), uPlain);`);
};
const impostorDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaTest: CARD.cut, side: THREE.DoubleSide });
impostorDepth.onBeforeCompile = cardPatch; impostorDepth.customProgramCacheKey = () => 'impostor';
function cardMesh({ grid, cell, size, geometry, center, radius, textures }){
  CARD_U.cardGrid.value = grid; CARD_U.cardCell.value = cell; CARD_U.cardStep.value = cell / size;
  [CARD_U.cardColor.value, CARD_U.cardNormal.value, CARD_U.cardMask.value] = textures; CARD_U.cardBall.value.set(center.x, center.y, center.z, radius);
  const mesh = new THREE.Mesh(geometry, impostorMat); mesh.castShadow = true; mesh.customDepthMaterial = impostorDepth;
  return mesh;
}
