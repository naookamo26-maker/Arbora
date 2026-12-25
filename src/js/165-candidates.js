/* ---------- 候補から選ぶ（UI改善 段階4） ----------
   同じ樹種・樹齢・設定でシードだけを変えた候補を一覧で並べ、選んだ個体をそのまま今の木にする。
   候補は骨格（generate）と葉の位置だけを Worker で作り、最初の視点から見た小さな絵にする（枝のメッシュは作らない）。
   どの絵も同じ縮尺で描き、右下に人型（1.7m）の棒を添えるので、大きさも比べられる。
   絵は、先に全部を粗く（年ごとの形の履歴を省いて）出し、そのあと1枚ずつ仕上げる。仕上げた骨格は絵と一緒に受け取っておき、
   選んだときに本体（130 の rebuild）がそのまま使う。選んだ候補の仕上げがまだなら、それを先に作る。
   Worker は 131 の startMeshWorker で起動する（枝メッシュ・簡易表示とは別の Worker）。使えないときはこのスレッドで1つずつ作る。
   候補には造形の編集と手で決めた幹の傾きを引き継がず（011 の NO_EDITS）、樹種・樹齢・ほかのスライダーの値だけを同じにする。編集した木から開いたときは、その木の絵にだけ編集を残し、
   選び直すと編集ごと戻る（ほかの候補を選んだあとに編集した木も同じ）。
   選ぶと editHistory.changeSeed（145）でシードを変える。戻すで元のシードに戻せる。
   PC では画面の左に開いたままの窓にし（3Dビューはその右に縮める）、選んでも閉じない。いまのシードの絵に枠を付け、
   見比べながら選び直せる。シード以外の設定が変わったら、同じシードの並びで描き直す。
   スマホは同じ挙動で、3Dビューの上に横に並べる窓にする（3Dビューはその下に縮める）。 */
const candidates = (() => {
  const COUNT = () => isMobile() ? 6 : 8;   // いまの木を含めた数
  let box = null, grid = null, tiles = [], run = 0, phone = false, key = '', species = '', workers = [], starting = null, queue = [], busyN = 0, scale = null;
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
    if (j.run !== run || j.edits !== j.tile.drawn) return;   // 編集して描き直したら、前の依頼の結果は使わない
    const t = j.tile;
    if (d.last === 'later') {   // 粗い絵。仕上げは全部の粗い絵のあと（選ばれた候補だけは先）
      const fine = { ...j, id: ++jobId, rough: false, on: x };
      if (t.wait) queue.unshift(fine); else queue.push(fine);
    }
    if (d.last === 'done' || d.error) { t.tree = d.tree || null; t.settled = true; t.wait?.(); }
    if (!t.data) busyN--;
    if (d.error) { console.error(d.error); if (!t.data) t.note.textContent = '作れませんでした'; status(); return; }
    t.data = d; d.tree = null;
    j.tile.size.textContent = phone ? '高 ' + d.top.toFixed(1) + '・幅 ' + d.crown.toFixed(1) + ' m' : '高さ ' + d.top.toFixed(1) + ' m・幅 ' + d.crown.toFixed(1) + ' m';
    // 縮尺は全候補で共通。大きい候補が届いたら全部描き直す
    const s = fit();
    if (!scale || s !== scale) { scale = s; tiles.forEach(draw); } else draw(j.tile);
    status();
  }

  /* ---------- 選んだ候補の骨格を本体に渡す ----------
     いまの P が候補と同じ値なら、その候補の骨格を返す（仕上げの途中なら待つ）。使えなければ null（130 が自分で作る）。
     本体は骨格に値を書き足すので、控えは渡さずに写しを渡す */
  async function skeleton(){
    if (!box || box.hidden || keyOf() !== key) return null;
    const t = tiles.find(t => t.seed === P.seed), mine = run;
    if (!t || !workers.length || t.drawn !== treeProject.edits()) return null;
    if (!t.settled) {
      const k = queue.findIndex(j => j.tile === t);
      if (k > 0) queue.unshift(queue.splice(k, 1)[0]);
      const before = t.wait;
      await new Promise(r => { t.wait = () => { before?.(); r(); }; });
      t.wait = null;
    }
    if (mine !== run || !t.tree) return null;
    const tree = structuredClone(t.tree);
    if (tree.growth) growthFns(tree.growth);
    return tree;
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
    const canvas = K.el('canvas', { className: 'cand-pic' });
    const note = K.el('span', { className: 'cand-seed', textContent: 'シード ' + seed + (now ? '（開いたとき）' : '') });
    const size = K.el('span', { className: 'cand-size', textContent: '作成中…' });
    const b = K.el('button', { type: 'button', className: 'cand', title: 'この木にする' }, canvas, note, size);
    const t = { seed, now, edits, canvas, note, size, el: b, data: null };
    b.onclick = () => pick(t);
    return t;
  }
  function status(){
    box.querySelector('.cand-status').textContent = busyN > 0 ? '候補を作っています…（残り ' + busyN + '）' : tiles.every(t=>!t.data) ? '候補を作れませんでした。「別の候補」で再試行できます。' : '絵を押すとその木にします。戻す（↶）で元に戻せます';
  }
  // シード以外の設定（樹種・樹齢・形の値）。変わったら候補を描き直す。造形の編集と幹の傾きはその木だけのものなので含めない
  const keyOf = () => JSON.stringify({ ...P, ...JSON.parse(treeProject.NO_EDITS), seed: 0 });
  // いまのシードの絵に枠を付ける
  function mark(){ for (const t of tiles) t.el.classList.toggle('now', t.seed === P.seed); }
  // 作りかけの依頼を捨てる。骨格を待っている本体には、自分で作ってもらう
  function drop(){ run++; queue = []; for (const t of tiles) t.wait?.(); }
  function fill(keep){
    drop(); scale = null; busyN = 0; key = keyOf();
    grid.replaceChildren();
    let seeds = keep;
    if (!seeds) {
      const seen = new Set([P.seed]);
      seeds = [P.seed];
      while (seeds.length < COUNT()) { const s = 1 + Math.floor(Math.random() * 9998); if (!seen.has(s)) { seen.add(s); seeds.push(s); } }
    }
    const had = new Map(keep && species === P.species ? tiles.map(t => [t.seed, t.edits]) : []).set(P.seed, treeProject.edits());
    species = P.species;
    tiles = seeds.map((s, i) => tile(s, i === 0, had.get(s) ?? treeProject.NO_EDITS));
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
    box.hidden = true; drop();
    $('cands').classList.remove('on');
    document.documentElement.classList.remove('cands-open'); requestAnimationFrame(() => resize());
  }
  function pick(t){
    if (t.seed === P.seed) return;
    // 離れる木の編集を控える。絵を作ったあとに編集していたら、その木だけ描き直す
    const from = tiles.find(t => t.seed === P.seed);
    if (from) { from.edits = treeProject.edits(); if (from.edits !== from.drawn) { if (from.data) busyN++; from.data = null; request(from); status(); pump(); } }
    editHistory.changeSeed(t.seed, t.edits);
    mark();
  }
  // 木を作り直すたび（130 の schedule）。シードが変わったら枠を移し、ほかの設定が変わったら同じシードで描き直す
  function sync(){
    if (!box || box.hidden) return;
    mark();
    if (keyOf() !== key) fill(tiles.map(t => t.seed));
  }
  return { show, hide, sync, skeleton, get open(){ return !!box && !box.hidden; } };
})();
$('cands').onclick = () => candidates.open ? candidates.hide() : candidates.show();
$('cands').disabled = false;
