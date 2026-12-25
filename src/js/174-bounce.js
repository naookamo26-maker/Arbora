/* ---------- 枝葉の中の照り返し ----------
   高品質の静止画（176）で使う。葉・花・枝を粗い格子の濃さに直し、外から来た光が葉から葉へ何度も散る量を、格子ごとに求める。
   花の間で繰り返し散った光は花の色を重ねて濃くなり、込んだ奥には届かない。結果は小さな立体テクスチャにして、葉と樹皮の両方に足す（080）。
   計算は CPU で1回（格子はいちばん長い辺で32）なので、GPU の弱いスマホでも画面の描画は重くならない */
const bounce = (() => {
  const LONG = 32, DIRS = 48, KEYS = 6, PASSES = 7;
  let run = 0, grid = null, builtFor = null, texture = null;
  // 高さの等しい間隔と黄金角で、球面に向きを散らす
  const DIRECTIONS = Array.from({ length: DIRS }, (_, i) => { const y = 1 - 2 * (i + 0.5) / DIRS, r = Math.sqrt(1 - y * y), a = i * 2.39996; return new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a)); });
  // 葉・花1枚が散らす光の割合（反射と透過の合計）。画像と個体差を含めた平均の色
  function leafAlbedo(){
    if (!P.textures) return [0.5, 0.5, 0.5];
    if (P.species === 'サクラ' && P.blossom) return [0.90, 0.74, 0.79];
    const c = leafTone(); return [c.r, c.g, c.b].map(v => Math.min(0.9, v * 1.6));   // 1.6：葉は表の反射と同じくらい裏へ通す
  }
  const WOOD = [0.16, 0.13, 0.11];
  function build(T, leaves){
    const M = leaves?.instanceMatrix.array, C = leaves?.instanceColor?.array, count = leaves?.count ?? 0, lo = [Infinity, 0, Infinity], hi = [-Infinity, 0, -Infinity];
    const ext = (x, y, z) => { lo[0] = Math.min(lo[0], x); hi[0] = Math.max(hi[0], x); hi[1] = Math.max(hi[1], y); lo[2] = Math.min(lo[2], z); hi[2] = Math.max(hi[2], z); };
    for (let i = 0; i < T.n; i++) ext(T.px[i], T.py[i], T.pz[i]);
    for (let i = 0; i < count; i++) ext(M[i*16+12], M[i*16+13], M[i*16+14]);
    const cs = Math.max(0.12, Math.max(...hi.map((v, a) => v - lo[a])) / (LONG - 3)), n = hi.map((v, a) => Math.ceil((v - lo[a]) / cs) + 3), o = [lo[0] - 1.5 * cs, 0, lo[2] - 1.5 * cs];
    const N = n[0] * n[1] * n[2], area = new Float32Array(N), scatter = new Float32Array(N * 3), base = leafAlbedo();
    // 光を遮る面積を、まわりの8つの格子へ分けて足す
    const put = (x, y, z, a, r, g, b) => {
      const f = [(x - o[0]) / cs - 0.5, (y - o[1]) / cs - 0.5, (z - o[2]) / cs - 0.5], q = f.map(Math.floor);
      for (let c = 0; c < 8; c++) {
        const at = [q[0] + (c & 1), q[1] + (c >> 1 & 1), q[2] + (c >> 2)];
        if (at.some((v, k) => v < 0 || v >= n[k])) continue;
        const w = a * at.reduce((s, v, k) => s * (1 - Math.abs(v - f[k])), 1), id = at[0] + n[0] * (at[1] + n[1] * at[2]);
        area[id] += w; scatter[id*3] += w * r; scatter[id*3+1] += w * g; scatter[id*3+2] += w * b;
      }
    };
    const one = count ? geoArea(sprigLod(leaves.geometry, 2)) / 2 : 0, tint = P.textures && (P.species === 'サクラ' && P.blossom || autumnOf(P) > 0);   // 向きのばらばらな面は、平均で面積の半分を遮る
    for (let i = 0; i < count; i++) {
      const s2 = M[i*16] ** 2 + M[i*16+1] ** 2 + M[i*16+2] ** 2;
      put(M[i*16+12], M[i*16+13], M[i*16+14], one * s2, ...base.map((v, k) => tint ? v * C[i*3+k] : v));
    }
    for (let i = 1; i < T.n; i++) { const p = T.par[i]; if (p >= 0) put((T.px[i] + T.px[p]) / 2, (T.py[i] + T.py[p]) / 2, (T.pz[i] + T.pz[p]) / 2, 1.6 * T.rad[i] * Math.hypot(T.px[i] - T.px[p], T.py[i] - T.py[p], T.pz[i] - T.pz[p]), ...WOOD); }
    for (let i = 0; i < N; i++) { if (area[i] > 0) for (let c = 0; c < 3; c++) scatter[i*3+c] /= area[i]; area[i] /= cs ** 3; }
    return { n, o, cs, N, density: area, scatter };
  }
  /* 向き d から来る光を、格子の端から反対側へ1層ずつ送る。通る間に葉で弱まり、葉が散らした光（source）が加わる。
     各格子を通る明るさ×weight を out に足す */
  function sweep(G, d, inlet, source, weight, out){
    const { n, cs, density } = G, D = [-d.x, -d.y, -d.z], A = D.map(Math.abs), a = A.indexOf(Math.max(...A)), b = (a + 1) % 3, c = (a + 2) % 3;
    const step = [1, n[0], n[0] * n[1]], sb = D[b] / A[a], sc = D[c] / A[a], len = cs / A[a], nb = n[b], nc = n[c], up = D[a] > 0;
    let from = new Float32Array(nb * nc * 3), to = new Float32Array(nb * nc * 3);
    for (let i = 0; i < from.length; i++) from[i] = inlet[i % 3];
    for (let k = 0; k < n[a]; k++) {
      const layer = (up ? k : n[a] - 1 - k) * step[a];
      for (let j = 0; j < nc; j++) for (let i = 0; i < nb; i++) {
        const fb = i - sb, fc = j - sc, b0 = Math.floor(fb), c0 = Math.floor(fc), u = fb - b0, v = fc - c0, id = layer + i * step[b] + j * step[c], t = Math.exp(-density[id] * len);
        for (let e = 0; e < 3; e++) {
          const at = (x, y) => x < 0 || y < 0 || x >= nb || y >= nc ? inlet[e] : from[(y * nb + x) * 3 + e];
          const come = (at(b0, c0) * (1 - u) + at(b0 + 1, c0) * u) * (1 - v) + (at(b0, c0 + 1) * (1 - u) + at(b0 + 1, c0 + 1) * u) * v;
          const go = come * t + (source ? source[id*3+e] * (1 - t) : 0);
          to[(j * nb + i) * 3 + e] = go; out[id*3+e] += (come + go) / 2 * weight;
        }
      }
      [from, to] = [to, from];
    }
  }
  // 光（092 の light）に合わせて計算する。途中で次の計算が始まったら false を返す
  async function update(T, leaves, light, gain){
    const id = ++run;
    if (!grid || builtFor !== (leaves ?? T)) { grid = build(T, leaves); builtFor = leaves ?? T; }
    const G = grid, first = new Float32Array(G.N * 3), solid = 4 * Math.PI / DIRS, dark = [0, 0, 0];
    for (const d of DIRECTIONS) sweep(G, d, light.radiance(d).map(v => v * gain), null, solid, first);
    const { key } = light, x = new THREE.Vector3().crossVectors(Math.abs(key.dir.y) < 0.95 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), key.dir).normalize(), y = new THREE.Vector3().crossVectors(key.dir, x);
    for (let i = 0; i < KEYS; i++) {
      const r = Math.tan(key.spread * Math.PI / 180) * 0.7, a = i / KEYS * Math.PI * 2;
      sweep(G, key.dir.clone().addScaledVector(x, r * Math.cos(a)).addScaledVector(y, r * Math.sin(a)).normalize(), key.color.toArray().map(v => v * key.intensity / KEYS), null, 1, first);
    }
    await breathe(); if (id !== run) return false;
    // 1回目に届いた光から始め、散った光がまた散る分を足していく
    let again = new Float32Array(G.N * 3); const source = new Float32Array(G.N * 3);
    for (let p = 0; p < PASSES; p++) {
      for (let i = 0; i < source.length; i++) source[i] = (first[i] + again[i]) * G.scatter[i] / (4 * Math.PI);
      const next = new Float32Array(G.N * 3);
      for (const d of DIRECTIONS) sweep(G, d, dark, source, solid, next);
      again = next;
      await breathe(); if (id !== run) return false;
    }
    const half = new Uint16Array(G.N * 4), H = THREE.DataUtils.toHalfFloat;
    for (let i = 0; i < G.N; i++) { for (let c = 0; c < 3; c++) half[i*4+c] = H(again[i*3+c] / (4 * Math.PI)); half[i*4+3] = H(1); }   // どの向きにも同じだけ散るとみなす
    texture?.dispose();
    texture = new THREE.Data3DTexture(half, ...G.n);
    texture.type = THREE.HalfFloatType; texture.format = THREE.RGBAFormat; texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true;
    U.uBounceMap.value = texture; U.uBounceFrom.value.fromArray(G.o); U.uBounceSize.value.fromArray(G.n).multiplyScalar(G.cs);
    return true;
  }
  function free(){ run++; texture?.dispose(); texture = grid = builtFor = null; U.uBounceMap.value = null; U.uBounce.value = U.uEven.value = 0; U.uBarkLift.value = 1; }
  return { update, free };
})();
