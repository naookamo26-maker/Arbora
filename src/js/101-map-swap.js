/* ---------- 材質の画像の差し替え ----------
   「材質」のページ（142）で、樹皮・苔・葉の画像を1枚ずつ手元の画像に替える。画面・LOD・インポスター・書き出しは、どれも同じ材質から読むので、一緒に替わる。
   差し替えた画像は、樹種ごとに、ページを開いている間だけ持つ（保存ファイルには入らない）。元の画像と同じ大きさ・同じ貼り方に直して使う */
/* TGA を読む（ブラウザは開けない）。白黒・カラー・パレットの、圧縮なしと RLE に対応する。戻り値は上の行から並べた RGBA */
function readTga(buffer){
  const b = new Uint8Array(buffer), u16 = i => b[i] | b[i+1] << 8, bad = () => { throw new Error('読めない TGA です'); };
  if (b.length < 18) bad();
  const type = b[2] & 7, packed = b[2] & 8, w = u16(12), h = u16(14), bits = b[16], look = b[17], size = bits + 7 >> 3, mapped = type === 1;
  if (b[2] > 11 || type < 1 || type > 3 || !w || !h || w * h > 2 ** 28 || !(mapped ? [8, 16] : type === 3 ? [8, 16] : [15, 16, 24, 32]).includes(bits)) bad();
  const ink = mapped ? b[7] : bits, inkSize = ink + 7 >> 3, first = u16(3), table = 18 + b[0], inks = b[1] === 1 ? u16(5) : 0;
  if (mapped && (!inks || ![15, 16, 24, 32].includes(ink))) bad();
  const out = new Uint8ClampedArray(4 * w * h); let at = table + inks * (b[7] + 7 >> 3), seen = false;
  function put(o, i){
    if (type === 3) { out[o] = out[o+1] = out[o+2] = b[i]; out[o+3] = size === 2 ? b[i+1] : 255; }
    else {
      if (mapped) { const k = (size === 2 ? u16(i) : b[i]) - first; if (k < 0 || k >= inks) bad(); i = table + k * inkSize; }
      if (inkSize === 2) { const v = u16(i); for (let c = 0; c < 3; c++) out[o+c] = (v >> 10 - 5 * c & 31) * 255 / 31; out[o+3] = ink === 16 && look & 15 ? (v >> 15) * 255 : 255; }
      else { out[o] = b[i+2]; out[o+1] = b[i+1]; out[o+2] = b[i]; out[o+3] = inkSize === 4 ? b[i+3] : 255; }
    }
    seen ||= out[o+3] > 0;
  }
  // 並びは、ふつう左下から。look の印で、右から・上からになる
  const place = n => { const x = n % w, y = n / w | 0; return 4 * ((look & 32 ? y : h - 1 - y) * w + (look & 16 ? w - 1 - x : x)); };
  for (let n = 0; n < w * h;) {
    const head = packed ? b[at++] : 0, run = packed ? Math.min((head & 127) + 1, w * h - n) : w * h, same = head & 128;
    if (at + (same ? size : run * size) > b.length) bad();
    for (let k = 0; k < run; k++, n++) put(place(n), at + (same ? 0 : k * size));
    at += same ? size : run * size;
  }
  if (!seen) for (let i = 3; i < out.length; i += 4) out[i] = 255;   // A を使わないまま32bitで書くソフトがある
  return { width: w, height: h, data: out };
}
const PICTURE_TYPES = 'image/*,.tga';
// 手元の画像を開く。alpha が偽なら A を使わない画像とみなし、TGA の A に別の値が入っていても、色をそのまま使う
async function openPicture(file, alpha = false){
  if (!/\.tga$/i.test(file.name) && !/tga|targa/i.test(file.type)) return createImageBitmap(file);
  const { width, height, data } = readTga(await file.arrayBuffer());
  if (!alpha) for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return createImageBitmap(new ImageData(data, width, height));
}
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
    async set(slot, kind, file){ const picture = await openPicture(file, slot === 'moss' && kind === 'map'); made.get(keyOf(slot, kind))?.texture?.dispose(); made.set(keyOf(slot, kind), { picture, no: ++serial }); refresh(); },
    clear(slot, kind){ const k = keyOf(slot, kind); made.get(k)?.texture?.dispose(); made.delete(k); refresh(); },
    // 差し替えが変わったことを知らせる印。控えの作り直しに使う
    mark: slot => MAP_KINDS.map(k => made.get(keyOf(slot, k))?.no).filter(Boolean).map(n => '#' + n).join(''),
    get stamp(){ return [...made].filter(([k]) => k.startsWith(P.species)).map(([k, s]) => k + s.no).join(); },
  };
})();
