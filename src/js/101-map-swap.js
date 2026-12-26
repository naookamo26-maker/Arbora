/* ---------- 材質の画像の差し替え ----------
   「材質」のページ（142）で、樹皮・苔・葉の画像を1枚ずつ手元の画像に替える。画面・LOD・インポスター・書き出しは、どれも同じ材質から読むので、一緒に替わる。
   差し替えた画像は、樹種ごとに、ページを開いている間だけ持つ（保存ファイルには入らない）。元の画像と同じ大きさ・同じ貼り方に直して使う */
const MAP_KINDS = ['map', 'normalMap', 'roughnessMap', 'aoMap'];
const mapSwap = (() => {
  const made = new Map();   // 樹種|材質|種類 → { picture, no, from, texture }
  let serial = 0;
  // 桜の花と葉は、別の画像を使う
  const keyOf = (slot, kind) => [P.species + (slot === 'leaf' && P.species === 'サクラ' && P.blossom ? 'の花' : ''), slot, kind].join('|');
  function build(s, from, slot, kind){
    const old = from.image, w = old.width, h = old.height, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(s.picture, 0, 0, w, h);
    // 葉の粗さの画像は、R と B に色づきの印（113 の leafTint）を持つ。粗さの G だけを替える
    if (slot === 'leaf' && kind === 'roughnessMap') {
      const next = g.getImageData(0, 0, w, h); g.drawImage(old, 0, 0, w, h); const keep = g.getImageData(0, 0, w, h);
      for (let i = 1; i < next.data.length; i += 4) keep.data[i] = next.data[i];
      g.putImageData(keep, 0, 0);
    }
    // 苔の A は薄い縁の抜き模様。A のない画像なら、元の抜き模様のまま色だけを替える
    if (slot === 'moss' && kind === 'map') {
      const next = g.getImageData(0, 0, w, h), px = next.data; let plain = true;
      for (let i = 3; plain && i < px.length; i += 4) plain = px[i] === 255;
      if (plain) { g.clearRect(0, 0, w, h); g.drawImage(old, 0, 0, w, h); const keep = g.getImageData(0, 0, w, h).data; for (let i = 3; i < px.length; i += 4) px[i] = keep[i]; g.putImageData(next, 0, 0); }
    }
    const t = from.clone(); t.source = new THREE.Source(c); t.userData = {}; t.needsUpdate = true;
    s.texture?.dispose(); s.from = from; s.texture = t;
    return t;
  }
  // 材質へ貼る直前に通す。差し替えがなければ、元の画像のまま返す
  function use(slot, kind, from){
    const s = from && made.get(keyOf(slot, kind)); if (!s) return from;
    if (s.from === from) return s.texture;
    if (from.image?.width) return build(s, from, slot, kind);
    from.userData.ready?.then(() => { if (from.image?.width) refresh(); });   // 元の画像が届いてから作る
    return from;
  }
  function refresh(){ MAT.key = ''; applyTextures(); lodView.pause(); invalidate(); }
  return {
    use,
    has: (slot, kind) => made.has(keyOf(slot, kind)),
    picture: (slot, kind) => made.get(keyOf(slot, kind))?.picture,   // 選んだままの画像。使う大きさに直す前
    async set(slot, kind, file){ const picture = await createImageBitmap(file); made.get(keyOf(slot, kind))?.texture?.dispose(); made.set(keyOf(slot, kind), { picture, no: ++serial }); refresh(); },
    clear(slot, kind){ const k = keyOf(slot, kind); made.get(k)?.texture?.dispose(); made.delete(k); refresh(); },
    // 差し替えが変わったことを知らせる印。控えの作り直しに使う
    mark: slot => MAP_KINDS.map(k => made.get(keyOf(slot, k))?.no).filter(Boolean).map(n => '#' + n).join(''),
    get stamp(){ return [...made].filter(([k]) => k.startsWith(P.species)).map(([k, s]) => k + s.no).join(); },
  };
})();
