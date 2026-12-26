/* ---------- 候補から選ぶ ----------
   同じ樹種・樹齢・設定でシードだけを変えた候補を一覧で並べ、選んだ個体をそのまま今の木にする。
   候補は骨格（generate）と葉の位置だけを Worker で作り、最初の視点から見た小さな絵にする（枝のメッシュは作らない）。
   どの絵も同じ縮尺で描き、右下に人型（1.7m）の棒を添えるので、大きさも比べられる。
   絵は、先に全部を粗く（年ごとの形の履歴を省いて）出し、そのあと1枚ずつ仕上げる。仕上げた骨格は絵と一緒に受け取っておき、
   選んだときに本体（130 の rebuild）がそのまま使う。選んだ候補の仕上げがまだなら、それを先に作る。
   Worker は 131 の startMeshWorker で起動する（枝メッシュ・簡易表示とは別の Worker）。使えないときはこのスレッドで1つずつ作る。
   候補には造形の編集と手で決めた幹の傾きを引き継がず（011 の NO_EDITS）、樹種・樹齢・ほかのスライダーの値だけを同じにする。編集した木から開いたときは、その木の絵にだけ編集を残す。
   選ぶと editHistory.changeSeed（145）でシードを変える。戻すで元のシードに戻せる。
   絵を押すと選び、「シード n を使う」で今の木にして窓を閉じる。選んだ候補の仕上げだけは、窓を閉じた後も続ける。 */
const candidates = (() => {
  const COUNT = () => isMobile() ? 6 : 8;   // いまの木を含めた数
  let close = null, grid = null, note = null, use = null, tiles = [], chosen = null, taken = null, run = 0, key = '', workers = [], starting = null, queue = [], busyN = 0, scale = null;
  const blooming = () => P.species === 'サクラ' && P.blossom;

  /* ---------- 骨格を作る ---------- */
  // コアに余裕があれば Worker を2つ使って並行して作る。スマホは画面と本体の生成のためにコアを多めに残す
  function startWorkers(){
    if (starting) return starting;
    const n = MESH_WORKER ? ((navigator.hardwareConcurrency || 2) >= (isMobile() ? 6 : 4) ? 2 : 1) : 0;
    starting = Promise.all(Array.from({ length: n }, () => startMeshWorker())).then(ws => {
      workers = ws.filter(Boolean).map(w => ({ w, job: null }));
      for (const x of workers) {
        x.w.onmessage = e => { const d = e.data; if (!d.thumb || !x.job || d.id !== x.job.id) return; const j = x.job; if (d.last !== 'soon') x.job = null; done(j, d, x); pump(); };
        x.w.onerror = e => { e.preventDefault?.(); console.error('候補の Worker が止まりました', e.message); x.w.terminate(); workers = workers.filter(y => y !== x); for (const j of queue) if (j.on === x) j.on = null; if (x.job) queue.unshift(x.job); x.job = null; pump(); };
      }
      return workers;
    });
    return starting;
  }
  let jobId = 0, localTimer = 0;
  function pump(){
    queue = queue.filter(j => j.run === run);
    if (!queue.length) return;
    // 空いている Worker に渡す。仕上げは、粗い絵を作った Worker（成長の結果が残っている）でだけ作る
    for (const x of [...workers]) {
      if (x.job) continue;
      const k = queue.findIndex(j => !j.on || j.on === x);
      if (k < 0) continue;
      const j = x.job = queue.splice(k, 1)[0];
      try { x.w.postMessage({ id: j.id, thumb: true, p: j.p, leaf: j.leaf, run: j.run, rough: j.rough, grown: grownStore.get(j.p.grown) }); }
      catch (e) { console.error(e); x.job = null; workers = workers.filter(y => y !== x); for (const q of queue) if (q.on === x) q.on = null; queue.unshift(j); pump(); return; }
    }
    if (workers.length || localTimer) return;
    // Worker が使えないとき：このスレッドで1つずつ。1つ作るたびに画面を描かせる
    localTimer = requestAnimationFrame(() => setTimeout(() => {
      localTimer = 0;
      const j = queue.shift();
      if (!j || j.run !== run) { pump(); return; }
      const keep = { ...P };
      try { Object.assign(P, j.p); const Q = derive(P), t = generate(Q); done(j, { ...thumbData(t, Q, j.leaf), last: 'done', tree: t }); }
      catch (e) { done(j, { error: String(e) }); }
      finally { Object.assign(P, keep); }
      pump();
    }, 0));
  }
  function request(tile){
    tile.drawn = tile.edits; tile.tree = null; tile.settled = false;
    queue.push({ id: ++jobId, run, tile, edits: tile.edits, p: { ...P, ...JSON.parse(tile.edits), seed: tile.seed }, leaf: P.leaves, rough: tile.edits === treeProject.NO_EDITS });   // 編集は年ごとの履歴がないと形がずれるので、編集した木は粗い絵を飛ばす
  }
  function done(j, d, x){
    if (j.run !== run || !tiles.includes(j.tile)) return;
    const t = j.tile;
    if (d.last === 'later') {   // 粗い絵。仕上げは全部の粗い絵のあと（選ばれた候補だけは先）
      const fine = { ...j, id: ++jobId, rough: false, on: x };
      if (t.wait) queue.unshift(fine); else queue.push(fine);
    }
    if (d.last === 'done' || d.error) { t.tree = d.tree || null; t.settled = true; t.wait?.(); }
    if (!t.data) busyN--;
    if (d.error) { console.error(d.error); if (!t.data) t.size.textContent = '作れませんでした'; status(); return; }
    t.data = d; d.tree = null;
    t.size.textContent = '高さ ' + d.top.toFixed(1) + ' m　幅 ' + d.crown.toFixed(1) + ' m';
    if (!close) return;
    // 縮尺は全候補で共通。大きい候補が届いたら全部描き直す
    const s = fit();
    if (!scale || s !== scale) { scale = s; tiles.forEach(draw); } else draw(j.tile);
    status();
  }

  /* ---------- 選んだ候補の骨格を本体に渡す ----------
     いまの P が候補と同じ値なら、その候補の骨格を返す（仕上げの途中なら待つ）。使えなければ null（130 が自分で作る）。
     本体は骨格に値を書き足すので、控えは渡さずに写しを渡す */
  async function skeleton(){
    const t = taken, mine = run;
    if (!t || close) return null;
    taken = null;
    try {
      if (t.seed !== P.seed || !workers.length || keyOf() !== key || t.drawn !== treeProject.edits()) return null;
      if (!t.settled) await new Promise(r => { t.wait = r; });
      if (mine !== run || !t.tree) return null;
      const tree = structuredClone(t.tree);
      if (tree.growth) growthFns(tree.growth);
      return tree;
    } finally { if (mine === run) drop(); }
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
    g.fillStyle = '#cbc8bf'; g.fillRect(0, 0, W, H);   // 石膏色の地に、床の線だけを引く
    g.fillStyle = '#b3afa4'; g.fillRect(0, ground, W, H - ground);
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
      const sz = Math.max(1.2 * dpr, 0.24 * s), h = sz / 2;
      g.fillStyle = blooming() ? '#f1c2d2' : leafTone().getStyle(); g.globalAlpha = 0.55;
      for (let i = 0; i < ln; i++) g.fillRect(X(L[i * 2]) - h, Y(L[i * 2 + 1]) - h, sz, sz);
      g.globalAlpha = 1;
    }
    // 人型（1.7m）の棒：右下
    const px = W - pad * 1.5;
    g.strokeStyle = '#5b6b7a'; g.lineWidth = Math.max(1.5 * dpr, 0.34 * s);
    g.beginPath(); g.moveTo(px, ground); g.lineTo(px, Y(1.7)); g.stroke();
  }

  /* ---------- 画面 ---------- */
  function tile(seed, now, edits){
    const canvas = K.el('canvas'), size = K.el('small', { textContent: '作成中…' });
    const el = K.el('button', { type: 'button' }, canvas, K.el('span', {}, K.el('b', { textContent: 'シード ' + seed + (now ? '（いま）' : '') }), size));
    const t = { seed, edits, canvas, size, el, data: null };
    el.onclick = () => { chosen = t; mark(); };
    return t;
  }
  function status(){
    if (!close) return;
    note.textContent = busyN > 0 ? '候補を作っています…（残り ' + busyN + '）' : tiles.every(t => !t.data) ? '候補を作れませんでした。「別の候補」で、もう一度試せます。' :
      treeProject.edited() ? '木を替えると、いまの造形の編集は外れます。「戻す」で戻れます。' : '';
  }
  // シード以外の設定（樹種・樹齢・形の値）。造形の編集と幹の傾きはその木だけのものなので含めない
  const keyOf = () => JSON.stringify({ ...P, ...JSON.parse(treeProject.NO_EDITS), seed: 0 });
  function mark(){
    for (const t of tiles) t.el.setAttribute('aria-pressed', String(t === chosen));
    use.textContent = 'シード ' + chosen.seed + ' を使う'; use.disabled = chosen.seed === P.seed;
  }
  // 作りかけの依頼を捨てる。骨格を待っている本体には、自分で作ってもらう
  function drop(){ run++; queue = []; for (const t of tiles) t.wait?.(); tiles = []; chosen = taken = null; }
  function fill(){
    drop(); scale = null; key = keyOf();
    const seeds = new Set([P.seed]);
    while (seeds.size < COUNT()) seeds.add(1 + Math.floor(Math.random() * 9998));
    tiles = [...seeds].map((s, i) => tile(s, !i, i ? treeProject.NO_EDITS : treeProject.edits()));
    chosen = tiles[0]; busyN = tiles.length; mark();
    grid.replaceChildren(...tiles.map(t => t.el));
    tiles.forEach(request);
    status();
    startWorkers().then(pump);
  }
  const redraw = () => { if (scale) tiles.forEach(draw); };
  function show(){
    if (close) return;
    grid = K.el('div', { className: 'cands' }); note = K.el('p', { className: 'sub', role: 'status' });
    use = K.el('button', { type: 'button', className: 'main', onclick: adopt });
    close = K.sheet(P.species + 'の候補（' + P.age + '年）', () => K.el('div', { className: 'stack' }, grid,
      K.el('div', { className: 'end' }, note, K.button(null, '別の候補', fill, { icon: 'dice', title: 'シードを選び直して並べ直す', cls: 'soft' }), use)), { big: true, onClose });
    addEventListener('resize', redraw);
    fill();
  }
  function onClose(){ close = null; removeEventListener('resize', redraw); if (!taken) drop(); }
  // 選んだ候補を今の木にする。ほかの候補の仕上げはやめる
  function adopt(){
    const t = taken = chosen;
    queue = queue.filter(j => j.tile === t); tiles = [t];
    close(); pump();
    editHistory.changeSeed(t.seed, t.edits);
  }
  return { show, hide: () => close?.(), skeleton, get open(){ return !!close; } };
})();
$('cands').onclick = () => candidates.show();
