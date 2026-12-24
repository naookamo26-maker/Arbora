/* ---------- LOD を画面で確かめる ----------
   環境 → LOD。いつもの表示（葉・花は距離で細かさが変わる）のほかに、書き出す段を1つずつ見る表示と、
   距離に合わせてゲームと同じように切り替わる表示を選べる。
   元の木（幹・苔・葉の区画）は visible を変えず、レイヤーだけ外して隠す。visible は簡易表示や造形が使っているため */
const LOD_OFF = -2, LOD_AUTO = -1;
const lodView = (() => {
  const state = { mode: LOD_OFF }, HIDDEN = 5;
  let set = null;        // { trunk, chunks, leaves, meshes: [段ごとの Mesh の配列] }
  let level = 0, shown = -1, waiting = false, status = null, ctl = null;
  const height = () => tree.py.reduce((m, y) => Math.max(m, y), 0);
  // 段 L のメッシュ。木部は画面の幹と同じ骨、葉・花は画面と同じ材質で描くので、同じように揺れる
  function meshesOf(L){
    const step = LOD_STEPS[L], out = [];
    if (!step.screen) { if (impostor.ready) out.push(cardMesh(impostor.ready)); return out; }
    const g = lodWood.ready[L - 1];
    if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));   // 苔の材質は頂点の色を掛ける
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
  const usable = () => trunk && tree && trunk.visible && !held && !growthShow.running && !leavesVeiled();
  function prepare(){
    if (waiting) return;
    waiting = true;
    const about = trunk;
    (async () => { await lodWood.get(); if (about === trunk) await impostor.get(); })()
      .catch(e => { console.error(e); state.mode = LOD_OFF; ctl?.update(); $('msg').textContent = 'LODを作れませんでした：' + e.message; })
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
  const countOf = L => {
    if (!L) return triangleCount(trunk.geometry) + (mossMesh ? triangleCount(mossMesh.geometry) : 0) + (P.leaves && leaves ? leaves.geometry.userData.lods[3].count / 3 * leaves.count : 0);
    return (set?.meshes[L] ?? []).reduce((s, m) => s + triangleCount(m.geometry) * (m.isInstancedMesh ? m.count : 1), 0);
  };
  function tell(text){ if (status && status.textContent !== text) status.textContent = text; }
  // 毎コマ、葉の細かさを決める前に呼ぶ（180-loop.js）
  function update(){
    const on = state.mode !== LOD_OFF;
    reach(state.mode === LOD_AUTO && tree);
    // 見上げる向きのまま離れると地面の下に出て、木が空に浮いて見える
    if (state.mode === LOD_AUTO) camera.position.y = Math.max(camera.position.y, .02 * camera.position.distanceTo(controls.target));
    if (!on || !usable()) {
      if (shown !== -1 || set) { clear(); hideTree(false); leafView.level = -1; shadowDirty = true; }
      tell(on ? '木ができると表示します。' : ''); return;
    }
    if (set && (set.trunk !== trunk || set.leaves !== (P.leaves && leaves) || set.key !== MAT.key)) { clear(); hideTree(false); }
    if (!set) {
      leafView.level = 3;
      if (!lodWood.ready || !impostor.ready) { prepare(); tell('軽い形を計算中です。できるまでLOD0を表示します。'); return; }
      set = { trunk, leaves: P.leaves && leaves, key: MAT.key, meshes: LOD_STEPS.map((_, L) => L ? null : []) };
    }
    level = state.mode === LOD_AUTO ? byDistance() : state.mode;
    if (!set.meshes[level]) { set.meshes[level] = meshesOf(level); scene.add(...set.meshes[level]); }
    if (level !== shown) {
      set.meshes.forEach((list, L) => { for (const m of list ?? []) m.visible = L === level; });
      shown = level; shadowDirty = true; invalidate();
    }
    hideTree(level > 0);
    const near = LOD_STEPS[level - 1]?.screen, far = LOD_STEPS[level].screen;
    tell(LOD_STEPS[level].name + '：三角形 ' + Math.round(countOf(level)).toLocaleString('ja-JP') + '。木の高さが画面の' +
      (near ? Math.round(near * 100) + '%より小さい' : '') + (near && far ? '、' : '') + (far ? Math.round(far * 100) + '%以上の' : '') + 'ときに使う段です（いま' + Math.round(share() * 100) + '%）。');
  }
  function mount(parent){
    ctl = K.select(parent, state, 'mode', { label: '表示する段', options: { 'いつもの表示': LOD_OFF, '距離で切り替え': LOD_AUTO, ...Object.fromEntries(LOD_STEPS.map((s, i) => [s.name, i])) }, onChange: () => invalidate() });
    status = K.el('p', { className: 'hint' }); parent.append(status);
  }
  return { update, mount, state, get level(){ return shown; }, get ready(){ return !!set; } };
})();
