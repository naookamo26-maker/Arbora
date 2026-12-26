/* ---------- 葉のカード ----------
   LOD で使う、軽い葉。カード用の細かい小枝（111）を正面から写した画像を、輪郭に沿って切り、左右と先へ曲げた4〜16面の板に貼り、画像の透明な所を切り抜く。
   面の数は大きく減るが、切り抜く所も GPU が計算するので、板の中の透明な所はなるべく形の側で落とす。
   画像は木の小枝から自動で写すので、葉の形や画像を変えれば一緒に変わる。色は画面の葉と同じく、あとから掛ける。
   面の数の決め方（LEAF_STYLES）は 132 にある */
// 画像の1辺、写すときの倍率、切り抜きのしきい値、縮めた画像を選ぶときのずらし（標準の縮め方では葉のすき間が埋まり、小枝が1枚の大きな葉に見えるので、細かいほうを使う。花は細かすぎると、がくや枝が点になってちらつくので弱く、針葉は細いので強くする）。
// shade は重なりの暗さ、sun は針葉の板に当てる日光の強さ。bend は板の曲げ（左右の端の下がり。半分の幅に対する割合）、puff は面の向きに足す丸み。花は四方を向くので、曲げを弱くする。
// pine はマツだけの曲げで、cup は左右の端の上がり、lift は先の段を起こす角度（ラジアン）
const LEAF_CARD = { size: 1024, over: 2, cut: .5, bias: -1.5, bloomBias: -.7, needleBias: -2, shade: .45, bend: .5, bloomBend: .2, puff: 1, sun: .7, pine: { cup: .4, lift: .8 } };
const leafCards = (() => {
  const kind = () => P.species + (P.species === 'サクラ' && P.blossom ? 'の花' : leafLook().drawn ? P.leafColor : '') + mapSwap.mark('leaf');
  const made = new Map(), jobs = new Map();
  // 影を描くときの、縮めた画像のずらし。ふだんは 0（ちらつかないよう、ならした画像）。高品質の静止画（176）は光の向きを散らして平均するので、
  // 縮めない画像で葉のすき間まで光を通す。ならした画像ではすき間が埋まり、すべての光に影が付く静止画では葉が暗く沈む
  const shadowBias = { value: 0 };
  // 画面の葉（100 の applyTextures）と同じ画像を、光を当てずに写す。mode：0 色、1 向き、2 奥行き、3 粗さ（G）と、葉の中の色の移り変わりの印（R・B。113-autumn の leafTint）
  const camera_ = new THREE.OrthographicCamera(), copier = () => new THREE.ShaderMaterial({ side: THREE.DoubleSide,
    uniforms: { map: { value: null }, bump: { value: null }, rough: { value: null }, bumpScale: { value: 1 }, mode: { value: 0 }, low: { value: 0 }, deep: { value: 1 } },
    defaultAttributeValues: { color: [1, 1, 1] },   // 頂点の色を持たない小枝は、画像の色のまま
    vertexShader: 'attribute vec3 color; varying vec2 vU; varying vec3 vN, vP, vC; void main(){ vU = uv; vC = color; vN = normal; vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vU; varying vec3 vN, vP, vC; uniform sampler2D map, bump, rough; uniform float bumpScale, mode, low, deep;
      void main(){
        vec3 c;
        if (mode < 0.5) { c = min(texture2D(map, vU).rgb * vC, 1.0); c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
        else if (mode < 1.5) {
          vec3 n = normalize(vN), p = dFdx(vP), q = dFdy(vP), a = cross(q, n), b = cross(n, p); vec2 s = dFdx(vU), t = dFdy(vU);
          vec3 T = a * s.x + b * t.x, B = a * s.y + b * t.y; float k = max(dot(T, T), dot(B, B));
          vec3 d = texture2D(bump, vU).xyz * 2.0 - 1.0; d.xy *= bumpScale;
          if (k > 0.0) n = normalize(mat3(T * inversesqrt(k), B * inversesqrt(k), n) * d);
          c = (n.z < 0.0 ? -n : n) * 0.5 + 0.5;
        } else c = mode < 2.5 ? vec3((vP.z - low) / deep) : texture2D(rough, vU).rgb;
        gl_FragColor = vec4(c, 1.0);
      }` });
  // 写す形（111）。桜の花は四方を向き、1枚の板では横から見たときに薄いので、軸のまわりに回した小枝を重ねて写し、1枚に写る花を増やす。枝は1本だけにする
  const model = bloom => {
    if (!bloom) return SPRIGS[P.species](true);
    const g = cherryBlossoms(true);
    const uv = g.attributes.uv.array, flowers = []; for (let i = 0; i < uv.length / 2; i += 3) if (Math.abs(uv[2*i] - TWIG_UV[0]) + Math.abs(uv[2*i+1] - TWIG_UV[1]) > 1e-4) flowers.push(i, i + 1, i + 2);
    const more = g.clone().rotateY(Math.PI / 2).translate(0, .2, 0), all = new THREE.BufferGeometry();   // 花束の間が埋まるよう、軸に沿って 2cm ずらす
    for (const k of ['position', 'normal', 'uv', 'color']) { const a = g.attributes[k], b = more.attributes[k].array, n = a.itemSize, to = new Float32Array((a.count + flowers.length) * n); to.set(a.array); flowers.forEach((v, i) => { for (let c = 0; c < n; c++) to[(a.count+i)*n+c] = b[v*n+c]; }); all.setAttribute(k, new THREE.BufferAttribute(to, n)); }
    g.dispose(); more.dispose(); return all;
  };
  const range = (a, k) => { let lo = Infinity, hi = -Infinity; for (let i = k; i < a.length; i += 3) { lo = Math.min(lo, a[i]); hi = Math.max(hi, a[i]); } return [lo, hi]; };
  function shoot(look){
    const { size, over } = LEAF_CARD, N = size * over, g = model(look.bloom), at = g.attributes.position.array;
    const [x0, x1] = range(at, 0), [y0, y1] = range(at, 1), [z0, z1] = range(at, 2), side = Math.max(x1 - x0, y1 - y0) * 1.02, left = (x0 + x1 - side) / 2, low = (y0 + y1 - side) / 2;
    const mat = copier(), stage = new THREE.Scene(), mesh = new THREE.Mesh(g, mat), target = new THREE.WebGLRenderTarget(N, N, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    mesh.frustumCulled = false; stage.add(mesh);
    for (const [k, v] of Object.entries({ map: look.map, bump: look.normalMap, rough: look.roughnessMap, bumpScale: look.bump, low: z0, deep: z1 - z0 })) mat.uniforms[k].value = v;
    Object.assign(camera_, { left, right: left + side, top: low + side, bottom: low, near: .1, far: z1 - z0 + 2 }); camera_.position.set(0, 0, z1 + 1); camera_.updateProjectionMatrix(); camera_.updateMatrixWorld();
    const shots = quietly(target, () => [0, 1, 2, 3].map(mode => {
      mat.uniforms.mode.value = mode; renderer.clear(); renderer.render(stage, camera_);
      const px = new Uint8Array(N * N * 4); renderer.readRenderTargetPixels(target, 0, 0, N, N, px); return px;
    }));
    target.dispose(); mat.dispose(); g.dispose();
    const [color, normal, depth, rough] = shots.map((px, i) => shrinkCells(px, shots[0], N, N, over, !i));
    for (const px of [normal, depth, rough]) { bleed(px, color, size, size, 3); for (let i = 3; i < px.length; i += 4) px[i] = 255; }
    shade(color, depth); bleed(color, color, size, size, 3);
    return { color, normal, depth, rough, left, low, side, z0, z1 };
  }
  // 手前の花や葉に近くを覆われた所を暗くし、重なりの前後が分かるようにする。全体の明るさは変えない
  function shade(color, depth){
    const { size } = LEAF_CARD, dark = new Float32Array(size * size).fill(1), before = [0, 0, 0], after = [0, 0, 0];
    const around = [[5, 8], [12, 12], [24, 16]].flatMap(([r, n]) => Array.from({ length: n }, (_, i) => [Math.round(r * Math.cos(2 * Math.PI * i / n)), Math.round(r * Math.sin(2 * Math.PI * i / n))]));
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = y * size + x; if (color[4*i+3] < 128) continue;
      let s = 0; for (const [u, v] of around) { const a = x + u, b = y + v, j = b * size + a; if (a >= 0 && b >= 0 && a < size && b < size && color[4*j+3] > 127) s += Math.min(1, Math.max(0, (depth[4*j] - depth[4*i] - 5) / 30)); }
      dark[i] = 1 - LEAF_CARD.shade * Math.min(1, 1.6 * s / around.length);
    }
    // 奥行きは256段なので、むらをならす
    const soft = dark.slice(); for (let y = 2; y < size - 2; y++) for (let x = 2; x < size - 2; x++) { const i = y * size + x; if (color[4*i+3] < 128) continue; let s = 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) s += dark[i + v * size + u]; soft[i] = s / 25; }
    for (let i = 0; i < size * size; i++) {
      if (color[4*i+3] < 128) continue;
      for (let c = 0; c < 3; c++) { before[c] += color[4*i+c]; after[c] += color[4*i+c] * soft[i]; }
    }
    for (let i = 0; i < size * size; i++) if (color[4*i+3]) for (let c = 0; c < 3; c++) color[4*i+c] = Math.min(255, color[4*i+c] * soft[i] * before[c] / after[c]);
  }
  // ほかの描画の状態を変えずに、target へ描く
  function quietly(target, draw){
    const color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), auto = renderer.autoClear, shadow = renderer.shadowMap.needsUpdate;
    renderer.setClearColor(0, 0); renderer.autoClear = false; renderer.shadowMap.needsUpdate = false; renderer.setRenderTarget(target);
    try { return draw(); } finally { renderer.setRenderTarget(null); renderer.setClearColor(color, alpha); renderer.autoClear = auto; renderer.shadowMap.needsUpdate = shadow; }
  }
  // 縮めた画像（ミップマップ）。cut なら、縮めても切り抜いた後の広さが変わらないよう A を直す（遠くで葉がやせるのを防ぐ）
  function texture(px, { srgb = false, cut = false } = {}){
    const { size } = LEAF_CARD, list = [{ data: px, width: size, height: size }]; let want = 0;
    if (cut) { for (let i = 3; i < px.length; i += 4) want += px[i] > 127; want /= size * size; }
    for (let from = px, n = size; n > 1; n /= 2) {
      const h = n / 2, to = new Uint8Array(h * h * 4), many = new Uint32Array(256);
      for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) {
        const o = 4 * (y * h + x), q = [0, 4, 4 * n, 4 * n + 4].map(d => 4 * (2 * y * n + 2 * x) + d); let w = 0;
        for (const p of q) w += cut ? from[p+3] + 1 : 1;
        for (let c = 0; c < 3; c++) { let s = 0; for (const p of q) s += from[p+c] * (cut ? from[p+3] + 1 : 1); to[o+c] = s / w; }
        many[to[o+3] = (from[q[0]+3] + from[q[1]+3] + from[q[2]+3] + from[q[3]+3]) / 4]++;
      }
      from = to; let data = to;
      if (cut) {
        let t = 255, sum = many[255]; while (t > 1 && sum < want * h * h) sum += many[--t];
        data = to.slice(); for (let i = 3; i < data.length; i += 4) data[i] = Math.min(255, data[i] * 127.5 / t);
      }
      list.push({ data, width: h, height: h });
    }
    const t = new THREE.DataTexture(px, size, size); t.mipmaps = list; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  }
  /* 葉の写っている所を、rows 段・cols 列の帯で囲む（1区画が三角形2枚）。角は近くの葉の奥行きの平均に合わせ、さらに左右と先へ垂らす。
     share：帯の中で葉が占める割合 */
  function cutOut({ color, depth, left, low, side, z0, z1 }, [rows, cols], bloom){
    const n = LEAF_CARD.size, L = new Float32Array(n).fill(n), R = new Float32Array(n).fill(-1); let y0 = n, y1 = 0, solid = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (color[4*(y*n+x)+3] > 40) { L[y] = Math.min(L[y], x - 1); R[y] = x + 2; y0 = Math.min(y0, y); y1 = y + 1; solid += color[4*(y*n+x)+3] > 127; }
    // 段の境目の高さを少しずつ動かし、いちばん狭く囲める所を選ぶ
    const fit = Y => {
      const l = Y.map(y => { const v = Math.min(y1 - 1, Math.floor(y)); return R[v] < 0 ? n / 2 : L[v]; }), r = Y.map(y => { const v = Math.min(y1 - 1, Math.floor(y)); return R[v] < 0 ? n / 2 : R[v]; });
      for (let turn = 0; turn < 40; turn++) for (let i = 0; i < rows; i++) for (let y = Math.floor(Y[i]); y < Math.min(y1, Y[i+1]); y++) {
        if (R[y] < 0) continue;
        const t = Math.min(1, Math.max(0, (y + .5 - Y[i]) / (Y[i+1] - Y[i]))), s = 1 - t, k = s * s + t * t, a = l[i] * s + l[i+1] * t - L[y], b = R[y] - r[i] * s - r[i+1] * t;
        if (a > 0) { l[i] -= a * s / k; l[i+1] -= a * t / k; }
        if (b > 0) { r[i] += b * s / k; r[i+1] += b * t / k; }
      }
      let area = 0; for (let i = 0; i < rows; i++) area += (r[i] - l[i] + r[i+1] - l[i+1]) / 2 * (Y[i+1] - Y[i]);
      return { Y, l, r, area };
    };
    let best = fit(Array.from({ length: rows + 1 }, (_, i) => y0 + (y1 - y0) * i / rows));
    for (let step = (y1 - y0) / rows / 3; step > n / 100; step /= 2) for (let i = 1; i < rows; i++) for (const d of [-step, step]) {
      const Y = best.Y.slice(); Y[i] += d; if (Y[i] - Y[i-1] < n / 50 || Y[i+1] - Y[i] < n / 50) continue;
      const next = fit(Y); if (next.area < best.area) best = next;
    }
    const height = (x, y) => {
      let s = 0, w = 0; const wide = n / 6;
      for (let v = Math.max(0, Math.floor(y - wide)); v < Math.min(n, y + wide); v += 8) for (let u = Math.max(0, Math.floor(x - wide)); u < Math.min(n, x + wide); u += 8) {
        const o = 4 * (v * n + u); if (color[o+3] < 128) continue;
        const k = Math.exp(-3 * ((u - x) ** 2 + (v - y) ** 2) / wide ** 2); s += k * depth[o]; w += k;
      }
      return z0 + (z1 - z0) * (w ? s / w / 255 : .5);
    };
    const { Y, l, r, area } = best, bend = bloom ? LEAF_CARD.bloomBend : LEAF_CARD.bend, pos = [], nor = [], uv = [], index = [], across = cols + 1, half = (Math.max(...r) - Math.min(...l)) / 2 / n * side, long = (y1 - y0) / n * side;
    // マツは新梢が上へ立つので、逆に起こす。上下で折り、付け根側を寝かせたまま、先の段ほど立てる
    const pine = P.species === 'マツ' && LEAF_CARD.pine; let py = low + Y[0] / n * side, rise = 0;
    Y.forEach((y, i) => {
      const t = i / rows, mid = (l[i] + r[i]) / 2;
      if (pine && i) { const a = pine.lift * (i - 1) / (rows - 1), d = (y - Y[i-1]) / n * side; py += d * Math.cos(a); rise += d * Math.sin(a); }
      for (let c = 0; c <= cols; c++) {
        const x = l[i] + (r[i] - l[i]) * c / cols, u = (x - mid) / n * side / half, sag = pine ? -pine.cup * half * u * u - rise : bend * (half * u * u + .5 * long * t * t);
        pos.push(left + x / n * side, pine ? py : low + y / n * side, height(x, y) - sag); uv.push(x / n, y / n);
        const v = (pine ? V3(u, t - .5, 1) : V3(2 * bend * u, bend * t, 1)).normalize(); nor.push(v.x, v.y, v.z);
      }
      if (i < rows) for (let c = 0; c < cols; c++) { const a = i * across + c, b = a + across; index.push(a, a + 1, b, b, a + 1, b + 1); }
    });
    // 小枝の付け根（原点）が板の上に乗るよう、奥行きをずらす。近くで、画像の小枝が枝から離れて見えるのを防ぐ
    const y = THREE.MathUtils.clamp(-low / side * n, Y[0], Y[rows]), i = Math.min(rows - 1, Y.findLastIndex(v => v <= y)), t = (y - Y[i]) / (Y[i+1] - Y[i]);
    const at = j => { const q = 3 * j * across, x = THREE.MathUtils.clamp(-(pos[q] / (pos[q+3*cols] - pos[q])) * cols, 0, cols), c = Math.min(cols - 1, Math.floor(x)); return pos[q+3*c+2] + (pos[q+3*c+5] - pos[q+3*c+2]) * (x - c); }, base = at(i) * (1 - t) + at(i + 1) * t;
    for (let k = 2; k < pos.length; k += 3) pos[k] -= base;
    const flat = new THREE.BufferGeometry(); flat.setIndex(index);
    for (const [k, a, s] of [['position', pos, 3], ['uv', uv, 2]]) flat.setAttribute(k, new THREE.Float32BufferAttribute(a, s));
    // 面の向きに、曲げの向きを足して丸みを出す
    flat.computeVertexNormals(); { const a = flat.attributes.normal, v = V3(); for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); v.x += LEAF_CARD.puff * nor[3*i]; v.y += LEAF_CARD.puff * nor[3*i+1]; v.normalize(); a.setXYZ(i, v.x, v.y, v.z); } }
    const g = flat.toNonIndexed(); g.userData = { share: solid / area }; return g;   // 書き出し（171）は小枝を番号なしの形で受け取る
  }
  async function build(species){
    // 花と針葉は、色の画像だけを使う（100 の applyTextures と同じ）。向きと粗さは、何も描いていない画像にする
    const bloom = species.includes('の花'), needles = leafLook().drawn, leaf = BARK2_OF[P.species] + '-leaf', gloss = bloom || needles ? .7 : P.species === 'サクラ' ? .8 : 1;
    const flat = (...c) => { const t = new THREE.DataTexture(Uint8Array.of(...c, 255), 1, 1); t.needsUpdate = true; return t; };
    const plain = bloom || needles, [map, normalMap, roughnessMap] = plain ? [mapSwap.use('leaf', 'map', needles ? needles() : surfaceTexture('cherry-blossom.jpg', true)), flat(128, 128, 255), flat(255, 255, 255)] : [surfaceTexture(leaf + '.jpg', true), surfaceTexture(leaf + (leaf === 'momiji-leaf' ? '-normal.jpg' : '-normal.png'), false), surfaceTexture(leaf + '-rough.jpg', false)].map((t, i) => mapSwap.use('leaf', MAP_KINDS[i], t));
    if ((await Promise.all([map, normalMap, roughnessMap].map(t => t.userData.ready ?? true))).includes(false)) throw Error('葉の画像を読み込めませんでした');
    if (kind() !== species) return null;
    const pictures = shoot({ map, normalMap, roughnessMap, bump: 1.2, bloom }); await breathe();
    if (plain) { normalMap.dispose(); roughnessMap.dispose(); }
    const look = { map: texture(pictures.color, { srgb: true, cut: true }), normalMap: texture(pictures.normal), roughnessMap: texture(pictures.rough), alphaTest: LEAF_CARD.cut };
    // 縁は、画素の中の写る割合（alphaToCoverage）でなめらかにする（134 のインポスターと同じ）
    const material = windPatch(new THREE.MeshStandardMaterial({ ...look, roughness: gloss, side: THREE.DoubleSide, alphaToCoverage: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }), true, true);
    const wind = material.onBeforeCompile, key = material.customProgramCacheKey;
    material.onBeforeCompile = (sh, r) => { wind(sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'diffuseColor *= texture2D(map, vMapUv, ' + (bloom ? LEAF_CARD.bloomBias : needles ? LEAF_CARD.needleBias : LEAF_CARD.bias).toFixed(2) + ');');
      // 平らな板には、針葉どうしの影が落ちない。その分だけ日光を弱める
      if (needles) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= ' + LEAF_CARD.sun.toFixed(2) + '; reflectedLight.directSpecular *= ' + LEAF_CARD.sun.toFixed(2) + ';'); };
    material.customProgramCacheKey = () => key() + '-card' + (bloom ? '-bloom' : needles ? '-needles' : '');
    material.color = leafMat.color;   // 「テクスチャ」の切り替えと葉の色を、画面の葉と同じにする
    const shadow = windPatch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide, map: look.map, alphaTest: LEAF_CARD.cut }), true), shapes = new Map(), sway = shadow.onBeforeCompile;
    shadow.onBeforeCompile = (sh, r) => { sway(sh, r); sh.uniforms.shadowBias = shadowBias; sh.fragmentShader = 'uniform float shadowBias;\n' + sh.fragmentShader.replace('#include <map_fragment>', 'diffuseColor *= texture2D(map, vMapUv, shadowBias);'); };
    shadow.customProgramCacheKey = () => 'wind-leaf-card-shadow';
    return { pictures, plain, material, shadow, gloss, shape(cut){ const key = cut.join(); if (!shapes.has(key)) shapes.set(key, cutOut(pictures, cut, bloom)); return shapes.get(key); } };
  }
  /* 葉が写る所を、平均で何回描くか。pick は 133 で選んだ小枝。切り抜いて捨てる画素も数える。向きは正面で、木の全体が入る大きさ */
  function overlap(leaves, pick){
    const n = 512, mesh = sprigMesh(leaves, pick, null), old = mesh.material, px = new Uint8Array(n * n * 4), target = new THREE.WebGLRenderTarget(n, n), stage = new THREE.Scene(); stage.add(mesh);
    const paint = extra => new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1 / 255, 1 / 255, 1 / 255), side: THREE.DoubleSide, toneMapped: false, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, ...extra });
    mesh.instanceColor = null; mesh.computeBoundingSphere(); const { center: c, radius: r } = mesh.boundingSphere;
    Object.assign(camera_, { left: -r, right: r, top: r, bottom: -r, near: .1, far: 2 * r + 2 }); camera_.position.set(c.x, c.y, c.z + r + 1); camera_.updateProjectionMatrix(); camera_.updateMatrixWorld();
    const all = paint(), seen = paint(pick.cut ? { map: old.map, alphaTest: LEAF_CARD.cut } : {});
    if (pick.cut) seen.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\ndiffuseColor = vec4(1.0);'); };
    const count = m => { mesh.material = m; renderer.clear(); renderer.render(stage, camera_); renderer.readRenderTargetPixels(target, 0, 0, n, n, px); let sum = 0, on = 0; for (let i = 0; i < px.length; i += 4) { sum += px[i]; on += px[i] > 0; } return [sum, on]; };
    const value = quietly(target, () => { const [sum, on] = count(all), kept = pick.cut ? count(seen)[1] : on; return kept ? sum / kept : 0; });
    all.dispose(); seen.dispose(); target.dispose(); mesh.geometry.dispose(); mesh.dispose(); return value;
  }
  // 描いた針葉の画像には葉の色が入り、色を変えるたびに写し直す。前の色の画像と、差し替えた画像（101）から作ったものは捨てる
  function retire(){
    for (const [k, v] of made) if (k.startsWith(P.species) && (leafLook().drawn || k.includes('#'))) { for (const t of ['map', 'normalMap', 'roughnessMap']) v.material[t].dispose(); v.material.dispose(); v.shadow.dispose(); made.delete(k); }
  }
  return {
    set fineShadow(on){ shadowBias.value = on ? -12 : 0; },
    get ready(){ return made.get(kind()) ?? null; },
    get(){
      const species = kind();
      if (made.has(species)) return Promise.resolve(made.get(species));
      if (!jobs.has(species)) jobs.set(species, build(species).then(v => { if (v) { retire(); made.set(species, v); } return v; }).finally(() => jobs.delete(species)));
      return jobs.get(species);
    },
    overlap,
    // FBX に入れる画像。tint は葉の色。tones（170 の色の段）があれば、色を掛けた画像を下から順に縦へ並べる（UV は 171 が合わせる）。花と針葉の粗さは一様なので、画像にしない
    async files(tint, tones){
      tones ??= [tint];
      const { pictures: { color, normal, rough }, gloss, plain } = await this.get(), size = LEAF_CARD.size, strength = plain ? 0 : leafTintStrength(), shape = [size, size * tones.length], one = 4 * size * size, c = new THREE.Color();
      const px = new Uint8Array(one * tones.length); tones.forEach((t, r) => px.set(color, r * one));
      for (let i = 0; i < px.length; i += 4) { c.setRGB(px[i] / 255, px[i+1] / 255, px[i+2] / 255, THREE.SRGBColorSpace).multiply(tones[Math.floor(i / one)]); if (strength) c.fromArray(leafTint(c.toArray(), tones[Math.floor(i / one)].toArray(), [0, 1, 2].map(k => rough[i%one+k] / 255), strength)); c.convertLinearToSRGB(); px[i] = 255 * Math.min(1, c.r); px[i+1] = 255 * Math.min(1, c.g); px[i+2] = 255 * Math.min(1, c.b); }
      return { BaseColor: await encodePNG(shape, 4, (o, k) => px[o+k]), Normal: await encodePNG(shape, 3, (o, k) => normal[o%one+k]), ...!plain && { Roughness: await encodePNG(shape, 1, o => rough[o%one+1] * gloss) } };
    },
  };
})();
