/* ---------- 樹冠の輪郭スケッチ ----------
   正面（+z から見た図）に外形を描く。描いた領域を高さごとに左右の半幅へ直し、成長シミュレーションの「育ってよい範囲」にする */
const SK = (() => {
  const cv = $('skcv'), ctx = cv.getContext('2d'), CW = cv.width, CH = cv.height;
  const mask = document.createElement('canvas'); mask.width = CW; mask.height = CH; const mx = mask.getContext('2d');
  const ROWS = 64;
  let fr = null, erase = false, stroke = null;
  // 描きかけ（まだ「この輪郭で育てる」を押していない下絵）は、パネルを閉じても樹種ごとに残す
  const drafts = new Map();
  let owner = null, dirty = false;
  // 画面上の座標（px）と木の座標（m）の対応。幹は横方向の中央、地面は下端から少し上
  const frame = () => {
    let top = 1, half = 1;
    if (tree) for (let i = 0; i < tree.n; i++) { top = Math.max(top, tree.py[i]); half = Math.max(half, Math.abs(tree.px[i]), Math.abs(tree.pz[i])); }
    if (P.crown) { top = Math.max(top, crownTop(P.crown)); for (let i = 0; i < P.crown.n; i++) half = Math.max(half, P.crown.L[i], P.crown.R[i]); }
    let H = Math.max(6, top * 1.5), Wh = Math.max(H * CW / CH / 2, half * 1.45);
    H = Wh * 2 * CH / CW;
    const g0 = CH * 0.04;
    return { H, Wh, s: CW / (2 * Wh), g0, X: x => CW / 2 + x * CW / (2 * Wh), Y: y => CH - g0 - y * CW / (2 * Wh) };
  };
  const draw = () => {
    const ink = col('--ink'), acc = col('--accent');
    ctx.clearRect(0, 0, CW, CH);
    // 目盛り（5m ごと）
    ctx.strokeStyle = ink; ctx.globalAlpha = 0.08; ctx.lineWidth = 1;
    for (let y = 0; y < fr.H; y += 5) { ctx.beginPath(); ctx.moveTo(0, fr.Y(y)); ctx.lineTo(CW, fr.Y(y)); ctx.stroke(); }
    ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.moveTo(0, fr.Y(0)); ctx.lineTo(CW, fr.Y(0)); ctx.stroke();
    ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.moveTo(CW / 2, fr.Y(0)); ctx.lineTo(CW / 2, 0); ctx.stroke(); ctx.setLineDash([]);
    // 今の木（枝の点）
    if (tree) { ctx.fillStyle = ink; ctx.globalAlpha = 0.35; const st = Math.max(1, Math.floor(tree.n / 6000));
      for (let i = 0; i < tree.n; i += st) ctx.fillRect(fr.X(tree.px[i]) - 1, fr.Y(tree.py[i]) - 1, 2, 2); }
    // 描いた範囲
    ctx.globalAlpha = 0.3; ctx.drawImage(mask, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = ink; ctx.font = '20px system-ui'; ctx.globalAlpha = 0.5;
    for (let y = 5; y < fr.H; y += 5) ctx.fillText(y + 'm', 6, fr.Y(y) - 4);
    ctx.globalAlpha = 1;
    if (stroke && stroke.length > 1) {
      ctx.strokeStyle = erase ? '#c33' : acc; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(stroke[0][0], stroke[0][1]);
      for (const q of stroke) ctx.lineTo(q[0], q[1]); ctx.stroke();
    }
  };
  // CSS の色（light-dark() を含む）を、キャンバスで使える rgb() に直す
  const probe = document.createElement('span'); probe.style.display = 'none'; document.body.append(probe);
  const col = v => { probe.style.color = 'var(' + v + ')'; return getComputedStyle(probe).color || '#2a7'; };
  const tint = () => col('--accent');
  // 輪郭（m）を下絵の領域に描き戻す
  const fromCrown = C => {
    mx.clearRect(0, 0, CW, CH); mx.fillStyle = tint();
    for (let i = 0; i < C.n; i++) { if (C.L[i] + C.R[i] < 0.01) continue;
      const y0 = fr.Y(i / C.n * C.H), y1 = fr.Y((i + 1) / C.n * C.H);
      mx.fillRect(fr.X(-C.L[i]), Math.floor(y1), fr.X(C.R[i]) - fr.X(-C.L[i]), Math.ceil(y0 - y1) + 2); }
  };
  // 今の木の外形（枝先の広がり）を高さごとに取って下絵にする
  const traceNow = () => {
    if (!tree) return; const n = ROWS, top = Math.max(...tree.py), L = new Array(n).fill(0), R = new Array(n).fill(0), H = top * 1.04;
    for (let i = 0; i < tree.n; i++) { const b = Math.min(n - 1, Math.floor(tree.py[i] / H * n)); const r = Math.hypot(tree.px[i], tree.pz[i]) + 0.3;
      if (tree.px[i] >= 0) R[b] = Math.max(R[b], r); else L[b] = Math.max(L[b], r); }
    // 幹しかない高さ（樹冠の下）は空ける
    for (let i = 0; i < n; i++) { if (L[i] < 0.6 && R[i] < 0.6) { L[i] = R[i] = 0; } }
    for (let i = 0; i < n; i++) { if (!L[i] && R[i]) L[i] = R[i] * 0.8; if (!R[i] && L[i]) R[i] = L[i] * 0.8; }
    fromCrown({ n, H, L, R });
  };
  const toCrown = () => {
    const img = mx.getImageData(0, 0, CW, CH).data, n = ROWS, H = fr.H * 0.98, L = [], R = [];
    let any = false;
    for (let i = 0; i < n; i++) {
      const ya = Math.round(fr.Y((i + 1) / n * H)), yb = Math.round(fr.Y(i / n * H));
      let lo = Infinity, hi = -Infinity;
      for (let y = Math.max(0, ya); y < Math.min(CH, yb); y += 2) for (let x = 0; x < CW; x += 2) if (img[(y * CW + x) * 4 + 3] > 40) { if (x < lo) lo = x; if (x > hi) hi = x; }
      if (hi < lo) { L.push(0); R.push(0); continue; }
      any = true;
      const c = CW / 2; L.push(+Math.max(0, (c - lo) / fr.s).toFixed(2)); R.push(+Math.max(0, (hi - c) / fr.s).toFixed(2));
    }
    if (!any) return null;
    const C = { n, H: +H.toFixed(2), L, R, age: P.age };
    C.top = crownTop({ ...C, top: 0 });
    return C;
  };
  const pt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * CW / r.width, (e.clientY - r.top) * CH / r.height]; };
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); stroke = [pt(e)]; draw(); });
  cv.addEventListener('pointermove', e => { if (!stroke) return; stroke.push(pt(e)); draw(); });
  const end = () => {
    if (!stroke) return;
    if (stroke.length > 2) {
      mx.globalCompositeOperation = erase ? 'destination-out' : 'source-over'; mx.fillStyle = tint();
      mx.beginPath(); mx.moveTo(stroke[0][0], stroke[0][1]); for (const q of stroke) mx.lineTo(q[0], q[1]); mx.closePath(); mx.fill();
      mx.globalCompositeOperation = 'source-over';
      dirty = true;
    }
    stroke = null; draw();
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  const setMode = v => { erase = v; $('skdraw').setAttribute('aria-pressed', String(!v)); $('skerase').setAttribute('aria-pressed', String(v)); };
  $('skdraw').onclick = () => setMode(false); $('skerase').onclick = () => setMode(true);
  $('skclear').onclick = () => { mx.clearRect(0, 0, CW, CH); dirty = true; draw(); };
  $('sknow').onclick = () => { traceNow(); dirty = true; draw(); $('skmsg').textContent = '今の木の外形を下絵にしました。描き足したり消したりして整えてください'; };
  $('skapply').onclick = () => {
    const C = toCrown(); if (!C) { $('skmsg').textContent = 'まだ何も描かれていません'; return; }
    dirty = false; drafts.delete(owner);
    P.crown = C; P.useCrown = true; crownCtl.show(true); refresh(); schedule(true);
    $('skmsg').textContent = '輪郭に合わせて育て直しました（樹齢 ' + P.age + ' 年でこの大きさになるように合わせています）';
    setTimeout(() => { if (dirty || P.crown !== C || !$("sketch").classList.contains("on")) return; fr = frame(); fromCrown(P.crown); draw(); }, 400);
  };
  $('skoff').onclick = () => { P.useCrown = false; refresh(); schedule(true); $('skmsg').textContent = '輪郭を使わずに育てています。描いた輪郭は残っています'; };
  $('skclose').onclick = () => close();
  const isOpen = () => $('sketch').classList.contains('on');
  function fromTree(){ fr = frame(); mx.clearRect(0, 0, CW, CH); if (P.crown) fromCrown(P.crown); draw(); }
  function open(){
    if (isOpen()) return;
    TC.close();
    owner = P.species;
    const d = drafts.get(owner);
    dirty = !!d;
    if (d) { fr = d.fr; mx.clearRect(0, 0, CW, CH); mx.drawImage(d.mask, 0, 0); draw(); } else fromTree();
    $('sketch').classList.add('on');
    $('skmsg').textContent = d ? '描きかけの続きです。「この輪郭で育てる」で木に反映します' : '';
  }
  function close(){
    if (!isOpen()) return;
    $('sketch').classList.remove('on');
    stroke = null;
    if (!dirty) { drafts.delete(owner); return; }
    const copy = document.createElement('canvas'); copy.width = CW; copy.height = CH;
    copy.getContext('2d').drawImage(mask, 0, 0);
    drafts.set(owner, { fr, mask: copy });
    $('msg').textContent = '描きかけの輪郭を残しました。「輪郭を描く」で続きから描けます';
  }
  // 描きかけを捨てる（樹種を省くとすべて）
  function discard(species){
    if (species === undefined) drafts.clear(); else drafts.delete(species);
    if (species === undefined || species === owner) dirty = false;
  }
  // 戻す・やり直すのあと：描きかけでなければ、反映済みの輪郭を描き直す
  function synced(){ if (isOpen() && !dirty) fromTree(); }
  return { open, close, discard, synced };
})();

