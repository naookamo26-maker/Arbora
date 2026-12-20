/* ---------- 候補から選ぶ（UI改善 段階4） ----------
   同じ樹種・樹齢・設定でシードだけを変えた候補を一覧で並べ、選んだ個体をそのまま今の木にする。
   候補は骨格（generate）と葉の位置だけを Worker で作り、最初の視点から見た小さな絵にする（枝のメッシュは作らない）。
   どの絵も同じ縮尺で描き、右下に人型（1.7m）の棒を添えるので、大きさも比べられる。
   Worker は 131 の startMeshWorker で起動する（枝メッシュ・簡易表示とは別の Worker）。使えないときはこのスレッドで1つずつ作る。
   選ぶと editHistory.changeSeed（145）でシードを変える。戻すで元のシードに戻せる。
   PC では画面の左に開いたままの窓にし（3Dビューはその右に縮める）、選んでも閉じない。いまのシードの絵に枠を付け、
   見比べながら選び直せる。シード以外の設定が変わったら、同じシードの並びで描き直す。
   スマホは同じ挙動で、3Dビューの上に横に並べる窓にする（3Dビューはその下に縮める）。 */
const candidates = (() => {
  const COUNT = () => isMobile() ? 6 : 8;   // いまの木を含めた数
  let box = null, grid = null, tiles = [], run = 0, phone = false, key = '', workers = [], starting = null, queue = [], busyN = 0, scale = null;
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
    if (d.error) { console.error(d.error); j.tile.note.textContent = '作れませんでした'; status(); return; }
    j.tile.data = d;
    j.tile.size.textContent = phone ? '高 ' + d.top.toFixed(1) + '・幅 ' + d.crown.toFixed(1) + ' m' : '高さ ' + d.top.toFixed(1) + ' m・幅 ' + d.crown.toFixed(1) + ' m';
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
    const note = K.el('span', { className: 'cand-seed', textContent: 'シード ' + seed + (now ? '（開いたとき）' : '') });
    const size = K.el('span', { className: 'cand-size', textContent: '作成中…' });
    const b = K.el('button', { type: 'button', className: 'cand', title: 'この木にする' }, canvas, note, size);
    const t = { seed, now, canvas, note, size, el: b, data: null };
    b.onclick = () => pick(t);
    return t;
  }
  function status(){
    box.querySelector('.cand-status').textContent = busyN > 0 ? '候補を作っています…（残り ' + busyN + '）' : tiles.every(t=>!t.data) ? '候補を作れませんでした。「別の候補」で再試行できます。' : '絵を押すとその木にします。戻す（↶）で元に戻せます';
  }
  // シード以外の設定（樹種・樹齢・形の値・編集）。変わったら候補を描き直す
  const keyOf = () => JSON.stringify({ ...P, seed: 0 });
  // いまのシードの絵に枠を付ける
  function mark(){ for (const t of tiles) t.el.classList.toggle('now', t.seed === P.seed); }
  function fill(keep){
    run++; scale = null; queue = []; busyN = 0; key = keyOf();
    grid.replaceChildren();
    let seeds = keep;
    if (!seeds) {
      const seen = new Set([P.seed]);
      seeds = [P.seed];
      while (seeds.length < COUNT()) { const s = 1 + Math.floor(Math.random() * 9998); if (!seen.has(s)) { seen.add(s); seeds.push(s); } }
    }
    tiles = seeds.map((s, i) => tile(s, i === 0));
    mark();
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
    document.body.append(box);
    addEventListener('keydown', e => {
      if (box.hidden || e.key !== 'Escape' || e.target.closest?.('input,select,textarea')) return;
      e.preventDefault(); hide();
    });
    addEventListener('resize', () => {
      if (box.hidden) return;
      if (phone !== isMobile()) { hide(); return; }   // PC とスマホの表示が入れ替わったら閉じる
      tiles.forEach(draw);
    });
  }
  function show(){
    if (!box) build();
    phone = isMobile();
    box.classList.toggle('side', !phone);
    box.classList.toggle('top', phone);
    document.documentElement.classList.add('cands-open');
    box.hidden = false;
    $('cands').classList.add('on');
    fill();
    requestAnimationFrame(() => resize());   // 3Dビューの大きさが変わる（180）
  }
  function hide(){
    if (!box || box.hidden) return;
    box.hidden = true; run++; queue = [];
    $('cands').classList.remove('on');
    document.documentElement.classList.remove('cands-open'); requestAnimationFrame(() => resize());
  }
  async function pick(t){
    if (t.seed !== P.seed) await editHistory.changeSeed(t.seed);
    mark();
  }
  // 木を作り直すたび（130 の schedule）。シードが変わったら枠を移し、ほかの設定が変わったら同じシードで描き直す
  function sync(){
    if (!box || box.hidden) return;
    mark();
    if (keyOf() !== key) fill(tiles.map(t => t.seed));
  }
  return { show, hide, sync, get open(){ return !!box && !box.hidden; } };
})();
$('cands').onclick = () => candidates.open ? candidates.hide() : candidates.show();
$('cands').disabled = false;
