$('regen').onclick = () => editHistory.changeSeed(1 + Math.floor(Math.random() * 9998));
$('regen').disabled = false;
/* ---------- 成長の再生 ----------
   枝だけが1年目から今の樹齢まで続けて育ち、最後に葉や花が開く。実際の成長を1年ずつ作り直すのではなく、
   今の木の骨格を1つだけ使い、節ごとの生まれた年から途中の姿を頂点シェーダーで作る（年ごとの計算は要らない）。
   骨格があれば始められるので、枝のメッシュ（131）を待たない。枝が育つ間に裏で本物の幹と葉ができ、
   最後に簡易の枝を本物へ溶かして替える。まだできていなければ、簡易の枝のまま葉を開いて待つ。
   途中で枯れて落ちた枝は、今の骨格にないので出ない。スギの下枝だけは、ないと若木に見えないので補う（lostBranches） */
const growthShow = (() => {
  const GROW_SECONDS = 9, OPEN_SECONDS = 2.9, MELT_SECONDS = .5;
  const { clamp } = THREE.MathUtils;
  const G = { uYear: { value: 0 }, uAge: { value: 1 }, uMelt: { value: 0 } };

  /* ---------- 節ごとの生まれた年（小数） ---------- */
  function births(T, A, Hc){
    const { n, par } = T, born = new Float32Array(n);
    if (T.young) {
      // 同じ年に伸びた節は、付け根から順に並べて1年の中で続けて伸ばす
      const year = new Int32Array(n), step = new Int32Array(n), last = new Int32Array(n);
      for (let i = 1; i < n; i++) {
        const q = par[i], y = T.young[i];
        year[i] = Math.max(year[q], y == null ? 1 : clamp(Math.round(A - y), 1, A));   // あとから足した枝（萌芽など）は付け根に合わせる
        last[i] = step[i] = year[i] === year[q] ? step[q] + 1 : 1;
      }
      for (let i = n - 1; i > 0; i--) if (year[par[i]] === year[i]) last[par[i]] = Math.max(last[par[i]], last[i]);
      for (let i = 1; i < n; i++) born[i] = year[i] - 1 + step[i] / last[i];
      return { born, axis: null };
    }
    // スギ：幹は樹高の式から、枝は付いた年から今まで続けて伸びるものとする
    let top = 0; for (let i = 0; i < n; i++) if (T.py[i] > T.py[top]) top = i;
    const H = T.py[top], yearAt = h => { let a = 0, b = A; for (let k = 0; k < 20; k++) { const c = (a + b) / 2; if (Hc(c) / Hc(A) * H < h) a = c; else b = c; } return b; };
    const axis = new Uint8Array(n), base = new Int32Array(n), run = new Float32Array(n), reach = new Float32Array(n);
    for (let i = top; i >= 0; i = par[i]) axis[i] = 1;
    for (let i = 1; i < n; i++) if (!axis[i]) {
      const q = par[i];
      base[i] = axis[q] ? i : base[q];
      run[i] = run[q] + Math.hypot(T.px[i] - T.px[q], T.py[i] - T.py[q], T.pz[i] - T.pz[q]);
      reach[base[i]] = Math.max(reach[base[i]], run[i]);
    }
    for (let i = 1; i < n; i++) if (axis[i]) born[i] = yearAt(T.py[i]);
    for (let i = 1; i < n; i++) if (!axis[i]) { const from = born[par[base[i]]]; born[i] = from + (A - from) * .97 * run[i] / (reach[base[i]] || 1); }
    return { born, axis };
  }
  /* 節間の並び。1つは [付け根 x,y,z,太さ, 先 x,y,z,太さ, 付け根の年, 先の年, 消える年] */
  function segmentsOf(T, born){
    const list = [];
    for (let i = 1; i < T.n; i++) {
      const q = T.par[i], from = T.cont[q] === i ? T.rad[q] : Math.min(T.rad[q], T.rad[i] * 1.25);
      list.push([T.px[q], T.py[q], T.pz[q], from, T.px[i], T.py[i], T.pz[i], T.rad[i], born[q], born[i], 1e6]);
    }
    return list;
  }
  // スギ：枯れ上がって今はない下枝。樹冠の下端が越えた年に消える
  function lostBranches(T, born, axis, Q){
    const out = [], R = rng(P.seed * 17 + 3), A = P.age, H = Math.max(...T.py), up = [];
    for (let i = 0; i < T.n; i++) if (axis[i]) up.push(i);
    const g = a => 1 - Math.exp(-a / 45), clear = a => (.12 + .25 * g(a) ** 2) * H * Q.Hc(a) / Q.Hc(A);   // 010 の derive の clear と同じ式
    let wide = 0; for (let i = 0; i < T.n; i++) wide = Math.max(wide, Math.hypot(T.px[i], T.pz[i]));
    for (let y = .15; y < clear(A) + .02 * H; y += .028 * H) {
      const i = up.reduce((a, b) => Math.abs(T.py[b] - y) < Math.abs(T.py[a] - y) ? b : a), from = born[i];
      let to = from; while (to < A && clear(to) < y) to += .25;
      const life = Math.max(1, to - from), a0 = R() * 7;
      for (let k = 0; k < 5; k++) {
        const L = wide * (.75 + .35 * R()) * clamp(life / A * 1.5, .05, 1), n = 7;
        const year = f => from + life * .9 * f, thick = f => Math.max(.004, L * .009 * (1 - .75 * f)) * Math.sqrt(A / life);   // 太さは寿命の短さで割り戻す
        let az = a0 + k * 1.26 + R() * .5, p = [T.px[i], T.py[i], T.pz[i]];
        for (let s = 0; s < n; s++) {
          const f = s / n, e = (s + 1) / n;
          az += (R() - .5) * .2;
          const q = [p[0] + Math.cos(az) * L / n, p[1] + (.3 - .75 * f + .7 * f * f) * L / n, p[2] + Math.sin(az) * L / n];
          out.push([...p, thick(f), ...q, thick(e), year(f), year(e), to]);
          if (s) for (const side of [-1, 1]) {
            const l = L * (.12 + .2 * (1 - f)) * (.6 + .6 * R()), b = az + side * (.8 + .3 * R());
            out.push([...q, .006, q[0] + Math.cos(b) * l, q[1] + (R() - .35) * l * .4, q[2] + Math.sin(b) * l, .003, year(e), Math.min(to - 1, year(e) + life * .3), to]);
          }
          p = q;
        }
      }
    }
    return out;
  }

  /* ---------- 伸びる枝の表示 ----------
     節間ごとの筒。伸びかけの節間は先を縮め、太さは生まれてからの年数で太らせる */
  const NOISE = `float gHash(vec3 p){ p = fract(p * .3183099 + .1) * 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float gNoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
      return mix(mix(mix(gHash(i), gHash(i + vec3(1,0,0)), f.x), mix(gHash(i + vec3(0,1,0)), gHash(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(gHash(i + vec3(0,0,1)), gHash(i + vec3(1,0,1)), f.x), mix(gHash(i + vec3(0,1,1)), gHash(i + vec3(1,1,1)), f.x), f.y), f.z); }`;
  // 溶けるように消す。根の筒にも同じものを使う
  function melting(sh, place){
    sh.uniforms.uMelt = G.uMelt;
    sh.vertexShader = 'varying vec3 vGrow;\n' + sh.vertexShader.replace('#include <begin_vertex>', m => (place ?? m) + '\nvGrow = ' + (place ? 'transformed' : '(instanceMatrix * vec4(transformed, 1.)).xyz') + ';');
    sh.fragmentShader = 'varying vec3 vGrow; uniform float uMelt;\n' + NOISE + '\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      float grain = gNoise(vGrow * vec3(26., 7., 26.));
      if (uMelt > 0. && gNoise(vGrow * 9.) * .6 + grain * .4 < uMelt) discard;`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= .7 + .6 * grain;');
  }
  function growing(mat){
    mat.customProgramCacheKey = () => 'grow-wood';
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, G);
      const depth = mat.isMeshDepthMaterial;
      sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', 'growSet(); vec3 objectNormal = normalize(gU * normal.x + gW * normal.z);');
      melting(sh, `${depth ? 'growSet();' : ''} vec3 transformed = mix(gA.xyz, gB.xyz, position.y * gK) + (gU * position.x + gW * position.z) * mix(gR0, gR1, position.y) + gAxis * (position.y - .5) * mix(gR0, gR1, position.y) * .5;`);
      sh.vertexShader = `attribute vec4 gA; attribute vec4 gB; attribute vec3 gT; uniform float uYear; uniform float uAge;
        vec3 gAxis, gU, gW; float gR0, gR1, gK;
        float girth(float r, float born){ return r * pow(clamp((uYear - born) / max(uAge - born, .5), 0., 1.), .85); }
        void growSet(){
          gK = clamp((uYear - gT.x) / max(gT.y - gT.x, .02), 0., 1.);
          vec3 d = gB.xyz - gA.xyz; float l = length(d); gAxis = l > 1e-6 ? d / l : vec3(0., 1., 0.);
          gU = normalize(abs(gAxis.y) > .95 ? cross(gAxis, vec3(1., 0., 0.)) : cross(gAxis, vec3(0., 1., 0.))); gW = cross(gU, gAxis);
          float alive = 1. - smoothstep(gT.z - 2.5, gT.z, uYear), on = gK > 0. ? alive : 0.;
          gR0 = max(girth(gA.w, gT.x), .0025) * on; gR1 = max(girth(gB.w, gT.y), .002) * on;
        }\n` + sh.vertexShader;
    };
    return mat;
  }
  const woodMat = growing(new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide }));
  const woodDepth = growing(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }));
  const rootMat = new THREE.MeshStandardMaterial({ roughness: 1 });
  rootMat.customProgramCacheKey = () => 'grow-root'; rootMat.onBeforeCompile = sh => melting(sh);
  // 根元の面（088 の rootRelief）
  const footMat = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide });
  footMat.customProgramCacheKey = () => 'grow-foot'; footMat.onBeforeCompile = sh => melting(sh, 'vec3 transformed = position;');
  const tube = sides => new THREE.CylinderGeometry(1, 1, 1, sides, 1, true).translate(0, .5, 0);
  const thick = tube(7), thin = tube(3), rootTube = tube(8);   // 細い枝は遠目に線なので、3角の筒で足りる
  // 本物の樹皮を遠くから見た色。樹種の樹皮色は赤みや明るさが強く、入れ替わるときに目立つ
  const BARK = { 'ケヤキ': 0x67605a, 'サクラ': 0x54473f, 'マツ': 0x6a6157, 'スギ': 0x74624f, 'モミジ': 0x776c5f };
  function paint(){
    if (P.textures) woodMat.color.set(BARK[P.species]); else woodMat.color.set(PLAIN_COLOR);
    rootMat.color.copy(woodMat.color); footMat.color.copy(woodMat.color);
  }
  function makeWood(grown){
    const T = grown.tree, Q = derive(P), { born, axis } = births(T, P.age, Q.Hc), group = new THREE.Group();
    const list = segmentsOf(T, born);
    if (axis) list.push(...lostBranches(T, born, axis, Q));
    const add = (mesh, depth) => { mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.userData.noWire = true; if (depth) mesh.customDepthMaterial = depth; group.add(mesh); };
    for (const [part, shape] of [[list.filter(s => s[7] > .018), thick], [list.filter(s => s[7] <= .018), thin]]) {
      if (!part.length) continue;
      const g = new THREE.InstancedBufferGeometry(), put = (name, size, at) => {
        const a = new Float32Array(part.length * size);
        part.forEach((s, k) => { for (let c = 0; c < size; c++) a[k * size + c] = s[at + c]; });
        g.setAttribute(name, new THREE.InstancedBufferAttribute(a, size));
      };
      g.index = shape.index; g.setAttribute('position', shape.attributes.position); g.setAttribute('normal', shape.attributes.normal);
      put('gA', 4, 0); put('gB', 4, 4); put('gT', 3, 8);
      g.instanceCount = part.length;
      add(new THREE.Mesh(g, woodMat), woodDepth);
    }
    // 根は簡易表示の円柱（087）と根元の面（088）を、幹の太さに合わせて広げる
    const roots = group.userData.roots = [], count = grown.count - grown.wood;
    if (count > 0) {
      const tubes = new THREE.InstancedMesh(rootTube, rootMat, count);
      tubes.instanceMatrix.array.set(grown.matrices.subarray(grown.wood * 16, grown.count * 16));
      roots.push(tubes);
    }
    if (grown.base) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(grown.base, 3)); g.setIndex(reliefIndex()); g.computeVertexNormals();
      roots.push(new THREE.Mesh(g, footMat));
    }
    for (const m of roots) add(m);
    return group;
  }

  /* ---------- 進行 ---------- */
  let run = null;       // 再生中：{ grown, wood, age, grow, open, melt }（どれも 0〜1）
  let wanted = false;   // 骨格ができたら始める
  let grownNow = null, grownDone = null;   // 今の値の骨格（作っている途中を含む）と、完成している木の骨格
  const label = () => {
    const on = !!run || wanted, text = on ? '止める' : '成長を再生';
    for (const b of playButtons) { b.innerHTML = UIKit.icon(on ? 'stop' : 'play'); b.title = text; b.setAttribute('aria-label', text); }
  };
  const wooden = () => tree === run.grown.tree;                       // 本物の幹ができているか
  const leafy = () => wooden() || earlyTree === run.grown.tree;       // 本物の葉ができているか
  // 今の進み具合に合わせて、簡易の枝・本物の幹・葉のどれを見せるかを決める
  function sync(){
    if (!run) return;
    const opening = run.grow >= 1;
    treePreview.hide();
    if (trunk) trunk.visible = opening && wooden();
    syncLeavesShown();
    if (!opening || !leafy()) { for (const m of leafChunks) m.visible = false; if (closeUp) closeUp.visible = false; }
    petals.sync();
    run.wood.visible = run.melt < 1;
    shadowDirty = true; invalidate();
  }
  function pose(){
    const A = run.age, first = Math.min(.3, A), y = first + (A - first) * (1 - (1 - run.grow) ** 1.25);
    G.uYear.value = y; G.uAge.value = A; G.uMelt.value = run.melt * 1.01;
    U.uOpen.value = run.open;
    const s = Math.max(.02, (y / A) ** .85);
    for (const m of run.wood.userData.roots) m.scale.set(s, Math.min(1, 1.2 * s), s);
    if (++run.frame % 2 || run.grow >= 1) shadowDirty = true;   // 影は2コマに1回
    invalidate();
    showYear(Math.max(1, Math.round(y)));
  }
  async function start(grown){
    wanted = false;
    const me = run = { grown, age: P.age, grow: 0, open: 0, melt: 0, frame: 0, wood: null };
    me.wood = makeWood(grown); paint();
    let top = 0; for (const y of grown.tree.py) top = Math.max(top, y);
    U.uTop.value = top; fitShadow(top, 2 * (grown.radius + P.leafSize));
    scene.add(me.wood); label(); pose(); sync();
    // 最初のコマで止まらないように、枝のシェーダーを先に用意する
    try { await Promise.race([renderer.compileAsync(me.wood, camera, scene), new Promise(r => setTimeout(r, 3000))]); } catch (e) { console.warn(e); }
    let last = performance.now();
    const step = () => {
      if (run !== me) return;
      const now = performance.now(), dt = Math.min(now - last, 400) / 1000; last = now;   // 長く止まった後に、途中を飛ばしすぎない
      if (me.grow < 1) { me.grow = Math.min(1, me.grow + dt / GROW_SECONDS); if (me.grow === 1) sync(); }
      else {
        if (leafy()) me.open = Math.min(1, me.open + dt / OPEN_SECONDS);
        if (wooden()) { const before = me.melt; me.melt = Math.min(1, me.melt + dt / MELT_SECONDS); if (before < 1 && me.melt === 1) sync(); }
      }
      pose();
      if (me.melt === 1 && me.open === 1) stop(); else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function stop(){
    wanted = false;
    const old = run; run = null; label();
    if (!old) return;
    scene.remove(old.wood);
    for (const m of old.wood.children) if (m.isInstancedMesh) m.dispose(); else m.geometry.dispose();
    U.uOpen.value = 1; G.uMelt.value = 0;
    showYear(null);
    if (tree === old.grown.tree) treePreview.clear(); else treePreview.show(old.grown);   // 幹がまだなら簡易表示へ戻る
    invalidate();
  }
  return {
    stop, sync,
    get running(){ return !!run; },
    toggle(){
      if (run || wanted) { stop(); return; }
      modeler.leave();
      if (grownNow) start(grownNow); else { wanted = true; label(); }
    },
    // 130 から：骨格ができた／木が完成した／値が変わった／生成をやめた
    ready(grown){ grownNow = grown; if (wanted) start(grown); },
    finished(grown){ grownDone = grown; sync(); },
    changed(){ stop(); grownNow = null; },
    cancelled(){ stop(); grownNow = grownDone; },
  };
})();
const stopGrowth = () => growthShow.stop();
