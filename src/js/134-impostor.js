/* ---------- インポスター（木を焼いた板） ----------
   LOD のいちばん遠い段。LOD0 の木を平行投影で焼いた1枚の画像と、数百面の軽い形だけで見せる。
     葉・花：真横の3方向（広葉樹は真上からも）から焼き、交差する板に貼る。板どうしが重なっても込みすぎないよう、板ごとに近くの小枝を主に写す
     幹と太い枝：骨格から作った角柱に、前と後ろから焼いた木部を貼る。板に写すと、斜めから見たときに幹が何本にも見えるため
     葉を出さない木では、木部を3枚の板に写す
   画像はエンジンの標準の材質（アルファで切り抜く、片面表示）にそのまま入れて使える。遮蔽の画像は R が遮蔽、G が葉・花の所
   （画面で葉の透ける光を足すのに使う）、B が粗さ。法線の画像は、板の右が +X、上が +Y（OpenGL 形式）。
   標準の材質では、板が落とし合う影や、向きごとの明るさの差が目立つ。そこで、樹冠の中の暗さは色の画像に焼き込み、
   葉の法線は板の向きによらず上と外を向かせる */
const CARD = { cell: 512, over: 3, cut: .5, prisms: 300, margin: .03 };   // 板1枚の画素数、縮小前の倍率、切り抜きのしきい値、幹と枝の三角形の上限、板の縁の余白
const BAKE_MODE = { value: 0 };
// 画面の材質と同じ計算で、光を当てる前の値だけを出す材質
function bakeMaterial(source){
  const m = source.clone();
  m.onBeforeCompile = (sh, r) => {
    source.onBeforeCompile.call(source, sh, r);
    sh.uniforms.uBake = BAKE_MODE;
    sh.fragmentShader = 'uniform int uBake;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', `
      vec3 bare = diffuseColor.rgb${source === leafMat ? ' * (0.45 + 0.7 * abs(dot(normalize(vNormal), vec3(0.3, 0.8, 0.5))))' : ''};   // 葉は1枚ずつの向きの明暗を残す
      if (uBake == 0) gl_FragColor = vec4(mix(bare * 12.92, 1.055 * pow(max(bare, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, bare)), 1.0);
      else if (uBake == 1) gl_FragColor = vec4(normalize(${source === leafMat ? 'vec3(normal.x, normal.y + 0.6, 0.15)' : 'vec3(normal.xy, max(normal.z, 0.15))'}) * 0.5 + 0.5, 1.0);
      else gl_FragColor = vec4(vAO, ${source === leafMat ? '1.0' : '0.0'}, roughnessFactor, 1.0);`);
  };
  m.customProgramCacheKey = () => source.customProgramCacheKey() + '-bake';
  return m;
}
// over 倍で描いた画像を、写った画素だけで平均して縮める。戻り値の A は写った割合
function shrinkCell(px, w, k){
  const n = w / k, out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let r = 0, g = 0, b = 0, c = 0;
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) { const o = 4 * ((y*k + j) * w + x*k + i); if (px[o+3] > 127) { r += px[o]; g += px[o+1]; b += px[o+2]; c++; } }
    const o = 4 * (y*n + x);
    if (c) { out[o] = r / c; out[o+1] = g / c; out[o+2] = b / c; out[o+3] = 255 * c / (k*k); }
  }
  return out;
}
// 何も写っていない画素へ、まわりの色を広げる。縮小した画像（ミップマップ）の縁に黒が混ざるのを防ぐ
function bleed(px, n){
  const levels = [{ n, d: Float32Array.from({ length: n * n * 4 }, (_, i) => { const a = px[(i & ~3) + 3] ? 1 : 0; return i % 4 === 3 ? a : px[i] * a; }) }];
  while (levels.at(-1).n > 1) {
    const { n: s, d } = levels.at(-1), h = s >> 1, e = new Float32Array(h * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) for (let c = 0; c < 4; c++)
      e[4*(y*h+x)+c] = d[4*(2*y*s+2*x)+c] + d[4*(2*y*s+2*x+1)+c] + d[4*((2*y+1)*s+2*x)+c] + d[4*((2*y+1)*s+2*x+1)+c];
    levels.push({ n: h, d: e });
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = 4 * (y*n + x); if (px[o+3]) continue;
    for (let l = 1; l < levels.length; l++) { const { n: s, d } = levels[l], q = 4 * ((y >> l) * s + (x >> l)); if (d[q+3] > 0) { for (let c = 0; c < 3; c++) px[o+c] = d[q+c] / d[q+3]; break; } }
  }
}
/* 幹と太い枝の角柱。骨格の枝を太いものから順に、三角形が limit に収まる所まで作る。戻り値は三角形ごとの頂点と法線 */
function trunkPrisms(T, limit){
  const at = i => V3(T.px[i], T.py[i], T.pz[i]);
  const flare = i => T.rad[i] * (1 + 1.1 * Math.exp(-Math.max(0, T.py[i]) / (2.2 * T.rad[0])) * (T.rad[i] > T.rad[0] * .6 ? 1 : 0));   // 根元の広がり
  const build = least => {
    const pos = [], nor = [];
    for (let s = 0; s < T.n; s++) {
      const q = T.par[s];
      if (s && T.cont[q] === s || T.rad[s] < least) continue;   // 枝の始まりだけから、続きの節をたどる
      const line = [s ? [at(q), Math.min(T.rad[q], T.rad[s] * 1.15)] : [at(0).setY(-.05), flare(0) * 1.1]];
      for (let i = s; i >= 0 && T.rad[i] > least * .8; i = T.cont[i]) line.push([at(i), flare(i)]);
      // ほぼまっすぐな区間の節を省く
      const path = [line[0]];
      for (let i = 1; i < line.length; i++) {
        const a = path.at(-1), b = line[i], c = line[i + 1];
        if (c) {
          const t = Math.min(1, a[0].distanceTo(b[0]) / Math.max(1e-6, a[0].distanceTo(c[0])));
          if (V3().lerpVectors(a[0], c[0], t).distanceTo(b[0]) < .8 * b[1] && Math.abs(a[1] - b[1]) < .3 * a[1]) continue;
        }
        if (a[0].distanceTo(b[0]) > 1e-3) path.push(b);
      }
      if (path.length < 2) continue;
      const sides = path[1][1] > .1 ? 5 : 3; let x = null;
      const rings = path.map(([p, r], i) => {
        const d = V3().subVectors(path[Math.min(i + 1, path.length - 1)][0], path[Math.max(0, i - 1)][0]).normalize();
        x ??= Math.abs(d.z) < .9 ? V3(0, 0, 1) : V3(1, 0, 0);
        x = x.clone().addScaledVector(d, -x.dot(d)).normalize(); const y = V3().crossVectors(d, x);
        return Array.from({ length: sides + 1 }, (_, k) => { const a = k / sides * 2 * Math.PI, n = x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a)); return { n, p: p.clone().addScaledVector(n, r) }; });
      });
      for (let i = 1; i < rings.length; i++) for (let k = 0; k < sides; k++) for (const o of [rings[i-1][k], rings[i-1][k+1], rings[i][k+1], rings[i-1][k], rings[i][k+1], rings[i][k]]) { pos.push(o.p); nor.push(o.n); }
    }
    return { pos, nor };
  };
  let made; for (let least = .03; least < 1; least *= 1.25) { made = build(least); if (made.pos.length / 3 <= limit) break; }
  return made;
}
/* 画像の区画 [左, 下, 幅]（画像の幅が1）。3枚の板、真上、木部の前と後ろ */
const CARD_AREAS = [[0, 0, .5], [.5, 0, .5], [0, .5, .5], [.5, .5, .25], [.75, .5, .25], [.5, .75, .25]];
// 板と角柱を1つのメッシュにする。views は焼いた向き（CARD_AREAS と同じ順）
function cardGeometry(views, prisms){
  const pos = [], nor = [], uv = [];
  const map = ({ o, x, y, lo, hi, area: [u, v, w] }, p) => { const d = p.clone().sub(o); return [u + w * (d.dot(x) - lo[0]) / (hi[0] - lo[0]), v + w * (d.dot(y) - lo[1]) / (hi[1] - lo[1])]; };
  for (const c of views) if (c?.outline) {
    const corner = c.outline.map(([i, j]) => c.o.clone().addScaledVector(c.x, c.lo[0] + i * (c.hi[0] - c.lo[0])).addScaledVector(c.y, c.lo[1] + j * (c.hi[1] - c.lo[1])));
    // 裏は別の面にする。両面表示の材質に任せると、裏では法線の画像の上下左右まで反転し、裏側だけ暗くなる
    for (const s of [1, -1]) for (let k = 2; k < corner.length; k++) for (const p of s > 0 ? [corner[0], corner[k-1], corner[k]] : [corner[0], corner[k], corner[k-1]]) { pos.push(...p); nor.push(s * c.z.x, s * c.z.y, s * c.z.z); uv.push(...map(c, p)); }
  }
  if (prisms) for (let i = 0; i < prisms.pos.length; i += 3) {
    const n = V3().add(prisms.nor[i]).add(prisms.nor[i+1]).add(prisms.nor[i+2]), side = n.dot(views[4].z) >= 0 ? views[4] : views[5];
    for (let k = 0; k < 3; k++) { pos.push(...prisms.pos[i+k]); nor.push(...prisms.nor[i+k]); uv.push(...map(side, prisms.pos[i+k])); }
  }
  const g = new THREE.BufferGeometry();
  for (const [k, a, n] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
  return g;
}
// 遠くで写る大きさ（8画素ずつの平均）での葉の明暗を強める。小さく縮むと明暗がならされ、のっぺりした塊に見えるため
function rough(color, orm, n){
  const m = n / 8, sum = new Float32Array(m * m), many = new Float32Array(m * m); let all = 0, count = 0;
  const each = f => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = 4 * (y*n + x); if (color[i+3] > 127 && orm[i+1] > 127) f(i, (y >> 3) * m + (x >> 3)); } };
  each((i, b) => { const l = color[i] + 2 * color[i+1] + color[i+2]; sum[b] += l; many[b]++; all += l; count++; });
  each((i, b) => { const f = Math.min(1.35, Math.max(.6, (sum[b] / many[b] / (all / count)) ** 1.3)); for (let c = 0; c < 3; c++) color[i+c] = Math.min(255, color[i+c] * f); });
}
const impostor = (() => {
  let made = null;   // { trunk, leaves（表示しているか）, look, job, value }
  const look = () => [P.species, P.leafColor, P.barkColor, MAT.key].join('|');
  async function bake(mine){
    await Promise.all([...imageBarkPending.values()]);
    await Promise.all([...surfaceTextures].map(t => t.userData.ready));
    if (mossMesh) await readyMoss(mossMesh.userData.barkStage).then(syncMossMaterial).catch(() => {});
    const canopy = P.leaves ? finishedLeaves() : null, geo = trunk.geometry;
    // 木の写る範囲。地面より下は写さない
    const box = [], grow = canopy ? .25 : .05; let top = 0;
    for (let i = 0; i < tree.n; i++) { box.push(tree.px[i], tree.py[i], tree.pz[i]); top = Math.max(top, tree.py[i]); }
    const pos = geo.attributes.position, step = 7; for (let i = 0; i < pos.count; i += step) if (pos.getY(i) > -.05) box.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    if (canopy) { const M = canopy.instanceMatrix.array; for (let i = 0; i < canopy.count; i++) { box.push(M[i*16+12], M[i*16+13], M[i*16+14]); top = Math.max(top, M[i*16+13]); } }
    const span = d => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < box.length; i += 3) { const v = box[i]*d.x + box[i+1]*d.y + box[i+2]*d.z; if (v < lo) lo = v; if (v > hi) hi = v; } const m = grow + CARD.margin * (hi - lo); return [lo - m, hi + m]; };
    const up = V3(0, 1, 0), views = [], tall = [-.05, (top + grow) * (1 + CARD.margin)], e = CARD.margin, square = [[e, 0], [1 - e, 0], [1 - e, 1 - e], [e, 1 - e]];   // 縁を少し切り、縮小した画像で隣の区画がにじむのを防ぐ
    const side = (a, extra) => { const x = V3(Math.cos(a), 0, -Math.sin(a)), [l, r] = span(x); views.push({ o: V3(), x, y: up, z: V3(Math.sin(a), 0, Math.cos(a)), lo: [l, tall[0]], hi: [r, tall[1]], ...extra }); };
    for (let k = 0; k < 3; k++) side(k * Math.PI / 3 + .3, { outline: square, leaves: !!canopy, wood: !canopy });
    if (canopy) {
      // 真上からの板は、葉の重心の高さに置き、樹冠の内側だけにする（真横から線に見えないように）
      // マツとスギは、枝の段のすき間から板が見えるので付けない
      let level = 0; for (let i = 0; i < canopy.count; i++) level += canopy.instanceMatrix.array[i*16+13] / canopy.count;
      const x = V3(1, 0, 0), y = V3(0, 0, -1), [l, r] = span(x), [b, t] = span(y);
      const flat = !SPECIES[P.species].needle && SPECIES[P.species].kind === 'sim';
      views.push(!flat ? null : { o: V3(0, level, 0), x, y, z: up, lo: [l, b], hi: [r, t], leaves: true, outline: Array.from({ length: 8 }, (_, k) => [.5 + .33 * Math.cos((k + .5) * Math.PI / 4), .5 + .33 * Math.sin((k + .5) * Math.PI / 4)]) });
      side(.3, { wood: true, solid: true }); side(.3 + Math.PI, { wood: true, solid: true });
    }
    views.forEach((c, i) => { if (c) c.area = CARD_AREAS[i]; });

    const mats = new Map(), swap = m => Array.isArray(m) ? m.map(swap) : mats.get(m) ?? mats.set(m, bakeMaterial(m)).get(m), woods = new THREE.Scene();
    woods.add(new THREE.Mesh(geo, swap(geo.groups.length ? BARK_MATS : barkMat)));
    if (mossMesh?.visible) woods.add(new THREE.Mesh(mossMesh.geometry, swap(MOSS_MATS)));
    // 板に写す小枝。板から遠いものは間引く
    const reach = canopy ? Math.max(...span(V3(1, 0, 0)).map(Math.abs), ...span(V3(0, 0, 1)).map(Math.abs)) : 0, R = rng(P.seed * 29 + 5), luck = canopy && Float32Array.from({ length: canopy.count }, R);
    const crownOf = ({ o, z }) => {
      const M = canopy.instanceMatrix.array, ids = [];
      for (let i = 0; i < canopy.count; i++) if (luck[i] < 1.15 - 1.3 * Math.abs((M[i*16+12] - o.x) * z.x + (M[i*16+13] - o.y) * z.y + (M[i*16+14] - o.z) * z.z) / reach) ids.push(i);
      const stage = new THREE.Scene(); stage.add(sprigMesh(canopy, { ids, level: 3, scale: 1 }, swap(leafMat))); return stage;
    };
    const N = CARD.cell * 2, maps = [0, 1, 2].map(() => new Uint8Array(N * N * 4));
    let target = null, stage = null, px = null;
    try {
      for (const c of views.filter(Boolean)) {
        const size = c.area[2] * N, W = size * CARD.over, cam = new THREE.OrthographicCamera(c.lo[0], c.hi[0], c.hi[1], c.lo[1], .1, 400);
        if (target?.width !== W) { target?.dispose(); target = new THREE.WebGLRenderTarget(W, W, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); px = new Uint8Array(W * W * 4); }
        cam.matrixAutoUpdate = false; cam.matrix.makeBasis(c.x, c.y, c.z).setPosition(c.o.clone().addScaledVector(c.z, 200)); cam.updateMatrixWorld(true);
        stage = c.leaves ? crownOf(c) : woods;
        for (let mode = 0; mode < 3; mode++) {
          // 画面の描画と交互に進むので、変えた状態は1枚ごとに戻す
          const keep = [U.uWind.value, U.uNear.value, U.uOpen.value, U.uPlain.value, U.uBones.value], color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), shadow = renderer.shadowMap.needsUpdate;
          BAKE_MODE.value = mode; U.uWind.value = U.uNear.value = U.uPlain.value = 0; U.uOpen.value = 1; windRest(true); renderer.shadowMap.needsUpdate = false;
          renderer.setClearColor(0, 0); renderer.setRenderTarget(target); renderer.clear(); renderer.render(stage, cam);
          renderer.readRenderTargetPixels(target, 0, 0, W, W, px);
          renderer.setRenderTarget(null); renderer.setClearColor(color, alpha); renderer.shadowMap.needsUpdate = shadow;
          windRest(false); [U.uWind.value, U.uNear.value, U.uOpen.value, U.uPlain.value, U.uBones.value] = keep;
          const small = shrinkCell(px, W, CARD.over); bleed(small, size);
          // 角柱は切り抜かず、向きも形そのものの法線を使う
          if (c.solid) for (let i = 0; i < small.length; i += 4) { small[i+3] = 255; if (mode === 1) { small[i] = small[i+1] = 128; small[i+2] = 255; } }
          for (let r = 0; r < size; r++) maps[mode].set(small.subarray(r * size * 4, (r + 1) * size * 4), 4 * ((c.area[1] * N + r) * N + c.area[0] * N));
          await new Promise(done => setTimeout(done, 0));
          if (made !== mine) return null;
        }
        if (stage !== woods) { const m = stage.children[0]; m.geometry.dispose(); m.dispose(); }
      }
    } finally { target?.dispose(); for (const m of mats.values()) m.dispose(); }
    const [color, normal, orm] = maps;
    // 樹冠の中と幹の暗さを、色に焼き込む
    const [base, open] = SPECIES[P.species].needle || SPECIES[P.species].kind === 'conifer' ? [.2, 1.25] : P.species === 'サクラ' && P.blossom ? [.38, .7] : [.14, .92];   // LOD3 と並べて、同じ明るさに見える値
    const dim = (i, leaf) => { const ao = orm[i] / 255; return leaf ? base + open * ao : canopy ? .45 + .6 * ao : 1; };
    for (let i = 0; i < color.length; i += 4) { const f = Math.min(1, dim(i, orm[i+1] > 127)) ** (1 / 2.2); for (let c = 0; c < 3; c++) color[i+c] *= f; normal[i+3] = orm[i+3] = 255; }
    if (canopy) rough(color, orm, N);
    const texture = (data, srgb) => { const t = new THREE.DataTexture(data, N, N); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t; };
    return mine.value = { size: N, color, normal, orm, geometry: cardGeometry(views, canopy && trunkPrisms(tree, CARD.prisms)), textures: [texture(color, true), texture(normal), texture(orm)] };
  }
  function drop(){ if (made?.value) { made.value.geometry.dispose(); made.value.textures.forEach(t => t.dispose()); } made = null; }
  const fresh = () => made?.trunk === trunk && made.leaves === P.leaves && made.look === look();
  return {
    get ready(){ return fresh() ? made.value ?? null : null; },
    get(){
      if (!fresh()) { drop(); made = { trunk, leaves: P.leaves, look: look() }; made.job = bake(made); made.job.catch(() => { made = null; }); }
      return made.job;
    },
  };
})();
// 画面で確かめるための材質。画像はエンジンの標準の材質と同じ使い方をし、葉・花の所だけ、画面の葉（080）と同じ透ける光を足す（樹冠の中で遮られる分だけ弱める）
const impostorMat = new THREE.MeshStandardMaterial({ alphaTest: CARD.cut, roughness: .85 });
impostorMat.onBeforeCompile = sh => {
  Object.assign(sh.uniforms, { uTrans: U.uTrans, uGlow: U.uGlow, uBloom: U.uBloom, uPlain: U.uPlain, uAOs: U.uAOs });
  const glow = 'uTrans * cardLeaf * material.diffuseColor * ';
  sh.fragmentShader = 'uniform float uTrans; uniform vec3 uGlow; uniform float uBloom; uniform float uPlain; uniform float uAOs; float cardLeaf = 0.0;\n' + sh.fragmentShader
    .replace('#include <map_fragment>', '#include <map_fragment>\n cardLeaf = texture2D(aoMap, vAoMapUv).g; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.51), uPlain);')
    .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );', `float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
      float back = 0.7 * saturate( dot( -geometryNormal, directLight.direction ) ) + 0.8 * pow( saturate( dot( -geometryViewDir, directLight.direction ) ), 4.0 );
      reflectedLight.directDiffuse += 0.75 * ${glow} back * directLight.color * mix(mix(uGlow, vec3(1.2, 0.92, 1.04), uBloom), vec3(1.0), uPlain);`))
    .replace('#include <aomap_fragment>', `float occ = mix(1.0, texture2D(aoMap, vAoMapUv).r, uAOs); reflectedLight.indirectDiffuse *= occ; reflectedLight.indirectSpecular *= occ * occ;
      reflectedLight.indirectDiffuse += ${glow} mix(mix(0.35 * occ * vec3(0.75, 0.95, 0.55), (0.32 + 0.32 * occ) * vec3(1.0, 0.78, 0.94), uBloom), vec3(0.35 * occ), uPlain);`);
};
function cardMesh({ geometry, textures: [map, normalMap, aoMap] }){
  Object.assign(impostorMat, { map, normalMap, aoMap }); impostorMat.needsUpdate = true;
  const mesh = new THREE.Mesh(geometry, impostorMat); mesh.castShadow = true;
  return mesh;
}
