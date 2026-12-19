/* ---------- スライダーを動かしている間の軽い表示 ----------
   木の形を変えるスライダーをドラッグしている間は、骨格（generate）だけを Worker で作り、
   節間ごとの細い円柱で表示する。枝のメッシュ・葉・根は作らないので、骨格が使い回せる値なら
   0.1秒ほどで追従する（樹齢・密度・シードは成長をやり直すので1秒ほど）。
   つまみを離すと今までどおりの生成が始まり、完成した木と入れ替えるまでこの表示を残す。
   起動直後・「別のシード」・樹種の切り替えなど、ふつうの生成でも骨格ができた時点で同じ表示を出す（show）。
   Worker が使えない・起動の合図が来ないとき（スマホのアプリ内表示など）は、このスレッドで作る。
   ただし成長をやり直す値（樹齢・シード・密度）は画面が止まるので、離したときの生成だけにする。 */
const treePreview = (() => {
  let inflight = null, worker = null, broken = !MESH_WORKER, ready = false, readyTimer = 0, localTimer = 0, seq = 0, sentId = 0, valid = 0, waiting = null, mesh = null;
  const HEAVY = new Set(['age', 'seed', 'density']);   // 成長のやり直しになる値
  const NOTE = '軽い表示中（枝の骨格だけ）。離すと木を作り直します';
  const NONE = 'この値は軽い表示が使えません。離すと木を作り直します';
  const BUILDING = '骨格を表示中。枝と葉を作っています…';
  const WAIT = '軽い表示を準備中…（離すと木を作り直します）';
  const geo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x6b5a4a, roughness: 1 });
  function spawn(){
    try {
      const url = URL.createObjectURL(new Blob([MESH_WORKER.src], { type: 'text/javascript;charset=utf-8' }));
      worker = new Worker(url, MESH_WORKER.module ? { type: 'module' } : undefined);
      worker.onmessage = received;
      worker.onerror = e => { e.preventDefault?.(); console.error('軽い表示の Worker が止まりました', e.message); fail(); };
      ready = false;
      // 起動の合図が来なければ（黙って止められた場合）、このスレッドで作る
      readyTimer = setTimeout(() => { if (!ready) { console.warn('軽い表示の Worker が起動しません'); fail(); } }, 6000);
      return true;
    } catch (e) { console.error(e); fail(); return false; }
  }
  function fail(){
    clearTimeout(readyTimer);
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
      if (!p) return;
      const id = ++seq, keep = {};
      for (const k of Object.keys(p.over)) { keep[k] = P[k]; P[k] = p.over[k]; }
      try { const r = skeletonMatrices(generate(derive(P))); if (id > valid) draw(r); }
      catch (e) { console.error(e); }
      finally { Object.assign(P, keep); }
      if (waiting) local();
    }, 0));
  }
  // 本番の木（枝・根・葉）の表示を切り替える
  function showTree(on){
    if (trunk) trunk.visible = on;
    for (const m of leafChunks) m.visible = on;
  }
  function received(e){
    const d = e.data;
    if (d.ready) { ready = true; clearTimeout(readyTimer); return; }
    if (!d.preview || d.id !== sentId) return;
    sentId = 0;
    if (d.error) console.error(d.error);
    else if (d.id > valid) draw(d);
    if (waiting) send();
  }
  function draw(d, note = NOTE){
    if (!mesh || mesh.instanceMatrix.count < d.count) {
      if (mesh) { scene.remove(mesh); mesh.dispose(); }
      mesh = new THREE.InstancedMesh(geo, mat, Math.ceil(d.count * 1.3));
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
    mesh.instanceMatrix.array.set(d.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.count = d.count;
    mat.color.set(P.barkColor).multiplyScalar(1.2);
    mesh.visible = true;
    showTree(false);
    $('msg').textContent = note;
  }
  // 生成の途中（骨格ができて、枝のメッシュを待つ間）に骨格を見せる。起動直後や「別のシード」でも、すぐ形が分かる
  function show(t){
    waiting = null; valid = ++seq;
    try { draw(skeletonMatrices(t), BUILDING); } catch (e) { console.error(e); }
  }
  function send(){
    if (!worker && !spawn()) return;
    const p = waiting; waiting = null;
    sentId = ++seq; inflight = { id: sentId, p };
    try { worker.postMessage({ id: sentId, preview: true, p: p.p }); }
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
  // 本番の木ができた・中止した：軽い表示を消して、本番の木を見せる
  function clear(){
    waiting = null; valid = seq;
    if (mesh) mesh.visible = false;
    if ([NOTE, WAIT, NONE, BUILDING].includes($('msg').textContent)) $('msg').textContent = '';
    showTree(true);
  }
  // 本番の木ができたあと、同じ値で骨格だけを作っておく（結果は使わない）。成長の結果が Worker に残るので、
  // 次にドラッグしたときの最初の表示が速くなる
  function warm(){
    if (broken || sentId || waiting) return;
    waiting = { p: { ...P }, over: {} }; send(); valid = seq;
  }
  // スライダーの onDrag にそのまま渡せる形
  const drag = key => (v, changed) => v === null ? end(changed) : request({ [key]: v });
  return { request, end, clear, warm, show, drag, get shown(){ return !!(mesh && mesh.visible); } };
})();
