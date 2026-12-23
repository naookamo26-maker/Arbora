/* ---------- パラメータ欄の部品 ----------
   スライダー・切替・選択・ボタン・折り畳みの小さな部品。どれも { el, update, show } を返す。
   スライダーは、つまみを離したとき（または数値を確定したとき）に1回だけ onChange を呼ぶ。
   onDrag があれば、つまみを動かしている間は onDrag(値) を、離したときは onDrag(null, 値が変わったか) を呼ぶ。
   auto があれば、値が null の間は「自動」と出し、auto() の値を見せる。動かすと固定、↺ で自動に戻る。
   標準値 def() と違う値になった項目は印を付け、項目ごとに標準へ戻せる。 */
const UIKit = (() => {
  const all = new Set();
  let uid = 0;
  const el = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    for (const k of kids) if (k != null) e.append(k);
    return e;
  };
  function control(root, update) {
    const c = {
      el: root, update,
      show(on = true) { root.hidden = !on; return c; },
      hide() { return c.show(false); },
      name(text) { root.querySelector('label').textContent = text; return c; },
    };
    all.add(c);
    return c;
  }
  // 小数の桁は刻み幅に合わせる
  const digits = step => Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  function slider(parent, obj, key, { min, max, step = 0.01, label, onChange, onDrag, def, auto }) {
    const id = 'ui' + (++uid);
    const range = el('input', { type: 'range', id, min, max, step });
    const num = el('input', { type: 'number', min, max, step });
    num.setAttribute('aria-label', label);
    const reset = el('button', { type: 'button', className: 'reset', textContent: '↺', title: auto ? '自動に戻す' : '標準に戻す' });
    const root = el('div', { className: 'ctl' }, el('label', { htmlFor: id, textContent: label }), range, num, reset);
    parent.append(root);
    const fmt = v => (+v).toFixed(digits(step));
    const isAuto = () => !!auto && obj[key] === null, shown = () => isAuto() ? Math.min(max, Math.max(min, auto())) : obj[key];
    const changed = () => auto ? !isAuto() : def && def() !== undefined && Math.abs(obj[key] - def()) > step / 2;
    const paint = () => { root.classList.toggle('changed', !!changed()); if (auto) root.firstChild.textContent = label + (isAuto() ? '・自動' : ''); };
    const set = v => {
      v = Math.min(max, Math.max(min, Math.round(+v / step) * step));
      if (!Number.isFinite(v)) return update();
      v = +v.toFixed(digits(step));
      if (v === obj[key]) return update();
      obj[key] = v; update(); onChange?.(v);
    };
    function update() { range.value = shown(); num.value = num.dataset.committed = fmt(shown()); paint(); }
    range.oninput = () => { num.value = fmt(range.value); onDrag?.(+range.value); };
    range.onchange = () => { const before = obj[key]; set(range.value); onDrag?.(null, obj[key] !== before); };
    num.onchange = () => set(num.value);
    reset.onclick = () => { if (auto) { obj[key] = null; update(); onChange?.(null); } else if (def) set(def()); };
    update();
    return control(root, update);
  }
  function toggle(parent, obj, key, { label, onChange }) {
    const id = 'ui' + (++uid);
    const box = el('input', { type: 'checkbox', id });
    const root = el('div', { className: 'ctl check' }, el('label', { htmlFor: id, textContent: label }), box);
    parent.append(root);
    const update = () => { box.checked = !!obj[key]; };
    box.onchange = () => { obj[key] = box.checked; onChange?.(box.checked); };
    update();
    return control(root, update);
  }
  // options は値の配列、または { 表示名: 値 }
  function select(parent, obj, key, { label, options, onChange }) {
    const id = 'ui' + (++uid);
    const sel = el('select', { id });
    const root = el('div', { className: 'ctl wide' }, el('label', { htmlFor: id, textContent: label }), sel);
    parent.append(root);
    const c = control(root, () => { sel.value = String(obj[key]); });
    c.options = opts => {
      const pairs = Array.isArray(opts) ? opts.map(v => [v, v]) : Object.entries(opts);
      sel.replaceChildren(...pairs.map(([text, v]) => el('option', { value: String(v), textContent: text })));
      c.values = new Map(pairs.map(([, v]) => [String(v), v]));
      c.update();
      return c;
    };
    sel.onchange = () => { obj[key] = c.values.get(sel.value); onChange?.(obj[key]); };
    return c.options(options);
  }
  function button(parent, label, fn, { main = false, title } = {}) {
    let row = parent.lastElementChild;
    if (!row || !row.classList.contains('btnrow')) parent.append(row = el('div', { className: 'btnrow' }));
    const b = el('button', { type: 'button', textContent: label, className: main ? 'main' : '' });
    if (title) b.title = title;
    b.onclick = fn;
    row.append(b);
    const c = { el: b, update() {}, show(on = true) { b.hidden = !on; return c; }, hide() { return c.show(false); }, name(t) { b.textContent = t; return c; } };
    return c;
  }
  // 区切りを入れて、次のボタンを新しい行に並べる
  const breakRow = parent => parent.append(el('div', { className: 'btnrow' }));
  function section(parent, title, { open = true } = {}) {
    const d = el('details', { className: 'sec', open }, el('summary', { textContent: title }));
    parent.append(d);
    return d;
  }
  // ページ内の確認窓。Artifact の中やアプリでは confirm()／alert() が使えない（エラーや無視になる）ので自前で出す
  function ask(text, { ok = 'OK', cancel = 'キャンセル', danger = false, body } = {}) {
    return new Promise(resolve => {
      const okB = el('button', { type: 'button', textContent: ok, className: danger ? 'danger' : 'main' });
      const row = el('div', { className: 'btnrow' });
      if (cancel) row.append(el('button', { type: 'button', textContent: cancel, onclick: () => done(false) }));
      row.append(okB);
      const box = el('div', { className: 'askbox', role: 'alertdialog' }, el('p', { textContent: text }), body, row);
      const back = el('div', { className: 'askback' }, box);
      okB.onclick = () => done(true);
      back.onclick = e => { if (e.target === back) done(false); };
      const key = e => {
        if (e.key === 'Escape') { e.preventDefault(); done(false); }
        else if (e.key === 'Enter') { e.preventDefault(); done(true); }
      };
      function done(v) { document.removeEventListener('keydown', key, true); back.remove(); resolve(v); }
      document.addEventListener('keydown', key, true);
      document.body.append(back);
      okB.focus();
    });
  }
  const tell = text => ask(text, { cancel: '' });
  const refreshAll = () => all.forEach(c => c.update());
  return { el, slider, toggle, select, button, breakRow, section, refreshAll, ask, tell };
})();
