/* ---------- 書き出す形の用意 ----------
   葉・花：形（110 の5段階）と量を別々に選ぶ。画面で見える形は、どれも同じ形で書き出せる。
   木部：画面と同じ形か、面を減らした形（133-lod.js の far）。画面と同じ形のときは、根を、根元の高さから選んだ深さまで残す。
   LOD をまとめて書き出すときは、画面で確かめられる段（133・134）と同じ形を、段ごとに用意する。 */
// 根を残す深さ（m）。傾いた地面や掘り下げた所に置いても根が途切れて見えないよう、標準は少し地中まで残す
const ROOT_DEPTHS = { '地表まで': 0.06, '30cm下まで': 0.3, '1m下まで（標準）': 1, 'すべて': Infinity };
const EXPORT_AMOUNTS = { 'すべて': 1, '70%': 0.7, '50%': 0.5, '30%': 0.3, '15%': 0.15, '5%': 0.05 };
const EXPORT_WOODS = { '画面と同じ': false, '面を減らす（遠くに置く木）': true };
// 葉・花の形の名前。段の番号は 110-leaf-shapes.js と同じ
const exportShapes = bloom => Object.fromEntries((bloom
  ? ['丸い花びら（花びら1枚が12面）', '◇の花びら（花びら1枚が2面）', '花1輪を1面', '花2輪を1面', '花5輪を1面']
  : ['葉の輪郭まで（一番細かい）', '葉1枚の形', '中くらい', '粗い', '一番粗い']).map((name, i) => [name, i]));
const EXPORT_MAX = 15e6;   // これより多い三角形は、ブラウザのメモリに収まらないおそれがあるので書き出さない
// 小枝ごとの色を4色にまとめて書き出す。花は日なたの白から塊の奥の赤みのある陰、紅葉は色づきの進み方、緑の葉は明るさの順に分ける。
// LOD の段どうしで同じ画像を使えるよう、木全体で決める
function canopyTones(leaves){
  if (!leaves.instanceColor) return null;
  const C = leaves.instanceColor.array, n = leaves.count;
  const rank = P.species === 'サクラ' && P.blossom ? k => C[3*k+1] : autumnOf(P) > 0 ? k => (C[3*k] - C[3*k+1]) / (C[3*k] + C[3*k+1]) : k => .2126 * C[3*k] + .7152 * C[3*k+1] + .0722 * C[3*k+2];
  const order = Array.from({ length: n }, (_, k) => k).sort((a, b) => rank(a) - rank(b)), sums = Array.from({ length: 4 }, () => [0, 0, 0, 0]), of = new Uint8Array(n);
  order.forEach((k, j) => { const t = Math.min(3, Math.floor(4 * j / n)), s = sums[t]; of[k] = t; s[3]++; for (let c = 0; c < 3; c++) s[c] += C[3*k+c]; });
  return { of, colors: sums.map(s => new THREE.Color(s[0] / (s[3] || 1), s[1] / (s[3] || 1), s[2] / (s[3] || 1))) };
}
// 選んだ小枝（133 の pickSprigs）を、1つのメッシュとして書き出せる形にする
function exportCanopy(leaves, pick, tones){
  if (!pick.ids.length) return null;
  return { isInstancedMesh: true, count: pick.ids.length, geometry: pickShape(leaves, pick), cards: !!pick.cut, getMatrixAt: (i, m) => sprigMatrix(leaves, pick, i, m),
    ...(tones && { tones: Uint8Array.from(pick.ids, i => tones.of[i]), toneColors: tones.colors }) };
}
const exportWood = (geo, depth) => depth < Infinity ? pickWood(geo, woodAbove(geo, depth)) : geo;
const countParts = parts => parts.reduce((s, { source: g }) => s + triangleCount(g.geometry) * (g.isInstancedMesh ? g.count : 1), 0);
// level：葉・花の形の段。amount：残す小枝の割合。far：木部の面を減らすか。depth：残す根の深さ
async function exportParts({ level, amount = 1, far = false, depth }){
  const leaves = P.leaves ? finishedLeaves() : null;
  const wood = far ? (await lodWood.get())?.far : exportWood(trunk.geometry, depth);
  if (!wood) throw Error('木が作り直されました。もう一度書き出してください。');
  const layer = far ? wood.userData.moss : mossMesh?.geometry, moss = layer && { geometry: layer };
  const canopy = leaves && exportCanopy(leaves, pickSprigs(leaves, level, amount), canopyTones(leaves));
  return { wood: { geometry: wood }, canopy, moss, counts: { wood: triangleCount(wood), canopy: canopy ? triangleCount(canopy.geometry) * canopy.count : 0, moss: moss ? triangleCount(moss.geometry) : 0 } };
}
// LOD の全部の段。近くの段から順に { name, parts:[{source, mats}], screen, triangles }
async function exportLods({ depth }, progress = () => {}){
  const about = trunk, list = lodSettings.steps(), leaves = P.leaves ? finishedLeaves() : null, tones = leaves && canopyTones(leaves), foliage = P.species === 'サクラ' && P.blossom ? 'Blossoms' : 'Leaves';
  progress('LODモデルを作っています'); const woods = await lodWood.get();
  progress('LODモデルを作っています'); if (list.some(s => s.leaf)) await leafCards.get();
  const card = woods && list.at(-1).card && await impostor.get(true);
  if (!woods || card === null || about !== trunk) throw Error('木が作り直されました。もう一度書き出してください。');
  return list.map((step, i) => {
    const parts = [];
    if (step.card) parts.push({ source: { geometry: card.geometry }, mats: ['Impostor'] });
    else {
      parts.push({ source: { geometry: step.tris ? woods.steps[i] : exportWood(trunk.geometry, depth) }, mats: FBX_WOODS });
      const moss = step.tris ? woods.steps[i].userData.moss : mossMesh?.geometry;
      if (moss) parts.push({ source: { geometry: moss }, mats: FBX_MOSS });
      const canopy = leaves && exportCanopy(leaves, stepSprigs(leaves, step), tones);
      if (canopy) parts.push({ source: canopy, mats: [foliage] });
    }
    return { name: step.name, screen: step.screen, from: step.from, parts, triangles: countParts(parts) };
  });
}
/* 画素から PNG を作る。shape は1辺か、[幅, 高さ]。canvas を通すと、透明な所の色（134 の bleed で広げた色）が失われるので、自分で書く */
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
async function encodePNG(shape, channels, at){
  const [size, tall] = Array.isArray(shape) ? shape : [shape, shape];
  // 画像の上端から並べる（元のデータは下端から）。1行ごとの先頭の 0 は「前処理なし」
  const raw = new Uint8Array(tall * (size * channels + 1)); let o = 0;
  for (let y = tall - 1; y >= 0; y--) { o++; for (let x = 0; x < size; x++) for (let c = 0; c < channels; c++) raw[o++] = at(4 * (y * size + x), c); }
  const packed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const chunk = (type, data) => {
    const b = new Uint8Array(12 + data.length), v = new DataView(b.buffer); v.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
    b.set(data, 8); let c = ~0; for (let i = 4; i < 8 + data.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ c >>> 8;
    v.setUint32(8 + data.length, ~c); return b;
  };
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, size); v.setUint32(4, tall); head[8] = 8; head[9] = { 1: 0, 3: 2, 4: 6 }[channels];
  return new Uint8Array(await new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', head), chunk('IDAT', packed), chunk('IEND', new Uint8Array(0))]).arrayBuffer());
}
/* インポスター（134）を、FBX と一緒に ZIP へ入れるファイル { 名前: 中身 }。
   絵を選んで混ぜる計算は FBX の材質に書けないので、画面と同じ計算（IMPOSTOR_CORE）を HLSL のファイルで添える */
async function impostorFiles({ grid, cell, size, color, normal, mask, center, radius }){
  const n = x => x.toFixed(4), map = (channels, data) => encodePNG(Math.sqrt(data.length / 4), channels, (o, c) => data[o+c]);
  const shader = `// Arbora：多方向から焼いた木を、カメラを向く板1枚に映す計算（octahedral impostor）。使い方は「使い方.txt」。
// この木の値。座標は木の根元が原点、Y が上、右手系、メートル
#define ARBORA_CENTER float3(${[center.x, center.y, center.z].map(n).join(', ')})
#define ARBORA_RADIUS ${n(radius)}
#define ARBORA_CUTOFF ${CARD.cut}
// 画像の1辺に並ぶ向きの数、1方向の画素数、1方向の絵が画像の1辺に占める割合
#define ARBORA_GRID ${grid}.0
#define ARBORA_CELL ${cell}.0
#define ARBORA_STEP ${cell / size}

// 画像を読む所。エンジンの書き方に合わせて、先に定義しておけば置き換わる
#ifndef ARBORA_COLOR
Texture2D ArboraColor;
Texture2D ArboraNormal;
Texture2D ArboraMask;
SamplerState ArboraSampler;
#define ARBORA_COLOR(uv, dx, dy) ArboraColor.SampleGrad(ArboraSampler, uv, dx, dy)
#define ARBORA_NORMAL(uv, dx, dy) ArboraNormal.SampleGrad(ArboraSampler, uv, dx, dy)
#define ARBORA_MASK(uv, dx, dy) ArboraMask.SampleGrad(ArboraSampler, uv, dx, dy)
#endif
${IMPOSTOR_CORE}
// 頂点：板の UV と、木の座標でのカメラの位置から、頂点の位置を求める。view・from・ray は画素の計算へ渡す
void ArboraVertex(float2 uv, float3 camera, out float3 position, out float3 view, out float3 from, out float3 ray) {
  from = (camera - ARBORA_CENTER) / ARBORA_RADIUS;
  float far = length(from);
  view = from / far;
  float3 spot = arboraCorner(uv * 2.0 - 1.0, view, far);
  ray = spot - from;
  spot = from + ray * (1.0 - min(0.9, max(0.0, -view.y)) / far);
  position = ARBORA_CENTER + spot * ARBORA_RADIUS;
}
// 画素：color.a が ARBORA_CUTOFF より小さい所は描かない。normal は木の座標での向き。mask は R 遮蔽、G 葉・花の所、B 粗さ
void ArboraPixel(float3 view, float3 from, float3 ray, out float4 color, out float3 normal, out float3 mask) {
  arboraImpostor(normalize(view), from, ray, color, normal, mask);
}
`;
  const last = lodSettings.value.steps.length, guide = `Arbora のゲーム用の書き出し

FBX
  Arbora_LOD0〜LOD${last - 1}：近くから順に使う形。Arbora_LOD${last}：いちばん遠くで使うインポスターの板。

インポスター
  木を上半分の ${grid}×${grid} 方向から焼いた絵を並べた画像と、見る向きに近い3枚を混ぜる計算です。
  FBX の材質だけでは映らないので、エンジンで材質を1つ作り、ArboraImpostor.hlsl を組み込んで LOD${last} の板に付けてください。

  1. 画像を読み込む
     Impostor_BaseColor.png：sRGB。A は切り抜き
     Impostor_Normal.png：リニア（法線マップとしては扱わない）。RGB は木の座標での向き、A は奥行き
     Impostor_Mask.png：リニア。R 遮蔽、G 葉・花の所、B 粗さ
     どれも端は Clamp、ミップマップは有り。ミップマップは BaseColor を${Math.floor(Math.log2(cell)) - 2}段、ほかを${Math.floor(Math.log2(cell)) - 3}段までにすると、隣の向きの絵がにじみません
     UV は下が 0 です。上が 0 のエンジンでは、画像を読むときに v を 1 - v（dx・dy の y は符号を反対）にする
  2. 頂点シェーダーで ArboraVertex、ピクセルシェーダーで ArboraPixel を呼ぶ
     camera は木の座標でのカメラの位置です。影を描くときは、カメラの代わりに光の側の遠い点を渡す
     座標は、根元が原点、Y が上、右手系、メートル。エンジンの軸が違うときは、渡す前にこの座標へ直し、position と normal は戻す
     GPU のメモリは、BC7 などの1画素1バイトの圧縮で、木1本の種類につき約 ${cardMemory(size)}。同じ木を何本並べても増えない
     減らしたいときは、「環境 → LOD」でインポスターの画像の大きさを小さくする
  3. アルファの切り抜き（しきい値 ${CARD.cut}）、不透明、片面で描く

  この木の中心：${[center.x, center.y, center.z].map(n).join(', ')}　半径：${n(radius)}
`;
  return { 'Impostor_BaseColor.png': await map(4, color), 'Impostor_Normal.png': await map(4, normal), 'Impostor_Mask.png': await map(3, mask), 'ArboraImpostor.hlsl': shader, '使い方.txt': guide };
}
// { 名前: Blob・Uint8Array・文字列 } を1つの ZIP にする。FBX と PNG は中で圧縮済みなので、そのまま入れる
async function makeZip(files){
  const u8 = new TextEncoder(), body = [], list = []; let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = typeof content === 'string' ? u8.encode(content) : content instanceof Blob ? new Uint8Array(await content.arrayBuffer()) : content, title = u8.encode(name);
    let crc = ~0; for (let i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]) & 255] ^ crc >>> 8; crc = ~crc;
    const head = at => {
      const b = new Uint8Array(at ? 46 + title.length : 30 + title.length), v = new DataView(b.buffer);
      v.setUint32(0, at ? 0x02014b50 : 0x04034b50, true); if (at) { v.setUint16(4, 20, true); v.setUint32(42, offset, true); }
      v.setUint16(4 + at, 20, true); v.setUint16(6 + at, 0x800, true);   // 0x800：名前は UTF-8
      v.setUint16(12 + at, 0x21, true); v.setUint32(14 + at, crc, true); v.setUint32(18 + at, data.length, true); v.setUint32(22 + at, data.length, true); v.setUint16(26 + at, title.length, true);
      b.set(title, at ? 46 : 30); return b;
    };
    const local = head(0); list.push(head(2)); body.push(local, data); offset += local.length + data.length;
  }
  const end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, list.length, true); v.setUint16(10, list.length, true); v.setUint32(12, list.reduce((s, b) => s + b.length, 0), true); v.setUint32(16, offset, true);
  return new Blob([...body, ...list, end]);
}
