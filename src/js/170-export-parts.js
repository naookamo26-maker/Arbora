/* ---------- 書き出す形の用意 ----------
   葉・花：形（110 の5段階）と量を別々に選ぶ。画面で見える形は、どれも同じ形で書き出せる。
   木部：画面と同じ形か、面を減らした形（133-lod.js の LOD2）。画面と同じ形のときは、根を地表から選んだ深さまで残す（地面の起伏に沿って測る）。
   LOD をまとめて書き出すときは、画面で確かめられる段（133・134）と同じ形を、段ごとに用意する。 */
// 根を残す深さ（m）。傾いた地面や掘り下げた所に置いても根が途切れて見えないよう、標準は少し地中まで残す
const ROOT_DEPTHS = { '地表まで': 0.06, '30cm下まで（標準）': 0.3, '1m下まで': 1, 'すべて': Infinity };
const EXPORT_AMOUNTS = { 'すべて': 1, '70%': 0.7, '50%': 0.5, '30%': 0.3, '15%': 0.15, '5%': 0.05 };
const EXPORT_WOODS = { '画面と同じ': false, '面を減らす（遠くに置く木）': true };
// 葉・花の形の名前。段の番号は 110-leaf-shapes.js と同じ
const exportShapes = bloom => Object.fromEntries((bloom
  ? ['丸い花びら（花びら1枚が12面）', '◇の花びら（花びら1枚が2面）', '花1輪を1面', '花2輪を1面', '花5輪を1面']
  : ['葉の輪郭まで（一番細かい）', '葉1枚の形', '中くらい', '粗い', '一番粗い']).map((name, i) => [name, i]));
const EXPORT_MAX = 15e6;   // これより多い三角形は、ブラウザのメモリに収まらないおそれがあるので書き出さない
// 花は小枝ごとの色（日なたの白と、塊の奥の赤みのある陰）を4段の濃淡にまとめて書き出す。段どうしで同じ画像を使えるよう、木全体で決める
function bloomTones(leaves){
  if (P.species !== 'サクラ' || !P.blossom || !leaves.instanceColor) return null;
  const C = leaves.instanceColor.array, n = leaves.count, order = Array.from({ length: n }, (_, k) => k).sort((a, b) => C[3*a+1] - C[3*b+1]), sums = Array.from({ length: 4 }, () => [0, 0, 0, 0]), of = new Uint8Array(n);
  order.forEach((k, j) => { const t = Math.min(3, Math.floor(4 * j / n)), s = sums[t]; of[k] = t; s[3]++; for (let c = 0; c < 3; c++) s[c] += C[3*k+c]; });
  return { of, colors: sums.map(s => new THREE.Color(s[0] / (s[3] || 1), s[1] / (s[3] || 1), s[2] / (s[3] || 1))) };
}
// 選んだ小枝（133 の pickSprigs）を、1つのメッシュとして書き出せる形にする
function exportCanopy(leaves, pick, tones){
  if (!pick.ids.length) return null;
  return { isInstancedMesh: true, count: pick.ids.length, geometry: sprigLod(leaves.geometry, pick.level), getMatrixAt: (i, m) => sprigMatrix(leaves, pick, i, m),
    ...(tones && { tones: Uint8Array.from(pick.ids, i => tones.of[i]), toneColors: tones.colors }) };
}
const exportWood = (geo, depth) => depth < Infinity ? pickWood(geo, woodAbove(geo, depth)) : geo;
const countParts = parts => parts.reduce((s, { source: g }) => s + triangleCount(g.geometry) * (g.isInstancedMesh ? g.count : 1), 0);
// level：葉・花の形の段。amount：残す小枝の割合。far：木部の面を減らすか。depth：残す根の深さ
async function exportParts({ level, amount = 1, far = false, depth }){
  const leaves = P.leaves ? finishedLeaves() : null, moss = far ? null : mossMesh;
  const wood = far ? (await lodWood.get())?.[1] : exportWood(trunk.geometry, depth);
  if (!wood) throw Error('木が作り直されました。もう一度書き出してください。');
  const canopy = leaves && exportCanopy(leaves, pickSprigs(leaves, level, amount), bloomTones(leaves));
  return { wood: { geometry: wood }, canopy, moss, counts: { wood: triangleCount(wood), canopy: canopy ? triangleCount(canopy.geometry) * canopy.count : 0, moss: moss ? triangleCount(moss.geometry) : 0 } };
}
// LOD の全部の段。近くの段から順に { name, parts:[{source, mats}], screen, triangles }
async function exportLods({ level, depth }, progress = () => {}){
  const about = trunk, leaves = P.leaves ? finishedLeaves() : null, tones = leaves && bloomTones(leaves), foliage = P.species === 'サクラ' && P.blossom ? 'Blossoms' : 'Leaves';
  progress('枝を軽くしています'); const woods = await lodWood.get();
  progress('インポスターを焼いています'); const card = woods && await impostor.get();
  if (!card || about !== trunk) throw Error('木が作り直されました。もう一度書き出してください。');
  return LOD_STEPS.map((step, i) => {
    const parts = [];
    if (!step.screen) parts.push({ source: { geometry: card.geometry }, mats: ['Impostor'] });
    else {
      parts.push({ source: { geometry: i ? woods[i - 1] : exportWood(trunk.geometry, depth) }, mats: [...FBX_BARKS, ...FBX_MOSS] });
      if (!i && mossMesh) parts.push({ source: { geometry: mossMesh.geometry }, mats: FBX_MOSS });
      const canopy = leaves && exportCanopy(leaves, i ? sprigsFor(leaves, step) : pickSprigs(leaves, level, 1), tones);
      if (canopy) parts.push({ source: canopy, mats: [foliage] });
    }
    return { name: step.name, screen: step.screen, parts, triangles: countParts(parts) };
  });
}
/* 画素から PNG を作る。canvas を通すと、透明な所の色（134 の bleed で広げた色）が失われるので、自分で書く */
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
async function encodePNG(size, channels, at){
  // 画像の上端から並べる（元のデータは下端から）。1行ごとの先頭の 0 は「前処理なし」
  const raw = new Uint8Array(size * (size * channels + 1)); let o = 0;
  for (let y = size - 1; y >= 0; y--) { o++; for (let x = 0; x < size; x++) for (let c = 0; c < channels; c++) raw[o++] = at(4 * (y * size + x), c); }
  const packed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const chunk = (type, data) => {
    const b = new Uint8Array(12 + data.length), v = new DataView(b.buffer); v.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
    b.set(data, 8); let c = ~0; for (let i = 4; i < 8 + data.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ c >>> 8;
    v.setUint32(8 + data.length, ~c); return b;
  };
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, size); v.setUint32(4, size); head[8] = 8; head[9] = { 1: 0, 3: 2, 4: 6 }[channels];
  return new Uint8Array(await new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', head), chunk('IDAT', packed), chunk('IEND', new Uint8Array(0))]).arrayBuffer());
}
// インポスターの画像。色の画像は A に切り抜きを持ち、同じものを Opacity としても付ける（エンジンごとに読む所が違うため）
async function impostorMaps({ size, color, normal, orm }){
  const make = (channels, at) => encodePNG(size, channels, at);
  return { BaseColor: await make(4, (o, c) => color[o+c]), Normal: await make(3, (o, c) => normal[o+c]), Roughness: await make(1, o => orm[o+2]), AO: await make(1, o => orm[o]), Opacity: await make(1, o => color[o+3]) };
}
