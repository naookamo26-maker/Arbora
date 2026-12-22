/* ---------- 樹形の生成 ---------- */
function newTree(){
  const T = { px: [], py: [], pz: [], par: [], dx: [], dy: [], dz: [], kids: [] };
  T.add = (x, y, z, parent, ux, uy, uz) => { T.px.push(x); T.py.push(y); T.pz.push(z); T.par.push(parent); T.dx.push(ux); T.dy.push(uy); T.dz.push(uz); T.kids.push([]); if (parent >= 0) T.kids[parent].push(T.px.length - 1); return T.px.length - 1; };
  return T;
}

/* ---------- 広葉樹：1年ずつの成長シミュレーション ----------
   毎年つぎの順に進める。
   1. 若い枝（葉のある部分）が空間を占め、その下に影を落とす（下へ広がりながら薄くなる影）
   2. 各芽の日当たりを求め、根元へ向かって足し合わせる
   3. 根元から枝先へ「成長の勢い」を配る。分かれ目では日当たりの良い側に多く配る（主軸は少し優遇）
   4. 勢いのある芽が伸びて新しい枝になる。伸びる向きは「元の向き＋明るい方＋上向き＋ゆらぎ」
   5. 日当たりの悪い枝は枯れて落ちる。枯れた年を記録しておくので、どの年の姿でも再現できる */
function simBroadleaf(p, toYear, st){
  // しなりで過去の座標も動くので、年ごとの座標を控えておき（snapYear）、前の年の姿はその控えから取り出す（viewAt）。
  // 樹齢を下げても計算し直さない
  if (!st) st = simInit(p);
  while (st.year < toYear) { st.year++; simYear(st, p); snapYear(st); }
  return st;
}
// その年の節の座標と向き、幹の傾きを控える。今の年の姿もこの控えから取り出すので、
// 続きから計算しても、樹齢を下げて取り出しても同じ値になる
function snapYear(st){
  const T = st.T, n = T.px.length, pos = new Float32Array(n * 3), dir = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = T.px[i]; pos[i * 3 + 1] = T.py[i]; pos[i * 3 + 2] = T.pz[i];
    dir[i * 3] = T.dx[i]; dir[i * 3 + 1] = T.dy[i]; dir[i * 3 + 2] = T.dz[i];
  }
  (st.snaps ??= [])[st.year] = { pos, dir, lean: st.lean ? { ...st.lean } : undefined };
}

function simInit(p){
  const R = rng(p.seed);
  const T = { px: [], py: [], pz: [], par: [], dx: [], dy: [], dz: [], kids: [], born: [], dead: [], next: [], lat: [], ord: [], vf: [],
    bud: [] /* 0:なし 1:頂芽 */, lb: [] /* 側芽: [dx,dy,dz,年齢] or null */, lb2: [] /* 対生のもう一方の側芽 */, lat2: [], phy: [], wx: [], wy: [], wz: [] /* 枝の曲がりの状態（ゆっくり変わる） */ };
  const cs = 0.6, W = 22, HT = 40;
  const NX = Math.ceil(2 * W / cs), NY = Math.ceil(HT / cs), NZ = NX;
  const G = { cs, W, NX, NY, NZ, occ: new Float32Array(NX * NY * NZ), wood: new Float32Array(NX * NY * NZ), S: new Float32Array(NX * NY * NZ), side: new Float32Array(NX * NY * NZ),
    L: new Float32Array(NX * NY * NZ), seen: new Int32Array(NX * NY * NZ) };   // L は使うセルだけを年ごとに計算する（seen：計算した年）
  const st = { T, G, R, year: 0, tc: p.tc ? trunkCurveOf(p.tc) : null, tcK: 0 };
  addNode(st, 0, 0, 0, -1, 0, 1, 0, 0, 0);
  T.bud[0] = 1;
  // 幹から枝が出る方角の起点をシードごとに変える（どのシードでも太い枝が同じ方角へ出ないように）。乱数列は消費しない
  { const h = Math.sin((p.seed + 1) * 12.9898) * 43758.5453; T.phy[0] = (h - Math.floor(h)) * Math.PI * 2; }
  return st;
}

/* ---------- 幹のカーブ（道しるべ） ----------
   制御点を通る曲線（centripetal Catmull-Rom）を 5cm ごとの点に直しておく。主軸は毎節、
   「いま最も近いカーブ上の点」から少し先の点へ向かって伸びる（追従操舵）。カーブの先端を越えたら、
   先端の向きのまままっすぐ延ばした線を目標にし、その強さは 3m ほどでなめらかに弱めて、もとの伸び方に戻す */
function trunkCurveOf(tc){
  const cur = new THREE.CatmullRomCurve3(tc.pts.map(q => new THREE.Vector3(q[0], q[1], q[2])), false, 'centripetal');
  const L = Math.max(1e-3, cur.getLength()), n = Math.max(2, Math.ceil(L / 0.05) + 1), xs = new Float32Array(n * 3);
  cur.getSpacedPoints(n - 1).forEach((q, i) => { xs[i * 3] = q.x; xs[i * 3 + 1] = q.y; xs[i * 3 + 2] = q.z; });
  const te = cur.getTangentAt(1);
  return { xs, n, L, ds: L / (n - 1), ex: te.x, ey: te.y, ez: te.z, w: tc.w ?? 1 };
}
// カーブ上で根元から長さ s の点（先端より先は、先端の向きにまっすぐ延ばす）
function trunkCurveAt(C, s, out){
  const xs = C.xs;
  if (s >= C.L) { const o = s - C.L, k = (C.n - 1) * 3; out[0] = xs[k] + C.ex * o; out[1] = xs[k + 1] + C.ey * o; out[2] = xs[k + 2] + C.ez * o; return; }
  const f = Math.max(0, s) / C.ds, i = Math.min(C.n - 2, Math.floor(f)), t = f - i, a = i * 3, b = a + 3;
  out[0] = xs[a] + (xs[b] - xs[a]) * t; out[1] = xs[a + 1] + (xs[b + 1] - xs[a + 1]) * t; out[2] = xs[a + 2] + (xs[b + 2] - xs[a + 2]) * t;
}
// 主軸の先 (x,y,z) から向かう向き（単位ベクトル）と、その強さを out に入れる。st.tcK は前回いちばん近かった点（主軸は根元から先へ進むだけなので、その近くだけを探す）
function trunkSteer(C, st, x, y, z, len, out){
  const xs = C.xs, k0 = st.tcK || 0, k1 = Math.min(C.n - 1, k0 + Math.ceil(4 * len / C.ds) + 10);
  let best = k0, bd = Infinity;
  for (let k = Math.max(0, k0 - 4); k <= k1; k++) { const d = (xs[k * 3] - x) ** 2 + (xs[k * 3 + 1] - y) ** 2 + (xs[k * 3 + 2] - z) ** 2; if (d < bd) { bd = d; best = k; } }
  st.tcK = best;
  let s = best * C.ds;
  if (best === C.n - 1) { const k = best * 3, o = (x - xs[k]) * C.ex + (y - xs[k + 1]) * C.ey + (z - xs[k + 2]) * C.ez; if (o > 0) s = C.L + o; }
  trunkCurveAt(C, s + 1.5 * len, out);
  let dx = out[0] - x, dy = out[1] - y, dz = out[2] - z; const l = Math.hypot(dx, dy, dz) || 1;
  out[0] = dx / l; out[1] = dy / l; out[2] = dz / l; out[3] = C.w * Math.exp(-Math.max(0, s - C.L) / 3);
}

function addNode(st, x, y, z, parent, ux, uy, uz, ord, year){
  const T = st.T, i = T.px.length;
  T.px.push(x); T.py.push(y); T.pz.push(z); T.par.push(parent); T.dx.push(ux); T.dy.push(uy); T.dz.push(uz);
  T.kids.push([]); T.born.push(year); T.dead.push(Infinity); T.next.push(-1); T.lat.push(-1); T.ord.push(ord);
  T.bud.push(0); T.lb.push(null); T.lb2.push(null); T.lat2.push(-1); T.phy.push(0); T.wx.push(0); T.wy.push(0); T.wz.push(0);
  // 軸ごとの勢いのばらつき（輪郭の乱れ）：軸の始まりで決め、軸の中では受け継ぐ
  T.vf.push(parent >= 0 && T.ord[parent] === ord ? T.vf[parent] : 1);
  if (parent >= 0) T.kids[parent].push(i);
  return i;
}

const cellOf = (G, x, y, z) => {
  const a = Math.floor((x + G.W) / G.cs), b = Math.floor(y / G.cs), c = Math.floor((z + G.W) / G.cs);
  if (a < 0 || c < 0 || a >= G.NX || c >= G.NZ || b < 0 || b >= G.NY) return -1;
  return (b * G.NZ + c) * G.NX + a;
};

function simYear(st, p){
  const { T, G, R } = st, y = st.year, n = T.px.length;
  const { NX, NY, NZ } = G, layer = NX * NZ;
  const alive = i => T.dead[i] === Infinity;
  // --- 1. 影 ---
  G.occ.fill(0); G.wood.fill(0);
  // 生きている枝すべての混み具合（枝どうしが同じ場所へ入り込まないよう、伸びる向きを混んでいない方へ逃がすのに使う）
  for (let i = 0; i < n; i++) if (alive(i)) { const c = cellOf(G, T.px[i], T.py[i], T.pz[i]); if (c >= 0) G.wood[c] += 1; }
  // 若い葉の入っているセルの範囲。影・横からの光はこの範囲とその下にしか無いので、外は計算しない（結果は全体を計算したときと同じ）
  let a0 = NX, a1 = -1, c0 = NZ, c1 = -1, leafTop = -1;
  for (let i = 0; i < n; i++) if (alive(i) && T.born[i] >= y - 2) {
    const k = cellOf(G, T.px[i], T.py[i], T.pz[i]);
    if (k < 0) continue;
    G.occ[k] += 1;
    const b = Math.floor(k / layer), c = Math.floor((k - b * layer) / NX), a = k - b * layer - c * NX;
    a0 = Math.min(a0, a); a1 = Math.max(a1, a); c0 = Math.min(c0, c); c1 = Math.max(c1, c); leafTop = Math.max(leafTop, b);
  }
  const leafBox = [a0, a1, c0, c1];
  const S = G.S, tmp = new Float32Array(layer), decay = 0.86, A = 0.55;
  S.fill(0);
  for (let b = leafTop - 1; b >= 0; b--) {
    const up = (b + 1) * layer, cur = b * layer;
    // 上の層の影を 3x3 でぼかして少し薄め、上の層の葉の分を足す。
    // 太陽が斜めのときは、影は太陽と反対側へずれながら下へ落ちる（太陽側の枝ほど明るく、よく伸びる）。真上（sunX=sunZ=0）なら真下へ均等に落ちる
    // 影は1層下りるごとに1セルずつ広がる
    a0 = Math.max(0, a0 - 1); a1 = Math.min(NX - 1, a1 + 1);
    for (let c = c0; c <= c1; c++) for (let a = a0; a <= a1; a++) {
      const k = c * NX + a;
      tmp[k] = (0.25 - p.sunX) * S[up + k - (a > 0 ? 1 : 0)] + 0.5 * S[up + k] + (0.25 + p.sunX) * S[up + k + (a < NX - 1 ? 1 : 0)];
    }
    c0 = Math.max(0, c0 - 1); c1 = Math.min(NZ - 1, c1 + 1);
    for (let c = c0; c <= c1; c++) for (let a = a0; a <= a1; a++) {
      const k = c * NX + a;
      const v = (0.25 - p.sunZ) * tmp[k - (c > 0 ? NX : 0)] + 0.5 * tmp[k] + (0.25 + p.sunZ) * tmp[k + (c < NZ - 1 ? NX : 0)];
      S[cur + k] = decay * v + A * Math.min(G.occ[up + k], 6);
    }
  }
  // 輪郭のスケッチ：描いた樹齢の形を、若いうちは相似に小さくして使う（若木が輪郭の外＝暗がりで育たなくなるのを防ぐ）
  const cK = p.crown ? p.crownK(y) : 1;
  const cMar = p.crown ? (x, yy, z) => cK * crownMargin(p.crown, x / cK, yy / cK, z / cK) : null;
  if (p.crown && (!G.cm || Math.abs(G.cmK - cK) > 0.02 * cK)) {
    G.cm = G.cm || new Float32Array(NX * NY * NZ); G.cmK = cK;
    const ymax = Math.min(NY, Math.ceil(cK * p.crown.H / G.cs) + 2);
    for (let b = 0; b < NY; b++) for (let c = 0; c < NZ; c++) for (let a = 0; a < NX; a++)
      G.cm[(b * NZ + c) * NX + a] = b >= ymax ? -9 : cMar((a + 0.5) * G.cs - G.W, (b + 0.5) * G.cs, (c + 0.5) * G.cs - G.W);
  }
  // 孤立木：横からの光。各セルから東西南北の4方向へ外まで葉の量を数え、いちばん少ない方向から光が入るとする
  // 葉のある範囲の外では、どれかの方向に葉が無いので 0 になる
  if (p.open > 0) {
    const occ = G.occ, side = G.side, [a0, a1, c0, c1] = leafBox;
    side.fill(0);
    for (let b = 0; b <= leafTop; b++) {
      const base = b * layer;
      for (let c = c0; c <= c1; c++) {           // x方向（両側）
        const row = base + c * NX;
        let acc = 0; for (let a = a0; a <= a1; a++) { side[row + a] = acc; acc += Math.min(occ[row + a], 6); }
        acc = 0; for (let a = a1; a >= a0; a--) { const k = row + a; side[k] = Math.min(side[k], acc); acc += Math.min(occ[k], 6); }
      }
      for (let a = a0; a <= a1; a++) {           // z方向（両側）
        let acc = 0; for (let c = c0; c <= c1; c++) { const k = base + c * NX + a; side[k] = Math.min(side[k], acc); acc += Math.min(occ[k], 6); }
        acc = 0; for (let c = c1; c >= c0; c--) { const k = base + c * NX + a; side[k] = Math.min(side[k], acc); acc += Math.min(occ[k], 6); }
      }
    }
  }
  // 輪郭のスケッチ：輪郭は「ここまでなら伸びてよい」という上限として使う。内側を無理に埋めることはせず、
  // 枝ぶりはシミュレーション（シード）のまま。輪郭の外は外へ行くほどなだらかに暗くし、枝が自然にそれていくようにする
  const Lc = G.L, seen = G.seen, kS = 0.5 * A * p.shadeK;
  const lightAt = k => {
    if (seen[k] === y) return Lc[k];
    seen[k] = y;
    Lc[k] = Math.exp(-p.shadeK * (S[k] + 0.6 * A * Math.min(G.occ[k], 6)));
    if (p.open > 0) { const L0 = Lc[k]; Lc[k] = L0 + (1 - L0) * 0.6 * p.open * Math.exp(-kS * G.side[k]); }
    if (G.cm) { const m = G.cm[k]; if (m < 0) Lc[k] *= Math.max(0.05, 1 + m * 0.6); }
    return Lc[k];
  };
  const light = (x, yy, z) => { const c = cellOf(G, x, yy, z); return c < 0 ? (G.cm ? 0.05 : 1) : lightAt(c); };
  const grad = (x, yy, z, out) => {
    const h = G.cs;
    out[0] = light(x + h, yy, z) - light(x - h, yy, z);
    out[1] = light(x, yy + h, z) - light(x, yy - h, z);
    out[2] = light(x, yy, z + h) - light(x, yy, z - h);
    // 明暗の差が小さい所では弱く曲げる（単位ベクトルにそろえると、ボクセルの境目ごとに向きが入れ替わり、枝が節ごとに折れ曲がるため）
    const l = Math.hypot(out[0], out[1], out[2]); if (l > 1e-4) { const k = Math.min(1, l / p.gradSat) / l; out[0] *= k; out[1] *= k; out[2] *= k; } else out[0] = out[1] = out[2] = 0;
  };
  const len = p.inter(y);
  // ケヤキの老木：伸びる長さが年々短くなっても、小枝の入れ替わりは続く。50年を過ぎたら側芽の芽吹きと伸びに下限を設け、
  // 太く育った枝は整理しない（どちらも無いと、100年で枝先が50年の3割に減り、片側の枝が丸ごと消える）
  const old = p.fountain > 0 && !p.crown ? THREE.MathUtils.smoothstep(y, 48, 62) : 0;
  const grown = old ? 400 - 250 * old : Infinity;

  // --- 2. 芽の日当たりを根元へ足し合わせる ---
  const Qb = new Float32Array(n), Ql = new Float32Array(n), Ql2 = new Float32Array(n), Qn = new Float32Array(n), nb = new Float32Array(n), cnt = new Int32Array(n),
    tipN = new Int32Array(n), depth = new Int32Array(n), kid = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!alive(i)) continue;
    if (T.bud[i]) Qb[i] = light(T.px[i] + T.dx[i] * len, T.py[i] + T.dy[i] * len, T.pz[i] + T.dz[i] * len);
    const lb = T.lb[i];
    if (lb) Ql[i] = light(T.px[i] + lb[0] * len, T.py[i] + lb[1] * len, T.pz[i] + lb[2] * len);
    const l2 = T.lb2[i];
    if (l2) Ql2[i] = light(T.px[i] + l2[0] * len, T.py[i] + l2[1] * len, T.pz[i] + l2[2] * len);
  }
  for (let i = n - 1; i >= 0; i--) {
    if (!alive(i)) continue;
    Qn[i] += Qb[i] + Ql[i] + Ql2[i]; cnt[i] += 1; nb[i] += (T.bud[i] ? 1 : 0) + (T.lb[i] ? 1 : 0) + (T.lb2[i] ? 1 : 0);
    if (!kid[i]) tipN[i] = 1;
    if (i > 0) { const q = T.par[i]; Qn[q] += Qn[i]; nb[q] += nb[i]; cnt[q] += cnt[i]; tipN[q] += tipN[i]; kid[q] = 1; depth[q] = Math.max(depth[q], depth[i] + 1); }
  }

  // --- 5（先に判定）. 日当たりの悪い側枝を落とす ---
  // 枝下高（幹だけが見える高さ）は樹齢とともに上がる
  // 孤立木で枝が下りてよい高さの下限（樹高とともに上がる）
  const floorH = Math.max(1.2, 0.22 * (st.topH || 0)) * p.open;
  // サクラの古い枝は折れた翌年に無芽と判定されてもすぐには脱落しない。
  // 残存期間中は折れ口を支える枝だけを自然落枝の対象から外す。
  const retained=new Set();
  if(p.species==='サクラ' && T.broken){
    for(const [cut,event] of T.broken) if(alive(cut) && y-event.year<=7){
      for(let i=cut;i>0;i=T.par[i]) retained.add(i);
    }
  }
  // 開けた場所のマツは、幹の下部でも明るい側枝を残す。
  const pineOpen=p.species==='マツ' ? p.open : 0;
  const clearH = p.clearFrac * (0.5 + 0.9 * (1 - Math.exp(-y / 40))) * (st.topH || 0);
  for (let i = 1; i < n; i++) {
    if (!alive(i)) continue;
    const pr = T.par[i];
    if (T.dead[pr] !== Infinity) { T.dead[i] = y; continue; }
    if (retained.has(i)) continue;
    if (T.lat[pr] !== i && T.lat2[pr] !== i) continue;   // 側枝の付け根だけを判定
    const age = y - T.born[i];
    const shade = nb[i] > 0 ? Qn[i] / nb[i] : 0;
    const sun=pineOpen*THREE.MathUtils.smoothstep(shade,0.18,0.68);
    const localClear=clearH*(1-0.32*sun);
    // 大きな枝ほど落ちにくくする（太い枝がある年に突然消えると、別の木のように見えてしまう）。
    // 幹の下のほうの枝は、まだ小さいうちに落として幹を見せる
    const big = Math.min(1, cnt[i] / 120);
    // 古くなった枝（The Grove の Drop Obsolete）：枝の大きさ（節の数）の割に、先に残る芽（＝葉）が少なくなった古い枝は、
    // 葉から水と養分が回らず枯れ落ちる。樹冠の内側に残る、葉の少ない古い枝が減る
    // ほうき形（ケヤキ）：幹の分かれ目より下から出た枝は、木が育つと落ちて（公園や街路では剪定されて）、まっすぐな幹が見える
    const belowFork = p.forkH > 0 && T.ord[pr] === 0 && T.py[i] < p.forkH * 0.55 && (st.topH || 0) > p.forkH * 1.8 && tipN[i] < 0.3 * tipN[pr];
    const obsolete = age >= 10 && cnt[i] > 40 && cnt[i] < 800 && nb[i] < 0.04 * cnt[i];
    // 細いまま長く伸びた枝（枝先が少ないのに長い）は、日陰で養分が足りず枯れるものとして落とす
    const whip = age >= 3 && depth[i] >= 8 && depth[i] > p.whip * tipN[i];
    // 孤立木：低い位置の側枝で、枝分かれが少ないまま長く伸びたものは落とす（細い枝が単独で水平に長く伸び続けないように）
    // 樹冠の下端より下から出ている側枝は、木が育つにつれて自然に落ちる（幹の下のほうを見せる）
    const lowWhip = p.open > 0 && age >= 3 && ((T.py[i] < floorH * 1.8 && depth[i] >= 6 && depth[i] > 1.3 * tipN[i]) || (T.py[i] < floorH * 0.9 && tipN[i] < 0.12 * tipN[pr]));   // 主要な分かれ枝（二又の幹など）は残す
    if ((age >= 2 && shade < p.shedTh * (1 - 0.75 * big)) || (T.py[i] < localClear && cnt[i] < 150) || whip || lowWhip || obsolete || belowFork) T.dead[i] = y;
  }
  // 主枝（幹から出る太い枝）の整理。樹木の構造剪定の指針では、成木の主枝は5〜10本で、
  // 太い枝どうしは幹の上で30〜45cm以上離れ、1か所に太い枝は1本とされる（フロリダ大学 IFAS EP276）。
  // 自然の木でも、幹の側枝は互いに日陰をつくり、勢いの弱いものから枯れ落ちて、少数の主枝だけが太く育つ。
  // そこで、幹の側枝を大きい順に見て、上限本数を超えるもの・大きい主枝のすぐ近くにあるものを落とす。
  // 樹冠のてっぺん付近の若い枝は、これから主枝になる候補なので対象にしない
  if (p.scaf > 0 && (st.topH || 0) > 5) {   // 若木のうちはまだ枝を選ばない（どの枝が主枝になるかが決まっていない）
    // 見た目の幹：根元から、いちばん大きい枝の方へたどった道すじ（主軸が弱い樹種では途中から太い枝に乗り移る）
    const sc = [], topH = st.topH || 0, onPath = new Uint8Array(n);
    for (let i = 0; i >= 0;) {
      onPath[i] = 1; let best = -1;
      // 主幹の強い樹種（シラカバ）は、生きている主軸の続きを幹とする（太い側枝のほうを幹とみなすと、主軸の頂が「小さい側枝」として落とされ、
      // 側枝が幹の代わりに斜めに伸びて、木全体が大きく傾いた）
      const nx = T.next[i];
      if (p.keepLeader && nx >= 0 && alive(nx) && T.ord[nx] === 0) best = nx;
      else for (const k of T.kids[i]) if (alive(k) && (best < 0 || cnt[k] > cnt[best])) best = k;
      i = best;
    }
    for (let i = 1; i < n; i++) {
      if (!alive(i) || onPath[i] || !onPath[T.par[i]]) continue;
      if (y - T.born[i] < 4 || T.py[i] > topH * (1 - p.scafTop)) continue;
      sc.push(i);
    }
    sc.sort((a, b) => cnt[b] - cnt[a]);
    const kept = [];
    for (const i of sc) {
      // すでに大きく育った枝は落とさない（太い枝が急に消えて樹冠が欠けるのを防ぐ）。整理は枝がまだ小さいうちに行う
      const small = cnt[i] < 0.3 * cnt[sc[0]] && cnt[i] < grown;
      if (small && !retained.has(i) && (kept.length >= p.scaf || kept.some(k => Math.abs(T.py[k] - T.py[i]) < p.scafGap))) T.dead[i] = y; else kept.push(i);
    }
    // 主枝から出る2段目の太い枝も同じように整理する。分岐はふつう片方が太い続きの枝、もう片方が細い側枝になり、
    // 太い側枝が何本も並ぶことは少ない。各主枝の太い側枝は p.scaf2 本までとし、近すぎるものは落とす
    const dist = (a, b) => Math.hypot(T.px[a] - T.px[b], T.py[a] - T.py[b], T.pz[a] - T.pz[b]);
    for (const k0 of kept) {
      const on = []; for (let j = k0; j >= 0;) { on.push(j); let best = -1; for (const c of T.kids[j]) if (alive(c) && T.dead[c] === Infinity && (best < 0 || cnt[c] > cnt[best])) best = c; j = best; }
      const onSet = new Set(on), sub = [];
      for (const j of on) for (const c of T.kids[j]) if (alive(c) && !onSet.has(c) && y - T.born[c] >= 4 && T.py[c] <= topH * (1 - p.scafTop)) sub.push(c);
      if (!sub.length) continue;
      sub.sort((a, b) => cnt[b] - cnt[a]);
      const k2 = [];
      for (const c of sub) {
        const small = cnt[c] < 0.3 * cnt[sub[0]] && cnt[c] < grown;
        if (small && !retained.has(c) && cnt[c] > 6 && (k2.length >= p.scaf2 * 1.8 || k2.some(q => dist(q, c) < p.scafGap * 0.5))) T.dead[c] = y; else if (cnt[c] > 6) k2.push(c);
      }
    }
  }
  // 落とした枝の分を差し引いて足し直す
  Qn.fill(0); nb.fill(0);
  for (let i = n - 1; i >= 0; i--) {
    if (!alive(i)) continue;
    Qn[i] += Qb[i] + Ql[i] + Ql2[i]; nb[i] += (T.bud[i] ? 1 : 0) + (T.lb[i] ? 1 : 0) + (T.lb2[i] ? 1 : 0);
    if (i > 0) { Qn[T.par[i]] += Qn[i]; nb[T.par[i]] += nb[i]; }
  }

  // --- 3. 勢いを配る（Borchert-Honda 型の配分） ---
  const V = new Float32Array(n), vb = new Float32Array(n), vl = new Float32Array(n), vl2 = new Float32Array(n);
  V[0] = Math.min(p.alpha * Qn[0], p.vmax(y));
  // ケヤキの主枝は数年分の受光実績で成長量を分ける。
  // 若い枝の取り分を残し、早く出た枝が全量を独占しないようにする。
  const fAbove = new Float64Array(n);
  let weights;
  const share = i => weights.get(i) ?? 0;
  if (p.fountain > 0) {
    // 明るい芽が偏る方向を年ごとに積算。単年の枝落ちでは幹を振らない。
    let x=0,z=0;
    for(let i=0;i<n;i++) if(alive(i)){
      const w=Qb[i]+Ql[i]+Ql2[i];
      x+=w*T.px[i]; z+=w*T.pz[i];
    }
    const scale=Math.max(1,Qn[0]*0.65,Math.hypot(x,z));
    st.lean ??= {x:0,z:0};
    st.lean.x+=0.12*(x/scale-st.lean.x);
    st.lean.z+=0.12*(z/scale-st.lean.z);
    st.vigor ??= [];
    const stem = [];
    for(let i=0;i>=0 && alive(i) && T.ord[i]===0;i=T.next[i]) stem.push(i);
    const mean = Qn[0]/Math.max(1,nb[0]);
    const candidates=[];
    for(const i of stem){
      for(const j of [T.lat[i],T.lat2[i]]){
        if(j<0 || !alive(j)) continue;
        const exposure=Qn[j]/Math.max(1,nb[j]);
        const advantage=(exposure-mean)/(0.1+exposure+mean);
        const ageWeight=THREE.MathUtils.smoothstep(y-T.born[j],1,6);
        const target=1+0.65*advantage*ageWeight;
        st.vigor[j]=0.72*(st.vigor[j] ?? 1)+0.28*target;
        let tip=j;
        while(T.next[tip]>=0 && alive(T.next[tip])) tip=T.next[tip];
        const height=T.py[tip]/Math.max(1,st.topH);
        const score=0.45*height+0.25*T.dy[tip]+0.3*exposure;
        candidates.push({j,tip,ageWeight,score});
      }
    }
    weights=competeForLight(st,p,candidates);
    let total = T.bud[stem[stem.length-1]] ? 1 : 0;
    for(let k=stem.length-1;k>=0;k--){
      const i=stem[k];
      total+=share(T.lat[i])+share(T.lat2[i]);
      fAbove[i]=total;
    }
  }
  for (let i = 0; i < n; i++) {
    if (!alive(i) || V[i] <= 0) continue;
    let v = V[i] - 0;                         // この節点に届いた勢い
    // 主軸側（続きの枝 or 頂芽）と側枝側（側枝 or 側芽）に分ける
    const nx = T.next[i], la = T.lat[i];
    const qm = nx >= 0 && alive(nx) ? Qn[nx] : Qb[i];
    const ql = la >= 0 && alive(la) ? Qn[la] : Ql[i];
    // ほうき形（ケヤキ）の主枝は「幹の続き」として扱う：先端へ勢いを集め、太いまま長く伸びる
    const lam = T.ord[i] === 0 ? p.lamLeader : (T.ord[i] === 1 && p.scafLam > 0) ? p.scafLam : T.ord[i] >= 2 ? p.lamB : p.lam;   // lamB：細い枝の中での頂芽優勢（大きいほど枝先がまっすぐ伸び続け、二又に分かれにくい）
    // 枝下高の少し上までの側枝は、上の樹冠の陰になって勢いが弱る（太くなる前に枯れ上がる）
    const low = T.py[i] < clearH * 1.4
      ? 0.3+0.20*pineOpen*THREE.MathUtils.smoothstep(ql/Math.max(1,la>=0?nb[la]:1),0.18,0.68)
      : 1;
    const wm = lam * qm * (nx >= 0 ? T.vf[nx] : T.vf[i]), wl = (1 - lam) * ql * (la >= 0 ? T.vf[la] : 1) * low;
    const l2 = T.lat2[i], ql2 = l2 >= 0 && alive(l2) ? Qn[l2] : Ql2[i];
    const wl2 = (1 - lam) * ql2 * (l2 >= 0 ? T.vf[l2] : 1) * low;
    // 上側の枝には残りを渡し、幹全体の配分量を保存する。
    if (p.fountain > 0 && T.ord[i] === 0 && fAbove[i] > 0) {
      const a1=share(la), a2=share(l2), am=Math.max(0,fAbove[i]-a1-a2);
      if (a1 + a2 > 0) { const t = am + a1 + a2, vmf = v * am / t, vl1 = v * a1 / t, vl22 = v * a2 / t;
        if (nx >= 0 && alive(nx)) V[nx] += vmf; else vb[i] = vmf;
        if (a1) V[la] += vl1; if (a2) V[l2] += vl22; continue; }
    }
    const s = wm + wl + wl2; if (s <= 0) continue;
    const vm = v * wm / s, vL = v * wl / s, vL2 = v * wl2 / s;
    if (nx >= 0 && alive(nx)) V[nx] += vm; else vb[i] = vm;
    if (la >= 0 && alive(la)) V[la] += vL; else vl[i] = vL;
    if (l2 >= 0 && alive(l2)) V[l2] += vL2; else vl2[i] = vL2;
  }

  // クロマツの樹冠。上部の側芽が芯を追い越すと、次の数年はその延長を優先。
  // 元の次数と親子関係を保ち、枯死・折損した軸は翌年に再評価する。
  const pine=p.species==='マツ' && !st.tc && !p.crown;
  if(pine && y>=27){
    let incumbent=st.pineTip ?? -1;
    while(incumbent>=0 && alive(incumbent) && T.next[incumbent]>=0 && alive(T.next[incumbent]))
      incumbent=T.next[incumbent];
    let best=-1, rank=-Infinity, main=-1;
    for(let i=1;i<n;i++){
      if(!alive(i) || !T.bud[i] || T.ord[i]>2 || T.broken?.has(i)) continue;
      if(!T.ord[i]) main=i;
      const h=T.py[i]/st.topH;
      if(h<0.81 || T.dy[i]<0.08 || vb[i]<=0) continue;
      const score=h+0.14*T.dy[i]+0.22*light(T.px[i],T.py[i],T.pz[i])
        +0.08*Math.min(1,vb[i])+(i===incumbent?0.13:0);
      if(score>rank){best=i;rank=score;}
    }
    st.pineTip=best;
    if(best>=0 && T.ord[best]>0){
      // 芯に昇格した節から元の幹までを記録。後年の芯交代でも古い幹は保持。
      st.pineStem ??= new Map();   // 節 → 芯になった年
      for(let k=best;k>0 && T.ord[k] && !st.pineStem.has(k);k=T.par[k]) st.pineStem.set(k,st.year);
    }
    if(best>=0 && best!==main && main>=0){
      const transfer=0.42*vb[main];
      vb[main]-=transfer;
      vb[best]+=transfer;
    }
  }
  // --- 4. 芽が伸びる ---
  const g = [0, 0, 0];
  const wood = (x, yy, z) => { const c = cellOf(G, x, yy, z); return c < 0 ? 0 : G.wood[c]; };
  const crowd = (x, yy, z, out) => {   // 混み具合の勾配（混んでいる方を向く）
    const h = G.cs;
    out[0] = wood(x + h, yy, z) - wood(x - h, yy, z); out[1] = wood(x, yy + h, z) - wood(x, yy - h, z); out[2] = wood(x, yy, z + h) - wood(x, yy, z - h);
    const l = Math.hypot(out[0], out[1], out[2]); if (l > 1e-4) { const k = Math.min(1, l / 4) / l; out[0] *= k; out[1] *= k; out[2] *= k; } else out[0] = out[1] = out[2] = 0;
  };
  const cg = [0, 0, 0], tcv = [0, 0, 0, 0];
  const grow = (from, d0, v, ord, newAxis) => {
    const reach = Math.max(p.maxShoot(y), old * (newAxis ? 0.3 : ord > 1 ? 0.1 : 0));
    const k = Math.min(Math.floor(reach + R()), Math.floor(v + R()));   // 端数は確率で切り上げ（勢いを無駄にしない）
    if (k < 1) return false;
    let j = from, ux = d0[0], uy = d0[1], uz = d0[2], stop = false;
    for (let s = 0; s < k; s++) {
      grad(T.px[j], T.py[j], T.pz[j], g);
      // 細い枝ほど上向きにそろわず、横へ広がる。ほうき形の樹種（ケヤキ）は主枝（1段目）が強く立ち上がり、まっすぐ伸びる
      const tr = ord === 1 && !newAxis && from === st.leaderTip ? p.trop + p.scafUp + 0.12 : ord === 0 ? p.tropLeader : ord === 1 ? p.trop + p.scafUp : p.trop * 0.6;
      // 幹（主軸）の曲がりは樹種ごとの trunkWave で決める。枝のうねり（gnarl）は幹にはあまり効かせない
      // （ナラのような枝がうねる樹種でも、幹の下部は比較的まっすぐ。ケヤキ・ブナ・シラカバは幹がまっすぐ通る）
      const nz = ord === 0 ? p.noiseTrunk * 0.35 : ord === 1 ? p.noise * p.straight : p.noise, xi = ord === 0 ? p.xi * 0.3 * (0.4 + 0.6 * Math.min(1, p.trunkWave)) : p.xi;
      // 枝が絡み合わないように：
      //  ・ゆらぎは小さめにする（毎節ランダムに曲がると、枝どうしが交差しやすい）
      //  ・側枝は幹から外へ向かう（放射状に広がる）
      //  ・ほかの枝で混んでいる方を避ける
      let ox_ = 0, oz_ = 0, cx_ = 0, cy_ = 0, cz_ = 0;
      if (ord > 0) {
        const rh = Math.hypot(T.px[j], T.pz[j]); if (rh > 0.05) { ox_ = T.px[j] / rh * p.outward; oz_ = T.pz[j] / rh * p.outward; }
        crowd(T.px[j] + ux * len, T.py[j] + uy * len, T.pz[j] + uz * len, cg); cx_ = -cg[0] * p.avoid; cy_ = -cg[1] * p.avoid * 0.5; cz_ = -cg[2] * p.avoid;
      }
      // 枝の曲がり：毎節ばらばらに向きを変えると、細かくジグザグした不自然な枝になる。
      // 実際の枝は、成長の偏り（片側が速く伸びる）が数節続いてゆるやかな弧を描く。そこで曲がりの量を節ごとに少しずつ
      // 変化させる（1次の自己回帰。p.smooth が大きいほど同じ向きの曲がりが長く続き、なめらかな弧になる）。
      // ナラのように枝が角ばって折れ曲がる樹種は smooth を小さく、ケヤキ・ブナのようにすらりと伸びる樹種は大きくする
      const sm = p.smooth, sk = 1.5 * (1 - sm), wv = ord >= 2 ? p.wave : 1;
      const wx_ = T.wx[j] * sm + (R() * 2 - 1) * sk, wy_ = T.wy[j] * sm + (R() * 2 - 1) * sk, wz_ = T.wz[j] * sm + (R() * 2 - 1) * sk;
      let ddx = xi * g[0] + wx_ * nz * wv * p.wiggle + ox_ + cx_;
      // 日陰の枝は水平へ向きを変える（The Grove の Turn > Horizontal、斜行性）。暗い所の枝ほど横へ寝て、層状の樹冠になる
      const plag = ord > 0 && !(p.fountain > 0 && ord <= 2) ? (ord <= 2 ? 0.1 : 0.25) * (1 - light(T.px[j], T.py[j], T.pz[j])) * uy : 0;   // 太い枝は急には寝ない（節ごとに強く曲げると、Z字に折れた枝になる）
      const ddy = xi * g[1] + tr + wy_ * nz * wv * 0.6 * p.wiggle - p.grav * ord + cy_ - plag;
      let ddz = xi * g[2] + wz_ * nz * wv * p.wiggle + oz_ + cz_;
      // 幹から出た太い枝（とその次の枝）は、出た方角の縦の面の中で曲がり、横（隣の枝の方）へはほとんどずれない。
      // 根元の枝が横へ流れて隣と交差すると、その先の細い枝まで絡み合ってしまうため
      if (ord > 0 && ord <= 2) {
        const rh2 = Math.hypot(T.px[j], T.pz[j]);
        if (rh2 > 0.05) { const tx = -T.pz[j] / rh2, tz = T.px[j] / rh2, k = ord === 1 ? (p.fountain > 0 ? 0.65 : 0.92) : 0.25, dt = ddx * tx + ddz * tz; ddx -= k * dt * tx; ddz -= k * dt * tz; }
      }
      // ケヤキ（噴水形）：主枝はゆるく曲がり、二次枝ほど周囲の光に追従する
      if (p.fountain > 0 && ord >= 1 && ord <= 3) { const kf = ord === 1 ? 0.24 : ord === 2 ? 0.4 : 0.6; ddx *= kf; uy += ddy * kf - ddy; ddz *= kf; }
      if(pine && ord===1 && !newAxis && from!==st.pineTip && s===0){
        // 横枝は年の境目で方角を変える。同じ枝の数年分は緩やかに連動。
        const angle=0.14*Math.sin(y*0.83+T.born[from]*0.27+T.phy[from]*0.08+p.seed);
        ddx-=uz*angle;
        ddz+=ux*angle;
      }
      ux += ddx; uy += ddy; uz += ddz;
      if(pine && from===st.pineTip && !newAxis && ord>0) uy+=0.16;
      const l = Math.hypot(ux, uy, uz) || 1; ux /= l; uy /= l; uz /= l;
      // 幹のカーブ（道しるべ）：主軸の伸びる向きを、カーブの少し先へ向ける。強さ w が 1 未満なら、もとの伸び方（光・ゆらぎ）も残る。
      // 主軸の位置が変わるだけなので、側芽の向き・枝の出方・日当たりは、曲がった幹に合わせてシミュレーションがそのまま決める
      if (ord === 0 && st.tc) {
        trunkSteer(st.tc, st, T.px[j], T.py[j], T.pz[j], len, tcv);
        const w = tcv[3]*THREE.MathUtils.smoothstep(T.py[j],0.65,1.9); ux = ux * (1 - w) + tcv[0] * w; uy = uy * (1 - w) + tcv[1] * w; uz = uz * (1 - w) + tcv[2] * w;
        const l2 = Math.hypot(ux, uy, uz) || 1; ux /= l2; uy /= l2; uz /= l2;
      }
      // 孤立木の側枝は、樹冠の下端より下へ垂れ下がる手前で伸びを止める（先端の芽を失い、勢いは途中の側枝へ回る）。
      // 横へ曲げて伸ばし続けると、細いまま水平に長く伸びる不自然な枝になるため
      if (ord > 0 && p.open > 0 && uy < 0 && T.py[j] + uy * len < floorH) { if (s === 0) return false; stop = true; break; }
      // 輪郭のスケッチ：輪郭の外へは伸びない（主幹は輪郭のてっぺんで止まる）
      if (p.crown) {
        const nx_ = T.px[j] + ux * len, ny_ = T.py[j] + uy * len, nz_ = T.pz[j] + uz * len;
        // 止まる位置は枝ごとに少しずつ違う（輪郭を少し越えるものもある）。全部が同じ線でそろうと刈り込んだように見えるため
        const out = ord === 0 ? ny_ > cK * crownTop(p.crown) : cMar(nx_, ny_, nz_) < -(0.1 + 0.9 * R());
        if (out) { if (s === 0) return false; stop = true; break; }
      }
      // ほうき形（ケヤキ）：幹の複数の節から主枝が順番に立ち上がる。
      // 主軸の頂芽はこの高さで止め、すぐ下の節の側芽を必ず付けて、ほぼ同格の主枝に分かれさせる
      // 幹のカーブがあるときは、主軸はカーブの先端まで伸び続け、先端で止まる（分かれ目の高さでは止めない）。
      // 分かれ目からの主枝はそのまま出るので、カーブに沿った幹の途中から主枝が分かれる形になる
      if (ord === 0 && p.forkH > 0 && (st.tc ? st.tcK * st.tc.ds >= st.tc.L - 0.5 * len : T.py[j] + uy * len > p.forkH * (p.fountain > 0 ? 2.2 : p.species==='サクラ' ? 1.24 : 1))) { if (s === 0) return false; stop = true; break; }
      const c = addNode(st, T.px[j] + ux * len, T.py[j] + uy * len, T.pz[j] + uz * len, j, ux, uy, uz, ord, y);
      if (s === 0 && newAxis) { if (newAxis === 2) T.lat2[j] = c; else T.lat[j] = c; T.vf[c] = 1 + (R() - 0.5) * 1.2 * p.rough; T.phy[c] = R() * Math.PI * 2; }
      else { T.next[j] = c; T.phy[c] = T.phy[j]; T.wx[c] = wx_; T.wy[c] = wy_; T.wz[c] = wz_; }
      // 側芽：互生は137.5°ずつ回る。対生（カエデなど）は同じ節の左右に2つ出し、節ごとに90°回す（十字対生）
      T.phy[c] += p.opp ? Math.PI / 2 : 2.4;
      let ax = 0, ay = 1, az = 0; if (Math.abs(uy) > 0.9) { ax = 1; ay = 0; }
      let px_ = ay * uz - az * uy, py_ = az * ux - ax * uz, pz_ = ax * uy - ay * ux;
      let pl = Math.hypot(px_, py_, pz_); px_ /= pl; py_ /= pl; pz_ /= pl;
      const qx = uy * pz_ - uz * py_, qy = uz * px_ - ux * pz_, qz = ux * py_ - uy * px_;
      // 分岐角：細い側枝ほど親から大きく開く（太さの差が大きい分岐ほど角度が広い。Fagus crenata の実測で10〜50°）。
      // 幹から出る枝は樹種の角度のまま、その先の段ほど約10°ずつ開き、75°で頭打ちにする
      // ケヤキは下段の主枝を外へ、上段を中央へ向ける。二次枝は主枝より広く開く。
      const scaffold = p.fountain > 0 && ord === 0;
      const tier = scaffold ? THREE.MathUtils.smoothstep(T.py[c]/p.forkH,0.8,1.8) : 0;
      // ソメイヨシノの低い分岐。古い下枝ほど横に出し、上段には立つ枝を残す。
      const cherry = p.species==='サクラ' && ord===0;
      const bA = cherry ? p.beta+0.08-0.46*THREE.MathUtils.smoothstep(T.py[c]/p.forkH,0.61,1.24)
        : scaffold ? 0.36 - 0.25*tier + 0.16*R()
        : Math.min(p.beta + p.spread * ord + (p.fountain && ord===1 ? 0.12 : 0), 1.31);
      const ph = T.phy[c], cb = Math.cos(bA), sb = Math.sin(bA);
      let ox = Math.cos(ph) * px_ + Math.sin(ph) * qx, oy = Math.cos(ph) * py_ + Math.sin(ph) * qy, oz = Math.cos(ph) * pz_ + Math.sin(ph) * qz;
      // 横に伸びる枝の側芽は、真上・真下ではなく左右に出やすい（枝が上下に重なって交差しないように平たく広がる）
      if (ord > 0) { oy *= 0.45; const lo = Math.hypot(ox, oy, oz) || 1; ox /= lo; oy /= lo; oz /= lo; }
      // 幹の方（樹冠の内側）へ向かう芽は、育っても日陰で交差するだけなので多くは育たない
      const rh = Math.hypot(T.px[c], T.pz[c]);
      const inward = (dx, dz) => ord > 0 && rh > 0.3 && (dx * T.px[c] + dz * T.pz[c]) / rh < -0.25 && R() < 0.75;
      // 側芽は枝先寄りほど芽吹きやすい（The Grove の Grow：強い枝は先端の近くから側枝を出す）。
      // 1年に何節も伸びた強い枝では、根元側の節の芽は少なく、先の方に側枝が集まる
      // ほうき形（ケヤキ）：分かれ目より下の幹には枝を出さず（街路樹・公園木の枝下）、分かれ目の近くからは主枝がまとめて出る
      const acro = (ord === 0 && p.forkH > 0 && T.py[c] < p.forkH * (p.species==='サクラ' ? 0.61 : 0.8)) ? 0 : (ord === 0 && p.forkH > 0) ? 1 / Math.max(0.01, p.budP) : k <= 2 || ord === 0 ? 1 : 0.35 + 0.65 * Math.pow((s + 1) / k, 1.5);
      if (R() < p.budP * acro) { const d = [cb * ux + sb * ox, cb * uy + sb * oy, cb * uz + sb * oz, 0]; if (!inward(d[0], d[2])) T.lb[c] = d; }
      // 同一節から対になる枝を出すのは対生樹種のみ。ケヤキは互生を保つ。
      if (p.opp && R() < p.budP * acro) {
        const d = [cb * ux - sb * ox, cb * uy - sb * oy, cb * uz - sb * oz, 0];
        if (!inward(d[0], d[2])) T.lb2[c] = d;
      }
      j = c;
    }
    T.bud[j] = stop ? 0 : 1;
    return true;
  };
  for (let i = 0; i < n; i++) {
    if (!alive(i)) continue;
    // 主幹の頂芽は毎年ある程度伸びる（頂芽優勢）。主幹が途中で止まって側枝と入れ替わるのを防ぐ
    const successor=pine && st.pineTip>=0;
    const vMain = (successor ? i===st.pineTip : T.ord[i]===0) ? Math.max(vb[i], p.maxShoot(y) * p.leaderMin) : (T.ord[i] === 1 && p.scafLam > 0) ? Math.max(vb[i], p.maxShoot(y) * p.leaderMin * 0.8) : vb[i];
    if (T.bud[i] && vMain > 0) {
      if (grow(i, [T.dx[i], T.dy[i], T.dz[i]], vMain, T.ord[i], false)) T.bud[i] = 0;
    }
    const lb = T.lb[i];
    if (lb) {
      if (vl[i] * p.breakV * (T.ord[i] >= 1 ? p.tipBreak : 1) + R() >= 1 && grow(i, lb, vl[i], T.ord[i] + 1, 1)) T.lb[i] = null;
      else if (++lb[3] > p.budLife + (T.ord[i] >= 1 ? 2 : 0)) T.lb[i] = null;   // 休眠芽は数年で消える
    }
    const l2 = T.lb2[i];
    if (l2) {
      if (vl2[i] * p.breakV * (T.ord[i] >= 1 ? p.tipBreak : 1) + R() >= 1 && grow(i, l2, vl2[i], T.ord[i] + 1, 2)) T.lb2[i] = null;
      else if (++l2[3] > p.budLife + (T.ord[i] >= 1 ? 2 : 0)) T.lb2[i] = null;
    }
  }
  if(y===p.pruneYear) pruneLowerLimb(T,y);
  if(p.breakage) breakLateral(st,p);
  if (p.bendK > 0) bendYear(st, p, y);
  let top = 0; for (let i = 0; i < T.px.length; i++) if (alive(i) && T.py[i] > top) top = T.py[i];
  st.topH = top;
}

/* ---------- 枝のしなり（The Grove の Bend の考え方） ----------
   毎年、枝を片持ち梁として、その先の枝と葉の重さでたわませる。たわみはその年の木部に固定されて残る（翌年はたわんだ形から育つ）。
   ・重さ：先の枝の長さ×断面積（太さはパイプモデルの目安で、枝先の数の 1/2.3 乗）＋今年と去年の葉
   ・曲げにくさ：太さの4乗。太い枝ほどほとんど曲がらず、長く細い枝ほど弓なりに垂れる
   ・枝先は毎年上向きに伸び直す（重力屈性）ので、垂れた枝の先が起き上がるアーチ形になる
   ・すでに大きく垂れた枝はそれ以上は曲げない。枝先の多い大きな枝（主枝など）は、あて材で起き上がる分を差し引いてほとんど曲げない */
function bendYear(st, p, y){
  const T = st.T, n = T.px.length, alive = i => T.dead[i] === Infinity;
  const tips = new Float32Array(n), M = new Float32Array(n), SX = new Float32Array(n), SY = new Float32Array(n), SZ = new Float32Array(n);
  for (let i = n - 1; i >= 1; i--) {
    if (!alive(i)) continue;
    if (tips[i] === 0) tips[i] = 1;
    const q = T.par[i], len = Math.hypot(T.px[i] - T.px[q], T.py[i] - T.py[q], T.pz[i] - T.pz[q]);
    const m = len * Math.pow(tips[i], 0.87) + (T.born[i] >= y - 1 ? 0.6 : 0);
    M[i] += m; SX[i] += m * T.px[i]; SY[i] += m * T.py[i]; SZ[i] += m * T.pz[i];
    tips[q] += tips[i]; M[q] += M[i]; SX[q] += SX[i]; SY[q] += SY[i]; SZ[q] += SZ[i];
  }
  // 各節の曲げ（親の位置を支点に、その先全体を下へ回す）。回転は3x3行列で、根元から順に重ねていく
  const A = new Float32Array(n * 9), ox = Float32Array.from(T.px), oy = Float32Array.from(T.py), oz = Float32Array.from(T.pz);
  A[0] = A[4] = A[8] = 1;
  const Q = [1, 0, 0, 0, 1, 0, 0, 0, 1], C = new Array(9);
  const mul = (a, ai, b, out) => { for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out[r * 3 + c] = a[ai + r * 3] * b[c] + a[ai + r * 3 + 1] * b[3 + c] + a[ai + r * 3 + 2] * b[6 + c]; };
  const app = (a, ai, x, yy, z) => [a[ai] * x + a[ai + 1] * yy + a[ai + 2] * z, a[ai + 3] * x + a[ai + 4] * yy + a[ai + 5] * z, a[ai + 6] * x + a[ai + 7] * yy + a[ai + 8] * z];
  for (let i = 1; i < n; i++) {
    const q = T.par[i];
    if (!alive(i)) { A.copyWithin(i * 9, q * 9, q * 9 + 9); continue; }
    // この節の曲げ角
    let th = 0, axx = 0, axz = 0;
    if (T.ord[i] > 0 && M[i] > 0) {
      const hx = SX[i] / M[i] - ox[q], hz = SZ[i] / M[i] - oz[q], arm = Math.hypot(hx, hz);
      const len = Math.hypot(ox[i] - ox[q], oy[i] - oy[q], oz[i] - oz[q]) || 1, dy = (oy[i] - oy[q]) / len;
      if (arm > 1e-3 && dy > -0.3) {
        th = Math.min(0.012, p.bendK * M[i] * arm / Math.pow(tips[i], 1.74) * len) * Math.min(1, (dy + 0.3) / 0.4) / (1 + tips[i] / 40);   // 勢いのある大きな枝は「あて材」で持ち直すので、ほとんど垂れない
        axx = -hz / arm; axz = hx / arm;   // 水平な回転軸（重心の方向と直交）。この軸まわりに回すと重心が下がる
      }
    }
    if (th > 1e-5) {
      const c = Math.cos(th), s_ = Math.sin(th), t = 1 - c;   // 軸 (axx,0,axz) まわりの回転（ロドリゲス）。符号は重心が下がる向き
      const x = axx, z = axz, sg = -1;
      Q[0] = t * x * x + c;  Q[1] = -s_ * z * sg; Q[2] = t * x * z;
      Q[3] = s_ * z * sg;    Q[4] = c;           Q[5] = -s_ * x * sg;
      Q[6] = t * x * z;      Q[7] = s_ * x * sg; Q[8] = t * z * z + c;
      mul(A, q * 9, Q, C); for (let k = 0; k < 9; k++) A[i * 9 + k] = C[k];
    } else A.copyWithin(i * 9, q * 9, q * 9 + 9);
    // 新しい位置＝親の新しい位置＋（親までの回転×この節の回転）×元の枝の向き
    const [dx, dy2, dz] = app(A, i * 9, ox[i] - ox[q], oy[i] - oy[q], oz[i] - oz[q]);
    T.px[i] = T.px[q] + dx; T.py[i] = T.py[q] + dy2; T.pz[i] = T.pz[q] + dz;
    if (th > 1e-5 || A[i * 9] !== 1 || A[i * 9 + 4] !== 1) {
      const d = app(A, i * 9, T.dx[i], T.dy[i], T.dz[i]), l = Math.hypot(d[0], d[1], d[2]) || 1;
      // 向き（頂芽はこの向きに伸びる）と芽の向きも一緒に回す。A は今年の曲げだけを根元から重ねたもの
      T.dx[i] = d[0] / l; T.dy[i] = d[1] / l; T.dz[i] = d[2] / l;
      for (const b of [T.lb[i], T.lb2[i]]) if (b) { const e = app(A, i * 9, b[0], b[1], b[2]); b[0] = e[0]; b[1] = e[1]; b[2] = e[2]; }
    }
  }
}

// ある年の姿を取り出す（その年に生きていた節点だけで組み直す）
function viewAt(st, year){
  const T = st.T, n = T.px.length, map = new Int32Array(n).fill(-1), U2 = newTree();
  const S = st.snaps?.[year], pos = S?.pos, dir = S?.dir;
  U2.lean = S ? S.lean : st.lean;
  U2.scars=[];
  U2.young = [];
  U2.src = [];   // シミュレーションの節番号（年をまたいで同じ節を指す）
  if(st.pineStem) U2.pineStem=[];
  U2.order = [];
  U2.broken = new Map();
  for (let i = 0; i < n; i++) {
    // 生きている母枝に直接ついていた側枝だけを記録する。
    const q=T.par[i];
    if(q>=0 && map[q]>=0 && T.dead[i]<=year && T.ord[i]>T.ord[q] && T.ord[q]<=1){
      const life=T.dead[i]-T.born[i];
      if(life>=4) U2.scars.push({node:map[q],id:i,pruned:T.pruned===i,life,year:T.dead[i],x:T.dx[i],y:T.dy[i],z:T.dz[i]});
    }
    if (T.born[i] > year || T.dead[i] <= year) continue;
    if (i && map[T.par[i]] < 0) continue;
    map[i] = pos ? U2.add(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], i ? map[T.par[i]] : -1, dir[i * 3], dir[i * 3 + 1], dir[i * 3 + 2])
      : U2.add(T.px[i], T.py[i], T.pz[i], i ? map[T.par[i]] : -1, T.dx[i], T.dy[i], T.dz[i]);
    // 折れと芯の交代は、その年までに起きたものだけを入れる
    if(T.broken?.has(i) && T.broken.get(i).year<=year) U2.broken.set(map[i],T.broken.get(i));
    U2.order.push(T.ord[i]);
    U2.src.push(i);
    U2.young.push(year - T.born[i]);
    if(st.pineStem) U2.pineStem.push(st.pineStem.has(i) && st.pineStem.get(i)<=year);
  }
  return U2;
}


// ケヤキの上部で主軸を引き継ぐ候補を毎年比較する。元の親子関係は変えない。
function competeForLight(st,p,candidates){
  const T=st.T, weights=new Map();
  let winner=null;
  for(const a of candidates){
    if(!T.bud[a.tip] || a.ageWeight<0.25 || a.j===a.tip) continue;
    const rank=a.score+(st.leader===a.j ? 0.06 : 0);
    if(!winner || rank>winner.rank) winner={...a,rank};
  }
  st.leader=winner?.j;
  st.leaderTip=winner?.tip;
  for(const a of candidates){
    let pressure=0;
    for(const b of candidates){
      if(a===b || b.score<=a.score) continue;
      const dist=Math.hypot(T.px[a.tip]-T.px[b.tip],T.pz[a.tip]-T.pz[b.tip]);
      const overlap=1-THREE.MathUtils.smoothstep(dist,0.3,2.8);
      pressure+=overlap*b.ageWeight*Math.min(1,4*(b.score-a.score));
    }
    // 競合側にも最低限の取り分を残す。配分時に全体で正規化する。
    const boost=a.j===st.leader ? 0.32 : 0;
    weights.set(a.j,st.vigor[a.j]*(1+a.ageWeight*(boost-0.38*Math.min(1,pressure))));
  }
  return weights;
}
