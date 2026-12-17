/* ---------- 根元の一体メッシュ ----------
   幹の下の部分と、主根・下へ向かう根の付け根を、別々の筒（チューブ）で重ねるのをやめ、1枚の面として作る（ユーザーの指摘：
   幹と根のポリゴンが重なって見えた）。
   形：幹（050 の輪の太さ。根で広げる前）と、根の付け根（055 のチューブと同じ断面）を smooth union で合わせた立体（距離関数）。
   地面より上を通る根は、下を向いた面を地面まで下ろした分（055 の wD）も含める。
   面：距離関数を格子で調べ、表面が通る格子ごとに頂点を1つ置いてつなぐ（surface nets）。頂点は表面へ寄せ、法線は距離関数の勾配。
   つなぎ目：幹のチューブは FL.tab.iTop の輪から上、根のチューブは rt.cut の輪から先だけ作り、一体メッシュはその輪の面（平面）で切る。
   根のチューブの境の輪は、一体メッシュの形の表面へ寄せる。
   樹皮の模様：根の側は根のチューブと同じUV（周の角度と付け根からの長さ）、幹の側は幹のチューブと同じUVを aUV2 に入れ、
   幹に近いほど幹の模様へ混ぜる（085-bark-joint.js）。周の継ぎ目をまたぐ三角形は、角ごとにUVをずらして（頂点を共有しない）にじみを防ぐ。 */
const ROOT_BASE = true;

function buildRootBase(FL, roots, S, R0, p, A, sk, skinAt){
  const tab = FL.tab, TR = tab.rings, iTop = tab.iTop, nT = TR.length, seg = tab.seg, k = FL.k, TW = Math.PI * 2;
  if (!(nT >= 3 && iTop >= 1 && iTop < nT)) return null;
  const smin = (a, b) => { const hh = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - hh * hh * k * 0.25; };
  const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
  // 格子の大きさ（幹の太さに合わせる）
  let h = Math.min(0.05, Math.max(0.006, R0 / 10));

  // ---- 幹：輪の表（中心・向き・周ごとの太さ）を補間した距離 ----
  const hAt = (r, x, y, z) => (x - r.c.x) * r.T.x + (y - r.c.y) * r.T.y + (z - r.c.z) * r.T.z;
  let tTh = 0, tV = 0;
  function dTrunk(x, y, z){
    let i, t, ex = 0;
    const h0 = hAt(TR[0], x, y, z), hN = hAt(TR[nT - 1], x, y, z);
    if (h0 <= 0) { i = 0; t = 0; ex = -h0; }
    else if (hN >= 0) { i = nT - 2; t = 1; ex = -hN; }
    else {
      let lo = 0, hi = nT - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (hAt(TR[m], x, y, z) >= 0) lo = m; else hi = m; }
      i = lo; const a = hAt(TR[lo], x, y, z), b = hAt(TR[hi], x, y, z); t = a / (a - b || 1);
    }
    const P = TR[i], Q = TR[i + 1], s = 1 - t;
    const cx = P.c.x * s + Q.c.x * t, cy = P.c.y * s + Q.c.y * t, cz = P.c.z * s + Q.c.z * t;
    let Tx = P.T.x * s + Q.T.x * t, Ty = P.T.y * s + Q.T.y * t, Tz = P.T.z * s + Q.T.z * t; const tl = Math.hypot(Tx, Ty, Tz) || 1; Tx /= tl; Ty /= tl; Tz /= tl;
    let Nx = P.N.x * s + Q.N.x * t, Ny = P.N.y * s + Q.N.y * t, Nz = P.N.z * s + Q.N.z * t; const nd = Nx * Tx + Ny * Ty + Nz * Tz;
    Nx -= Tx * nd; Ny -= Ty * nd; Nz -= Tz * nd; const nl = Math.hypot(Nx, Ny, Nz) || 1; Nx /= nl; Ny /= nl; Nz /= nl;
    const Bx = Ty * Nz - Tz * Ny, By = Tz * Nx - Tx * Nz, Bz = Tx * Ny - Ty * Nx;
    let qx = x - cx, qy = y - cy, qz = z - cz; const w = qx * Tx + qy * Ty + qz * Tz; qx -= Tx * w; qy -= Ty * w; qz -= Tz * w;
    const u = qx * Nx + qy * Ny + qz * Nz, v = qx * Bx + qy * By + qz * Bz, rad = Math.hypot(u, v);
    let th = Math.atan2(v, u); if (th < 0) th += TW;
    const jf = th / TW * seg, j0 = Math.min(seg - 1, Math.floor(jf)), f = jf - j0;
    const R = (P.r[j0] * (1 - f) + P.r[j0 + 1] * f) * s + (Q.r[j0] * (1 - f) + Q.r[j0 + 1] * f) * t;
    let d = rad - R;
    if (ex > 0) d = d > 0 ? Math.hypot(d, ex) : Math.max(d, ex);   // 一番下の輪より下（幹の下端は細って閉じている）
    tTh = th; tV = P.v * s + Q.v * t + (ex < 0 ? -ex : 0);
    return d;
  }

  // ---- 根：チューブと同じ断面の、輪から輪への区間の列 ----
  const RTS = roots.filter(rt => rt.depth === 0 && rt.pts.length >= 6);
  const maxS = (G, i) => Math.max(G.syU[i], G.syD[i], G.sx[i]);
  // 根の中心線との離れ（ほかの根の表面からの距離のおおよそ）
  const lineSep = (o, x, y, z, along) => {
    let best = Infinity; const P = o.pts, G = o.G;
    for (let i = 0; i < P.length - 2 && G.along[i] < along; i++) {
      const a = P[i], b = P[i + 1], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l2 = dx * dx + dy * dy + dz * dz || 1;
      const t = clamp01(((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / l2);
      const d = Math.hypot(x - a.x - dx * t, y - a.y - dy * t, z - a.z - dz * t) - (o.rs[i] * maxS(G, i));
      if (d < best) best = d;
    }
    return best;
  };
  // 一体メッシュで作る範囲（cut の輪まで）：幹との合わせ目（k）から離れ、ほかの根とも重ならなくなった所
  for (const rt of RTS) {
    const G = rt.G, P = rt.pts, n = P.length - 1;   // 最後は先端の閉じ口
    let cut = -1;
    for (let i = 2; i < n - 2; i++) {
      const c = P[i], rr = rt.rs[i] * maxS(G, i);
      if (G.along[i] > R0 * 6) { cut = i; break; }
      if (dTrunk(c.x, c.y, c.z) - rr < k * 1.3) continue;
      let ok = true;
      for (const o of RTS) if (o !== rt && lineSep(o, c.x, c.y, c.z, R0 * 8) - rr < R0 * 0.1) { ok = false; break; }
      if (ok) { cut = i; break; }
    }
    rt.cut = cut > 0 ? cut : 0;
  }
  const RC = RTS.filter(rt => rt.cut > 0);
  if (!RC.length) return null;
  // 区間（cut の先も少し含める：そこで切るため）
  const segs = [];
  RC.forEach((rt, ri) => {
    const G = rt.G, P = rt.pts, n = P.length - 1;
    let iEnd = rt.cut; while (iEnd < n - 1 && G.along[iEnd] - G.along[rt.cut] < h * 4 + rt.rs[rt.cut]) iEnd++;
    for (let i = 0; i < iEnd; i++) {
      const a = P[i], b = P[i + 1], g = {
        ri, ax: a.x, ay: a.y, az: a.z, dx: b.x - a.x, dy: b.y - a.y, dz: b.z - a.z,
        N0: G.N[i], N1: G.N[i + 1], r0: rt.rs[i], r1: rt.rs[i + 1], u0: G.syU[i], u1: G.syU[i + 1], d0: G.syD[i], d1: G.syD[i + 1],
        s0: G.sx[i], s1: G.sx[i + 1], al0: G.along[i], al1: G.along[i + 1], w0: G.wD[i], w1: G.wD[i + 1] };
      g.l2 = g.dx * g.dx + g.dy * g.dy + g.dz * g.dz || 1e-12; g.L = Math.sqrt(g.l2);
      const m = Math.max(g.r0 * Math.max(g.u0, g.d0, g.s0), g.r1 * Math.max(g.u1, g.d1, g.s1)) + h;
      g.x0 = Math.min(a.x, b.x) - m; g.x1 = Math.max(a.x, b.x) + m; g.z0 = Math.min(a.z, b.z) - m; g.z1 = Math.max(a.z, b.z) + m;
      g.y1 = Math.max(a.y, b.y) + m; g.y0 = Math.min(a.y, b.y) - m;
      if (g.w0 > 0 || g.w1 > 0) g.y0 = Math.min(g.y0, a.y - G.fC[i] - 0.05, b.y - G.fC[i + 1] - 0.05);   // 地面まで下ろす分
      segs.push(g);
    }
    rt.plane = { c: P[rt.cut], n: G.T[rt.cut] };
  });
  // 区間までの距離。sA, sB は断面の楕円で割った座標（周の角度に使う）
  let sA = 0, sB = 0, sAl = 0, sR = 0;
  function segD(g, x, y, z, tFix){
    const t = tFix >= 0 ? tFix : clamp01(((x - g.ax) * g.dx + (y - g.ay) * g.dy + (z - g.az) * g.dz) / g.l2), s = 1 - t;
    const qx = x - g.ax - g.dx * t, qy = y - g.ay - g.dy * t, qz = z - g.az - g.dz * t;
    const ux = g.dx / g.L, uy = g.dy / g.L, uz = g.dz / g.L;
    let Nx = g.N0.x * s + g.N1.x * t, Ny = g.N0.y * s + g.N1.y * t, Nz = g.N0.z * s + g.N1.z * t; const nd = Nx * ux + Ny * uy + Nz * uz;
    Nx -= ux * nd; Ny -= uy * nd; Nz -= uz * nd; const nl = Math.hypot(Nx, Ny, Nz) || 1; Nx /= nl; Ny /= nl; Nz /= nl;
    const Bx = uy * Nz - uz * Ny, By = uz * Nx - ux * Nz, Bz = ux * Ny - uy * Nx;
    const w = qx * ux + qy * uy + qz * uz, a = qx * Nx + qy * Ny + qz * Nz, b = qx * Bx + qy * By + qz * Bz;
    const rr = g.r0 * s + g.r1 * t, sY = a >= 0 ? g.u0 * s + g.u1 * t : g.d0 * s + g.d1 * t, sx = g.s0 * s + g.s1 * t;
    let d = (Math.hypot(a / sY, b / sx) - rr) * Math.min(1, sY, sx);
    if (Math.abs(w) > 1e-6) d = d > 0 ? Math.hypot(d, w) : Math.abs(w);
    sA = a / sY; sB = b / sx; sAl = g.al0 * s + g.al1 * t; sR = rr;
    return d;
  }
  let rI = -1, rA = 0, rB = 0, rAl = 0, rR = 0, rC = 0;   // rC：地面まで下ろした分の中（根の中心からの下がり）
  function dRoots(x, y, z, only){
    let best = Infinity; rI = -1;
    for (const g of segs) {
      if (only >= 0 && g.ri !== only) continue;
      const db = Math.max(g.x0 - x, x - g.x1, g.y0 - y, y - g.y1, g.z0 - z, z - g.z1);
      if (db > best) continue;
      let d = segD(g, x, y, z, -1);
      if (d < best) { best = d; rI = g.ri; rA = sA; rB = sB; rAl = sAl; rR = sR; rC = 0; }
      if (g.w0 > 0 || g.w1 > 0) { // 地面まで下ろした分：断面の下側を鉛直に地面まで伸ばした形
        const l2 = g.dx * g.dx + g.dz * g.dz, t2 = l2 > 1e-10 ? clamp01(((x - g.ax) * g.dx + (z - g.az) * g.dz) / l2) : 0.5, cy = g.ay + g.dy * t2;
        const wt = g.w0 * (1 - t2) + g.w1 * t2;
        if (y < cy && wt > 0) {
          const de = segD(g, x, cy, z, t2), dc = Math.max(de + (1 - wt) * sR * 3, -(S.f(x, y, z) + 0.02));
          if (dc < best) { best = dc; rI = g.ri; rA = sA; rB = sB; rAl = sAl; rR = sR; rC = cy - y; }
        }
      }
    }
    return best;
  }
  let lastT = 0, lastR = 0;
  const D = (x, y, z) => { lastT = dTrunk(x, y, z); lastR = dRoots(x, y, z, -1); return smin(lastT, lastR); };
  const grad = (x, y, z, e) => {
    const gx = D(x + e, y, z) - D(x - e, y, z), gy = D(x, y + e, z) - D(x, y - e, z), gz = D(x, y, z + e) - D(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1; return [gx / l, gy / l, gz / l, l / (2 * e)];
  };
  // 表面へ寄せる（勾配の向きに、距離の分だけ動かす）
  const snapTo = (x, y, z, it, maxMove) => {
    const x0 = x, y0 = y, z0 = z;
    for (let q = 0; q < it; q++) {
      const d = D(x, y, z), g = grad(x, y, z, h * 0.25), st = d / Math.max(0.3, g[3]);
      x -= g[0] * st; y -= g[1] * st; z -= g[2] * st;
      const mv = Math.hypot(x - x0, y - y0, z - z0); if (mv > maxMove) { const f = maxMove / mv; x = x0 + (x - x0) * f; y = y0 + (y - y0) * f; z = z0 + (z - z0) * f; break; }
    }
    return [x, y, z];
  };

  // ---- 格子の範囲 ----
  let X0 = Infinity, X1 = -Infinity, Y0 = Infinity, Y1 = -Infinity, Z0 = Infinity, Z1 = -Infinity;
  for (let i = 0; i < nT; i++) { const r = TR[i]; let m = 0; for (const v of r.r) m = Math.max(m, v); m += h * 2;
    X0 = Math.min(X0, r.c.x - m); X1 = Math.max(X1, r.c.x + m); Y0 = Math.min(Y0, r.c.y - m); Y1 = Math.max(Y1, r.c.y + m); Z0 = Math.min(Z0, r.c.z - m); Z1 = Math.max(Z1, r.c.z + m); }
  for (const g of segs) { X0 = Math.min(X0, g.x0); X1 = Math.max(X1, g.x1); Y0 = Math.min(Y0, g.y0); Y1 = Math.max(Y1, g.y1); Z0 = Math.min(Z0, g.z0); Z1 = Math.max(Z1, g.z1); }
  const pad = k + h * 3; X0 -= pad; X1 += pad; Y0 -= pad; Y1 += pad; Z0 -= pad; Z1 += pad;
  // 格子点が多すぎるときは粗くする（250万点まで）
  while ((X1 - X0) * (Y1 - Y0) * (Z1 - Z0) / (h * h * h) > 2.5e6) h *= 1.15;
  const NX = Math.ceil((X1 - X0) / h) + 1, NY = Math.ceil((Y1 - Y0) / h) + 1, NZ = Math.ceil((Z1 - Z0) / h) + 1;
  const vid = (i, j, l) => (l * NY + j) * NX + i;
  const val = new Float32Array(NX * NY * NZ).fill(NaN), exact = new Uint8Array(NX * NY * NZ);
  // 粗い塊ごとに中心で調べ、表面から遠い塊は中心の値で埋める（距離関数を全部の点で計算しない）
  const BK = 4, hd = BK * h * Math.sqrt(3) / 2;
  for (let bl = 0; bl < NZ - 1; bl += BK) for (let bj = 0; bj < NY - 1; bj += BK) for (let bi = 0; bi < NX - 1; bi += BK) {
    const i1 = Math.min(NX - 1, bi + BK), j1 = Math.min(NY - 1, bj + BK), l1 = Math.min(NZ - 1, bl + BK);
    const dc = D(X0 + (bi + i1) * 0.5 * h, Y0 + (bj + j1) * 0.5 * h, Z0 + (bl + l1) * 0.5 * h);
    const act = Math.abs(dc) < hd * 1.6 + h;
    for (let l = bl; l <= l1; l++) for (let j = bj; j <= j1; j++) for (let i = bi; i <= i1; i++) {
      const o = vid(i, j, l);
      if (act) { if (!exact[o]) { val[o] = D(X0 + i * h, Y0 + j * h, Z0 + l * h); exact[o] = 1; } }
      else if (!exact[o]) val[o] = dc;
    }
  }

  // ---- surface nets ----
  const CX = NX - 1, CY = NY - 1, CZ = NZ - 1, cid = (i, j, l) => (l * CY + j) * CX + i;
  const cell = new Int32Array(CX * CY * CZ).fill(-1), VP = [];
  const E = [[0,0,0,1,0,0],[0,1,0,1,1,0],[0,0,1,1,0,1],[0,1,1,1,1,1],[0,0,0,0,1,0],[1,0,0,1,1,0],[0,0,1,0,1,1],[1,0,1,1,1,1],[0,0,0,0,0,1],[1,0,0,1,0,1],[0,1,0,0,1,1],[1,1,0,1,1,1]];
  for (let l = 0; l < CZ; l++) for (let j = 0; j < CY; j++) for (let i = 0; i < CX; i++) {
    let neg = 0;
    for (let q = 0; q < 8; q++) if (val[vid(i + (q & 1), j + ((q >> 1) & 1), l + (q >> 2))] < 0) neg++;
    if (neg === 0 || neg === 8) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (const e of E) {
      const va = val[vid(i + e[0], j + e[1], l + e[2])], vb = val[vid(i + e[3], j + e[4], l + e[5])];
      if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb);
      sx += e[0] + (e[3] - e[0]) * t; sy += e[1] + (e[4] - e[1]) * t; sz += e[2] + (e[5] - e[2]) * t; cnt++;
    }
    cell[cid(i, j, l)] = VP.length / 3;
    VP.push(X0 + (i + sx / cnt) * h, Y0 + (j + sy / cnt) * h, Z0 + (l + sz / cnt) * h);
  }
  // 頂点を表面へ寄せる（格子の半分まで）
  for (let o = 0; o < VP.length; o += 3) { const q = snapTo(VP[o], VP[o + 1], VP[o + 2], 2, h * 0.7); VP[o] = q[0]; VP[o + 1] = q[1]; VP[o + 2] = q[2]; }
  const TRI = [];
  const quad = (a, b, c, d) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; TRI.push(a, b, c, a, c, d); };
  for (let l = 0; l < NZ; l++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const v0 = val[vid(i, j, l)];
    if (i < NX - 1 && j > 0 && l > 0 && j < CY && l < CZ && (v0 < 0) !== (val[vid(i + 1, j, l)] < 0))
      quad(cell[cid(i, j - 1, l - 1)], cell[cid(i, j, l - 1)], cell[cid(i, j, l)], cell[cid(i, j - 1, l)]);
    if (j < NY - 1 && i > 0 && l > 0 && i < CX && l < CZ && (v0 < 0) !== (val[vid(i, j + 1, l)] < 0))
      quad(cell[cid(i - 1, j, l - 1)], cell[cid(i, j, l - 1)], cell[cid(i, j, l)], cell[cid(i - 1, j, l)]);
    if (l < NZ - 1 && i > 0 && j > 0 && i < CX && j < CY && (v0 < 0) !== (val[vid(i, j, l + 1)] < 0))
      quad(cell[cid(i - 1, j - 1, l)], cell[cid(i, j - 1, l)], cell[cid(i, j, l)], cell[cid(i - 1, j, l)]);
  }

  // ---- 切る面：幹のチューブの始まりの輪の面と、根のチューブの始まりの輪の面 ----
  const top = TR[iTop];
  // 切る面は少し先へずらし、チューブの始まりの輪の内側へ一体メッシュを少し差し込む（縁どうしの細いすき間が透けて見えた）
  const ovl = h * 0.6, sideT = (x, y, z) => hAt(top, x, y, z) - ovl;
  const sideR = (ri, x, y, z) => { const pl = RC[ri].plane; return (x - pl.c.x) * pl.n.x + (y - pl.c.y) * pl.n.y + (z - pl.c.z) * pl.n.z - ovl; };
  const owner = new Int16Array(VP.length / 3);
  for (let v = 0; v < owner.length; v++) { const o = v * 3; D(VP[o], VP[o + 1], VP[o + 2]); owner[v] = lastR < lastT ? rI : -1; }
  // 多角形を平面で切る（負の側を残す）
  const clip = (poly, fn) => {
    const out = [];
    for (let q = 0; q < poly.length; q++) {
      const a = poly[q], b = poly[(q + 1) % poly.length], da = fn(a[0], a[1], a[2]), db = fn(b[0], b[1], b[2]);
      if (da <= 0) out.push(a);
      if ((da <= 0) !== (db <= 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
    }
    return out;
  };
  const outTris = [];
  for (let q = 0; q < TRI.length; q += 3) {
    const ids = [TRI[q], TRI[q + 1], TRI[q + 2]];
    let poly = ids.map(v => [VP[v * 3], VP[v * 3 + 1], VP[v * 3 + 2]]);
    poly = clip(poly, sideT);
    const rs = new Set(); for (const v of ids) if (owner[v] >= 0) rs.add(owner[v]);
    for (const ri of rs) { if (poly.length < 3) break; poly = clip(poly, (x, y, z) => sideR(ri, x, y, z)); }
    if (poly.length < 3) continue;
    for (let a = 1; a < poly.length - 1; a++) outTris.push([poly[0], poly[a], poly[a + 1]]);
  }

  // ---- 頂点の属性 ----
  const info = (x, y, z) => {
    const dt = dTrunk(x, y, z), th = tTh, tv = tV, dr = dRoots(x, y, z, -1), ri = rI, ra = rA, rb = rB, al = rAl, rr = rR, rc = rC;
    const g = grad(x, y, z, h * 0.25), f = S.f(x, y, z);
    return { x, y, z, dt, th, tv, dr, ri, ra, rb, al, rr, rc, n: g, f };
  };
  const cache = new Map(), keyOf = v => v[0].toFixed(5) + ',' + v[1].toFixed(5) + ',' + v[2].toFixed(5);
  const get = v => { const kk = keyOf(v); let r = cache.get(kk); if (!r) { r = info(v[0], v[1], v[2]); cache.set(kk, r); } return r; };
  const wrap = (u, u0, n) => { while (u - u0 > n / 2) u -= n; while (u0 - u > n / 2) u += n; return u; };
  let tris = 0;
  for (const T3 of outTris) {
    let C = T3.map(get);
    // 表の向き：勾配（外向き）とそろえる
    const e1 = [C[1].x - C[0].x, C[1].y - C[0].y, C[1].z - C[0].z], e2 = [C[2].x - C[0].x, C[2].y - C[0].y, C[2].z - C[0].z];
    const gn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const an = [C[0].n[0] + C[1].n[0] + C[2].n[0], C[0].n[1] + C[1].n[1] + C[2].n[1], C[0].n[2] + C[1].n[2] + C[2].n[2]];
    if (gn[0] * an[0] + gn[1] * an[1] + gn[2] * an[2] < 0) C = [C[0], C[2], C[1]];
    if (Math.hypot(gn[0], gn[1], gn[2]) < 1e-12) continue;
    // 根の模様は、この三角形でいちばん近い根の座標でそろえる
    let rs = C[0]; for (const c of C) if (c.dr < rs.dr) rs = c;
    const ri = rs.ri, rt = RC[ri];
    const UR = C.map(c => {
      let ra = c.ra, rb = c.rb, al = c.al;
      if (c.ri !== ri) { dRoots(c.x, c.y, c.z, ri); ra = rA; rb = rB; al = rAl; }
      let th = Math.atan2(rb, ra); if (th < 0) th += TW;
      // 地面まで下ろした所（根の下の壁）：下がった分だけ周の向きへ模様を送る（根のチューブと同じ。縦に伸びた縞にしない）
      const rc = c.ri === ri ? c.rc : 0, off = rc > 0 ? (th < Math.PI ? 1 : -1) * rc / (TW * Math.max(1e-3, c.rr)) : 0;
      return [(th / TW + off) * rt.nU, al / rt.tileL];
    });
    const UT = C.map(c => [c.th / TW * tab.nU, c.tv / tab.tileL]);
    for (let q = 1; q < 3; q++) { UR[q][0] = wrap(UR[q][0], UR[0][0], rt.nU); UT[q][0] = wrap(UT[q][0], UT[0][0], tab.nU); }
    for (let q = 0; q < 3; q++) {
      const c = C[q], wt = THREE.MathUtils.smoothstep(c.dr - c.dt, -k * 0.5, k * 0.5);
      A.pos.push(c.x, c.y, c.z); A.nor.push(c.n[0], c.n[1], c.n[2]);
      const cf = 0.62 + 0.38 * THREE.MathUtils.smoothstep(c.f, 0, Math.max(0.03, (wt > 0.5 ? R0 * 0.5 : c.rr) * 0.8));
      A.col.push(cf, cf, cf); A.swa.push(0, 0, 0); A.swb.push(0, 0, 0);
      A.uvs.push(UR[q][0], UR[q][1]); A.uv2.push(UT[q][0], UT[q][1], wt);
      const s2 = skinAt ? skinAt(c.x, c.y, c.z) : sk;
      A.skI.push(s2[0], s2[1], 0, 0); A.skW.push(1 - s2[2], s2[2], 0, 0);
    }
    const b0 = A.pos.length / 3 - 3; A.idx.push(b0, b0 + 1, b0 + 2); tris++;
  }
  return {
    tris,
    // 根のチューブの境の輪の頂点を、一体メッシュの形の表面へ寄せる（位置と法線）
    // 輪の面の中だけで動かす（面の外へ出ると、一体メッシュを切った縁との間にすき間ができた）
    snap: (x, y, z, n) => {
      for (let q = 0; q < 8; q++) {
        const d = D(x, y, z) - h * 0.1; if (Math.abs(d) < 1e-5) break;   // 表面のわずかに外（一体メッシュの縁を覆う）
        const g = grad(x, y, z, h * 0.25); let gx = g[0], gy = g[1], gz = g[2]; const gn = gx * n.x + gy * n.y + gz * n.z;
        gx -= n.x * gn; gy -= n.y * gn; gz -= n.z * gn; const gl = Math.hypot(gx, gy, gz); if (gl < 0.2) break;
        const st = Math.max(-R0 * 0.3, Math.min(R0 * 0.3, d / (g[3] * gl)));
        x -= gx / gl * st; y -= gy / gl * st; z -= gz / gl * st;
      }
      const g = grad(x, y, z, h * 0.25); return [x, y, z, g[0], g[1], g[2]];
    },
  };
}
