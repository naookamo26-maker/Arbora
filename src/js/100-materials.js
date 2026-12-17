const barkMat = jointPatch(windPatch(new THREE.MeshStandardMaterial({ color: P.barkColor, roughness: 0.9, vertexColors: true }), false));
const leafMat = windPatch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, side: THREE.DoubleSide }), true, true);
const MAT = { key: '' };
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
      const size = 0.085 + 0.22 * fr(w.id*7.23);
      const dot = (1 - ss(size * 0.6, size, Math.sqrt(dx * dx + dy * dy))) * (w.id < 0.13 + 0.55 * dens ? 1 : 0);
      const ring = (1 - ss(0.0, 0.04, Math.abs(fbm(u + 0.02 * m, v, 1, 10, 2, 12)))) * ss(0.0, 0.4, fbm(u, v, 3, 2, 2, 14));  // 薄い横じわ
      const moss = ss(0.1, 0.45, fbm(u, v, 6, 6, 4, 31)) * ss(0.2, 0.6, fbm(u, v, 30, 30, 2, 33) + 0.4);
      lerp3(o.c, hex('#6a675f'), hex('#9b988e'), cl(0.5 + 0.7 * m + 0.15 * fine));
      lerp3(o.c, o.c, hex('#76766a'), moss * 0.45);
      lerp3(o.c, o.c, hex('#5a574f'), ring * 0.25);
      lerp3(o.c, o.c, w.id < 0.5 ? hex('#b08a5e') : hex('#9a7550'), dot * 0.64);
      o.h = 0.5 + 0.04 * m + 0.015 * fine + 0.1 * dot - 0.03 * ring + 0.02 * moss;
      // 薄片の剥離。縁の細い影と露出した黄褐色の内皮を対応させる。
      const patch=fbm(u+0.035*m,v,4,3,5,53)+0.08*fine;
      const skin=ss(0.17,0.22,patch), lip=1-ss(0.01,0.045,Math.abs(patch-0.18));
      lerp3(o.c,o.c,hex('#b69870'),skin*0.65);
      lerp3(o.c,o.c,hex('#473c31'),lip*0.28);
      o.h-=0.048*skin+0.035*lip;
      o.r=0.77+0.1*dot-0.09*skin;
    } },
    // サクラ（ソメイヨシノ）：銀灰色〜灰紫色でつやのある地肌に、茶色くざらついた横長の皮目が横一列ずつ並ぶ。
    //         皮目は盛り上がり、ふちが暗い（参考写真に合わせた）
    sakura: { tile: 0.4, ns: 2.2, f(u, v, o){
      const m = fbm(u, v, 3, 5, 4, 41), fine = fbm(u, v, 50, 50, 2, 6);
      // 皮目：横に長い楕円（長さ 1.5〜5cm、高さ 3〜5mm）。行ごとに少しずらして並べる
      const w = wor(u + 0.008 * fbm(u, v, 6, 40, 2, 3), v, 7, 40, 51, 0.6);
      const L = 1.8 + 5.3 * fr(w.id*6.12);                                               // 横の伸び
      const dx = (w.cx - u * 7) / 7 * 40 / L, dy = w.cy - v * 40;
      const r = Math.hypot(dx,dy*(0.92+0.75*fr(w.id*15.6))) + 0.18 * fbm(u, v, 60, 30, 2, 9);
      const show = w.id < 0.5 + 0.25 * ss(-0.3, 0.3, fbm(u, v, 3, 4, 2, 88)) ? 1 : 0;
      const len = (1 - ss(0.22, 0.3, r)) * show, lrim = (ss(0.16, 0.24, r) - ss(0.24, 0.32, r)) * show;
      const rough = fbm(u, v, 160, 120, 2, 71);                                  // 皮目の中のざらつき
      lerp3(o.c, hex('#87807d'), hex('#c2bcb8'), cl(0.5 + 0.8 * m + 0.1 * fine)); // 銀灰色の地肌
      lerp3(o.c, o.c, hex('#8a7470'), ss(0.0, 0.5, fbm(u, v, 2, 3, 3, 15)) * 0.35); // 少し紫がかる
      lerp3(o.c, o.c, hex('#3a2a20'), lrim * 0.7);
      lerp3(o.c, o.c, rough > 0 ? hex('#7a5638') : hex('#5a3e2a'), len * 0.95);
      o.h = 0.5 + 0.03 * m + len * (0.1 + 0.05 * rough) - lrim * 0.02;
      const band=fbm(u,v+0.012*m,2,72,2,32);
      lerp3(o.c,o.c,hex('#533b32'),0.24+0.19*band);
      // 桜の横長の皮目は中央が窪み、その縁に薄い盛り上がりが残る。
      o.h+=0.023*band+0.012*rough-0.14*len+0.085*lrim;
      o.h+=0.028*fbm(u,v,5,43,3,39);
      o.r=0.43+0.46*len+0.1*band;
    } },
    // マツ：縦長で不ぞろいな厚い板が、幅の不ぞろいな深く暗い割れ目で区切られる。板の表面は薄い層が何枚も重なって
    //       ぎざぎざに剥がれ、表は白っぽい灰色〜灰褐色、剥がれ跡に赤褐色がのぞく（参考写真に合わせた）
    matsu: { tile: 0.86, ns: 2.5, f(u, v, o){
      const wu = u + 0.035 * fbm(u, v, 7, 3, 3, 2), wv = v + 0.1 * fbm(u, v, 3, 5, 3, 5);
      const w = wor(wu, wv, 12, 3, 9, 1.0), e = w.f2 - w.f1, id = w.id;
      const jag = 0.14 * fbm(u, v, 55, 28, 4, 71, 0.6);                          // 板のふちをぎざぎざにする
      // wor は作業領域を再利用するため、小板を求める前に板内の位置を保存。
      const across=wu*12-w.cx, along=wv*3-w.cy;
      const gap = 0.012 + 0.048 * (0.5 + 0.5 * fbm(u, v, 4, 6, 2, 3));              // 割れ目の幅は場所で変わる
      const plate = ss(gap, gap + 0.085, e + jag);
      // 板の中にも小さな割れ（小板に分かれる）
      const w2 = wor(wu + 0.02 * fbm(u, v, 20, 20, 2, 8), wv, 26, 8, 31, 1.0), e2 = w2.f2 - w2.f1;
      const sub2 = ss(0.0, 0.1, e2 + 0.5 * jag), id2 = w2.id;
      const m = fbm(u, v, 14, 10, 4, 7), fine = fbm(u, v, 80, 60, 3, 13, 0.6);
      const lf = (0.5 + 0.5 * fbm(u, v, 12, 8, 4, 19)) * 3 + id2 * 2.5;          // 重なった薄い層の段
      const layer = fr(lf), lvl = Math.floor(lf);
      const edgeL = 1 - ss(0.0, 0.12, layer);
      const red = plate * sub2 * ss(0.1, 0.4, fbm(u, v, 5, 4, 3, 29) + 0.15 * id2) * 0.6;
      const pale = cl(0.5 + 0.8 * m + 0.25 * fine + 0.2 * (id2 - 0.5));
      lerp3(o.c, hex('#463931'), hex('#93867a'), pale);                          // 板の表：灰褐色〜白っぽい灰色
      lerp3(o.c, o.c, hex('#a88d72'), ss(0.1, 0.6, fbm(u, v, 6, 5, 3, 41)) * 0.5);   // ところどころ黄褐色
      lerp3(o.c, o.c, hex('#a3604c'), red);                                      // 剥がれ跡の赤褐色
      lerp3(o.c, o.c, hex('#b2a292'), edgeL * plate * 0.14);                      // 層の縁が白っぽく光る
      lerp3(o.c, o.c, hex('#3a2e27'), (1 - sub2) * plate * 0.38);                 // 小板のすき間
      lerp3(o.c, o.c, hex('#2a201b'), (1 - plate) * 0.9);                        // 割れ目の奥
      lerp3(o.c, o.c, hex('#251b16'), 1 - ss(0.0, gap, e + jag));
      o.h = 0.08 + 0.5 * Math.pow(plate, 0.5) * (0.75 + 0.25 * sub2) + plate * (0.08 * layer + 0.03 * lvl + 0.05 * fine);
      const chips=plate*ss(0.18,0.44,fine+0.18*m);
      lerp3(o.c,o.c,hex('#ad6745'),chips*0.23);
      // 松の樹皮の小板に縦方向の繊維を通す。
      const fibres=fbm(wu,wv,68,13,3,86);
      o.h+=0.035*chips-0.065*(1-sub2)*plate+0.046*plate*fibres;
      // 板ごとに傾きと厚みを変え、片側だけ浮いた縁に欠けと露出面を作る。
      const tilt=along*(id-0.5)+across*(fr(id*17)-0.5);
      const rim=plate*(1-ss(gap+0.05,gap+0.24,e+jag));
      const lift=rim*ss(-0.06,0.25,tilt+0.16*m);
      const loss=rim*ss(0.12,0.42,m+0.32*fine+0.18*(id2-0.5));
      const lip=lift*(1-loss)*sub2;
      o.h+=plate*(0.20*(id-0.5)+0.14*tilt+0.09*(id2-0.5))+0.14*lip-0.23*loss;
      lerp3(o.c,o.c,hex('#b6a18b'),lip*0.37);
      lerp3(o.c,o.c,hex('#74432b'),loss*0.65);
      o.r=0.97-0.20*plate+0.08*fine+0.06*fibres+0.09*lip-0.08*loss;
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
      const split=ss(0.32,0.53,fbm(wu,v,22,2,3,60)+0.2*str);
      lerp3(o.c,o.c,hex('#321d17'),0.76*split);
      o.h-=0.18*split;
      o.r=0.82+0.12*split+0.04*grey;
    } },
  };

  // 高さから法線（OpenGL 形式）と AO を求める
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
    // 未使用の青チャンネルに、大きな溝と細部の高低差を格納する。
    if(name==='sakura' || name==='matsu'){
      const broad=boxBlur(H,R,Math.max(3,Math.round(R/40)));
      const gain=name==='sakura'?5.5:1.6;
      for(let i=0;i<H.length;i++)
        O[4*i+2]=255*cl(0.5+gain*(H[i]-0.65*B[i]-0.35*broad[i]));
    }
    return { C, N, O, R, tile: S.tile, height: H };
  }
  // 同一解像度のRGBA8画像を樹皮用に変換。単独マップは赤を使用。
  // 標準ORMの青は金属度なので無視し、内部の青には高さだけを格納する。
  function adaptMaps({baseColor,normal,ao,roughness,height,orm},R){
    const size=4*R*R;
    if(!Number.isInteger(R)||R<1||!baseColor||[baseColor,normal,ao,roughness,height,orm]
      .some(a=>a!=null && (!(a instanceof Uint8ClampedArray || a instanceof Uint8Array)||a.length!==size)))
      throw new RangeError('樹皮マップには同じサイズの正方形RGBA8画像が必要です');
    const O=new Uint8ClampedArray(size), N=normal || new Uint8ClampedArray(size);
    for(let i=0;i<size;i+=4){
      if(!normal){ N[i]=N[i+1]=128; N[i+2]=N[i+3]=255; }
      O[i]=ao?.[i] ?? orm?.[i] ?? 255;
      O[i+1]=roughness?.[i] ?? orm?.[i+1] ?? 230;
      O[i+2]=height?.[i] ?? 128;
      O[i+3]=255;
    }
    return {C:baseColor,N,O,R};
  }
  const toCanvas = (d, R) => { const c = document.createElement('canvas'); c.width = c.height = R; c.getContext('2d').putImageData(new ImageData(d, R, R), 0, 0); return c; };
  return { build, adaptMaps, toCanvas, has: n => !!SP[n], tile: n => SP[n] ? SP[n].tile : 0.5 };
}
const BARK2 = BARK2_FACTORY();
// 樹皮は大きい（1024px）ので別スレッド（Worker）で作り、できたら貼り替える。その間も操作は止まらない
function barkCanvases({C,N,O,R}){
  return {map:BARK2.toCanvas(C,R),normal:BARK2.toCanvas(N,R),orm:BARK2.toCanvas(O,R)};
}
const bark2Worker = (() => {
  try {
    const src = `const B = (${BARK2_FACTORY.toString()})(); onmessage = e => { const r = B.build(e.data.name, e.data.R); postMessage({ name: e.data.name, C: r.C, N: r.N, O: r.O, R: r.R }, [r.C.buffer, r.N.buffer, r.O.buffer]); };`;
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = e => { const d = e.data; bark2Cache[d.name] = barkCanvases(d); delete bark2Pending[d.name]; if (bark2Name() === d.name) { MAT.key = ''; applyTextures(); } };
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
  return (bark2Cache[nm] = barkCanvases(r));
}
const bark2Cache = {};
const BARK2_OF = { 'ケヤキ':'keyaki', 'サクラ':'sakura', 'マツ':'matsu', 'スギ':'sugi' };
const bark2Name = () => BARK2_OF[P.species];
function barkTint(){
  return new THREE.Color(barkMat.map ? P.barkTintColor : P.barkColor);
}
function applyTextures(){
  barkMat.userData.patina.value=({サクラ:1,マツ:0.75})[P.species]*THREE.MathUtils.smoothstep(P.age,12,65) || 0;
  barkMat.userData.barkDetail.value=({サクラ:0.26,マツ:0.34})[P.species]??0;
  barkMat.userData.barkTile.value=BARK2.tile(bark2Name());
  const blooming=P.species==='サクラ' && P.blossom;
  U.uBloom.value=blooming ? 1 : 0;
  const photo = !blooming && photoLeafOn(SPECIES[P.species]);
  const key = [P.textures, P.species, blooming, photo, !!LEAFTEX.tex].join('|');
  if (key === MAT.key) { barkMat.color.copy(barkTint()); return; }
  MAT.key = key;
  for (const [mat, kind, rough, ns] of [[barkMat, 'bark', 0.9, 1], [leafMat, 'leaf', 0.7, 0.5]]) {
    for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap']) if (mat[k]) { if (!LEAFTEX.tex || !Object.values(LEAFTEX.tex).includes(mat[k])) mat[k].dispose(); mat[k] = null; }
    mat.roughness = rough;
    if(kind==='leaf'){
      mat.vertexColors=blooming;
      if(blooming){ mat.needsUpdate=true; continue; }
    }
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
      // 写真を使わない葉の中肋と側脈。針葉は繊維を長手方向に走らせる。
      const S=SPECIES[P.species], cv=document.createElement('canvas');
      cv.width=cv.height=128;
      const ctx=cv.getContext('2d'), pixels=ctx.createImageData(128,128);
      for(let i=0;i<128*128;i++){
        const u=Math.abs((i%128)/127-0.5), v=(i>>7)/127;
        const vein=Math.pow(Math.max(0,Math.cos(2*Math.PI*(v-0.55*u)*(S.veins||8))),8);
        const g=S.needle||S.kind==='conifer' ? 224+19*Math.cos(32*u) : 212+14*v+vein*14+26*Math.exp(-u*90);
        pixels.data.set([g,g,g,255],4*i);
      }
      ctx.putImageData(pixels,0,0);
      mat.map=new THREE.CanvasTexture(cv); mat.map.colorSpace=THREE.SRGBColorSpace;
    }
    mat.needsUpdate = true;
  }
  barkMat.color.copy(barkTint());
  shadowDirty = true;
}
const depthMat = (leaf) => windPatch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: leaf ? THREE.DoubleSide : THREE.FrontSide }), leaf);
