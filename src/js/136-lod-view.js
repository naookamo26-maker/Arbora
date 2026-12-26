/* ---------- LOD を画面で確かめる ----------
   環境 → LOD。制作用モデル（葉・花は距離で細かさが変わる）のほかに、書き出す LOD を1つずつ見る表示と、
   距離に合わせてゲームと同じように切り替わる表示を選べる。段の数、ポリゴン数、切り替わる距離もここで決める（132）。各 LOD の三角形の数は「詳細」に一覧で出す。
   いま表示しているモデルの名前と三角形の数は、状態バー（#modelNow）にいつも出す。
   元の木（幹・苔・葉の区画）は visible を変えず、レイヤーだけ外して隠す。visible は簡易表示や造形が使っているため */
const LOD_OFF = -2, LOD_AUTO = -1;
const lodView = (() => {
  const state = { auto: false, pick: LOD_OFF, get mode(){ return this.auto ? LOD_AUTO : this.pick; } }, HIDDEN = 5;
  let set = null;        // { trunk, chunks, leaves, meshes: [段ごとの Mesh の配列] }
  let level = 0, shown = -1, waiting = false, status = null, table = null, wait = null, listed, asked = null, ctls = [];
  const { height } = lodSettings;
  // 段 L のメッシュ。木部は画面の幹と同じ骨、葉・花は画面と同じ材質で描くので、同じように揺れる
  function meshesOf(L){
    const step = set.steps[L], out = [];
    if (step.card) { out.push(cardMesh(set.card)); return out; }
    if (P.leaves && leaves && (step.tris || step.leaf)) {
      const canopy = sprigMesh(leaves, sprigsFor(leaves, step), leafMat);
      canopy.castShadow = canopy.receiveShadow = true; out.push(canopy);
    }
    if (!step.tris) return out;   // 木部を減らさない段は、画面の幹と苔をそのまま見せる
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
  // UVチェッカーを切り替えたとき（100 の updateChecker）、作ってある段の木部も貼り替える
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
  // 元の木の表示に戻す。葉の色を塗り直したとき（113-autumn.js）にも呼ぶ。次の update で、選んだ段に戻る
  function pause(){ if (shown !== -1 || set) { clear(); hideTree(false); leafView.level = -1; shadowDirty = true; } }
  const usable = () => trunk && tree && trunk.visible && !held && !growthShow.running && !leavesVeiled();
  function prepare(){
    if (waiting) return;
    waiting = true;
    const about = trunk;
    (async () => { await lodWood.get(); if (about === trunk && lodSettings.style()) await leafCards.get(); if (about === trunk && lodSettings.value.card) await impostor.get(); })()
      .catch(e => { console.error(e); state.auto = false; state.pick = LOD_OFF; ctls.forEach(c => c.update()); $('msg').textContent = 'LODモデルを作れませんでした：' + e.message; })
      .finally(() => { waiting = false; invalidate(); });
  }
  // 高品質の静止画（176）は、操作欄に隠れない所まで視点を離して開く。離した倍率 back の分は、段を選ぶ距離に数えない
  let back = 1;
  const share = () => height() / (2 * Math.max(.1, camera.position.distanceTo(V3(0, height() / 2, 0)) / back) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  // 距離で切り替える間は、木が最後の段に替わる大きさの半分に写る所まで離れられるようにする
  const REACH = controls.maxDistance, reach = on => { controls.maxDistance = on ? Math.max(REACH, height() / ((lodSettings.steps().at(-2)?.screen ?? .12) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2))) : REACH; };
  // 画面に写る木の高さの割合から段を選ぶ。境目で行き来しないよう、細かくするときは少し待つ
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
  // 「詳細」に出す一覧。開いたときに、まだなら木部を計算する（別の Worker なので操作は止まらない）。いま見えている LOD の行に印を付ける
  function list(){
    if ($('details').hidden) return;
    if ($('busy').classList.contains('on')) return;
    const cards = lodSettings.style(), about = usable() && (!cards || leafCards.ready) ? lodWood.ready : null, mark = about && about.steps.concat(lodSettings.value.shape, lodSettings.value.leaf, leaves, lodSettings.starts()).map(x => x?.uuid ?? x).join();
    if (!about && usable() && asked !== lodWood.key + lodSettings.value.leaf) {
      asked = lodWood.key + lodSettings.value.leaf; wait.textContent = 'LODモデルを作っています';
      Promise.all([lodWood.get(), cards && leafCards.get()]).then(() => { asked = null; invalidate(); }, e => { console.error(e); wait.textContent = 'LODモデルを作れませんでした'; });
    }
    if (mark !== listed) {
      listed = mark; table.hidden = !about; wait.hidden = !!about;
      if (about) {
        const steps = lodSettings.steps();
        const n = x => x === undefined ? '－' : Math.round(x).toLocaleString('ja-JP'), row = (tag, cells) => K.el('tr', {}, ...cells.map(textContent => K.el(tag, { textContent })));
        table.replaceChildren(row('th', ['LOD', 'ポリゴン', '幹・枝', P.species === 'サクラ' && P.blossom ? '花' : '葉', '葉の重なり', '距離']),
          ...countsOf().map((c, L) => row('td', [steps[L].name, n(c.all), n(c.wood), n(c.canopy), steps[L].card ? '－' : '…', metres(steps[L].from) + ' m〜'])));
        if (about) loads(steps, mark);
      }
    }
    [...table.rows].forEach((r, i) => r.classList.toggle('on', i > 0 && i - 1 === shown));
  }
  // 葉の重なりは描いて数えるので、段ごとに間を空けて入れる
  async function loads(steps, mark){
    for (const [L, step] of steps.entries()) {
      if (step.card) continue;
      await new Promise(done => setTimeout(done, 30)); if (listed !== mark || !usable()) return;
      const cell = table.rows[L + 1].cells[4]; cell.textContent = P.leaves && leaves ? leafCards.overlap(leaves, stepSprigs(leaves, step)).toFixed(1) + '回' : '－';
    }
  }
  // 状態バーに、いま表示しているモデルと三角形の数を出す。tris がなければ作成中
  let full = 0;   // 制作用モデルの三角形の数（130-rebuild.js が入れる）
  function name(text, tris){
    const now = $('modelNow'), line = tris === undefined ? text : tris ? text + '　△ ' + tris.toLocaleString('ja-JP') : '';
    if (now.textContent !== line) now.textContent = line;
    now.classList.toggle('making', tris === undefined);
  }
  const metres = d => d < 10 ? +d.toFixed(1) : Math.round(d);
  function tell(text){ if (status && status.textContent !== text) status.textContent = text; }
  // 毎コマ、葉の細かさを決める前に呼ぶ（180-loop.js）
  function update(){
    show(); list(); ctls[1].show(!state.auto);
    const now = [height(), P.leaves, P.species, P.blossom].join(); if (now !== painted) { painted = now; paint(); }   // 木の高さで決まる距離を入れ直す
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
    const cards = lodSettings.style(), key = [lodWood.key, lodSettings.value.card, lodSettings.value.leaf].join('|'), card = lodSettings.value.card ? impostor.ready : null;
    if (set && !building && (set.card !== card || set.wood !== lodWood.ready || set.trunk !== trunk || set.leaves !== (P.leaves && leaves) || set.key !== key)) { clear(); hideTree(false); }
    if (!set) {
      if (!lodWood.ready || lodSettings.value.card && !card || cards && !leafCards.ready) { prepare(); name('LODモデルを作っています'); tell('LODモデルを作っています'); return; }
      set = { trunk, leaves: P.leaves && leaves, key, card, wood: lodWood.ready, shape: 0, steps: [], meshes: lodSettings.steps().map(s => s.tris || s.card || s.leaf ? null : []) };
    }
    if (!building && set.shape !== lodSettings.value.shape) { set.shape = lodSettings.value.shape; set.counts = countsOf(); shadowDirty = true;
      // スマホのGPUは、三角形が多すぎると表示が壊れる（112）。LOD0 の葉・花だけ軽い形で映し、数は書き出す形のまま出す
      set.light = isMobile() && !cards && !lodSettings.trisOf(0) && set.counts[0].canopy > lodBudget(); leafView.level = set.light ? 3 : set.shape;
    }
    if (!building) set.steps = lodSettings.steps();
    level = state.mode === LOD_AUTO ? byDistance() : Math.min(state.mode, set.steps.length - 1);
    if (!set.meshes[level]) { set.meshes[level] = meshesOf(level); scene.add(...set.meshes[level]); }
    if (level !== shown) {
      set.meshes.forEach((list, L) => { for (const m of list ?? []) m.visible = L === level; });
      shown = level; shadowDirty = true; invalidate();
    }
    hideTree(set.meshes[level].length > 0, !!(set.steps[level].tris || set.steps[level].card)); name(set.steps[level].name, Math.round(set.counts[level].all));
    tell('いまは ' + set.steps[level].name + ' を表示しています。ゲームでは約' + metres(lodSettings.distanceAt(share())) + ' m 離れた大きさです。' + (level === 0 && set.light ? 'スマホでは重すぎるので、葉・花は軽い形で映しています。' : '') + (uvChecker.cells && set.steps[level].card ? 'インポスターは木を写した画像なので、UVチェッカーは出ません。' : ''));
  }
  // 高品質の静止画（176）で、視点が動いたときに呼ぶ。距離で切り替える表示なら、段も選び直す
  function follow(k){ back = k; show(); }
  // 段ごとの設定の表。数を確定するたびに作り直さず、値だけを入れ直す（入力中の欄から出ないように）
  function settings(parent){
    const { value } = lodSettings, count = { get n(){ return value.steps.length; }, set n(n){ lodSettings.setCount(n); } }, grid = K.el('table', { className: 'lodset' });
    const box = (label, set) => { const e = K.el('input', { type: 'text', inputMode: 'decimal', onchange: () => { const x = e.value.normalize('NFKC').replace(/[,\s]/g, ''); set(x === '' ? null : +x); } }); e.setAttribute('aria-label', label); return e; };
    let rows = [];
    function lay(){
      const names = lodSettings.steps().map(s => s.name);
      rows = names.map((text, i) => {
        const card = i === value.steps.length;
        return { tr: null, text, card, tris: card ? null : box(text + ' のポリゴン数', x => Number.isNaN(x) ? paint() : lodSettings.setTris(i, x)), from: i ? box(text + ' に切り替わる距離（m）', x => x ? lodSettings.setFrom(i, x) : paint()) : null };
      });
      if (rows[0].tris) rows[0].tris.placeholder = '減らさない';
      grid.replaceChildren(K.el('tr', {}, ...['LOD', 'ポリゴン数', '距離（m）'].map(textContent => K.el('th', { textContent }))),
        ...rows.map(r => K.el('tr', {}, K.el('td', { textContent: r.text }), K.el('td', {}, r.tris ?? '2'), K.el('td', {}, r.from ?? '0'))));
      pickCtl.options({ '制作用モデル（LODなし）': LOD_OFF, ...Object.fromEntries(names.map((s, i) => [s, i])) });
    }
    function paint(){
      if (rows.length !== value.steps.length + value.card || rows.at(-1).card !== value.card) { if (state.pick >= value.steps.length + value.card) state.pick = LOD_OFF; lay(); }
      const starts = lodSettings.starts();
      rows.forEach((r, i) => {
        for (const [e, text] of [[r.tris, r.tris && (lodSettings.trisOf(i)?.toLocaleString('ja-JP') ?? '')], [r.from, String(metres(starts[i]))]]) if (e && e !== document.activeElement && e.value !== text) e.value = text;
      });
      for (const c of cardCtls) c.show(value.card);
      cardNote.hidden = !value.card; cardNote.textContent = 'インポスターは、撮影の数が多いほど回り込んだときに滑らかで、1方向の絵が大きいほど細かく映ります。今は1方向が' + cardLook().cell + '×' + cardLook().cell + '画素、メモリは木1種類で約' + cardMemory(value.cardSize) + '（圧縮時）です。';
      if (cardSizes) { const n = value.cardSize; cardSizes.textContent = value.card ? 'インポスターは板1枚に、' + n + '×' + n + 'の画像を1枚と、' + n / 2 + '×' + n / 2 + 'の画像を2枚使います。' : ''; }
      ctls.forEach(c => c.update()); shapeCtl.show(lodSettings.trisOf(0) === null && P.leaves && !lodSettings.style()); leafNote.textContent = LEAF_STYLES[value.leaf].note; back.show(!lodSettings.standard);
    }
    const pickCtl = ctls[1];
    // 描き方を変えると、段ごとのポリゴン数も変わる
    const leafPick = { get leaf(){ return value.leaf; }, set leaf(name){ lodSettings.setLeaf(name); } };
    ctls.push(K.select(parent, leafPick, 'leaf', { label: '葉・花の描き方', options: Object.fromEntries(Object.entries(LEAF_STYLES).map(([k, s]) => [s.label, k])) }));
    const leafNote = K.el('p', { className: 'hint lines' }); parent.append(leafNote);
    ctls.push(K.select(parent, count, 'n', { label: 'LODの段の数', options: Object.fromEntries(Array.from({ length: LOD_MAX }, (_, i) => [i ? (i + 1) + '段（LOD0〜' + i + '）' : '1段（LOD0だけ）', i + 1])) }),
      K.toggle(parent, value, 'card', { label: '最後にインポスターを使う', onChange: () => lodSettings.done() }));
    parent.append(grid);
    // スマホでは、4096 はメモリに収まらないことがあるので選べない
    const sizes = CARD_SIZES.filter(n => n <= 2048 || !isMobile() || n === value.cardSize);
    const cardCtls = [K.select(parent, value, 'cardGrid', { label: '撮影の数', options: Object.fromEntries(CARD_GRIDS.map(n => [n * n + '方向' + (n === 16 ? '（標準）' : ''), n])), onChange: () => lodSettings.done() }),
      K.select(parent, value, 'cardSize', { label: '画像の大きさ', options: Object.fromEntries(sizes.map(n => [n + '×' + n + (n === 2048 ? '（標準）' : ''), n])), onChange: () => lodSettings.done() })];
    const cardNote = K.el('p', { className: 'hint' }); parent.append(cardNote); ctls.push(...cardCtls);
    const shapeCtl = K.select(parent, value, 'shape', { label: 'LOD0の葉・花', options: { '近景の形（標準）': 2, '軽い形（約半分のポリゴン）': 3 }, onChange: () => lodSettings.done() }); ctls.push(shapeCtl);
    parent.append(K.el('p', { className: 'hint', textContent: '距離は、縦の画角' + LOD_FOV + '°のゲームのカメラで測った目安です。LOD0のポリゴン数は、空にすると減らしません。設定はFBXの「ゲーム用」の書き出しにも使い、次に開いたときも残ります。' }));
    const back = K.button(parent, 'LODの設定を標準に戻す', () => lodSettings.reset());
    lodSettings.onChange = () => { document.activeElement?.closest?.('.lodset') && document.activeElement.blur(); paint(); invalidate(); };
    return paint;
  }
  let paint = () => {}, painted = '', cardSizes = null;
  function mount(parent){
    ctls = [K.toggle(parent, state, 'auto', { label: '距離によって自動的にLODを切り替える', onChange: () => invalidate() }),
      K.select(parent, state, 'pick', { label: '表示するLOD', options: {}, onChange: () => invalidate() })];
    status = K.el('p', { className: 'hint' }); parent.append(status);
    paint = settings(parent);
    table = K.el('table', { className: 'lodsteps' }); wait = K.el('p', { className: 'hint', textContent: 'LODモデルを作っています' });
    $('details').prepend(K.el('p', { className: 'lodhead', textContent: 'LODごとのポリゴン数' }), wait, table, K.el('p', { className: 'hint', textContent: 'ポリゴンは三角形の数です。葉の重なりは、葉が見える所を平均で何回描くかで、少ないほど大きく写したときに軽くなります。距離は、環境タブの「LOD」で変えられます。' }), cardSizes = K.el('p', { className: 'hint' }));
    paint();
  }
  return { set full(n){ full = n; }, update, pause, follow, recheck, mount, state, get level(){ return shown; }, get ready(){ return !!set; },
    get waiting(){ return state.mode !== LOD_OFF && shown < 0; },   // 選んだ段を、まだ画面に出せていない
    get name(){ return shown < 0 ? '制作用モデル' : set.steps[shown].name; },
    get chunks(){ return shown < 0 || !set.meshes[shown].length; } };   // 葉・花を、区画（112）のまま見せているか
})();
