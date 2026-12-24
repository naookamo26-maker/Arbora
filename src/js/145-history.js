/* ---------- 戻す・やり直すと自動保存 ----------
   木の形に関わる値（treeProject の樹種・樹齢・シード・各スライダー・表示の切替）と、全樹種の幹・根・樹冠の編集を
   1つの文字列（treeProject.snapshot）にして、生成を始めるたび（schedule）に前と違えば履歴に積む。
   環境（風・光）とカメラは含めない。
   保存先はブラウザ（localStorage）。使えないとき（Claude の Artifact の中など）は Artifact の db の
   自分だけの場所（data/users/<id>/autosave）に保存する。どちらも使えなければ保存しない。 */
const editHistory = (() => {
  const LIMIT = 100, SEEDS = 8;
  const undo = [], redo = [];
  let cur = null, lastSeed = null, touched = false, note = '';
  const seeds = {};   // 樹種ごとに最近使ったシード（新しい順）

  /* ---------- 保存先 ---------- */
  const KEY = 'arbora.autosave.v1', VERSION = 8;   // VERSION：自動保存の形式。違うものは読まず、次の保存で上書きする
  // スマホ（狭い画面）では自動保存しない。大まかな確認用なので、開くたびに最初から
  const store = (() => {
    let ls = null;
    if (isMobile()) return { kind: null, remote: Promise.resolve(null), readNow: () => null, readRemote: async () => null, save(){}, clear(){} };
    try { localStorage.setItem(KEY + '.probe', '1'); localStorage.removeItem(KEY + '.probe'); ls = localStorage; } catch (e) {}
    let doc = null, timer = 0, writing = null, queued = null;
    // Artifact の db（自分だけの場所）。使えるかどうかは非同期にしか分からない
    const remote = ls ? Promise.resolve(null) : (async () => {
      try {
        if (!window.claude || !window.claude.use) return null;
        const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
        if (!db || !user) return null;
        const id = await user.id();
        if (!id) return null;
        doc = db.doc('data/users/' + id + '/autosave');
        return doc;
      } catch (e) { console.warn('自動保存の場所を用意できません', e); return null; }
    })();
    async function write(text){
      if (ls) { try { ls.setItem(KEY, text); } catch (e) { console.warn('自動保存できません', e); } return; }
      if (!doc) return;
      if (writing) { queued = text; return; }   // 1つの文書には1回ずつ書く
      writing = doc.set({ v: VERSION, data: text }).catch(e => console.warn('自動保存できません', e));
      await writing; writing = null;
      if (queued) { const q = queued; queued = null; write(q); }
    }
    return {
      get kind(){ return ls ? 'browser' : doc ? 'db' : null; },
      remote,
      // 今すぐ読めるもの（ブラウザ）
      readNow(){ try { return ls ? ls.getItem(KEY) : null; } catch (e) { return null; } },
      async readRemote(){
        const d = await remote;
        if (!d) return null;
        try { const snap = await d.get(); return snap.exists ? snap.data().data : null; } catch (e) { console.warn(e); return null; }
      },
      save(text){ clearTimeout(timer); timer = setTimeout(() => write(text), 800); },
      clear(){ clearTimeout(timer); if (ls) { try { ls.removeItem(KEY); } catch (e) {} } else if (doc) { try { doc.delete().catch(e => console.warn('自動保存を消せません', e)); } catch (e) { console.warn(e); } } },
    };
  })();
  const payload = () => JSON.stringify({ v: VERSION, state: cur, seeds });

  /* ---------- 履歴 ---------- */
  function noteSeed(){
    const list = seeds[P.species] ||= [];
    const i = list.indexOf(P.seed);
    if (i === 0) return;
    if (i > 0) list.splice(i, 1);
    list.unshift(P.seed);
    if (list.length > SEEDS) list.length = SEEDS;
  }
  // 生成を始めるたびに呼ぶ（130 の schedule）。前と同じなら何もしない
  function record(){
    const s = treeProject.snapshot();
    lastSeed = P.seed; noteSeed();
    if (s === cur) { paint(); return; }
    if (cur !== null) { undo.push(cur); if (undo.length > LIMIT) undo.shift(); redo.length = 0; touched = true; }
    cur = s;
    paint();
    if (touched) store.save(payload());
  }
  // 幹・主根の編集パネルの「戻す」「やり直す」も同じ履歴を使う
  function go(from, to, label){
    if (!from.length || modeler.dragging) return;
    const { species, seed } = P;
    to.push(cur); cur = from.pop();
    stopGrowth();
    treeProject.load(cur);
    // 同じ木の中で戻すあいだは編集パネルを開いたままにする
    if (P.species !== species || P.seed !== seed) { modeler.reset(); }
    lastSeed = P.seed;
    refresh();
    modeler.synced();
    schedule(false);   // record では同じ文字列なので積まない
    $('msg').textContent = label;
    store.save(payload());
  }
  // 編集を始めるための下準備（幹のカーブの作成など、木の形が変わらないもの）は、1手に数えず今の状態に含める
  function amend(){ if (cur !== null) cur = treeProject.snapshot(); }
  const back = () => go(undo, redo, '1つ前に戻しました'), forward = () => go(redo, undo, 'やり直しました');

  /* ---------- 画面 ---------- */
  function paint(){
    for (const b of document.querySelectorAll('[data-hist=undo]')) b.disabled = !undo.length;
    for (const b of document.querySelectorAll('[data-hist=redo]')) b.disabled = !redo.length;
    // 最近のシード（今のシードは除く）
    const box = $('seedhist');
    if (!box) return;
    const list = (seeds[P.species] || []).filter(x => x !== P.seed);
    box.hidden = !list.length;
    box.replaceChildren(UIKit.el('span', { textContent: '最近のシード' }), ...list.map(x => {
      const b = UIKit.el('button', { type: 'button', textContent: String(x), title: 'シード ' + x + ' に戻す' });
      b.onclick = () => changeSeed(x);
      return b;
    }));
  }
  $('undo').onclick = back; $('redo').onclick = forward;
  addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const t = e.target;
    // 文字の入力中はブラウザの「元に戻す」に任せる。数値欄は、確定済み（木に反映した値のまま）なら木を戻す
    const typing = t && (t.isContentEditable || t.tagName === 'TEXTAREA' ||
      (t.tagName === 'INPUT' && !['range', 'checkbox'].includes(t.type) && !(t.type === 'number' && t.value === t.dataset.committed)));
    if (typing) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); back(); }
    else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); forward(); }
  });

  /* ---------- シードを変えるとき ---------- */
  // 主根を個別に編集したシードから離れるときは確かめる（編集はそのシードに残り、戻せば使える）
  function seedLeaving(){
    const from = lastSeed ?? P.seed;
    const here = e => e.seed === from, what = [];
    if (P.rootEdits.some(here)) what.push('主根');
    if (P.limbEdits.some(here)) what.push('主枝');
    if (P.branchAdds.some(here)) what.push('足した枝');
    if (P.branchCuts.some(here)) what.push('切った枝');
    if (P.crownEdits.some(here)) what.push('樹冠の形');
    if (!what.length) return Promise.resolve(true);
    return UIKit.ask('シード ' + from + ' の木では' + what.join('・') + 'を編集しています。別のシードではこの編集は使われません（シード ' + from + ' に戻せば元どおり使えます）。シードを変えますか？', { ok: '変える' });
  }
  async function changeSeed(x){
    if (x === P.seed) return;
    if (!await seedLeaving()) return;
    P.seed = x;
    applyTreeChange();
  }
  // シードのスライダーを動かしたあと。やめたら元のシードへ戻す
  async function seedSlid(){
    if (await seedLeaving()) { applyTreeChange(); return; }
    P.seed = lastSeed; refresh();
  }

  /* ---------- 起動 ---------- */
  function apply(text, how){
    try {
      const d = JSON.parse(text);
      if (!d || d.v !== VERSION || typeof d.state !== 'string') return false;
      treeProject.load(d.state);
      Object.assign(seeds, d.seeds);
      cur = null;
      refresh();
      note = '前回の作業の続きから開きました（' + how + '）';   // 木ができたら状態バーに出す（130 の schedule）
      return true;
    } catch (e) { console.warn('自動保存を読めません', e); return false; }
  }
  // 起動時（180 の schedule の前）。ブラウザに保存があれば読む。db はあとから届くので、
  // まだ何も操作していなければそのとき読み込んで作り直す
  function start(){
    const t = store.readNow();
    if (t) apply(t, 'このブラウザに保存');
    else store.readRemote().then(r => {
      if (!r || touched || undo.length) return;
      if (apply(r, 'Claude に保存')) schedule(true);
    });
  }
  // 「最初からやり直す」：保存を消して、樹種の初期値に戻す
  async function reset(){
    if (!await UIKit.ask('自動保存を消して、最初の状態に戻しますか？（戻す・やり直すの履歴も消えます）', { ok: '消して戻す', danger: true })) return;
    store.clear();
    undo.length = redo.length = 0; cur = null; touched = false;
    for (const k of Object.keys(seeds)) delete seeds[k];
    for (const k of Object.keys(SPECIES)) { P.species = k; treeProject.clear(); }
    P.species = 'サクラ';
    Object.assign(P, speciesDefaults(P.species));
    applyTreeChange();
  }
  return { record, amend, start, reset, back, forward, changeSeed, seedSlid, get storage(){ return store.kind; },
    say(text){ note = text; },   // 木ができたあとに状態バーへ出す文
    takeNote(){ const n = note; note = ''; return n; } };
})();
