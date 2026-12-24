/* ---------- LOD を画面で確かめる ----------
   環境 → LOD。いつもの表示（葉・花は距離で細かさが変わる）のほかに、書き出す LOD を1つずつ見る表示と、
   距離に合わせてゲームと同じように切り替わる表示を選べる。各 LOD の三角形の数は「詳細」に一覧で出す。
   いま表示しているモデルの名前と三角形の数は、状態バー（#modelNow）にいつも出す。
   元の木（幹・苔・葉の区画）は visible を変えず、レイヤーだけ外して隠す。visible は簡易表示や造形が使っているため */
const LOD_OFF = -2, LOD_AUTO = -1;
const lodView = (() => {
  const state = { auto: false, pick: LOD_OFF, get mode(){ return this.auto ? LOD_AUTO : this.pick; } }, HIDDEN = 5;
  let set = null;        // { trunk, chunks, leaves, meshes: [段ごとの Mesh の配列] }
  let level = 0, shown = -1, waiting = false, status = null, table = null, wait = null, listed, asked = null, ctls = [];
  const height = () => tree.py.reduce((m, y) => Math.max(m, y), 0);
  // 段 L のメッシュ。木部は画面の幹と同じ骨、葉・花は画面と同じ材質で描くので、同じように揺れる
  function meshesOf(L){
    const step = LOD_STEPS[L], out = [];
    if (!step.screen) { if (impostor.ready) out.push(cardMesh(impostor.ready)); return out; }
    const g = mossColors(lodWood.ready[L - 1]);
    const wood = new THREE.SkinnedMesh(g, LOD_WOOD_MATS);
    wood.boundingSphere = trunk.boundingSphere; wood.castShadow = wood.receiveShadow = true; wood.customDepthMaterial = trunk.customDepthMaterial;
    wood.bind(trunk.skeleton, trunk.bindMatrix); out.push(wood);
    if (P.leaves && leaves) {
      const canopy = sprigMesh(leaves, sprigsFor(leaves, step), leafMat);
      canopy.castShadow = canopy.receiveShadow = true; canopy.customDepthMaterial = leaves.customDepthMaterial;
      out.push(canopy);
    }
    return out;
  }
  function clear(){
    if (!set) return;
    for (const list of set.meshes) for (const m of list ?? []) { scene.remove(m); if (m.isInstancedMesh) { m.geometry.dispose(); m.dispose(); } }
    set = null; shown = -1;
  }
  // 元の木を隠す・戻す。作り直した木にも効くよう、毎回そろえる
  function hideTree(on){
    for (const m of [trunk, mossMesh, closeUp, ...leafChunks]) if (m) m.layers.set(on ? HIDDEN : 0);
  }
  // 元の木の表示に戻す。高品質の静止画（176）を開くときにも呼ぶ。次の update で、選んだ段に戻る
  function pause(){ if (shown !== -1 || set) { clear(); hideTree(false); leafView.level = -1; shadowDirty = true; } }
  const usable = () => trunk && tree && trunk.visible && !held && !growthShow.running && !leavesVeiled();
  function prepare(){
    if (waiting) return;
    waiting = true;
    const about = trunk;
    (async () => { await lodWood.get(); if (about === trunk) await impostor.get(); })()
      .catch(e => { console.error(e); state.auto = false; state.pick = LOD_OFF; ctls.forEach(c => c.update()); $('msg').textContent = 'LODモデルを作れませんでした：' + e.message; })
      .finally(() => { waiting = false; invalidate(); });
  }
  const share = () => height() / (2 * Math.max(.1, camera.position.distanceTo(V3(0, height() / 2, 0))) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  // 距離で切り替える間は、木がインポスターの大きさ（画面の3%）に写る所まで離れられるようにする
  const REACH = controls.maxDistance, reach = on => { controls.maxDistance = on ? Math.max(REACH, height() / (.06 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2))) : REACH; };
  // 画面に写る木の高さの割合から段を選ぶ。境目で行き来しないよう、細かくするときは少し待つ
  function byDistance(){
    const s = share(); let L = LOD_STEPS.findIndex(e => s >= e.screen);
    if (L < level && s < LOD_STEPS[level - 1].screen * 1.06) L = level;
    return L;
  }
  // 各 LOD の三角形の数 { wood, canopy }。画面の LOD0 は、地中の根も全部含む
  function countsOf(){
    const crown = (pick, count) => P.leaves && leaves ? triangleCount(sprigLod(leaves.geometry, pick)) * count : 0;
    return LOD_STEPS.map((step, L) => {
      if (!step.screen) return { all: 2 };
      const wood = L ? triangleCount(lodWood.ready[L - 1]) : triangleCount(trunk.geometry) + (mossMesh ? triangleCount(mossMesh.geometry) : 0);
      const pick = L && P.leaves && leaves ? sprigsFor(leaves, step) : null, canopy = L ? crown(pick?.level ?? 0, pick?.ids.length ?? 0) : crown(3, leaves?.count ?? 0);
      return { wood, canopy, all: wood + canopy };
    });
  }
  // 「詳細」に出す一覧。開いたときに、まだなら木部を計算する（別の Worker なので操作は止まらない）。いま見えている LOD の行に印を付ける
  function list(){
    if ($('details').hidden) return;
    const about = usable() ? lodWood.ready : null;
    if (!about && usable() && asked !== trunk) {
      asked = trunk; wait.textContent = 'LODモデルを作っています';
      lodWood.get().then(() => { asked = null; invalidate(); }, e => { console.error(e); wait.textContent = 'LODモデルを作れませんでした'; });
    }
    if (about !== listed) {
      listed = about; table.hidden = !about; wait.hidden = !!about;
      if (about) {
        const n = x => x === undefined ? '－' : Math.round(x).toLocaleString('ja-JP'), row = (tag, cells) => K.el('tr', {}, ...cells.map(textContent => K.el(tag, { textContent })));
        table.replaceChildren(row('th', ['LOD', 'ポリゴン', '幹・枝', P.species === 'サクラ' && P.blossom ? '花' : '葉', '木の大きさ']),
          ...countsOf().map((c, L) => row('td', [LOD_STEPS[L].name, n(c.all), n(c.wood), n(c.canopy), LOD_STEPS[L].screen ? Math.round(LOD_STEPS[L].screen * 100) + '%以上' : Math.round(LOD_STEPS[L - 1].screen * 100) + '%未満'])));
      }
    }
    [...table.rows].forEach((r, i) => r.classList.toggle('on', i > 0 && i - 1 === shown));
  }
  // 状態バーに、いま表示しているモデルと三角形の数を出す。tris がなければ作成中
  let full = 0;   // いつもの表示の三角形の数（130-rebuild.js が入れる）
  function name(text, tris){
    const now = $('modelNow'), line = tris === undefined ? text : tris ? text + '　△ ' + tris.toLocaleString('ja-JP') : '';
    if (now.textContent !== line) now.textContent = line;
    now.classList.toggle('making', tris === undefined);
  }
  function tell(text){ if (status && status.textContent !== text) status.textContent = text; }
  // 毎コマ、葉の細かさを決める前に呼ぶ（180-loop.js）
  function update(){ show(); list(); ctls[1].show(!state.auto); }
  function show(){
    const on = state.mode !== LOD_OFF;
    reach(state.mode === LOD_AUTO && tree);
    // 見上げる向きのまま離れると地面の下に出て、木が空に浮いて見える
    if (state.mode === LOD_AUTO) camera.position.y = Math.max(camera.position.y, .02 * camera.position.distanceTo(controls.target));
    if (!on || !usable()) {
      pause(); name('いつもの表示', full);
      tell(on ? '木ができると表示します。' : ''); return;
    }
    if (set && (set.trunk !== trunk || set.leaves !== (P.leaves && leaves) || set.key !== MAT.key)) { clear(); hideTree(false); }
    if (!set) {
      leafView.level = 3;
      if (!lodWood.ready || !impostor.ready) { prepare(); name('LODモデルを作っています'); tell('LODモデルを作っています'); return; }
      set = { trunk, leaves: P.leaves && leaves, key: MAT.key, counts: countsOf(), meshes: LOD_STEPS.map((_, L) => L ? null : []) };
    }
    level = state.mode === LOD_AUTO ? byDistance() : state.mode;
    if (!set.meshes[level]) { set.meshes[level] = meshesOf(level); scene.add(...set.meshes[level]); }
    if (level !== shown) {
      set.meshes.forEach((list, L) => { for (const m of list ?? []) m.visible = L === level; });
      shown = level; shadowDirty = true; invalidate();
    }
    hideTree(level > 0); name(LOD_STEPS[level].name, Math.round(set.counts[level].all));
    tell('いまは ' + LOD_STEPS[level].name + ' を表示しています。木の大きさは画面の高さの' + Math.round(share() * 100) + '%です。');
  }
  function mount(parent){
    ctls = [K.toggle(parent, state, 'auto', { label: '距離によって自動的にLODを切り替える', onChange: () => invalidate() }),
      K.select(parent, state, 'pick', { label: '表示するLOD', options: { 'いつもの表示': LOD_OFF, ...Object.fromEntries(LOD_STEPS.map((s, i) => [s.name, i])) }, onChange: () => invalidate() })];
    status = K.el('p', { className: 'hint' }); parent.append(status);
    table = K.el('table', { className: 'lodsteps' }); wait = K.el('p', { className: 'hint', textContent: 'LODモデルを作っています' });
    $('details').prepend(K.el('p', { className: 'lodhead', textContent: 'LODごとのポリゴン数' }), wait, table, K.el('p', { className: 'hint', textContent: 'ポリゴンは三角形の数です。木の大きさは、画面の高さに対する割合で、自動で切り替わる目安です。インポスターは板1枚に、2048×2048の画像を3枚使います。' }));
  }
  return { set full(n){ full = n; }, update, pause, mount, state, get level(){ return shown; }, get ready(){ return !!set; } };
})();
