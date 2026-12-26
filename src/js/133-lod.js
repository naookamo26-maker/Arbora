/* ---------- LOD（距離別の軽い形） ----------
   画面の木から、遠くに置くほど軽い形を作る。書き出し（171）と、画面での確認（136）が同じものを使う。
     LOD0：画面と同じ木部・苔と、選んだ細かさの葉・花
     LOD1〜：面を減らした木部（089 の simplifyWood）と、本数を減らして1つずつ大きくした葉・花。苔は、濃い所の面の材質を替え、縁だけを重ねる（dressMoss）
     最後：多方向から焼いた木を映す板1枚（134-impostor.js）
   段の数、三角形の数、切り替わる距離は、使う人が 132 の lodSettings で決める。標準の値は、樹種や樹齢によらず同じにしてある
   （木が大きくても、遠くで占める画素は変わらないため） */
const LOD_BAKE = { wood: 16000, canopy: 60000, needles: 16000 };   // インポスターに焼く木の三角形の数。針葉は濃く写るので、葉を少なくする
const LOD_TIGHT = 8000;      // 木部の面がこれより少ない段は、幹が歪むより先に小枝を減らす（089）。葉を出さない木では4倍
const LOD_ROOTS = 0.6;       // LOD1 から先に残す根の深さ（m）
const LOD_MOSS_LIFT = .004;  // LOD で重ねる苔を、木部の面から浮かせる高さ（m）
const LOD_WOOD_MATS = [...BARK_MATS, mossFullMat, cutMat, deadMat];   // 木部の面の材質。並びは 085 の MOSS_WOOD・CUT_WOOD・DEAD_BARK
const triangleCount = g => (g.index?.count ?? g.attributes.position.count) / 3;
const woodCount = g => triangleCount(g) + (g.userData.moss ? triangleCount(g.userData.moss) : 0);   // 重ねた苔の縁も含む

// 面の一覧 { index, material, normal? } だけの木部を作る。使わない頂点を詰め、UVの切れ目（seamSources）の対応も付け直す
function pickWood(geo, { index, material, normal }){
  const J = geo.userData.junctions, seams = J?.seamSources, base = seams ? J.controlPoints : geo.attributes.position.count;
  const points = new Int32Array(base).fill(-1), copies = new Int32Array(geo.attributes.position.count - base).fill(-1), from = [], late = [];
  for (const v of index) {
    const q = v < base ? v : seams[v - base];
    if (points[q] < 0) { points[q] = from.length; from.push(q); }
    if (v >= base && copies[v - base] < 0) { copies[v - base] = late.length; late.push(v); }
  }
  const n = from.length, all = from.concat(late), g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(geo.attributes)) {
    const s = a.itemSize, src = k === 'normal' && normal ? normal : a.array, out = new src.constructor(all.length * s);
    all.forEach((v, i) => { for (let c = 0; c < s; c++) out[i*s+c] = src[v*s+c]; });
    g.setAttribute(k, new THREE.BufferAttribute(out, s, a.normalized));
  }
  // 材質ごとに並べる
  const ids = new Uint32Array(index.length), last = Math.max(0, ...new Set(material)); let o = 0;
  for (let m = 0; m <= last; m++) {
    const start = o;
    for (let f = 0; f < material.length; f++) if (material[f] === m) for (let k = 0; k < 3; k++) { const v = index[f*3+k]; ids[o++] = v < base ? points[v] : n + copies[v - base]; }
    if (o > start) g.addGroup(start, o - start, m);
  }
  g.setIndex(new THREE.BufferAttribute(ids, 1));
  if (seams) g.userData.junctions = { controlPoints: n, seamSources: Int32Array.from(late, v => points[seams[v - base]]) };
  return g;
}
// 根元の高さから depth より深い根を除いた面の一覧
function woodAbove(geo, depth){
  const ix = geo.index.array, y = geo.attributes.position, index = [], material = [];
  const deep = v => y.getY(v) < -depth;
  for (const { start, count, materialIndex } of geo.groups.length ? geo.groups : [{ start: 0, count: ix.length, materialIndex: 0 }])
    for (let i = start; i < start + count; i += 3) if (depth === Infinity || !(deep(ix[i]) && deep(ix[i+1]) && deep(ix[i+2]))) { index.push(ix[i], ix[i+1], ix[i+2]); material.push(materialIndex); }
  return { index: Uint32Array.from(index), material: Uint8Array.from(material) };
}
// 元の木部で、苔の薄い膜（125）が覆う割合を場所ごとに調べる。膜は木部の面から切り出してあるので、いちばん近い面へ返して数える。
// 戻り値の at(x, y, z) は、近くの面が覆われた割合（0〜1）
function mossCover(geo, faces){
  if (!mossMesh) return null;
  const P3 = geo.attributes.position.array, M = mossMesh.geometry, mp = M.attributes.position.array, mi = M.index.array;
  const cell = .04, cells = new Map(), mid = new Float32Array(faces.material.length * 3), size = new Float32Array(faces.material.length);
  const key = (x, y, z) => (Math.floor(x / cell) + 4096) * 67108864 + (Math.floor(y / cell) + 4096) * 8192 + Math.floor(z / cell) + 4096;
  const area = (p, a, b, c) => { const e = [0, 1, 2].map(k => p[b+k] - p[a+k]), f = [0, 1, 2].map(k => p[c+k] - p[a+k]); return .5 * Math.hypot(e[1]*f[2]-e[2]*f[1], e[2]*f[0]-e[0]*f[2], e[0]*f[1]-e[1]*f[0]); };
  M.computeBoundingBox(); const top = M.boundingBox.max.y + .1;
  for (let f = 0; f < faces.material.length; f++) {
    const [a, b, c] = [0, 1, 2].map(k => faces.index[f*3+k] * 3);
    if (P3[a+1] > top) continue;
    for (let k = 0; k < 3; k++) mid[f*3+k] = (P3[a+k] + P3[b+k] + P3[c+k]) / 3;
    size[f] = area(P3, a, b, c);
    const id = key(mid[f*3], mid[f*3+1], mid[f*3+2]), list = cells.get(id);
    if (list) list.push(f); else cells.set(id, [f]);
  }
  const nearest = (x, y, z) => {
    let near = cell * cell, best = -1;
    for (let dx = -1; dx < 2; dx++) for (let dy = -1; dy < 2; dy++) for (let dz = -1; dz < 2; dz++)
      for (const f of cells.get(key(x + dx*cell, y + dy*cell, z + dz*cell)) ?? []) { const d = (mid[f*3]-x)**2 + (mid[f*3+1]-y)**2 + (mid[f*3+2]-z)**2; if (d < near) { near = d; best = f; } }
    return best;
  };
  const cover = new Float32Array(faces.material.length), dense = [MOSS_COVER[P.species], 1];   // 面ごとの、苔に覆われた面積。縁は、抜かずに残る割合だけ数える
  for (const { start, count, materialIndex: m } of M.groups) if (m < 2) for (let i = start; i < start + count; i += 3) {
    const [a, b, c] = [mi[i] * 3, mi[i+1] * 3, mi[i+2] * 3], [x, y, z] = [0, 1, 2].map(k => (mp[a+k] + mp[b+k] + mp[c+k]) / 3);
    const best = nearest(x, y, z); if (best >= 0) cover[best] += dense[m] * area(mp, a, b, c);
  }
  return { top, at: (x, y, z) => { const f = nearest(x, y, z); return f < 0 ? 0 : Math.min(1, cover[f] / size[f]); } };
}
/* 面を減らした木部に苔を付ける。濃い苔に覆われた面は、材質を苔に替える。まばらな面と、濃い面に隣り合う面には、
   アルファ抜きの縁を少し浮かせて重ね、大きな三角形の形が苔の輪郭に出ないようにする。far（いちばん軽い段）では重ねない。戻り値は、重ねる面の一覧 */
function dressMoss(geo, { index, material }, cover, far){
  const P3 = geo.attributes.position.array, thin = [], spot = v => [0, 1, 2].map(k => Math.round(P3[v*3+k] * 20000)).join(), full = new Set();
  const amounts = Float32Array.from(material, (_, f) => {
    const [a, b, c] = [0, 1, 2].map(k => index[f*3+k] * 3);
    if (Math.min(P3[a+1], P3[b+1], P3[c+1]) > cover.top) return 0;
    const long = Math.max(...[[a, b], [b, c], [c, a]].map(([p, q]) => Math.hypot(P3[p] - P3[q], P3[p+1] - P3[q+1], P3[p+2] - P3[q+2]))), n = Math.min(8, Math.ceil(long / .025));
    let sum = 0, all = 0;   // 面の中をむらなく選んだ点で調べる
    for (let i = 0; i < n; i++) for (let j = 0; i + j < n; j++, all++) { const u = (i + 1/3) / n, v = (j + 1/3) / n, w = 1 - u - v; sum += cover.at(...[0, 1, 2].map(k => P3[a+k] * w + P3[b+k] * u + P3[c+k] * v)); }
    return sum / all;
  });
  const corners = f => [0, 1, 2].map(k => index[f*3+k]);
  amounts.forEach((s, f) => { if (s > (far ? .5 : .75) && material[f] < MOSS_WOOD) { material[f] = MOSS_WOOD; for (const v of corners(f)) full.add(spot(v)); } });
  if (!far) amounts.forEach((s, f) => { if (material[f] < MOSS_WOOD && (s > .2 || s > .1 && corners(f).some(v => full.has(spot(v))))) thin.push(f); });
  return thin;
}
// 重ねる苔の縁。木部の面を写し、面の向きへ LOD_MOSS_LIFT だけ浮かせる
function mossLayer(geo, { index, normal }, faces){
  if (!faces.length) return null;
  const g = pickWood(geo, { index: Uint32Array.from(faces.flatMap(f => [0, 1, 2].map(k => index[f*3+k]))), material: new Uint8Array(faces.length), normal });
  const p = g.attributes.position.array, n = g.attributes.normal.array;
  for (let i = 0; i < p.length; i++) p[i] += LOD_MOSS_LIFT * n[i];
  return g;
}
// 遠くの段ほど材質を減らし、描画の回数を抑える。樹皮は、広さが全体の share に満たない段階を、近い段階へまとめる。
function mergeStages(geo, { index, material }, { share, simple }){
  const P3 = geo.attributes.position.array, area = new Float64Array(WOOD_SLOTS), to = Uint8Array.from({ length: WOOD_SLOTS }, (_, m) => m);
  for (let f = 0; f < material.length; f++) {
    const [a, b, c] = [0, 1, 2].map(k => index[f*3+k] * 3), e = [0, 1, 2].map(k => P3[b+k] - P3[a+k]), g = [0, 1, 2].map(k => P3[c+k] - P3[a+k]);
    area[material[f]] += Math.hypot(e[1]*g[2]-e[2]*g[1], e[2]*g[0]-e[0]*g[2], e[0]*g[1]-e[1]*g[0]);
  }
  const bark = [0, 1, 2, 3], total = bark.reduce((s, m) => s + area[m], 0), big = bark.filter(m => area[m] > share * total);
  for (const m of bark) to[m] = big.reduce((p, q) => Math.abs(q - m) < Math.abs(p - m) ? q : p);
  if (simple) { to[CUT_WOOD] = to[DEAD_BARK] = big[0] ?? 0; }   // 遠くでは樹皮と見分けがつかない
  return material.map(m => to[m]);
}

/* 葉・花を、小枝の数の割合 amount だけ等間隔に選ぶ。小枝は近いものどうしが続く順に並んでいるので、樹冠全体がむらなく薄くなる。
   grow：減らした分だけ残りを大きくして、樹冠の濃さを保つ */
function pickSprigs(leaves, level, amount, grow = false){
  const ids = [];
  for (let i = 0; i < leaves.count; i++) if (Math.floor((i + 1) * amount + 1e-9) > Math.floor(i * amount + 1e-9)) ids.push(i);
  // 大きな面ほど重なりが減って濃く見えるので、面積を保つ倍率（0.5乗）より少し控える
  const scale = grow ? (leaves.count / Math.max(1, ids.length)) ** .44 : 1, middle = V3(), at = V3();
  if (scale !== 1) { const p = sprigLod(leaves.geometry, level).attributes.position; for (let i = 0; i < p.count; i++) middle.add(at.fromBufferAttribute(p, i)); middle.divideScalar(p.count); }
  return { ids, level, scale, middle };
}
// カード（113）で葉を選ぶ。まず込んだ所の小枝を割合 drop だけ外し、残りを canopy に収まる本数へ減らす。canopy がなければ減らさない
function cardSprigs(leaves, canopy = Infinity, { cuts, drop }){
  drop = 1 - (1 - drop) * (1 - cardSpare());
  const all = leaves.count, kept = Math.round(all * (1 - drop)), most = ([r, c]) => canopy / (2 * r * c), cut = cuts.find(c => most(c) >= .12 * all) ?? cuts.at(-1);
  const amount = Math.min(1, most(cut) / kept), pick = pickSprigs(leaves, LOD_COUNT - 1, amount, true); pick.cut = cut;   // drop の分は大きくして埋めない。埋めると重なりが減らない
  if (!drop) return pick;
  // 外す割合は、まわり（1.2m 四方の格子とその隣）の小枝の数に比例させる。まばらな枝先や下枝の葉は残る
  const M = leaves.instanceMatrix.array, cells = new Map(), at = i => [12, 13, 14].map(k => Math.floor(M[i*16+k] / 1.2)), key = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + z + 512;
  for (let i = 0; i < all; i++) { const k = key(...at(i)); cells.set(k, (cells.get(k) ?? 0) + 1); }
  const crowds = new Map(), crowd = i => {
    const [x, y, z] = at(i), k = key(x, y, z); if (crowds.has(k)) return crowds.get(k);
    let n = 0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) n += cells.get(key(x + a, y + b, z + c)) ?? 0;
    crowds.set(k, n); return n;
  };
  const load = Float32Array.from({ length: all }, (_, i) => crowd(i)), off = (i, k) => Math.min(.75, k * load[i]); let low = 0, high = 1;
  for (let turn = 0; turn < 24; turn++) { const k = (low + high) / 2; let sum = 0; for (let i = 0; i < all; i++) sum += off(i, k); if (sum < all - kept) low = k; else high = k; }
  pick.ids = []; let due = .5;
  for (let i = 0; i < all; i++) { due += (1 - off(i, low)) * amount; if (due >= 1) { due--; pick.ids.push(i); } }
  return pick;
}
// 段の葉・花。ポリゴンのまま減らさない段では、選んだ細かさで全部
const stepSprigs = (leaves, step) => step.tris || step.leaf ? sprigsFor(leaves, step) : pickSprigs(leaves, lodSettings.value.shape, 1);
const pickShape = (leaves, pick) => pick.cut ? leafCards.ready.shape(pick.cut) : sprigLod(leaves.geometry, pick.level);
const pickTriangles = (leaves, pick) => (pick.cut ? 2 * pick.cut[0] * pick.cut[1] : leaves.geometry.userData.lods[pick.level].count / 3) * pick.ids.length;
// 葉・花を、三角形の数 canopy に収まるように選ぶ。全部の小枝が収まるいちばん細かい形にし、どの形でも収まらなければ、いちばん粗い形で本数を減らす
const sprigShape = (leaves, canopy) => { let l = 2; while (l < LOD_COUNT - 1 && leaves.geometry.userData.lods[l].count / 3 * leaves.count > canopy) l++; return l; };
const sprigsFor = (leaves, { canopy, leaf, near }) => {
  const l = sprigShape(leaves, canopy), pick = leaf ? cardSprigs(leaves, canopy, leaf) : pickSprigs(leaves, l, Math.min(1, canopy / (leaves.geometry.userData.lods[l].count / 3 * leaves.count)), true);
  if (near) pick.middle.set(0, 0, 0);   // 近くで見る段は、付け根を中心に大きくする。ほかの段の合わせ方では、付け根が枝から数cm離れる
  return pick;
};
const sprigTriangles = (leaves, canopy) => leaves.geometry.userData.lods[sprigShape(leaves, canopy)].count / 3 * leaves.count;
// 大きくした小枝は、middle（葉の集まりの中心）を元の所に合わせる（枝の付け根に合わせると、樹冠が外へふくらむ）
const sprigMatrix = (leaves, { ids, scale, middle }, i, m) => {
  leaves.getMatrixAt(ids[i], m); if (scale === 1) return m;
  const e = m.elements; for (let k = 0; k < 3; k++) e[12+k] -= (scale - 1) * (e[k]*middle.x + e[4+k]*middle.y + e[8+k]*middle.z);
  for (let k = 0; k < 12; k++) e[k] *= scale;
  return m;
};

// 選んだ小枝だけの InstancedMesh。画面の葉と同じ属性を持つので、同じ材質で描ける。カードは専用の材質に替える
function sprigMesh(leaves, pick, material){
  if (pick.cut) material = leafCards.ready.material;
  const { ids } = pick, g = pickShape(leaves, pick).clone(), m = new THREE.Matrix4();
  const part = a => { const n = a.itemSize, to = new Float32Array(ids.length * n); ids.forEach((id, i) => { for (let c = 0; c < n; c++) to[i*n+c] = a.array[id*n+c]; }); return new THREE.InstancedBufferAttribute(to, n); };
  for (const [k, a] of Object.entries(leaves.geometry.attributes)) if (a.isInstancedBufferAttribute) g.setAttribute(k, part(a));
  const mesh = new THREE.InstancedMesh(g, material, ids.length);
  for (let i = 0; i < ids.length; i++) mesh.setMatrixAt(i, sprigMatrix(leaves, pick, i, m));
  mesh.instanceColor = part(leaves.instanceColor); mesh.frustumCulled = false;
  mesh.customDepthMaterial = pick.cut ? leafCards.ready.shadow : leaves.customDepthMaterial;
  return mesh;
}

// 配列の中身から作る印。同じ中身なら、作り直した別の配列でも同じになる。一度求めたら覚えておく
const dataMark = (() => {
  const known = new WeakMap();
  return a => {
    let m = known.get(a); if (m) return m;
    const w = a.byteLength % 4 || a.byteOffset % 4 ? a : new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4); let p = 0x811c9dc5, q = w.length;
    for (let i = 0; i < w.length; i++) { p = Math.imul(p ^ w[i], 0x01000193); p ^= p >>> 15; q = Math.imul(q + w[i] | 0, 0x9e3779b1) ^ q >>> 13; }
    known.set(a, m = (p >>> 0).toString(36) + '.' + (q >>> 0).toString(36)); return m;
  };
})();
const shapeMark = (g, names) => [...names.map(k => g.attributes[k]?.array), g.index?.array, g.userData.junctions?.seamSources].map(a => a ? dataMark(a) : '').join();

/* 今の木の、面を減らした木部。ready と get() は { steps: 段ごとの形（元のままの段は null）, far: インポスターと遠景の書き出しに使う形 }。
   重いのは面を減らす計算だけなので、その結果は木部の形（中身）と面の数ごとに控え、葉・花、苔、表示だけを変えたときや、
   設定・編集を元に戻したときは計算し直さない。計算は別の Worker で行い、木部の形が替わったら途中でもやめて null を返す */
const lodWood = (() => {
  let made = null;   // { trunk, leaves, key, job, list, all }
  const solved = []; // 新しい順の { mark, levels: 面の数 → pack した形 }
  let running = null;   // 計算中の { mark, job, stop }
  // 控えの法線は、使っている頂点の分だけ持つ
  const pack = ({ index, face, normal }) => { const used = Uint32Array.from(new Set(index)), some = new Float32Array(used.length * 3); used.forEach((v, i) => { for (let k = 0; k < 3; k++) some[i*3+k] = normal[v*3+k]; }); return { index, face, used, some }; };
  const unpack = ({ index, face, used, some }, size) => { const normal = new Float32Array(size); used.forEach((v, i) => { for (let k = 0; k < 3; k++) normal[v*3+k] = some[i*3+k]; }); return { index, face, normal }; };
  async function solve(mine, mark, m, goals){
    if (running && running.mark !== mark) running.stop();
    while (running) { await running.job.catch(() => {}); if (made !== mine) return null; }   // 同じ木部の計算が進んでいれば、待って使う
    let old = solved.find(s => s.mark === mark);
    if (old) solved.splice(solved.indexOf(old), 1); else old = { mark, levels: new Map() };
    solved.unshift(old); solved.length = Math.min(solved.length, isMobile() ? 1 : 2);   // 控えておく木の数
    const rest = goals.filter(n => !old.levels.has(n));
    if (rest.length) {
      const levels = await run(mark, m, rest); if (!levels) return null;
      rest.forEach((n, i) => old.levels.set(n, pack(levels[i])));
      // 設定を何度も変えたときにたまり続けないよう、使っていない面の数を古い順に捨てる
      for (const n of old.levels.keys()) { if (old.levels.size <= goals.length + 12) break; if (!goals.includes(n)) old.levels.delete(n); }
    }
    return made === mine ? goals.map(n => unpack(old.levels.get(n), m.position.length)) : null;
  }
  function run(mark, m, goals){
    const mine = { mark, stop(){} }, over = new Promise(resolve => { mine.stop = () => { mine.over = true; resolve(null); if (running === mine) running = null; }; });
    running = mine;
    const work = (async () => {
      const w = await startMeshWorker(), tight = P.leaves ? LOD_TIGHT : 4 * LOD_TIGHT;
      if (mine.over) { w?.terminate(); return null; }
      if (!w) return simplifyWood(m, goals, tight);
      try {
        return await Promise.race([over, new Promise((resolve, reject) => {
          w.onmessage = e => e.data.error ? reject(Error(e.data.error)) : resolve(e.data.levels);
          w.onerror = e => { e.preventDefault?.(); reject(Error(e.message || 'Worker が止まりました')); };
          w.postMessage({ simplify: m, goals, tight });
        })]);
      } finally { w.terminate(); }
    })();
    return mine.job = work.finally(() => { if (running === mine) running = null; });
  }
  async function build(mine){
    const geo = trunk.geometry, J = geo.userData.junctions;
    const faces = woodAbove(geo, LOD_ROOTS), mark = dataMark(faces.index) + shapeMark(geo, ['position', 'normal', 'uv']);
    const cover = mossCover(geo, faces);
    const { wants } = mine, goals = [...new Set(wants)].filter(n => n).sort((a, b) => b - a), pick = k => geo.attributes[k].array;
    const levels = await solve(mine, mark, { index: faces.index, position: pick('position'), normal: pick('normal'), uv: pick('uv'),
      seams: J?.seamSources ?? new Uint32Array(0), points: J?.controlPoints ?? geo.attributes.position.count }, goals);
    if (!levels || made !== mine) return null;
    // 軽い段ほど材質も減らす。面の数は、葉のある木の木部で比べる
    const all = levels.map(({ index, face, normal }, i) => {
      const n = goals[i] * (mine.leaves ? 1 : .25), l = { index, normal, material: Uint8Array.from(face, f => faces.material[f]) };
      const simple = n <= 40000, thin = cover && dressMoss(geo, l, cover, n <= 8000);
      const g = pickWood(geo, { ...l, material: mergeStages(geo, l, { share: n > 40000 ? .02 : n > 8000 ? .06 : .15, simple }) });
      g.userData.moss = thin && mossLayer(geo, l, thin);   // 重ねる苔の縁（なければ null）。材質は MOSS_MATS の先頭
      return g;
    });
    const of = n => n ? all[goals.indexOf(n)] : null;
    mine.all = all; return mine.list = { steps: wants.slice(0, -1).map(of), far: of(wants.at(-1)) };
  }
  // 段ごとの木部の面の数（元のままなら 0）と、最後に far の木部
  const wants = () => [...lodSettings.steps().filter(s => !s.card).map(s => s.wood ?? 0), LOD_BAKE.wood + (P.leaves ? 0 : LOD_BAKE.canopy)], key = () => wants().join();
  const fresh = () => made?.trunk === trunk && made.leaves === P.leaves && made.key === key();
  return {
    get key(){ return key(); },
    // 用意できていれば形、まだなら null
    get ready(){ return fresh() ? made.list : null; },
    get(){
      if (!fresh()) {
        for (const g of made?.all ?? []) { g.userData.moss?.dispose(); g.dispose(); }
        const mine = made = { trunk, leaves: P.leaves, key: key(), wants: wants(), list: null };
        mine.job = build(mine); mine.job.catch(() => { if (made === mine) made = null; });
      }
      return made.job;
    },
  };
})();
