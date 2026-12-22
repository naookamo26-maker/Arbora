/* ---------- 枝のメッシュを別スレッド（Worker）で作る ----------
   buildBranches と woodRenderUV は時間がかかる（サクラ50年で約8秒）。この間も画面が止まらないように Worker で作る。
   MESH_WORKER は build.py が埋め込む Worker のソース（src/worker/mesh.js）。本体（three に CDN の URL）では、
   モジュール Worker で import する → だめなら埋め込んだ three.js（gzip）を展開して通常の Worker に入れる、の順に試す
   （スマホの Claude アプリ内では、Worker の import も fetch も CDN に届かないため）。オフライン版は埋め込み済み。
   どれも動かない環境や、src を直接読む検査のときは、これまでどおりこのスレッドで作る。
   結果は同じ（同じ骨格と P から、同じコードで作る）。 */
const MESH_WORKER = null; // build:mesh-worker
const BUILD_CANCELLED = new Error('生成を中止しました');
// Worker の起動方法と、うまくいったか（統計の「別スレッド」の行に出す）
const meshWorkerInfo = { status: MESH_WORKER ? '準備中' : '使わない（このスレッドで作る）' };
const startMeshWorker = (() => {
  let way = 0;
  const made = [];
  // three.module.js の末尾の export{...} を、通常のスクリプトで使える THREE オブジェクトにする
  function classic(code){
    const m = code.match(/export\s*\{([^}]*)\}\s*;?\s*$/);
    if (!m) throw new Error('three.js の形式が想定と違う');
    const pairs = m[1].split(',').map(x => x.trim()).filter(Boolean).map(x => { const [l, pub] = x.split(/\s+as\s+/); return JSON.stringify(pub ?? l) + ':' + l; });
    return 'const THREE = (()=>{' + code.slice(0, m.index) + '\nreturn {' + pairs.join(',') + '};})();\n';
  }
  function ways(){
    const W = MESH_WORKER;
    if (!W) return [];
    if (!W.three) return [['埋め込み', async () => ({ src: W.src })]];
    return [
      ['モジュール', async () => ({ src: `import * as THREE from '${W.three}';\n` + W.src, module: true })],
      ['通常', async () => {
        // 埋め込んだ three.js（gzip＋base64）を展開する。なければ CDN から取る
        if (W.packed) {
          const bytes = Uint8Array.from(atob(W.packed), c => c.charCodeAt(0));
          const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
          return { src: classic(text) + W.src };
        }
        const r = await fetch(W.three); if (!r.ok) throw new Error('three.js を取得できない ' + r.status);
        return { src: classic(await r.text()) + W.src };
      }],
    ];
  }
  // 起動して、Worker から「準備できた」の合図が来たら渡す
  // 一度動いた方法は、2回目以降の起動を長めに待つ（生成中や簡易表示の計算中は、スマホだと起動に7秒以上かかることがある。
  // ここで諦めると、以後ずっとこのスレッドで作ることになる）
  let worked = -1;
  function launch({ src, module }, wait = 7000){
    return new Promise((resolve, reject) => {
      let w;
      try { w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript;charset=utf-8' })), module ? { type: 'module' } : undefined); }
      catch (e) { reject(e); return; }
      const timer = setTimeout(() => { w.terminate(); reject(new Error('起動の合図がない')); }, wait);
      w.onmessage = e => { if (e.data && e.data.ready) { clearTimeout(timer); w.onmessage = w.onerror = null; resolve(w); } };
      w.onerror = e => { e.preventDefault?.(); clearTimeout(timer); w.terminate(); reject(new Error(e.message || '読み込みエラー')); };
    });
  }
  return async () => {
    const list = ways(), notes = [];
    for (let i = way; i < list.length; i++) {
      try {
        made[i] ||= await list[i][1]();
        const w = await launch(made[i], i === worked ? 30000 : 7000);
        way = worked = i; meshWorkerInfo.status = list[i][0] + ' Worker で動作';
        return w;
      } catch (e) {
        console.warn('Worker（' + list[i][0] + '）が使えません', e);
        notes.push(list[i][0] + '：' + (e && e.message || e)); way = i + 1;
      }
    }
    if (notes.length) meshWorkerInfo.status = '使えません（' + notes.join('／') + '）';
    return null;
  };
})();
const meshBuilder = (() => {
  let worker = null, failed = !MESH_WORKER, seq = 0, job = null;
  // このスレッドで作る。骨格の表示を先に描かせてから始める
  const runLocal = j => requestAnimationFrame(() => setTimeout(() => { try { j.resolve(j.local()); } catch (e) { j.reject(e); } }, 0));
  function fail(){
    failed = true;
    meshWorkerInfo.status = '途中で止まりました（このスレッドで作ります）';
    if (worker) { worker.terminate(); worker = null; }
    // 送ってあった依頼は、このスレッドで作り直す
    if (job) { const j = job; job = null; runLocal(j); }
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
    if (!job || d.id !== job.id) return;
    const j = job; job = null;
    if (d.error && !j.t) { j.reject(new Error(d.error)); return; }   // 苔だけの失敗。木は苔なしで完成させる
    if (d.error) { console.error(d.error); job = j; fail(); return; }
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(d.geo.attrs)) g.setAttribute(k, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
    if (d.geo.index) g.setIndex(new THREE.BufferAttribute(d.geo.index, 1));
    for (const gr of d.geo.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
    g.userData = d.geo.userData;
    if (d.tree) Object.assign(j.t, revive(d.tree));
    j.resolve(g);
  }
  async function ensureWorker(){
    if (worker || failed) return worker;
    const w = await startMeshWorker();
    if (!w) { failed = true; return null; }
    if (worker) { w.terminate(); return worker; }   // 並行して起動したほうを使う
    worker = w;
    w.onmessage = received;
    w.onerror = e => { e.preventDefault?.(); fail(); };
    return w;
  }
  // 作りかけの依頼を捨てる。Worker は止めて、次の依頼で起動し直す
  function cancel(){
    if (!job) return;
    const j = job; job = null;
    if (worker) { worker.terminate(); worker = null; }
    j.reject(BUILD_CANCELLED);
  }
  // keep：続けて苔を作るので、Worker に枝のメッシュを控えさせる
  let kept = null;
  function build(t, Q, keep = false){
    cancel();
    kept = null;
    return new Promise((resolve, reject) => {
      const j = job = { id: ++seq, t, local: () => woodMaterialGeometry(t, Q), resolve: g => { kept = { id: j.id, wood: g }; resolve(g); }, reject };
      ensureWorker().then(w => {
        if (job !== j) return;   // 待っている間に中止・次の生成
        if (!w) { job = null; runLocal(j); return; }
        const send = { ...t };
        delete send.rig;   // 関数を含むので送らない（Worker で作り直す）
        try { w.postMessage({ id: j.id, tree: send, p: P, keep }); }
        catch (e) { console.error(e); fail(); }
      });
    });
  }
  // build で作った枝のメッシュ wood に付く苔（125）。args は buildOpaqueMoss の2つ目以降の引数
  function moss(wood, ...args){
    return new Promise((resolve, reject) => {
      const j = job = { id: ++seq, local: () => buildOpaqueMoss(wood, ...args), resolve, reject };
      if (!worker || kept?.wood !== wood) { job = null; runLocal(j); return; }
      try { worker.postMessage({ id: j.id, of: kept.id, moss: args }); }
      catch (e) { console.error(e); fail(); }
    });
  }
  return { build, moss, cancel, get inWorker(){ return !failed; } };
})();
