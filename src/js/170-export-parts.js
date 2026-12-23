/* ---------- 書き出す形の用意 ----------
   葉・花：形（110 の5段階）と量を別々に選ぶ。画面で見える形は、どれも同じ形で書き出せる。
   木部：画面と同じ形か、骨格から作る細い角柱（簡略）。画面と同じ形のときは、根を地表から選んだ深さまで残す（地面の起伏に沿って測る）。 */
// 残す三角形だけの木部を作る。使わない頂点を詰め、UVの切れ目（seamSources）の対応も付け直す
function woodSubset(geo, keep){
  const ix = geo.index.array, { position, normal, uv } = geo.attributes, J = geo.userData.junctions;
  const seams = J?.seamSources, base = seams ? J.controlPoints : position.count;
  const points = new Map(), copies = new Map(), corners = [], ends = geo.groups.map(() => 0);
  for (let i = 0; i < ix.length; i += 3) if (keep(ix[i], ix[i + 1], ix[i + 2])) for (let k = 0; k < 3; k++) {
    const v = ix[i + k], q = v < base ? v : seams[v - base];
    if (!points.has(q)) points.set(q, points.size);
    if (v >= base && !copies.has(v)) copies.set(v, copies.size);
    corners.push(v);
    if (!k) geo.groups.forEach((s, j) => { if (i >= s.start && i < s.start + s.count) ends[j] += 3; });
  }
  const from = [...points.keys(), ...copies.keys()], n = points.size, g = new THREE.BufferGeometry();
  const pick = a => { const out = new Float32Array(from.length * a.itemSize); from.forEach((v, i) => { for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.array[v * a.itemSize + c]; }); return new THREE.BufferAttribute(out, a.itemSize); };
  g.setAttribute('position', pick(position)); g.setAttribute('normal', pick(normal)); g.setAttribute('uv', pick(uv));
  g.setIndex(corners.map(v => v < base ? points.get(v) : n + copies.get(v)));
  // 樹皮の段階の分かれ目を引き継ぐ（面の順番は変わらない）
  ends.reduce((start, count, j) => { if (count) g.addGroup(start, count, geo.groups[j].materialIndex); return start + count; }, 0);
  if (seams) g.userData.junctions = { controlPoints: n, seamSources: Int32Array.from(copies.keys(), v => points.get(seams[v - base])) };
  return g;
}
// 遠景用の木部。幹と枝の節をつないだ角柱で、太いほど面を増やす。葉に隠れる細い枝先は省く。
// UVは面ごとに樹皮の実寸の幅で切り出し、上（+V）を枝の先へそろえる
function farWood(T, species, age){
  const grades = barkNodeGrades(T, { species, age }), stages = [0, 1, 2, 3].map(() => ({ pos: [], nor: [], uv: [] })), name = BARK2_OF[species], tileW = BARK2.tile(name), atlas = species === 'サクラ' ? BARK2.atlas : null, R = rng(97);
  const at = i => new THREE.Vector3(T.px[i], T.py[i], T.pz[i]);
  const radius = i => T.rad[i] * (1 + 1.1 * Math.exp(-Math.max(0, T.py[i]) / (2.2 * T.rad[0])) * (T.rad[i] > T.rad[0] * 0.6 ? 1 : 0));
  const patch = (w, h, r) => {   // 幅 w・高さ h（m）の面に貼る UV の範囲
    if (!atlas) { const u = R(), v = R(); return [u, v, u + w / tileW, v + h / tileW]; }
    const { left, span, size } = atlas.tiles[r > 0.12 ? 2 : r > 0.04 ? 1 : 0], W = span - 2 * atlas.pad, H = atlas.height - 2 * atlas.pad;
    const pw = Math.min(W, w / tileW * size), ph = Math.min(H, h / tileW * size), x = left + atlas.pad + R() * (W - pw), y = atlas.pad + R() * (H - ph);
    return [x / atlas.width, y / atlas.height, (x + pw) / atlas.width, (y + ph) / atlas.height];
  };
  for (let s = 0; s < T.n; s++) {
    const q = T.par[s];
    if (s && T.cont[q] === s || T.rad[s] < 0.018) continue;   // 枝の始まりだけから、続きの節をたどる
    const line = s ? [[at(q), Math.min(T.rad[q], T.rad[s] * 1.15), grades[q]]] : [[at(0).setY(-0.25), radius(0) * 1.1, grades[0]]];
    for (let i = s; i >= 0 && T.rad[i] > 0.008; i = T.cont[i]) line.push([at(i), radius(i), grades[i]]);
    // ほぼまっすぐな区間の節を省く
    const path = [line[0]];
    for (let i = 1; i < line.length; i++) {
      const a = path.at(-1), b = line[i], c = line[i + 1];
      if (c && a[0].distanceTo(b[0]) < 1.6) {
        const t = a[0].distanceTo(b[0]) / Math.max(1e-6, a[0].distanceTo(c[0]));
        if (new THREE.Vector3().lerpVectors(a[0], c[0], Math.min(1, t)).distanceTo(b[0]) < 0.35 * b[1] && Math.abs(a[1] - b[1]) < 0.3 * a[1]) continue;
      }
      if (a[0].distanceTo(b[0]) > 1e-4) path.push(b);
    }
    if (path.length < 2) continue;
    const sides = path[1][1] > 0.12 ? 8 : path[1][1] > 0.05 ? 5 : 3;
    let x = null; const rings = path.map(([p, r], i) => {
      const d = new THREE.Vector3().subVectors(path[Math.min(i + 1, path.length - 1)][0], path[Math.max(0, i - 1)][0]).normalize();
      x ??= new THREE.Vector3(0, 0, 1).addScaledVector(d, -d.z).lengthSq() > 0.01 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
      x = x.clone().addScaledVector(d, -x.dot(d)).normalize();
      const y = new THREE.Vector3().crossVectors(d, x);
      return Array.from({ length: sides + 1 }, (_, k) => { const a = k / sides * 2 * Math.PI, n = x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a)); return { n, p: p.clone().addScaledVector(n, r) }; });
    });
    for (let i = 1; i < rings.length; i++) for (let k = 0; k < sides; k++) {
      const a = rings[i - 1][k], b = rings[i - 1][k + 1], c = rings[i][k + 1], e = rings[i][k];
      const { pos, nor, uv } = stages[barkStage(path[i][2])];   // 樹皮の段階
      const [u0, v0, u1, v1] = patch(a.p.distanceTo(b.p), a.p.distanceTo(e.p), path[i][1]);
      for (const [o, u, v] of [[a, u0, v0], [b, u1, v0], [c, u1, v1], [a, u0, v0], [c, u1, v1], [e, u0, v1]]) { pos.push(...o.p); nor.push(...o.n); uv.push(u, v); }
    }
  }
  const g = new THREE.BufferGeometry(), all = k => new THREE.Float32BufferAttribute(stages.flatMap(s => s[k]), k === 'uv' ? 2 : 3);
  g.setAttribute('position', all('pos')); g.setAttribute('normal', all('nor')); g.setAttribute('uv', all('uv'));
  stages.reduce((start, s, k) => { const n = s.pos.length / 3; if (n) g.addGroup(start, n, k); return start + n; }, 0);
  return g;
}
// 根を残す深さ（m）。傾いた地面や掘り下げた所に置いても根が途切れて見えないよう、標準は少し地中まで残す
const ROOT_DEPTHS = { '地表まで': 0.06, '30cm下まで（標準）': 0.3, '1m下まで': 1, 'すべて': Infinity };
const EXPORT_AMOUNTS = { 'すべて': 1, '70%': 0.7, '50%': 0.5, '30%': 0.3, '15%': 0.15, '5%': 0.05 };
const EXPORT_WOODS = { '画面と同じ': false, '簡略（遠くに置く木）': true };
// 葉・花の形の名前。段の番号は 110-leaf-shapes.js と同じ
const exportShapes = bloom => Object.fromEntries((bloom
  ? ['丸い花びら（花びら1枚が12面）', '◇の花びら（花びら1枚が2面）', '花1輪を1面', '花2輪を1面', '花5輪を1面']
  : ['葉の輪郭まで（一番細かい）', '葉1枚の形', '中くらい', '粗い', '一番粗い']).map((name, i) => [name, i]));
const EXPORT_MAX = 15e6;   // これより多い三角形は、ブラウザのメモリに収まらないおそれがあるので書き出さない
// level：葉・花の形の段。amount：残す小枝の割合。far：木部を簡略にするか。depth：残す根の深さ
function exportParts({ level, amount = 1, far = false, depth }){
  const geo = trunk.geometry;
  let wood = geo, moss = far ? null : mossMesh;
  if (far) wood = farWood(tree, P.species, P.age);
  else if (depth < Infinity) {
    const soil = rootSurface(derive(P)), y = geo.attributes.position, deep = v => y.getY(v) < (soil.height?.(y.getX(v), y.getZ(v)) ?? soil.groundY) - depth;
    wood = woodSubset(geo, (a, b, c) => !(deep(a) && deep(b) && deep(c)));
  }
  // 小枝は近いものどうしが続く順に並んでいるので、等間隔に抜けば樹冠全体がむらなく薄くなる
  const kept = []; if (P.leaves && leaves) for (let i = 0; i < leaves.count; i++) if (Math.floor((i + 1) * amount + 1e-9) > Math.floor(i * amount + 1e-9)) kept.push(i);
  const canopy = kept.length ? { isInstancedMesh: true, count: kept.length, geometry: sprigLod(leaves.geometry, level), getMatrixAt: (i, m) => leaves.getMatrixAt(kept[i], m) } : null;
  // 花は小枝ごとの色（日なたの白と、塊の奥の赤みのある陰）を4段の濃淡にまとめて書き出す
  if (canopy && P.species === 'サクラ' && P.blossom && leaves.instanceColor) {
    const C = leaves.instanceColor.array, order = kept.map((_, k) => k).sort((a, b) => C[3*kept[a]+1] - C[3*kept[b]+1]), sums = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
    canopy.tones = new Uint8Array(kept.length);
    order.forEach((k, j) => { const t = Math.min(3, Math.floor(4 * j / kept.length)), s = sums[t]; canopy.tones[k] = t; s[3]++; for (let c = 0; c < 3; c++) s[c] += C[3*kept[k]+c]; });
    canopy.toneColors = sums.map(s => new THREE.Color(s[0] / (s[3] || 1), s[1] / (s[3] || 1), s[2] / (s[3] || 1)));
  }
  const tris = g => (g.index?.count ?? g.attributes.position.count) / 3;
  return { wood: { geometry: wood }, canopy, moss, counts: { wood: tris(wood), canopy: canopy ? tris(canopy.geometry) * canopy.count : 0, moss: moss ? tris(moss.geometry) : 0 } };
}
