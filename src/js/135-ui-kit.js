/* ---------- パラメータ欄の部品 ----------
   スライダー・切替・選択・ボタン・折り畳みの小さな部品。ボタンのほかは、どれも { el, update, show } を返す。
   スライダーは、つまみを離したとき（または数値を確定したとき）に1回だけ onChange を呼ぶ。
   onDrag があれば、つまみを動かしている間は onDrag(値) を、離したときは onDrag(null, 値が変わったか) を呼ぶ。
   auto があれば、値が null の間は「自動」と出し、auto() の値を見せる。動かすと固定、↺ で自動に戻る。
   標準値 def() と違う値になった項目は印を付け、項目ごとに標準へ戻せる。 */
const UIKit = (() => {
  // 線の絵（24×24、線は文字の色）
  const ICONS = {
    logo: 'M12 22V11M12 13C12 6 15 3 21 3C21 10 18 13 12 13ZM12 17C12 12 9 9 3 9C3 14 6 17 12 17Z', undo: 'M8 5L4 9L8 13M4 9H14A5 5 0 0 1 14 19H9', redo: 'M16 5L20 9L16 13M20 9H10A5 5 0 0 0 10 19H15',
    log: 'M4 12A8 8 0 1 0 7 5.8M4 4V8H8M12 8V12L15 14', open: 'M3 19V5H9L11 8H20V11M3 19L6 11H22L19 19Z', save: 'M12 4V15M8 11L12 15L16 11M4 19H20', out: 'M12 15V4M8 8L12 4L16 8M5 12V20H19V12',
    cands: 'M4 4H10V10H4ZM14 4H20V10H14ZM4 14H10V20H4ZM14 14H20V20H14Z', help: 'M9.5 9A2.6 2.6 0 1 1 12 12.5V14M12 17.4V17.5M21 12A9 9 0 1 1 3 12A9 9 0 0 1 21 12Z', menu: 'M5 12V12.01M12 12V12.01M19 12V12.01',
    x: 'M6 6L18 18M18 6L6 18', down: 'M7 10L12 15L17 10', tree: 'M12 21V13M12 3L18 11H15L19 16H5L9 11H6Z', shape: 'M5 20C5 12 9 9 12 9S18 7 19 4M5 20V20.01M12 9V9.01M19 4V4.01', trunk: 'M10 3C10 10 9 15 6 21M14 3C14 10 15 15 18 21M4 21H20',
    limb: 'M7 21C7 13 11 10 19 4M10 12L5 7', crown: 'M7 17A4 4 0 0 1 6 9A6 6 0 0 1 17.5 8A4.5 4.5 0 0 1 17 17ZM12 17V21', root: 'M3 8H21M10.5 3V8C10.5 13 8 15 4 17M13.5 3V8C13.5 13 16 15 20 17M12 8V21',
    mat: 'M12 3L20 7.5V16.5L12 21L4 16.5V7.5ZM4 7.5L12 12L20 7.5M12 12V21', sun: 'M12 3V5M12 19V21M3 12H5M19 12H21M5.6 5.6L7 7M17 17L18.4 18.4M5.6 18.4L7 17M17 7L18.4 5.6M16 12A4 4 0 1 1 8 12A4 4 0 0 1 16 12Z',
    lod: 'M3 20L8 8L13 20ZM13 20L16 13L19 20ZM19.5 20L21 16.5L22.5 20Z', leaf: 'M5 19C4 10 10 4 20 4C20 14 14 20 5 19ZM5 19L13 11', star: 'M12 3L14 10L21 12L14 14L12 21L10 14L3 12L10 10Z',
    move: 'M12 3V21M3 12H21M12 3L9.5 5.5M12 3L14.5 5.5M12 21L9.5 18.5M12 21L14.5 18.5M3 12L5.5 9.5M3 12L5.5 14.5M21 12L18.5 9.5M21 12L18.5 14.5',
    cut: 'M8 16L20 5M8 8L20 19M8.5 6.5A2.5 2.5 0 1 1 3.5 6.5A2.5 2.5 0 0 1 8.5 6.5ZM8.5 17.5A2.5 2.5 0 1 1 3.5 17.5A2.5 2.5 0 0 1 8.5 17.5Z', line: 'M3 18C8 18 8 7 13 7S17 13 21 6M3 18V18.01M21 6V6.01',
    play: 'M8 5L19 12L8 19Z', stop: 'M8 6V18M16 6V18', plus: 'M12 5V19M5 12H19', minus: 'M5 12H19', dice: 'M4 8L12 4L20 8V16L12 20L4 16ZM12 9V9.01M8 13V13.01M16 13V13.01', swap: 'M4 8H19L15 4M20 16H5L9 20', back: 'M7 7L4 10L7 13M4 10H14A4 4 0 0 1 14 18H11',
    grow: 'M14 4H20V10M20 4L13 11M10 20H4V14M4 20L11 13', eye: 'M2 12C6 5 18 5 22 12C18 19 6 19 2 12ZM15 12A3 3 0 1 1 9 12A3 3 0 0 1 15 12Z', next: 'M10 7L15 12L10 17',
    pin: 'M9 4H15L14 10L17 13H7L10 10ZM12 13V20' };
  const icon = name => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
  const all = new Set();
  let uid = 0;
  const el = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    for (const k of kids) if (k != null && k !== false) e.append(k);
    return e;
  };
  function control(root, update) {
    const c = {
      el: root, update,
      show(on = true) { root.hidden = !on; return c; },
      hide() { return c.show(false); },
      name(text) { root.querySelector('label,span').textContent = text; return c; },
    };
    all.add(c);
    return c;
  }
  // 小数の桁は刻み幅に合わせる
  const digits = step => Math.max(0, -Math.floor(Math.log10(step) + 1e-6));
  // unit：見せる値の倍率（100 なら %）。range：つまみの両端を、そのときの値から決めるとき。cls：見た目の種類
  function slider(parent, obj, key, { min, max, step = 0.01, label, onChange, onDrag, def, auto, unit = 1, range: ends, cls = '' }) {
    const id = 'ui' + (++uid);
    const range = el('input', { type: 'range', id, min, max, step });
    const num = el('input', { type: 'text', inputMode: 'decimal', className: 'num' });
    num.setAttribute('aria-label', label + 'の値');
    const reset = el('button', { type: 'button', className: 'reset', title: auto ? '自動に戻す' : '標準に戻す', innerHTML: icon('back') });
    reset.setAttribute('aria-label', label + 'を' + reset.title);
    const root = el('div', { className: 'slide ' + cls }, el('label', { htmlFor: id, textContent: label }), reset, num, range);
    parent.append(root);
    const places = digits(step * unit), fmt = v => (v * unit).toFixed(places);
    const isAuto = () => !!auto && obj[key] === null, shown = () => isAuto() ? Math.min(max, Math.max(min, auto())) : obj[key];
    const changed = () => auto ? !isAuto() : def && def() !== undefined && Math.abs(obj[key] - def()) > step / 2;
    const fill = () => range.style.setProperty('--v', 100 * (range.value - range.min) / (range.max - range.min) + '%');
    const paint = () => { root.classList.toggle('changed', !!changed()); if (auto) root.firstChild.textContent = label + (isAuto() ? '（自動）' : ''); };
    const set = v => {
      v = Math.min(max, Math.max(min, Math.round(+v / step) * step));
      if (!Number.isFinite(v)) return update();
      v = +v.toFixed(digits(step));
      if (v === obj[key]) return update();
      obj[key] = v; update(); onChange?.(v);
    };
    function update() {
      if (ends) [range.min, range.max] = ends();
      range.value = shown(); num.value = num.dataset.committed = fmt(shown()); fill(); paint();
    }
    range.oninput = () => { num.value = fmt(range.value); fill(); onDrag?.(+range.value); };
    range.onchange = () => { const before = obj[key]; set(range.value); onDrag?.(null, obj[key] !== before); };
    num.onchange = () => { const x = num.value.normalize('NFKC').replace(/[,\s%]/g, ''); set(x === '' ? NaN : x / unit); };
    reset.onclick = () => { if (auto) { obj[key] = null; update(); onChange?.(null); } else if (def) set(def()); };
    update();
    return control(root, update);
  }
  function toggle(parent, obj, key, { label, onChange }) {
    const box = el('input', { type: 'checkbox' });
    const root = el('label', { className: 'check' }, el('span', { textContent: label }), box);
    parent.append(root);
    const update = () => { box.checked = !!obj[key]; };
    box.onchange = () => { obj[key] = box.checked; onChange?.(box.checked); };
    update();
    return control(root, update);
  }
  // options は { 表示名: 値 }、値の配列、または [表示名, 値] の配列（数字だけの表示名は、{ } では順番が変わる）
  const pairsOf = opts => Array.isArray(opts) ? opts.map(v => Array.isArray(v) ? v : [v, v]) : Object.entries(opts);
  function select(parent, obj, key, { label, options, onChange }) {
    const id = 'ui' + (++uid);
    const sel = el('select', { id });
    const root = el('div', { className: 'row' }, el('label', { htmlFor: id, textContent: label }), sel);
    parent.append(root);
    const c = control(root, () => { sel.value = String(obj[key]); });
    c.options = opts => {
      const pairs = pairsOf(opts);
      sel.replaceChildren(...pairs.map(([text, v]) => el('option', { value: String(v), textContent: text })));
      c.values = new Map(pairs.map(([, v]) => [String(v), v]));
      c.update();
      return c;
    };
    sel.onchange = () => { obj[key] = c.values.get(sel.value); onChange?.(obj[key]); };
    return c.options(options);
  }
  // 並べたボタンから1つを選ぶ。label があれば左に名前を置く
  function choice(parent, obj, key, { label, options, onChange }) {
    const box = el('div', { className: 'pick', role: 'group' }), root = label ? el('div', { className: 'row' }, el('span', { textContent: label }), box) : box;
    if (label) box.setAttribute('aria-label', label);
    parent.append(root);
    const list = pairsOf(options).map(([text, v]) => { const b = button(box, text, () => { obj[key] = v; update(); onChange?.(v); }); b.className = ''; return [b, v]; });
    const update = () => { for (const [b, v] of list) b.setAttribute('aria-pressed', String(obj[key] === v)); };
    update();
    return control(root, update);
  }
  // 押しボタン。icon は ICONS の名前。言葉が空なら絵だけのボタンになり、title が読み上げにも使われる
  function button(parent, label, fn, { title, icon: pic, cls = 'soft wide' } = {}) {
    const b = el('button', { type: 'button', className: cls, innerHTML: pic ? icon(pic) : '', onclick: fn });
    if (label) b.append(el('span', { textContent: label })); else b.classList.add('icon');
    if (title) { b.title = title; b.setAttribute('aria-label', title); }
    parent?.append(b);
    b.show = (on = true) => { b.hidden = !on; return b; };
    return b;
  }
  // 見出しの付いたまとまり
  function group(parent, title) {
    const box = el('div', { className: 'set' }, title && el('h3', { textContent: title }));
    parent.append(box);
    return box;
  }
  function section(parent, title, { open = false } = {}) {
    const body = el('div'), d = el('details', { className: 'fold', open }, el('summary', { textContent: title }), body);
    parent.append(d); body.fold = d;
    return body;
  }
  // ページ内の確認窓。Artifact の中やアプリでは confirm()／alert() が使えない（エラーや無視になる）ので自前で出す
  function ask(text, { ok = 'OK', cancel = 'やめる', danger = false, body, big = false } = {}) {
    return new Promise(resolve => {
      const okB = el('button', { type: 'button', textContent: ok, className: danger ? 'danger' : 'main' });
      const row = el('div', { className: 'end' });
      if (cancel) row.append(el('button', { type: 'button', className: 'soft', textContent: cancel, onclick: () => done(false) }));
      row.append(okB);
      const box = el('div', { className: 'askbox' + (big ? ' big' : ''), role: 'alertdialog' }, el('p', { textContent: text }), body, row);
      const back = el('div', { className: 'askback' }, box);
      okB.onclick = () => done(true);
      back.onclick = e => { if (e.target === back) done(false); };
      const key = e => {
        if (e.key === 'Escape') { e.preventDefault(); done(false); }
        else if (e.key === 'Enter' && !okB.disabled) { e.preventDefault(); done(true); }
      };
      function done(v) { document.removeEventListener('keydown', key, true); back.remove(); resolve(v); }
      document.addEventListener('keydown', key, true);
      document.body.append(back);
      okB.focus();
    });
  }
  // 閉じるだけの窓。中身を返す関数に、閉じる関数を渡す
  function sheet(title, make, { big = false, onClose } = {}) {
    const close = () => { document.removeEventListener('keydown', key, true); back.remove(); onClose?.(); };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    const box = el('div', { className: 'askbox' + (big ? ' big' : ''), role: 'dialog' }, el('div', { className: 'head' }, el('h2', { textContent: title }), button(null, '', close, { icon: 'x', title: '閉じる', cls: '' })), make(close));
    box.setAttribute('aria-label', title);
    const back = el('div', { className: 'askback', onclick: e => { if (e.target === back) close(); } }, box);
    document.addEventListener('keydown', key, true);
    document.body.append(back);
    return close;
  }
  const tell = text => ask(text, { cancel: '' });
  // 値から作る表示。refreshAll のたびに描き直す
  const watch = update => { all.add({ update }); update(); };
  const refreshAll = () => all.forEach(c => c.update());
  return { el, icon, slider, toggle, select, choice, button, group, section, watch, refreshAll, ask, sheet, tell };
})();
