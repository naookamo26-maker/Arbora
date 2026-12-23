/* ---------- 木部の頂点の編集 ----------
   できあがった木部の面を、位置で指定した操作で順番に動かす。頂点の番号は使わないので、
   面の作り方が少し変わっても同じ所に効く。座標は根元が原点の m（Y が上）。
   - grab    {at, radius, move}：半径の中を move だけ引く
   - inflate {at, radius, amount}：面の向きへ amount だけ膨らませる（負ならへこませる）
   - smooth  {at, radius, amount}：周りとならす（0〜1）
   - warp    {cell, nodes}：間隔 cell の格子点の移動量。間は線形につなぐ。nodes は warpEncode の文字列
   UV と苔はこのあとに作るので、動かした形に付いていく。骨格・小枝・葉・風の骨は動かさない。 */
const WARP_LIMIT = 1024;   // 格子の番号の範囲（±）
const warpKey = (i, j, k) => ((i + WARP_LIMIT) * 2048 + j + WARP_LIMIT) * 2048 + k + WARP_LIMIT;
// 格子点 [i,j,k,x,y,z]（移動量は mm）の並びと、保存用の文字列（16ビット整数の Base64）を行き来する
function warpEncode(nodes){
  const bytes = new Uint8Array(Int16Array.from(nodes.flat()).buffer);
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}
function warpDecode(text){
  const bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0)), v = new Int16Array(bytes.buffer), nodes = new Map();
  for (let i = 0; i < v.length; i += 6) nodes.set(warpKey(v[i], v[i + 1], v[i + 2]), v.subarray(i + 3, i + 6));
  return nodes;
}
function validSculpt(s){
  const within = (v, limit) => Number.isFinite(v) && Math.abs(v) <= limit;
  const point = (a, limit) => Array.isArray(a) && a.length === 3 && a.every(v => within(v, limit));
  if (s?.op === 'warp') {
    if (!(s.cell >= .02 && s.cell <= 5) || typeof s.nodes !== 'string' || s.nodes.length > 4e6) return false;
    try {
      const bytes = atob(s.nodes);
      if (bytes.length % 12) return false;
      const v = new Int16Array(Uint8Array.from(bytes, c => c.charCodeAt(0)).buffer);
      return v.every((q, i) => i % 6 > 2 || (q >= -WARP_LIMIT && q < WARP_LIMIT));
    } catch { return false; }
  }
  if (!point(s?.at, 100) || !(s.radius > 0 && s.radius <= 10)) return false;
  return s.op === 'grab' ? point(s.move, 5) : s.op === 'inflate' ? within(s.amount, 2) : s.op === 'smooth' && s.amount >= 0 && s.amount <= 1;
}
function sculptWood(g, strokes){
  if (!strokes?.length) return g;
  const { position, normal } = g.attributes, p = position.array, n = normal.array, ix = g.index.array;
  const moved = new Uint8Array(position.count), original = n.slice();
  for (const s of strokes) {
    if (s.op === 'warp') {
      const nodes = warpDecode(s.nodes), c = s.cell;
      for (let i = 0; i < p.length; i += 3) {
        const a = Math.floor(p[i] / c), b = Math.floor(p[i + 1] / c), d = Math.floor(p[i + 2] / c);
        const u = p[i] / c - a, v = p[i + 1] / c - b, w = p[i + 2] / c - d;
        let x = 0, y = 0, z = 0, hit = false;
        for (let q = 0; q < 8; q++) {
          const m = nodes.get(warpKey(a + (q & 1), b + (q >> 1 & 1), d + (q >> 2)));
          if (!m) continue;
          const t = (q & 1 ? u : 1 - u) * (q & 2 ? v : 1 - v) * (q & 4 ? w : 1 - w) / 1000;
          x += m[0] * t; y += m[1] * t; z += m[2] * t; hit = true;
        }
        if (hit) { p[i] += x; p[i + 1] += y; p[i + 2] += z; moved[i / 3] = 1; }
      }
      continue;
    }
    // 中心から半径の端へ、なだらかに弱める
    const weights = new Map();
    for (let i = 0; i < position.count; i++) {
      const t = Math.hypot(p[3 * i] - s.at[0], p[3 * i + 1] - s.at[1], p[3 * i + 2] - s.at[2]) / s.radius;
      if (t < 1) weights.set(i, (1 - t * t) ** 2);
    }
    const steps = new Map();
    if (s.op === 'smooth') {
      const around = new Map([...weights.keys()].map(i => [i, [0, 0, 0, 0]]));
      for (let t = 0; t < ix.length; t += 3) for (let k = 0; k < 3; k++) {
        const sum = around.get(ix[t + k]);
        if (!sum) continue;
        for (const j of [ix[t + (k + 1) % 3], ix[t + (k + 2) % 3]]) { for (let c = 0; c < 3; c++) sum[c] += p[3 * j + c]; sum[3]++; }
      }
      for (const [i, sum] of around) if (sum[3]) steps.set(i, [0, 1, 2].map(c => (sum[c] / sum[3] - p[3 * i + c]) * s.amount));
    } else {
      if (s.op === 'inflate') g.computeVertexNormals();
      for (const i of weights.keys()) steps.set(i, s.op === 'grab' ? s.move : [0, 1, 2].map(c => n[3 * i + c] * s.amount));
    }
    for (const [i, step] of steps) {
      for (let c = 0; c < 3; c++) p[3 * i + c] += step[c] * weights.get(i);
      moved[i] = 1;
    }
  }
  // 動かしていない所は、元の法線を保つ
  g.computeVertexNormals();
  for (let i = 0; i < moved.length; i++) if (!moved[i]) for (let c = 0; c < 3; c++) n[3 * i + c] = original[3 * i + c];
  return g;
}
// 編集は、作ったときのシード・樹齢の木にだけ効く
const sculptOf = p => p.woodSculpt?.seed === p.seed && p.woodSculpt.age === p.age ? p.woodSculpt.strokes : null;
