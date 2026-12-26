/* ---------- 画像を大きく見る ----------
   材質の画像を、木の表示に重ねて拡大して見る（中身は 142 が渡す）。引いて動かし、ホイールか2本指で拡大する。
   窓を開いたまま、一覧や設定欄で別の場所を選べば、画像だけが入れ替わる */
const pictureView = (() => {
  const LIMIT = 16;   // 画像の1画素を、画面の何画素まで大きくするか
  const title = K.el('h2'), pick = K.el('div', { className: 'pick', role: 'group' }), paper = K.el('div', { className: 'paper' }), info = K.el('p', { className: 'sub' }), rate = K.el('output');
  const shut = K.button(null, '', () => close(), { icon: 'x', title: '閉じる（Esc）', cls: '' });
  const box = K.el('section', { id: 'picture', hidden: true }, K.el('div', { className: 'head' }, title, pick, shut), paper,
    K.el('div', { className: 'foot' }, info, K.button(null, '', () => zoom(.5), { icon: 'minus', title: '小さくする', cls: 'soft' }), rate, K.button(null, '', () => zoom(2), { icon: 'plus', title: '大きくする', cls: 'soft' }), K.button(null, '全体', () => fit(), { title: '画像の全体を収める', cls: 'soft' }), K.button(null, '等倍', () => actual(), { title: '画像の1画素を、画面の1画素で見る', cls: 'soft' })));
  box.setAttribute('aria-label', '画像の拡大'); pick.setAttribute('aria-label', '画像の種類'); $('stage').append(box);
  let picture = null, at = { x: 0, y: 0, s: 1 }, whole = true, shown = '';   // at：画像の左上の位置と倍率、whole：全体を収めている
  const one = () => 1 / devicePixelRatio, least = () => Math.min(paper.clientWidth / picture.width, paper.clientHeight / picture.height) * .96;
  function place(){
    const w = picture.width * at.s, h = picture.height * at.s, W = paper.clientWidth, H = paper.clientHeight;
    // 画面より小さい向きは中央に置き、大きい向きは端から離れないようにする
    at.x = w < W ? (W - w) / 2 : Math.min(0, Math.max(W - w, at.x)); at.y = h < H ? (H - h) / 2 : Math.min(0, Math.max(H - h, at.y));
    picture.style.transform = `translate(${at.x}px,${at.y}px) scale(${at.s})`;
    picture.style.imageRendering = at.s > 3 * one() ? 'pixelated' : '';
    rate.textContent = Math.round(100 * at.s / one()) + '%';
  }
  function fit(){ whole = true; at.s = least(); place(); }
  // 画面の (x, y) に見えている所を動かさずに、k 倍する
  function zoom(k, x = paper.clientWidth / 2, y = paper.clientHeight / 2){
    const s = THREE.MathUtils.clamp(at.s * k, least(), LIMIT * one()); k = s / at.s; whole = s <= least() * 1.001;
    at = { x: x - (x - at.x) * k, y: y - (y - at.y) * k, s }; place();
  }
  const actual = (x, y) => zoom(one() / at.s, x, y);
  const spot = e => { const r = paper.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  paper.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.deltaMode ? .05 : .0016)), ...spot(e)); }, { passive: false });
  paper.addEventListener('dblclick', e => whole ? actual(...spot(e)) : fit());
  const fingers = new Map();
  paper.addEventListener('pointerdown', e => { if (e.button) return; paper.setPointerCapture(e.pointerId); fingers.set(e.pointerId, spot(e)); });
  paper.addEventListener('pointermove', e => {
    const old = fingers.get(e.pointerId); if (!old) return;
    const now = spot(e), other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
    if (other) { const gap = p => Math.hypot(p[0] - other[0], p[1] - other[1]); zoom(gap(now) / (gap(old) || 1), ...other); }
    else { at.x += now[0] - old[0]; at.y += now[1] - old[1]; place(); }
    fingers.set(e.pointerId, now);
  });
  for (const type of ['pointerup', 'pointercancel']) paper.addEventListener(type, e => fingers.delete(e.pointerId));
  new ResizeObserver(() => { if (picture && !box.hidden && paper.clientWidth) whole ? fit() : zoom(1); }).observe(paper);
  const key = e => { if (e.key === 'Escape' && !document.querySelector('.askback,dialog[open]')) { e.preventDefault(); close(); } };
  // list：[{ key, name, note, id, make }]。make は原寸の canvas を作る。id が同じ画像なら、作り直さず見ている所も保つ
  function show(name, list, now, onPick){
    const item = list.find(x => x.key === now) ?? list[0], first = box.hidden;
    if (!item) return close();
    title.textContent = name; info.textContent = item.note;
    pick.replaceChildren(...list.map(x => { const b = K.button(null, x.name, () => onPick(x.key), { cls: '' }); b.setAttribute('aria-pressed', String(x === item)); return b; }));
    box.hidden = false;
    if (first) { document.addEventListener('keydown', key); shut.focus(); }
    if (shown === item.id) return;
    // 同じ大きさの画像へ替えるときは、同じ所を見比べられるように位置を保つ
    const next = item.make(), keep = !first && picture?.width === next.width && picture.height === next.height;
    shown = item.id; picture = next; paper.replaceChildren(picture); keep ? place() : fit();
  }
  function close(){ if (box.hidden) return; box.hidden = true; shown = ''; picture = null; fingers.clear(); paper.replaceChildren(); document.removeEventListener('keydown', key); }
  return { show, close, get on(){ return !box.hidden; } };
})();
