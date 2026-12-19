/* ---------- スライダーを動かしている間の軽い表示 ----------
   木の形を変えるスライダーをドラッグしている間は、骨格（generate）だけを Worker で作り、
   節間ごとの細い円柱で表示する。枝のメッシュ・葉・根は作らないので、骨格が使い回せる値なら
   0.1秒ほどで追従する（樹齢・密度・シードは成長をやり直すので1秒ほど）。
   つまみを離すと今までどおりの生成が始まり、完成した木と入れ替えるまでこの表示を残す。
   Worker が使えないときは何もしない（離したときの生成だけになる）。 */
const treePreview = (() => {
  let worker = null, broken = !MESH_WORKER, seq = 0, sentId = 0, valid = 0, waiting = null, mesh = null;
  const NOTE = '軽い表示中（枝の骨格だけ）。離すと木を作り直します';
  const NONE = 'この環境では軽い表示が使えません。離すと木を作り直します';
  const WAIT = '軽い表示を準備中…（離すと木を作り直します）';
  const geo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x6b5a4a, roughness: 1 });
  function spawn(){
    try {
      const url = URL.createObjectURL(new Blob([MESH_WORKER.src], { type: 'text/javascript;charset=utf-8' }));
      worker = new Worker(url, MESH_WORKER.module ? { type: 'module' } : undefined);
      worker.onmessage = received;
      worker.onerror = e => { e.preventDefault?.(); console.error('軽い表示の Worker が止まりました', e.message); stopWorker(); broken = true; };
      return true;
    } catch (e) { broken = true; return false; }
  }
  function stopWorker(){ if (worker) { worker.terminate(); worker = null; } sentId = 0; }
  // 本番の木（枝・根・葉）の表示を切り替える
  function showTree(on){
    if (trunk) trunk.visible = on;
    for (const m of leafChunks) m.visible = on;
  }
  function received(e){
    const d = e.data;
    if (!d.preview || d.id !== sentId) return;
    sentId = 0;
    if (d.error) console.error(d.error);
    else if (d.id > valid) draw(d);
    if (waiting) send();
  }
  function draw(d){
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
    $('msg').textContent = NOTE;
  }
  function send(){
    if (!worker && !spawn()) return;
    const p = waiting; waiting = null;
    sentId = ++seq;
    try { worker.postMessage({ id: sentId, preview: true, p }); }
    catch (e) { console.error(e); stopWorker(); broken = true; }
  }
  // ドラッグ中の値で骨格を作る。前の依頼が終わるまでは最新の値だけを待たせる
  function request(over){
    if (broken) { $('msg').textContent = NONE; return; }
    if (!(mesh && mesh.visible)) $('msg').textContent = WAIT;
    waiting = { ...P, ...over };
    if (!sentId) send();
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
    if ([NOTE, WAIT, NONE].includes($('msg').textContent)) $('msg').textContent = '';
    showTree(true);
  }
  // 本番の木ができたあと、同じ値で骨格だけを作っておく（結果は使わない）。成長の結果が Worker に残るので、
  // 次にドラッグしたときの最初の表示が速くなる
  function warm(){
    if (broken || sentId || waiting) return;
    waiting = { ...P }; send(); valid = seq;
  }
  // スライダーの onDrag にそのまま渡せる形
  const drag = key => (v, changed) => v === null ? end(changed) : request({ [key]: v });
  return { request, end, clear, warm, drag, get shown(){ return !!(mesh && mesh.visible); } };
})();
