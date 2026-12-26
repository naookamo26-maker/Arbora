/* ---------- 「材質」のページ ----------
   樹皮・苔・葉を、使われている場所ごとに選ぶ（左の一覧からも選べる）。場所を選ぶと、木のその部分が少しの間だけ青く光る（080 の uWhere）。
   場所ごとに、画像（Base Color・Normal・Roughness・AO）を並べる。押すと大きく見られ（141）、その画像だけを木に貼ることも（uShow）、1枚ずつ差し替えることもできる（101）。
   樹皮には、面を押し出す高さの画像（凹凸の形）もある
   UVチェッカーとワイヤーフレームも、ここで切り替える */
const materialPage = (() => {
  const KINDS = [['map', 'Base Color', 'sRGB'], ['normalMap', 'Normal', 'OpenGL の向き'], ['roughnessMap', 'Roughness', 'ORM の G'], ['aoMap', 'AO', 'ORM の R']];
  // 場所ごとの材質。[101 の番号, 名前, 材質]。樹皮は若い順
  const PLACES = { bark: [['bark3', '若い樹皮', BARK_MATS[3]], ['bark2', 'やや若い樹皮', BARK_MATS[2]], ['bark1', 'やや古い樹皮', BARK_MATS[1]], ['bark0', '古い樹皮', BARK_MATS[0]], ['cut', '切り口', cutMat], ['dead', '枯れ枝', deadMat]],
    moss: [['moss', '苔', mossFullMat], ['mossBlade', '苔の毛', mossBladeMat]], leaf: [['leaf', '制作用モデル', leafMat], ['card', 'LOD用カード']] };
  // LOD 用のカードの材質は、樹種ごとに 113 が作る。できるまでは null
  Object.defineProperty(PLACES.leaf[1], 2, { get: () => leafCards.ready?.material ?? null });
  // アルファ抜きの画像を持つ場所では、Base Color の A も見せる。しきい値は、どちらも 0.5（113 の cut、126 の MOSS_CUT）
  const CUT = [['alpha', 'アルファ', 'Base Color の A'], ['cut', '抜ける形', 'A を 0.5 で切った形']];
  const mapOf = kind => kind === 'alpha' || kind === 'cut' ? 'map' : kind;
  function kindsOf([slot, , m]){
    if (!m) return [];
    const own = KINDS.filter(([k]) => m?.[k]?.image?.width && !(slot === 'card' && k === 'roughnessMap' && leafCards.ready.plain));   // 花と針葉の粗さは一様
    return slot === 'card' || slot === 'moss' ? own.toSpliced(1, 0, ...CUT) : own;
  }
  const matsOf = ([slot, , m]) => slot === 'moss' ? MOSS_MATS.filter(x => x !== mossBladeMat) : [m].filter(Boolean);   // 苔は、縁と濃い所で同じ画像を使う
  // slot：選んでいる場所（null は全部を並べる）、seen：いま1枚だけ木に貼っている画像の種類、zoomed：大きく見ている画像の種類
  let part = null, slot = null, seen = null, zoomed = 'map';
  const where = { keep: false, flash: 0 };   // 使われている場所の表示。keep：出したままにする、flash：選んだ直後だけ出すタイマー
  matUI.append(UI.matPick);
  const empty = K.group(matUI), mossBox = K.group(matUI), spotBox = K.group(matUI, '使われている場所'), maps = K.group(matUI, '画像'), formBox = K.group(matUI, '凹凸の形'), check = K.group(matUI, '確かめる');
  empty.append(K.el('p', { className: 'sub' }));
  K.toggle(mossBox, P, 'mossEnabled', { label: '苔を生成', onChange: re });
  K.slider(mossBox, P, 'mossHeight', { min: .2, max: 4, step: .1, label: '苔が届く高さ（m）', def: () => 1.8, onChange: re });
  K.slider(mossBox, P, 'mossDensity', { min: 0, max: 150, step: 5, label: '苔の密度', def: () => 100, onChange: re });
  const spots = K.el('div', { className: 'spots' }), area = K.el('p', { className: 'sub' }), rows = K.el('div', { className: 'maps' }), note = K.el('p', { className: 'sub' });
  spotBox.append(spots, area);
  const keepCtl = K.toggle(spotBox, where, 'keep', { label: '木の上で青く示す', onChange: () => light() });
  const normal = K.button(null, '通常の表示に戻す', () => look(null), { cls: 'main wide' });
  maps.append(rows, normal, note);
  const formRow = K.el('div', { className: 'maps' });
  formBox.append(formRow, K.el('p', { className: 'sub', textContent: '幹と太い枝の面を押し出す高さです。白い所ほど高くなります。樹皮の画像と同じ位置に重なるので、替えるときは Base Color と Normal もそろえてください。凹凸の深さは「幹」の「樹皮の凹凸」で変えられます。' }));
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
  // 画像の写し。粗さ・AO・アルファは、使う成分だけを白黒で見せる
  // 数値で持つ画像（113 のカード）は、下の行から並んでいるので上下を返す。色の画像のほかは、A を使わない
  function picture(t, kind){
    const { data, width: w, height: h } = t.image; if (!data) return t.image;
    const c = K.el('canvas', { width: w, height: h }), px = new ImageData(w, h);
    for (let y = 0; y < h; y++) px.data.set(data.subarray(4 * w * y, 4 * w * (y + 1)), 4 * w * (h - 1 - y));
    if (mapOf(kind) !== 'map') for (let i = 3; i < px.data.length; i += 4) px.data[i] = 255;
    c.getContext('2d').putImageData(px, 0, 0); return c;
  }
  function copy(t, kind, w = t.image.width, h = t.image.height){
    const c = K.el('canvas', { width: w, height: h }), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(picture(t, kind), 0, 0, w, h);
    if (kind === 'map' || kind === 'normalMap') return c;
    const d = g.getImageData(0, 0, w, h), k = { aoMap: 0, roughnessMap: 1 }[kind] ?? 3;
    for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i+1] = d.data[i+2] = kind === 'cut' ? (d.data[i+3] > 127 ? 255 : 0) : d.data[i+k]; d.data[i+3] = 255; }
    g.putImageData(d, 0, 0); return c;
  }
  // 画像の大きさ。差し替えた画像は選んだファイルの大きさで、使う大きさと違えば、それも添える
  const pixels = x => x.width + '×' + x.height;
  function sizeOf(t, slot, kind, both){ const own = mapSwap.picture(slot, mapOf(kind)), use = pixels(t.image); return !own ? use : pixels(own) + (both && pixels(own) !== use ? '（' + use + ' に直して使用）' : ''); }
  function card([kind, name, space], t){
    const at = slotNow, swapped = mapSwap.has(at, kind);
    const see = K.el('button', { type: 'button', className: 'see', title: name + 'を大きく見る', innerHTML: K.icon('grow'), onclick: () => { zoomed = kind; enlarge(); } }); see.setAttribute('aria-label', see.title); see.prepend(copy(t, kind, 256, 256));
    const eye = K.el('button', { type: 'button', title: name + 'だけを木に表示', innerHTML: K.icon('eye'), onclick: () => look(seen === kind ? null : kind) }); eye.setAttribute('aria-label', eye.title); eye.setAttribute('aria-pressed', String(seen === kind));
    let swap = null;
    if (at === 'card') {}   // 葉・花の画像から自動で作るので、差し替えは元の画像で行う
    else if (swapped) swap = K.button(null, '', () => mapSwap.clear(at, kind), { icon: 'back', title: name + 'を元の画像に戻す', cls: '' });
    else {
      const file = K.el('input', { type: 'file', accept: PICTURE_TYPES }); file.setAttribute('aria-label', name + 'の画像を差し替える');
      file.onchange = () => file.files[0] && mapSwap.set(at, kind, file.files[0]).catch(e => { console.warn(e); K.tell('画像を読み込めませんでした。PNG・JPEG・TGA を選んでください。'); });
      swap = K.el('label', { title: name + 'の画像を差し替える', innerHTML: K.icon('swap') }, file);
    }
    return K.el('div', { className: 'map' }, see, K.el('p', {}, name, K.el('small', { textContent: sizeOf(t, at, kind) }), K.el('small', { textContent: swapped ? '差し替え中' : space })), mapOf(kind) !== kind ? null : K.el('div', { className: 'two' }, eye, swap));
  }
  /* 凹凸の形（P.barkForm、086 の formFrom）。どの場所の樹皮にも同じ1枚を使う。形が変わるので木を作り直し、保存ファイルと履歴にも入る */
  let formSeen = null;
  function formPicture(){
    const name = BARK2.materialName(BARK2_OF[P.species], P.age), key = P.barkForm ?? name; if (formSeen?.key === key) return formSeen.canvas;
    const n = BARK2.formSize, h = P.barkForm ? BARK2.formPixels(P.barkForm) : BARK2.meshHeight(name, n), low = h.reduce((a, b) => Math.min(a, b)), high = h.reduce((a, b) => Math.max(a, b));
    const canvas = K.el('canvas', { width: n, height: n }), px = new ImageData(n, n);
    for (let i = 0; i < h.length; i++) { px.data.fill(255 * (h[i] - low) / (high - low), 4 * i, 4 * i + 3); px.data[4 * i + 3] = 255; }
    canvas.getContext('2d').putImageData(px, 0, 0); formSeen = { key, canvas, id: 'form' + (formSeen ? +formSeen.id.slice(4) + 1 : 0) }; return canvas;
  }
  const twin = c => { const t = K.el('canvas', { width: c.width, height: c.height }); t.getContext('2d').drawImage(c, 0, 0); return t; };
  async function readForm(file){
    const picture = await openPicture(file), n = BARK2.formSize, wide = 8 * n, c = K.el('canvas', { width: wide, height: wide }), g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(picture, 0, 0, wide, wide); picture.close();
    const { data } = g.getImageData(0, 0, wide, wide), gray = new Float32Array(n * n);
    for (let y = 0; y < wide; y++) for (let x = 0; x < wide; x++) { const i = 4 * (y * wide + x); gray[(y >> 3) * n + (x >> 3)] += (.2126 * data[i] + .7152 * data[i+1] + .0722 * data[i+2]) / 64; }
    P.barkForm = BARK2.formFrom(gray, BARK2_OF[P.species]); paint(); re();
  }
  function drawForm(){
    const c = formPicture(), own = !!P.barkForm;
    const see = K.el('button', { type: 'button', className: 'see', title: 'Height を大きく見る', innerHTML: K.icon('grow'), onclick: () => { zoomed = 'height'; enlarge(); } }); see.setAttribute('aria-label', see.title); see.prepend(twin(c));
    const file = K.el('input', { type: 'file', accept: PICTURE_TYPES }); file.setAttribute('aria-label', '凹凸の形の画像を差し替える');
    file.onchange = () => file.files[0] && readForm(file.files[0]).catch(e => { console.warn(e); K.tell('画像を読み込めませんでした。白黒の濃淡がある PNG・JPEG・TGA を選んでください。'); });
    const two = K.el('div', { className: 'two' }, K.el('label', { title: '凹凸の形の画像を差し替える', innerHTML: K.icon('swap') }, file), own && K.button(null, '', () => { P.barkForm = null; paint(); re(); }, { icon: 'back', title: '樹種の標準の形に戻す', cls: '' }));
    formRow.replaceChildren(K.el('div', { className: 'map' }, see, K.el('p', {}, 'Height', K.el('small', { textContent: c.width + '×' + c.height }), K.el('small', { textContent: own ? '差し替え中' : 'リニア' })), two));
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
  function used([slot, , m], part){
    if (slot === 'card') return P.textures && !!lodSettings.style();
    if (!MAP_KINDS.some(k => m[k]?.image?.width)) return false;
    if (part === 'bark') return !!trunk?.geometry.groups.some(g => g.count && LOD_WOOD_MATS[g.materialIndex] === m);
    if (part === 'moss') return !!mossMesh?.geometry.groups.some(g => g.count && (MOSS_MATS[g.materialIndex] === mossBladeMat) === (m === mossBladeMat));
    return P.leaves;
  }
  // 左の一覧と、場所の並びに使う。share：木部の表面に占める割合
  const listOf = part => PLACES[part].filter(x => used(x, part)), places = part => listOf(part).map(([slot, name, m]) => ({ slot, name, share: part === 'bark' ? shareOf(m) : '' }));
  let mark = '', known = '', slotNow = null;   // slotNow：画像を並べている場所
  let formKnown = null, formCount = 0;   // 凹凸の形は長い文字列なので、替わった回数で見分ける
  const formNo = () => { const now = P.barkForm ?? BARK2.materialName(BARK2_OF[P.species], P.age); if (now !== formKnown) { formKnown = now; formCount++; } return formCount; };
  // 材質の画像は裏で届くので、変わったときだけ並べ直す（180 から毎コマ呼ぶ）
  function update(){
    const base = [P.textures, P.species, P.blossom, P.leaves, mapSwap.stamp, trunk?.uuid, mossMesh?.uuid, lodSettings.style()?.label, formNo()];
    for (const list of Object.values(PLACES)) for (const [, , m] of list) for (const k of MAP_KINDS) base.push(m?.[k]?.image?.width ? m[k].uuid : '');
    const now = base.join(); if (now !== known) { known = now; UI.outline(); if (part) light(); }
    if (!part) return;
    const next = [now, part, slot, seen].join(); if (next === mark) return;
    mark = next; draw();
    if (part === 'leaf' && !leafCards.ready && lodSettings.style()) leafCards.get().catch(e => console.warn(e));   // できると known が変わり、並べ直す
  }
  function draw(){
    const list = listOf(part), here = list.find(x => x[0] === slot) ?? (list.length === 1 ? list[0] : null);
    empty.hidden = !!list.length; spotBox.hidden = !list.length; maps.hidden = !here; mossBox.hidden = part !== 'moss'; formBox.hidden = part !== 'bark'; if (part === 'bark') drawForm(); slotNow = here?.[0] ?? null;
    empty.firstChild.textContent = !P.textures ? '「テクスチャ」を入れると、使っている画像を見られます。' : part === 'moss' && !P.mossEnabled ? '苔を生成すると、使っている画像を見られます。' : part === 'leaf' && !P.leaves ? '葉・花を付けていない木です。' : 'この木では、まだ使っていません。';
    UI.title(materialName(part) + (here && list.length > 1 ? '：' + here[1] : ''));
    spots.hidden = !!here; area.hidden = !here;
    spots.replaceChildren(...here ? [] : list.map(([id, name, m]) => K.el('button', { type: 'button', title: name + 'の画像を見る', onclick: () => UI.go('mat', part, id) }, m ? copy(m.map ?? m[MAP_KINDS.find(k => m[k]?.image?.width)], 'map', 96, 96) : K.el('canvas'), K.el('span', {}, name, m?.map?.image?.width ? K.el('small', { textContent: sizeOf(m.map, id, 'map') }) : null), K.el('small', { textContent: part === 'bark' ? shareOf(m) : '' }))));
    if (!here) { rows.replaceChildren(); if (pictureView.on && zoomed === 'height' && part === 'bark') enlarge(); else if (list.length) pictureView.close(); return; }
    area.textContent = part === 'bark' ? '幹と枝の表面の ' + shareOf(here[2]) : part === 'moss' ? '根元と幹のうち、苔の付いた所' : here[0] === 'card' ? '制作用モデル以外の、LOD表示と書き出し' : '制作用モデルの' + materialName('leaf') + '。LOD用のカードも、この画像から作ります';
    rows.replaceChildren(...kindsOf(here).filter(([k]) => k !== 'cut').map(k => card(k, here[2][mapOf(k[0])])));
    normal.show(!!seen);
    note.textContent = !here[2] ? '画像を作っています…' : here[0] === 'card' ? '葉・花の画像と小枝の形から、自動で作る画像です。元の画像を差し替えると、カードも変わります。' + (P.species === 'サクラ' && P.blossom || P.species === 'スギ' || P.species === 'マツ' ? '粗さは一様なので、画像はありません。' : '') + 'FBX の Base Color には、葉の色を掛けて入れます。' : '画像を押すと、大きく見られます。目の印は、その画像だけを木に貼ります。' + (mapSwap.stamp ? '差し替えた画像は、FBX の書き出しにも使います。「保存」のファイルには入りません。' : '');
    if (pictureView.on) enlarge();
  }
  function enlarge(){
    if (zoomed === 'height' && part === 'bark') { const c = formPicture(); return pictureView.show('樹皮：凹凸の形', [{ key: 'height', name: 'Height', note: c.width + '×' + c.height + '　リニア', id: formSeen.id, make: () => twin(c) }], 'height', () => {}); }
    const here = PLACES[part].find(x => x[0] === slotNow), name = materialName(part) + (listOf(part).length > 1 ? '：' + here[1] : '');
    if (!here[2]) return;   // カードを作っている間は、前の画像のまま待つ
    pictureView.show(name, kindsOf(here).map(([k, text, space]) => { const t = here[2][mapOf(k)]; return { key: k, name: text, note: sizeOf(t, slotNow, k, true) + '　' + space, id: t.uuid + k, make: () => copy(t, k) }; }), zoomed, k => { zoomed = k; enlarge(); });
  }
  // カードは LOD の表示にだけ出るので、選んでいる間は LOD0 を見せる。途中で人が表示を替えていたら、戻さない
  let before = null;
  function showCards(on){
    const { state } = lodView;
    if (on) { if (before || !(state.mode === LOD_OFF || lodSettings.steps()[state.mode]?.card)) return; before = { pick: state.pick }; state.pick = 0; }
    else { if (!before) return; if (state.mode === 0) state.pick = before.pick; before = null; }
    lodView.bar(); invalidate();
  }
  const paint = () => { mark = ''; update(); };
  return { update, places, rest, get slot(){ return slot; },
    show(next, at = null){
      const last = part; part = next; slot = at;
      if (!part) { pictureView.close(); if (last) rest(); }
      if (seen && (!part || last !== part)) look(null); else paint();
      showCards(part === 'leaf' && slot === 'card');
      if (part && listOf(part).length) flash();
    } };
})();
