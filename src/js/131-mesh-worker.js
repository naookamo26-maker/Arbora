/* ---------- 枝のメッシュを別スレッド（Worker）で作る ----------
   buildBranches と woodRenderUV は時間がかかる（サクラ50年で約8秒）。この間も画面が止まらないように Worker で作る。
   MESH_WORKER は build.py が埋め込む Worker のソース（src/worker/mesh.js）。src を直接読む検査のときや、
   Worker が使えない環境（埋め込み表示で止められた場合など）では、これまでどおりこのスレッドで作る。
   結果は同じ（同じ骨格と P から、同じコードで作る）。 */
const MESH_WORKER = null; // build:mesh-worker
const BUILD_CANCELLED = new Error('生成を中止しました');
const meshBuilder = (() => {
  let worker = null, ready = false, failed = !MESH_WORKER, seq = 0, job = null, readyTimer = 0;
  const local = (t, Q) => woodRenderUV(buildBranches(t, Q));
  function fail(){
    failed = true;
    clearTimeout(readyTimer);
    if (worker) { worker.terminate(); worker = null; }
    // 送ってあった依頼は、このスレッドで作り直す
    if (job) { const j = job; job = null; try { j.resolve(local(j.t, j.Q)); } catch (e) { j.reject(e); } }
  }
  // Worker では Vector3 が {x,y,z} になって届くので、使う側（主根の編集など）のために戻す
  const vec = o => o && typeof o === 'object' && 'x' in o && 'y' in o && 'z' in o && Object.keys(o).length === 3 ? new THREE.Vector3(o.x, o.y, o.z) : o;
  function revive(r){
    for (const root of r.mainRoots || []) for (const k of Object.keys(root)) if (Array.isArray(root[k])) root[k] = root[k].map(vec);
    for (const c of r.rootContacts || []) for (const k of Object.keys(c)) c[k] = vec(c[k]);
    return r;
  }
  function received(e){
    const d = e.data;
    if (d.ready) { ready = true; clearTimeout(readyTimer); return; }
    if (!job || d.id !== job.id) return;
    const j = job; job = null;
    if (d.error) { console.error(d.error); job = j; fail(); return; }
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(d.geo.attrs)) g.setAttribute(k, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
    if (d.geo.index) g.setIndex(new THREE.BufferAttribute(d.geo.index, 1));
    for (const gr of d.geo.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
    g.userData = d.geo.userData;
    Object.assign(j.t, revive(d.tree));
    j.resolve(g);
  }
  function spawn(){
    try {
      const url = URL.createObjectURL(new Blob([MESH_WORKER.src], { type: 'text/javascript;charset=utf-8' }));
      worker = new Worker(url, MESH_WORKER.module ? { type: 'module' } : undefined);
      worker.onmessage = received;
      worker.onerror = e => { e.preventDefault?.(); fail(); };
      ready = false;
      // 起動の合図が来なければ（埋め込み表示で黙って止められた場合など）、このスレッドで作る
      readyTimer = setTimeout(() => { if (!ready) { console.warn('枝メッシュの Worker が起動しません'); fail(); } }, 8000);
      return true;
    } catch (e) { fail(); return false; }
  }
  // 作りかけの依頼を捨てる。Worker は止めて、次の依頼で起動し直す
  function cancel(){
    if (!job) return;
    const j = job; job = null;
    if (worker) { worker.terminate(); worker = null; clearTimeout(readyTimer); }
    j.reject(BUILD_CANCELLED);
  }
  function build(t, Q){
    cancel();
    if (failed || (!worker && !spawn())) return Promise.resolve().then(() => local(t, Q));
    return new Promise((resolve, reject) => {
      const send = { ...t };
      delete send.rig;   // 関数を含むので送らない（Worker で作り直す）
      job = { id: ++seq, t, Q, resolve, reject };
      try { worker.postMessage({ id: job.id, tree: send, p: P }); }
      catch (e) { console.error(e); fail(); }
    });
  }
  return { build, cancel, get inWorker(){ return !failed; } };
})();
