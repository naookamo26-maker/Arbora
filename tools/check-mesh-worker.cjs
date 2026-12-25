// 枝メッシュを別スレッド（src/worker/mesh.js）で作っても形が変わらないことを確かめる。
// 別スレッドへは木（structuredClone）と P の値しか渡せないので、新しく読み込んだ別の実行環境で
// 同じ手順（growthFns で関数を戻す → derive → windRigOf → buildBranches → woodRenderUV）を踏み、
// 同じスレッドで作ったものと頂点が一致するかを比べる。
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '../src/js/');
const code = fs.readdirSync(dir).filter(n => /^0[1-8]/.test(n)).sort().map(n => fs.readFileSync(dir + n, 'utf8')).join('\n');
const load = () => new Function('THREE', code + '\nreturn {P,derive,generate,buildBranches,woodMaterialGeometry,windRigOf,speciesDefaults,growthFns,leafMatrices,skeletonMatrices};')(require('three'));
const hash = g => Object.entries(g.attributes).map(([k, a]) => k + a.array.length + ':' + a.array.reduce((s, v, i) => s + v * ((i % 7) + 1), 0).toFixed(3)).join(' ') + ' idx' + g.index.count;
let ok = true;
for (const [sp, age] of [['ケヤキ', 25], ['マツ', 30], ['サクラ', 30], ['スギ', 30], ['モミジ', 30]]) {
  const A = load(), W = load();
  Object.assign(A.P, { species: sp }, A.speciesDefaults(sp), { age });
  const Q = A.derive(A.P), t = A.generate(Q);
  const sent = structuredClone(t), p = structuredClone(A.P);   // 別スレッドへ送れる形か（関数が残っていると例外）
  t.rig = A.windRigOf(t);
  const local = hash(A.woodMaterialGeometry(t,Q));
  Object.assign(W.P, p); if (sent.growth) W.growthFns(sent.growth);
  sent.rig = W.windRigOf(sent);
  const remote = hash(W.woodMaterialGeometry(sent,W.derive(W.P)));
  const same = local === remote; ok &&= same;
  console.log(sp, age + '年', same ? '一致' : '不一致');
}
/* 候補の一覧：Worker（src/worker/mesh.js）をそのまま動かし、粗い絵のあとで仕上げた骨格が、はじめから作った骨格と一致するか。
   苔も、Worker で作ったものとこのスレッドで作ったものを比べる */
{
  const THREE = require('three'), out = [], moss = fs.readFileSync(dir + '125-moss-geometry.js', 'utf8');
  const W = new Function('THREE', 'postMessage', 'onmessage', code + moss + fs.readFileSync(path.join(dir, '../worker/mesh.js'), 'utf8') + '\nreturn {onmessage,P,speciesDefaults};')(THREE, m => out.push(structuredClone(m)));
  const ask = data => { out.length = 0; W.onmessage({ data: structuredClone(data) }); const bad = out.find(m => m.error); if (bad) throw Error(bad.error); return out.slice(); };
  const seeds = [3, 9], A = load();
  for (const [sp, age] of [['サクラ', 20], ['マツ', 25], ['スギ', 20], ['モミジ', 20]]) {
    const p = { ...A.P, ...A.speciesDefaults(sp), species: sp, age }, run = age, base = { thumb: true, leaf: true, run };
    const rough = seeds.map(seed => ask({ ...base, id: seed, p: { ...p, seed }, rough: true }));   // 全部を粗く作ってから仕上げる
    seeds.forEach((seed, k) => {
      const first = rough[k][0], fine = first.last === 'later' ? ask({ ...base, id: seed, p: { ...p, seed }, rough: false })[0] : first;
      Object.assign(A.P, p, { seed });
      const want = structuredClone(A.generate(A.derive(A.P))), same = require('util').isDeepStrictEqual(fine.tree, want);
      ok &&= same && fine.last === 'done' && first.seg.length > 0;
      console.log('候補', sp, 'シード' + seed, first.last === 'later' ? '粗い絵 → 仕上げ' : '1回で仕上げ', same ? '一致' : '不一致');
    });
  }
  // 本番の骨格（grow）も Worker で作る。続けて年を変え、成長の結果を使い回したときも一致するか。葉の配置の数も見る
  for (const [sp, age] of [['サクラ', 20], ['サクラ', 22], ['ケヤキ', 20], ['マツ', 25], ['スギ', 20]]) {
    const p = { ...A.P, ...A.speciesDefaults(sp), species: sp, age, seed: 5 };
    const made = ask({ id: 1, grow: true, p, leaf: true })[0], B = load();
    Object.assign(B.P, p);
    const Q = B.derive(B.P), want = B.generate(Q);
    B.skeletonMatrices(want, Q);   // 簡易表示の根を育てると、木に mainRoots が付く
    const n = B.leafMatrices(want, Q).length;
    const same = require('util').isDeepStrictEqual(made.tree, structuredClone(want)) && made.pack.count === n && made.pack.m.length === 16 * n && made.count > 0;
    ok &&= same;
    console.log('骨格', sp, age + '年', same ? '一致' : '不一致');
  }
  const p = { ...A.P, ...A.speciesDefaults('スギ'), species: 'スギ', age: 40, seed: 3 };
  Object.assign(A.P, p);
  const Q = A.derive(A.P), t = A.generate(Q), field = Uint8Array.from({ length: 4 * 16 * 16 }, (_, i) => i * 37 % 256);
  const args = [field, 40, 3, 4, { height: 1.8, density: 1, fullAge: 50, dryRidge: .9 }];
  ask({ id: 1, tree: structuredClone(t), p, keep: true });
  const made = ask({ id: 2, of: 1, moss: args })[0].geo;
  t.rig = A.windRigOf(t);
  const local = new Function('THREE', moss + '\nreturn buildOpaqueMoss;')(THREE)(A.woodMaterialGeometry(t, Q), ...args);
  const same = made.index.length > 0 && hash({ attributes: made.attrs, index: { count: made.index.length } }) === hash(local);
  ok &&= same;
  console.log('苔', same ? '一致' : '不一致');
}
if (!ok) { console.error('別スレッドで作った形が一致しません'); process.exit(1); }
console.log('別スレッドの枝メッシュ・候補・苔 OK');
