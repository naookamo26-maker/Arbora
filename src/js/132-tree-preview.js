/* ---------- スライダーを動かしている間の簡易表示 ----------
   木の形を変えるスライダーをドラッグしている間は、骨格（generate）だけを Worker で作り、
   節間ごとの細い円柱で表示する。枝のメッシュ・葉は作らないので、骨格が使い回せる値なら
   0.1秒ほどで追従する（樹齢・密度・シードは成長をやり直すので1秒ほど）。
   根（根を表示しているとき）は本番と同じ育て方で、同じ円柱で描く。作り直すのは根が変わるときだけ（087 の previewRoots）。
   つまみを離すと今までどおりの生成が始まり、完成した木と入れ替えるまでこの表示を残す。
   簡易表示の枝と葉の板も影を落とす（環境 → 表示 → 影）。
   起動直後・「別のシード」・樹種の切り替えなど、ふつうの生成でも骨格ができた時点で同じ表示を出す（show）。
   葉・花は本番と同じ配置に色だけの板を置く（葉の表示を切っているときは出さない）。
   Worker の起動は 131 の startMeshWorker（枝メッシュと同じ方法）。どれも使えないときは、このスレッドで作る。
   ただし成長をやり直す値（樹齢・シード・密度）は画面が止まるので、離したときの生成だけにする。 */
const treePreview = (() => {
  let inflight = null, worker = null, broken = !MESH_WORKER, localTimer = 0, seq = 0, sentId = 0, valid = 0, waiting = null, mesh = null;
  const HEAVY = new Set(['age', 'seed', 'density']);   // 成長のやり直しになる値
  const NOTE = '簡易表示中。離すと木を作り直します';
  const NONE = 'この値は簡易表示が使えません。離すと木を作り直します';
  const BUILDING = '簡易表示中。枝と葉を作っています…';
  const GROWING = '成長を再生中（簡易表示）';
  const WAIT = '簡易表示を準備中…（離すと木を作り直します）';
  const geo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x6b5a4a, roughness: 1 });
  let starting = false;
  function start(){
    if (starting) return;
    starting = true;
    startMeshWorker().then(w => {
      starting = false;
      if (!w) { fail(); return; }
      worker = w;
      w.onmessage = received;
      w.onerror = e => { e.preventDefault?.(); console.error('簡易表示の Worker が止まりました', e.message); fail(); };
      if (waiting) send();
    });
  }
  function fail(){
    if (worker) { worker.terminate(); worker = null; }
    if (!waiting && sentId && inflight && inflight.id > valid) waiting = inflight.p;   // 送ってあった依頼はこのスレッドで作り直す
    broken = true; sentId = 0;
    if (waiting) local();
  }
  // このスレッドで骨格を作る（Worker が使えないとき）。1フレーム待って、最新の値だけを作る
  function local(){
    if (localTimer) return;
    localTimer = requestAnimationFrame(() => setTimeout(() => {
      localTimer = 0;
      const p = waiting; waiting = null;
      if (!p || p.quiet) return;
      const id = ++seq, keep = {};
      for (const k of Object.keys(p.over)) { keep[k] = P[k]; P[k] = p.over[k]; }
      try { const Q = derive(P), t = generate(Q, true); if (id > valid) draw(withLeaves(skeletonMatrices(t, Q), t, Q)); }
      catch (e) { console.error(e); }
      finally { Object.assign(P, keep); }
      if (waiting) local();
    }, 0));
  }
  // 本番の木（枝・根・葉）の表示を切り替える
  function showTree(on){
    if (trunk) trunk.visible = on;
    for (const m of leafChunks) m.visible = on && P.leaves;   // 葉の表示を切っているときは隠したまま
    shadowDirty = true;
  }
  function received(e){
    const d = e.data;
    if (!d.preview || d.id !== sentId) return;
    sentId = 0;
    if (d.error) console.error(d.error);
    else if (d.id > valid) draw(d);
    if (waiting) send();
  }
  /* ---------- 葉・花の簡易表示 ----------
     本番と同じ配置に、色だけの板（葉の形の外接矩形）を1枚ずつ置く。テクスチャ・形・風は省く */
  let cards = null, cardKey = '';
  const cardMat = new THREE.MeshStandardMaterial({ color: 0x4f8a3c, roughness: 0.9, side: THREE.DoubleSide });
  const blooming = () => P.species === 'サクラ' && P.blossom;
  // 葉1つの三角形数と板の大きさ（葉の形から測る。樹種と満開で変わる）
  function leafInfo(){
    if (!P.leaves) return null;
    const g = speciesLeafGeo(SPECIES[P.species], P);
    g.computeBoundingBox();
    const b = g.boundingBox;
    return { tri: g.attributes.position.count / 3, box: [b.min.x, b.max.x, b.min.y, b.max.y, (b.min.z + b.max.z) / 2] };
  }
  function cardGeo(info){
    const [x0, x1, y0, y1, z] = info.box, w = (x1 - x0) * 0.8, h = (y1 - y0) * 0.8;   // 外接矩形そのままだと葉より重く見えるので少し小さく
    return new THREE.PlaneGeometry(w, h).translate((x0 + x1) / 2, (y0 + y1) / 2, z);
  }
  function withLeaves(r, t, Q){
    const info = leafInfo();
    r.leaves = info ? leafCardMatrices(leafMatrices(t, Q, info.tri)) : new Float32Array(0);
    return r;
  }
  function drawCards(arr){
    const n = arr.length / 16, info = n ? leafInfo() : null;
    if (!info) { if (cards) cards.visible = false; return; }
    const key = P.species + ':' + blooming() + ':' + info.box.join(',');
    if (!cards || cards.instanceMatrix.count < n || key !== cardKey) {
      if (cards) { scene.remove(cards); cards.geometry.dispose(); cards.dispose(); }
      cards = new THREE.InstancedMesh(cardGeo(info), cardMat, Math.ceil(n * 1.3));
      cards.frustumCulled = false; cards.castShadow = cards.receiveShadow = true;
      scene.add(cards);
      cardKey = key;
    }
    cards.instanceMatrix.array.set(arr);
    cards.instanceMatrix.needsUpdate = true;
    cards.count = n;
    recolor();
    cards.visible = true;
    shadowDirty = true;   // 影マップは自動で描き直さないので、形が変わるたびに描き直す
  }
  // テクスチャなし表示では本番と同じ無彩色（100-materials.js の PLAIN_COLOR）
  function recolor(){
    if (P.textures) { mat.color.set(P.barkColor).multiplyScalar(1.2); cardMat.color.set(blooming() ? 0xf3c9d6 : P.leafColor); }
    else { mat.color.set(PLAIN_COLOR); cardMat.color.set(PLAIN_COLOR); }
  }
  // 簡易表示では前の木や初期値の影カメラを使わず、毎回いまの骨格に合わせる。
  let previewShadow = false;
  function draw(d, note = NOTE){
    fitShadow(d.top, 2 * (d.radius + P.leafSize));
    previewShadow = true;
    if (!mesh || mesh.instanceMatrix.count < d.count) {
      if (mesh) { scene.remove(mesh); mesh.dispose(); }
      mesh = new THREE.InstancedMesh(geo, mat, Math.ceil(d.count * 1.3));
      mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    }
    mesh.instanceMatrix.array.set(d.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.count = d.count;
    shadowDirty = true;
    recolor();
    mesh.visible = true;
    drawCards(d.leaves || new Float32Array(0));
    showTree(false);
    $('msg').textContent = note;
  }
  // 生成の途中（骨格ができて、枝のメッシュを待つ間）に骨格を見せる。起動直後や「別のシード」でも、すぐ形が分かる
  function show(t, note = BUILDING, Q = derive(P)){
    waiting = null; valid = ++seq;
    try { draw(withLeaves(skeletonMatrices(t, Q), t, Q), note); } catch (e) { console.error(e); }
  }
  function send(){
    if (!worker) { start(); return; }
    const p = waiting; waiting = null;
    sentId = ++seq; inflight = { id: sentId, p };
    if (p.quiet) valid = sentId;   // 温めるだけの依頼は表示しない
    let leaf = null;
    try { const i = leafInfo(); leaf = i && { tri: i.tri }; } catch (e) { console.error(e); }
    try { worker.postMessage({ id: sentId, preview: true, p: p.p, leaf: p.quiet ? null : leaf }); }
    catch (e) { console.error(e); waiting = p; fail(); }
  }
  // ドラッグ中の値で骨格を作る。前の依頼が終わるまでは最新の値だけを待たせる
  function request(over){
    if (broken && Object.keys(over).some(k => HEAVY.has(k))) { $('msg').textContent = NONE; return; }
    if (!(mesh && mesh.visible)) $('msg').textContent = WAIT;
    waiting = { p: { ...P, ...over }, over };
    if (broken) local();
    else if (!sentId) send();
  }
  // つまみを離した。待っている依頼と、作りかけの結果は捨てる。値が変わっていなければ元の表示へ戻す
  function end(changed){
    waiting = null; valid = seq;
    if (!changed) clear();
  }
  // 本番の木ができた・中止した：簡易表示を消して、本番の木を見せる
  function clear(){
    waiting = null; valid = seq;
    if (mesh) mesh.visible = false;
    if (cards) cards.visible = false;
    if ([NOTE, WAIT, NONE, BUILDING].includes($('msg').textContent) || $('msg').textContent.startsWith(GROWING)) $('msg').textContent = '';
    if (previewShadow && tree) {
      let top = 0;
      for (const y of tree.py) top = Math.max(top, y);
      if (Number.isFinite(tree.width)) fitShadow(top, tree.width);
    }
    previewShadow = false;
    showTree(true);
  }
  // 本番の木ができたあと、同じ値で骨格だけを作っておく（結果は使わない）。成長の結果が Worker に残るので、
  // 次にドラッグしたときの最初の表示が速くなる
  function warm(){
    if (broken || sentId || waiting) return;
    waiting = { p: { ...P }, over: {}, quiet: true }; send();
  }
  // スライダーの onDrag にそのまま渡せる形
  const drag = key => (v, changed) => v === null ? end(changed) : request({ [key]: v });
  return { request, end, clear, warm, show, drag, recolor, GROWING, get shown(){ return !!(mesh && mesh.visible); } };
})();
