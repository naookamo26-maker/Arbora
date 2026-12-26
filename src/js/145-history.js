/* ---------- 戻す・やり直すと自動保存 ----------
   木の形に関わる値（treeProject の樹種・樹齢・シード・各スライダー・表示の切替）と、全樹種の幹・根・樹冠の編集を
   1つの文字列（treeProject.snapshot）にして、生成を始めるたび（schedule）に前と違えば履歴に積む。
   環境（風・光）とカメラは含めない。
   保存先はブラウザ（localStorage）。使えないとき（Claude の Artifact の中など）は Artifact の db の
   自分だけの場所（data/users/<id>/autosave）に保存する。どちらも使えなければ保存しない。 */
const editHistory = (() => {
  const LIMIT = 100, SEEDS = 8, PART = 200000;
  const undo = [], redo = [];
  let cur = null, lastSeed = null, touched = false, note = '', kept = false;
  const seeds = {};   // 樹種ごとに最近使ったシード（新しい順）

  /* ---------- 保存先 ---------- */
  const KEY = 'arbora.autosave.v1', VERSION = 9;   // VERSION：自動保存の形式。違うものは読まず、次の保存で上書きする
  // スマホ（狭い画面）では自動保存しない。大まかな確認用なので、開くたびに最初から
  const store = (() => {
    let ls = null, part = null;
    if (isMobile()) return { kind: null, remote: Promise.resolve(null), readNow: () => null, readRemote: async () => null, save(){}, clear(){} };
    try { localStorage.setItem(KEY + '.probe', '1'); localStorage.removeItem(KEY + '.probe'); ls = localStorage; } catch (e) {}
    let doc = null, base = '', grownSaved = '', timer = 0, writing = null, queued = null;
    // Artifact の db（自分だけの場所）。使えるかどうかは非同期にしか分からない
    const remote = ls ? Promise.resolve(null) : (async () => {
      try {
        if (!window.claude || !window.claude.use) return null;
        const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
        if (!db || !user) return null;
        const id = await user.id();
        if (!id) return null;
        base = 'data/users/' + id + '/'; doc = db.doc(base + 'autosave');
        part = k => db.doc(base + 'grown' + k);
        return doc;
      } catch (e) { console.warn('自動保存の場所を用意できません', e); return null; }
    })();
    // 骨組みの控えは大きいので、変わったときだけ別の場所へ書く。db では1つの文書に収まるように分ける
    async function writeGrown(g){
      if (!g || grownId(g) === grownSaved) return;
      const text = JSON.stringify({ id: g.id, ...grownText(g) });
      try {
        if (ls) ls.setItem(KEY + '.grown', text);
        else for (let k = 0; k * PART < text.length; k++) await part(k).set({ id: g.id, of: Math.ceil(text.length / PART), data: text.slice(k * PART, (k + 1) * PART) });
        grownSaved = g.id;
      } catch (e) { console.warn('枝の骨組みを自動保存できません', e); }
    }
    async function write(text, grown){
      if (ls) { writeGrown(grown); try { ls.setItem(KEY, text); } catch (e) { console.warn('自動保存できません', e); } return; }
      if (!doc) return;
      if (writing) { queued = [text, grown]; return; }   // 1つの文書には1回ずつ書く
      writing = writeGrown(grown).then(() => doc.set({ v: VERSION, data: text })).catch(e => console.warn('自動保存できません', e));
      await writing; writing = null;
      if (queued) { const q = queued; queued = null; write(...q); }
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
      grownNow(){ try { return ls ? ls.getItem(KEY + '.grown') : null; } catch (e) { return null; } },
      async readGrown(){
        const list = [];
        try {
          for (let k = 0, of = 1; k < of; k++) { const d = (await part(k).get()).data(); if (!d || (k && d.id !== list[0].id)) return null; of = d.of; list.push(d); }
          return list.map(d => d.data).join('');
        } catch (e) { console.warn(e); return null; }
      },
      save(text, grown){ clearTimeout(timer); timer = setTimeout(() => write(text, grown), 800); },
      clear(){ clearTimeout(timer); grownSaved = ''; if (ls) { try { ls.removeItem(KEY); ls.removeItem(KEY + '.grown'); } catch (e) {} } else if (doc) { try { doc.delete().catch(e => console.warn('自動保存を消せません', e)); } catch (e) { console.warn(e); } } },
    };
  })();
  // 編集した木と、保存ファイルから開いた木は、骨組みも控える。値を変えて作り直している間はまだないので、できてから保存し直す（built）
  function keep(){
    const g = treeProject.edited() || P.grown ? grownNow() : null;
    store.save(JSON.stringify({ v: VERSION, state: cur, seeds, grown: g && grownId(g) }), g);
  }
  const built = () => { if (touched) keep(); };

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
    // 前の版で保存した木は、成長に効く値を変えると今の処理で育て直しになる
    const was = kept, old = P.grown && grownStore.get(P.grown); kept = !!grownFor(P);
    if (was && old && !kept && old.by !== GROWN_BY) note = '保存したときの枝ぶりを離れ、今の版で育て直しました。「戻す」で元の枝ぶりに戻ります';
    if (s === cur) { paint(); return; }
    if (cur !== null) { undo.push(cur); if (undo.length > LIMIT) undo.shift(); redo.length = 0; touched = true; }
    cur = s;
    paint();
    if (touched) keep();
  }
  // steps 手ぶん戻す・やり直す
  function go(from, to, label, steps = 1){
    if (!from.length || modeler.dragging) return;
    const { species, seed } = P;
    for (let k = 0; k < steps && from.length; k++) { to.push(cur); cur = from.pop(); }
    stopGrowth();
    treeProject.load(cur);
    // 同じ木の中で戻すあいだは編集パネルを開いたままにする
    if (P.species !== species || P.seed !== seed) { modeler.reset(); }
    lastSeed = P.seed;
    refresh();
    modeler.synced();
    schedule(false);   // record では同じ文字列なので積まない
    $('msg').textContent = label;
    keep();
  }
  // 編集を始めるための下準備（幹のカーブの作成など、木の形が変わらないもの）は、1手に数えず今の状態に含める
  function amend(){ if (cur !== null) cur = treeProject.snapshot(); }
  const back = () => go(undo, redo, '1つ前に戻しました'), forward = () => go(redo, undo, 'やり直しました');

  /* ---------- 履歴の一覧 ----------
     1手ごとの名前は覚えておかず、前の状態との差から付ける */
  const NAMES = { age: '樹齢', density: '枝の密度', heightScale: '樹高', widthScale: '樹冠の幅', crownDepth: '樹冠の厚み', branchDrop: '枝先の向き', trunkThick: '幹の太さ', trunkBend: '幹の曲がり', trunkLean: '幹の傾き', trunkLeanDir: '幹の傾く向き', knobby: '節・うねり', barkRelief: '樹皮の凹凸',
    rootThick: '根張り', rootExpose: '根の露出', groundRelief: '地面の起伏', leafAmount: '葉・花の量', leafSize: '葉の大きさ', mossHeight: '苔の高さ', mossDensity: '苔の密度', autumn: '葉の色づき', breakage: '枝折れ', blossom: '満開', roots: '根の表示', leaves: '葉・花', mossEnabled: '苔' };
  function nameOf(before, after){
    const a = JSON.parse(before), b = JSON.parse(after), A = a.base, B = b.base;
    if (A.species !== B.species) return B.species + 'に替えた';
    if (A.seed !== B.seed) return 'シード ' + B.seed + ' にした';
    if (A.age !== B.age) return '樹齢を' + B.age + '年にした';
    if (a.forms[B.species] !== b.forms[B.species]) return b.forms[B.species] ? '凹凸の形の画像を替えた' : '凹凸の形を標準に戻した';
    const x = a.layers[B.species], y = b.layers[B.species], differ = k => JSON.stringify(x[k]) !== JSON.stringify(y[k]), cuts = l => l.branchCuts.reduce((n, e) => n + e.cuts.length, 0);
    const keys = Object.keys(NAMES).filter(k => A[k] !== B[k]);
    if (x.branchAdds.length !== y.branchAdds.length) return y.branchAdds.length > x.branchAdds.length ? '枝を足した' : '足した枝を消した';
    if (differ('branchCuts')) return cuts(y) > cuts(x) ? '枝を切った' : cuts(y) < cuts(x) ? '切った枝を戻した' : '切り口を変えた';
    if (differ('branchAdds')) return '枝ぶりを替えた';
    if (differ('limbEdits')) return '枝を直した';
    if (differ('crownEdits')) return '樹冠の形を変えた';
    if (differ('rootEdits')) return '主根を直した';
    if (['trunkCurve', 'trunkProfile', 'trunkPins', 'trunkCurveMode', 'useTrunkCurve'].some(differ)) return '木全体の曲げを変えた';
    return keys.length === 1 ? NAMES[keys[0]] + 'を変えた' : keys.length ? '設定を変えた' : '編集';
  }
  function open(){
    const list = [...undo, cur, ...redo.toReversed()], at = undo.length;
    UIKit.sheet('編集の履歴', close => UIKit.el('div', { className: 'log' }, ...list.map((s, i) => {
      const b = UIKit.button(null, i ? nameOf(list[i-1], s) : at < LIMIT ? 'はじめの木' : 'ここより前は残っていません', () => { close(); if (i < at) go(undo, redo, '選んだ所まで戻しました', at - i); else if (i > at) go(redo, undo, '選んだ所まで進めました', i - at); }, { cls: i > at ? 'later' : '' });
      b.setAttribute('aria-current', String(i === at)); return b;
    }).toReversed()));
  }

  /* ---------- 画面 ---------- */
  function paint(){
    $('undo').disabled = !undo.length; $('redo').disabled = !redo.length;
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
  $('undo').onclick = back; $('redo').onclick = forward; $('log').onclick = open;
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
  // 造形の編集と、手で決めた幹の傾き・向きはその木に合わせたものなので、別のシードには何も引き継がない。戻すと編集した木に戻る。
  // edits：候補の一覧（165）で、編集した木へ戻るときに渡す
  function changeSeed(x, edits = treeProject.NO_EDITS){
    if (x === lastSeed) return;
    if (treeProject.edits() !== treeProject.NO_EDITS) note = '前の木の造形と幹の傾きは引き継いでいません。「戻す」でその木に戻ります';
    P.seed = x; treeProject.putEdits(edits);
    applyTreeChange();
  }
  // 樹種を切り替えたあと。初期値のシードに戻るので、前に別のシードで編集していたら外す
  function speciesChanged(){
    if ((seeds[P.species]?.[0] ?? P.seed) !== P.seed) treeProject.clear();
    applyTreeChange(true);
  }

  /* ---------- 起動 ---------- */
  function apply(text, how, grown){
    try {
      const d = JSON.parse(text);
      if (!d || d.v !== VERSION || typeof d.state !== 'string') return false;
      treeProject.load(d.state);
      if (d.grown) try {
        const g = JSON.parse(grown);
        if (g.id === d.grown) P.grown = keepGrown(grownFromText(g), grownKey(P));
      } catch (e) { console.warn('枝の骨組みを読めないので、今の版で育て直します', e); }
      Object.assign(seeds, d.seeds);
      cur = null;
      refresh();
      note = '前回の作業の続きから開きました（' + how + '）';   // 木ができたら知らせに出す（130 の schedule）
      return true;
    } catch (e) { console.warn('自動保存を読めません', e); return false; }
  }
  // 起動時（180 の schedule の前）。ブラウザに保存があれば読む。db はあとから届くので、
  // まだ何も操作していなければそのとき読み込んで作り直す
  function start(){
    const t = store.readNow();
    if (t) apply(t, 'このブラウザに保存', store.grownNow());
    else store.readRemote().then(async r => {
      const grown = r && await store.readGrown();
      if (!r || touched || undo.length) return;
      if (apply(r, 'Claude に保存', grown)) schedule(true);
    });
  }
  // 「最初からやり直す」：保存を消して、樹種の初期値に戻す
  async function reset(){
    if (!await UIKit.ask('自動保存を消して、最初の状態に戻しますか？（戻す・やり直すの履歴も消えます）', { ok: '消して戻す', danger: true })) return;
    store.clear();
    undo.length = redo.length = 0; cur = null; touched = false;
    for (const k of Object.keys(seeds)) delete seeds[k];
    for (const k of Object.keys(SPECIES)) { P.species = k; P.barkForm = null; treeProject.clear(); }
    P.species = 'サクラ';
    Object.assign(P, speciesDefaults(P.species));
    applyTreeChange();
  }
  return { record, built, amend, start, reset, back, forward, changeSeed, speciesChanged, get storage(){ return store.kind; },
    say(text){ note = text; },   // 木ができたあとの知らせに出す文
    takeNote(){ const n = note; note = ''; return n; } };
})();
