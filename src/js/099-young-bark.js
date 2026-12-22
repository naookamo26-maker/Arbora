/* ---------- 若い樹皮の画像 ----------
   若い枝・若木の樹皮を、読み込んだ古い樹皮の画像から作る。同じ画像が元なので、色も凹凸の位置も古い樹皮と自然につながる。
   新しい画像ファイルは足さない（オフライン版の大きさは変わらない）。
   tone: 若い樹皮の平均の色（sRGB 0〜255）/ broad: 大きな色むらを残す割合 / fine: 細かな模様を残す割合
   relief: 法線の凹凸を残す割合 / rough: 粗さの平均 / shrink: 模様の縮め方（2 で半分の大きさ。若いほど割れが細かい樹種）
   lenticel: 横長の皮目を残す強さと色 */
const YOUNG_BARK = {
  sakuraImage: { tone: [124, 110, 104], broad: .35, fine: .30, relief: .30, rough: .58, shrink: 1, lenticel: { gain: 1.5, color: [176, 136, 106] } },
  matsuImage:  { tone: [126, 112, 99],  broad: .45, fine: .62, relief: .55, rough: .86, shrink: 2 },
  keyakiImage: { tone: [116, 106, 94],  broad: .55, fine: .45, relief: .45, rough: .80, shrink: 1 },
  sugiImage:   { tone: [134, 100, 78],  broad: .45, fine: .65, relief: .60, rough: .88, shrink: 2 },
};
// 端がつながったまま、横 rx・縦 ry の範囲で平均する（縦横それぞれ2回）
function tileBlur(src, size, rx, ry){
  let a = Float32Array.from(src), b = new Float32Array(a.length);
  const mask = size - 1;
  for (let pass = 0; pass < 2; pass++) for (const [r, step, line] of [[rx, 1, size], [ry, size, 1]]) {
    if (!r) continue;
    const k = 1 / (2 * r + 1);
    for (let l = 0; l < size; l++) {
      const o = l * line;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += a[o + (i & mask) * step];
      for (let i = 0; i < size; i++) {
        b[o + i * step] = sum * k;
        sum += a[o + (i + r + 1 & mask) * step] - a[o + (i - r & mask) * step];
      }
    }
    [a, b] = [b, a];
  }
  return a;
}
// 戻り値は若さの段階ごとの画像の組（少し若い、かなり若い、若い）
function youngBark(name, { map, normal, orm }){
  const Y = YOUNG_BARK[name], size = map.width, n = size * size;
  if (!Y) return null;
  // 模様を縮める樹種は、縮めた画像を並べてから加工する
  const read = c => {
    const t = document.createElement('canvas'); t.width = t.height = size;
    const g = t.getContext('2d', { willReadFrequently: true }), w = size / Y.shrink;
    for (let y = 0; y < Y.shrink; y++) for (let x = 0; x < Y.shrink; x++) g.drawImage(c, x * w, y * w, w, w);
    return { t, g, px: g.getImageData(0, 0, size, size) };
  };
  const write = ({ t, g, px }) => { g.putImageData(px, 0, 0); return t; };
  const color = read(map), C = color.px.data, clamp = x => Math.max(0, Math.min(255, x));
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = .2126 * C[4*i] + .7152 * C[4*i+1] + .0722 * C[4*i+2];
  // 皮目：横にならした明るさが、縦の周りより明るい所
  const lent = new Float32Array(n);
  if (Y.lenticel) {
    const along = tileBlur(lum, size, 7, 0), around = tileBlur(along, size, 0, 9);
    for (let i = 0; i < n; i++) lent[i] = THREE.MathUtils.smoothstep((along[i] - around[i]) * Y.lenticel.gain, 9, 30);
  }
  for (let c = 0; c < 3; c++) {
    const src = new Float32Array(n); let mean = 0;
    for (let i = 0; i < n; i++) mean += src[i] = C[4*i+c];
    mean /= n;
    const low = tileBlur(src, size, 28, 28);
    for (let i = 0; i < n; i++) {
      const base = Y.tone[c] + (mean - Y.tone[c]) * .22 + (low[i] - mean) * Y.broad + (src[i] - low[i]) * Y.fine;
      C[4*i+c] = clamp(Y.lenticel ? base + (Y.lenticel.color[c] - base) * .72 * lent[i] : base);
    }
  }
  const out = { map: write(color), normal: null, orm: null };
  if (normal) {
    const N = read(normal), d = N.px.data;
    for (let i = 0; i < n; i++) {
      const w = Y.relief + (.9 - Y.relief) * lent[i];
      const x = (d[4*i] / 127.5 - 1) * w, y = (d[4*i+1] / 127.5 - 1) * w, z = Math.sqrt(Math.max(.05, 1 - x*x - y*y));
      d[4*i] = (x + 1) * 127.5; d[4*i+1] = (y + 1) * 127.5; d[4*i+2] = (z + 1) * 127.5;
    }
    out.normal = write(N);
  }
  // 粗さと遮蔽。元の画像に無い樹種は、明るさの細かな差から粗さだけを付ける
  const O = read(orm || map), d = O.px.data; let mean = 0;
  if (orm) { for (let i = 0; i < n; i++) mean += d[4*i+1]; mean /= n; }
  for (let i = 0; i < n; i++) {
    d[4*i] = orm ? 255 - (255 - d[4*i]) * .5 : 255;
    d[4*i+1] = clamp(255 * (Y.rough + .22 * lent[i]) + (orm ? (d[4*i+1] - mean) * .5 : 0));
    d[4*i+2] = 0; d[4*i+3] = 255;
  }
  out.orm = write(O);
  return [...blendBark({ map, normal, orm: orm || null }, out, [.34, .67]), out];
}
// 老木の樹皮が板ごとに残り、間から若い樹皮が見える中間の画像。残る場所は明るさの小さな山で決め、縁をぼかす
function blendBark(old, young, amounts){
  const size = old.map.width, n = size * size, data = c => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, size, size);
  const color = data(old.map).data, lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = .2126 * color[4*i] + .7152 * color[4*i+1] + .0722 * color[4*i+2];
  const near = tileBlur(lum, size, 4, 4), wide = tileBlur(lum, size, 40, 40), field = near.map((v, i) => v - wide[i]);
  const sorted = Float32Array.from({ length: 4096 }, (_, i) => field[Math.floor(i * n / 4096)]).sort(), soft = (sorted[3480] - sorted[615]) * .5;
  const mix = (a, b, amount) => {
    const A = data(a), d = A.data, y = data(b).data, edge = sorted[Math.floor(amount * 4095)];
    for (let i = 0; i < n; i++) {
      const w = .3 * amount + .7 * (1 - THREE.MathUtils.smoothstep(field[i], edge - soft, edge + soft));
      for (let c = 0; c < 3; c++) d[4*i+c] += (y[4*i+c] - d[4*i+c]) * w;
    }
    const t = document.createElement('canvas'); t.width = t.height = size; t.getContext('2d').putImageData(A, 0, 0);
    return t;
  };
  return amounts.map(amount => ({
    map: mix(old.map, young.map, amount), normal: old.normal && mix(old.normal, young.normal, amount), orm: old.orm ? mix(old.orm, young.orm, amount) : young.orm,
  }));
}
