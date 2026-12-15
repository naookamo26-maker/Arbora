/* ---------- 枝メッシュ（平行移動フレームでチューブ化） ---------- */
function buildBranches(T, p){
  const pos = [], nor = [], idx = [], swa = [], swb = [], uvs = [], col = [], skI = [], skW = [];
  const RG = T.rig || null;   // 風の骨（085-wind-bones.js）。骨の通る幹・主枝は頂点シェーダーでは揺らさない
  const onTrunk = new Uint8Array(T.n); { let k = 0; while (k >= 0) { onTrunk[k] = 1; k = T.cont[k]; } }
  let trunkSeg = 8;
  const maxR = T.rad[0];
  // 枝ごとの揺れ：sin(ωt+φ) の重ね合わせを A·sin(ωt) + B·cos(ωt) にまとめ、親の揺れを子へ受け継ぐ
  const SR = rng(p.seed * 13 + 7);
  T.swA = new Float32Array(T.n * 3); T.swB = new Float32Array(T.n * 3);
  const V = (i) => new THREE.Vector3(T.px[i], T.py[i], T.pz[i]);
  for (let s = 0; s < T.n; s++) {
    const parent = T.par[s];
    if (parent >= 0 && T.cont[parent] === s) continue; // 親の続きは同じ鎖
    const pts = [], rs = [];
    if (parent >= 0) { pts.push(V(parent)); rs.push(T.rad[s]); }
    let k = s;
    while (k >= 0) { pts.push(V(k)); rs.push(T.rad[k]); k = T.cont[k]; }
    if (pts.length < 2) continue;
    // 先端を閉じる
    const last = pts[pts.length-1], dirEnd = last.clone().sub(pts[pts.length-2]).normalize();
    pts.push(last.clone().addScaledVector(dirEnd, p.seg * 0.35)); rs.push(0);
    // ルートフレア：樹種の強さ × 樹齢で育つ。根元を細かく刻み、地中へ少し埋めて地面との継ぎ目を隠す
    let FL = null;
    if (parent < 0) {
      const SP = SPECIES[p.species] || {}, R0 = rs[0];
      const ageF = Math.pow(Math.min(1, Math.max(0, (p.age - 4) / 70)), 0.8);
      const F = (SP.flare ?? 0.6) * p.flare * ageF;
      if (F > 0.01) {
        const h = R0 * (2.2 + 2.0 * F);               // 張り出しが届く高さ
        const out = [pts[0].clone().setY(pts[0].y - 0.3)], ro = [rs[0]];
        for (let i = 0; i < pts.length - 1; i++) {
          out.push(pts[i]); ro.push(rs[i]);
          if (pts[i].y < h * 1.2) {
            const n = Math.min(10, Math.ceil(pts[i].distanceTo(pts[i+1]) / (h / 7)));
            for (let k = 1; k < n; k++) { out.push(pts[i].clone().lerp(pts[i+1], k / n)); ro.push(rs[i] + (rs[i+1] - rs[i]) * k / n); }
          }
        }
        out.push(pts[pts.length-1]); ro.push(rs[rs.length-1]);
        pts.length = 0; pts.push(...out); rs.length = 0; rs.push(...ro);
        const FR = rng(p.seed * 31 + 5), nL = SP.lobes || 5, lob = [];
        for (let k = 0; k < nL; k++) lob.push({ a: (k + (FR() - 0.5) * 0.6) / nL * Math.PI * 2, m: 0.55 + FR() * 0.7, w: 3 + FR() * 5 });
        FL = { F, h, R0, lob };
      }
    }

    const A0 = [0,0,0], B0 = [0,0,0];
    if (parent >= 0) for (let c = 0; c < 3; c++) { A0[c] = T.swA[parent*3+c]; B0[c] = T.swB[parent*3+c]; }
    const flex = parent < 0 || (RG && RG.isBoneChain(s)) ? 0 : Math.pow(1 - Math.min(1, T.rad[s] / maxR), 2);
    const phi = (SR() - 0.5) * 1.2, ang = SR() * Math.PI * 2;
    const dv = [Math.cos(ang), (SR() - 0.5) * 0.5, Math.sin(ang)];
    const ca = Math.cos(phi), sa = Math.sin(phi);
    const PA = [], PB = [];
    let along = 0;
    for (let i = 0; i < pts.length; i++) {
      if (i) along += pts[i].distanceTo(pts[i-1]);
      const w = flex * 0.05 * along;
      PA.push([A0[0] + w*ca*dv[0], A0[1] + w*ca*dv[1], A0[2] + w*ca*dv[2]]);
      PB.push([B0[0] + w*sa*dv[0], B0[1] + w*sa*dv[1], B0[2] + w*sa*dv[2]]);
    }
    { let kk = s, i = parent >= 0 ? 1 : 0;
      while (kk >= 0) { for (let c = 0; c < 3; c++) { T.swA[kk*3+c] = PA[i][c]; T.swB[kk*3+c] = PB[i][c]; } kk = T.cont[kk]; i++; } }

    // 枝の付け根：主幹から出る枝は幹の表面に沿わせる（溶接）。それ以外は付け根を太らせて親へ沈める
    let W = null, ringF = null;
    if (parent >= 0) {
      const Rt = T.rad[parent], rb = T.rad[s];
      if (onTrunk[parent] && rb > 0.012 && pts.length > 2) {
        const nx = T.cont[parent] >= 0 ? T.cont[parent] : parent, pv = T.par[parent] >= 0 ? T.par[parent] : parent;
        const ax = V(nx).sub(V(pv)).normalize();
        const d = pts[1].clone().sub(pts[0]).normalize();
        const dp = d.clone().addScaledVector(ax, -ax.dot(d)), A = dp.lengthSq();
        if (A > 0.08) {
          const Re = Rt * Math.cos(Math.PI / trunkSeg) * 0.985;   // 多角形の幹の内接円の少し内側
          const t0 = Re / Math.sqrt(A), L01 = pts[0].distanceTo(pts[1]);
          const rbase = Math.min(rb * 1.55, Re * 0.8);
          W = { c: pts[0].clone(), ax, d, Re, rbase };
          // 付け根の襟（ブランチカラー）：幹の表面のすぐ外に、少し太い輪を2つ入れる
          const ins = [[t0 + rb * 0.45, 1.28], [t0 + rb * 1.5, 1.08]].filter(([t]) => t < L01 * 0.8);
          const nP = [pts[0]], nR = [rbase], nA = [PA[0]], nB = [PB[0]];
          for (const [t, m] of ins) {
            const u = t / L01;
            nP.push(pts[0].clone().addScaledVector(d, t)); nR.push(Math.min(rs[1] * m, Re * 0.9));
            nA.push(PA[0].map((v, c) => v + (PA[1][c] - v) * u)); nB.push(PB[0].map((v, c) => v + (PB[1][c] - v) * u));
          }
          pts.splice(0, 1, ...nP); rs.splice(0, 1, ...nR); PA.splice(0, 1, ...nA); PB.splice(0, 1, ...nB);
          ringF = [0.55, ...ins.map((_, i) => i === 0 ? 0.78 : 0.92)];
        }
      }
      if (!W) rs[0] = Math.min(Rt * 0.9, rb * 1.45);  // 親の中心から太めに出して、出口をなめらかに
    }
    // 太い幹と枝は、節の間を曲線（Catmull-Rom）で2〜3分割して、折れ線のカクつきをなくす
    if (rs[0] >= 0.08 && pts.length > 2) {
      const i0 = W ? ringF.length - 1 : 0;
      const nP = pts.slice(0, i0 + 1), nR = rs.slice(0, i0 + 1), nA = PA.slice(0, i0 + 1), nB = PB.slice(0, i0 + 1);
      const cr = (a, b, c, d, t) => { const t2 = t * t, t3 = t2 * t; return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3); };
      for (let i = i0; i < pts.length - 1; i++) {
        const L = pts[i].distanceTo(pts[i + 1]), r = Math.max(rs[i], 0.01);
        const n = Math.min(3, Math.max(1, Math.round(L / (r * 3))));
        const a = pts[Math.max(i0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(pts.length - 1, i + 2)];
        for (let k = 1; k < n; k++) {
          const t = k / n;
          nP.push(new THREE.Vector3(cr(a.x, b.x, c.x, d.x, t), cr(a.y, b.y, c.y, d.y, t), cr(a.z, b.z, c.z, d.z, t)));
          nR.push(rs[i] + (rs[i + 1] - rs[i]) * t);
          nA.push(PA[i].map((v, q) => v + (PA[i + 1][q] - v) * t)); nB.push(PB[i].map((v, q) => v + (PB[i + 1][q] - v) * t));
        }
        nP.push(pts[i + 1]); nR.push(rs[i + 1]); nA.push(PA[i + 1]); nB.push(PB[i + 1]);
      }
      for (const [dst, src] of [[pts, nP], [rs, nR], [PA, nA], [PB, nB]]) { dst.length = 0; dst.push(...src); }
    }
    // 軽量化(1)：細い小枝は区間を粗くする（節を1つおきに間引く。根元と先端は残す）
    const r0 = rs[0];
    if (!W && r0 < 0.03 && pts.length > 4) {
      const keep = pts.map((_, i) => i === 0 || i >= pts.length - 2 || i % 2 === 0);
      for (const arr of [pts, rs, PA, PB]) { const f = arr.filter((_, i) => keep[i]); arr.length = 0; arr.push(...f); }
    }
    // 軽量化(2)：断面の角数を太さで変える。細い枝は3〜4角形、太い枝ほど滑らかに
    // 断面の角数は太さで決める（辺の長さが約8cmになるように）。上限は「断面の分割数」の2倍
    const segThick = Math.min(p.radial * 2, Math.max(5, Math.round(2 * Math.PI * r0 / 0.08)));
    const seg = FL ? Math.max(24, p.radial * 3) : W ? Math.max(8, segThick) : r0 < 0.03 ? 3 : r0 < 0.06 ? 4 : segThick;
    if (parent < 0) trunkSeg = seg;
    const base = pos.length / 3, S1 = seg + 1;
    // 樹皮のUV：周方向は整数回で一周（継ぎ目が出ない）、長さ方向は太さに応じた大きさで繰り返す
    // 実寸で貼る（樹種ごとの模様の大きさ）。細い枝は模様を少し縮めて、枝の太さに合わせる
    const tileL = Math.min(BARK2.tile(BARK2_OF[p.species]), Math.max(0.1, r0 * 4)), nU = Math.max(1, Math.round(2 * Math.PI * r0 / tileL));
    let N = null, vlen = 0, skH = 1;
    const prevT = new THREE.Vector3(), q = new THREE.Quaternion(), tan = new THREE.Vector3(), B = new THREE.Vector3();
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i-1)], b = pts[Math.min(pts.length-1, i+1)];
      tan.subVectors(b, a).normalize();
      if (!N) { N = Math.abs(tan.y) < 0.9 ? new THREE.Vector3(0,1,0).cross(tan).normalize() : new THREE.Vector3(1,0,0).cross(tan).normalize(); }
      else { q.setFromUnitVectors(prevT, tan); N.applyQuaternion(q).normalize(); }
      prevT.copy(tan);
      B.crossVectors(tan, N);
      if (i) vlen += pts[i].distanceTo(pts[i-1]);
      const sk = RG ? RG.ringSkin(s, pts[i].x, pts[i].y, pts[i].z, skH) : [0, 0, 0, 1]; skH = sk[3];
      for (let j = 0; j <= seg; j++) {
        const th = j / seg * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th);
        const nx = N.x*c + B.x*sn, ny = N.y*c + B.y*sn, nz = N.z*c + B.z*sn;
        let rr = rs[i];
        if (FL) {
          const y = Math.max(0, pts[i].y), e = Math.exp(-y / (FL.h * 0.42)), e2 = Math.exp(-y / (FL.h * 0.45));
          let L = 0;
          for (const o of FL.lob) { const cth = Math.cos(th - o.a); if (cth > 0) L += o.m * Math.pow(cth, o.w); }
          rr = rr * (1 + 0.3 * FL.F * e2) + FL.R0 * FL.F * (2.4 * L - 0.4) * e;
          rr = Math.max(rs[i] * 0.85, rr);
        }
        let px = pts[i].x + nx*rr, py = pts[i].y + ny*rr, pz = pts[i].z + nz*rr, qx = nx, qy = ny, qz = nz, cf = 1;
        if (W && i < ringF.length) {
          if (i === 0) { // 幹の円柱と、枝の母線の交点に置く（付け根の輪が幹の表面に沿う）
            const o = new THREE.Vector3(px, py, pz), w = o.clone().sub(W.c); w.addScaledVector(W.ax, -W.ax.dot(w));
            const dp = W.d.clone().addScaledVector(W.ax, -W.ax.dot(W.d));
            const a = dp.lengthSq(), b = 2 * w.dot(dp), c = w.lengthSq() - W.Re * W.Re, D = b * b - 4 * a * c;
            const t = D > 0 ? (-b + Math.sqrt(D)) / (2 * a) : 0;
            o.addScaledVector(W.d, t); px = o.x; py = o.y; pz = o.z;
          }
          // 法線を幹の法線へ寄せ、陰影の段差を消す
          const tn = new THREE.Vector3(px, py, pz).sub(W.c); tn.addScaledVector(W.ax, -W.ax.dot(tn)).normalize();
          const k = i === 0 ? 0.8 : i === 1 ? 0.3 : 0.1;
          const m = new THREE.Vector3(nx, ny, nz).multiplyScalar(1 - k).addScaledVector(tn, k).normalize();
          qx = m.x; qy = m.y; qz = m.z;
          // 付け根の暗い筋：上側ほど樹皮が押し寄せて暗くなる
          cf = ringF[i] * (1 - (i < 2 ? 0.22 : 0.08) * Math.max(0, ny));
        }
        pos.push(px, py, pz);
        nor.push(qx, qy, qz); col.push(cf, cf, cf);
        swa.push(...PA[i]); swb.push(...PB[i]);
        uvs.push(j / seg * nU, vlen / tileL);
        skI.push(sk[0], sk[1], 0, 0); skW.push(1 - sk[2], sk[2], 0, 0);
      }
    }
    if (FL) { // 断面が丸くないので、法線を隣の頂点から求め直す
      const P3 = (i, j) => { const o = (base + i*S1 + j) * 3; return new THREE.Vector3(pos[o], pos[o+1], pos[o+2]); };
      const nr = pts.length;
      for (let i = 0; i < nr; i++) for (let j = 0; j <= seg; j++) {
        const jp = j === seg ? 1 : j + 1, jm = j === 0 ? seg - 1 : j - 1;
        const dT = P3(i, jp).sub(P3(i, jm)), dV = P3(Math.min(nr-1, i+1), j).sub(P3(Math.max(0, i-1), j));
        const n = dT.cross(dV).normalize(); // j が増える向き×上向き＝外向き（巻き順と合わせて確認）
        const radial = P3(i, j).sub(pts[i]);
        if (n.dot(radial) < 0) n.negate();
        const o = (base + i*S1 + j) * 3; nor[o] = n.x; nor[o+1] = n.y; nor[o+2] = n.z;
      }
    }
    for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < seg; j++) {
      const a = base + i*S1 + j, b = a + 1, c = a + S1, d = b + S1;
      idx.push(a, b, c, b, d, c); // 外向きが表になる巻き順
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(swa, 3));
  g.setAttribute('aB', new THREE.Float32BufferAttribute(swb, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skI, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skW, 4));
  g.setIndex(idx);
  return g;
}

