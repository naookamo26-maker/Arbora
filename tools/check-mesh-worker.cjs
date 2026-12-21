// 枝メッシュを別スレッド（src/worker/mesh.js）で作っても形が変わらないことを確かめる。
// 別スレッドへは木（structuredClone）と P の値しか渡せないので、新しく読み込んだ別の実行環境で
// 同じ手順（growthFns で関数を戻す → derive → windRigOf → buildBranches → woodRenderUV）を踏み、
// 同じスレッドで作ったものと頂点が一致するかを比べる。
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '../src/js/');
const code = fs.readdirSync(dir).filter(n => /^0[1-8]/.test(n)).sort().map(n => fs.readFileSync(dir + n, 'utf8')).join('\n');
const load = () => new Function('THREE', code + '\nreturn {P,derive,generate,buildBranches,woodDisplayGeometry,windRigOf,speciesDefaults,growthFns};')(require('three'));
const hash = g => Object.entries(g.attributes).map(([k, a]) => k + a.array.length + ':' + a.array.reduce((s, v, i) => s + v * ((i % 7) + 1), 0).toFixed(3)).join(' ') + ' idx' + g.index.count;
let ok = true;
for (const [sp, age] of [['ケヤキ', 25], ['マツ', 30], ['サクラ', 30], ['スギ', 30]]) {
  const A = load(), W = load();
  Object.assign(A.P, { species: sp }, A.speciesDefaults(sp), { age });
  const Q = A.derive(A.P), t = A.generate(Q);
  const sent = structuredClone(t), p = structuredClone(A.P);   // 別スレッドへ送れる形か（関数が残っていると例外）
  t.rig = A.windRigOf(t);
  const local = hash(A.woodDisplayGeometry(A.buildBranches(t, Q)));
  Object.assign(W.P, p); if (sent.growth) W.growthFns(sent.growth);
  sent.rig = W.windRigOf(sent);
  const remote = hash(W.woodDisplayGeometry(W.buildBranches(sent, W.derive(W.P))));
  const same = local === remote; ok &&= same;
  console.log(sp, age + '年', same ? '一致' : '不一致');
}
if (!ok) { console.error('別スレッドで作った枝メッシュが一致しません'); process.exit(1); }
console.log('別スレッドの枝メッシュ OK');
