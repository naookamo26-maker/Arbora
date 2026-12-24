/* ---------- 育った骨組みの控え ----------
   成長と樹形の仕上げ（040 の raiseTree）を終え、高さ・幅の倍率や造形の編集を掛ける前の骨格を、小さな並びに詰める。
   保存ファイルに入れておくと、あとで成長の計算を直しても、保存した木は同じ枝ぶりで開く（生成の処理は、この控えの先から進む）。
   P.grown が控えの番号。成長に効く値（grownKey）が控えたときと違えば使わず、今の処理で育て直す。値を戻せば、また控えを使う。
   generate はいつも一度詰めて戻した骨格から先へ進むので、保存して開いた木は、保存する前と完全に同じになる。 */
const GROWN_BY = ''; // build:grown-by（成長の処理のソースから作る印。控えが今の処理で作ったものかを見分ける）
const grownStore = new Map();   // 番号 → { key, by, head, data }
const grownKey = p => JSON.stringify([p.species, p.seed, p.age, p.density, p.breakage, p.trunkThick, p.trunkBend, p.trunkLean ?? null, p.trunkLeanDir ?? null,
  p.trunkCurveMode === 'guide' && p.useTrunkCurve ? p.trunkCurve : null]);
const grownFor = p => { const g = p.grown && grownStore.get(p.grown); return g && g.key === grownKey(p) ? g : null; };

// 節ごとの値の刻み。位置は 0.1mm、太さは 0.01mm。親との差で書くと小さく収まる
const GROWN_STEP = { px: 1e4, py: 1e4, pz: 1e4, rad: 1e5, dx: 4096, dy: 4096, dz: 4096 }, GROWN_BY_PARENT = ['px', 'py', 'pz', 'rad'];
const GROWN_TYPES = { Array, Float32Array, Int32Array, Uint8Array };
function packGrown(tree){
  const { n, par } = tree, bytes = [];
  const put = v => { v = v < 0 ? -2 * v - 1 : 2 * v; while (v > 127) { bytes.push(v % 128 + 128); v = Math.floor(v / 128); } bytes.push(v); };
  // 節の数だけ並んだ数は詰め、ほか（傷、折れた枝、数値など）は JSON にする
  function plain(v, name){
    if ((Array.isArray(v) || ArrayBuffer.isView(v)) && v.length === n && n > 1 && (typeof v[1] === 'number' || typeof v[0] === 'number')) {
      const whole = !(name in GROWN_STEP) && v.every(x => x == null || Number.isInteger(x)), step = whole ? 1 : GROWN_STEP[name] || 1e4, parent = GROWN_BY_PARENT.includes(name);
      const holes = [], code = new Array(n), at = bytes.length;
      for (let i = 0; i < n; i++) {
        if (v[i] == null) { holes.push(i); code[i] = i ? code[i - 1] : 0; } else code[i] = Math.round(v[i] * step);
        put(code[i] - (!i ? 0 : code[parent ? par[i] : i - 1]));
      }
      return { $n: v.constructor.name, step, parent, at, holes };
    }
    if (v instanceof Map) return { $m: [...v].map(([k, x]) => [k, plain(x)]) };
    if (Array.isArray(v)) return v.map(x => plain(x));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x, k)]));
    return v;
  }
  const { par: p, kids, ...rest } = tree;   // 子の並びは親から作り直せる
  const head = JSON.stringify(plain({ par: p, ...rest }));
  return { by: GROWN_BY, head, data: Uint8Array.from(bytes) };
}
function unpackGrown({ head, data }){
  const H = JSON.parse(head), n = H.n;
  if (!Number.isInteger(n) || n < 1 || n > data.length) throw new Error('骨組みの節の数が不正です');
  let par = null;
  function open(h){
    if (Array.isArray(h)) return h.map(open);
    if (!h || typeof h !== 'object') return h;
    if (h.$m) return new Map(h.$m.map(([k, x]) => [k, open(x)]));
    if (!h.$n) return Object.fromEntries(Object.entries(h).map(([k, x]) => [k, open(x)]));
    const code = new Array(n), out = new GROWN_TYPES[h.$n](n);
    let at = h.at;
    for (let i = 0; i < n; i++) {
      let v = 0, unit = 1, b;
      do { b = data[at++]; if (b === undefined) throw new Error('骨組みが途中で切れています'); v += (b & 127) * unit; unit *= 128; } while (b > 127);
      code[i] = (v % 2 ? -(v + 1) / 2 : v / 2) + (!i ? 0 : code[h.parent ? par[i] : i - 1]);
      if (!Number.isFinite(code[i])) throw new Error('骨組みの値が不正です');
      out[i] = code[i] / h.step;
    }
    for (const i of h.holes) out[i] = undefined;
    return out;
  }
  par = open(H.par);
  if (par.length !== n || par[0] !== -1 || par.some((q, i) => i && !(Number.isInteger(q) && q >= 0 && q < i))) throw new Error('骨組みのつながりが不正です');
  const tree = { ...open({ ...H, par: 0 }), par, kids: par.map(() => []) };
  for (let i = 1; i < n; i++) tree.kids[par[i]].push(i);
  for (const k of ['px', 'py', 'pz', 'dx', 'dy', 'dz', 'rad', 'tips', 'cont']) if (tree[k]?.length !== n) throw new Error('骨組みに足りない値があります');
  if (tree.cont.some((c, i) => c >= 0 && par[c] !== i)) throw new Error('骨組みの続きの枝が不正です');
  if (tree.growth) growthFns(tree.growth);
  return tree;
}
// 控えの番号。中身から決まるので、同じ骨組みは同じ番号になる
function grownId(g){
  if (g.id) return g.id;
  let a = 0x811c9dc5, b = 0x1000193;
  const mix = v => { a = Math.imul(a ^ v, 0x01000193) >>> 0; b = Math.imul(b + v, 0x85ebca6b) >>> 0; b ^= b >>> 13; };
  for (let i = 0; i < g.data.length; i++) mix(g.data[i]);
  for (let i = 0; i < g.head.length; i++) mix(g.head.charCodeAt(i));
  return g.id = (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
}
// 控えを使えるように覚える
function keepGrown(g, key){ grownStore.set(grownId(g), { ...g, key }); return g.id; }
// 保存用の文字だけの形
function grownText({ by, head, data }){
  let s = '';
  for (let i = 0; i < data.length; i += 8192) s += String.fromCharCode(...data.subarray(i, i + 8192));
  return { by, head, data: btoa(s) };
}
function grownFromText({ by, head, data }){
  const g = { by: String(by), head, data: Uint8Array.from(atob(data), c => c.charCodeAt(0)) };
  unpackGrown(g);   // 壊れていれば、ここで止める
  return g;
}
