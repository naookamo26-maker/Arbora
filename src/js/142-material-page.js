/* ---------- 「材質」のページ ----------
   樹皮・苔・葉を、使われている場所ごとに選ぶ（左の一覧からも選べる）。場所を選ぶと、木のその部分が少しの間だけ青く光る（080 の uWhere）。
   場所ごとに、画像（Base Color・Normal・Roughness・AO）を並べる。押すと大きく見られ（141）、その画像だけを木に貼ることも（uShow）、1枚ずつ差し替えることもできる（101）。
   UVチェッカーとワイヤーフレームも、ここで切り替える */
const materialPage = (() => {
  const KINDS = [['map', 'Base Color', 'sRGB'], ['normalMap', 'Normal', 'OpenGL の向き'], ['roughnessMap', 'Roughness', 'ORM の G'], ['aoMap', 'AO', 'ORM の R']];
  // 場所ごとの材質。[101 の番号, 名前, 材質]。樹皮は若い順
  const PLACES = { bark: [['bark3', '若い樹皮', BARK_MATS[3]], ['bark2', 'やや若い樹皮', BARK_MATS[2]], ['bark1', 'やや古い樹皮', BARK_MATS[1]], ['bark0', '古い樹皮', BARK_MATS[0]], ['cut', '切り口', cutMat], ['dead', '枯れ枝', deadMat]],
    moss: [['moss', '苔', mossFullMat], ['mossBlade', '苔の毛', mossBladeMat]], leaf: [['leaf', '葉', leafMat]] };
  const matsOf = ([slot, , m]) => slot === 'moss' ? MOSS_MATS.filter(x => x !== mossBladeMat) : [m];   // 苔は、縁と濃い所で同じ画像を使う
  // slot：選んでいる場所（null は全部を並べる）、seen：いま1枚だけ木に貼っている画像の種類、zoomed：大きく見ている画像の種類
  let part = null, slot = null, seen = null, zoomed = 'map';
  const where = { keep: false, flash: 0 };   // 使われている場所の表示。keep：出したままにする、flash：選んだ直後だけ出すタイマー
  matUI.append(UI.matPick);
  const empty = K.group(matUI), mossBox = K.group(matUI), spotBox = K.group(matUI, '使われている場所'), maps = K.group(matUI, '画像'), check = K.group(matUI, '確かめる');
  empty.append(K.el('p', { className: 'sub' }));
  K.toggle(mossBox, P, 'mossEnabled', { label: '苔を生成', onChange: re });
  K.slider(mossBox, P, 'mossHeight', { min: .2, max: 4, step: .1, label: '苔が届く高さ（m）', def: () => 1.8, onChange: re });
  K.slider(mossBox, P, 'mossDensity', { min: 0, max: 150, step: 5, label: '苔の密度', def: () => 100, onChange: re });
  const spots = K.el('div', { className: 'spots' }), area = K.el('p', { className: 'sub' }), rows = K.el('div', { className: 'maps' }), note = K.el('p', { className: 'sub' });
  spotBox.append(spots, area);
  const keepCtl = K.toggle(spotBox, where, 'keep', { label: '木の上で青く示す', onChange: () => light() });
  const normal = K.button(null, '通常の表示に戻す', () => look(null), { cls: 'main wide' });
  maps.append(rows, normal, note);
  // 表示だけの切り替え。木は作り直さない
  K.choice(check, uvChecker, 'cells', { label: 'UVチェッカー', options: [['オフ', 0], ['3', 3], ['6', 6], ['12', 12]], onChange: updateChecker });
  K.toggle(check, P, 'wire', { label: 'ワイヤーフレーム', onChange: applyShading });
  K.toggle(check, P, 'textures', { label: 'テクスチャ', onChange: () => { applyTextures(); treePreview.recolor(); petals.recolor(); paint(); } });

  function look(kind){
    seen = kind; U.uShow.value = kind ? 1 + MAP_KINDS.indexOf(kind) : 0;
    shadowDirty = true; invalidate(); paint();
  }
  // 使われている場所を青くする
  function light(){
    const on = part && (where.keep || where.flash), mine = new Set(on ? PLACES[part].filter(x => !slot || x[0] === slot).flatMap(matsOf) : []);
    for (const x of Object.values(PLACES).flat().flatMap(matsOf)) (x.userData.mine ??= { value: 0 }).value = mine.has(x) ? 1 : 0;
    U.uWhere.value = !on ? 0 : part === 'leaf' ? 2 : 1; invalidate();
  }
  function rest(){ clearTimeout(where.flash); where.flash = 0; where.keep = false; keepCtl.update(); light(); }
  function flash(){ clearTimeout(where.flash); where.flash = setTimeout(() => { where.flash = 0; light(); }, 1600); light(); }
  // 画像の写し。粗さと AO は、使う色の成分だけを白黒で見せる
  function copy(t, kind, w = t.image.width, h = t.image.height){
    const c = K.el('canvas', { width: w, height: h }), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(t.image, 0, 0, w, h);
    if (kind !== 'roughnessMap' && kind !== 'aoMap') return c;
    const d = g.getImageData(0, 0, w, h), k = kind === 'aoMap' ? 0 : 1;
    for (let i = 0; i < d.data.length; i += 4) d.data[i] = d.data[i+1] = d.data[i+2] = d.data[i+k];
    g.putImageData(d, 0, 0); return c;
  }
  const sizeOf = t => t.image.width + '×' + t.image.height;
  function card([kind, name, space], t){
    const at = slotNow, swapped = mapSwap.has(at, kind);
    const see = K.el('button', { type: 'button', className: 'see', title: name + 'を大きく見る', innerHTML: K.icon('grow'), onclick: () => { zoomed = kind; enlarge(); } }); see.setAttribute('aria-label', see.title); see.prepend(copy(t, kind, 256, 256));
    const eye = K.el('button', { type: 'button', title: name + 'だけを木に表示', innerHTML: K.icon('eye'), onclick: () => look(seen === kind ? null : kind) }); eye.setAttribute('aria-label', eye.title); eye.setAttribute('aria-pressed', String(seen === kind));
    let swap;
    if (swapped) swap = K.button(null, '', () => mapSwap.clear(at, kind), { icon: 'back', title: name + 'を元の画像に戻す', cls: '' });
    else {
      const file = K.el('input', { type: 'file', accept: 'image/*' }); file.setAttribute('aria-label', name + 'の画像を差し替える');
      file.onchange = () => file.files[0] && mapSwap.set(at, kind, file.files[0]).catch(e => { console.warn(e); K.tell('画像を読み込めませんでした。PNG か JPEG を選んでください。'); });
      swap = K.el('label', { title: name + 'の画像を差し替える', innerHTML: K.icon('swap') }, file);
    }
    return K.el('div', { className: 'map' }, see, K.el('p', {}, name, K.el('small', { textContent: swapped ? '差し替え中' : space })), K.el('div', { className: 'two' }, eye, swap));
  }
  // 木部のうち、材質ごとの表面積（m²）。木が変わったときだけ測る
  let measured = null;
  function areas(){
    if (!trunk) return null;
    if (measured?.id === trunk.uuid) return measured;
    const g = trunk.geometry, p = g.attributes.position.array, ix = g.index.array, by = new Map(); let all = 0;
    for (const { start, count, materialIndex } of g.groups) {
      let s = 0;
      for (let i = start; i < start + count; i += 3) {
        const a = 3 * ix[i], b = 3 * ix[i+1], c = 3 * ix[i+2], x = p[b] - p[a], y = p[b+1] - p[a+1], z = p[b+2] - p[a+2], u = p[c] - p[a], v = p[c+1] - p[a+1], w = p[c+2] - p[a+2];
        s += Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) / 2;
      }
      all += s; by.set(LOD_WOOD_MATS[materialIndex], (by.get(LOD_WOOD_MATS[materialIndex]) ?? 0) + s);
    }
    return measured = { id: trunk.uuid, by, all };
  }
  const shareOf = m => { const a = areas(), s = a?.by.get(m); return s ? s < .01 * a.all ? '1%未満' : Math.round(100 * s / a.all) + '%' : ''; };
  // 木に使われている材質だけを並べる
  function used([, , m], part){
    if (!MAP_KINDS.some(k => m[k]?.image?.width)) return false;
    if (part === 'bark') return !!trunk?.geometry.groups.some(g => g.count && LOD_WOOD_MATS[g.materialIndex] === m);
    if (part === 'moss') return !!mossMesh?.geometry.groups.some(g => g.count && (MOSS_MATS[g.materialIndex] === mossBladeMat) === (m === mossBladeMat));
    return P.leaves;
  }
  // 左の一覧と、場所の並びに使う。share：木部の表面に占める割合
  const listOf = part => PLACES[part].filter(x => used(x, part)), places = part => listOf(part).map(([slot, name, m]) => ({ slot, name, share: part === 'bark' ? shareOf(m) : '' }));
  let mark = '', known = '', slotNow = null;   // slotNow：画像を並べている場所
  // 材質の画像は裏で届くので、変わったときだけ並べ直す（180 から毎コマ呼ぶ）
  function update(){
    const base = [P.textures, P.species, P.blossom, P.leaves, mapSwap.stamp, trunk?.uuid, mossMesh?.uuid];
    for (const list of Object.values(PLACES)) for (const [, , m] of list) for (const k of MAP_KINDS) base.push(m[k]?.image?.width ? m[k].uuid : '');
    const now = base.join(); if (now !== known) { known = now; UI.outline(); }
    if (!part) return;
    const next = [now, part, slot, seen].join(); if (next !== mark) { mark = next; draw(); }
  }
  function draw(){
    const list = listOf(part), here = list.find(x => x[0] === slot) ?? (list.length === 1 ? list[0] : null);
    empty.hidden = !!list.length; spotBox.hidden = !list.length; maps.hidden = !here; mossBox.hidden = part !== 'moss'; slotNow = here?.[0] ?? null;
    empty.firstChild.textContent = !P.textures ? '「テクスチャ」を入れると、使っている画像を見られます。' : part === 'moss' && !P.mossEnabled ? '苔を生成すると、使っている画像を見られます。' : part === 'leaf' && !P.leaves ? '葉・花を付けていない木です。' : 'この木では、まだ使っていません。';
    UI.title(materialName(part) + (here && list.length > 1 ? '：' + here[1] : ''));
    spots.hidden = !!here; area.hidden = !here;
    spots.replaceChildren(...here ? [] : list.map(([id, name, m]) => K.el('button', { type: 'button', title: name + 'の画像を見る', onclick: () => UI.go('mat', part, id) }, copy(m.map ?? m[MAP_KINDS.find(k => m[k]?.image?.width)], 'map', 96, 96), name, K.el('small', { textContent: part === 'bark' ? shareOf(m) : '' }))));
    if (!here) { rows.replaceChildren(); if (list.length) pictureView.close(); return; }
    area.textContent = part === 'bark' ? '幹と枝の表面の ' + shareOf(here[2]) : part === 'moss' ? '根元と幹のうち、苔の付いた所' : '木全体の' + materialName('leaf');
    rows.replaceChildren(...KINDS.filter(([k]) => here[2][k]?.image?.width).map(k => card(k, here[2][k[0]])));
    normal.show(!!seen);
    note.textContent = '画像を押すと、大きく見られます。目の印は、その画像だけを木に貼ります。' + (mapSwap.stamp ? '差し替えた画像は、FBX の書き出しにも使います。「保存」のファイルには入りません。' : '');
    if (pictureView.on) enlarge();
  }
  function enlarge(){
    const here = PLACES[part].find(x => x[0] === slotNow), name = materialName(part) + (listOf(part).length > 1 ? '：' + here[1] : '');
    pictureView.show(name, KINDS.filter(([k]) => here[2][k]?.image?.width).map(([k, text, space]) => { const t = here[2][k]; return { key: k, name: text, note: sizeOf(t) + '　' + space, id: t.uuid + k, make: () => copy(t, k) }; }), zoomed, k => { zoomed = k; enlarge(); });
  }
  const paint = () => { mark = ''; update(); };
  return { update, places, rest, get slot(){ return slot; },
    show(next, at = null){
      const before = part; part = next; slot = at;
      if (!part) { pictureView.close(); if (before) rest(); }
      if (seen && (!part || before !== part)) look(null); else paint();
      if (part && listOf(part).length) flash();
    } };
})();
