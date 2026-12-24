/* ---------- スライダーを動かしている間の簡易表示 ----------
   木の形を変えるスライダーをドラッグしている間は、骨格（generate）だけを Worker で作り、
   節間ごとの細い円柱で表示する。枝のメッシュ・葉は作らないので、骨格が使い回せる値なら
   0.1秒ほどで追従する（樹齢・密度・シードは成長をやり直すので1秒ほど）。
   根（根を表示しているとき）は本番と同じ育て方で、幹の近くは1枚の面、先は同じ円柱で描く。作り直すのは根が変わるときだけ（087 の previewRoots）。
   つまみを離すと今までどおりの生成が始まり、完成した木と入れ替えるまでこの表示を残す。
   簡易表示の枝と葉の板も影を落とす（環境 → 表示 → 影）。
   起動直後・「別のシード」・樹種の切り替えなど、ふつうの生成でも骨格ができた時点で同じ表示を出す（show）。
   葉・花は本番と同じ配置に色だけの板を置く（葉の表示を切っているときは出さない）。
   Worker は 131 の sideWorker（本番の骨格も同じ Worker で作るので、成長の結果を使い回せる）。使えないときは、このスレッドで作る。
   ただし成長をやり直す値（樹齢・シード・密度）は画面が止まるので、離したときの生成だけにする。 */
const treePreview = (() => {
  let localTimer = 0, seq = 0, sentId = 0, valid = 0, waiting = null, mesh = null;
  const HEAVY = new Set(['age', 'seed', 'density']);   // 成長のやり直しになる値
  const NOTE = '簡易表示中。離すと木を作り直します';
  const NONE = 'この値は簡易表示が使えません。離すと木を作り直します';
  const BUILDING = '簡易表示中。枝と葉を作っています…';
  const WAIT = '簡易表示を準備中…（離すと木を作り直します）';
  const geo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x6b5a4a, roughness: 1 });
  // 根元の面（088 の rootRelief）
  let foot = null;
  function drawFoot(base){
    if (!base) { if (foot) foot.visible = false; return; }
    if (!foot) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(base.length), 3)); g.setIndex(reliefIndex());
      foot = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide }));
      foot.frustumCulled = false; foot.castShadow = foot.receiveShadow = true;
      scene.add(foot);
    }
    foot.geometry.attributes.position.array.set(base);
    foot.geometry.attributes.position.needsUpdate = true;
    foot.geometry.computeVertexNormals();
    foot.visible = true;
  }
  // このスレッドで骨格を作る（Worker が使えないとき）。1フレーム待って、最新の値だけを作る
  function local(){
    if (localTimer) return;
    localTimer = requestAnimationFrame(() => setTimeout(() => {
      localTimer = 0;
      const p = waiting; waiting = null;
      if (!p || p.quiet) return;
      const id = ++seq, keep = {};
      for (const k of Object.keys(p.over)) { keep[k] = P[k]; P[k] = p.over[k]; }
      try { const Q = derive(P), t = generate(Q, true); if (id > valid) draw(withLeaves(skeletonMatrices(t, Q), t, Q)); }
      catch (e) { console.error(e); }
      finally { Object.assign(P, keep); }
      if (waiting) local();
    }, 0));
  }
  // 本番の木（枝・根・葉）の表示を切り替える
  function showTree(on){
    if (trunk) trunk.visible = on;
    syncLeavesShown(); petals.sync();
    shadowDirty = true;
  }
  /* ---------- 葉・花の簡易表示 ----------
     本番と同じ配置に、遠景用の形（110 の4段目）を色だけで置く。テクスチャ・風は省く */
  let cards = null, cardKey = '';
  const cardMat = new THREE.MeshStandardMaterial({ color: 0x4f8a3c, roughness: 0.9, side: THREE.DoubleSide });
  const blooming = () => P.species === 'サクラ' && P.blossom;
  function withLeaves(r, t, Q){
    r.leaves = P.leaves ? leafCardMatrices(leafMatrices(t, Q)) : new Float32Array(0);
    return r;
  }
  function drawCards(arr){
    const n = arr.length / 16;
    if (!n) { if (cards) cards.visible = false; return; }
    const key = P.species + ':' + blooming();
    if (!cards || cards.instanceMatrix.count < n || key !== cardKey) {
      if (cards) { scene.remove(cards); cards.geometry.dispose(); cards.dispose(); }
      cards = new THREE.InstancedMesh(sprigLod(speciesLeafGeo(), 4), cardMat, Math.ceil(n * 1.3));
      cards.frustumCulled = false; cards.castShadow = cards.receiveShadow = true;
      scene.add(cards);
      cardKey = key;
    }
    cards.instanceMatrix.array.set(arr);
    cards.instanceMatrix.needsUpdate = true;
    cards.count = n;
    recolor();
    cards.visible = !leavesVeiled();
    shadowDirty = true;   // 影マップは自動で描き直さないので、形が変わるたびに描き直す
  }
  // テクスチャなし表示では本番と同じ無彩色（100-materials.js の PLAIN_COLOR）
  function recolor(){
    if (P.textures) { mat.color.set(P.barkColor).multiplyScalar(1.2); cardMat.color.set(blooming() ? 0xf3c9d6 : P.leafColor); }
    else { mat.color.set(PLAIN_COLOR); cardMat.color.set(PLAIN_COLOR); }
    foot?.material.color.copy(mat.color);
  }
  // 簡易表示では前の木や初期値の影カメラを使わず、毎回いまの骨格に合わせる。
  let previewShadow = false;
  function draw(d, note = NOTE){
    if (!d.live || !previewShadow) fitShadow(d.top, 2 * (d.radius + P.leafSize));
    previewShadow = true;
    if (!mesh || mesh.instanceMatrix.count < d.count) {
      if (mesh) { scene.remove(mesh); mesh.dispose(); }
      mesh = new THREE.InstancedMesh(geo, mat, Math.ceil(d.count * 1.3));
      mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    }
    mesh.instanceMatrix.array.set(d.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.count = d.count;
    shadowDirty = true;
    drawFoot(d.base);
    recolor();
    mesh.visible = true;
    // 本物の葉がもう出ている木なら、色だけの板には戻さない
    if (d.tree && d.tree === earlyTree) { if (cards) cards.visible = false; }
    else { dropEarlyLeaves(); drawCards(d.leaves || new Float32Array(0)); }
    showTree(false);
    $('msg').textContent = note;
  }
  // 生成の途中（骨格ができて、枝のメッシュを待つ間）に骨格を見せる。起動直後や「別のシード」でも、すぐ形が分かる
  // d は growTree（131）の結果
  function show(d, note = BUILDING){
    waiting = null; valid = ++seq;
    try { draw({ ...d, leaves: d.pack?.m }, note); } catch (e) { console.error(e); }
  }
  // 本物の葉を、幹のメッシュより先に出す（130）。板と入れ替える
  function foliage(made, T){
    previewLeaves(made, T);
    if (cards) cards.visible = false;
    showTree(false);
  }
  // 成長の再生（160）が自分の枝を描く間、簡易表示の枝・根元・板だけを隠す
  function hide(){ for (const m of [mesh, cards, foot]) if (m) m.visible = false; }
  async function send(){
    const p = waiting, id = sentId = ++seq; waiting = null;
    if (p.quiet) valid = id;   // 温めるだけの依頼は表示しない
    try {
      const d = await sideWorker.ask({ preview: true, p: p.p, leaf: !p.quiet && P.leaves });
      if (id > valid) draw(d);
    } catch (e) {
      console.error(e);
      if (sideWorker.broken && id > valid) waiting ||= p;   // Worker が止まった。送ってあった依頼はこのスレッドで作り直す
    }
    sentId = 0;
    if (waiting) if (sideWorker.broken) local(); else send();
  }
  // ドラッグ中の値で骨格を作る。前の依頼が終わるまでは最新の値だけを待たせる
  function request(over){
    stopGrowth();
    if (sideWorker.broken && Object.keys(over).some(k => HEAVY.has(k))) { $('msg').textContent = NONE; return; }
    if (!(mesh && mesh.visible)) $('msg').textContent = WAIT;
    waiting = { p: { ...P, ...over }, over };
    if (sideWorker.broken) local();
    else if (!sentId) send();
  }
  // つまみを離した。待っている依頼と、作りかけの結果は捨てる。値が変わっていなければ元の表示へ戻す
  function end(changed){
    waiting = null; valid = seq;
    if (!changed) clear();
  }
  // 本番の木ができた・中止した：簡易表示を消して、本番の木を見せる
  function clear(){
    waiting = null; valid = seq;
    hide(); dropEarlyLeaves();
    if ([NOTE, WAIT, NONE, BUILDING].includes($('msg').textContent)) $('msg').textContent = '';
    if (previewShadow && tree) {
      let top = 0;
      for (const y of tree.py) top = Math.max(top, y);
      if (Number.isFinite(tree.width)) fitShadow(top, tree.width);
    }
    previewShadow = false;
    showTree(true);
  }
  // 候補の骨格を使って木を作ったあと（sideWorker は育てていない）、同じ値で骨格だけを作っておく（結果は使わない）。
  // 成長の結果が Worker に残るので、次にドラッグしたときの最初の表示が速くなる
  function warm(){
    if (sideWorker.broken || sentId || waiting) return;
    waiting = { p: { ...P }, over: {}, quiet: true }; send();
  }
  // スライダーの onDrag にそのまま渡せる形
  // 別のシードには造形の編集を引き継がない（145 の changeSeed）
  const drag = key => (v, changed) => v === null ? end(changed) : request({ ...(key === 'seed' && v !== P.seed ? JSON.parse(treeProject.NO_EDITS) : {}), [key]: v });
  // 造形の編集中（157）：この画面で計算した骨格と葉をそのまま見せる。待っている依頼と作りかけの結果は捨てる
  function live(d){ waiting = null; valid = ++seq; draw({ ...d, live: true }, NOTE); }
  // 葉を隠す・戻す（130 の veilLeaves）
  function veil(){ if (cards) cards.visible = !leavesVeiled() && !!mesh?.visible && P.leaves && !earlyTree; }
  return { request, live, veil, end, clear, warm, show, foliage, hide, drag, recolor, get shown(){ return !!(mesh && mesh.visible); } };
})();
