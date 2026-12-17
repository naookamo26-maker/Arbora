/* ---------- 根（地表に見える根張り） ----------
   幹の根元のルートフレア（050 の FL）の張り出しの向きから、太い根（側根）を外へ伸ばし、地表の形に沿わせて這わせる。
   根は「地表の形」（ROOT_SURFACES）だけを見て育つので、平らな地面のほかに、岩などの形に差し替えられる。

   地表の形は次の2つの関数で表す（距離は m）。
     f(x, y, z)    ：地表からの符号付き距離（地上が正、地中が負）。正確な距離でなくてよいが、地表の近くでは距離に近いこと
     soil(x, y, z) ：その所の地表が土か（1）、岩か（0）。土なら根は先へ行くほど地中へ潜り、岩なら潜れずに表面を這って下へ流れる
   岩を足すときは、地面と岩の距離をなめらかに合わせ（smin）、soil を岩の近くで 0 にすればよい。

   地表での見え方は3つの値で決める（樹種ごとの値 × スライダー）。
     rootExpose：地表に根が見える範囲（幹から何 m 先まで根が見えるか）
     rootRise  ：根張りが幹を上る高さ（板根のように、根の付け根が幹の高い所から立ち上がる）
     rootLift  ：地面からの浮き上がり（根の断面のどれだけが地上に出るか）
   根の通り道：
     1. 主根の向きはフレアの張り出し（lob）に合わせる。太い張り出しほど太い根になる
     2. 毎歩、外向き・ゆらぎ（1次の自己回帰）・下り坂（岩の側面を流れ落ちる）・ほかの根を避ける向きを、地表の接平面で合わせる
     3. 進んだ先を地表へ引き戻す。根の中心の高さは「浮き上がり」と、幹からの距離で深くなる「潜り」で決める
     4. 途中で細い根を分ける（2段まで）。分けた分だけ親の根は細くなる
     5. 土の中に完全に潜ったら、そこで止める（見えない部分は作らない） */

// 地表の形を作る関数。p（パラメータ）を受け取り、{ f, soil, groundY, rock } を返す。
//   groundY：まわりの地面の高さ（地面のメッシュと人をこの高さへ置く）
//   rock   ：岩の形（表示用のメッシュを作るための距離関数。無ければ null）
const ROOT_SURFACES = {
  // 平らな地面（y = 0）
  ground: () => ({ f: (x, y, z) => y, soil: () => 1, groundY: 0, rock: null }),
  // 岩の上（試作）：木の根元（原点）が岩のてっぺんに乗る。まわりの地面は岩の高さ rockH だけ下
  rock: p => {
    const H = p.rockH ?? 1.2, a = p.rockW ?? 2.2, b = H * 0.9, gY = -H, sd = (p.seed % 97) * 0.37;
    // でこぼこした楕円体。上は少し平ら（木が乗る）
    const rockRaw = (x, y, z) => {
      const qx = x / a, qy = y / b, qz = z / a, k = Math.hypot(qx, qy, qz) || 1e-6, nx = qx / k, ny = qy / k, nz = qz / k;
      const lump = 0.09 * (Math.sin(4.1 * nx + sd) * Math.sin(3.7 * nz + 1.3 * sd) + 0.6 * Math.sin(6.3 * ny + 5.1 * nx + sd) + 0.35 * Math.sin(9.7 * nz - 7.3 * ny));
      return (k - 1 - lump) * Math.min(a, b) * 0.9;
    };
    // てっぺん（x = z = 0 で距離 0 の高さ）を y = 0 にそろえる
    let lo = -b * 2, hi = b * 2; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (rockRaw(0, m, 0) > 0) hi = m; else lo = m; }
    const cy = lo, rock = (x, y, z) => rockRaw(x, y + cy, z);   // 中心は y = −cy
    const k = 0.35;   // 岩と地面の境のなめらかさ（m）
    const f = (x, y, z) => { const d1 = rock(x, y, z), d2 = y - gY, h = Math.max(k - Math.abs(d1 - d2), 0) / k; return Math.min(d1, d2) - h * h * k * 0.25; };
    const soil = (x, y, z) => THREE.MathUtils.smoothstep(rock(x, y, z) - (y - gY), -0.05, 0.15);
    return { f, soil, groundY: gY, rock, center: -cy };
  },
};
let surfCache = null;
const rootSurface = p => {
  const key = [p.rootSurface, p.rockH, p.rockW, p.seed].join(',');
  if (!surfCache || surfCache.key !== key) surfCache = { key, S: (ROOT_SURFACES[p.rootSurface] || ROOT_SURFACES.ground)(p) };
  return surfCache.S;
};

// 地表の形に合わせて、地面・岩・人の表示を置き直す（rebuild から呼ぶ）
let rockMesh = null;
function syncSurfaceScene(p){
  const S = rootSurface(p);
  ground.position.y = S.groundY;
  if (rockMesh && rockMesh.userData.key !== surfCache.key) { scene.remove(rockMesh); rockMesh.geometry.dispose(); rockMesh = null; }
  if (S.rock && !rockMesh) {
    // 球を岩の距離0の面へ引き寄せて形を作る
    const g = new THREE.IcosahedronGeometry(1, 6), pos = g.attributes.position, v = new THREE.Vector3(), col = new Float32Array(pos.count * 3), c = new THREE.Color();
    const a = p.rockW ?? 2.2, b = (p.rockH ?? 1.2) * 0.9;
    for (let i = 0; i < pos.count; i++) {
      v.set(pos.getX(i) * a, pos.getY(i) * b, pos.getZ(i) * a);
      const dir = v.clone().normalize();
      let lo = 0, hi = Math.max(a, b) * 3;   // 中心からの向きに沿って面を探す
      const cY = S.center;   // 岩の中心（てっぺんが y = 0）
      for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (S.rock(dir.x * m, cY + dir.y * m, dir.z * m) < 0) lo = m; else hi = m; }
      pos.setXYZ(i, dir.x * lo, cY + dir.y * lo, dir.z * lo);
      const n = 0.5 + 0.5 * Math.sin(dir.x * 13 + dir.z * 7) * Math.sin(dir.y * 11);
      c.setHSL(0.09, 0.05, 0.16 + 0.07 * n); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    rockMesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
    rockMesh.castShadow = rockMesh.receiveShadow = true; rockMesh.userData.key = surfCache.key;
    // 地面と同じく、環境光を控えめに（白く飛ばないように）
    rockMesh.material.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= 0.5;'); };
    scene.add(rockMesh);
  }
  person.position.y = S.groundY;
}

// 地表の法線（距離の勾配）
function surfNormal(S, x, y, z){
  const e = 0.01, nx = S.f(x + e, y, z) - S.f(x - e, y, z), ny = S.f(x, y + e, z) - S.f(x, y - e, z), nz = S.f(x, y, z + e) - S.f(x, y, z - e);
  const l = Math.hypot(nx, ny, nz) || 1; return new THREE.Vector3(nx / l, ny / l, nz / l);
}

// 根の骨組みを育てる。戻り値は根ごとの点列 { pts, rs, nrm, depth, id, rise }
//   地表に見える部分のあと、地中も「地中の根の深さ」まで少しずつ潜りながら「地中の根の長さ」だけ伸ばす（書き出しで地面を外しても根がある）
//   根どうしは重なってよいが、めり込まないよう、近づいたら押し出す（地表ではほかの根の上へ乗り上げる向きに押す）
function growRoots(T, p, FL){
  const SP = SPECIES[p.species] || {}, S = rootSurface(p);
  const R = rng(p.seed * 53 + 11), R0 = T.rad[0];
  const expose = (SP.rootExpose ?? 1) * (p.rootExpose ?? 1), rise = (SP.rootRise ?? 1) * (p.rootRise ?? 1), lift = (SP.rootLift ?? 1) * (p.rootLift ?? 1);
  // 地表に根が見える長さ（m）。幹が太い（老木）ほど長い
  const Lexp = expose * (0.3 + 6 * R0);
  // 地中の根：深さの上限（m）と、地表から潜ったあとに伸ばす長さ（m）。幹が細い若木では浅く短い
  const ageK = Math.min(1, 0.25 + R0 / 0.3);
  const Dmax = Math.max(0.05, (SP.rootDepth ?? 1) * (p.rootDepth ?? 1) * ageK);
  const Lund = (p.rootUnder ?? 1) * (Lexp * 0.8 + Dmax * 2.5);
  const roots = [];
  // 根どうしの距離を調べる格子（点と太さを登録して近くを探す）
  const cs = 0.5, grid = new Map(), key = (x, z) => Math.floor(x / cs) + ',' + Math.floor(z / cs);
  const addPt = (v, r, id, par, sPar) => { const k = key(v.x, v.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push({ x: v.x, y: v.y, z: v.z, r, id, par, sPar }); };
  const near = (v, fn) => { const cx = Math.floor(v.x / cs), cz = Math.floor(v.z / cs);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const L = grid.get((cx + a) + ',' + (cz + b)); if (L) for (const q of L) fn(q); } };
  // 近くの根から離れる向き（向きを決めるときの弱い力）
  const skip = (q, me, par, sNow, grace) => q.id === me || (q.id === par && sNow < grace);   // 自分と、出てすぐの間の親
  const rMin = Math.max(0.006, p.twig * 1.2);
  const queue = [];
  // 主根：本数は「根の本数」。方角はほぼ等間隔に少しずらし、太さも根ごとに変える
  const N = Math.max(0, Math.round(p.rootCount ?? SP.rootN ?? 6)), ph = R() * Math.PI * 2, thick = p.rootThick ?? 1;   // thick：根の太さの倍率
  for (let k = 0; k < N; k++) {
    const a = ph + (k + (R() - 0.5) * 0.55) / N * Math.PI * 2, m = 0.6 + 0.6 * R();
    // 写真のケヤキのように、主根は付け根で幹の半分ほどの太さ（本数が多いほど少し細く）
    const r0 = R0 * (0.24 + 0.19 * m) * Math.min(1.25, Math.sqrt(6 / Math.max(3, N))) * thick * 1.4;   // 太さの標準は、以前の1.2倍のさらに1.4倍（ユーザーが選んだ値を 1 にした。幹とつながる所は swell でさらに太く）
    const c = Math.cos(a), sn = Math.sin(a);
    // 幹の表面のすぐ内側、根元の少し上から出す（rise が大きいほど高い所から立ち上がる）。
    // 降りる間は幹に沿って曲がる：高い所ほど急に（真下に近く）、地面に近づくと水平へ寝る（板根の凹んだ曲線）
    const y0 = R0 * (0.25 + 0.9 * rise) + r0 * 1.5, xs = R0 * 0.05;
    queue.push({ p: new THREE.Vector3(c * xs, y0, sn * xs), d: new THREE.Vector3(c, -1.5, sn).normalize(), r: r0, depth: 0, s0: 0, sSoil: 0, par: -1, grace: 0, free: y0 * 1.6 + R0 * 0.4, y0 });
  }
  // 下へ向かう根（沈下根・直根）：幹の真下から斜め下へ。幹は横へ這う主根とこれらへ枝分かれして終わる（ユーザーの参考図）。
  // 地表には出ないので、地表への引き戻しはせず、ゆらぎと重力で地中を進む。本数は主根の rootDown 倍（深根性ほど多い）
  const ND = Math.round(N * (SP.rootDown ?? 0.5) * (p.rootDownMul ?? 1));
  for (let k = 0; k < ND; k++) {
    const a = ph + (k + 0.5 + (R() - 0.5) * 0.5) / ND * Math.PI * 2, tilt = 1.1 + 0.45 * R();   // 下向きの角度（水平から 63〜89°。直根に近いものはほぼ真下）
    const r0 = R0 * (0.2 + 0.14 * R()) * Math.min(1.25, Math.sqrt(6 / Math.max(3, N + ND))) * thick;
    const c = Math.cos(a), sn = Math.sin(a);
    queue.push({ p: new THREE.Vector3(c * R0 * 0.2, R0 * 0.2, sn * R0 * 0.2), d: new THREE.Vector3(c * Math.cos(tilt), -Math.sin(tilt), sn * Math.cos(tilt)).normalize(), r: r0, depth: 0, s0: 0, sSoil: Lexp, par: -1, grace: 0, free: R0 * 0.8, deep: true });
  }
  let id = 0;
  while (queue.length && roots.length < 160) {
    const q = queue.shift(), me = id++;
    const pts = [q.p.clone()], rs = [q.r], nrm = [surfNormal(S, q.p.x, q.p.y, q.p.z)];
    let v = q.p.clone(), d = q.d.clone(), r = q.r, s = 0, sSoil = q.sSoil, hPrev = q.depth ? S.f(q.p.x, q.p.y, q.p.z) : Infinity;   // 子は親の深さから始める
    // 付け根のふくらみ（主根は幹との接続を rootFillet がなめらかにするので控えめ）
    const ramp = () => 1;
    // 根張りが高いほど、幹との接続部を太くする（ユーザーの提案。高く立ち上がる根が細い筋に見えないように）
    const sw0 = 0.8 + 0.6 * Math.max(0, rise - 0.6), swL = R0 * (1.8 + 0.5 * Math.max(0, rise - 0.6));   // 根元は太く（付け根で約1.8倍、幹の半径の1.8倍ほどの長さで細る）
    const swell = s => ramp(s) * (q.depth ? 1 + 0.5 * Math.exp(-s / Math.max(0.05, q.r * 3)) : 1 + (q.y0 ? sw0 : 0.5) * Math.exp(-s / swL));
    rs[0] = q.y0 ? Math.min(r * swell(0), R0 * 0.85) : r * swell(0);
    const wan = new THREE.Vector3(), sd = (p.seed * 131 + me * 17) % 9973;
    const Dr = Dmax * (0.45 + 0.75 * R()), Ddeep = Dmax * (1.4 + 1.2 * R());   // この根の地中の深さ / 下へ向かう根が届く深さ
    // 細り方：地表の部分はゆっくり（写真のように太いまま地中へ入る）、地中ではそれより早く
    const LtapA = Math.max(0.3, Lexp * (q.depth ? 1.5 : 3)), LtapU = Math.max(0.2, Lund * (q.depth ? 0.5 : 0.7));
    let nextBr = (0.6 + 0.8 * R()) * Math.max(0.6, Lexp * 0.5), nextSink = 0;
    for (let st = 0; st < 400; st++) {
      const ds = Math.min(0.3, Math.max(0.04, r * 1.4));
      const n = surfNormal(S, v.x, v.y, v.z);
      const soil = S.soil(v.x, v.y, v.z);
      const under = Math.max(0, sSoil - Lexp) / Math.max(0.1, Lund);   // 地中を進んだ割合
      // 向き：今の向き + 外向き + ゆらぎ + 下り坂 + ほかの根から離れる
      const out = new THREE.Vector3(v.x, 0, v.z); if (out.lengthSq() > 1e-6) out.normalize();
      const rnd = new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5);
      wan.multiplyScalar(0.9).addScaledVector(rnd, 0.1);
      const down = new THREE.Vector3(0, -1, 0).addScaledVector(n, n.y);
      const av = new THREE.Vector3();
      if (s > q.free) near(v, o => { if (skip(o, me, q.par, s, q.grace)) return;
        const dx = v.x - o.x, dz = v.z - o.z, dd = Math.hypot(dx, dz), lim = (r + o.r) * 2 + 0.1;
        if (dd < lim && dd > 1e-4) { av.x += dx / dd * (lim - dd) / lim; av.z += dz / dd * (lim - dd) / lim; } });
      const nd = q.deep ? d.clone().addScaledVector(out, 0.05).add(wan).addScaledVector(av, 0.35).add(new THREE.Vector3(0, -0.12, 0))   // 下へ向かう根：重力で下へ（垂直に近づく）
        : d.clone().addScaledVector(out, 0.12).add(wan).addScaledVector(down, 0.15 + 0.8 * (1 - soil)).addScaledVector(av, 0.35);
      // 根元の部分（幹の中から地表へ降りる所）は地表へ引き戻さず、まっすぐ降ろす
      const wSurf = q.deep ? 0 : THREE.MathUtils.smoothstep(s, q.free * 0.35, q.free);
      if (q.y0 && wSurf < 1) { // 根元から地表へ降りる所：高さに応じて傾きを決める（幹に沿って曲がりながら降りる）
        const t = THREE.MathUtils.clamp(S.f(v.x, v.y, v.z) / q.y0, 0, 1), th = 1.25 * Math.pow(t, 0.7);
        const fd = new THREE.Vector3(out.x * Math.cos(th), -Math.sin(th), out.z * Math.cos(th)).add(wan.clone().multiplyScalar(0.3));
        nd.lerp(fd.normalize().multiplyScalar(nd.length()), 1 - wSurf);
      }
      if (wSurf > 0) nd.addScaledVector(n, -nd.dot(n) * wSurf);
      d.copy(nd.normalize());
      v.addScaledVector(d, ds); s += ds;
      const sAll = q.s0 + s;
      sSoil += ds * soil;   // 土の上を進んだ長さ（岩の上では潜らない）
      // 根の中心の高さ（地表からの距離）。e = 1 で根の底が地表に接し、−1 で根の上が地表に並ぶ（見えなくなる）
      const hump = (q.depth ? 0.15 : 0.35) * vnoise1(sd, sAll / 0.6) * soil * (1 - Math.min(1, under * 3));   // ところどころ地表へ盛り上がる
      // 地表の長さ Lexp の間に、だんだん土へ潜っていく。終わりで急に潜る形（3乗）だと、それまで地面に無理に沿って這って見えた（ユーザーの指摘）
      const bury = Math.pow(Math.max(0, sSoil) / Math.max(0.05, Lexp), 1.5) * 1.9;
      const thin = 1 - THREE.MathUtils.smoothstep(r, rMin * 1.5, rMin * 5);   // 細くなった根は地中へ潜らせる（先端の閉じ口を見せない）
      const e = (-0.35 + 0.65 * lift + hump - bury - 2 * thin) * soil + (0.8 - thin) * (1 - soil);   // 岩の上では表面に乗る
      // 中心の高さの目標。地中では深さ Dmax まで。急に潜らないよう、1歩で下がる量を抑える（勾配 0.45 まで）
      // 地中の深さの目標：根ごとに違う深さ Dr へ向かい、その後もゆっくり深くなる。上下にうねる（同じ深さで平らに揃わないように）
      const und = Math.min(1, under * 2.5), wav = Dr * 0.3 * vnoise1(sd + 3, sAll / 1.3) * und;
      let h = soil > 0.5 ? Math.min(e * r, -Dr * und - Dmax * 0.5 * under + wav) : e * r;
      if (h < hPrev - 0.45 * ds) h = hPrev - 0.45 * ds;
      if (h > hPrev + 0.3 * ds && und > 0) h = hPrev + 0.3 * ds;
      if (wSurf > 0) for (let it = 0; it < 3; it++) {
        const fv = S.f(v.x, v.y, v.z), g = surfNormal(S, v.x, v.y, v.z);
        v.addScaledVector(g, -(fv - h) * wSurf);
      }
      // めり込みを防ぐ：ほかの根の中に入ったら押し出す。地表の近くでは上へ押して、根の上に乗り上げさせる
      // 主根は幹の中心近くから出る。幹の中にいる間は太さを「幹の半径 + 中心からの水平距離」までに抑え、切り口や尖った出だしを幹の外に見せない
      const rE = q.y0 ? Math.min(r * swell(s), R0 * 0.85 + Math.hypot(v.x, v.z)) : r * swell(s);
      if (s > q.free) for (let it = 0; it < 2; it++) near(v, o => { if (skip(o, me, q.par, s, q.grace)) return;
        let dx = v.x - o.x, dy = v.y - o.y, dz = v.z - o.z; const dd = Math.hypot(dx, dy, dz), lim = (rE * 1.15 + o.r * 1.15);
        if (dd >= lim) return;
        if (h > -rE * 1.5) dy = Math.max(dy, 0) + lim * 0.3;   // 地表の近く：上へ
        const l = Math.hypot(dx, dy, dz) || 1, push = Math.min(lim - dd, ds * 0.5);   // 1歩で動かす量を抑える（折れ曲がらないように。足りない分は次の歩で）
        v.x += dx / l * push; v.y += dy / l * push; v.z += dz / l * push; });
      hPrev = S.f(v.x, v.y, v.z);
      // 細くなる。地表の部分はゆっくり、地中ではやや早く
      r *= Math.exp(-ds / (under > 0 ? LtapU : LtapA));
      pts.push(v.clone()); rs.push(rE); nrm.push(surfNormal(S, v.x, v.y, v.z));
      addPt(v, rE, me, q.par, s);
      if (r < rMin || under >= 1 || v.y < -60 || (q.deep && S.f(v.x, v.y, v.z) < -Ddeep)) break;
      // 枝分かれ（2段まで）。地表では少なく、地中で増える
      // 沈下根：地中に入った横に這う根から、ほぼ真下へ伸びる根を出す（根の深い樹種ほど多い）
      if (!q.deep && under > 0 && q.depth < 2 && s > nextSink && r > rMin * 3 && S.f(v.x, v.y, v.z) < 0) {   // 地中に入ってから（幹を降りている間に出すと、細い棒が地面へ落ちて見えた）
        nextSink = s + (0.8 + 1.2 * R()) * Math.max(0.5, Lund * 0.25) / Math.max(0.2, (SP.rootDown ?? 0.5) * (p.rootDownMul ?? 1) * 2);
        const rc = r * (0.35 + 0.25 * R()), cd = new THREE.Vector3((R() - 0.5) * 0.3, -1, (R() - 0.5) * 0.3).addScaledVector(d, 0.2).normalize();
        queue.push({ p: v.clone(), d: cd, r: rc, depth: q.depth + 1, s0: sAll, sSoil: Lexp, par: me, grace: (r + rc) * 4, free: 0, deep: true });
      }
      // 横の枝は、地面の近く（または地中）まで降りてから出す。高い所で出すと、子が地面へまっすぐ落ちて細い棒のように見えた
      if (q.depth < 2 && s > nextBr && r > rMin * 3 && (wSurf >= 1 || (q.deep && s > q.free)) && (q.deep || S.f(v.x, v.y, v.z) < r * 1.2)) {
        nextBr = s + (0.6 + 0.8 * R()) * Math.max(0.6, Lexp * 0.5) * (under > 0 ? 0.5 : 1);
        const rc = r * (0.35 + 0.3 * R()), ang = (R() < 0.5 ? -1 : 1) * (0.35 + 0.4 * R());
        const cd = d.clone().applyAxisAngle(n, ang);
        // 子は親の中から出るので、出てすぐの間は親とのめり込みを数えない
        queue.push({ p: v.clone(), d: cd, r: rc, depth: q.depth + 1, s0: sAll, sSoil, par: me, grace: (r + rc) * 4, free: 0, deep: q.deep });
        r = Math.pow(Math.max(1e-9, Math.pow(r, 2.3) - Math.pow(rc, 2.3) * 0.5), 1 / 2.3);   // 分けた分だけ細く（半分ほど）
      }
    }
    if (pts.length >= 3) roots.push({ pts, rs, nrm, depth: q.depth, id: me, rise, y0: q.y0 || 0 });
  }
  return roots;
}

// 根の断面の縦・横の倍率（幹の近くの主根は縦に高い板根状、離れると上が平たく横に広い）
function rootSection(rt, along, R0){
  const kT = rt.depth === 0 ? Math.exp(-along / (R0 * (0.8 + 1.2 * rt.rise))) : 0;
  return [0.8 + (0.45 + 0.9 * Math.min(rt.rise, 1.2)) * kT, 1.2 - 0.3 * kT];   // 高く立ち上がる根でも、縦の伸ばしは控えめに（板のように尖らないように）
}

/* 幹と根の付け根をなめらかにつなぐ（幹のメッシュの根元を、根を包むように外へ広げる）。
   主根の付け根の部分（幹から 3.5×幹の半径まで）をカプセルの列とみなし、幹（円柱）との距離を smooth union で合わせる。
   幹の根元の各頂点で、幹の中心から外向きにその合わせた形の表面を探し、そこまで幹の表面を広げる。
   根の向き（外）へは、根の中に入ったまま抜けない。そのときは幹の半径 + 0.3×R0 で止める（根のチューブの中に隠れる）。
   根のチューブの付け根は幹の樹皮UVを混ぜているので、隠れた所との境で模様は切り替わらない。 */
function rootFillet(roots, R0, S){
  const segs = [];
  for (const rt of roots) {
    if (rt.depth) continue;
    let along = 0;
    for (let i = 0; i < rt.pts.length - 1 && along < R0 * 5; i++) {
      const a = rt.pts[i], b = rt.pts[i + 1], [sy, sx] = rootSection(rt, along, R0);
      segs.push({ a, b, ra: rt.rs[i], rb: rt.rs[i + 1], sy, sx, env: rootEnv(rt, R0) });
      along += a.distanceTo(b);
    }
  }
  if (!segs.length) return null;
  const rise = roots.length ? roots[0].rise : 1, k = R0 * (0.35 + 0.1 * Math.min(rise, 2)), tMaxAdd = R0 * 2, dt = R0 * 0.04;
  const smin = (a, b) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
  const dRoots = (x, y, z) => {
    let d = Infinity;
    for (const g of segs) {
      const ux = g.b.x - g.a.x, uy = g.b.y - g.a.y, uz = g.b.z - g.a.z, l2 = ux * ux + uy * uy + uz * uz || 1;
      const t = Math.min(1, Math.max(0, ((x - g.a.x) * ux + (y - g.a.y) * uy + (z - g.a.z) * uz) / l2));
      const qx = x - g.a.x - ux * t, qz = z - g.a.z - uz * t; let qy = y - g.a.y - uy * t;
      qy /= qy > 0 ? g.sy : 1;   // 上側は縦に高い断面
      const r = g.ra + (g.rb - g.ra) * t;
      let di = Math.hypot(qx / g.sx, qy, qz / g.sx) * Math.min(1, g.sx) - r;
      if (g.env && di < d) di = Math.max(di, S.f(x, y, z) - g.env(Math.hypot(x, z)));   // 根のチューブと同じく、板根の上の縁より上は根ではない
      d = Math.min(d, di);
    }
    return d;
  };
  return (c, nx, ny, nz, rr0) => {
    const F = t => smin(t - rr0, dRoots(c.x + nx * t, c.y + ny * t, c.z + nz * t));
    const tMax = rr0 + tMaxAdd;
    let lo = rr0, hi = -1;
    for (let t = rr0 + dt; t <= tMax; t += dt) {
      if (F(t) > 0) { hi = t; break; } lo = t;
    }
    // 根の中から抜けない向き：幹の表面のまま（根のチューブの中に隠れる）。根に入った所で止めると、隣の頂点との間の面が
    // 根の外へのこぎりの歯のように出た（ユーザーの指摘）。遠くで止めても尖って出た
    if (hi < 0) return rr0;
    for (let it = 0; it < 8; it++) { const m = (lo + hi) / 2; if (F(m) > 0) hi = m; else lo = m; }
    return (lo + hi) / 2;
  };
}

// 板根の上の縁で押し下げるか（試したが、太い根の上が平らな棚になったので使っていない）
const ROOT_ENV = false;
// 板根の上の縁の高さ（地表から、幹の中心からの水平距離 hd の関数）。幹の表面で Hb、離れると指数で下がる。主根だけ
function rootEnv(rt, R0){
  if (!rt.y0 || !ROOT_ENV) return null;
  const Hb = R0 * (0.3 + 0.9 * Math.min(rt.rise, 3)), Lb = R0 * (0.8 + 0.8 * Math.min(rt.rise, 3)), add = rt.rs[0] * 0.25;
  return hd => Hb * Math.exp(-Math.max(0, hd - R0 * 0.9) / Lb) + add;
}

// 根のチューブの各輪の断面（中心・向き・縦横の倍率・地面まで下ろす強さ）。チューブと根元の一体メッシュ（056）で同じものを使う
function rootRings(rt, R0, S){
  const { pts, rs, nrm } = rt, n = pts.length;
  const fC = pts.map(v => S.f(v.x, v.y, v.z));   // 根の中心の地表からの高さ
  const main = rt.depth === 0, Htop = rt.y0 ? Infinity : R0 * (0.5 + 1.0 * Math.min(rt.rise, 1));   // 主根は出だしを細くしてあるので、上側を切らない（切ると棚のような平らな面が出た）
  const G = { N: [], B: [], T: [], syU: new Float32Array(n), syD: new Float32Array(n), sx: new Float32Array(n), along: new Float32Array(n), wD: new Float32Array(n), jw: new Float32Array(n), fC };
  let along = 0;
  for (let i = 0; i < n; i++) {
    const tan = pts[Math.min(n - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize();
    // 断面の向き：N は地表の法線（上）に近い向き。根の断面を縦長にする（幹の近くの板根）ため
    const N = nrm[i].clone().addScaledVector(tan, -tan.dot(nrm[i])); if (N.lengthSq() < 1e-6) N.set(0, 1, 0); N.normalize();
    const B = new THREE.Vector3().crossVectors(tan, N);
    if (i) along += pts[i].distanceTo(pts[i - 1]);
    // 幹の近くの主根は縦に高い（板根状）。高さは rise で変わり、幹から離れると丸くなる
    // 幹から離れた所は、上が平たく横に広い断面（土に押されて広がる）
    const [sy, sx] = rootSection(rt, along, R0);
    // 縦に高い断面は、出だし（細く始まる所）では効かせない（細い根が縦に伸びて、幹から薄い板のように飛び出していた）
    // 根が急に降りている所（幹に沿う所）では、断面を縦に伸ばさない。そこでは「縦」が水平に近い向きになり、
    // 伸ばすと幹のまわりに棚や刃のような面が出た
    const flat = Math.pow(1 - Math.min(1, Math.abs(tan.y)), 2);
    const syE = rt.y0 ? 1 + (sy - 1) * THREE.MathUtils.smoothstep(along, 0, R0 * 1.2) * flat : sy;
    const wB = main && rt.y0 ? Math.exp(-along / (R0 * (2 + 1.5 * Math.min(rt.rise, 2)))) : 0;
    const rr = Math.max(1e-3, rs[i]);
    // 上側：根の上側の高さは「幹を上る高さ」までに抑える（付け根の縦長の断面が幹から尖って突き出さないように）
    // 下側：幹の近くで地面より上を通る主根は、断面の下側を地面まで伸ばす（板根。根の下にすき間を作らない。ユーザーの指摘）
    G.syU[i] = Math.max(0.8, Math.min(syE, (Htop - pts[i].y) / rr));
    G.syD[i] = Math.max(1, 1 + (fC[i] / rr + 0.2 - 1) * wB * flat);
    G.sx[i] = sx; G.along[i] = along; G.N.push(N); G.B.push(B); G.T.push(tan);
    // 地面より上を通る主根は、下を向いた面をまっすぐ下へ地面まで下ろす強さ
    G.wD[i] = main && rt.y0 && fC[i] > 0 ? 1 - THREE.MathUtils.smoothstep(along, R0 * 3, R0 * 6) : 0;
    // 幹の模様からの混ぜ具合（主根の付け根だけ。根元の一体メッシュがあるときは使わない）
    G.jw[i] = main ? 1 - THREE.MathUtils.smoothstep(along, R0 * 0.4, R0 * 1.6) : 0;
  }
  return G;
}

// 根のチューブを、枝メッシュの配列（A）へ足す。F0 は幹の根元の断面（樹皮の模様を幹から根へ続けるため）。
// 根元の一体メッシュ（056）を作るときは、主根・下へ向かう根の付け根（rt.cut の輪より前）はそちらで作り、チューブは rt.cut から始める
function appendRoots(T, p, FL, F0, A, sk, skinAt){
  const roots = FL && FL.roots ? FL.roots : growRoots(T, p, FL), S = rootSurface(p), R0 = T.rad[0];
  const c0 = new THREE.Vector3(T.px[0], T.py[0], T.pz[0]);
  let tris = 0;
  for (const rt of roots) {
    const { pts, rs, nrm } = rt;
    // 先端を閉じる
    const L = pts.length, dEnd = pts[L - 1].clone().sub(pts[L - 2]).normalize();
    pts.push(pts[L - 1].clone().addScaledVector(dEnd, rs[L - 1] * 2)); rs.push(0); nrm.push(nrm[L - 1]);
    rt.G = rootRings(rt, R0, S); rt.cut = 0;
    rt.seg = Math.min(rt.depth === 0 ? 28 : 16, Math.max(5, Math.round(2 * Math.PI * rs[0] / 0.05)));   // 主根は根元の一体メッシュの縁に合わせるので細かく
    rt.tileL = Math.min(BARK2.tile(BARK2_OF[p.species]), Math.max(0.1, rs[0] * 4)); rt.nU = Math.max(1, Math.round(2 * Math.PI * rs[0] / rt.tileL));
  }
  // 根元の一体メッシュ（056-root-base.js）
  const RB = FL && FL.tab ? buildRootBase(FL, roots, S, R0, p, A, sk, skinAt) : null;
  if (RB) tris += RB.tris;
  for (const rt of roots) {
    const { pts, rs } = rt, G = rt.G;
    const seg = rt.seg, tileL = rt.tileL, nU = rt.nU;
    const i0 = rt.cut || 0;
    const base = A.pos.length / 3, S1 = seg + 1;
    // 板根の上の縁の高さ（地表から）。幹の表面で Hb、離れると指数で下がる
    const env = rootEnv(rt, R0), envK = R0 * 0.15;
    const d0 = pts[1].clone().sub(pts[0]), thC = F0 ? Math.atan2(d0.dot(F0.B), d0.dot(F0.N)) : 0;
    let dropped = false;
    for (let i = i0; i < pts.length; i++) {
      const N = G.N[i], B = G.B[i], along = G.along[i], sx = G.sx[i], wD = G.wD[i];
      const jw = RB ? 0 : G.jw[i];
      for (let j = 0; j <= seg; j++) {
        const th = j / seg * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th);
        const rr = rs[i], syj = c >= 0 ? G.syU[i] : G.syD[i];
        let px = pts[i].x + (N.x * c * syj + B.x * sn * sx) * rr, py = pts[i].y + (N.y * c * syj + B.y * sn * sx) * rr, pz = pts[i].z + (N.z * c * syj + B.z * sn * sx) * rr;
        // 板根の上の縁：幹から離れるほど低くなる曲線（Henv）より上には出さない（なめらかに押し下げる）。使っていない（ROOT_ENV）
        if (env && c > -0.3) {
          const hd = Math.hypot(px, pz), He = env(hd), fv = S.f(px, py, pz);
          if (fv > He - envK) { const t = fv - He, nf = t >= envK ? He : fv - (t + envK) * (t + envK) / (4 * envK); px -= N.x * (fv - nf); py -= N.y * (fv - nf); pz -= N.z * (fv - nf); }
        }
        let nx = N.x * c / syj + B.x * sn / sx, ny = N.y * c / syj + B.y * sn / sx, nz = N.z * c / syj + B.z * sn / sx; const nl = Math.hypot(nx, ny, nz) || 1;
        // 地面より上を通る主根は、下を向いた面をまっすぐ下へ（世界の鉛直に）地面まで下ろす。根が幹の高い所から出て
        // 斜めに降りると、根の下と幹・地面の間に隙間ができ、横から透けた（ユーザーの指摘）。断面の「縦」の向きで伸ばすと
        // 急に降りる所で棚や刃が出たので、ここでは鉛直に下ろす。下を向いていない面（縦に降りる所の側面）は動かさない
        let uOff = 0;
        if (wD > 0 && ny < 0) {
          const wv = wD * THREE.MathUtils.smoothstep(-ny / nl, 0.05, 0.6), fv = S.f(px, py, pz);
          // 下ろした分だけ周の向きへ模様を送る（そのままだと縦に伸びた縞になった）。下の端（th＝π）へ向かう向き
          if (fv > -0.02) { const dy = (fv + 0.02) * wv; py -= dy; dropped = true; uOff = (th < Math.PI ? 1 : -1) * dy / (Math.PI * 2 * Math.max(1e-3, rr)); }
        }
        // 一体メッシュとの境の輪：一体メッシュの形の表面へ寄せて、すき間なくつなぐ
        if (RB && i === i0 && i0 > 0) { const q = RB.ring(rt, N.x * c * syj + B.x * sn * sx, N.y * c * syj + B.y * sn * sx, N.z * c * syj + B.z * sn * sx) || RB.snap(px, py, pz, G.T[i]); px = q[0]; py = q[1]; pz = q[2]; nx = q[3]; ny = q[4]; nz = q[5]; }
        if (RB && i0 > 0 && i === i0 + 1) { const q = RB.snap(px, py, pz, G.T[i]); px = (px + q[0]) / 2; py = (py + q[1]) / 2; pz = (pz + q[2]) / 2; }   // 次の輪も半分だけ寄せて、折れを和らげる
        A.pos.push(px, py, pz); A.nor.push(nx / nl, ny / nl, nz / nl);
        if (RB && i === i0 && i0 > 0) { const o = A.nor.length - 3; A.nor[o] = nx; A.nor[o + 1] = ny; A.nor[o + 2] = nz; }
        // 地面に接する所は土で暗く
        const fv = S.f(px, py, pz), cf = 0.62 + 0.38 * THREE.MathUtils.smoothstep(fv, 0, Math.max(0.03, rr * 0.8));
        A.col.push(cf, cf, cf);
        A.swa.push(0, 0, 0); A.swb.push(0, 0, 0);
        A.uvs.push((j / seg + uOff) * nU, along / tileL);
        if (jw > 0 && F0) { // 幹の樹皮UV：その点を幹の円柱へ写した位置
          const wx = px - c0.x, wy = py - c0.y, wz = pz - c0.z, h = wx * F0.T.x + wy * F0.T.y + wz * F0.T.z;
          const rx = wx - F0.T.x * h, ry = wy - F0.T.y * h, rz = wz - F0.T.z * h;
          let a = Math.atan2(rx * F0.B.x + ry * F0.B.y + rz * F0.B.z, rx * F0.N.x + ry * F0.N.y + rz * F0.N.z) - thC;
          a = thC + Math.atan2(Math.sin(a), Math.cos(a));
          A.uv2.push(a / (Math.PI * 2) * F0.nU, (F0.v + h) / F0.tile, jw);
        } else A.uv2.push(0, 0, 0);
        A.skI.push(sk[0], sk[1], 0, 0); A.skW.push(1 - sk[2], sk[2], 0, 0);
      }
    }
    const nr = pts.length - i0;
    if (env || dropped) { // 押し下げた所・下ろした所があるので、法線を隣の頂点から求め直す（一体メッシュとの境の輪はそのまま）
      const P3 = (i, j) => { const o = (base + i * S1 + j) * 3; return new THREE.Vector3(A.pos[o], A.pos[o + 1], A.pos[o + 2]); };
      for (let i = (RB && i0 > 0 ? 1 : 0); i < nr; i++) for (let j = 0; j <= seg; j++) {
        const jp = j === seg ? 1 : j + 1, jm = j === 0 ? seg - 1 : j - 1;
        const n = P3(i, jp).sub(P3(i, jm)).cross(P3(Math.min(nr - 1, i + 1), j).sub(P3(Math.max(0, i - 1), j))).normalize();
        if (n.dot(P3(i, j).sub(pts[i + i0])) < 0) n.negate();
        if (n.lengthSq() > 0.5) { const o = (base + i * S1 + j) * 3; A.nor[o] = n.x; A.nor[o + 1] = n.y; A.nor[o + 2] = n.z; }
      }
    }
    for (let i = 0; i < nr - 1; i++) for (let j = 0; j < seg; j++) {
      const a = base + i * S1 + j, b = a + 1, c = a + S1, d = b + S1;
      A.idx.push(a, b, c, b, d, c); tris += 2;
    }
  }
  T.rootInfo = { n: roots.length, tris };
}
