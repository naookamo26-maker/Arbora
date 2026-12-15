/* ---------- マテリアル：Tessera（ノードベースのマテリアル生成ツール）と同じノードとグラフ形式 ----------
   Tessera のノード計算（CPU版）を移植し、樹皮と葉のテクスチャをノードグラフから生成する。
   グラフは Tessera の「JSON」と同じ形式なので、Tessera に貼り付けて編集し、ここへ戻せる。
   色は「枝の色・葉の色」で決め、テクスチャは明暗・凹凸・ラフネスの細部だけを受け持つ。 */
const TX = (() => {
  let RES = 512;
  const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
  const ss = (a, b, x) => { const t = clamp01((x - a) / (b - a || 1e-6)); return t * t * (3 - 2 * t); };
  const GX = new Float32Array(256), GY = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const a = i / 256 * Math.PI * 2; GX[i] = Math.cos(a); GY[i] = Math.sin(a); }
  function hash(x, y, s){ let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return h >>> 0; }
  const rnd = (x, y, s) => hash(x, y, s) / 4294967296;
  function pn2(x, y, P, Q, s){ const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const X0 = ((xi % P) + P) % P, Y0 = ((yi % Q) + Q) % Q, X1 = (X0 + 1) % P, Y1 = (Y0 + 1) % Q;
    let h = hash(X0, Y0, s) & 255; const a = GX[h]*fx + GY[h]*fy; h = hash(X1, Y0, s) & 255; const b = GX[h]*(fx-1) + GY[h]*fy;
    h = hash(X0, Y1, s) & 255; const c = GX[h]*fx + GY[h]*(fy-1); h = hash(X1, Y1, s) & 255; const d = GX[h]*(fx-1) + GY[h]*(fy-1);
    const u = fx*fx*fx*(fx*(fx*6-15)+10), v = fy*fy*fy*(fy*(fy*6-15)+10); return a + (b-a)*u + (c-a)*v + (a-b-c+d)*u*v; }
  const pn = (x, y, P, s) => pn2(x, y, P, P, s);
  const mk = c => ({ c, d: new Float32Array(RES * RES * c) });
  const cnst = v => { const o = mk(1); o.d.fill(v); return o; };
  function gray(b){ if (!b) return null; if (b.c === 1) return b; const o = mk(1), n = RES*RES; for (let i = 0; i < n; i++) o.d[i] = b.d[i*3]*.2126 + b.d[i*3+1]*.7152 + b.d[i*3+2]*.0722; return o; }
  function rgb(b){ if (b.c === 3) return b; const o = mk(3), n = RES*RES; for (let i = 0; i < n; i++) o.d[i*3] = o.d[i*3+1] = o.d[i*3+2] = b.d[i]; return o; }
  function gen(f){ const R = RES, o = mk(1); let i = 0; for (let y = 0; y < R; y++){ const v = (y + .5) / R; for (let x = 0; x < R; x++) o.d[i++] = f((x + .5) / R, v); } return o; }
  function each(b, f){ const o = { c: b.c, d: new Float32Array(b.d.length) }; for (let i = 0; i < b.d.length; i++) o.d[i] = f(b.d[i]); return o; }
  const hex2 = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  function sampleInto(b, fx, fy, out, oi){ const R = RES, c = b.c; fx -= .5; fy -= .5; let x0 = Math.floor(fx), y0 = Math.floor(fy); const tx = fx - x0, ty = fy - y0;
    x0 = ((x0 % R) + R) % R; y0 = ((y0 % R) + R) % R; const x1 = (x0 + 1) % R, y1 = (y0 + 1) % R, D = b.d;
    for (let k = 0; k < c; k++){ const a = D[(y0*R+x0)*c+k], e = D[(y0*R+x1)*c+k], f = D[(y1*R+x0)*c+k], g = D[(y1*R+x1)*c+k]; out[oi+k] = (a + (e-a)*tx)*(1-ty) + (f + (g-f)*tx)*ty; } }
  function blurB(b, rad){ const R = RES, c = b.c; const r = Math.min(Math.round(rad * R / 256), (R >> 1) - 1); if (r < 1) return b;
    const w = 2*r + 1, A = new Float32Array(b.d), T = new Float32Array(A.length);
    const H = (s, d) => { for (let y = 0; y < R; y++) for (let k = 0; k < c; k++){ const row = y*R; let sum = 0; for (let x = -r; x <= r; x++) sum += s[(row + ((x % R) + R) % R)*c + k];
      for (let x = 0; x < R; x++){ d[(row+x)*c+k] = sum / w; sum += s[(row + (x+r+1) % R)*c + k] - s[(row + ((x-r) % R + R) % R)*c + k]; } } };
    const V = (s, d) => { for (let x = 0; x < R; x++) for (let k = 0; k < c; k++){ let sum = 0; for (let y = -r; y <= r; y++) sum += s[((((y % R) + R) % R)*R + x)*c + k];
      for (let y = 0; y < R; y++){ d[(y*R+x)*c+k] = sum / w; sum += s[(((y+r+1) % R)*R + x)*c + k] - s[((((y-r) % R) + R) % R*R + x)*c + k]; } } };
    for (let p = 0; p < 2; p++){ H(A, T); V(T, A); } return { c, d: A }; }
  const BF = [(a,b)=>b, (a,b)=>a*b, (a,b)=>a+b, (a,b)=>a-b, (a,b)=>1-(1-a)*(1-b), (a,b)=>a<.5?2*a*b:1-2*(1-a)*(1-b), Math.max, Math.min, (a,b)=>Math.abs(a-b)];
  // Tessera の既定値（ここで使うノードの分）
  const DEF = {
    perlin: { scale: 4, oct: 5, pers: .5, kind: 0, seed: 1 }, aniso: { sx: 24, sy: 2, oct: 4, pers: .5, seed: 1 },
    cells: { scale: 8, jitter: .9, mode: 0, seed: 1 }, stripes: { count: 8, angle: 0, sharp: .5 }, grad: { mode: 0 },
    color: { c: '#8a9099' }, value: { v: .5 }, levels: { il: 0, ih: 1, gm: 1, ol: 0, oh: 1 }, invert: {}, threshold: { t: .5, soft: .05 },
    gradmap: { c1: '#2a2420', c2: '#5a4a3c', c3: '#8a735c', c4: '#b39a7e', c5: '#d9c7ab', p2: .25, p3: .5, p4: .75 },
    blend: { mode: 0, op: 1 }, blur: { r: 3 }, warp: { amt: .3 }, transform: { tile: 2, rot: 0, ox: 0, oy: 0 },
    normal: { s: 4 }, ao: { r: 6, s: 3 }, output: { disp: .03, dsm: 1.5, ns: 1, tile: 1 },
  };
  const RUN = {
    perlin: (i, p) => gen((u, v) => { let s = 0, a = 1, t = 0, Pp = p.scale; for (let o = 0; o < p.oct; o++){ let n = pn(u*Pp, v*Pp, Pp, p.seed*31 + o); if (p.kind === 1){ n = 1 - Math.min(1, Math.abs(n)*1.6); n *= n; } else if (p.kind === 2) n = Math.min(1, Math.abs(n)*1.6); s += a*n; t += a; a *= p.pers; Pp *= 2; } s /= t; return clamp01(p.kind ? s : .5 + s*1.1); }),
    aniso: (i, p) => gen((u, v) => { let s = 0, a = 1, t = 0, X = p.sx, Y = p.sy; for (let o = 0; o < p.oct; o++){ s += a * pn2(u*X, v*Y, X, Y, p.seed*17 + o); t += a; a *= p.pers; X *= 2; Y *= 2; } return clamp01(.5 + s/t*1.1); }),
    cells: (i, p) => { const S = p.scale, J = p.jitter, sd = p.seed; return gen((u, v) => { const x = u*S, y = v*S, ix = Math.floor(x), iy = Math.floor(y); let f1 = 9, f2 = 9, id = 0;
      for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++){ const cx = ix + k, cy = iy + j, wx = ((cx % S) + S) % S, wy = ((cy % S) + S) % S;
        const px = cx + .5 + (rnd(wx, wy, sd) - .5)*J, py = cy + .5 + (rnd(wx, wy, sd + 7) - .5)*J, d = Math.hypot(px - x, py - y);
        if (d < f1){ f2 = f1; f1 = d; id = wy*S + wx; } else if (d < f2) f2 = d; }
      return p.mode === 0 ? Math.min(1, f1) : p.mode === 1 ? Math.min(1, (f2 - f1)*2) : rnd(id, 3, sd + 13); }); },
    stripes: (i, p) => { const a = p.angle*Math.PI/180, cs = Math.cos(a), sn = Math.sin(a), w = (1 - p.sharp)*.5 + .002; return gen((u, v) => ss(.5 - w, .5 + w, .5 + .5*Math.sin(2*Math.PI*(u*cs + v*sn)*p.count))); },
    grad: (i, p) => gen((u, v) => p.mode === 0 ? u : p.mode === 1 ? v : 1 - Math.min(1, Math.hypot(u - .5, v - .5)*2)),
    color: (i, p) => { const o = mk(3), c = hex2(p.c); for (let j = 0; j < o.d.length; j += 3){ o.d[j] = c[0]; o.d[j+1] = c[1]; o.d[j+2] = c[2]; } return o; },
    value: (i, p) => cnst(p.v),
    levels: (i, p) => each(i.in || cnst(0), x => { x = clamp01((x - p.il) / Math.max(1e-4, p.ih - p.il)); return p.ol + (p.oh - p.ol)*Math.pow(x, 1/p.gm); }),
    invert: (i) => each(i.in || cnst(0), x => 1 - x),
    threshold: (i, p) => each(gray(i.in) || cnst(0), x => ss(p.t - p.soft - 1e-4, p.t + p.soft, x)),
    gradmap: (i, p) => { const g = gray(i.in) || gen(u => u), C = [p.c1, p.c2, p.c3, p.c4, p.c5].map(hex2), X = [0, p.p2, Math.max(p.p2, p.p3), Math.max(p.p2, p.p3, p.p4), 1], o = mk(3);
      for (let j = 0; j < g.d.length; j++){ const t = g.d[j]; let k = 0; while (k < 3 && t > X[k+1]) k++; const f = clamp01((t - X[k]) / ((X[k+1] - X[k]) || 1e-4)); for (let q = 0; q < 3; q++) o.d[j*3+q] = C[k][q] + (C[k+1][q] - C[k][q])*f; } return o; },
    blend: (i, p) => { let A = i.a || cnst(0), B = i.b || cnst(0); const c = Math.max(A.c, B.c); if (c === 3){ A = rgb(A); B = rgb(B); } const M = i.mask ? gray(i.mask) : null, f = BF[p.mode] || BF[0], o = mk(c), n = RES*RES;
      for (let j = 0; j < n; j++){ const m = p.op*(M ? M.d[j] : 1); for (let k = 0; k < c; k++){ const a = A.d[j*c+k]; o.d[j*c+k] = clamp01(a + (f(a, B.d[j*c+k]) - a)*m); } } return o; },
    blur: (i, p) => blurB(i.in || cnst(0), p.r),
    warp: (i, p) => { const a = i.in || cnst(0); if (!i.warp) return a; const w = gray(i.warp), R = RES, o = { c: a.c, d: new Float32Array(R*R*a.c) }, k = p.amt*R*R/40;
      for (let y = 0; y < R; y++){ const yu = ((y-1+R) % R)*R, yd = ((y+1) % R)*R; for (let x = 0; x < R; x++){ const gx = w.d[y*R + (x+1) % R] - w.d[y*R + (x-1+R) % R], gy = w.d[yd + x] - w.d[yu + x]; sampleInto(a, x + .5 + gx*k, y + .5 + gy*k, o.d, (y*R + x)*a.c); } } return o; },
    transform: (i, p) => { const a = i.in || cnst(0), R = RES, o = { c: a.c, d: new Float32Array(R*R*a.c) }, r = -p.rot*Math.PI/180, cs = Math.cos(r), sn = Math.sin(r);
      for (let y = 0; y < R; y++) for (let x = 0; x < R; x++){ const u = (x + .5)/R - .5, v = (y + .5)/R - .5, ru = u*cs - v*sn, rv = u*sn + v*cs; sampleInto(a, (ru*p.tile + .5 - p.ox)*R, (rv*p.tile + .5 - p.oy)*R, o.d, (y*R + x)*a.c); } return o; },
    normal: (i, p) => { const h = gray(i.in) || cnst(.5), R = RES, o = mk(3), k = p.s*R*.005;
      for (let y = 0; y < R; y++){ const yu = ((y-1+R) % R)*R, yd = ((y+1) % R)*R; for (let x = 0; x < R; x++){ const nx = -(h.d[y*R + (x+1) % R] - h.d[y*R + (x-1+R) % R])*k, ny = (h.d[yd + x] - h.d[yu + x])*k, m = 1/Math.hypot(nx, ny, 1), j = (y*R + x)*3; o.d[j] = nx*m*.5 + .5; o.d[j+1] = ny*m*.5 + .5; o.d[j+2] = m*.5 + .5; } } return o; },
    ao: (i, p) => { const h = gray(i.in) || cnst(.5), b = blurB(h, p.r), o = mk(1); for (let j = 0; j < o.d.length; j++) o.d[j] = clamp01(1 - Math.max(0, b.d[j] - h.d[j])*p.s); return o; },
  };
  const INS = { levels: ['in'], invert: ['in'], threshold: ['in'], gradmap: ['in'], blend: ['a', 'b', 'mask'], blur: ['in'], warp: ['in', 'warp'], transform: ['in'], normal: ['in'], ao: ['in'],
    output: ['base', 'rough', 'metal', 'normal', 'height', 'ao'] };
  // グラフを評価して、出力ノードにつながったマップを返す
  function evaluate(graph, res = 512){
    RES = res;
    const byId = Object.fromEntries(graph.nodes.map(n => [n.id, n])), memo = {};
    const ev = id => {
      if (memo[id]) return memo[id];
      const n = byId[id]; if (!n) return null;
      if (!RUN[n.type]) throw new Error('この画面では未対応のノードです：' + n.type);
      const ins = {};
      for (const k of INS[n.type] || []) { const L = graph.links.find(l => l.to === id && l.port === k); if (L) ins[k] = ev(L.from); }
      return memo[id] = RUN[n.type](ins, { ...DEF[n.type], ...n.p });
    };
    const out = graph.nodes.find(n => n.type === 'output'); if (!out) throw new Error('マテリアル出力がありません');
    const maps = {};
    for (const k of INS.output) { const L = graph.links.find(l => l.to === out.id && l.port === k); if (L) maps[k] = ev(L.from); }
    return { maps, p: { ...DEF.output, ...out.p }, res };
  }
  // マップを canvas のテクスチャにする（glb 書き出しでもそのまま使える）
  function toCanvas(b, res, srgbEncode){
    const cv = document.createElement('canvas'); cv.width = cv.height = res;
    const x = cv.getContext('2d'), im = x.createImageData(res, res), c = b.c;
    for (let i = 0; i < res*res; i++) for (let k = 0; k < 3; k++) im.data[i*4+k] = Math.round(clamp01(b.d[i*c + (c === 3 ? k : 0)])*255);
    for (let i = 0; i < res*res; i++) im.data[i*4+3] = 255;
    x.putImageData(im, 0, 0); return cv;
  }
  // ラフネスとAOを1枚にまとめる（R=AO, G=ラフネス, B=メタリック：three.js の決まりどおり）
  function ormCanvas(m, res){
    const cv = document.createElement('canvas'); cv.width = cv.height = res;
    const x = cv.getContext('2d'), im = x.createImageData(res, res), a = m.ao && gray(m.ao), r = m.rough && gray(m.rough), mt = m.metal && gray(m.metal);
    for (let i = 0; i < res*res; i++){ im.data[i*4] = (a ? a.d[i] : 1)*255; im.data[i*4+1] = (r ? r.d[i] : .8)*255; im.data[i*4+2] = (mt ? mt.d[i] : 0)*255; im.data[i*4+3] = 255; }
    x.putImageData(im, 0, 0); return cv;
  }
  return { evaluate, toCanvas, ormCanvas, gray };
})();

// Tessera と同じ形式でグラフを組む
const tgraph = (N, L) => ({ nodes: N.map(([id, type, x, y, p]) => ({ id, type, x, y, p: p || {} })), links: L.map(([from, to, port]) => ({ from, to, port })) });

// 樹皮のグラフ：縦の繊維＋割れ目（セル）＋横の皮目。樹種ごとに強さを変える
//  u = 幹の周方向、v = 幹の長さ方向。明るさだけを作り、色は「枝の色」で掛け合わせる
function barkGraph(b){
  return tgraph([
    ['fib', 'aniso', 40, 30, { sx: b.fx, sy: 2, oct: 5, pers: .55, seed: 3 }],
    ['wn', 'perlin', 40, 250, { scale: 4, oct: 4, seed: 21 }],
    ['fw', 'warp', 270, 30, { amt: .12 }],
    ['cel', 'cells', 40, 470, { scale: b.cs, mode: 1, jitter: .9, seed: 7 }],
    ['cw', 'warp', 270, 470, { amt: .2 }],
    ['crk', 'levels', 500, 470, { ih: b.cw }],
    ['h1', 'blend', 500, 30, { mode: 1, op: b.plates }],
    ['len', 'aniso', 40, 690, { sx: 3, sy: 40, oct: 3, pers: .5, seed: 11 }],
    ['lth', 'threshold', 270, 690, { t: .72, soft: .04 }],
    ['lin', 'invert', 500, 690, {}],
    ['h', 'blend', 730, 30, { mode: 1, op: b.lent }],
    ['hl', 'levels', 960, 30, { gm: b.gm }],
    ['col', 'gradmap', 1190, 30, { c1: '#5a5a5a', c2: '#a0a0a0', c3: '#d0d0d0', c4: '#ececec', c5: '#ffffff', p2: .2, p3: .45, p4: .75 }],
    ['nm', 'normal', 1190, 250, { s: b.ns }],
    ['r', 'levels', 1190, 470, { ol: .98, oh: .78 }],
    ['ao', 'ao', 1190, 690, { r: 4, s: 3 }],
    ['out', 'output', 1420, 250, { tile: 1 }],
  ], [['fib', 'fw', 'in'], ['wn', 'fw', 'warp'], ['cel', 'cw', 'in'], ['wn', 'cw', 'warp'], ['cw', 'crk', 'in'], ['fw', 'h1', 'a'], ['crk', 'h1', 'b'],
      ['len', 'lth', 'in'], ['lth', 'lin', 'in'], ['h1', 'h', 'a'], ['lin', 'h', 'b'], ['h', 'hl', 'in'], ['hl', 'col', 'in'], ['hl', 'nm', 'in'], ['hl', 'r', 'in'], ['hl', 'ao', 'in'],
      ['col', 'out', 'base'], ['nm', 'out', 'normal'], ['r', 'out', 'rough'], ['ao', 'out', 'ao']]);
}
// 葉のグラフ：中央の主脈＋斜めの側脈＋葉面のムラ。u = 葉の幅方向、v = 葉の長さ方向
function leafGraph(f){
  return tgraph([
    ['mid0', 'stripes', 40, 30, { count: 1, angle: 0, sharp: .2 }],
    ['mid1', 'transform', 270, 30, { tile: 1, ox: .25 }],
    ['mid', 'threshold', 500, 30, { t: .985, soft: .01 }],
    ['sv0', 'stripes', 40, 250, { count: f.veins, angle: 60, sharp: .2 }],
    ['sv1', 'stripes', 40, 470, { count: f.veins, angle: 120, sharp: .2 }],
    ['side', 'grad', 270, 360, { mode: 0 }],
    ['sh', 'threshold', 500, 360, { t: .5, soft: .002 }],
    ['sv', 'blend', 730, 250, { mode: 0, op: 1 }],
    ['svt', 'threshold', 960, 250, { t: .93, soft: .03 }],
    ['vein', 'blend', 1190, 30, { mode: 6, op: 1 }],
    ['vs', 'levels', 1420, 30, { ol: 0, oh: .55 }],
    ['n', 'perlin', 40, 690, { scale: 6, oct: 4, seed: 5 }],
    ['tone', 'gradmap', 270, 690, { c1: '#b9b9b9', c2: '#d8d8d8', c3: '#e8e8e8', c4: '#f4f4f4', c5: '#ffffff' }],
    ['white', 'value', 960, 470, { v: 1 }],
    ['base', 'blend', 1420, 470, { mode: 0, op: .55 }],
    ['hgt', 'invert', 1650, 30, {}],
    ['nm', 'normal', 1880, 30, { s: 1.2 }],
    ['r', 'value', 1650, 690, { v: .62 }],
    ['out', 'output', 2110, 250, { tile: 1 }],
  ], [['mid0', 'mid1', 'in'], ['mid1', 'mid', 'in'], ['sv0', 'sv', 'a'], ['sv1', 'sv', 'b'], ['side', 'sh', 'in'], ['sh', 'sv', 'mask'], ['sv', 'svt', 'in'],
      ['mid', 'vein', 'a'], ['svt', 'vein', 'b'], ['vein', 'vs', 'in'], ['n', 'tone', 'in'], ['tone', 'base', 'a'], ['white', 'base', 'b'], ['vein', 'base', 'mask'],
      ['vs', 'hgt', 'in'], ['hgt', 'nm', 'in'], ['base', 'out', 'base'], ['nm', 'out', 'normal'], ['r', 'out', 'rough']]);
}

