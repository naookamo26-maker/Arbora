/* ---------- 樹冠の自己遮蔽（AO）の焼き込み ----------
   葉と枝の量を粗い格子に数え、各格子点から空の9方向へ光が抜ける割合を調べる。
   結果は頂点と葉ごとの値として持つので、毎フレームの負担はなく、書き出しにも入れられる。
   pack は葉の配置（087 の packLeaves）。なければ null */
async function bakeAO(T, pack, leafArea){
  const M = pack ? pack.m : [];
  let x0 = Infinity, y0 = 0, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  const ext = (x, y, z) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; if (y > y1) y1 = y; };
  for (let i = 0; i < T.n; i++) ext(T.px[i], T.py[i], T.pz[i]);
  for (let o = 0; o < M.length; o += 16) ext(M[o+12], M[o+13], M[o+14]);
  const pad = 1.0; x0 -= pad; z0 -= pad; x1 += pad; z1 += pad; y1 += pad;
  const cs = Math.max(0.3, Math.max(x1 - x0, y1 - y0, z1 - z0) / 26);
  const nx = Math.ceil((x1 - x0) / cs) + 1, ny = Math.ceil((y1 - y0) / cs) + 1, nz = Math.ceil((z1 - z0) / cs) + 1;
  const sig = new Float32Array(nx * ny * nz), id = (i, j, k) => (j * nz + k) * nx + i;
  const put = (x, y, z, a) => { const i = Math.floor((x - x0) / cs), j = Math.floor((y - y0) / cs), k = Math.floor((z - z0) / cs); if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz) sig[id(i, j, k)] += a; };
  for (let o = 0; o < M.length; o += 16) { const sc = Math.hypot(M[o], M[o+1], M[o+2]); put(M[o+12], M[o+13], M[o+14], leafArea * sc * sc); }
  for (let i = 1; i < T.n; i++) { const q = T.par[i]; if (q < 0) continue; const L = Math.hypot(T.px[i] - T.px[q], T.py[i] - T.py[q], T.pz[i] - T.pz[q]); put((T.px[i] + T.px[q]) / 2, (T.py[i] + T.py[q]) / 2, (T.pz[i] + T.pz[q]) / 2, 2 * T.rad[i] * L); }
  const k3 = 0.5 / (cs * cs * cs); for (let i = 0; i < sig.length; i++) sig[i] *= k3; // 面積密度 → 光学的な厚み（向きはランダムとして 1/2）
  // 天頂を重く、地平に近いほど軽く。地面側は地面の照り返し分として一定値を足す
  const dirs = [[0, 1, 0, 2]];
  for (let a = 0; a < 6; a++) { const t = a / 6 * Math.PI * 2 + 0.2; dirs.push([Math.cos(t) * 0.8, 0.6, Math.sin(t) * 0.8, 1]); }
  let wsum = 0; for (const d of dirs) wsum += d[3];
  const ao = new Float32Array(nx * ny * nz);
  for (let j = 0; j < ny; j++, await breathe()) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    let acc = 0;
    for (const [dx, dy, dz, w] of dirs) {
      let x = i + 0.5 + dx * 0.5, y = j + 0.5 + dy * 0.5, z = k + 0.5 + dz * 0.5, tau = 0;
      for (let st = 0; st < 30 && tau < 4; st++) {
        const ii = x | 0, jj = y | 0, kk = z | 0;
        if (ii < 0 || jj < 0 || kk < 0 || ii >= nx || jj >= ny || kk >= nz) break;
        tau += sig[id(ii, jj, kk)] * cs * (st ? 1 : 0.5);
        x += dx; y += dy; z += dz;
      }
      acc += w * Math.exp(-tau);
    }
    ao[id(i, j, k)] = acc / wsum;
  }
  // 3次元の線形補間で読む
  return (x, y, z) => {
    const fx = Math.min(nx - 1.001, Math.max(0, (x - x0) / cs - 0.5)), fy = Math.min(ny - 1.001, Math.max(0, (y - y0) / cs - 0.5)), fz = Math.min(nz - 1.001, Math.max(0, (z - z0) / cs - 0.5));
    const i = fx | 0, j = fy | 0, k = fz | 0, u = fx - i, v = fy - j, w = fz - k;
    let r = 0;
    for (let c = 0; c < 8; c++) { const a = c & 1, b = (c >> 1) & 1, e = c >> 2; r += ao[id(Math.min(nx - 1, i + a), Math.min(ny - 1, j + b), Math.min(nz - 1, k + e))] * (a ? u : 1 - u) * (b ? v : 1 - v) * (e ? w : 1 - w); }
    return 0.2 + 0.8 * r;
  };
}
// ジオメトリ g の頂点ごとの遮蔽を aAO に入れる
async function bakeVertexAO(g, aoAt){
  const p = g.attributes.position, n = g.attributes.normal, a = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    a[i] = aoAt(p.getX(i) + n.getX(i) * 0.15, p.getY(i) + n.getY(i) * 0.15, p.getZ(i) + n.getZ(i) * 0.15);
    if (i % 4096 === 4095) await breathe();
  }
  g.setAttribute('aAO', new THREE.BufferAttribute(a, 1));
}
function geoArea(g){
  const p = g.attributes.position, ix = g.index, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const n = ix ? ix.count : p.count; let s = 0;
  for (let t = 0; t < n; t += 3) { const i0 = ix ? ix.getX(t) : t, i1 = ix ? ix.getX(t+1) : t+1, i2 = ix ? ix.getX(t+2) : t+2;
    a.fromBufferAttribute(p, i0); b.fromBufferAttribute(p, i1).sub(a); c.fromBufferAttribute(p, i2).sub(a); s += b.cross(c).length() / 2; }
  return s;
}
