/* ---------- LOD を画面で確かめる ----------
   木の上の帯で、制作用モデル（葉・花は距離で細かさが変わる）、距離に合わせてゲームと同じように切り替わる「自動」、書き出す LOD の1つずつを選ぶ。
   LOD の数、ポリゴン数、切り替わる距離は「LOD設定」のページで決める（132）。いま表示しているモデルのポリゴン数は、上の帯（#modelNow）にいつも出す。
   元の木（幹・苔・葉の区画）は visible を変えず、レイヤーだけ外して隠す。visible は簡易表示や造形が使っているため */
const LOD_OFF = -2, LOD_AUTO = -1;
const lodView = (() => {
  const state = { auto: false, pick: LOD_OFF, get mode(){ return this.auto ? LOD_AUTO : this.pick; } }, HIDDEN = 5;
  let set = null;        // { trunk, chunks, leaves, meshes: [段ごとの Mesh の配列] }
  let level = 0, shown = -1, waiting = false, status = null, table = null, wait = null, parts = null, listed, asked = null, ctls = [], seg = null;
  const { height } = lodSettings;
  // LOD L のメッシュ。木部は画面の幹と同じ骨、葉・花は画面と同じ材質で描くので、同じように揺れる
  function meshesOf(L){
    const step = set.steps[L], out = [];
    if (step.card) { out.push(cardMesh(set.card)); return out; }
    if (P.leaves && leaves && (step.tris || step.leaf)) {
      const canopy = sprigMesh(leaves, sprigsFor(leaves, step), leafMat);
      canopy.castShadow = canopy.receiveShadow = true; canopy.userData.foliage = true; out.push(canopy);
    }
    if (!step.tris) return out;   // 木部を減らさない LOD は、画面の幹と苔をそのまま見せる
    const g = lodWood.ready.steps[L];
    const wood = new THREE.SkinnedMesh(g, displayedWoodMaterial(g));
    wood.boundingSphere = trunk.boundingSphere; wood.castShadow = wood.receiveShadow = true; wood.customDepthMaterial = trunk.customDepthMaterial;
    wood.bind(trunk.skeleton, trunk.bindMatrix); out.push(wood);
    if (g.userData.moss) {
      const moss = new THREE.SkinnedMesh(g.userData.moss, MOSS_MATS);
      moss.boundingSphere = trunk.boundingSphere; moss.receiveShadow = true; moss.bind(trunk.skeleton, trunk.bindMatrix);
      moss.visible = !uvChecker.cells; moss.userData.moss = true; out.push(moss);
    }
    return out;
  }
  // UVチェッカーを切り替えたとき（100 の updateChecker）、作ってある LOD の木部も貼り替える
  function recheck(){ for (const m of set?.meshes.flat() ?? []) if (m?.userData.moss) m.visible = !uvChecker.cells; else if (m?.isSkinnedMesh) m.material = displayedWoodMaterial(m.geometry); }
  function clear(){
    if (!set) return;
    for (const list of set.meshes) for (const m of list ?? []) { scene.remove(m); if (m.isInstancedMesh) { m.geometry.dispose(); m.dispose(); } }
    set = null; shown = -1;
  }
  // 元の木を隠す・戻す。作り直した木にも効くよう、毎回そろえる
  function hideTree(on, wood = on){
    for (const m of [trunk, mossMesh]) if (m) m.layers.set(wood ? HIDDEN : 0);
    for (const m of [closeUp, ...leafChunks]) if (m) m.layers.set(on ? HIDDEN : 0);
  }
  // 元の木の表示に戻す。葉の色を塗り直したとき（113-autumn.js）にも呼ぶ。次の update で、選んだ LOD に戻る
  function pause(){ if (shown !== -1 || set) { clear(); hideTree(false); leafView.level = -1; shadowDirty = true; } }
  const usable = () => trunk && tree && trunk.visible && !held && !growthShow.running;
  function prepare(){
    if (waiting) return;
    waiting = true;
    const about = trunk;
    (async () => { await lodWood.get(); if (about === trunk && lodSettings.style()) await leafCards.get(); if (about === trunk && lodSettings.value.card) await impostor.get(); })()
      .catch(e => { console.error(e); state.auto = false; state.pick = LOD_OFF; bar(); $('msg').textContent = 'LODモデルを作れませんでした：' + e.message; })
      .finally(() => { waiting = false; invalidate(); });
  }
  // 高品質の静止画（176）は、操作欄に隠れない所まで視点を離して開く。離した倍率 back の分は、LOD を選ぶ距離に数えない
  let back = 1;
  const share = () => height() / (2 * Math.max(.1, camera.position.distanceTo(V3(0, height() / 2, 0)) / back) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  // 距離で切り替える間は、木が最後の LOD に替わる大きさの半分に写る所まで離れられるようにする
  const REACH = controls.maxDistance, reach = on => { controls.maxDistance = on ? Math.max(REACH, height() / ((lodSettings.steps().at(-2)?.screen ?? .12) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2))) : REACH; };
  // 画面に写る木の高さの割合から LOD を選ぶ。境目で行き来しないよう、細かくするときは少し待つ
  function byDistance(){
    const s = share(); let L = set.steps.findIndex(e => s >= e.screen);
    if (L < level && level < set.steps.length && s < set.steps[level - 1].screen * 1.06) L = level;
    return L;
  }
  // 各 LOD の三角形の数 { wood, canopy }。画面の LOD0 は、地中の根も全部含む
  function countsOf(){
    return lodSettings.steps().map((step, L) => {
      if (step.card) return { all: 2 };
      const wood = step.tris ? woodCount(lodWood.ready.steps[L]) : triangleCount(trunk.geometry) + (mossMesh ? triangleCount(mossMesh.geometry) : 0);
      const canopy = P.leaves && leaves ? pickTriangles(leaves, stepSprigs(leaves, step)) : 0;
      return { wood, canopy, all: wood + canopy };
    });
  }
  // LODごとの内訳。欄を開いている間に、まだなら木部を計算する（別の Worker なので操作は止まらない）。いま見えている LOD の行に印を付ける
  function list(){
    if (UI.current !== 'lod' || !parts.fold.open || $('busy').classList.contains('on')) return;
    const cards = lodSettings.style(), about = usable() && (!cards || leafCards.ready) ? lodWood.ready : null, mark = about && about.steps.concat(lodSettings.value.shape, lodSettings.value.leaf, leaves, lodSettings.starts()).map(x => x?.uuid ?? x).join();
    if (!about && usable() && asked !== lodWood.key + lodSettings.value.leaf) {
      asked = lodWood.key + lodSettings.value.leaf; wait.textContent = 'LODモデルを作っています…';
      Promise.all([lodWood.get(), cards && leafCards.get()]).then(() => { asked = null; invalidate(); }, e => { console.error(e); wait.textContent = 'LODモデルを作れませんでした'; });
    }
    if (mark !== listed) {
      listed = mark; table.hidden = !about; wait.hidden = !!about;
      if (about) {
        const steps = lodSettings.steps();
        const n = x => x === undefined ? '－' : Math.round(x).toLocaleString('ja-JP'), row = (tag, cells) => K.el('tr', {}, ...cells.map(textContent => K.el(tag, { textContent })));
        table.replaceChildren(row('th', ['LOD', 'ポリゴン', '幹・枝', P.species === 'サクラ' && P.blossom ? '花' : '葉', '重なり']),
          ...countsOf().map((c, L) => row('td', [short(L), n(c.all), n(c.wood), n(c.canopy), steps[L].card ? '－' : '…'])));
        loads(steps, mark);
      }
    }
    mark_(table);
  }
  const short = L => L === lodSettings.value.steps.length ? 'IMP' : 'LOD' + L;
  const mark_ = t => [...t.rows].forEach((r, i) => r.classList.toggle('on', i > 0 && i - 1 === shown));
  // 葉の重なりは描いて数えるので、LOD ごとに間を空けて入れる
  async function loads(steps, mark){
    for (const [L, step] of steps.entries()) {
      if (step.card) continue;
      await new Promise(done => setTimeout(done, 30)); if (listed !== mark || !usable()) return;
      const cell = table.rows[L + 1].cells[4]; cell.textContent = P.leaves && leaves ? leafCards.overlap(leaves, stepSprigs(leaves, step)).toFixed(1) + '回' : '－';
    }
  }
  // 上の帯に、いま表示しているモデルのポリゴン数を出す。tris がなければ作成中
  let full = 0, count = 0;   // 制作用モデルのポリゴン数（130-rebuild.js が入れる）と、いまの表示のポリゴン数
  function name(text, tris){
    const now = $('modelNow'), line = tris === undefined ? '作成中…' : 'ポリゴン ' + (tris ? tris.toLocaleString('ja-JP') : '—');
    count = tris ?? 0; now.title = text;
    if (now.textContent === line) return;
    now.textContent = line; const k = line.indexOf(' '); if (k > 0) now.replaceChildren('ポリゴン ', K.el('b', { textContent: line.slice(k + 1) }));
  }
  const metres = d => d < 10 ? +d.toFixed(1) : Math.round(d);
  function tell(text){ if (status && status.textContent !== text) { status.textContent = text; status.hidden = !text; } }
  // 毎コマ、葉の細かさを決める前に呼ぶ（180-loop.js）
  function update(){
    show(); list(); here();
    const now = [height(), P.leaves, P.species, P.blossom].join(); if (now !== painted) { painted = now; paint(); }   // 木の高さで決まる距離を入れ直す
  }
  // 自動のとき、帯と物差しに、いまの LOD と距離を出す
  function here(){
    const now = $('lodnow'), auto = state.auto && shown >= 0, d = lodSettings.distanceAt(share()), text = auto ? 'いま ' + short(shown) + '　' + metres(d) + ' m' : '';
    if (now.textContent !== text) { now.textContent = text; now.hidden = !auto; }
    if (UI.current !== 'lod') return;
    grid && mark_(grid); ruler.querySelectorAll('i').forEach((e, i) => e.classList.toggle('on', i === shown));
    needle.hidden = !auto; needle.style.left = across(d) + '%';
  }
  // 葉・花だけを隠す（帯の「葉を表示」。130 の leavesVeiled）。インポスターは1枚の絵なので、そのまま見せる
  let veiled = false;
  function dress(){
    veiled = leavesVeiled();
    set.meshes.forEach((list, L) => { for (const m of list ?? []) m.visible = L === level && !(veiled && m.userData.foliage); });
    shadowDirty = true; invalidate();
  }
  function show(){
    const on = state.mode !== LOD_OFF;
    reach(state.mode === LOD_AUTO && tree);
    // 見上げる向きのまま離れると地面の下に出て、木が空に浮いて見える
    if (state.mode === LOD_AUTO) camera.position.y = Math.max(camera.position.y, .02 * camera.position.distanceTo(controls.target));
    if (!on || !usable()) {
      pause(); name('制作用モデル', full);
      tell(on ? '木ができると表示します。' : ''); return;
    }
    // 木を作り直している間は、設定だけが先に新しい木のものへ変わっている。前の木で作り直さず、できあがるのを待つ
    const building = $('busy').classList.contains('on');
    if (building && set?.trunk !== trunk) { pause(); name('制作用モデル', full); tell('木ができると表示します。'); return; }
    const cards = lodSettings.style(), key = [lodWood.key, lodSettings.value.card, lodSettings.value.leaf, mapSwap.stamp].join('|'), card = lodSettings.value.card ? impostor.ready : null;
    if (set && !building && (set.card !== card || set.wood !== lodWood.ready || set.trunk !== trunk || set.leaves !== (P.leaves && leaves) || set.key !== key)) { clear(); hideTree(false); }
    if (!set) {
      if (!lodWood.ready || lodSettings.value.card && !card || cards && !leafCards.ready) { prepare(); name('LODモデルを作っています'); tell('LODモデルを作っています…'); return; }
      set = { trunk, leaves: P.leaves && leaves, key, card, wood: lodWood.ready, shape: 0, steps: [], meshes: lodSettings.steps().map(s => s.tris || s.card || s.leaf ? null : []) };
    }
    if (!building && set.shape !== lodSettings.value.shape) { set.shape = lodSettings.value.shape; set.counts = countsOf(); shadowDirty = true;
      // スマホのGPUは、三角形が多すぎると表示が壊れる（112）。LOD0 の葉・花だけ軽い形で映し、数は書き出す形のまま出す
      set.light = isMobile() && !cards && !lodSettings.trisOf(0) && set.counts[0].canopy > lodBudget(); leafView.level = set.light ? 3 : set.shape;
    }
    if (!building) set.steps = lodSettings.steps();
    level = state.mode === LOD_AUTO ? byDistance() : Math.min(state.mode, set.steps.length - 1);
    if (!set.meshes[level]) { set.meshes[level] = meshesOf(level); scene.add(...set.meshes[level]); }
    if (level !== shown || veiled !== leavesVeiled()) { shown = level; dress(); }
    hideTree(set.meshes[level].length > 0, !!(set.steps[level].tris || set.steps[level].card)); name(set.steps[level].name, Math.round(set.counts[level].all));
    tell((level === 0 && set.light ? 'スマホでは重すぎるので、LOD0の葉・花は軽い形で映しています。' : '') + (uvChecker.cells && set.steps[level].card ? 'インポスターは木を写した画像なので、UVチェッカーは出ません。' : ''));
  }
  // 高品質の静止画（176）で、視点が動いたときに呼ぶ。距離で切り替える表示なら、LOD も選び直す
  function follow(k){ back = k; show(); }

  /* ---------- 表示の帯 ---------- */
  function bar(){
    if (!seg) return;
    const n = lodSettings.value.steps.length, items = [[LOD_OFF, '制作用', '制作用モデル'], [LOD_AUTO, '自動', '距離に合わせて切り替わる LOD'], ...Array.from({ length: n }, (_, i) => [i, '' + i, 'LOD' + i])];
    if (lodSettings.value.card) items.push([n, 'IMP', 'インポスター']);
    const make = ([mode, text, title]) => {
      const b = K.el('button', { type: 'button', textContent: text, title: title + 'を表示', onclick: () => { state.auto = mode === LOD_AUTO; if (!state.auto) state.pick = mode; bar(); invalidate(); } });
      b.setAttribute('aria-label', title); b.setAttribute('aria-pressed', String(state.mode === mode)); return b;
    };
    const at = [...seg.querySelectorAll('button')].indexOf(document.activeElement), list = items.map(make);
    seg.replaceChildren(list[0], K.el('span', { className: 'lodtag', textContent: 'LOD' }), ...list.slice(1)); list[at]?.focus();
  }

  /* ---------- LOD設定のページ ---------- */
  // 物差しの左からの位置（%）と距離。遠いほど詰めた目盛りにする
  const across = d => 100 * Math.min(1, Math.log1p(d / 6) / Math.log1p(LOD_FAR / 6)), along = x => 6 * Math.expm1(x / 100 * Math.log1p(LOD_FAR / 6));
  let ruler = null, needle = null, grid = null;
  // 境目のつまみ。隣の LOD を追い越さない
  function knob(i){
    const b = K.el('button', { type: 'button' }, K.el('span')), put = d => {
      const from = lodSettings.starts(), low = i > 1 ? from[i-1] * 1.05 + .2 : 1, high = i < from.length - 1 ? from[i+1] * .95 - .1 : LOD_FAR;
      lodSettings.setFrom(i, Math.min(high, Math.max(low, d)));
    };
    b.onpointerdown = e => { b.setPointerCapture(e.pointerId); };
    b.onpointermove = e => { if (!b.hasPointerCapture(e.pointerId)) return; const r = ruler.getBoundingClientRect(); put(along(100 * Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)))); };
    b.onkeydown = e => { const k = { ArrowLeft: 1 / 1.05, ArrowRight: 1.05 }[e.key]; if (k) { e.preventDefault(); put(lodSettings.starts()[i] * k); } };
    return b;
  }
  function measure(){
    const from = lodSettings.starts(), n = lodSettings.value.steps.length;
    if (ruler.querySelectorAll('i').length !== from.length) ruler.replaceChildren(...from.map(() => K.el('i')), ...from.slice(1).map((_, i) => knob(i + 1)), needle);
    ruler.querySelectorAll('i').forEach((e, i) => { e.textContent = i === n ? 'IMP' : i; e.style.left = across(from[i]) + '%'; e.style.width = across(from[i+1] ?? LOD_FAR) - across(from[i]) + '%'; });
    ruler.querySelectorAll('button').forEach((b, k) => { const i = k + 1, d = Math.round(from[i]); b.style.left = across(from[i]) + '%'; b.firstChild.textContent = d; b.setAttribute('aria-label', (i === n ? 'インポスター' : 'LOD' + i) + 'を使い始める距離 ' + d + ' m'); });
  }
  // 数を確定するたびに表を作り直さず、値だけを入れ直す（入力中の欄から出ないように）
  function settings(page){
    const { value } = lodSettings, how = K.group(page, '切り替わる距離（m）'), numbers = K.group(page);
    ruler = K.el('div', { className: 'ruler' }); needle = K.el('u', { hidden: true }); grid = K.el('table', { className: 'lodset' });
    how.append(ruler, status); numbers.append(grid);
    const box = (label, set) => { const e = K.el('input', { type: 'text', inputMode: 'decimal', onchange: () => { const x = e.value.normalize('NFKC').replace(/[,\s]/g, ''); set(x === '' ? null : +x); } }); e.setAttribute('aria-label', label); return e; };
    let rows = [];
    function lay(){
      rows = lodSettings.steps().map(({ name: text }, i) => {
        const card = i === value.steps.length;
        return { text, card, tris: card ? null : box(text + ' のポリゴン数', x => Number.isNaN(x) ? paint() : lodSettings.setTris(i, x)), from: i ? box(text + ' を使い始める距離（m）', x => x ? lodSettings.setFrom(i, x) : paint()) : null };
      });
      rows[0].tris.placeholder = '減らさない';
      grid.replaceChildren(K.el('tr', {}, ...['LOD', 'ポリゴン数', '距離（m）'].map(textContent => K.el('th', { textContent }))),
        ...rows.map(r => K.el('tr', {}, K.el('td', { textContent: r.text }, r.card && K.el('small', { textContent: '（IMP）' })), K.el('td', {}, r.tris ?? '2'), K.el('td', {}, r.from ?? '0'))));
    }
    const num = K.el('b'), less = K.button(null, '', () => lodSettings.setCount(value.steps.length - 1), { icon: 'minus', title: 'LODを減らす', cls: 'soft' }), more = K.button(null, '', () => lodSettings.setCount(value.steps.length + 1), { icon: 'plus', title: 'LODを増やす', cls: 'soft' });
    numbers.append(K.el('div', { className: 'row' }, K.el('span', { textContent: 'LODの数' }), K.el('span', { className: 'step' }, less, num, more)),
      K.el('p', { className: 'sub', textContent: '数字を押すと入力できます。LOD0を空にすると、ポリゴンを減らしません。距離は、縦の画角' + LOD_FOV + '°のカメラで測った目安です。この設定は、FBXの「ゲーム用」の書き出しにも使います。' }));
    const back = K.button(numbers, '標準の設定に戻す', () => lodSettings.reset(), { icon: 'back' });
    // 描き方を変えると、LOD ごとのポリゴン数も変わる
    const styles = K.el('div', { className: 'style', role: 'group' }), picks = Object.entries(LEAF_STYLES).map(([k, st]) => { const b = K.el('button', { type: 'button', onclick: () => lodSettings.setLeaf(k) }, st.label, K.el('small', { textContent: st.note })); styles.append(b); return [b, k]; });
    const drawing = K.group(page, '葉・花の描き方'); drawing.append(styles);
    const shapeCtl = K.select(drawing, value, 'shape', { label: 'LOD0の葉・花', options: { '近景の形': 2, '軽い形（約半分）': 3 }, onChange: () => lodSettings.done() });
    const cards = K.group(page);
    ctls = [shapeCtl, K.toggle(cards, value, 'card', { label: '最後にインポスターを使う', onChange: () => lodSettings.done() })];
    // スマホでは、4096 はメモリに収まらないことがあるので選べない
    const sizes = CARD_SIZES.filter(n => n <= 2048 || !isMobile() || n === value.cardSize);
    const cardCtls = [K.select(cards, value, 'cardGrid', { label: '撮影する向き', options: Object.fromEntries(CARD_GRIDS.map(n => [n + ' × ' + n, n])), onChange: () => lodSettings.done() }),
      K.select(cards, value, 'cardSize', { label: '画像の大きさ', options: Object.fromEntries(sizes.map(n => [n + ' × ' + n, n])), onChange: () => lodSettings.done() })];
    const cardNote = K.el('p', { className: 'sub' }); cards.append(cardNote); ctls.push(...cardCtls);
    function paint(){
      const n = value.steps.length;
      if (rows.length !== n + value.card || rows.at(-1).card !== value.card) { if (state.pick >= n + value.card) state.pick = n + value.card - 1; lay(); }
      const starts = lodSettings.starts();
      rows.forEach((r, i) => {
        for (const [e, text] of [[r.tris, r.tris && (lodSettings.trisOf(i)?.toLocaleString('ja-JP') ?? '')], [r.from, String(metres(starts[i]))]]) if (e && e !== document.activeElement && e.value !== text) e.value = text;
      });
      num.textContent = n; less.disabled = n < 2; more.disabled = n >= LOD_MAX; back.disabled = lodSettings.standard;
      for (const [b, k] of picks) b.setAttribute('aria-pressed', String(k === value.leaf));
      for (const c of cardCtls) c.show(value.card);
      cardNote.hidden = !value.card; cardNote.textContent = '1方向の絵は' + cardLook().cell + '×' + cardLook().cell + '画素、メモリは木1種類で約' + cardMemory(value.cardSize) + '（圧縮時）です。向きが多いほど回り込みが滑らかに、絵が大きいほど細かく映ります。';
      ctls.forEach(c => c.update()); shapeCtl.show(lodSettings.trisOf(0) === null && P.leaves && !lodSettings.style());
      measure(); bar();
    }
    lodSettings.onChange = () => { document.activeElement?.closest?.('.lodset') && document.activeElement.blur(); paint(); invalidate(); };
    return paint;
  }
  let paint = () => {}, painted = '';
  function mount(page, box){
    seg = box; status = K.el('p', { className: 'sub' });
    paint = settings(page);
    parts = K.section(page, 'LODごとの内訳'); table = K.el('table', { className: 'lodsteps' }); wait = K.el('p', { className: 'sub', textContent: '木ができると数えます。' });
    parts.append(wait, table, K.el('p', { className: 'sub', textContent: '「重なり」は、葉が見える所を平均で何回描くかです。少ないほど、大きく写したときに軽くなります。' }));
    K.section(page, 'この木の詳しい数').append(K.el('dl', { id: 'stats', className: 'stats' }));
    paint();
  }
  return { set full(n){ full = n; }, update, pause, follow, recheck, mount, state, bar, get count(){ return count; }, get level(){ return shown; }, get ready(){ return !!set; },
    get waiting(){ return state.mode !== LOD_OFF && shown < 0; },   // 選んだ LOD を、まだ画面に出せていない
    get name(){ return shown < 0 ? '制作用モデル' : set.steps[shown].name; },
    get chunks(){ return shown < 0 || !set.meshes[shown].length; } };   // 葉・花を、区画（112）のまま見せているか
})();
