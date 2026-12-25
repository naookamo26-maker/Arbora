/* ---------- 葉の色づき ----------
   P.autumn（0：緑の葉、1：すっかり紅葉）から、小枝ごとの葉の色を決める。
   色は日の当たる樹冠の外側と上から進み、内側と下の葉は遅れて緑や橙が残る。枝のまとまりごとにも進み方をずらす。
   色づきを持つのは AUTUMN にある樹種だけ。小枝の色（instanceColor）と透ける光の色を変えるだけなので、木は作り直さない */
// 色づきの段階（0〜1）と葉の色。緑の葉が抜けて黄緑から橙になり、赤が濃くなる（イロハモミジ。写真の順）
const AUTUMN = { 'モミジ': [[0, null], [.24, '#87983a'], [.42, '#b98419'], [.58, '#b4460a'], [.76, '#960f06'], [1, '#6c080d']] };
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
// 木陰の側は、外側より遅れを大きくとる。緑のときと、すっかり紅葉したときは差が小さく、途中ほど大きい
function autumnStage(sun, patch, own){
  const a = autumnOf(P), wide = .10 * a + 1.15 * a * (1 - a);
  return THREE.MathUtils.clamp(a * 1.02 + wide * ((sun < 0 ? .95 : .42) * sun + .55 * patch + .30 * own), 0, 1);
}
// 木全体の平均の葉の色。簡易表示・候補の絵・照り返し・書き出しの材質の色に使う
const leafTone = () => autumnOf(P) > 0 ? autumnColor(autumnOf(P), new THREE.Color()) : new THREE.Color(P.leafColor);
// 葉1枚の中の色の移り変わり。画像（モミジの -leaf-rough.jpg）の R は色づきのずれ s（-1：先に赤くなる所、1：黄や緑が残る所）、
// B は枯れて茶色い所。小枝の色 c をずらす。緑の葉には掛けない（strength が 0）。画面のシェーダー（080）と、FBX の画像（171）で同じ式を使う
const LEAF_DEAD = [.17, .085, .035], LEAF_GOLD = [.68, .33, .04];
const LEAF_TINT_GLSL = `vec3 leafTint(vec3 base, vec3 c, vec3 mark, float strength){
  float s = (mark.r * 2.0 - 1.0) * strength, green = clamp((c.g / max(c.r, 1e-4) - 0.3) / 0.9, 0.0, 1.0);
  float detail = dot(base / max(c, vec3(1e-4)), vec3(1.0 / 3.0));
  vec3 turned = base * exp(vec3(-1.1 * green, 1.3 - 0.6 * green, 0.5) * min(s, 0.0));
  turned = mix(turned, vec3(${LEAF_GOLD}) * detail, 0.8 * (1.0 - green) * smoothstep(0.0, 1.0, s));
  return mix(turned, vec3(${LEAF_DEAD}) * detail, mark.b * strength);
}
`;
function leafTint(base, c, mark, strength){
  const s = (mark[0] * 2 - 1) * strength, green = THREE.MathUtils.clamp((c[1] / Math.max(c[0], 1e-4) - .3) / .9, 0, 1), dead = mark[2] * strength;
  const detail = base.reduce((t, v, k) => t + v / Math.max(c[k], 1e-4), 0) / 3, gain = [-1.1 * green, 1.3 - .6 * green, .5], gold = .8 * (1 - green) * THREE.MathUtils.smoothstep(s, 0, 1);
  return base.map((v, k) => (v * Math.exp(gain[k] * Math.min(s, 0)) * (1 - gold) + LEAF_GOLD[k] * detail * gold) * (1 - dead) + LEAF_DEAD[k] * detail * dead);
}
// 移り変わりの強さ。色づき始めてから強くなる
const leafTintStrength = () => THREE.MathUtils.smoothstep(autumnOf(P), .05, .4);
// 葉を透ける光の色。緑の葉は黄緑に、紅葉は赤と橙に透ける
function autumnGlow(){
  const a = THREE.MathUtils.smoothstep(autumnOf(P), .15, .6);
  U.uGlow.value.lerp(new THREE.Vector3(1.3, .85, .45), a);
  U.uTint.value = leafTintStrength();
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
