/* ---------- 葉の色づき ----------
   P.autumn（0：緑の葉、1：すっかり紅葉）から、小枝ごとの葉の色を決める。
   色は日の当たる樹冠の外側と上から進み、内側と下の葉は遅れて緑や橙が残る。枝のまとまりごとにも進み方をずらす。
   色づきを持つのは AUTUMN にある樹種だけ。小枝の色（instanceColor）と透ける光の色を変えるだけなので、木は作り直さない */
// 色づきの段階（0〜1）と葉の色。緑の葉が抜けて黄緑から橙になり、赤が濃くなる（イロハモミジ。写真の順）
const AUTUMN = { 'モミジ': [[0, null], [.24, '#87983a'], [.42, '#c08d22'], [.58, '#c65712'], [.76, '#b02209'], [1, '#850d0e']] };
const autumnStops = {};
const autumnOf = p => AUTUMN[p.species] ? p.autumn : 0;
// 段階 t の葉の色を c に入れる。t = 0 は葉の色（leafColor）のまま
function autumnColor(t, c){
  const stops = autumnStops[P.species] ??= AUTUMN[P.species].map(([at, hex]) => [at, hex && new THREE.Color(hex)]);
  let k = 1; while (k < stops.length - 1 && t > stops[k][0]) k++;
  const [a, from] = stops[k-1], [b, to] = stops[k];
  return (from ? c.copy(from) : c.set(P.leafColor)).lerp(to, THREE.MathUtils.clamp((t - a) / (b - a), 0, 1));
}
// 小枝の段階。sun：日当たり（-1〜1）、patch：枝のまとまりごとの差、own：小枝ごとの差（どちらも -0.5〜0.5）。
// 緑のときと、すっかり紅葉したときは差が小さく、途中ほど大きい
function autumnStage(sun, patch, own){
  const a = autumnOf(P), wide = .10 * a + 1.15 * a * (1 - a);
  return THREE.MathUtils.clamp(a * 1.02 + wide * (.42 * sun + .55 * patch + .30 * own), 0, 1);
}
// 木全体の平均の葉の色。簡易表示・候補の絵・照り返し・書き出しの材質の色に使う
const leafTone = () => autumnOf(P) > 0 ? autumnColor(autumnOf(P), new THREE.Color()) : new THREE.Color(P.leafColor);
// 葉を透ける光の色。緑の葉は黄緑に、紅葉は赤と橙に透ける
function autumnGlow(){
  const a = THREE.MathUtils.smoothstep(autumnOf(P), .15, .6);
  U.uGlow.value.lerp(new THREE.Vector3(1.3, .85, .45), a);
  U.uSky.value.set(.75, .95, .55).lerp(new THREE.Vector3(1, .65, .4), a);
}
// 色だけを塗り直す。区画と手元用のメッシュにも写す
let autumnRun = 0;
async function paintAutumn(){
  const run = ++autumnRun;
  setLeafGlow(); treePreview.recolor();
  const target = leaves, chunks = leafChunks;
  if (!target?.instanceColor) return;
  await colorLeaves(target);
  if (run !== autumnRun || target !== leaves) return;
  const all = target.instanceColor.array;
  for (const m of chunks) { m.instanceColor.array.set(all.subarray(m.userData.off * 3, (m.userData.off + m.count) * 3)); m.instanceColor.needsUpdate = true; }
  closeKey = '';   // 手元の小枝も塗り直す
  bounce.free(); lodView.pause();   // 照り返しと LOD の葉は、次に使うときに新しい色で作る
  invalidate();
}
