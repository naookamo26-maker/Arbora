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
  trunkBow({ n, px, py, pz, par, dx, dy, dz, cont }, p);
  trunkBend({ n, px, py, pz, dx, dy, dz, par, cont, rad }, p);
  return { n, px, py, pz, par, dx, dy, dz, kids, rad, tips, cont, light, young: T.young || null };
}

/* ---------- 幹のゆるい曲がり ----------
   まっすぐ育つ樹種でも、実際の幹は風や光の偏り、傷の回復などで数度ずつゆるく曲がり、完全な直線にはならない。
   見た目の幹（太い子をたどる筋）に沿って、波長の長い曲がり（樹高の約半分）と短い曲がり（約1/5）を重ね、
   幹の各節でその先の幹を少しずつ回す（幹から出た枝は向きを変えず、付け根と一緒に平行に動く）。成長シミュレーションの後で形だけを変えるので、
   枝ぶり（乱数の並び）は変わらない。曲がりの量は樹種の bow × パラメータの「幹の曲がり」。
   幹の向きの振れは標準で最大 4〜5° ほど。根元 0.5m は曲げない（地面との継ぎ目とルートフレアを崩さない） */
// 樹種名から決まる数（0〜996）
const speciesHash = k => { let h = 7; for (const c of k) h = (h * 31 + c.charCodeAt(0)) % 997; return h; };
function trunkBow(T, p){
  const S = SPECIES[p.species] || {}, amt = (S.bow ?? 1) * (p.trunkBend ?? 1);
  if (amt <= 0.001 || T.n < 3) return;
  if (p.tc || (p.sim && p.sim.tc)) return;   // 幹のカーブを指定しているときは、そのカーブの形をそのまま使う（ゆるい曲がりを重ねない）
  const { n, px, py, pz, par, dx, dy, dz, cont } = T;
  const on = new Uint8Array(n); let k = 0, top = 0;
  while (k >= 0) { on[k] = 1; top = Math.max(top, py[k]); k = cont[k]; }
  if (top < 1) return;
  // シードと樹種ごとの位相（乱数列は消費しない）。樹種を混ぜないと、プリセットのシードが同じ樹種（サクラ・ナラ・カエデ・ブナは3）が
  // みな同じ向きに曲がっていた
  const sp = speciesHash(p.species);
  const hs = i => { const h = Math.sin((p.seed + 1) * 78.233 + sp * 0.7071 + i * 12.9898) * 43758.5453; return h - Math.floor(h); };
  const L1 = Math.max(2.5, top * 0.55), L2 = Math.max(1.2, top * 0.21);
  const th1 = 0.075 * amt, th2 = 0.035 * amt;   // 向きの振れ幅（rad）。曲率 = 振れ幅 × 2π/波長
  const ph = [0, 1, 2, 3].map(i => hs(i) * Math.PI * 2), dir1 = hs(4) * Math.PI * 2, dir2 = dir1 + (0.4 + hs(5)) * Math.PI;
  const kap = sAlong => {
    const a = th1 * 2 * Math.PI / L1 * Math.sin(2 * Math.PI * sAlong / L1 + ph[0]), b = th2 * 2 * Math.PI / L2 * Math.sin(2 * Math.PI * sAlong / L2 + ph[1]);
    const c = 0.5 * th1 * 2 * Math.PI / L1 * Math.sin(2 * Math.PI * sAlong / (L1 * 1.3) + ph[2]);   // 直交する向きにも少し（平面の中だけで曲がらないように）
    return [a * Math.cos(dir1) + b * Math.cos(dir2) - c * Math.sin(dir1), a * Math.sin(dir1) + b * Math.sin(dir2) + c * Math.cos(dir1)];
  };
  const ox = Float32Array.from(px), oy = Float32Array.from(py), oz = Float32Array.from(pz);
  const A = new Float32Array(n * 9); A[0] = A[4] = A[8] = 1;
  const along = new Float32Array(n), Q = new Array(9), C = new Array(9);
  const app = (ai, x, y, z) => [A[ai] * x + A[ai + 1] * y + A[ai + 2] * z, A[ai + 3] * x + A[ai + 4] * y + A[ai + 5] * z, A[ai + 6] * x + A[ai + 7] * y + A[ai + 8] * z];
  for (let i = 1; i < n; i++) {
    const q = par[i], ddx = ox[i] - ox[q], ddy = oy[i] - oy[q], ddz = oz[i] - oz[q], l = Math.hypot(ddx, ddy, ddz);
    if (on[i]) {
      along[i] = along[q] + l;
      // 根元から 0.5〜1.5m で曲がりを効かせ始める
      const w = Math.min(1, Math.max(0, (along[i] - 0.5) / 1.0));
      const [kx, kz] = kap(along[i]), km = Math.hypot(kx, kz), th = km * l * w;
      if (th > 1e-6) {
        // (kx,kz) の向きへ幹を倒す回転。回転軸は水平で、(kz,0,-kx) 方向
        const x = kz / km, z = -kx / km, c = Math.cos(th), sn = Math.sin(th), t = 1 - c;
        Q[0] = t * x * x + c; Q[1] = -sn * z; Q[2] = t * x * z;
        Q[3] = sn * z;        Q[4] = c;       Q[5] = -sn * x;
        Q[6] = t * x * z;     Q[7] = sn * x;  Q[8] = t * z * z + c;
        for (let r = 0; r < 3; r++) for (let cc = 0; cc < 3; cc++) C[r * 3 + cc] = A[q * 9 + r * 3] * Q[cc] + A[q * 9 + r * 3 + 1] * Q[3 + cc] + A[q * 9 + r * 3 + 2] * Q[6 + cc];
        for (let m = 0; m < 9; m++) A[i * 9 + m] = C[m];
      } else A.copyWithin(i * 9, q * 9, q * 9 + 9);
      // 節の回転はその節から先に効かせる（節 i 自身の位置は親の回転で決まる）
      const [ex, ey, ez] = app(q * 9, ddx, ddy, ddz);
      px[i] = px[q] + ex; py[i] = py[q] + ey; pz[i] = pz[q] + ez;
      const d = app(i * 9, dx[i], dy[i], dz[i]), dl = Math.hypot(d[0], d[1], d[2]) || 1;
      dx[i] = d[0] / dl; dy[i] = d[1] / dl; dz[i] = d[2] / dl;
    } else {
      // 幹から出た枝は回さず、付け根の移動分だけ平行に動かす。枝ごと回すと、幹が大きく曲がったとき樹冠の上側の小枝と葉まで
      // 横へ倒れ、上から見て葉が薄くなった（実際の木では、曲がった後に伸びた枝と葉は光の方＝上へ向き直る）
      px[i] = px[q] + ddx; py[i] = py[q] + ddy; pz[i] = pz[q] + ddz;
    }
  }
}


/* ---------- 木全体をカーブに沿って曲げる（幹のカーブの「木全体を曲げる」） ----------
   カーブを作ったときの形（基準：p.trunkCurveRest。今の幹と樹冠の真ん中を通る線）を、編集したカーブ（p.trunkCurve）へ変える。
   空間ごと歪める（ケージ変形）と枝がぐにゃりと曲がって木らしさがなくなるので（ユーザーの指摘）、曲げるのは幹だけにする。
   1. 空間の変形 M を作る：両方のカーブを長さの割合で対応させ、平行移動の枠（ねじれの少ない枠）どうしの回転で、高さごとにずれを置き直す。
      回転は半分だけ（幹が傾いても枝は上へ向き直るので）。基準カーブの先端より上は、先端の向きの延長を基準にする
   2. 幹（根元から太い子をたどる筋）の節だけを M でなめらかに曲げる
   3. 幹以外の枝は、軸（付け根から太い子をたどる1本の枝）ごとに剛体として動かす。付け根は親の動いた位置に付いたまま、
      親の回転を受け継ぎ、さらに「その枝から先の重心」が M で動く先を向くように付け根まわりに回す。枝の形・長さ・分かれ方はそのまま。
      細い枝（先の節が少ない）ほど自分では回さず、親と一緒に動く
   成長シミュレーションは変えないので、点を動かしても速い */
function trunkBend(T, p){
  if (!p.useTrunkCurve || p.trunkCurveMode === 'guide' || !p.trunkCurve || !p.trunkCurveRest || p.trunkCurve.length !== p.trunkCurveRest.length) return;
  const V = q => new THREE.Vector3(q[0], q[1], q[2]);
  // 幹の太さ（高さごと）。太い所ほど急には曲がらない
  const tY = [], tR = []; for (let i = 0; i >= 0; i = T.cont[i]) { tY.push(T.py[i]); tR.push(T.rad[i]); }
  const rAt = y => { let k = 0; while (k < tY.length - 1 && tY[k + 1] < y) k++; return Math.max(0.06, tR[k]); };
  const LR0 = trunkCurveLen(p.trunkCurveRest); if (LR0 < 0.1) return;
  const N = Math.max(16, Math.min(800, Math.ceil(LR0 / 0.05)));
  const sR = trunkBendPath(p.trunkCurveRest, N, rAt), sC = trunkBendPath(p.trunkCurve, N, rAt);
  const LR = pathLen(sR), cC = { getLength: () => pathLen(sC) };
  const frames = s => { const Ts = [], Ns = []; for (let i = 0; i <= N; i++) { const a = s[Math.max(0, i - 1)], b = s[Math.min(N, i + 1)]; Ts.push(b.clone().sub(a).normalize()); }
    let n0 = new THREE.Vector3(1, 0, 0); n0.addScaledVector(Ts[0], -n0.dot(Ts[0])).normalize(); if (n0.lengthSq() < 0.5) n0.set(0, 0, 1);
    Ns.push(n0); const q = new THREE.Quaternion();
    for (let i = 1; i <= N; i++) { q.setFromUnitVectors(Ts[i - 1], Ts[i]); Ns.push(Ns[i - 1].clone().applyQuaternion(q)); }
    return Ts.map((t, i) => new THREE.Matrix4().makeBasis(t, Ns[i], new THREE.Vector3().crossVectors(t, Ns[i]))); };
  const fR = frames(sR), fC = frames(sC), I = new THREE.Quaternion();
  const rq = fR.map((m, i) => I.clone().slerp(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().multiplyMatrices(fC[i], m.clone().transpose())), 0.5));
  const ys = new Float32Array(N + 1); let ym = -Infinity; for (let i = 0; i <= N; i++) { ym = Math.max(ym, sR[i].y); ys[i] = ym; }
  const tE = new THREE.Vector3().subVectors(sR[N], sR[N - 1]).normalize(), tEC = new THREE.Vector3().subVectors(sC[N], sC[N - 1]).normalize();
  const lenC = cC.getLength() / LR;
  const n = T.n, mx = new Float32Array(n), my = new Float32Array(n), mz = new Float32Array(n), kk = new Int32Array(n);
  const v = new THREE.Vector3(), base = new THREE.Vector3();
  // 1. 空間の変形 M（各節の行き先と、その高さの回転の番号）
  for (let i = 0; i < n; i++) {
    const y = T.py[i]; let k, ext = 0;
    if (y >= ys[N]) { k = N; ext = tE.y > 0.05 ? (y - sR[N].y) / tE.y : 0; }
    else { let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ys[m] <= y) lo = m; else hi = m; } k = y - ys[lo] > ys[hi] - y ? hi : lo; }
    base.copy(sR[k]).addScaledVector(tE, ext);
    v.set(T.px[i], y, T.pz[i]).sub(base).applyQuaternion(rq[k]).add(sC[k]).addScaledVector(tEC, ext * lenC);
    mx[i] = v.x; my[i] = v.y; mz[i] = v.z; kk[i] = k;
  }
  // 枝ごとの「先の重心」（元の位置と M で動かした位置）と節の数。親は子より番号が小さい
  const cnt = new Float32Array(n), ox = new Float32Array(n), oy = new Float32Array(n), oz = new Float32Array(n), tx = new Float32Array(n), ty = new Float32Array(n), tz = new Float32Array(n);
  for (let i = n - 1; i >= 0; i--) {
    cnt[i] += 1; ox[i] += T.px[i]; oy[i] += T.py[i]; oz[i] += T.pz[i]; tx[i] += mx[i]; ty[i] += my[i]; tz[i] += mz[i];
    const q = T.par[i]; if (q >= 0) { cnt[q] += cnt[i]; ox[q] += ox[i]; oy[q] += oy[i]; oz[q] += oz[i]; tx[q] += tx[i]; ty[q] += ty[i]; tz[q] += tz[i]; }
  }
  // 幹：根元から太い子をたどる筋
  const trunk = new Uint8Array(n); for (let i = 0; i >= 0; i = T.cont[i]) trunk[i] = 1;
  const nx = new Float32Array(n), ny = new Float32Array(n), nz = new Float32Array(n), Q = new Array(n);
  const d0 = new THREE.Vector3(), d1 = new THREE.Vector3(), qf = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    const q = T.par[i];
    if (trunk[i]) { nx[i] = mx[i]; ny[i] = my[i]; nz[i] = mz[i]; Q[i] = rq[kk[i]]; }   // 2. 幹はなめらかに曲げる
    else if (T.cont[q] === i && !trunk[q]) {                                              // 3. 同じ枝の続き：同じ剛体の動き
      Q[i] = Q[q]; v.set(T.px[i] - T.px[q], T.py[i] - T.py[q], T.pz[i] - T.pz[q]).applyQuaternion(Q[i]);
      nx[i] = nx[q] + v.x; ny[i] = ny[q] + v.y; nz[i] = nz[q] + v.z;
    } else {                                                                              // 3. 枝の付け根：親の回転を受け継ぎ、先の重心が向かう先へ回す
      const c = cnt[i], qp = Q[q];
      d0.set(ox[i] / c - T.px[q], oy[i] / c - T.py[q], oz[i] / c - T.pz[q]).applyQuaternion(qp);
      d1.set(tx[i] / c - nx[q], ty[i] / c - ny[q], tz[i] / c - nz[q]);
      let R = qp;
      if (d0.lengthSq() > 1e-6 && d1.lengthSq() > 1e-6) { qf.setFromUnitVectors(d0.normalize(), d1.normalize()); R = I.clone().slerp(qf, Math.min(1, c / 60)).multiply(qp); }
      Q[i] = R; v.set(T.px[i] - T.px[q], T.py[i] - T.py[q], T.pz[i] - T.pz[q]).applyQuaternion(R);
      nx[i] = nx[q] + v.x; ny[i] = ny[q] + v.y; nz[i] = nz[q] + v.z;
    }
  }
  for (let i = 0; i < n; i++) {
    T.px[i] = nx[i]; T.py[i] = ny[i]; T.pz[i] = nz[i];
    v.set(T.dx[i], T.dy[i], T.dz[i]).applyQuaternion(Q[i]); T.dx[i] = v.x; T.dy[i] = v.y; T.dz[i] = v.z;
  }
}

/* ---------- 幹のカーブの線（木全体を曲げるとき） ----------
   制御点を「通る」線（Catmull-Rom）だと、点を大きく動かしたときに行き過ぎてうねり、ゴムのような幹になった（ユーザーの指摘）。
   そこで制御点に「引かれる」なめらかな線（両端を固定した3次 B スプライン）にし、さらに幹の太さに応じて曲がりの急さを抑える。
   実際の幹は太いほど曲がりにくく、曲がる所も大きな半径でゆるく曲がる。最小の曲げ半径は幹の半径の BEND_K 倍 */
const BEND_K = 12;
function bsplinePoints(pts, M){
  const n = pts.length, deg = Math.min(3, n - 1), span = n - deg, kn = [];
  for (let i = 0; i < n + deg + 1; i++) kn.push(i <= deg ? 0 : i >= n ? span : i - deg);
  const out = [];
  for (let s = 0; s <= M; s++) {
    const u = Math.min(span - 1e-9, s / M * span);
    let k = deg; while (k < n - 1 && kn[k + 1] <= u) k++;
    // de Boor
    const d = []; for (let j = 0; j <= deg; j++) { const q = pts[k - deg + j]; d.push([q[0], q[1], q[2]]); }
    for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) {
      const i = k - deg + j, a = (u - kn[i]) / ((kn[i + deg - r + 1] - kn[i]) || 1);
      for (let c = 0; c < 3; c++) d[j][c] = (1 - a) * d[j - 1][c] + a * d[j][c];
    }
    out.push(new THREE.Vector3(d[deg][0], d[deg][1], d[deg][2]));
  }
  return out;
}
const pathLen = S => { let L = 0; for (let i = 1; i < S.length; i++) L += S[i].distanceTo(S[i - 1]); return L; };
function resamplePath(S, N){
  const acc = [0]; for (let i = 1; i < S.length; i++) acc.push(acc[i - 1] + S[i].distanceTo(S[i - 1]));
  const L = acc[acc.length - 1], out = []; let j = 1;
  for (let k = 0; k <= N; k++) { const s = L * k / N; while (j < S.length - 1 && acc[j] < s) j++;
    const t = (s - acc[j - 1]) / ((acc[j] - acc[j - 1]) || 1); out.push(S[j - 1].clone().lerp(S[j], Math.min(1, Math.max(0, t)))); }
  return out;
}
const trunkCurveLen = pts => pathLen(bsplinePoints(pts, Math.max(40, pts.length * 30)));
// 曲がりを抑えた幹の線：線の少し先（約1m）を目指して進み、1歩ごとの向きの変化を 歩幅 ÷ (BEND_K × 幹の半径) までにする
function trunkBendPath(pts, N, rAt){
  const S = resamplePath(bsplinePoints(pts, Math.max(40, pts.length * 30)), N);
  if (!rAt) return S;
  const ds = pathLen(S) / N, look = Math.max(1, Math.round(1.0 / Math.max(1e-3, ds)));
  const out = [S[0].clone()], q = new THREE.Quaternion();
  let dir = S[Math.min(N, look)].clone().sub(S[0]).normalize();
  for (let i = 1; i <= N; i++) {
    const p0 = out[i - 1], want = S[Math.min(N, i + look - 1)].clone().sub(p0);
    if (want.lengthSq() > 1e-8) { want.normalize();
      const ang = Math.acos(Math.min(1, Math.max(-1, dir.dot(want)))), maxA = ds / (BEND_K * rAt(p0.y));
      if (ang > maxA) { q.setFromUnitVectors(dir, want); dir.applyQuaternion(new THREE.Quaternion().slerp(q, maxA / ang)).normalize(); } else dir.copy(want); }
    out.push(p0.clone().addScaledVector(dir, ds));
  }
  return out;
}
