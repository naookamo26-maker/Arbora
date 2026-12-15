/* ---------- 光と日陰：日当たりの悪い枝を枯れ落とす ----------
   葉のある枝先が、その下の空間に影を落とすとみなす（下に向かって広がるピラミッド状の影）。
   影を立体格子に足し合わせ、各枝の日当たりを求める。日当たりの平均が低い側枝は枯れて落ちる。
   樹齢が高いほど落ちやすくし、内側や下側の枝が抜けて、外側に葉の塊が残る樹冠に育てる。 */
function lightPrune(T, p){
  const { px, py, pz, par, kids } = T, n = px.length;
  const tips = new Int32Array(n);
  for (let i = n - 1; i >= 0; i--) { if (!kids[i].length) tips[i] = 1; if (i > 0) tips[par[i]] += tips[i]; }
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, px[i]); x1 = Math.max(x1, px[i]); y0 = Math.min(y0, py[i]); y1 = Math.max(y1, py[i]); z0 = Math.min(z0, pz[i]); z1 = Math.max(z1, pz[i]); }
  const cs = Math.max(p.seg * 2.5, 0.3), Q = 6;
  x0 -= cs * Q; z0 -= cs * Q; y0 -= cs * Q;
  const NX = Math.ceil((x1 - x0) / cs) + Q + 1, NY = Math.ceil((y1 - y0) / cs) + 2, NZ = Math.ceil((z1 - z0) / cs) + Q + 1;
  const S = new Float32Array(NX * NY * NZ);
  const vi = i => [Math.floor((px[i]-x0)/cs), Math.floor((py[i]-y0)/cs), Math.floor((pz[i]-z0)/cs)];
  const caster = i => i > 0 && tips[i] <= 3;
  // 枝先が多く集まっていても、ひとつの格子の影は1つ分として数える（葉の有無だけを見る）
  const occ = new Uint8Array(NX * NY * NZ);
  for (let i = 1; i < n; i++) if (caster(i)) { const [a, b, c] = vi(i); occ[(b * NZ + c) * NX + a] = 1; }
  for (let v = 0; v < occ.length; v++) {
    if (!occ[v]) continue;
    const a = v % NX, c = Math.floor(v / NX) % NZ, b = Math.floor(v / (NX * NZ));
    for (let q = 1; q <= Q; q++) {
      const yy = b - q; if (yy < 0) break;
      const w = Math.pow(0.5, q);
      for (let ddx = -q; ddx <= q; ddx++) for (let ddz = -q; ddz <= q; ddz++) {
        const xx = a + ddx, zz = c + ddz;
        if (xx < 0 || zz < 0 || xx >= NX || zz >= NZ) continue;
        S[(yy * NZ + zz) * NX + xx] += w;
      }
    }
  }
  // 各枝先の日当たり（0〜1）：その格子に上から落ちる影が多いほど暗い
  let maxS = 1e-6; for (let v = 0; v < S.length; v++) if (occ[v] && S[v] > maxS) maxS = S[v];
  const sumE = new Float32Array(n), cnt = new Float32Array(n), E = new Float32Array(n).fill(1), Es = [];
  for (let i = 1; i < n; i++) if (caster(i)) { const [a, b, c] = vi(i); E[i] = 1 - S[(b * NZ + c) * NX + a] / maxS; Es.push(E[i]); }
  for (let i = n - 1; i >= 1; i--) {
    if (caster(i)) { sumE[i] += E[i]; cnt[i] += 1; }
    sumE[par[i]] += sumE[i]; cnt[par[i]] += cnt[i];
  }
  // 主幹（最も枝先の多い子をたどる）は落とさない
  const keepTrunk = new Uint8Array(n); let k = 0; keepTrunk[0] = 1;
  while (kids[k].length) { let b = kids[k][0]; for (const c of kids[k]) if (tips[c] > tips[b]) b = c; k = b; keepTrunk[k] = 1; }
  // 日当たりの下位から何割を「日陰」とみなすか。樹齢が高いほど多くの枝が落ちる
  Es.sort((a, b) => a - b);
  const frac = p.prune * (0.08 + 0.3 * p.g) * (p.conifer ? 0.6 : 1);
  const theta = Es.length ? Es[Math.min(Es.length - 1, Math.floor(Es.length * frac))] : 0;
  const dead = new Uint8Array(n);
  for (let i = 1; i < n; i++) {
    if (dead[par[i]]) { dead[i] = 1; continue; }
    if (keepTrunk[i] || !cnt[i]) continue;
    if (kids[par[i]].length > 1 && sumE[i] / cnt[i] < theta) dead[i] = 1;
  }
  // 生き残った節点だけで木を組み直す
  const map = new Int32Array(n).fill(-1), U2 = newTree();
  U2.light = [];
  for (let i = 0; i < n; i++) {
    if (dead[i]) continue;
    map[i] = U2.add(px[i], py[i], pz[i], i ? map[par[i]] : -1, T.dx[i], T.dy[i], T.dz[i]);
    U2.light.push(cnt[i] ? sumE[i] / cnt[i] : 1);
  }
  return U2;
}

let simCache = null;
const S0 = p => SPECIES[p.species];
function generate(p){
  let T;
  if (p.conifer) { T = growConifer(p, rng(p.seed)); if (p.prune > 0) T = lightPrune(T, p); }
  else {
    // シミュレーション結果は使い回す。樹齢を上げたときは続きの年だけ計算する
    const key = JSON.stringify(p.sim, (k, v) => typeof v === 'function' ? String(v) : v) + p.upright + p.leader + p.density;
    if (!simCache || simCache.key !== key) simCache = { key, st: null };
    simCache.st = simBroadleaf(p.sim, p.age, simCache.st);
    T = viewAt(simCache.st, p.age);
  }
  const light = T.light || null;
  const { px, py, pz, par, dx, dy, dz, kids } = T;
  // パイプモデル：親の断面積は子の和（r^e = Σ r_child^e）
  const n = px.length;
  const rad = new Float32Array(n), tips = new Int32Array(n), cont = new Int32Array(n).fill(-1);
  for (let i = n - 1; i >= 0; i--) {
    if (!kids[i].length) { rad[i] = p.twig; tips[i] = 1; continue; }
    let s = 0, t = 0, best = -1, br = -1;
    // 続きの枝：太い子を選ぶ。ただし太さが近いときは、親の向きに近い（まっすぐ続く）子を選ぶ。
    // 太さだけで選ぶと、ほぼ同じ太さの分かれ目ごとに左右へ乗り移り、枝が節ごとにジグザグに見えるため
    const pq = par[i], ax = pq >= 0 ? px[i] - px[pq] : 0, ay = pq >= 0 ? py[i] - py[pq] : 1, az = pq >= 0 ? pz[i] - pz[pq] : 0, al = Math.hypot(ax, ay, az) || 1;
    for (const c of kids[i]) { s += Math.pow(rad[c], p.exponent); t += tips[c];
      const cx = px[c] - px[i], cy = py[c] - py[i], cz = pz[c] - pz[i], cl = Math.hypot(cx, cy, cz) || 1, al2 = (ax * cx + ay * cy + az * cz) / (al * cl);
      const sc = rad[c] * (0.8 + 0.2 * al2); if (sc > br) { br = sc; best = c; } }
    rad[i] = Math.pow(s, 1 / p.exponent); tips[i] = t; cont[i] = best;
  }
  // 樹齢に応じた幹の太さに合わせる。太い部分ほど大きく、枝先はそのままになるように対数で補間する
  const target = p.conifer ? 0.85 * (0.05 + 0.42 * Math.pow(p.g, 1.5)) * (S0(p).trunk ?? 1) : (0.03 + 0.5 * Math.pow(p.g, 1.3)) / 0.39 * (S0(p).dbh ?? 0.78) / 2;   // dbh：樹齢60年の胸高直径（m）。実測・資料の値（HANDOFF.md 参照）
  if (rad[0] > p.twig * 1.01) {
    const L0 = Math.log(rad[0] / p.twig), Lt = Math.log(target / p.twig);
    for (let i = 0; i < n; i++) if (rad[i] > p.twig) rad[i] = p.twig * Math.exp(Math.log(rad[i] / p.twig) / L0 * Lt);
  }
  // 長い枝ほど太くする：枝の長さ ÷ 半径 が一定以上にならないようにする（細くて極端に長い枝を防ぐ）
  const Lm = new Float32Array(n);
  for (let i = n - 1; i > 0; i--) { const q = par[i]; Lm[q] = Math.max(Lm[q], Lm[i] + Math.hypot(px[i]-px[q], py[i]-py[q], pz[i]-pz[q])); }
  for (let i = 1; i < n; i++) rad[i] = Math.min(Math.max(rad[i], Lm[i] / 140), rad[par[i]]);
  // 太さのメリハリ：太い主枝は少し太く(最大1.15倍)、中くらい〜細い枝ほど細くする（幹比の1.3乗）。
  // 実際の木では、数本の太い枝と多数の髪のように細い小枝の差が大きい（枝先は直径数mm）
  // 幹から直接出る枝（1段目）は細くせず太めに、2段目は中間、3段目以降は細くする
  { const R0 = rad[0], floor = p.twig * 0.6, lev = new Uint8Array(n), fork = !p.conifer && p.sim && p.sim.forkH > 0;
    for (let i = 1; i < n; i++) lev[i] = Math.min(3, lev[par[i]] + (cont[par[i]] === i ? 0 : 1));
    for (let i = 1; i < n; i++) {
      const x = rad[i] / R0, L = lev[i];
      // ほうき形（ケヤキ）の主枝は幹の続きなので、先のほうまで太さを保つ
      const f = L === 0 ? x : L === 1 ? (fork ? Math.min(0.85, 1.5 * Math.pow(x, 0.85)) : Math.min(0.8, x * 1.45)) : L === 2 ? (fork ? Math.min(0.6, x * 1.3) : Math.min(x * 1.15, 1.1 * Math.pow(x, 1.1))) : Math.min(x * 1.15, 1.23 * Math.pow(x, 1.3));
      rad[i] = Math.max(floor, R0 * f);
    }
    for (let i = 1; i < n; i++) rad[i] = Math.min(rad[i], rad[par[i]]); }
  return { n, px, py, pz, par, dx, dy, dz, kids, rad, tips, cont, light, young: T.young || null };
}

