/* ---------- 「材質」のページ ----------
   樹皮・苔・葉の画像（Base Color・Normal・Roughness・AO）を並べる。押すと、その画像だけを木に貼って確かめられる（080 の uShow）。
   画像は1枚ずつ差し替えられる（101）。UVチェッカーとワイヤーフレームも、ここで切り替える */
const materialPage = (() => {
  const KINDS = [['map', 'Base Color', 'sRGB'], ['normalMap', 'Normal', 'Non-Color（OpenGL）'], ['roughnessMap', 'Roughness', 'ORM の G'], ['aoMap', 'AO', 'ORM の R']];
  // 場所ごとの材質。[101 の番号, 名前, 材質]。樹皮は細い枝から古い幹の順
  const PLACES = { bark: [['bark3', '細い枝', BARK_MATS[3]], ['bark2', '中くらいの枝', BARK_MATS[2]], ['bark1', '幹と太い枝', BARK_MATS[1]], ['bark0', '老木の幹', BARK_MATS[0]], ['cut', '切り口', cutMat], ['dead', '枯れ枝', deadMat]],
    moss: [['moss', '苔', mossFullMat], ['mossBlade', '苔の毛', mossBladeMat]], leaf: [['leaf', '葉', leafMat]] };
  let part = null, place = { slot: null }, seen = null;   // seen：いま1枚だけ見せている画像の種類
  matUI.append(UI.matPick);
  const empty = K.group(matUI), mossBox = K.group(matUI), maps = K.group(matUI), check = K.group(matUI, '確かめる');
  empty.append(K.el('p', { className: 'sub' }));
  K.toggle(mossBox, P, 'mossEnabled', { label: '苔を生成', onChange: re });
  K.slider(mossBox, P, 'mossHeight', { min: .2, max: 4, step: .1, label: '苔が届く高さ（m）', def: () => 1.8, onChange: re });
  K.slider(mossBox, P, 'mossDensity', { min: 0, max: 150, step: 5, label: '苔の密度', def: () => 100, onChange: re });
  const placeCtl = K.select(maps, place, 'slot', { label: '場所', options: {}, onChange: () => paint() }), rows = K.el('div', { className: 'maps' }), note = K.el('p', { className: 'sub' });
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
  // 小さな見本。粗さと AO は、使う色の成分だけを白黒で見せる
  function thumb(t, kind){
    const c = K.el('canvas', { width: 96, height: 96 }), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(t.image, 0, 0, 96, 96);
    if (kind !== 'roughnessMap' && kind !== 'aoMap') return c;
    const d = g.getImageData(0, 0, 96, 96), k = kind === 'aoMap' ? 0 : 1;
    for (let i = 0; i < d.data.length; i += 4) d.data[i] = d.data[i+1] = d.data[i+2] = d.data[i+k];
    g.putImageData(d, 0, 0); return c;
  }
  function row([kind, name, space], t){
    const slot = place.slot, swapped = mapSwap.has(slot, kind);
    const see = K.el('button', { type: 'button', className: 'see', title: name + 'だけを木に表示', onclick: () => look(seen === kind ? null : kind) }, thumb(t, kind),
      K.el('span', {}, name, K.el('br'), K.el('small', { textContent: swapped ? '差し替え中' : space })));
    see.setAttribute('aria-pressed', String(seen === kind));
    if (swapped) return K.el('div', { className: 'map' }, see, K.button(null, '', () => mapSwap.clear(slot, kind), { icon: 'back', title: name + 'を元の画像に戻す', cls: '' }));
    const file = K.el('input', { type: 'file', accept: 'image/*' }); file.setAttribute('aria-label', name + 'の画像を差し替える');
    file.onchange = () => file.files[0] && mapSwap.set(slot, kind, file.files[0]).catch(e => { console.warn(e); K.tell('画像を読み込めませんでした。PNG か JPEG を選んでください。'); });
    return K.el('div', { className: 'map' }, see, K.el('label', { title: name + 'の画像を差し替える', innerHTML: K.icon('swap') }, file));
  }
  let mark = '';
  // 材質の画像は裏で届くので、変わったときだけ並べ直す（180 から毎コマ呼ぶ）
  function update(){
    if (!part) return;
    const next = [part, place.slot, seen, P.textures, P.species, P.blossom, P.leaves, mapSwap.stamp, ...PLACES[part].flatMap(([, , m]) => MAP_KINDS.map(k => m[k]?.image?.width ? m[k].uuid : '')), !!mossMesh, !!tree?.wounds, trunk?.uuid].join();
    if (next !== mark) { mark = next; draw(); }
  }
  // 木に使われている材質だけを並べる
  function used([slot, , m]){
    if (!MAP_KINDS.some(k => m[k]?.image?.width)) return false;
    if (part === 'bark') return !!trunk?.geometry.groups.some(g => g.count && LOD_WOOD_MATS[g.materialIndex] === m);
    if (part === 'moss') return !!mossMesh?.geometry.groups.some(g => g.count && (MOSS_MATS[g.materialIndex] === mossBladeMat) === (m === mossBladeMat));
    return P.leaves;
  }
  function draw(){
    const list = PLACES[part].filter(used), here = list.find(x => x[0] === place.slot) ?? list[0];
    empty.hidden = !!here; maps.hidden = !here; mossBox.hidden = part !== 'moss';
    empty.firstChild.textContent = !P.textures ? '「テクスチャ」を入れると、使っている画像を見られます。' : part === 'moss' && !P.mossEnabled ? '苔を生成すると、使っている画像を見られます。' : part === 'leaf' && !P.leaves ? '葉・花を付けていない木です。' : 'この木では、まだ使っていません。';
    if (!here) { rows.replaceChildren(); return; }
    place.slot = here[0];
    placeCtl.options(Object.fromEntries(list.map(([slot, name]) => [name, slot]))).show(list.length > 1);
    rows.replaceChildren(...KINDS.filter(([k]) => here[2][k]?.image?.width).map(k => row(k, here[2][k[0]])));
    normal.show(!!seen);
    note.textContent = '画像を押すと、その画像だけを木に貼って確かめられます。' + (mapSwap.stamp ? '差し替えた画像は、FBX の書き出しにも使います。「保存」のファイルには入りません。' : '');
  }
  const paint = () => { mark = ''; update(); };
  return { update, show(next){ part = next; if (seen) look(null); else paint(); } };
})();
