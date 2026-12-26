/* ---------- LOD の設定 ----------
   段の数、段ごとのポリゴン（三角形）の数と、使い始める距離。環境 → LOD の欄で変え、画面での確認（136）と書き出し（171）が同じ値を使う。
   木ではなく使う人の設定なので、木の保存ファイルや履歴には入れず、ブラウザ（使えない所では Artifact の db の自分だけの場所）に残す。
   距離は、縦の画角 LOD_FOV のゲームのカメラから木の中心まで。エンジンは画面に写る大きさで段を替えるので、書き出しでは木の高さの割合に直す */
const LOD_FOV = 60, LOD_MAX = 6, LOD_FAR = 1000;   // 画角（度）、木の形の段の最大の数、指定できるいちばん遠い距離（m）
// 標準の値。tris：木全体の三角形（null は元の木のまま）、screen：これより小さく写るときに次の段へ替える（画面の高さに対する木の高さ）
const LOD_STANDARD = [
  { tris: null, screen: .55 }, { tris: 280000, screen: .28 }, { tris: 76000, screen: .12 },
  { tris: 20000, screen: .06 }, { tris: 8000, screen: .035 }, { tris: 3000, screen: .02 }];
/* 葉・花の描き方。カード（113）は、輪郭に沿って切った板に葉の画像を貼ったもの。
   tris：段ごとの木全体の三角形、cuts：カード1枚の [段, 列]（1区画が三角形2枚。2列なら軸で左右に折れる）。近い段から順に試し、小枝が少なくなりすぎるときは面の少ないものへ移る。
   drop：葉の込んだ所から外す小枝の割合（輪郭を変えずに、葉の重なりを減らせる） */
const LEAF_STYLES = {
  balance: { label: 'バランス重視', note: 'ポリゴン数を大きく減らし、葉の透過描画は少し増える', tris: [300000, 120000, 45000, 14000, 6000, 2500], cuts: [[3, 2], [2, 2], [2, 1]], drop: 0 },
  clear: { label: '透過処理の軽量化重視', note: '葉の透過描画を抑えるが、ポリゴン数はやや多くなる', tris: [500000, 200000, 76000, 20000, 7500, 3000], cuts: [[4, 2], [3, 2], [2, 2], [2, 1]], drop: .35 },
  few: { label: 'ポリゴン数の少なさ重視', note: 'ポリゴン数は最も少ないが、葉の透過描画は多くなる', tris: [150000, 60000, 24000, 9000, 4000, 1500], cuts: [[2, 2], [2, 1]], drop: .1 },
  look: { label: '見た目重視', note: '葉の透過描画が無くなるが、ポリゴン数は最も多くなる' } };
// カードにする前に外す小枝の割合。曲げたカードは斜めからも葉がよく見え、針葉は1枚の画像に密に写るので、少ない枚数で同じ濃さになる。全部の小枝を使うと、葉の重なりが増えすぎる
const cardSpare = () => P.species === 'サクラ' && P.blossom ? 0 : { 'ケヤキ': .25, 'サクラ': .35, 'マツ': .55, 'スギ': .4 }[P.species] ?? 0;
// インポスターで選べる、1辺に並べる向きの数と、色の画像の1辺
const CARD_GRIDS = [8, 12, 16, 32], CARD_SIZES = [1024, 2048, 4096];
// 3枚の画像（法線と mask は1辺が半分）が GPU で使うメモリ。1画素1バイトの圧縮で、ミップマップを含む
const cardMemory = size => (size * size * 1.5 * 4 / 3 / 1e6).toFixed(1) + 'MB';
const lodSettings = (() => {
  const KEY = 'arbora.lod.v2', standard = count => LOD_STANDARD.slice(0, count).map(() => ({ tris: 'auto', from: null })), basic = () => ({ steps: standard(4), leaf: 'balance', card: true, cardFrom: null, cardGrid: 16, cardSize: 2048, shape: 2 });
  // steps：段ごとの { tris, from }。tris は 'auto' なら leaf（葉・花の描き方）から決める。from は使い始める距離（m）で、null なら木の高さから決める。card：インポスターを使うか。cardGrid・cardSize：インポスターに焼く向きの数（1辺）と、色の画像の1辺の画素数。shape：LOD0 の葉・花の形（110 の段の番号）
  const value = basic(), style = () => P.leaves && LEAF_STYLES[value.leaf].cuts ? LEAF_STYLES[value.leaf] : null;
  const trisOf = i => value.steps[i].tris === 'auto' ? style()?.tris[i] ?? LOD_STANDARD[i].tris : value.steps[i].tris;
  let ls = null, doc = null, timer = 0, changed = () => {}, touched = false;
  let tall = 10, about = null;
  const height = () => { if (tree && about !== tree) { about = tree; tall = tree.py.reduce((m, y) => Math.max(m, y), .5); } return tall; };
  const SPAN = 2 * Math.tan(THREE.MathUtils.degToRad(LOD_FOV) / 2), distanceAt = screen => height() / (screen * SPAN), screenAt = distance => height() / (distance * SPAN);
  // 段 i（最後の次はインポスター）を使い始める距離。木を替えて順番が入れ替わるときは、前の段の少し先にする
  function starts(){
    const from = [0]; for (let i = 1; i < value.steps.length + value.card; i++) from.push(Math.max((i < value.steps.length ? value.steps[i].from : value.cardFrom) ?? distanceAt(LOD_STANDARD[i-1].screen), from[i-1] * 1.02 + .1));
    return from;
  }
  // 三角形の配分。木部の割合は、軽い段ほど少なくする。葉を出さない木では、全部を木部に使う
  function share(tris){
    if (!P.leaves) return { wood: tris, canopy: 0 };
    if (style()) { const wood = Math.round(tris * Math.min(.4, Math.max(.2, .2 + .2 * Math.log(tris / 16000) / Math.log(300000 / 16000)))); return { wood, canopy: tris - wood }; }   // カードは少ない面で済むので、その分を木部へ回す
    const at = [[20000, .2], [76000, 4 / 19], [280000, 2 / 7]], k = tris < 76000 ? 0 : 1, t = Math.log(tris / at[k][0]) / Math.log(at[k+1][0] / at[k][0]);
    const canopy = Math.round(tris * (1 - Math.min(.4, Math.max(.2, at[k][1] + (at[k+1][1] - at[k][1]) * t))));
    // 葉・花が全部で canopy に満たない木では、残りを木部に回す
    return { wood: tris - (leaves ? Math.min(canopy, sprigTriangles(leaves, canopy)) : canopy), canopy };
  }
  // 今の木での全部の段。screen：次の段へ替える大きさ（最後は 0）
  function steps(){
    const from = starts(), leaf = style(), list = value.steps.map((_, i) => { const tris = trisOf(i); return { name: 'LOD' + i, tris, leaf, near: !i, ...tris && share(tris) }; });
    if (value.card) list.push({ name: 'インポスター', card: true });
    return list.map((s, i) => ({ ...s, from: from[i], screen: i < list.length - 1 ? screenAt(from[i+1]) : 0 }));
  }
  /* ---------- 残す・読む ---------- */
  const text = () => JSON.stringify(value);
  function read(saved){
    try {
      const v = JSON.parse(saved), number = (x, low, high) => x === null || Number.isFinite(x) && x >= low && x <= high;
      if (!(Array.isArray(v?.steps) && v.steps.length >= 1 && v.steps.length <= LOD_MAX && v.steps.every((s, i) => (s.tris === 'auto' || number(s.tris, 100, 1e7)) && (s.tris !== null || !i) && number(s.from, 0, LOD_FAR)) && number(v.cardFrom, 0, LOD_FAR))) return false;
      Object.assign(value, { steps: v.steps.map(({ tris, from }) => ({ tris, from })), card: !!v.card, cardFrom: v.cardFrom, leaf: Object.hasOwn(LEAF_STYLES, v.leaf) ? v.leaf : 'balance',
        cardGrid: CARD_GRIDS.includes(v.cardGrid) ? v.cardGrid : 16, cardSize: CARD_SIZES.includes(v.cardSize) ? v.cardSize : 2048, shape: v.shape === 3 ? 3 : 2 });
      return true;
    } catch (e) { return false; }
  }
  try { ls = localStorage; read(ls.getItem(KEY)); } catch (e) { ls = null; }
  if (!ls) (async () => {
    try {
      const [db, user] = await Promise.all([window.claude?.use?.('db'), window.claude?.use?.('user')]), id = db && await user?.id(); if (!id) return;
      doc = db.doc('data/users/' + id + '/lod'); const snap = await doc.get();
      if (touched) save(); else if (snap.exists && read(snap.data().data)) changed();
    } catch (e) { console.warn('LODの設定を読めません', e); }
  })();
  function save(){
    clearTimeout(timer);
    timer = setTimeout(async () => { try { if (ls) ls.setItem(KEY, text()); else await doc?.set({ data: text() }); } catch (e) { console.warn('LODの設定を残せません', e); } }, 300);
  }
  const done = () => { touched = true; save(); changed(); };
  // 段 i の値を変える。遠い段ほど軽く、遠くから使う順番が崩れる所は、隣の段の値に合わせて動かす
  function setTris(i, tris){
    const list = value.steps, fit = n => Math.min(1e7, Math.max(100, Math.round(n))); if (tris === null && i) return changed();
    list[i].tris = tris === null ? null : fit(tris);
    if (tris !== null) {
      for (let j = i + 1; j < list.length; j++) if (trisOf(j) >= trisOf(j-1)) list[j].tris = fit(trisOf(j-1) / 2);
      for (let j = i - 1; j >= 0; j--) if (trisOf(j) !== null && trisOf(j) <= trisOf(j+1)) list[j].tris = fit(trisOf(j+1) * 2);
    }
    done();
  }
  function setFrom(i, from){
    const now = starts(), put = (j, d) => { d = Math.min(LOD_FAR, Math.max(.5, Math.round(d * 10) / 10)); now[j] = d; if (j < value.steps.length) value.steps[j].from = d; else value.cardFrom = d; };
    put(i, from);
    for (let j = i + 1; j < now.length; j++) if (now[j] <= now[j-1]) put(j, now[j-1] * 1.5);
    for (let j = i - 1; j > 0; j--) if (now[j] >= now[j+1]) put(j, now[j+1] / 1.5);
    done();
  }
  function setCount(count){
    while (value.steps.length > count) value.steps.pop();
    while (value.steps.length < count) {
      const i = value.steps.length, before = trisOf(i-1); value.steps.push({ tris: 'auto', from: null });
      if (before && trisOf(i) >= before) value.steps[i].tris = Math.max(100, Math.round(before / 2));
    }
    done();
  }
  return {
    value, height, trisOf, style, steps, starts, distanceAt, screenAt, setTris, setFrom, setCount, done,
    set onChange(f){ changed = f; },
    // 葉・花の描き方を選ぶ。段ごとのポリゴン数は、選んだ描き方の標準に戻す
    setLeaf(name){ value.leaf = name; for (const s of value.steps) s.tris = 'auto'; done(); },
    reset(){ Object.assign(value, basic()); done(); },
    get standard(){ return text() === JSON.stringify(basic()); },
  };
})();
