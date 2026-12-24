/* ---------- 高品質の静止画 ----------
   カメラが止まっている間、光の向きと画素の中の位置を少しずつ変えた絵を何枚も描き、平均して1枚に仕上げる。
   ・葉と花は距離に関係なく、いちばん細かい形（110 の0段目）で描く。スマホは GPU の上限があるので、ふだんの細かさのまま重ねる
   ・主光源は面の広い光として向きを散らし、空や部屋から来る光（radiance）も、明るい向きほど多く選んで1枚ごとに影付きで当てる。
     平均すると、柔らかい影と、花の奥や枝の内側の濃淡になる。計算しないのは照り返しだけで、弱い環境光で補う
   ・1枚が重いときは葉を何コマかに分けて描き、画面の操作を止めない
   カメラを動かしている間は、同じ光をふだんの描き方（環境光＋影1つ）で見せる。設定は保存しない */
const still = (() => {
  const SAMPLES = 256, MOBILE_SAMPLES = 96, REVEAL = 6;   // REVEAL：重ねた枚数がこれより少ない間は、動かしているときの絵を見せておく
  const S = { scene: 'studio', turn: 0, size: 0 };
  const { degToRad, clamp } = THREE.MathUtils, V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
  const color = (r, g, b) => new THREE.Color().setRGB(r, g, b);

  /* ---------- 光の設定 ----------
     key：主光源の向き・色・強さ・広がり（度）。fill：花や葉を透けて回り込む光の強さ。radiance(d)：向き d から来る光（主光源を除く）。
     studio は写真のスタジオのように、光の向きをカメラに合わせる */
  const FLOOR = color(0.41, 0.39, 0.36);   // 床の反射率
  const SETUPS = {
    studio(view){
      const right = V().crossVectors(UP, view), rim = V().addScaledVector(right, 0.9).addScaledVector(UP, 0.35).addScaledVector(view, -0.5).normalize();
      return {
        fill: 0.13,
        key: { dir: V().addScaledVector(right, -0.8).addScaledVector(UP, 1).addScaledVector(view, 0.6).normalize(), color: color(1, 0.94, 0.86), intensity: 3.7, spread: 18 },
        radiance(d){
          const top = 0.28 + 0.2 * d.y, cool = 1.5 * Math.exp(5 * (d.dot(rim) - 1));
          return d.y < 0 ? [0.42, 0.40, 0.37] : [top + 0.62 * cool, top * 1.03 + 0.8 * cool, top * 1.08 + cool];
        },
      };
    },
    sky(){
      const sh = DAYLIGHT[HDRIS[P.hdri] ?? 'builtin'].sh;
      return {
        fill: 0.3,
        key: { dir: SUN_DIR.clone(), color: sunColor, intensity: sunPower, spread: 1.5 },
        radiance(d){ const b = basis(d); return [0, 1, 2].map(c => Math.max(0, b.reduce((s, v, i) => s + v * sh[3 * i + c], 0)) * P.envLight); },
      };
    },
  };
  const sunColor = sun.color.clone(), sunPower = sun.intensity;
  // three.js の LightProbe と同じ並びの球面調和
  const basis = d => { const b = []; THREE.SphericalHarmonics3.getBasisAt(d, b); return b; };

  /* ---------- 環境から来る光の向きを選ぶ表 ----------
     半球を格子に分け、明るい所ほど多く選ぶ。選びやすさで割るので、平均は元の明るさに一致する */
  const ROWS = 24, COLS = 48;
  function tableOf(radiance){
    const cells = [], sh = new THREE.SphericalHarmonics3(), solid = 4 * Math.PI / (ROWS * COLS);
    let sum = 0;
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
      const d = direction((i + 0.5) / COLS, (j + 0.5) / ROWS), L = radiance(d), w = 0.05 + L[0] * 0.3 + L[1] * 0.6 + L[2] * 0.1;
      sum += w; cells.push(sum);
      basis(d).forEach((v, k) => { sh.coefficients[k].x += v * L[0] * solid; sh.coefficients[k].y += v * L[1] * solid; sh.coefficients[k].z += v * L[2] * solid; });
    }
    return { cells, sum, sh };
  }
  // 高さを等分すると、どの行も同じ立体角になる
  function direction(u, v){ const y = 1 - 2 * v, r = Math.sqrt(Math.max(0, 1 - y * y)), a = u * Math.PI * 2; return V(r * Math.cos(a), y, r * Math.sin(a)); }
  function pick(table, radiance, u, v, w){
    const t = u * table.sum; let a = 0, b = table.cells.length - 1;
    while (a < b) { const m = (a + b) >> 1; if (table.cells[m] < t) a = m + 1; else b = m; }
    const share = (table.cells[a] - (a ? table.cells[a - 1] : 0)) / table.sum, d = direction((a % COLS + v) / COLS, ((a / COLS | 0) + w) / ROWS);
    const k = 4 * Math.PI / (ROWS * COLS) / share;
    return { d, E: radiance(d).map(x => x * k) };
  }
  // 偏りの少ない乱数の代わり。k 番目の並びの i 個目
  const PRIMES = [2, 3, 5, 7, 11, 13, 17];
  function halton(i, k){ let f = 1, r = 0; for (const b = PRIMES[k]; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; }

  /* ---------- 無地の背景 ----------
     手前は影の落ちる明るい床で、奥へ行くほど、見上げる角度だけで決まる暗い壁の色へ溶ける */
  const B = { uNearC: { value: color(0.5, 0.5, 0.5) }, uFarC: { value: color(0.052, 0.058, 0.064) }, uReach: { value: 10 } };
  const BACKDROP = `uniform vec3 uNearC; uniform vec3 uFarC;
    vec3 backdrop(vec3 d){ return mix(uNearC, uFarC, smoothstep(-0.2, 0.11, d.y)); }\n`;
  const wall = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 24), new THREE.ShaderMaterial({
    uniforms: B, side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: BACKDROP + 'varying vec3 vD; void main(){ gl_FragColor = vec4(backdrop(normalize(vD)), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  }));
  wall.frustumCulled = false; wall.renderOrder = -10;
  const floorMat = new THREE.MeshStandardMaterial({ color: FLOOR, roughness: 1 });
  floorMat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, B);
    sh.vertexShader = 'varying vec3 vP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');   // 起伏の陰影は出さない
    sh.fragmentShader = 'varying vec3 vP; uniform float uReach;\n' + BACKDROP + sh.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight = mix(outgoingLight, backdrop(normalize(vP - cameraPosition)), smoothstep(0.6, 4.5, length(vP.xz) / uReach));
      #include <opaque_fragment>`);
  };

  /* ---------- 重ね合わせ ---------- */
  const dome = new THREE.DirectionalLight(0xffffff, 0);
  dome.castShadow = true; dome.shadow.mapSize.set(2048, 2048); dome.shadow.bias = sun.shadow.bias; dome.shadow.normalBias = sun.shadow.normalBias;
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), page = new THREE.Scene(), behind = new THREE.Scene();
  sheet.frustumCulled = false; page.add(sheet);
  const FULLSCREEN = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', plain = { depthTest: false, depthWrite: false, vertexShader: FULLSCREEN };
  const addMat = new THREE.ShaderMaterial({ ...plain, uniforms: { one: { value: null }, sum: { value: null }, k: { value: 1 } },
    fragmentShader: 'varying vec2 vUv; uniform sampler2D one; uniform sampler2D sum; uniform float k; void main(){ gl_FragColor = mix(texture2D(sum, vUv), min(texture2D(one, vUv), vec4(30.0)), k); }' });
  // 大きく描いた絵を縮めて見せるときは、1画素の中の16か所を平均する
  // 空の画像は、ふだんの画面と同じく明るさの変換を通さないので、重ね合わせには入れず、見せるときに後ろへ敷く（a：木や地面が覆う割合）
  const showMat = new THREE.ShaderMaterial({ ...plain, transparent: true, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { sum: { value: null }, gap: { value: new THREE.Vector2() } },
    fragmentShader: `varying vec2 vUv; uniform sampler2D sum; uniform vec2 gap;
      void main(){
        vec4 c = vec4(0.0);
        if (gap.x == 0.0) c = texture2D(sum, vUv);
        else for (int i = 0; i < 16; i++) c += texture2D(sum, vUv + gap * (vec2(float(i % 4), float(i / 4)) - 1.5) / 4.0) / 16.0;
        gl_FragColor = vec4(c.rgb / max(c.a, 1e-4), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;   // なだらかな背景に縞が出るのを防ぐ
        gl_FragColor = vec4(gl_FragColor.rgb, 1.0) * min(c.a, 1.0);
      }` });
  let shot = null, sums = null;   // shot：いま描いている1枚。sums：平均（読む側と書く側を入れ替える）
  function targets(w, h){
    if (shot && shot.width === w && shot.height === h) return;
    freeTargets();
    const opt = { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
    shot = new THREE.WebGLRenderTarget(w, h, opt);
    const fine = renderer.extensions.has('EXT_color_buffer_float') && renderer.extensions.has('OES_texture_float_linear');
    sums = [0, 1].map(() => new THREE.WebGLRenderTarget(w, h, { type: fine ? THREE.FloatType : THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false }));
  }
  function freeTargets(){ shot?.dispose(); sums?.forEach(t => t.dispose()); shot = sums = null; }
  function blit(mat, target){ sheet.material = mat; renderer.setRenderTarget(target); renderer.render(page, flat); renderer.setRenderTarget(null); }
  function present(shrink){
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    showMat.uniforms.sum.value = sums[0].texture;
    showMat.uniforms.gap.value.set(shrink && shot.width > size.x * 1.2 ? 1 / size.x : 0, 1 / size.y);
    if (S.scene === 'sky') { behind.background = scene.background; behind.backgroundIntensity = scene.backgroundIntensity; renderer.render(behind, camera); renderer.autoClear = false; }
    blit(showMat, null); renderer.autoClear = true;
  }

  /* ---------- 進行 ---------- */
  let on = false, light = null, table = null, saved = null, n = 0, part = 0, parts = [], movedAt = 0, total = SAMPLES, load = 3e6, lastStep = 0;
  const seenCam = new THREE.Matrix4(), lastProj = new THREE.Matrix4();
  const ready = () => !!tree && !!trunk?.visible && !growthShow.running && !treePreview.shown && !$('busy').classList.contains('on');
  function setLight(){
    const view = V().subVectors(camera.position, controls.target).setY(0);
    if (view.lengthSq() < 1e-6) view.set(0, 0, 1);
    light = SETUPS[S.scene](view.normalize());
    light.key.dir.applyAxisAngle(UP, degToRad(S.turn));
    table = tableOf(light.radiance);
    envProbe.sh.copy(table.sh);
    sun.color.copy(light.key.color); sun.intensity = light.key.intensity;
    // 影のない床の明るさを、そのまま背景の手前の色にする（床と背景の継ぎ目が出ない）
    const E = table.sh.getIrradianceAt(UP, V()), k = light.key.intensity * light.key.dir.y / Math.PI;
    B.uNearC.value.setRGB(E.x / Math.PI + k * light.key.color.r, E.y / Math.PI + k * light.key.color.g, E.z / Math.PI + k * light.key.color.b).multiply(FLOOR);
    aim(sun, light.key.dir);
  }
  function aim(l, d){ l.position.copy(l.target.position).addScaledVector(d, sun.shadow.camera.right * 3); }
  function look(){
    const studio = S.scene === 'studio';
    wall.visible = studio; petals.veil(studio); ground.material = studio ? floorMat : saved.ground;
    saved.ground.color.setScalar(0.7);   // ふだんの地面は環境光を半分ほどに抑えている（090）。ここでは空の光も影付きの光で当たるので、色で合わせる
    let r = 0; for (let i = 0; i < tree.n; i++) r = Math.max(r, Math.hypot(tree.px[i], tree.pz[i]));
    B.uReach.value = Math.max(3, r * 1.3);
    setLight(); restart();
  }
  function restart(){ n = part = 0; parts = []; movedAt = performance.now(); paint(); }

  // 動かしている間の絵：ふだんの細かさで、環境光と影1つ
  function draft(){
    if (S.scene === 'studio') setLight();
    aim(sun, light.key.dir);
    dome.intensity = 0; envProbe.intensity = 1; U.uFill.value = 1; U.uClump.value = saved.clump; setLeafShadow(LOD_SHADOW);
    updateLeafLod(); wall.position.copy(camera.position);
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
  }
  // 1枚のうちの1回分。最初に影と幹・地面を描き、葉は load 三角形ずつ描き足す
  function slice(){
    const all = !isMobile(), lods = leaves?.geometry.userData.lods;
    if (part === 0) {
      if (n === 0) {   // 細かさをそろえる
        const w = S.size ? S.size : 0, buf = renderer.getDrawingBufferSize(new THREE.Vector2()), k = w ? Math.min(w, renderer.capabilities.maxTextureSize) / Math.max(buf.x, buf.y) : 1;
        targets(Math.round(buf.x * k), Math.round(buf.y * k));
        wall.position.copy(camera.position);
        U.uClump.value = 0; U.uFill.value = light.fill; envProbe.intensity = 0.18;
        if (all && leaves) {
          closeUp.visible = false; U.uNear.value = 0;
          for (const m of leafChunks) { m.userData.lod = 0; m.onAfterShadow(); }
          setLeafShadow(lods[1].count / 3 * leaves.count < 8e6 ? 1 : LOD_SHADOW);
        }
      }
      const h = k => halton(n + 1, k), kd = light.key.dir, x = V().crossVectors(Math.abs(kd.y) < 0.95 ? UP : V(1, 0, 0), kd).normalize(), y = V().crossVectors(kd, x);
      const r = Math.tan(degToRad(light.key.spread)) * Math.sqrt(h(2)), a = h(3) * Math.PI * 2;
      aim(sun, V().copy(kd).addScaledVector(x, r * Math.cos(a)).addScaledVector(y, r * Math.sin(a)).normalize());
      const { d, E } = pick(table, light.radiance, h(4), h(5), h(6));
      aim(dome, d); dome.intensity = 1; dome.color.setRGB(...E);
      camera.setViewOffset(shot.width, shot.height, h(0) - 0.5, h(1) - 0.5, shot.width, shot.height);
      parts = [[]];
      if (all) {
        let sum = 0; camera.updateMatrixWorld();
        lodFrustum.setFromProjectionMatrix(lodMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        for (const m of leafChunks) if (m.visible && lodFrustum.intersectsSphere(m.boundingSphere)) {
          const t = lods[0].count / 3 * m.count;
          if (sum && sum + t > load) { parts.push([]); sum = 0; }
          parts.at(-1).push(m); sum += t;
        }
      }
    } else camera.setViewOffset(shot.width, shot.height, halton(n + 1, 0) - 0.5, halton(n + 1, 1) - 0.5, shot.width, shot.height);
    const drawn = new Set(parts[part]), others = part ? scene.children.filter(o => o.visible && !o.isLight && !drawn.has(o)) : [];
    if (part) for (const o of others) o.visible = false;
    else if (all) for (const m of leafChunks) m.userData.skip = !drawn.has(m);   // 影は全部の葉が落とし、絵には1回分だけ描く
    const bg = scene.background;
    scene.background = null; renderer.setClearAlpha(0);
    renderer.shadowMap.needsUpdate = part === 0;
    renderer.autoClear = part === 0;
    renderer.setRenderTarget(shot); renderer.render(scene, camera); renderer.setRenderTarget(null);
    renderer.autoClear = true; scene.background = bg; renderer.setClearAlpha(1);
    for (const o of others) o.visible = true;
    for (const m of leafChunks) if (m.userData.skip) { m.userData.skip = false; m.onAfterShadow(); }
    camera.clearViewOffset();
    if (++part < parts.length) return;
    part = 0;
    addMat.uniforms.one.value = shot.texture; addMat.uniforms.sum.value = sums[0].texture; addMat.uniforms.k.value = 1 / ++n;
    blit(addMat, sums[1]); sums.reverse();
  }
  // 毎コマ、180-loop.js から呼ぶ。true を返したら、ふだんの描画はしない
  function step(now){
    if (!on) return false;
    controls.update(); camera.updateMatrixWorld();
    const cam = Math.max(...camera.matrixWorld.elements.map((v, i) => Math.abs(v - seenCam.elements[i]))) > 1e-5 || !lastProj.equals(camera.projectionMatrix);
    if (cam) { seenCam.copy(camera.matrixWorld); lastProj.copy(camera.projectionMatrix); restart(); }
    if (cam || moving || performance.now() - movedAt < 180) { if (n === 0) draft(); lastStep = 0; return true; }
    if (n >= total) return true;
    // 画面の操作が重くならないよう、1コマに描く量を直前の間隔に合わせる
    if (lastStep) { const gap = now - lastStep; if (gap > 90) load = Math.max(1e6, load * 0.7); else if (gap < 40) load = Math.min(3e7, load * 1.25); }
    lastStep = now;
    slice();
    if (part === 0 && n >= Math.min(REVEAL, total)) present(true);
    if (part === 0) paint();
    return true;
  }

  /* ---------- 画面 ---------- */
  const bar = $('stillbar');
  function paint(){
    const p = Math.floor(100 * n / total);
    $('stillstate').textContent = n >= total ? '仕上がりました' : '仕上げ中 ' + p + '%';
    $('stillsave').disabled = n < REVEAL;
  }
  // Artifact の中ではふつうのダウンロードが止められるので、用意されている保存の仕組みを使う
  let downloads = null, asked = false;
  async function askDownloads(){
    if (asked) return;
    asked = true;
    try { downloads = await window.claude?.use?.('downloads') ?? null; } catch (e) { console.warn('保存の仕組みを使えません', e); }
  }
  function open(){
    if (on) return;
    if (!ready()) { $('msg').textContent = '木ができてから、もう一度押してください'; return; }
    modeler.close(); askDownloads();
    saved = { ground: ground.material, clump: U.uClump.value, person: person.visible, shadow: sun.castShadow, position: sun.position.clone() };
    setLowRes(false); setFaceOffset(false);
    person.visible = false; hemi.intensity = 0; sun.castShadow = true;
    dome.target.position.copy(sun.target.position); dome.shadow.camera.copy(sun.shadow.camera);
    scene.add(dome, dome.target, wall);
    total = isMobile() ? MOBILE_SAMPLES : SAMPLES;
    on = true; bar.hidden = false;
    document.body.classList.add('still'); resize();
    look();
  }
  function close(){
    if (!on) return;
    on = false; bar.hidden = true; petals.veil(false);
    scene.remove(dome, dome.target, wall); freeTargets();
    ground.material = saved.ground; saved.ground.color.setScalar(1); person.visible = saved.person; hemi.intensity = HEMI;
    sun.castShadow = saved.shadow; sun.position.copy(saved.position); sun.color.copy(sunColor); sun.intensity = sunPower;
    envProbe.intensity = P.envLight; envProbe.sh.fromArray(DAYLIGHT[HDRIS[P.hdri] ?? 'builtin'].sh);
    U.uClump.value = saved.clump; U.uFill.value = 1; setLeafShadow(LOD_SHADOW);
    document.body.classList.remove('still'); resize();
    if (UI.current === 'shape') modeler.open();
    shadowDirty = true; invalidate();
  }
  // 仕上げた大きさのまま PNG にする。画面のキャンバスを一時的にその大きさへ変えて写す
  function save(){
    const css = renderer.getSize(new THREE.Vector2()), dpr = renderer.getPixelRatio();
    renderer.setPixelRatio(1); renderer.setSize(shot.width, shot.height, false);
    present(false);
    canvas.toBlob(blob => {
      if (!blob) { UIKit.tell('画像を保存できませんでした。'); return; }
      const name = 'Arbora-' + P.species + '-' + P.seed + '.png';
      if (downloads) {
        downloads.save({ filename: name, data: blob }).catch(e => { if (e?.code !== 'declined') UIKit.tell('画像を保存できませんでした。' + (e?.code ?? '')); });
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    }, 'image/png');
    renderer.setPixelRatio(dpr); renderer.setSize(css.x, css.y, false);
    present(true);
  }
  $('stillscene').onchange = e => { S.scene = e.target.value; look(); };
  $('stillturn').oninput = e => { S.turn = +e.target.value; setLight(); restart(); };
  $('stillsize').onchange = e => { S.size = +e.target.value; restart(); };
  $('stillsave').onclick = save;
  $('stillclose').onclick = close;
  $('stillopen').onclick = open;
  addEventListener('keydown', e => { if (on && e.key === 'Escape' && !document.querySelector('.askback')) { e.preventDefault(); close(); } });
  return { open, close, step, restart, get on(){ return on; }, get progress(){ return n / total; } };
})();
