// QA のクロージャの中だけで動く。撮影なしで、生成した木部の三角形を直接測る。
// 値は異常を見つけるための目安で、見た目の合否ではない。
const woodTriangles = () => {
  const g = trunk.geometry;
  return {pos: g.attributes.position.array, index: g.index.array, count: Math.min(g.index.array.length, g.drawRange.count)};
};
function rootOf(links, i){
  while (links[i] !== i) i = links[i] = links[links[i]];
  return i;
}
// 木の本体から離れている木部。面を約3cm間隔の点にして5cmの格子へ入れ、隣の格子までに触れない塊を数える
function floating(){
  const {pos: p, index: ix, count} = woodTriangles(), n = p.length / 3, CELL = .05, MIN_SIZE = .15;
  // UV のために複製した頂点は、位置（0.2mm単位）で1つに戻す
  const links = Int32Array.from({length: n}, (_, i) => i), same = new Map();
  for (let i = 0; i < n; i++) {
    const key = [0, 1, 2].map(a => Math.round(p[3 * i + a] * 5e3)).join();
    if (same.has(key)) links[rootOf(links, i)] = rootOf(links, same.get(key)); else same.set(key, i);
  }
  const used = new Uint8Array(n);
  for (let t = 0; t < count; t += 3) {
    const a = rootOf(links, ix[t]);
    links[rootOf(links, ix[t + 1])] = a; links[rootOf(links, ix[t + 2])] = a;
    used[ix[t]] = used[ix[t + 1]] = used[ix[t + 2]] = 1;
  }
  const members = new Map();
  for (let i = 0; i < n; i++) if (used[i]) {
    const r = rootOf(links, i);
    if (!members.has(r)) members.set(r, []);
    members.get(r).push(i);
  }
  // いちばん大きい塊（0番）を木の本体とみなす
  const parts = [...members.values()].sort((a, b) => b.length - a.length), partOf = new Int32Array(n);
  parts.forEach((part, k) => part.forEach(i => partOf[i] = k));
  const SX = 640000, SY = 800, grid = new Map(), cells = parts.map(() => new Set());
  const dist = (a, b) => Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
  for (let t = 0; t < count; t += 3) {
    const a = 3 * ix[t], b = 3 * ix[t + 1], c = 3 * ix[t + 2], part = partOf[ix[t]];
    const N = Math.min(40, Math.max(1, Math.ceil(Math.max(dist(a, b), dist(b, c), dist(c, a)) / .03)));
    for (let u = 0; u <= N; u++) for (let v = 0; v <= N - u; v++) {
      const w = N - u - v, at = k => Math.floor((u * p[a + k] + v * p[b + k] + w * p[c + k]) / N / CELL);
      const key = (at(0) + 400) * SX + (at(1) + 100) * SY + at(2) + 400;
      if (!grid.has(key)) grid.set(key, new Set());
      grid.get(key).add(part);
      if (part) cells[part].add(key);
    }
  }
  const joined = Int32Array.from(parts, (_, i) => i);
  for (let k = 1; k < parts.length; k++) for (const key of cells[k])
    for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++)
      for (const other of grid.get(key + x * SX + y * SY + z) ?? []) joined[rootOf(joined, k)] = rootOf(joined, other);
  const boxes = new Map();
  parts.forEach((part, k) => {
    const r = rootOf(joined, k);
    if (r === rootOf(joined, 0)) return;
    if (!boxes.has(r)) boxes.set(r, new THREE.Box3());
    for (const i of part) boxes.get(r).expandByPoint(V().fromArray(p, 3 * i));
  });
  const list = [...boxes.values()].map(box => ({sizeM: round(box.getSize(V()).length()), center: xyz(box.getCenter(V()))}))
    .filter(f => f.sizeM > MIN_SIZE).sort((a, b) => b.sizeM - a.sizeM);
  return {count: list.length, maxM: list[0]?.sizeM ?? 0, largest: list.slice(0, 4)};
}
// 幹の軸（いちばん太い子をたどった線）に直角な断面を20cmごとに取り、面積から等価半径を出す
function girth(){
  const {pos: p, index: ix, count} = woodTriangles(), REACH = 1.6;
  const kids = Array.from({length: tree.n}, () => []);
  for (let i = 1; i < tree.n; i++) if (tree.par[i] >= 0) kids[tree.par[i]].push(i);
  const axis = [nodeAt(0)];
  let forkM = null;
  for (let i = 0; ;) {
    const [a, b] = kids[i].sort((x, y) => tree.rad[y] - tree.rad[x]);
    if (a === undefined || tree.rad[a] < .03) break;
    if (forkM === null && b !== undefined && tree.rad[b] > .5 * tree.rad[a]) forkM = round(tree.py[i]);
    axis.push(nodeAt(i = a));
  }
  if (axis.length < 2) return {unavailable: 'trunk too thin'};
  const along = [0];
  for (let i = 1; i < axis.length; i++) along.push(along[i - 1] + axis[i].distanceTo(axis[i - 1]));
  const at = d => {
    let i = 1;
    while (i < axis.length - 1 && along[i] < d) i++;
    return axis[i - 1].clone().lerp(axis[i], THREE.MathUtils.clamp((d - along[i - 1]) / (along[i] - along[i - 1] || 1), 0, 1));
  };
  function radiusAt(d){
    const c = at(d), normal = at(d + .4).sub(at(Math.max(0, d - .4))).normalize();
    const u = V().set(1, 0, 0).cross(normal).normalize(), w = normal.clone().cross(u), offset = c.dot(normal) + 1.3e-4;
    const side = i => p[3 * i] * normal.x + p[3 * i + 1] * normal.y + p[3 * i + 2] * normal.z - offset;
    const links = new Map(), segments = [];
    const find = k => { while (links.get(k) !== k) k = links.get(k); return k; };
    for (let t = 0; t < count; t += 3) {
      const q = 3 * ix[t];
      if (Math.abs(p[q] - c.x) > REACH || Math.abs(p[q + 1] - c.y) > REACH || Math.abs(p[q + 2] - c.z) > REACH) continue;
      const v = [ix[t], ix[t + 1], ix[t + 2]], h = v.map(side), ends = [];
      for (let k = 0; k < 3; k++) {
        const j = (k + 1) % 3;
        if (h[k] > 0 === h[j] > 0) continue;
        const point = V().fromArray(p, 3 * v[k]).lerp(V().fromArray(p, 3 * v[j]), h[k] / (h[k] - h[j])).sub(c);
        const x = point.dot(u), z = point.dot(w);
        ends.push({x, z, key: Math.round(x * 2e3) + ',' + Math.round(z * 2e3), down: h[k] > 0});
      }
      if (ends.length < 2) continue;
      if (!ends[0].down) ends.reverse();
      for (const e of ends) if (!links.has(e.key)) links.set(e.key, e.key);
      links.set(find(ends[0].key), find(ends[1].key));
      segments.push(ends);
    }
    // 軸を囲む輪のうち、いちばん大きいもの
    const loops = new Map();
    for (const [a, b] of segments) {
      const key = find(a.key), loop = loops.get(key) ?? {area: 0, turn: 0}, cross = a.x * b.z - b.x * a.z;
      loop.area += cross / 2; loop.turn += Math.atan2(cross, a.x * b.x + a.z * b.z);
      loops.set(key, loop);
    }
    const areas = [...loops.values()].filter(l => Math.abs(l.turn) > 3).map(l => Math.abs(l.area));
    return areas.length ? Math.sqrt(Math.max(...areas) / Math.PI) : null;
  }
  const rows = [];
  for (let d = .4; d < Math.min(9, along.at(-1) * .7); d += .2) {
    const r = radiusAt(d);
    if (r !== null) rows.push({m: round(d), r});
  }
  // 枝の付け根だけのふくらみを除くため、前後40cmの最小を幹の太さとする
  const body = rows.map((q, i) => Math.min(...rows.slice(Math.max(0, i - 2), i + 3).map(x => x.r)));
  let low = null, swell = {ratio: 1};
  rows.forEach((q, i) => {
    if (q.m < .6) return;
    if (low === null || body[i] < body[low]) low = i;
    const ratio = body[i] / body[low];
    if (ratio > swell.ratio) swell = {ratio: round(ratio), fromM: rows[low].m, toM: q.m};
  });
  const breast = radiusAt(1.3);
  return {swell, dbhCm: breast && round(breast * 200), forkM, radiiCm: rows.filter((q, i) => i % 3 === 0).map(q => Math.round(q.r * 100))};
}
// 幹から外へ行くほど、地面からの高さが増す根。15度ごとの方位で調べる。
// 根の頂点だけを見る（傾いた幹や低い枝を、上がった根と数えない）
function rootRise(){
  if (P.rootSurface !== 'ground') return {unavailable: 'non-ground'};
  const {pos: p, index: ix, count} = woodTriangles(), R = tree.rad[0], sectors = Array.from({length: 24}, () => []);
  const seen = new Uint8Array(p.length / 3);
  for (let t = 0; t < count; t++) {
    const i = ix[t];
    if (seen[i]) continue;
    seen[i] = 1;
    if (tag(i).owner >= 0) continue;
    const x = p[3 * i], z = p[3 * i + 2], d = Math.hypot(x, z);
    if (d <= 2.6 * R || d >= 14 * R) continue;
    const h = p[3 * i + 1] - soil(x, z);
    if (h <= .02) continue;
    const row = sectors[Math.floor((Math.atan2(z, x) / Math.PI * 180 + 360) % 360 / 15)], ring = Math.floor(d / R);
    row[ring] = Math.max(row[ring] ?? 0, h);
  }
  let worst = {riseM: 0};
  sectors.forEach((row, k) => {
    let low = Infinity;
    row.forEach((h, ring) => {
      if (h - low > worst.riseM) worst = {riseM: round(h - low), azimuthDeg: k * 15, distanceM: round(ring * R)};
      low = Math.min(low, h);
    });
  });
  return worst;
}
const measures = {floating, girth, rootRise};
function measure(names = Object.keys(measures)){
  if (!current || running) throw Error('Generate first; wait for completion');
  if (!Array.isArray(names) || names.some(k => !Object.hasOwn(measures, k))) throw Error('Unknown measures');
  return Object.fromEntries(names.map(k => [k, measures[k]()]));
}
