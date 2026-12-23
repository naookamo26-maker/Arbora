// QA のクロージャの中だけで動く。今の木部の面を、目標の3Dモデルの面へ寄せる編集（warp）を作る。
// 目標との差は参考の値。小さいほど自然とは限らないので、全身と近景を必ず見る。
let target = null;
const BIN = .05;
// 目標の点と法線（Float32 の Base64）を読み、5cmの格子に分ける
function loadTarget(positions, normals){
  const floats = text => new Float32Array(Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer);
  target = {p: floats(positions), n: floats(normals), grid: new Map()};
  if (!target.p.length || target.p.length !== target.n.length) throw Error('Invalid target');
  for (let i = 0; i < target.p.length; i += 3) {
    const key = warpKey(...[0, 1, 2].map(a => Math.floor(target.p[i + a] / BIN)));
    if (!target.grid.has(key)) target.grid.set(key, []);
    target.grid.get(key).push(i);
  }
  return target.p.length / 3;
}
// 面の向きが近い、いちばん近い目標の点への移動量。目標の面の端しか見つからない所は null
function toTarget(p, n, i, max){
  const {p: q, n: m, grid} = target, cell = [0, 1, 2].map(a => Math.floor(p[i + a] / BIN));
  let best = max * max, at = -1;
  for (let r = 0; r <= Math.ceil(max / BIN) && (r - 1) * BIN <= Math.sqrt(best); r++)
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c += Math.max(Math.abs(a), Math.abs(b)) === r ? 1 : 2 * r)
      for (const j of grid.get(warpKey(cell[0] + a, cell[1] + b, cell[2] + c)) ?? []) {
        if (m[j] * n[i] + m[j + 1] * n[i + 1] + m[j + 2] * n[i + 2] < .25) continue;
        const d = (q[j] - p[i]) ** 2 + (q[j + 1] - p[i + 1]) ** 2 + (q[j + 2] - p[i + 2]) ** 2;
        if (d < best) { best = d; at = j; }
      }
  if (at < 0) return null;
  const move = [0, 1, 2].map(a => q[at + a] - p[i + a]), length = Math.hypot(...move);
  // 面の途中なら、移動は目標の面にほぼ直角になる
  return length > .04 && Math.abs(move[0] * m[at] + move[1] * m[at + 1] + move[2] * m[at + 2]) < .5 * length ? null : move;
}
// 寄せる範囲の重み。高さ top と幹からの距離 reach の手前でなだらかに消し、土の中は動かさない
function fitWeight(x, y, z, {top, reach}){
  const s = THREE.MathUtils.smoothstep;
  return (1 - s(y, top - .5, top)) * (1 - s(Math.hypot(x, z), reach - .4, reach)) * s(y - soil(x, z), -.12, -.04);
}
function targetGap(options, geometry = trunk.geometry){
  if (!target) throw Error('Load a target first');
  const p = geometry.attributes.position.array, n = geometry.attributes.normal.array, gaps = [];
  let unmatched = 0;
  for (let i = 0; i < p.length; i += 3) {
    if (fitWeight(p[i], p[i + 1], p[i + 2], options) < .9) continue;
    const move = toTarget(p, n, i, options.max);
    if (move) gaps.push(Math.hypot(...move)); else unmatched++;
  }
  gaps.sort((a, b) => a - b);
  return {points: gaps.length + unmatched, unmatched, meanCm: round(gaps.reduce((a, b) => a + b, 0) / gaps.length * 100), p90Cm: round(gaps[Math.floor(.9 * (gaps.length - 1))] * 100)};
}
// 粗い格子から細かい格子の順に寄せる。amount は寄せる割合（1で目標の面まで）
function fit({cells = [.4, .2, .1, .05], repeat = 2, amount = 1, ...options}){
  if (!current || running) throw Error('Generate first; wait for completion');
  const before = targetGap(options), g = trunk.geometry.clone(), p = g.attributes.position.array, n = g.attributes.normal.array, strokes = [], start = p.slice();
  for (const cell of cells) for (let pass = 0; pass < repeat; pass++) {
    const sums = new Map();
    for (let i = 0; i < p.length; i += 3) {
      const weight = fitWeight(p[i], p[i + 1], p[i + 2], options);
      if (!weight) continue;
      const found = toTarget(p, n, i, options.max), trust = found ? 1 : .2;
      let move = found ? found.map((v, a) => weight * (amount * v + (1 - amount) * (start[i + a] - p[i + a]))) : [0, 0, 0];
      const length = Math.hypot(...move), limit = .45 * cell;   // 面が折り返さない大きさまで
      if (length > limit) move = move.map(v => v * limit / length);
      const c = [0, 1, 2].map(a => Math.floor(p[i + a] / cell)), u = [0, 1, 2].map(a => p[i + a] / cell - c[a]);
      for (let q = 0; q < 8; q++) {
        const f = trust * (q & 1 ? u[0] : 1 - u[0]) * (q & 2 ? u[1] : 1 - u[1]) * (q & 4 ? u[2] : 1 - u[2]);
        const at = [c[0] + (q & 1), c[1] + (q >> 1 & 1), c[2] + (q >> 2)], key = warpKey(...at);
        if (!sums.has(key)) sums.set(key, {at, move: [0, 0, 0], f: 0});
        const e = sums.get(key);
        for (let a = 0; a < 3; a++) e.move[a] += f * move[a];
        e.f += f;
      }
    }
    // 隣の格子点とならして、樹皮の伸びとしわを抑える
    const nodes = [];
    for (const {at, move, f} of sums.values()) {
      const sum = move.map(v => v * 2 / f);
      let count = 2;
      for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const e = sums.get(warpKey(at[0] + x, at[1] + y, at[2] + z));
        if (e?.f) { count += .5; for (let a = 0; a < 3; a++) sum[a] += .5 * e.move[a] / e.f; }
      }
      const mm = sum.map(v => Math.round(1000 * v / count));
      if (f && mm.some(Boolean)) nodes.push([...at, ...mm]);
    }
    const stroke = {op: 'warp', cell, nodes: warpEncode(nodes)};
    strokes.push(stroke); sculptWood(g, [stroke]);
  }
  const after = targetGap(options, g);
  g.dispose();
  return {before, after, strokes};
}
