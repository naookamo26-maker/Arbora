/* ---------- 候補から選ぶ（UI改善 段階4） ----------
   同じ樹種・樹齢・設定でシードだけを変えた候補を一覧で並べ、選んだ個体をそのまま今の木にする。
   候補は骨格（generate）と葉の位置だけを Worker で作り、最初の視点から見た小さな絵にする（枝のメッシュは作らない）。
   どの絵も同じ縮尺で描き、右下に人型（1.7m）の棒を添えるので、大きさも比べられる。
   Worker は 131 の startMeshWorker で起動する（枝メッシュ・軽い表示とは別の Worker）。使えないときはこのスレッドで1つずつ作る。
   選ぶと editHistory.changeSeed（145）でシードを変える。戻すで元のシードに戻せる。 */
const candidates = (() => {
  const COUNT = () => isMobile() ? 6 : 8;   // いまの木を含めた数
  let box = null, grid = null, tiles = [], run = 0, workers = [], starting = null, queue = [], busyN = 0, scale = null;
  const blooming = () => P.species === 'サクラ' && P.blossom;
  let leafTriKey = '', leafTriVal = 0;
  function leafTri(){
    if (!P.leaves) return 0;
    const key = P.species + ':' + blooming();
    if (key !== leafTriKey) { leafTriKey = key; leafTriVal = speciesLeafGeo(SPECIES[P.species], P).attributes.position.count / 3; }
    return leafTriVal;
  }

  /* ---------- 骨格を作る ---------- */
  // 速いPCでは Worker を2つ使って並行して作る
  function startWorkers(){
    if (starting) return starting;
    const n = MESH_WORKER ? ((navigator.hardwareConcurrency || 2) >= 4 && !isMobile() ? 2 : 1) : 0;
    starting = Promise.all(Array.from({ length: n }, () => startMeshWorker())).then(ws => {
      workers = ws.filter(Boolean).map(w => ({ w, job: null }));
      for (const x of workers) {
        x.w.onmessage = e => { const d = e.data; if (!d.thumb || !x.job || d.id !== x.job.id) return; const j = x.job; x.job = null; done(j, d); pump(); };
        x.w.onerror = e => { e.preventDefault?.(); console.error('候補の Worker が止まりました', e.message); x.w.terminate(); workers = workers.filter(y => y !== x); if (x.job) queue.unshift(x.job); x.job = null; pump(); };
      }
      return workers;
    });
    return starting;
  }
  let jobId = 0, localTimer = 0;
  function pump(){
    queue = queue.filter(j => j.run === run);
    if (!queue.length) return;
    const free = workers.find(x => !x.job);
    if (free) {
      const j = queue.shift(); free.job = j;
      try { free.w.postMessage({ id: j.id, thumb: true, p: j.p, leafTri: j.leafTri }); }
      catch (e) { console.error(e); free.job = null; queue.unshift(j); workers = workers.filter(y => y !== free); }
      pump();
      return;
    }
    if (workers.length || localTimer) return;
    // Worker が使えないとき：このスレッドで1つずつ。1つ作るたびに画面を描かせる
    localTimer = requestAnimationFrame(() => setTimeout(() => {
      localTimer = 0;
      const j = queue.shift();
      if (!j || j.run !== run) { pump(); return; }
      const keep = { ...P };
      try { Object.assign(P, j.p); const Q = derive(P); done(j, thumbData(generate(Q), Q, j.leafTri)); }
      catch (e) { done(j, { error: String(e) }); }
      finally { Object.assign(P, keep); }
      pump();
    }, 0));
  }
  function request(tile){
    const j = { id: ++jobId, run, tile, p: { ...P, seed: tile.seed }, leafTri: leafTri() };
    queue.push(j);
  }
  function done(j, d){
    if (j.run !== run) return;
    busyN--;
    if (d.error) { console.error(d.error); j.tile.note.textContent = '作れませんでした'; return; }
    j.tile.data = d;
    j.tile.size.textContent = '高さ ' + d.top.toFixed(1) + ' m・幅 ' + d.crown.toFixed(1) + ' m';
    // 縮尺は全候補で共通。大きい候補が届いたら全部描き直す
    const s = fit();
    if (!scale || s !== scale) { scale = s; tiles.forEach(draw); } else draw(j.tile);
    status();
  }

  /* ---------- 描く ---------- */
  function fit(){
    let top = 1.7, half = 2;
    for (const t of tiles) if (t.data) { top = Math.max(top, t.data.top); half = Math.max(half, t.data.half); }
    return top * 1.08 + ':' + half * 1.08;
  }
  function draw(tile){
    const d = tile.data, c = tile.canvas;
    if (!d) return;
    const r = c.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    const W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d');
    const [top, half] = scale.split(':').map(Number);
    const pad = 6 * dpr, ground = H - pad * 1.6;
    const s = Math.min((W - pad * 2) / (half * 2), (ground - pad) / top);
    const X = x => W / 2 + x * s, Y = y => ground - y * s;
    // 空と地面
    const sky = g.createLinearGradient(0, 0, 0, ground);
    sky.addColorStop(0, '#b8d3ec'); sky.addColorStop(1, '#e3eef7');
    g.fillStyle = sky; g.fillRect(0, 0, W, ground);
    g.fillStyle = '#8fae6a'; g.fillRect(0, ground, W, H - ground);
    // 枝（細いものから描き、太い幹が上に来るように）
    const seg = d.seg, n = seg.length / 5, order = Array.from({ length: n }, (_, i) => i).sort((a, b) => seg[a * 5 + 4] - seg[b * 5 + 4]);
    g.strokeStyle = new THREE.Color(P.barkColor).multiplyScalar(0.9).getStyle(); g.lineCap = 'round';
    for (const i of order) {
      const o = i * 5, w = seg[o + 4] * 2 * s;
      if (w < 0.35 * dpr && i % 2) continue;   // 細かすぎる枝は半分だけ描く（葉に隠れるので見た目は変わらない）
      g.lineWidth = Math.max(0.5 * dpr, w);
      g.beginPath(); g.moveTo(X(seg[o]), Y(seg[o + 1])); g.lineTo(X(seg[o + 2]), Y(seg[o + 3])); g.stroke();
    }
    // 葉・花
    const L = d.leaves, ln = L.length / 2;
    if (ln) {
      const sz = Math.max(1.2 * dpr, P.leafSize * 1.6 * s), h = sz / 2;
      g.fillStyle = blooming() ? '#f1c2d2' : P.leafColor; g.globalAlpha = 0.55;
      for (let i = 0; i < ln; i++) g.fillRect(X(L[i * 2]) - h, Y(L[i * 2 + 1]) - h, sz, sz);
      g.globalAlpha = 1;
    }
    // 人型（1.7m）の棒：右下
    const px = W - pad * 1.5;
    g.strokeStyle = '#5b6b7a'; g.lineWidth = Math.max(1.5 * dpr, 0.34 * s);
    g.beginPath(); g.moveTo(px, ground); g.lineTo(px, Y(1.7)); g.stroke();
  }

  /* ---------- 画面 ---------- */
  function tile(seed, now){
    const canvas = K.el('canvas', { className: 'cand-pic' });
    const note = K.el('span', { className: 'cand-seed', textContent: now ? 'いまの木（シード ' + seed + '）' : 'シード ' + seed });
    const size = K.el('span', { className: 'cand-size', textContent: '作成中…' });
    const b = K.el('button', { type: 'button', className: 'cand' + (now ? ' now' : ''), title: now ? 'いまの木のまま閉じる' : 'この木にする' }, canvas, note, size);
    const t = { seed, now, canvas, note, size, el: b, data: null };
    b.onclick = () => pick(t);
    return t;
  }
  function status(){
    box.querySelector('.cand-status').textContent = busyN > 0 ? '候補を作っています…（残り ' + busyN + '）' : '絵を押すとその木にします。戻す（↶）で元に戻せます';
  }
  function fill(){
    run++; scale = null; queue = []; busyN = 0;
    grid.replaceChildren();
    const seen = new Set([P.seed]);
    const seeds = [P.seed];
    while (seeds.length < COUNT()) { const s = 1 + Math.floor(Math.random() * 9998); if (!seen.has(s)) { seen.add(s); seeds.push(s); } }
    tiles = seeds.map((s, i) => tile(s, i === 0));
    grid.append(...tiles.map(t => t.el));
    for (const t of tiles) { request(t); busyN++; }
    status();
    startWorkers().then(pump);
  }
  function build(){
    grid = K.el('div', { className: 'cand-grid' });
    const close = K.el('button', { type: 'button', className: 'icon', textContent: '×', title: '閉じる（Esc）', ariaLabel: '閉じる', onclick: () => hide() });
    const more = K.el('button', { type: 'button', textContent: '別の候補', title: 'シードを選び直して並べ直す', onclick: () => fill() });
    const head = K.el('div', { className: 'cand-head' },
      K.el('h2', { textContent: '候補から選ぶ' }), K.el('span', { className: 'cand-status' }), more, close);
    box = K.el('div', { className: 'cand-back', hidden: true, role: 'dialog', ariaLabel: '候補から選ぶ' },
      K.el('div', { className: 'cand-box' }, head, grid));
    box.addEventListener('click', e => { if (e.target === box) hide(); });
    document.body.append(box);
    addEventListener('keydown', e => { if (!box.hidden && e.key === 'Escape') { e.preventDefault(); hide(); } });
    addEventListener('resize', () => { if (!box.hidden) tiles.forEach(draw); });
  }
  function show(){
    if (!box) build();
    box.hidden = false;
    fill();
  }
  function hide(){
    if (!box) return;
    box.hidden = true; run++; queue = [];
  }
  async function pick(t){
    hide();
    if (!t.now) await editHistory.changeSeed(t.seed);
  }
  return { show, hide };
})();
$('cands').onclick = () => candidates.show();
$('cands').disabled = false;
