/* ---------- カードに写す、細かい小枝 ----------
   葉のカード（113）の画像を撮るときだけに使う。画像にすれば面の数は描く重さに効かないので、花びらの反り、雄しべの1本ずつ、がく片、葉の歯と反り、葉柄までを面で作る。
   画面やFBXの、ポリゴンの葉と花には使わない。葉と花の位置・向き、貼る画像は 110 と同じ */
const fineSprigs = (() => {
  // 花の寸法はソメイヨシノの実寸（mm）で、1 が花の半径（20mm）
  const WHITE = [1, 1, 1], MM = 1 / 20, ANTHER = [2.5 / 3, .97], FILAMENT = petalUV(.5, .45);
  const between = (x, xs, ys) => { let i = 1; while (i < xs.length - 1 && x > xs[i]) i++; const t = Math.min(1, Math.max(0, (x - xs[i-1]) / (xs[i] - xs[i-1]))); return ys[i-1] + (ys[i] - ys[i-1]) * t; };
  // 縦 rows × 横 cols の点の網を、なめらかな法線の面にする。ring なら横の両端をつなぐ
  function sheet(S, m, P, rows, cols, uvs, ring = false){
    const at = P.map(p => p.clone().applyMatrix4(m)), nor = at.map(() => V3()), tris = [], e = V3(), f = V3();
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < (ring ? cols : cols - 1); j++) {
      const k = (j + 1) % cols, a = i * cols + j, b = i * cols + k, c = a + cols, d = b + cols;
      tris.push([a, c, b], [b, c, d]);
    }
    for (const t of tris) { const n = e.subVectors(at[t[1]], at[t[0]]).cross(f.subVectors(at[t[2]], at[t[0]])); for (const i of t) nor[i].add(n); }
    for (const n of nor) n.normalize();
    for (const t of tris) S.tri(...t.map(i => at[i]), ...t.map(i => uvs[i]), t.map(i => nor[i]));
  }
  const same = uv => new Proxy([], { get: () => uv });
  // 点の列に沿う管
  function tube(S, m, points, radii, sides, uv){
    const P = [], x = V3(), z = V3(), d = V3();
    points.forEach((p, i) => {
      d.subVectors(points[Math.min(points.length - 1, i + 1)], points[Math.max(0, i - 1)]).normalize();
      if (!i) x.crossVectors(d, Math.abs(d.y) < .9 ? V3(0, 1, 0) : V3(1, 0, 0)); else x.addScaledVector(d, -x.dot(d));
      x.normalize(); z.crossVectors(d, x);
      for (let j = 0; j < sides; j++) { const a = -2 * Math.PI * j / sides; P.push(p.clone().addScaledVector(x, Math.cos(a) * radii[i]).addScaledVector(z, Math.sin(a) * radii[i])); }
    });
    sheet(S, m, P, points.length, sides, same(uv), true);
  }
  // 花びら1枚。rise：根元と先の立ち上がり（度）。先は少し反り返り、片側が隣の花びらに重なる
  function petal(S, m, R, az, long, wide, rise, curl, cup, skew){
    const rows = 12, cols = 13, P = [], uv = [], turn = Math.PI / 180, wave = [R() * 6.3, R() * 6.3], steps = 60, X = [0], Y = [0];
    const phi = s => turn * (rise[0] + (rise[1] - rise[0]) * s ** .65 - curl * Math.max(0, (s - .72) / .28) ** 2);
    for (let i = 0; i < steps; i++) { const a = phi((i + .5) / steps); X.push(X[i] + Math.cos(a) / steps); Y.push(Y[i] + Math.sin(a) / steps); }
    const along = (A, s) => { const i = Math.min(steps - 1, Math.floor(s * steps)); return A[i] + (A[i+1] - A[i]) * (s * steps - i); };
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const u = (i / (rows - 1)) ** .92, v = 2 * j / (cols - 1) - 1, w = between(u, [0, .06, .18, .35, .55, .72, .86, 1], [.17, .24, .46, .76, .97, 1, .89, .54]);
      const end = 1 - .135 * Math.exp(-((v / .17) ** 2)) - .13 * Math.abs(v) ** 3.2, s = u * (1 - (1 - end) * u ** 3), a = phi(s);
      const lift = wide * (cup * v * v * w * w * .5 * (1 - .3 * u) + (.028 * Math.sin(v * 5.5 + wave[0] + u * 3) + .018 * Math.sin(v * 9 + wave[1])) * u ** 2.5 + skew * v * .5 * w - .012 * Math.exp(-((v / .12) ** 2)) * u);
      const r = 1.7 + along(X, s) * long - Math.sin(a) * lift, y = along(Y, s) * long + Math.cos(a) * lift, side = v * w * wide / 2;
      P.push(V3(r * Math.cos(az) - side * Math.sin(az), y, r * Math.sin(az) + side * Math.cos(az)).multiplyScalar(MM));
      uv.push(petalUV(.5 + .48 * v * w, .055 + .92 * s));
    }
    sheet(S, m, P, rows, cols, uv);
  }
  function flower(S, m, R, half){
    const warm = R(); S.tint = half ? [1, .74 + .08 * warm, .82 + .06 * warm] : [1, .93 + .07 * warm, .95 + .05 * warm];   // 開きかけは赤みが強い
    const tilt = half ? 66 + 12 * R() : 20 + 22 * R();
    for (let k = 0; k < 5; k++) {
      const az = 2 * Math.PI * k / 5 + .09 * (R() - .5);
      if (half) petal(S, m, R, az, 16 + R(), 15, [80, tilt + 10 * (R() - .5)], -22, .42, .20);
      else petal(S, m, R, az, 18 + 1.4 * R(), 15.6 + 1.2 * R(), [53 + 10 * R(), tilt - 14 + 14 * (R() - .5)], 10 + 32 * R(), .09 + .08 * R(), .13);
    }
    // がくの筒と、がく片。色見本の赤を、緑みの混じる赤茶へ寄せる
    S.tint = [.95, 1.7, 1.5];
    tube(S, m, [-6.3, -5.9, -5.2, -4.1, -2.7, -1.3, -.3, .3].map(y => V3(0, y * MM, 0)), [.55, .85, 1.45, 1.95, 1.85, 1.65, 1.85, 2.2].map(r => r * MM), 9, CALYX_UV);
    S.tint = [1.1, 2.3, 1.8];
    for (let k = 0; k < 5; k++) {
      const az = 2 * Math.PI * (k + .5) / 5, P = []; let r = 2.1, y = 0;
      for (let i = 0; i < 6; i++) {
        const u = i / 5, w = 2.35 * between(u, [0, .25, .6, 1], [.85, 1, .62, .04]), a = (half ? 22 : 2) * Math.PI / 180 - .66 * u ** 1.5;
        for (const s of [-1, 0, 1]) P.push(V3(r * Math.cos(az) - s * w / 2 * Math.sin(az), y - (s ? 0 : .25), r * Math.sin(az) + s * w / 2 * Math.cos(az)).multiplyScalar(MM));
        r += Math.cos(a) * 1.24; y += Math.sin(a) * 1.24;
      }
      sheet(S, m, P, 6, 3, same(CALYX_UV));
    }
    // 雄しべ。白い糸の先に、黄色い葯が付く
    S.tint = WHITE;
    const many = half ? 24 : 32, open = half ? 20 : 34 + 22 * R(), size = half ? 8.5 : 11.5;
    for (let i = 0; i < many; i++) {
      const az = i * 2.39996 + .4 * (R() - .5), q = (i + .5) / many, long = size * (.55 + .5 * q ** .6 + .14 * (R() - .5)), a = (6 + open * (.25 + .75 * q) + 10 * (R() - .5)) * Math.PI / 180, r0 = .5 + 1.4 * Math.sqrt(q);
      const P = [0, .33, .67, 1].map(u => { const b = a * (1.25 - .45 * u), r = r0 + Math.sin(b) * u * long; return V3(r * Math.cos(az), -.7 + Math.cos(b) * u * long, r * Math.sin(az)).multiplyScalar(MM); });
      tube(S, m, P, [.2, .18, .16, .13].map(r => r * MM), 3, FILAMENT);
      const c = P[3], d = .72 * MM, o = [[1, .3, 0], [0, .3, 1], [-1, .3, 0], [0, .3, -1]].map(([x, y, z]) => c.clone().add(V3(x * d * .8, y * d, z * d * .8)).applyMatrix4(m)), top = c.clone().add(V3(0, 1.3 * d, 0)).applyMatrix4(m), low = c.clone().add(V3(0, -.8 * d, 0)).applyMatrix4(m);
      o.forEach((p, k) => { const n = o[(k + 1) % 4]; S.tri(p, top, n, ANTHER, ANTHER, ANTHER); S.tri(n, low, p, ANTHER, ANTHER, ANTHER); });
    }
  }
  // 三角形の入れ物。色見本や画像に掛ける色（tint）も、頂点の色として持たせる
  function tinted(){
    const soup = triSoup(), tints = [];
    return { tint: WHITE, tri(...a){ soup.tri(...a); tints.push(...this.tint, ...this.tint, ...this.tint); },
      geometry(){ const g = soup.geometry(); g.setAttribute('color', new THREE.Float32BufferAttribute(tints, 3)); return g; } };
  }
  // 花の小枝1本。引数は 110 の cherryBlossoms が決めた、軸・花・短枝・つぼみの位置
  function blossoms({ path, units, info, spurs, buds }){
    const S = tinted(), R = rng(1604), still = new THREE.Matrix4(), curve = new THREE.CatmullRomCurve3(path).getPoints(10);
    tube(S, still, curve, curve.map((_, i) => .02 - .0008 * i), 8, TWIG_UV);
    for (const [a, b] of spurs) tube(S, still, [a, a.clone().lerp(b, .5), b, b.clone().lerp(a, -.12)], [.019, .017, .022, .008], 7, TWIG_UV);
    for (const m of units) {
      const { foot, half } = info.get(m), x = V3(), y = V3(), z = V3(), base = V3().setFromMatrixPosition(m); m.extractBasis(x, y, z);
      const size = y.length() / (half ? 1.7 : 1); for (const v of [x, y, z]) v.normalize();
      flower(S, new THREE.Matrix4().makeBasis(x.multiplyScalar(size), y.clone().multiplyScalar(size), z.multiplyScalar(size)).setPosition(base), R, half);
      // 花柄。付け根から伸び、がくの下へ正面から入る
      const end = base.clone().addScaledVector(y, -6.2 * MM * size), long = foot.distanceTo(end), out = end.clone().sub(foot).normalize();
      const line = new THREE.CubicBezierCurve3(foot, foot.clone().addScaledVector(out, long * .36), end.clone().addScaledVector(y, -long * .34), end).getPoints(6);
      tube(S, still, line, line.map(() => .0055), 5, STEM_UV);
    }
    for (const [a, b, d] of buds) {
      tube(S, still, [a, a.clone().lerp(b, .5), b], [.0055, .005, .006], 5, STEM_UV);
      tube(S, still, [0, .1, .25, .4, .46].map(t => b.clone().addScaledVector(d, .1 * t)), [.006, .013, .019, .018, .02], 7, CALYX_UV);
      tube(S, still, [.4, .6, .9, 1.2, 1.45, 1.6].map(t => b.clone().addScaledVector(d, .1 * t)), [.018, .032, .04, .036, .02, .002], 9, BUD_UV);
    }
    return S.geometry();
  }
  /* 葉1枚。長さ1、葉身の付け根が原点。half：半幅、peak：いちばん広い所、teeth：片側の歯の数、notch：歯の深さ、point：先の細くなり始める長さ */
  function leaf(S, m, R, { half, peak, teeth, notch, point }, petiole){
    const cols = [-1, -.72, -.4, -.1, 0, .1, .4, .72, 1], rows = teeth * 3 + 1, wide = half * (.93 + .14 * R()), power = Math.log(.5) / Math.log(peak + .04 * (R() - .5));
    const arch = .08 + .16 * R(), fold = .14 + .14 * R(), twist = .5 * (R() - .5), side = .08 * (R() - .5), wave = R() * 6.3, P = [], uv = [];
    for (let i = 0; i < rows; i++) for (const q of cols) {
      const u = i / (rows - 1), out = Math.abs(q), w = wide * Math.sin(Math.PI * u ** power) ** .72 * Math.min(1, (1 - u) / point) ** .6;
      // 歯は前を向き、上側が短く切れ込む。先と付け根では浅い
      const tooth = out < 1 ? 0 : notch * [-.5, .35, 1][i % 3] * Math.min(1, w / wide * 1.3), x = q * w + Math.sign(q) * tooth, y = u + (out < 1 ? 0 : notch * [-.2, .3, .9][i % 3] * (u > 0 && u < 1));
      const z = -arch * y * y + Math.abs(x) * fold + .012 * Math.sin(u * 13 + Math.sign(q) * 1.3 + wave) * out, a = twist * y;
      P.push(V3(x * Math.cos(a) - z * Math.sin(a) * .3 + side * y * y, y, z * Math.cos(a) + x * Math.sin(a)));
      uv.push([Math.min(1, Math.max(0, .5 + x / wide * .42)), Math.min(1, y)]);
    }
    const old = R(); S.tint = [.94 + .12 * old, .95 + .10 * old, .92 + .12 * R()];
    sheet(S, m, P, rows, cols.length, uv);
    S.tint = [1, .82, .75];
    tube(S, m, [V3(0, -petiole, .006), V3(0, -petiole * .45, 0), V3(0, .03, -.004)], [.011, .009, .008], 5, [.5, 0]);
  }
  // 葉の小枝1本。引数は 110 の leafSprigGeo が決めた、軸（0〜1の位置を渡すと点を返す）と葉の数、葉の位置
  function leaves({ shoots, units, petiole, shape, seed }){
    const S = tinted(), R = rng(seed), still = new THREE.Matrix4();
    S.tint = [1, .55, .62];   // 枝。葉の緑を掛けたときに、茶色へ寄る色
    shoots.forEach(({ at, n }, k) => {
      const N = n * 4, line = Array.from({ length: N + 1 }, (_, i) => at(i / N * .96));
      tube(S, still, line, line.map((_, i) => (k ? .017 : .021) * (1 - .55 * i / N) * (i && i % 4 === 0 ? 1.35 : 1)), 6, [.5, 0]);   // 葉の付く節は少し太い
    });
    for (const m of units) leaf(S, m, R, shape, petiole);
    return S.geometry();
  }
  // モミジの小枝1本。引数は 110 の mapleSprigGeo が決めた、枝（始め・終わり・太さ）と葉の位置。葉の形は 110 の細かい葉を使い、裂片ごとに反らせて葉柄を付ける
  function maple({ stems, units, info }){
    const S = tinted(), R = rng(711), still = new THREE.Matrix4(), bend = ([x, y, z], wave) => V3(x, y, z - .15 * (x * x + y * y) + .02 * Math.sin(7 * x + wave) * Math.sin(6 * y + wave));
    S.tint = [1, .8, .8];
    for (const [a, b, r] of stems) tube(S, still, [0, .25, .5, .75, 1].map(t => a.clone().lerp(b, t)), [1.3, 1.15, 1, .9, .75].map(k => k * r), 6, MAPLE_STEM_UV);
    for (const m of units) {
      const f = info.get(m), wave = R() * 6.3, old = R(), base = V3().setFromMatrixPosition(m);
      S.tint = [.94 + .12 * old, .95 + .10 * old, .93 + .12 * R()];
      for (const t of f.leaf[0]) S.tri(...t.map(p => bend(p, wave).applyMatrix4(m)), ...t.map(([x, y]) => mapleUV(x, y, f.tile)));
      S.tint = WHITE;
      tube(S, still, [f.foot, f.foot.clone().lerp(base, .5), base], [.012, .009, .009], 5, MAPLE_STEM_UV);
    }
    return S.geometry();
  }
  return { blossoms, leaves, maple };
})();
