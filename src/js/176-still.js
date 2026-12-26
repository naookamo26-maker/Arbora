/* ---------- 高品質の静止画 ----------
   カメラが止まっている間、光の向きと画素の中の位置を少しずつ変えた絵を何枚も描き、平均して1枚に仕上げる。
   ・描くのは、ふだんの画面に出ているモデル。LOD を選んでいれば、その木部・葉・インポスターをそのまま描く（136）
   ・制作用モデルの葉と花は、距離に関係なく、いちばん細かい形（110 の0段目）で描く。スマホは GPU の上限があるので、ふだんの細かさのまま重ねる
   ・主光源は面の広い光として向きを散らし、空や部屋から来る光（radiance）も、明るい向きほど多く選んで1枚ごとに影付きで当てる。
     平均すると、柔らかい影と、花の奥や枝の内側の濃淡になる。
   ・葉から葉へ散る照り返しは、粗い格子で1回だけ求めて足す（174）
   ・1枚が重いときは葉を何コマかに分けて描き、画面の操作を止めない
   カメラを動かしている間は、同じ光をふだんの描き方（環境光＋影1つ）で見せる。設定は保存しない */
const still = (() => {
  const SAMPLES = 256, MOBILE_SAMPLES = 96, REVEAL = 6;   // REVEAL：重ねた枚数がこれより少ない間は、動かしているときの絵を見せておく
  const S = { size: 0 };
  const { degToRad } = THREE.MathUtils, V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);

  // 偏りの少ない乱数の代わり。k 番目の並びの i 個目
  const PRIMES = [2, 3, 5, 7, 11, 13, 17];
  function halton(i, k){ let f = 1, r = 0; for (const b = PRIMES[k]; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; }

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
    if (!backdrop.studio()) { behind.background = scene.background; behind.backgroundIntensity = scene.backgroundIntensity; renderer.render(behind, camera); renderer.autoClear = false; }
    blit(showMat, null); renderer.autoClear = true;
  }

  /* ---------- 進行 ---------- */
  const BARK_LIFT = 1.4;   // 樹皮の画像は溝の陰まで描き込んであり、影を正しく当てると暗く沈む分を戻す。書き出す画像は変えない
  let lit = 0;   // 照り返しの計算（174）。0：まだ、1：計算中、2：できた
  let on = false, saved = null, n = 0, part = 0, parts = [], movedAt = 0, total = SAMPLES, load = 3e6, lastStep = 0;
  const seenCam = new THREE.Matrix4(), lastProj = new THREE.Matrix4();
  const ready = () => !!tree && !!trunk?.visible && !growthShow.running && !treePreview.shown && !$('busy').classList.contains('on');
  // 切り抜きの縁は、ふだんは画素の中の写る割合でなめらかにするが（113・134）、重ね合わせでは画素の位置を散らすのでなめらかになる。
  // 割合のまま重ねると、空の背景で木の覆う割合（showMat の a）が足りなくなるので、切り抜くだけにする
  let cutMats = [];
  function solidCut(on){
    leafCards.fineShadow = on;
    if (on) cutMats = [impostorMat, leafCards.ready?.material].filter(Boolean).map(m => [m, m.blending]);
    for (const [m, blending] of cutMats) { m.alphaToCoverage = !on; m.blending = on ? THREE.NormalBlending : blending; m.needsUpdate = true; }
  }
  function aim(l, d){ l.position.copy(l.target.position).addScaledVector(d, sun.shadow.camera.right * 3); }
  function look(){
    backdrop.apply(); petals.veil(backdrop.studio());
    grassColor(backdrop.studio() ? 1 : 0.7);   // ふだんの地面は環境光を半分ほどに抑えている（090）。ここでは空の光も影付きの光で当たるので、色で合わせる
    restart();
  }
  const grassColor = k => groundMat.color.setScalar(k);
  function restart(){ n = part = 0; lit = 0; parts = []; movedAt = performance.now(); paint(); }

  // 動かしている間の絵：ふだんの細かさで、環境光と影1つ
  function draft(){
    if (!backdrop.follow()) aimSun(backdrop.light.key.dir);
    dome.intensity = 0; envProbe.intensity = backdrop.gain; backdrop.ambient.value = 1; U.uFill.value = 1; U.uTrans.value = saved.trans; U.uBounce.value = U.uEven.value = 0; U.uBarkLift.value = 1; U.uClump.value = saved.clump; setLeafShadow(LOD_SHADOW);
    updateLeafLod();
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
  }
  // 1枚のうちの1回分。最初に影と幹・地面を描き、葉は load 三角形ずつ描き足す
  function slice(){
    const all = !isMobile() && !!leaves && leavesShown() && lodView.chunks, lods = leaves?.geometry.userData.lods;
    if (part === 0) {
      if (n === 0) {   // 細かさをそろえる
        const w = S.size ? S.size : 0, buf = renderer.getDrawingBufferSize(new THREE.Vector2()), k = w ? Math.min(w, renderer.capabilities.maxTextureSize) / Math.max(buf.x, buf.y) : 1;
        targets(Math.round(buf.x * k), Math.round(buf.y * k));
        backdrop.follow();
        U.uClump.value = 0; U.uFill.value = 0; U.uTrans.value = backdrop.light.trans; U.uBounce.value = backdrop.light.bounce; U.uEven.value = P.species === 'サクラ' && P.blossom ? 0.8 : 0; U.uBarkLift.value = BARK_LIFT; envProbe.intensity = 0; backdrop.ambient.value = 0;
        if (all) {
          const fixed = leafView.level;   // LOD0 で木を減らさないときは、その形。制作用モデルなら -1
          closeUp.visible = false; U.uNear.value = 0;
          for (const m of leafChunks) { m.userData.lod = Math.max(0, fixed); m.onAfterShadow(); }
          setLeafShadow(fixed >= 0 ? fixed : lods[1].count / 3 * leaves.count < 8e6 ? 1 : LOD_SHADOW);
        }
      }
      const h = k => halton(n + 1, k), key = backdrop.light.key, kd = key.dir, x = V().crossVectors(Math.abs(kd.y) < 0.95 ? UP : V(1, 0, 0), kd).normalize(), y = V().crossVectors(kd, x);
      const r = Math.tan(degToRad(key.spread)) * Math.sqrt(h(2)), a = h(3) * Math.PI * 2;
      aim(sun, V().copy(kd).addScaledVector(x, r * Math.cos(a)).addScaledVector(y, r * Math.sin(a)).normalize());
      const { d, E } = backdrop.sample(h(4), h(5), h(6));
      aim(dome, d); dome.intensity = backdrop.gain; dome.color.setRGB(...E);
      camera.setViewOffset(shot.width, shot.height, h(0) - 0.5, h(1) - 0.5, shot.width, shot.height);
      parts = [[]];
      if (all) {
        let sum = 0; camera.updateMatrixWorld();
        lodFrustum.setFromProjectionMatrix(lodMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        for (const m of leafChunks) if (m.visible && lodFrustum.intersectsSphere(m.boundingSphere)) {
          const t = lods[m.userData.lod].count / 3 * m.count;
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
    if (cam) { seenCam.copy(camera.matrixWorld); lastProj.copy(camera.projectionMatrix); lodView.follow(saved.scale); restart(); }
    if (cam || moving || performance.now() - movedAt < 180) { if (n === 0) draft(); lastStep = 0; return true; }
    if (n >= total) return true;
    if (lit < 2) {
      if (!lit) { lit = 1; backdrop.follow(); bounce.update(tree, leavesShown() ? leaves : null, backdrop.light, backdrop.gain).then(ok => { if (ok && on && lit === 1) lit = 2; }, e => { console.error(e); lit = 2; }); }
      return true;
    }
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
    $('stillmodel').textContent = lodView.name; $('stillstate').textContent = n >= total ? '仕上がりました' : '仕上げ中 ' + p + '%';
    $('stillsave').disabled = n < REVEAL;
  }
  // Artifact の中ではふつうのダウンロードが止められるので、用意されている保存の仕組みを使う
  let downloads = null, asked = false;
  async function askDownloads(){
    if (asked) return;
    asked = true;
    try { downloads = await window.claude?.use?.('downloads') ?? null; } catch (e) { console.warn('保存の仕組みを使えません', e); }
  }
  // 下の操作欄に隠れる分だけ、画面の上下に余白を足す倍率
  const room = () => canvas.clientHeight / Math.max(1, canvas.clientHeight - 2 * (bar.offsetHeight + 20));
  function dolly(k){ camera.position.sub(controls.target).multiplyScalar(k).add(controls.target); controls.update(); }
  function open(){
    if (on) return;
    if (!ready()) { $('msg').textContent = '木ができてから、もう一度押してください'; return; }
    modeler.close(); materialPage.rest(); lodView.follow(1);
    if (lodView.waiting) { if (UI.shaping) modeler.resume(); $('msg').textContent = 'LODモデルができてから、もう一度押してください'; return; }
    askDownloads();
    saved = { clump: U.uClump.value, show: U.uShow.value, trans: U.uTrans.value, person: person.visible, shadow: sun.castShadow, aspect: camera.aspect, scale: 1 };
    setLowRes(false); setFaceOffset(false); U.uShow.value = 0;
    person.visible = false; sun.castShadow = true;
    dome.target.position.copy(sun.target.position); dome.shadow.camera.copy(sun.shadow.camera);
    scene.add(dome, dome.target);
    total = isMobile() ? MOBILE_SAMPLES : SAMPLES;
    const whole = treeInView(), back = camera.position.clone().sub(controls.target), far = back.length();
    Object.assign(saved, { eye: camera.position.clone(), look: controls.target.clone() });
    on = true; bar.hidden = false; solidCut(true);
    document.body.classList.add('still'); resize();
    // 木の全体が見えていれば、同じ向きのまま、下の操作欄を除いた範囲の中央へ置き直す。離れて見ていた距離は縮めない（遠くの LOD を見ていた大きさのまま描く）。
    // 手元に寄っていたときは、見えていた範囲が隠れずに入るだけ離れる。どちらも閉じるときに戻す
    if (whole) { frameTree(tree, back.toArray()); dolly(Math.max(1, far / camera.position.distanceTo(controls.target))); } else dolly(Math.max(saved.aspect / camera.aspect, room()));
    saved.scale = camera.position.distanceTo(controls.target) / far; saved.placed = camera.position.clone();
    $('stillscene').value = P.backdrop; $('stillturn').value = backdrop.turn;
    lodView.follow(saved.scale); look();
  }
  function close(){
    if (!on) return;
    on = false; bar.hidden = true; solidCut(false); petals.veil(false);
    scene.remove(dome, dome.target); freeTargets();
    grassColor(1); person.visible = saved.person; sun.castShadow = saved.shadow;
    backdrop.ambient.value = 1; backdrop.apply();
    U.uClump.value = saved.clump; U.uShow.value = saved.show; U.uFill.value = 1; U.uTrans.value = saved.trans; bounce.free(); setLeafShadow(LOD_SHADOW);
    document.body.classList.remove('still'); resize();
    if (saved.placed?.distanceTo(camera.position) < 1e-4) { camera.position.copy(saved.eye); controls.target.copy(saved.look); controls.update(); }
    else dolly(1 / saved.scale);   // 静止画の間に動かした向きは残す
    lodView.follow(1);
    if (UI.shaping) modeler.resume();
    shadowDirty = true; invalidate();
  }
  // 仕上げた大きさのまま PNG にする。画面のキャンバスを一時的にその大きさへ変えて写す
  function save(){
    const css = renderer.getSize(new THREE.Vector2()), dpr = renderer.getPixelRatio();
    renderer.setPixelRatio(1); renderer.setSize(shot.width, shot.height, false);
    present(false);
    canvas.toBlob(blob => {
      if (!blob) { UIKit.tell('画像を保存できませんでした。'); return; }
      const name = 'Arbora-' + P.species + '-' + P.seed + (lodView.level < 0 ? '' : '-' + lodView.name) + '.png';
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
  $('stillscene').onchange = e => { P.backdrop = e.target.value; UIKit.refreshAll(); syncBackdrop(); look(); };
  $('stillturn').oninput = e => { backdrop.turn = +e.target.value; backdrop.apply(); UIKit.refreshAll(); restart(); };
  $('stillsize').onchange = e => { S.size = +e.target.value; restart(); };
  $('stillsave').onclick = save;
  $('stillclose').onclick = close;
  $('stillfit').onclick = () => {
    frameTree(); saved.scale = 1; saved.placed = null;
  };
  $('stillopen').onclick = open;
  addEventListener('keydown', e => { if (on && e.key === 'Escape' && !document.querySelector('.askback')) { e.preventDefault(); close(); } });
  return { open, close, step, restart, get on(){ return on; }, get progress(){ return n / total; } };
})();
