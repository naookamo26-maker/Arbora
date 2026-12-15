const barkMat = jointPatch(windPatch(new THREE.MeshStandardMaterial({ color: P.barkColor, roughness: 0.9, vertexColors: true }), false));
const leafMat = windPatch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, side: THREE.DoubleSide }), true, true);
// 樹皮と葉のテクスチャ：樹種の標準グラフ、または Tessera から貼り付けたグラフで生成する
const MAT = { custom: { bark: null, leaf: null }, key: '' };
/* ---------- 樹皮テクスチャ（樹種ごとの専用生成） ----------
   実物の樹皮の特徴（割れ目の向きと大きさ、剥がれ方、皮目、地衣類など）を樹種ごとに組み立てる。
   1枚は実寸で約 tile m 四方。横（u）が幹の周方向、縦（v）が幹の長さ方向。継ぎ目なく繰り返す。
   高さ・色・ラフネスを作り、法線とAOは高さから求める。 */
function BARK2_FACTORY(){
  const fr = x => x - Math.floor(x), cl = x => x < 0 ? 0 : x > 1 ? 1 : x;
  const ss = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;
  function hash(x, y, s){ let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return h >>> 0; }
  const rnd = (x, y, s) => hash(x, y, s) / 4294967296;
  // 周期つきのグラディエントノイズ（-1〜1 くらい）
  const GX = new Float32Array(1024), GY = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { GX[i] = Math.cos(i / 1024 * 6.2831853); GY[i] = Math.sin(i / 1024 * 6.2831853); }
  function pn(x, y, P, Q, s){
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    let X0 = xi % P; if (X0 < 0) X0 += P; let Y0 = yi % Q; if (Y0 < 0) Y0 += Q;
    const X1 = X0 + 1 === P ? 0 : X0 + 1, Y1 = Y0 + 1 === Q ? 0 : Y0 + 1;
    let h = hash(X0, Y0, s) & 1023; const a = GX[h] * fx + GY[h] * fy;
    h = hash(X1, Y0, s) & 1023; const b = GX[h] * (fx - 1) + GY[h] * fy;
    h = hash(X0, Y1, s) & 1023; const c = GX[h] * fx + GY[h] * (fy - 1);
    h = hash(X1, Y1, s) & 1023; const d = GX[h] * (fx - 1) + GY[h] * (fy - 1);
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 1.4;
  }
  // fbm：fx, fy は u, v 方向の基本周波数（整数で継ぎ目なし）
  function fbm(u, v, fx, fy, oct, s, g = 0.5){
    let a = 1, t = 0, n = 0;
    for (let o = 0; o < oct; o++) { t += a * pn(u * fx, v * fy, fx, fy, s + o * 31); n += a; a *= g; fx *= 2; fy *= 2; }
    return t / n;
  }
  // 周期つきのボロノイ：F1, F2（セル単位の距離）とセルの乱数 id
  const W = { f1: 0, f2: 0, id: 0, cx: 0, cy: 0 };
  function wor(u, v, nx, ny, s, jit = 0.9){
    const x = u * nx, y = v * ny, xi = Math.floor(x), yi = Math.floor(y);
    let f1 = 9, f2 = 9, id = 0, cx = 0, cy = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const X = xi + i, Y = yi + j, Xw = ((X % nx) + nx) % nx, Yw = ((Y % ny) + ny) % ny;
      const px = X + 0.5 + (rnd(Xw, Yw, s) - 0.5) * jit, py = Y + 0.5 + (rnd(Xw, Yw, s + 7) - 0.5) * jit;
      const ex = px - x, ey = py - y, d = Math.sqrt(ex * ex + ey * ey);
      if (d < f1) { f2 = f1; f1 = d; id = rnd(Xw, Yw, s + 13); cx = px; cy = py; } else if (d < f2) f2 = d;
    }
    W.f1 = f1; W.f2 = f2; W.id = id; W.cx = cx; W.cy = cy; return W;
  }
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const lerp3 = (o, a, b, t) => { o[0] = mix(a[0], b[0], t); o[1] = mix(a[1], b[1], t); o[2] = mix(a[2], b[2], t); return o; };

  // 樹種ごとの1画素：(u, v) → 高さ h(0〜1)、色 c[3]、ラフネス r
  const SP = {
    // ケヤキ：灰色〜灰褐色のなめらかな地肌に、小さく盛り上がった橙褐色の皮目（横に少し長い点）が一面に散る。
    //         ところどころ薄い横じわと、緑がかった灰色の地衣類のくすみ（参考写真に合わせた）
    keyaki: { tile: 0.35, ns: 2.4, f(u, v, o){
      const m = fbm(u, v, 5, 5, 5, 3), fine = fbm(u, v, 60, 60, 3, 5);
      // 皮目：細かいボロノイの点。横に1.6倍ほど長い楕円で、大きさと出方にむらをつける
      const w = wor(u, v, 24, 40, 21, 0.9);
      const dx = (w.cx - u * 24) / 24 * 40 / 2.4, dy = w.cy - v * 40;
      const dens = ss(-0.3, 0.3, fbm(u, v, 4, 6, 3, 77));                       // 皮目の多い所・少ない所
      const size = 0.2 + 0.18 * w.id;
      const dot = (1 - ss(size * 0.6, size, Math.sqrt(dx * dx + dy * dy))) * (w.id < 0.35 + 0.55 * dens ? 1 : 0);
      const ring = (1 - ss(0.0, 0.04, Math.abs(fbm(u + 0.02 * m, v, 1, 10, 2, 12)))) * ss(0.0, 0.4, fbm(u, v, 3, 2, 2, 14));  // 薄い横じわ
      const moss = ss(0.1, 0.45, fbm(u, v, 6, 6, 4, 31)) * ss(0.2, 0.6, fbm(u, v, 30, 30, 2, 33) + 0.4);
      lerp3(o.c, hex('#6a675f'), hex('#9b988e'), cl(0.5 + 0.7 * m + 0.15 * fine));
      lerp3(o.c, o.c, hex('#76766a'), moss * 0.45);
      lerp3(o.c, o.c, hex('#5a574f'), ring * 0.25);
      lerp3(o.c, o.c, w.id < 0.5 ? hex('#b08a5e') : hex('#9a7550'), dot * 0.95);
      o.h = 0.5 + 0.04 * m + 0.015 * fine + 0.1 * dot - 0.03 * ring + 0.02 * moss;
      o.r = 0.75 + 0.1 * dot;
    } },
    // サクラ（ソメイヨシノ）：銀灰色〜灰紫色でつやのある地肌に、茶色くざらついた横長の皮目が横一列ずつ並ぶ。
    //         皮目は盛り上がり、ふちが暗い（参考写真に合わせた）
    sakura: { tile: 0.4, ns: 2.2, f(u, v, o){
      const m = fbm(u, v, 3, 5, 4, 41), fine = fbm(u, v, 50, 50, 2, 6);
      // 皮目：横に長い楕円（長さ 1.5〜5cm、高さ 3〜5mm）。行ごとに少しずらして並べる
      const w = wor(u + 0.008 * fbm(u, v, 6, 40, 2, 3), v, 7, 40, 51, 0.6);
      const L = 3 + 3.5 * w.id;                                               // 横の伸び
      const dx = (w.cx - u * 7) / 7 * 40 / L, dy = w.cy - v * 40;
      const r = Math.sqrt(dx * dx + dy * dy) + 0.12 * fbm(u, v, 60, 30, 2, 9);
      const show = w.id < 0.5 + 0.25 * ss(-0.3, 0.3, fbm(u, v, 3, 4, 2, 88)) ? 1 : 0;
      const len = (1 - ss(0.22, 0.3, r)) * show, lrim = (ss(0.16, 0.24, r) - ss(0.24, 0.32, r)) * show;
      const rough = fbm(u, v, 160, 120, 2, 71);                                  // 皮目の中のざらつき
      lerp3(o.c, hex('#87807d'), hex('#c2bcb8'), cl(0.5 + 0.8 * m + 0.1 * fine)); // 銀灰色の地肌
      lerp3(o.c, o.c, hex('#8a7470'), ss(0.0, 0.5, fbm(u, v, 2, 3, 3, 15)) * 0.35); // 少し紫がかる
      lerp3(o.c, o.c, hex('#3a2a20'), lrim * 0.7);
      lerp3(o.c, o.c, rough > 0 ? hex('#7a5638') : hex('#5a3e2a'), len * 0.95);
      o.h = 0.5 + 0.03 * m + len * (0.1 + 0.05 * rough) - lrim * 0.02;
      o.r = 0.32 + 0.6 * len;
    } },
    // シラカバ：白い粉をふいた皮。細く横に長い黒い皮目、紙のように横へ剥がれる部分、黒くざらついた菱形の傷
    shirakaba: { tile: 0.55, ns: 1.8, f(u, v, o){
      const m = fbm(u, v, 5, 5, 4, 3);
      const len = ss(0.4, 0.5, fbm(u, v, 6, 90, 2, 8, 0.4)) * ss(0.0, 0.3, fbm(u, v, 14, 6, 2, 9) + 0.35);
      const dark = ss(0.3, 0.4, fbm(u + 0.05 * fbm(u, v, 6, 6, 2, 4), v, 3, 5, 4, 15));
      const crack = dark * (1 - ss(0.0, 0.25, Math.abs(fbm(u, v, 10, 3, 3, 33))));
      const peel = ss(0.32, 0.38, fbm(u, v, 3, 14, 3, 27)) * (1 - dark);
      lerp3(o.c, hex('#d9d3c8'), hex('#f2efe8'), cl(0.5 + 0.8 * m));
      lerp3(o.c, o.c, hex('#dcc2ad'), peel * 0.3);
      lerp3(o.c, o.c, hex('#3a332e'), len * 0.9);
      lerp3(o.c, o.c, hex('#26211e'), dark * 0.92);
      lerp3(o.c, o.c, hex('#0f0d0c'), crack * 0.8);
      o.h = 0.6 + 0.03 * m - 0.06 * len + peel * 0.05 - dark * 0.08 - crack * 0.15 + dark * 0.06 * fbm(u, v, 30, 30, 3, 44);
      o.r = 0.75 + 0.2 * dark;
    } },
    // ナラ（コナラ）：灰褐色。縦に不規則な深い割れ目が網目状に走り、間の稜は平たくざらつく
    nara: { tile: 0.5, ns: 3, f(u, v, o){
      const wu = u + 0.05 * fbm(u, v, 3, 2, 3, 2), wv = v + 0.08 * fbm(u, v, 2, 3, 3, 4);
      const w = wor(wu, wv, 16, 3, 5, 1.0), e = w.f2 - w.f1;
      const ridge = ss(0.03, 0.3, e + 0.08 * fbm(u, v, 30, 10, 3, 66)), m = fbm(u, v, 20, 8, 4, 9), fine = fbm(u, v, 60, 30, 2, 12);
      lerp3(o.c, hex('#342c26'), hex('#8a8277'), ridge);
      lerp3(o.c, o.c, hex('#a69f94'), ridge * cl(0.4 + m * 0.8) * 0.5);
      o.h = 0.2 + 0.6 * Math.sqrt(ridge) + 0.06 * m + 0.03 * fine;
      o.r = 0.9;
    } },
    // カエデ（イロハモミジ）：灰褐色でなめらか。縦に薄い白っぽい筋と、浅い縦じわ
    kaede: { tile: 0.4, ns: 1.4, f(u, v, o){
      const m = fbm(u, v, 4, 4, 4, 7), st = fbm(u, v, 30, 3, 3, 9), str = ss(0.25, 0.6, st);
      const wr = Math.abs(fbm(u + 0.03 * m, v, 14, 2, 3, 21));
      lerp3(o.c, hex('#6e6961'), hex('#9a948a'), cl(0.5 + 0.8 * m));
      lerp3(o.c, o.c, hex('#a29b8e'), str * 0.45);
      lerp3(o.c, o.c, hex('#3c3833'), (1 - ss(0.0, 0.08, wr)) * 0.5);
      o.h = 0.55 + 0.05 * m + 0.04 * str - 0.08 * (1 - ss(0.0, 0.08, wr));
      o.r = 0.7;
    } },
    // ブナ：明るい灰色のなめらかな皮に、白・薄緑・暗灰色の地衣類がまだらにつく
    buna: { tile: 0.5, ns: 1.0, f(u, v, o){
      const m = fbm(u, v, 3, 3, 4, 2);
      const l1 = ss(0.12, 0.2, fbm(u, v, 5, 5, 5, 11)), l2 = ss(0.2, 0.28, fbm(u, v, 7, 7, 5, 23)), l3 = ss(0.35, 0.42, fbm(u, v, 9, 9, 4, 37));
      const dots = ss(0.6, 0.7, fbm(u, v, 40, 40, 2, 51));
      lerp3(o.c, hex('#7f7f7a'), hex('#a5a49e'), cl(0.5 + 0.8 * m));
      lerp3(o.c, o.c, hex('#c9c9be'), l1 * 0.75);
      lerp3(o.c, o.c, hex('#9aa58a'), l2 * 0.6);
      lerp3(o.c, o.c, hex('#4d4e4a'), l3 * 0.7);
      lerp3(o.c, o.c, hex('#3a3a36'), dots * 0.5);
      o.h = 0.5 + 0.02 * m + 0.015 * (l1 + l2) + 0.01 * fbm(u, v, 8, 60, 2, 3);
      o.r = 0.65 + 0.2 * (l1 + l2);
    } },
    // マツ：縦長で不ぞろいな厚い板が、幅の不ぞろいな深く暗い割れ目で区切られる。板の表面は薄い層が何枚も重なって
    //       ぎざぎざに剥がれ、表は白っぽい灰色〜灰褐色、剥がれ跡に赤褐色がのぞく（参考写真に合わせた）
    matsu: { tile: 0.45, ns: 4, f(u, v, o){
      const wu = u + 0.06 * fbm(u, v, 5, 3, 3, 2), wv = v + 0.1 * fbm(u, v, 3, 5, 3, 5);
      const w = wor(wu, wv, 6, 3, 9, 1.0), e = w.f2 - w.f1, id = w.id;
      const jag = 0.08 * fbm(u, v, 36, 26, 4, 71, 0.6);                          // 板のふちをぎざぎざにする
      const gap = 0.06 + 0.1 * (0.5 + 0.5 * fbm(u, v, 4, 6, 2, 3));              // 割れ目の幅は場所で変わる
      const plate = ss(gap, gap + 0.14, e + jag);
      // 板の中にも小さな割れ（小板に分かれる）
      const w2 = wor(wu + 0.02 * fbm(u, v, 20, 20, 2, 8), wv, 14, 9, 31, 1.0), e2 = w2.f2 - w2.f1;
      const sub2 = ss(0.0, 0.1, e2 + 0.5 * jag), id2 = w2.id;
      const m = fbm(u, v, 14, 10, 4, 7), fine = fbm(u, v, 80, 60, 3, 13, 0.6);
      const lf = (0.5 + 0.5 * fbm(u, v, 12, 8, 4, 19)) * 3 + id2 * 2.5;          // 重なった薄い層の段
      const layer = fr(lf), lvl = Math.floor(lf);
      const edgeL = 1 - ss(0.0, 0.12, layer);
      const red = plate * sub2 * ss(0.1, 0.4, fbm(u, v, 5, 4, 3, 29) + 0.15 * id2) * 0.6;
      const pale = cl(0.5 + 0.8 * m + 0.25 * fine + 0.2 * (id2 - 0.5));
      lerp3(o.c, hex('#5f544c'), hex('#d2cbc2'), pale);                          // 板の表：灰褐色〜白っぽい灰色
      lerp3(o.c, o.c, hex('#a88d72'), ss(0.1, 0.6, fbm(u, v, 6, 5, 3, 41)) * 0.5);   // ところどころ黄褐色
      lerp3(o.c, o.c, hex('#a3604c'), red);                                      // 剥がれ跡の赤褐色
      lerp3(o.c, o.c, hex('#ebe6df'), edgeL * plate * 0.3);                      // 層の縁が白っぽく光る
      lerp3(o.c, o.c, hex('#3a2e27'), (1 - sub2) * plate * 0.6);                 // 小板のすき間
      lerp3(o.c, o.c, hex('#2a201b'), (1 - plate) * 0.9);                        // 割れ目の奥
      lerp3(o.c, o.c, hex('#100b09'), 1 - ss(0.0, gap, e + jag));
      o.h = 0.08 + 0.5 * Math.pow(plate, 0.5) * (0.75 + 0.25 * sub2) + plate * (0.08 * layer + 0.03 * lvl + 0.05 * fine);
      o.r = 0.93;
    } },
    // スギ：赤褐色。縦に長い繊維状の帯が細く裂けて剥がれ、表面は風化して灰色がかる
    sugi: { tile: 0.45, ns: 2.2, f(u, v, o){
      const wu = u + 0.025 * fbm(u, v, 2, 3, 3, 8);
      const fib = fbm(wu, v, 40, 2, 4, 3, 0.55), str = fbm(wu, v, 12, 1, 3, 5);
      const ridge = 1 - Math.abs(fib);
      const grey = ss(0.05, 0.45, fbm(u, v, 10, 1, 4, 11) + 0.1);
      const peel = ss(0.35, 0.45, fbm(wu, v, 8, 3, 3, 17));
      lerp3(o.c, hex('#3b2419'), hex('#7a4b35'), cl(ridge * 0.9 + 0.1 * str));
      lerp3(o.c, o.c, hex('#8c7f75'), grey * ridge * 0.55);
      lerp3(o.c, o.c, hex('#a0674a'), peel * 0.5);
      o.h = 0.3 + 0.45 * ridge * ridge + 0.1 * str + 0.06 * peel;
      o.r = 0.88;
    } },
    // モミ：灰色。老木は浅い割れ目が縦にとぎれとぎれに入り、小さなうろこ状に浮く。横長の皮目が残る
    momi: { tile: 0.4, ns: 2, f(u, v, o){
      const m = fbm(u, v, 5, 5, 4, 6), fine = fbm(u, v, 50, 50, 3, 8);
      const w = wor(u + 0.04 * m, v + 0.06 * fbm(u, v, 4, 4, 2, 2), 10, 5, 14, 1.0), e = w.f2 - w.f1;
      const show = ss(-0.1, 0.3, fbm(u, v, 6, 3, 3, 4));                        // 割れ目は所々にだけ
      const crack = (1 - ss(0.0, 0.07, e + 0.04 * fine)) * show;
      const len = ss(0.55, 0.62, fbm(u, v, 10, 80, 2, 3));
      lerp3(o.c, hex('#68635d'), hex('#9a948c'), cl(0.5 + 0.8 * m + 0.2 * fine));
      lerp3(o.c, o.c, hex('#9a948a'), ss(0.3, 0.6, fbm(u, v, 8, 8, 3, 21)) * 0.35);
      lerp3(o.c, o.c, hex('#26221f'), crack * 0.75);
      lerp3(o.c, o.c, hex('#3c3632'), len * 0.55);
      o.h = 0.5 + 0.05 * m + 0.03 * fine - 0.14 * crack + 0.04 * w.id * show * ss(0.0, 0.2, e) - 0.03 * len;
      o.r = 0.85;
    } },
  };

  // 高さから法線（OpenGL 形式。既存の Tessera 移植と同じ向き）と AO を求める
  function boxBlur(src, R, r){
    const a = new Float32Array(src), t = new Float32Array(src.length), w = 2 * r + 1;
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < R; y++) { const row = y * R; let s = 0; for (let x = -r; x <= r; x++) s += a[row + ((x % R) + R) % R];
        for (let x = 0; x < R; x++) { t[row + x] = s / w; s += a[row + (x + r + 1) % R] - a[row + ((x - r) % R + R) % R]; } }
      for (let x = 0; x < R; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[(((y % R) + R) % R) * R + x];
        for (let y = 0; y < R; y++) { a[y * R + x] = s / w; s += t[((y + r + 1) % R) * R + x] - t[(((y - r) % R + R) % R) * R + x]; } }
    }
    return a;
  }
  function build(name, R){
    const S = SP[name], H = new Float32Array(R * R), C = new Uint8ClampedArray(R * R * 4), RO = new Float32Array(R * R);
    const o = { h: 0, c: [0, 0, 0], r: 0.8 };
    for (let y = 0, i = 0; y < R; y++) { const v = (y + 0.5) / R; for (let x = 0; x < R; x++, i++) {
      S.f((x + 0.5) / R, v, o);
      H[i] = o.h; RO[i] = o.r;
      C[i*4] = Math.pow(cl(o.c[0]), 1) * 255; C[i*4+1] = cl(o.c[1]) * 255; C[i*4+2] = cl(o.c[2]) * 255; C[i*4+3] = 255;
    } }
    const k = S.ns * R * 0.005 * (R / 1024) * 2, N = new Uint8ClampedArray(R * R * 4);
    for (let y = 0; y < R; y++) { const yu = ((y - 1 + R) % R) * R, yd = ((y + 1) % R) * R;
      for (let x = 0; x < R; x++) { const nx = -(H[y*R + (x+1) % R] - H[y*R + (x-1+R) % R]) * k, ny = (H[yd + x] - H[yu + x]) * k, m = 1 / Math.hypot(nx, ny, 1), j = (y*R + x) * 4;
        N[j] = (nx*m*0.5 + 0.5) * 255; N[j+1] = (ny*m*0.5 + 0.5) * 255; N[j+2] = (m*0.5 + 0.5) * 255; N[j+3] = 255; } }
    const B = boxBlur(H, R, Math.max(2, Math.round(R / 128))), O = new Uint8ClampedArray(R * R * 4);
    for (let i = 0; i < R * R; i++) { O[i*4] = cl(1 - Math.max(0, B[i] - H[i]) * 4) * 255; O[i*4+1] = cl(RO[i]) * 255; O[i*4+2] = 0; O[i*4+3] = 255; }
    return { C, N, O, R, tile: S.tile };
  }
  const toCanvas = (d, R) => { const c = document.createElement('canvas'); c.width = c.height = R; c.getContext('2d').putImageData(new ImageData(d, R, R), 0, 0); return c; };
  return { build, toCanvas, has: n => !!SP[n], tile: n => SP[n] ? SP[n].tile : 0.5 };
}
const BARK2 = BARK2_FACTORY();
// 樹皮は大きい（1024px）ので別スレッド（Worker）で作り、できたら貼り替える。その間も操作は止まらない
const bark2Worker = (() => {
  try {
    const src = `const B = (${BARK2_FACTORY.toString()})(); onmessage = e => { const r = B.build(e.data.name, e.data.R); postMessage({ name: e.data.name, C: r.C, N: r.N, O: r.O, R: r.R }, [r.C.buffer, r.N.buffer, r.O.buffer]); };`;
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = e => { const d = e.data; bark2Cache[d.name] = { map: BARK2.toCanvas(d.C, d.R), normal: BARK2.toCanvas(d.N, d.R), orm: BARK2.toCanvas(d.O, d.R) }; delete bark2Pending[d.name]; if (bark2Name() === d.name) { MAT.key = ''; applyTextures(); } };
    w.onerror = () => { bark2Fail = true; for (const k in bark2Pending) delete bark2Pending[k]; MAT.key = ''; applyTextures(); };
    return w;
  } catch (e) { return null; }
})();
let bark2Fail = false; const bark2Pending = {};
function bark2Get(nm){
  if (bark2Cache[nm]) return bark2Cache[nm];
  if (bark2Worker && !bark2Fail) {
    if (!bark2Pending[nm]) {
      bark2Pending[nm] = 1; bark2Worker.postMessage({ name: nm, R: 1024 });
      // 埋め込み表示などで Worker が黙って止められている場合に備え、返事がなければこのスレッドで作る
      setTimeout(() => { if (bark2Pending[nm] && !bark2Cache[nm]) { bark2Fail = true; for (const k in bark2Pending) delete bark2Pending[k]; MAT.key = ''; applyTextures(); } }, 15000);
    }
    return null;
  }
  const r = BARK2.build(nm, 1024);
  return (bark2Cache[nm] = { map: BARK2.toCanvas(r.C, r.R), normal: BARK2.toCanvas(r.N, r.R), orm: BARK2.toCanvas(r.O, r.R) });
}
const bark2Cache = {};
const BARK2_OF = { 'ケヤキ': 'keyaki', 'サクラ': 'sakura', 'シラカバ': 'shirakaba', 'ナラ': 'nara', 'カエデ': 'kaede', 'ブナ': 'buna', 'マツ': 'matsu', 'スギ': 'sugi', 'モミ': 'momi' };
const bark2Name = () => (!MAT.custom.bark && BARK2_OF[P.species]) || null;
// Tessera で作った作例（樹皮5種・広葉・針葉）。ある樹種はこれを初期マテリアルにする
const TESSERA_PRESETS = {"bark_keyaki":{"nodes":[{"id":"bn","type":"perlin","x":40,"y":30,"p":{"scale":8,"oct":6,"pers":0.55,"kind":0,"seed":21}},{"id":"fn","type":"aniso","x":40,"y":260,"p":{"sx":32,"sy":4,"oct":4,"pers":0.5,"seed":2}},{"id":"h0","type":"blend","x":270,"y":30,"p":{"mode":5,"op":0.6}},{"id":"cv","type":"cells","x":40,"y":490,"p":{"scale":7,"jitter":1,"mode":2,"seed":6}},{"id":"wn","type":"perlin","x":40,"y":720,"p":{"scale":3,"oct":5,"pers":0.5,"kind":0,"seed":13}},{"id":"cw","type":"warp","x":270,"y":490,"p":{"amt":0.06}},{"id":"pm","type":"threshold","x":500,"y":490,"p":{"t":0.68,"soft":0.015}},{"id":"h","type":"blend","x":500,"y":30,"p":{"mode":3,"op":0.12}},{"id":"col","type":"gradmap","x":730,"y":30,"p":{"c1":"#57514a","c2":"#716a61","c3":"#857d73","c4":"#9a9287","c5":"#b2aa9e","p2":0.25,"p3":0.5,"p4":0.75}},{"id":"pc","type":"gradmap","x":730,"y":270,"p":{"c1":"#6a4f3c","c2":"#80604a","c3":"#957157","c4":"#a68266","c5":"#b69479","p2":0.25,"p3":0.5,"p4":0.75}},{"id":"base","type":"blend","x":960,"y":30,"p":{"mode":0,"op":0.85}},{"id":"nm","type":"normal","x":960,"y":270,"p":{"s":3}},{"id":"r","type":"levels","x":960,"y":490,"p":{"il":0,"ih":1,"gm":1,"ol":0.9,"oh":0.7}},{"id":"ao","type":"ao","x":1190,"y":490,"p":{"r":5,"s":4}},{"id":"out","type":"output","x":1190,"y":200,"p":{"disp":0.02,"dsm":1.5,"ns":1,"tile":1}}],"links":[{"from":"bn","to":"h0","port":"a"},{"from":"fn","to":"h0","port":"b"},{"from":"cv","to":"cw","port":"in"},{"from":"wn","to":"cw","port":"warp"},{"from":"cw","to":"pm","port":"in"},{"from":"h0","to":"h","port":"a"},{"from":"pm","to":"h","port":"b"},{"from":"h0","to":"col","port":"in"},{"from":"bn","to":"pc","port":"in"},{"from":"col","to":"base","port":"a"},{"from":"pc","to":"base","port":"b"},{"from":"pm","to":"base","port":"mask"},{"from":"h","to":"nm","port":"in"},{"from":"h","to":"r","port":"in"},{"from":"h","to":"ao","port":"in"},{"from":"base","to":"out","port":"base"},{"from":"nm","to":"out","port":"normal"},{"from":"r","to":"out","port":"rough"},{"from":"h","to":"out","port":"height"},{"from":"ao","to":"out","port":"ao"}]},"bark_shirakaba":{"nodes":[{"id":"bn","type":"perlin","x":40,"y":30,"p":{"scale":4,"oct":5,"pers":0.5,"kind":0,"seed":3}},{"id":"wc","type":"gradmap","x":270,"y":30,"p":{"c1":"#c7c0b3","c2":"#d8d2c6","c3":"#e4dfd5","c4":"#ece8e0","c5":"#f4f1eb","p2":0.25,"p3":0.5,"p4":0.75}},{"id":"l1","type":"aniso","x":40,"y":260,"p":{"sx":4,"sy":40,"oct":3,"pers":0.5,"seed":5}},{"id":"l2","type":"perlin","x":40,"y":490,"p":{"scale":8,"oct":3,"pers":0.5,"kind":0,"seed":6}},{"id":"lm","type":"blend","x":270,"y":260,"p":{"mode":1,"op":1}},{"id":"lt","type":"threshold","x":500,"y":260,"p":{"t":0.42,"soft":0.03}},{"id":"bk","type":"aniso","x":40,"y":720,"p":{"sx":3,"sy":8,"oct":6,"pers":0.5,"seed":17}},{"id":"bt","type":"threshold","x":270,"y":720,"p":{"t":0.72,"soft":0.03}},{"id":"pk","type":"aniso","x":40,"y":950,"p":{"sx":2,"sy":6,"oct":4,"pers":0.5,"seed":30}},{"id":"pt","type":"threshold","x":270,"y":950,"p":{"t":0.66,"soft":0.12}},{"id":"lcol","type":"color","x":500,"y":490,"p":{"c":"#4a3f38"}},{"id":"bcol","type":"color","x":500,"y":720,"p":{"c":"#211d1b"}},{"id":"pcol","type":"color","x":500,"y":950,"p":{"c":"#d6b49c"}},{"id":"c1","type":"blend","x":730,"y":30,"p":{"mode":0,"op":0.4}},{"id":"c2","type":"blend","x":960,"y":30,"p":{"mode":0,"op":0.85}},{"id":"c3","type":"blend","x":1190,"y":30,"p":{"mode":0,"op":0.95}},{"id":"h1","type":"blend","x":730,"y":490,"p":{"mode":3,"op":0.25}},{"id":"h2","type":"blend","x":960,"y":490,"p":{"mode":2,"op":0.12}},{"id":"hb","type":"blend","x":1190,"y":490,"p":{"mode":3,"op":0.1}},{"id":"nm","type":"normal","x":1420,"y":490,"p":{"s":3}},{"id":"r","type":"blend","x":1420,"y":720,"p":{"mode":0,"op":1}},{"id":"rv0","type":"value","x":1190,"y":720,"p":{"v":0.55}},{"id":"rv1","type":"value","x":1190,"y":950,"p":{"v":0.9}},{"id":"rm","type":"blend","x":1420,"y":950,"p":{"mode":6,"op":1}},{"id":"ao","type":"ao","x":1650,"y":490,"p":{"r":3,"s":3}},{"id":"out","type":"output","x":1650,"y":200,"p":{"disp":0.015,"dsm":1.5,"ns":1,"tile":1}}],"links":[{"from":"bn","to":"wc","port":"in"},{"from":"l1","to":"lm","port":"a"},{"from":"l2","to":"lm","port":"b"},{"from":"lm","to":"lt","port":"in"},{"from":"bk","to":"bt","port":"in"},{"from":"pk","to":"pt","port":"in"},{"from":"wc","to":"c1","port":"a"},{"from":"pcol","to":"c1","port":"b"},{"from":"pt","to":"c1","port":"mask"},{"from":"c1","to":"c2","port":"a"},{"from":"lcol","to":"c2","port":"b"},{"from":"lt","to":"c2","port":"mask"},{"from":"c2","to":"c3","port":"a"},{"from":"bcol","to":"c3","port":"b"},{"from":"bt","to":"c3","port":"mask"},{"from":"bn","to":"h1","port":"a"},{"from":"lt","to":"h1","port":"b"},{"from":"h1","to":"h2","port":"a"},{"from":"bk","to":"h2","port":"b"},{"from":"h2","to":"hb","port":"a"},{"from":"bt","to":"hb","port":"b"},{"from":"lt","to":"rm","port":"a"},{"from":"bt","to":"rm","port":"b"},{"from":"rv0","to":"r","port":"a"},{"from":"rv1","to":"r","port":"b"},{"from":"rm","to":"r","port":"mask"},{"from":"hb","to":"nm","port":"in"},{"from":"hb","to":"ao","port":"in"},{"from":"c3","to":"out","port":"base"},{"from":"nm","to":"out","port":"normal"},{"from":"r","to":"out","port":"rough"},{"from":"hb","to":"out","port":"height"},{"from":"ao","to":"out","port":"ao"}]},"bark_matsu":{"nodes":[{"id":"c","type":"cells","x":40,"y":30,"p":{"scale":6,"jitter":1,"mode":1,"seed":4}},{"id":"wn","type":"perlin","x":40,"y":260,"p":{"scale":4,"oct":4,"pers":0.5,"kind":0,"seed":2}},{"id":"cw","type":"warp","x":270,"y":30,"p":{"amt":0.035}},{"id":"fs","type":"aniso","x":40,"y":490,"p":{"sx":14,"sy":2,"oct":5,"pers":0.5,"seed":7}},{"id":"ft","type":"levels","x":270,"y":260,"p":{"il":0.12,"ih":0.24,"gm":1,"ol":0,"oh":1}},{"id":"m","type":"blend","x":500,"y":30,"p":{"mode":7,"op":1}},{"id":"pl","type":"levels","x":730,"y":30,"p":{"il":0.02,"ih":0.3,"gm":0.6,"ol":0,"oh":1}},{"id":"pv","type":"blend","x":730,"y":260,"p":{"mode":1,"op":0.35}},{"id":"fl","type":"perlin","x":270,"y":490,"p":{"scale":24,"oct":5,"pers":0.5,"kind":1,"seed":9}},{"id":"h","type":"blend","x":960,"y":30,"p":{"mode":5,"op":0.3}},{"id":"cv","type":"cells","x":40,"y":720,"p":{"scale":6,"jitter":1,"mode":2,"seed":4}},{"id":"cvw","type":"warp","x":270,"y":720,"p":{"amt":0.035}},{"id":"col","type":"gradmap","x":1190,"y":30,"p":{"c1":"#1a120e","c2":"#3a271f","c3":"#62432f","c4":"#80583f","c5":"#a07155","p2":0.18,"p3":0.45,"p4":0.75}},{"id":"var","type":"blend","x":1420,"y":30,"p":{"mode":5,"op":0.3}},{"id":"nm","type":"normal","x":1190,"y":270,"p":{"s":6}},{"id":"r","type":"levels","x":1190,"y":490,"p":{"il":0,"ih":1,"gm":1,"ol":0.95,"oh":0.75}},{"id":"ao","type":"ao","x":1420,"y":490,"p":{"r":8,"s":4}},{"id":"out","type":"output","x":1650,"y":200,"p":{"disp":0.05,"dsm":1.5,"ns":1,"tile":1}}],"links":[{"from":"c","to":"cw","port":"in"},{"from":"wn","to":"cw","port":"warp"},{"from":"cw","to":"m","port":"a"},{"from":"fs","to":"ft","port":"in"},{"from":"ft","to":"m","port":"b"},{"from":"m","to":"pl","port":"in"},{"from":"pl","to":"pv","port":"a"},{"from":"cvw","to":"pv","port":"b"},{"from":"pv","to":"h","port":"a"},{"from":"fl","to":"h","port":"b"},{"from":"cv","to":"cvw","port":"in"},{"from":"wn","to":"cvw","port":"warp"},{"from":"h","to":"col","port":"in"},{"from":"col","to":"var","port":"a"},{"from":"cvw","to":"var","port":"b"},{"from":"h","to":"nm","port":"in"},{"from":"h","to":"r","port":"in"},{"from":"h","to":"ao","port":"in"},{"from":"var","to":"out","port":"base"},{"from":"nm","to":"out","port":"normal"},{"from":"r","to":"out","port":"rough"},{"from":"h","to":"out","port":"height"},{"from":"ao","to":"out","port":"ao"}]},"bark_sugi":{"nodes":[{"id":"f1","type":"aniso","x":40,"y":30,"p":{"sx":28,"sy":1,"oct":6,"pers":0.6,"seed":3}},{"id":"wn","type":"perlin","x":40,"y":260,"p":{"scale":2,"oct":2,"pers":0.5,"kind":0,"seed":8}},{"id":"w","type":"warp","x":270,"y":30,"p":{"amt":0.025}},{"id":"f2","type":"aniso","x":40,"y":490,"p":{"sx":8,"sy":1,"oct":3,"pers":0.5,"seed":5}},{"id":"h","type":"blend","x":500,"y":30,"p":{"mode":5,"op":0.6}},{"id":"lv","type":"levels","x":730,"y":30,"p":{"il":0.15,"ih":0.9,"gm":0.85,"ol":0,"oh":1}},{"id":"pn","type":"aniso","x":270,"y":490,"p":{"sx":6,"sy":2,"oct":4,"pers":0.5,"seed":11}},{"id":"pm","type":"threshold","x":500,"y":490,"p":{"t":0.6,"soft":0.05}},{"id":"col","type":"gradmap","x":960,"y":30,"p":{"c1":"#24160f","c2":"#4a2f22","c3":"#6a4635","c4":"#86604b","c5":"#a37d66","p2":0.25,"p3":0.5,"p4":0.75}},{"id":"pc","type":"gradmap","x":730,"y":270,"p":{"c1":"#5e3a2a","c2":"#7d4f3a","c3":"#94624a","c4":"#a8765c","c5":"#b98b70","p2":0.25,"p3":0.5,"p4":0.75}},{"id":"base","type":"blend","x":1190,"y":30,"p":{"mode":0,"op":0.55}},{"id":"nm","type":"normal","x":960,"y":270,"p":{"s":5}},{"id":"r","type":"levels","x":960,"y":490,"p":{"il":0,"ih":1,"gm":1,"ol":0.95,"oh":0.78}},{"id":"ao","type":"ao","x":1190,"y":490,"p":{"r":4,"s":3}},{"id":"out","type":"output","x":1420,"y":200,"p":{"disp":0.03,"dsm":1.5,"ns":1,"tile":1}}],"links":[{"from":"f1","to":"w","port":"in"},{"from":"wn","to":"w","port":"warp"},{"from":"w","to":"h","port":"a"},{"from":"f2","to":"h","port":"b"},{"from":"h","to":"lv","port":"in"},{"from":"pn","to":"pm","port":"in"},{"from":"lv","to":"col","port":"in"},{"from":"w","to":"pc","port":"in"},{"from":"col","to":"base","port":"a"},{"from":"pc","to":"base","port":"b"},{"from":"pm","to":"base","port":"mask"},{"from":"lv","to":"nm","port":"in"},{"from":"lv","to":"r","port":"in"},{"from":"lv","to":"ao","port":"in"},{"from":"base","to":"out","port":"base"},{"from":"nm","to":"out","port":"normal"},{"from":"r","to":"out","port":"rough"},{"from":"lv","to":"out","port":"height"},{"from":"ao","to":"out","port":"ao"}]},"bark_sakura":{"nodes":[{"id":"bn","type":"perlin","x":40,"y":30,"p":{"scale":5,"oct":5,"pers":0.5,"kind":0,"seed":41}},{"id":"hs","type":"aniso","x":40,"y":260,"p":{"sx":2,"sy":24,"oct":4,"pers":0.5,"seed":8}},{"id":"h0","type":"blend","x":270,"y":30,"p":{"mode":5,"op":0.4}},{"id":"ln","type":"aniso","x":40,"y":490,"p":{"sx":6,"sy":56,"oct":2,"pers":0.5,"seed":12}},{"id":"lt","type":"threshold","x":270,"y":490,"p":{"t":0.7,"soft":0.03}},{"id":"col","type":"gradmap","x":500,"y":30,"p":{"c1":"#2a1e1c","c2":"#3a2b28","c3":"#4a3a33","c4":"#5a4740","c5":"#6e5a50","p2":0.25,"p3":0.5,"p4":0.75}},{"id":"lc","type":"color","x":500,"y":260,"p":{"c":"#8c7a6b"}},{"id":"base","type":"blend","x":730,"y":30,"p":{"mode":0,"op":0.8}},{"id":"h","type":"blend","x":730,"y":260,"p":{"mode":2,"op":0.2}},{"id":"nm","type":"normal","x":960,"y":260,"p":{"s":3}},{"id":"rl","type":"levels","x":730,"y":490,"p":{"il":0,"ih":1,"gm":1,"ol":0.4,"oh":0.85}},{"id":"ao","type":"ao","x":960,"y":490,"p":{"r":3,"s":3}},{"id":"out","type":"output","x":1190,"y":200,"p":{"disp":0.01,"dsm":1.5,"ns":1,"tile":1}}],"links":[{"from":"bn","to":"h0","port":"a"},{"from":"hs","to":"h0","port":"b"},{"from":"ln","to":"lt","port":"in"},{"from":"h0","to":"col","port":"in"},{"from":"col","to":"base","port":"a"},{"from":"lc","to":"base","port":"b"},{"from":"lt","to":"base","port":"mask"},{"from":"h0","to":"h","port":"a"},{"from":"lt","to":"h","port":"b"},{"from":"lt","to":"rl","port":"in"},{"from":"h","to":"nm","port":"in"},{"from":"h","to":"ao","port":"in"},{"from":"base","to":"out","port":"base"},{"from":"nm","to":"out","port":"normal"},{"from":"rl","to":"out","port":"rough"},{"from":"h","to":"out","port":"height"},{"from":"ao","to":"out","port":"ao"}]},"leaf_broad":{"nodes":[{"id":"bn","type":"perlin","x":40,"y":30,"p":{"scale":4,"oct":5,"pers":0.5,"kind":0,"seed":7}},{"id":"v1","type":"cells","x":40,"y":260,"p":{"scale":4,"jitter":0.9,"mode":1,"seed":3}},{"id":"v2","type":"cells","x":40,"y":490,"p":{"scale":14,"jitter":0.9,"mode":1,"seed":9}},{"id":"vw","type":"warp","x":270,"y":260,"p":{"amt":0.04}},{"id":"t1","type":"levels","x":500,"y":260,"p":{"il":0,"ih":0.09,"gm":1,"ol":0,"oh":1}},{"id":"t2w","type":"warp","x":270,"y":720,"p":{"amt":0.03}},{"id":"t2","type":"levels","x":270,"y":490,"p":{"il":0,"ih":0.07,"gm":1,"ol":0,"oh":1}},{"id":"vm","type":"blend","x":730,"y":260,"p":{"mode":7,"op":1}},{"id":"vi","type":"invert","x":960,"y":260,"p":{}},{"id":"col","type":"gradmap","x":500,"y":30,"p":{"c1":"#2f5a22","c2":"#3e6f2c","c3":"#4c7f34","c4":"#5d8f3a","c5":"#72a248","p2":0.25,"p3":0.5,"p4":0.75}},{"id":"vc","type":"color","x":730,"y":30,"p":{"c":"#a0c068"}},{"id":"base","type":"blend","x":960,"y":30,"p":{"mode":0,"op":0.5}},{"id":"h","type":"blend","x":1190,"y":260,"p":{"mode":3,"op":0.15}},{"id":"nm","type":"normal","x":1190,"y":490,"p":{"s":1.5}},{"id":"r","type":"levels","x":1190,"y":720,"p":{"il":0,"ih":1,"gm":1,"ol":0.5,"oh":0.6}},{"id":"out","type":"output","x":1420,"y":200,"p":{"disp":0.005,"dsm":1.5,"ns":1,"tile":1}}],"links":[{"from":"v1","to":"vw","port":"in"},{"from":"bn","to":"vw","port":"warp"},{"from":"vw","to":"t1","port":"in"},{"from":"v2","to":"t2w","port":"in"},{"from":"bn","to":"t2w","port":"warp"},{"from":"t2w","to":"t2","port":"in"},{"from":"t1","to":"vm","port":"a"},{"from":"t2","to":"vm","port":"b"},{"from":"vm","to":"vi","port":"in"},{"from":"bn","to":"col","port":"in"},{"from":"col","to":"base","port":"a"},{"from":"vc","to":"base","port":"b"},{"from":"vi","to":"base","port":"mask"},{"from":"bn","to":"h","port":"a"},{"from":"vi","to":"h","port":"b"},{"from":"h","to":"nm","port":"in"},{"from":"vi","to":"r","port":"in"},{"from":"base","to":"out","port":"base"},{"from":"nm","to":"out","port":"normal"},{"from":"r","to":"out","port":"rough"},{"from":"h","to":"out","port":"height"}]},"leaf_needle":{"nodes":[{"id":"n1","type":"aniso","x":40,"y":30,"p":{"sx":64,"sy":2,"oct":3,"pers":0.45,"seed":4}},{"id":"wn","type":"perlin","x":40,"y":260,"p":{"scale":2,"oct":2,"pers":0.5,"kind":0,"seed":9}},{"id":"w","type":"warp","x":270,"y":30,"p":{"amt":0.02}},{"id":"lv","type":"levels","x":500,"y":30,"p":{"il":0.35,"ih":0.75,"gm":1,"ol":0,"oh":1}},{"id":"cn","type":"perlin","x":40,"y":490,"p":{"scale":6,"oct":4,"pers":0.5,"kind":0,"seed":15}},{"id":"col","type":"gradmap","x":730,"y":30,"p":{"c1":"#14261a","c2":"#21402a","c3":"#2f5a35","c4":"#467446","c5":"#6a9a5c","p2":0.2,"p3":0.45,"p4":0.75}},{"id":"tint","type":"blend","x":960,"y":30,"p":{"mode":5,"op":0.35}},{"id":"nm","type":"normal","x":730,"y":270,"p":{"s":4}},{"id":"r","type":"levels","x":730,"y":490,"p":{"il":0,"ih":1,"gm":1,"ol":0.75,"oh":0.5}},{"id":"ao","type":"ao","x":960,"y":490,"p":{"r":3,"s":4}},{"id":"out","type":"output","x":1190,"y":200,"p":{"disp":0.01,"dsm":1.5,"ns":1,"tile":1}}],"links":[{"from":"n1","to":"w","port":"in"},{"from":"wn","to":"w","port":"warp"},{"from":"w","to":"lv","port":"in"},{"from":"lv","to":"col","port":"in"},{"from":"col","to":"tint","port":"a"},{"from":"cn","to":"tint","port":"b"},{"from":"lv","to":"nm","port":"in"},{"from":"lv","to":"r","port":"in"},{"from":"lv","to":"ao","port":"in"},{"from":"tint","to":"out","port":"base"},{"from":"nm","to":"out","port":"normal"},{"from":"r","to":"out","port":"rough"},{"from":"lv","to":"out","port":"height"},{"from":"ao","to":"out","port":"ao"}]}};
const PRESET_OF = { bark: { 'ケヤキ': 'bark_keyaki', 'シラカバ': 'bark_shirakaba', 'マツ': 'bark_matsu', 'スギ': 'bark_sugi', 'サクラ': 'bark_sakura' },
  leaf: k => SPECIES[k].kind === 'conifer' || SPECIES[k].needle ? 'leaf_needle' : 'leaf_broad' };
const presetName = kind => kind === 'bark' ? PRESET_OF.bark[P.species] : PRESET_OF.leaf(P.species);
// 色つきのグラフ（作例・貼り付け）かどうか。色つきなら、色はテクスチャに任せる
const matColored = kind => !!(MAT.custom[kind] || presetName(kind) || (kind === 'bark' && bark2Name()));
const matGraph = kind => { const S = SPECIES[P.species], pn = presetName(kind);
  return MAT.custom[kind] || (pn ? TESSERA_PRESETS[pn] : kind === 'bark' ? barkGraph(S.bark) : leafGraph({ veins: S.veins })); };
// 枝の色：色つきテクスチャのときは「樹種の標準色に対する比」を掛けて色味の調整に使う（標準のままなら白＝テクスチャそのまま）
function barkTint(){
  const c = new THREE.Color(P.barkColor);
  if (!(P.textures && matColored('bark'))) return c;
  const b = new THREE.Color(SPECIES[P.species].barkColor);
  return new THREE.Color(Math.min(2, c.r / Math.max(0.02, b.r)), Math.min(2, c.g / Math.max(0.02, b.g)), Math.min(2, c.b / Math.max(0.02, b.b)));
}
function applyTextures(){
  const photo = photoLeafOn(SPECIES[P.species]);
  const key = [P.textures, P.species, JSON.stringify(MAT.custom), photo, !!LEAFTEX.tex].join('|');
  if (key === MAT.key) { barkMat.color.copy(barkTint()); return; }
  MAT.key = key;
  for (const [mat, kind, rough, ns] of [[barkMat, 'bark', 0.9, 1], [leafMat, 'leaf', 0.7, 0.5]]) {
    for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap']) if (mat[k]) { if (!LEAFTEX.tex || !Object.values(LEAFTEX.tex).includes(mat[k])) mat[k].dispose(); mat[k] = null; }
    mat.roughness = rough;
    if (P.textures && kind === 'bark' && bark2Name()) {
      // 樹種ごとの専用の樹皮（1024px、実寸に合わせて貼る）。一度作った樹種は使い回す
      const B = bark2Get(bark2Name());
      if (B) {
        const tex = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
        mat.map = tex(B.map, true); mat.normalMap = tex(B.normal); mat.normalScale.set(1, 1);
        const orm = tex(B.orm); mat.roughnessMap = orm; mat.roughness = 1; mat.aoMap = orm;
      }
    } else if (kind === 'leaf' && photo) {
      // 写真の葉：明暗（色は「葉の色」と1枚ごとの色ムラで決める）・法線・粗さを写真素材から使う
      const T = photoLeafTex();
      if (T) { mat.map = T.map; mat.normalMap = T.normal; mat.normalScale.set(0.8, 0.8); mat.roughnessMap = T.rough; mat.roughness = 1; }
    } else if (P.textures) {
      const r = TX.evaluate(matGraph(kind), kind === 'bark' ? 512 : 256), m = r.maps;
      const tex = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
      if (m.base && kind === 'leaf') {
        // 葉の色は樹種の「葉の色」と1枚ごとの色ムラで決めるので、テクスチャは明暗だけにする（平均の明るさをそろえる）
        const g = TX.gray(m.base); let mean = 0; for (const v of g.d) mean += v; mean /= g.d.length;
        const k = 0.9 / Math.max(0.05, mean); for (let i = 0; i < g.d.length; i++) g.d[i] = Math.min(1, g.d[i] * k);
        mat.map = tex(TX.toCanvas(g, r.res), true);
      } else if (m.base) mat.map = tex(TX.toCanvas(m.base, r.res), true);
      if (m.normal) { mat.normalMap = tex(TX.toCanvas(m.normal, r.res)); mat.normalScale.set(ns * r.p.ns, ns * r.p.ns); }
      if (m.rough || m.ao) { const t = tex(TX.ormCanvas(m, r.res)); if (m.rough) { mat.roughnessMap = t; mat.roughness = 1; } if (m.ao) mat.aoMap = t; }
    }
    mat.needsUpdate = true;
  }
  barkMat.color.copy(barkTint());
  shadowDirty = true;
}
const depthMat = (leaf) => windPatch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: leaf ? THREE.DoubleSide : THREE.FrontSide }), leaf);
