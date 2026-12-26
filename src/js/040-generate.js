/* ---------- 光と日陰：日当たりの悪い枝を枯れ落とす ----------
   葉のある枝先が、その下の空間に影を落とすとみなす（下に向かって広がるピラミッド状の影）。
   影を立体格子に足し合わせ、各枝の日当たりを求める。日当たりの平均が低い側枝は枯れて落ちる。
   樹齢が高いほど落ちやすくし、内側や下側の枝が抜けて、外側に葉の塊が残る樹冠に育てる。 */
function lightPrune(T, p){
  const { px, py, pz, par, kids } = T, n = px.length;
  const tips = new Int32Array(n);
  for (let i = n - 1; i >= 0; i--) { if (!kids[i].length) tips[i] = 1; if (i > 0) tips[par[i]] += tips[i]; }
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, px[i]); x1 = Math.max(x1, px[i]); y0 = Math.min(y0, py[i]); y1 = Math.max(y1, py[i]); z0 = Math.min(z0, pz[i]); z1 = Math.max(z1, pz[i]); }
  const cs = Math.max(p.seg * 2.5, 0.3), Q = 6;
  x0 -= cs * Q; z0 -= cs * Q; y0 -= cs * Q;
  const NX = Math.ceil((x1 - x0) / cs) + Q + 1, NY = Math.ceil((y1 - y0) / cs) + 2, NZ = Math.ceil((z1 - z0) / cs) + Q + 1;
  const S = new Float32Array(NX * NY * NZ);
  const vi = i => [Math.floor((px[i]-x0)/cs), Math.floor((py[i]-y0)/cs), Math.floor((pz[i]-z0)/cs)];
  const caster = i => i > 0 && tips[i] <= 3;
  // 枝先が多く集まっていても、ひとつの格子の影は1つ分として数える（葉の有無だけを見る）
  const occ = new Uint8Array(NX * NY * NZ);
  for (let i = 1; i < n; i++) if (caster(i)) { const [a, b, c] = vi(i); occ[(b * NZ + c) * NX + a] = 1; }
  for (let v = 0; v < occ.length; v++) {
    if (!occ[v]) continue;
    const a = v % NX, c = Math.floor(v / NX) % NZ, b = Math.floor(v / (NX * NZ));
    for (let q = 1; q <= Q; q++) {
      const yy = b - q; if (yy < 0) break;
      const w = Math.pow(0.5, q);
      for (let ddx = -q; ddx <= q; ddx++) for (let ddz = -q; ddz <= q; ddz++) {
        const xx = a + ddx, zz = c + ddz;
        if (xx < 0 || zz < 0 || xx >= NX || zz >= NZ) continue;
        S[(yy * NZ + zz) * NX + xx] += w;
      }
    }
  }
  // 各枝先の日当たり（0〜1）：その格子に上から落ちる影が多いほど暗い
  let maxS = 1e-6; for (let v = 0; v < S.length; v++) if (occ[v] && S[v] > maxS) maxS = S[v];
  const sumE = new Float32Array(n), cnt = new Float32Array(n), E = new Float32Array(n).fill(1), Es = [];
  for (let i = 1; i < n; i++) if (caster(i)) { const [a, b, c] = vi(i); E[i] = 1 - S[(b * NZ + c) * NX + a] / maxS; Es.push(E[i]); }
  for (let i = n - 1; i >= 1; i--) {
    if (caster(i)) { sumE[i] += E[i]; cnt[i] += 1; }
    sumE[par[i]] += sumE[i]; cnt[par[i]] += cnt[i];
  }
  // 主幹（最も枝先の多い子をたどる）は落とさない
  const keepTrunk = new Uint8Array(n); let k = 0; keepTrunk[0] = 1;
  while (kids[k].length) { let b = kids[k][0]; for (const c of kids[k]) if (tips[c] > tips[b]) b = c; k = b; keepTrunk[k] = 1; }
  // 日当たりの下位から何割を「日陰」とみなすか。樹齢が高いほど多くの枝が落ちる
  Es.sort((a, b) => a - b);
  const frac = p.prune * (0.08 + 0.3 * p.g) * (p.conifer ? 0.6 : 1);
  const theta = Es.length ? Es[Math.min(Es.length - 1, Math.floor(Es.length * frac))] : 0;
  const dead = new Uint8Array(n);
  for (let i = 1; i < n; i++) {
    if (dead[par[i]]) { dead[i] = 1; continue; }
    if (keepTrunk[i] || !cnt[i]) continue;
    if (kids[par[i]].length > 1 && sumE[i] / cnt[i] < theta) dead[i] = 1;
  }
  // 生き残った節点だけで木を組み直す
  const map = new Int32Array(n).fill(-1), U2 = newTree();
  U2.light = [];
  U2.storm=new Map(); U2.limb=new Map();
  for (let i = 0; i < n; i++) {
    if (dead[i]) continue;
    map[i] = U2.add(px[i], py[i], pz[i], i ? map[par[i]] : -1, T.dx[i], T.dy[i], T.dz[i]);
    if(T.storm?.has(i)) U2.storm.set(map[i],T.storm.get(i));
    if(T.limb?.has(i)) U2.limb.set(map[i],T.limb.get(i));
    U2.light.push(cnt[i] ? sumE[i] / cnt[i] : 1);
  }
  U2.scars=remapScars(T,map);
  return U2;
}

let simCache = null;
const S0 = p => SPECIES[p.species];
/* ---------- 年ごとの形の履歴（古い枝の形を固定する） ----------
   幹の曲がりや枝の垂れなどの仕上げは、その年の樹齢・高さ・太さから木全体へかけ直す。そのままだと、
   太さの順位や「どれが幹の続きか」が変わった年に、何十年も前の幹や枝まで動いてしまう（樹齢を動かすと幹がぶれる）。
   広葉樹は、シミュレーションの節ごとに「親から見た向きと長さ」を1年ずつ覚えておき、
   新しい枝はその年の形にすぐ合わせ、古い枝ほどゆっくりとしか変わらないようにする（年を重ねた材は形を変えにくい）。
   どの樹齢でも1年目から順に積み上げた結果なので、樹齢を少しずつ動かしても、直接その樹齢を作っても同じ木になる。 */
// 形の仕上げに使う値のうち、シミュレーションのキーに入っていないもの。変わったら履歴を作り直す
const simKeyOf = p => JSON.stringify(p.sim, (k, v) => typeof v === 'function' ? String(v) : v) + p.density;
const woodKeyOf = p => simKeyOf(p) + JSON.stringify([p.tilt.lean, p.tilt.sway, p.tilt.dir, p.trunkThick, p.twig]);
// 枝齢 young 年の節が、1年でその年の形へ近づく割合。当年〜1年目の枝は1（その年の形のまま）
const woodFollow = young => young <= 1 ? 1 : 0.12 + 0.88 * Math.exp(-(young - 1) / 2);
// 履歴 W.e：シミュレーションの節ごとの「親から見た向き」(単位ベクトル x,y,z) と長さ。まだ一度も形を持っていない節は NaN
function settleWood(t, W){
  const { n, px, py, pz, par, dx, dy, dz, src, young } = t;
  if (!src) return;
  let need = 0;
  for (let i = 0; i < n; i++) if (src[i] != null && src[i] >= need) need = src[i] + 1;
  if (W.e.length < need * 4) { const e = new Float32Array(Math.max(need * 4, W.e.length * 2)).fill(NaN); e.set(W.e); W.e = e; }
  const E = W.e, ox = Float32Array.from(px), oy = Float32Array.from(py), oz = Float32Array.from(pz);
  // 樹頂へ続く芯が上を向き直すときは、あて材で早く立ち直るので早めにその年の形へ合わせる（遅らせると、芯が交代した木の背が低くなる）
  const leader = new Uint8Array(n);
  let top = 0; for (let i = 1; i < n; i++) if (py[i] > py[top]) top = i;
  for (let i = top; i > 0; i = par[i]) leader[i] = 1;
  const c = new THREE.Vector3(), e = new THREE.Vector3(), d = new THREE.Vector3(), turn = new THREE.Quaternion();
  for (let i = 1; i < n; i++) {
    const q = par[i], s = src[i];
    c.set(ox[i] - ox[q], oy[i] - oy[q], oz[i] - oz[q]);
    e.copy(c);
    if (s != null) {
      // 向きと長さを、去年の形からその年の形へ近づける
      const l = c.length(), k4 = 4 * s;
      if (E[k4] === E[k4] && l > 1e-9) {   // NaN でなければ履歴がある
        const f = leader[i] && c.y / l > E[k4 + 1] + 0.02 ? Math.max(0.45, woodFollow(young[i])) : woodFollow(young[i]);
        e.set(E[k4] + (c.x / l - E[k4]) * f, E[k4 + 1] + (c.y / l - E[k4 + 1]) * f, E[k4 + 2] + (c.z / l - E[k4 + 2]) * f);
        const m = e.length(), len = E[k4 + 3] + (l - E[k4 + 3]) * f;
        if (m > 1e-9) e.multiplyScalar(len / m); else e.copy(c);
      }
      const el0 = e.length();
      if (el0 > 1e-9) { E[k4] = e.x / el0; E[k4 + 1] = e.y / el0; E[k4 + 2] = e.z / el0; E[k4 + 3] = el0; }
    }
    px[i] = px[q] + e.x; py[i] = py[q] + e.y; pz[i] = pz[q] + e.z;
    // 節の向きも、その年の形からのずれと同じだけ回す
    const cl = c.length(), el = e.length();
    if (cl > 1e-9 && el > 1e-9 && c.distanceToSquared(e) > 1e-12) {
      turn.setFromUnitVectors(c.divideScalar(cl), e.divideScalar(el));
      d.set(dx[i], dy[i], dz[i]).applyQuaternion(turn);
      dx[i] = d.x; dy[i] = d.y; dz[i] = d.z;
    }
  }
  if (t.supportLimit) supportSettled(t, t.supportLimit);
}
// 形を履歴に合わせると横枝が少し長くなることがある。節は動かさず、細長すぎる横枝（長さ÷直径が limit 超え）だけ太らせる
function supportSettled(t, limit){
  const { n, px, py, pz, par, rad, order, broken } = t, reach = new Float64Array(n);
  for (let i = n - 1; i > 0; i--) {
    const q = par[i], run = reach[i] + Math.hypot(px[i] - px[q], py[i] - py[q], pz[i] - pz[q]);
    reach[q] = Math.max(reach[q], run);
    if (order[i] && run > 1.2 && !broken?.has(i)) rad[i] = Math.max(rad[i], run / (2 * limit));
  }
  for (let i = n - 1; i > 0; i--) if (rad[par[i]] < rad[i]) rad[par[i]] = rad[i];
}
// 1年目から p.age-1 年目までの履歴を用意する。年ごとの履歴を控えておくので、樹齢を下げたときは控えから戻す。
// 樹齢を上げたときは続きの年だけ計算する（シミュレーションも続きから計算するので軽い）
function woodHistory(p){
  const key = woodKeyOf(p);
  let W = simCache && simCache.wood;
  if (!W || W.key !== key) W = { key, year: 0, e: new Float32Array(0), snaps: [] };
  if (W.year >= p.age) {
    const y = p.age - 1;
    W.e = y > 0 ? W.snaps[y].slice() : new Float32Array(0);
    W.year = y; W.snaps.length = y + 1;
  }
  while (W.year < p.age - 1) {
    const y = W.year + 1;
    settleWood(shapeYear(derive({ ...p, age: y })), W);
    W.year = y; W.snaps[y] = W.e.slice();
  }
  return W;
}
// シミュレーションの主軸（ord 0）の長さ。幹の曲線の編集（155）で、幹をどこまで主軸とみなすかに使う
function axisLength(st, age){
  const { T } = st, on = i => T.born[i] <= age && T.dead[i] > age;
  let length = 0;
  for (let i = 0; i >= 0 && on(i);) {
    const next = T.next[i];
    if (!(next >= 0 && T.ord[next] === 0 && on(next))) break;
    length += Math.hypot(T.px[next] - T.px[i], T.py[next] - T.py[i], T.pz[next] - T.pz[i]); i = next;
  }
  return length;
}
// 成長を計算し、樹形を仕上げる。ここまでの骨格を保存ファイルに控える（041-grown-tree）。
// quick：スライダーをドラッグしている間の簡易表示。形の履歴を作り直す必要があるときは、履歴なしのその年の形で見せる
function raiseTree(p, quick){
  let tree;
  if (p.conifer) tree = shapeYear(p);
  else {
    const W = quick && !(simCache?.wood?.key === woodKeyOf(p) && simCache.wood.snaps[p.age - 1 || 0]) ? null : woodHistory(p);
    tree = shapeYear(p);
    if (W) {
      settleWood(tree, W);
      W.year = p.age; W.snaps[p.age] = W.e.slice();
      simCache.wood = W;
    }
  }
  settleLean(tree, p);
  const src=tree.src;
  delete tree.supportLimit;
  if (!p.conifer) tree.axisLength = axisLength(simCache.st, p.age);
  if(!p.sim?.tc) limitBranchLoops(tree);
  if(p.species==='マツ' && !p.sim?.tc) {
    freePineCrotches(tree); clearPineForks(tree); posePineTrunk(tree,p.age);
    steerPineLimbs(tree);   // 主枝の交差を先に解く。後に回すと、寝かせた枝を避けて樹頂の枝まで大きく倒れることがある
    uncurlPineLimbs(tree); openPineLoops(tree); levelPineLimbs(tree,p.age,p.seed); shortenPineLimbs(tree,p.age,p.seed); fillPineGaps(tree,p.age,p.seed); joinPineIslands(tree,p);
  }
  if(p.species==='マツ'){ easeThickTurns(tree,!!p.sim?.tc); layPads(tree,THREE.MathUtils.smoothstep(p.age,8,22),p.seed,PINE_PADS); trimLimbArea(tree); supportSettled(tree,80); taperPineStubs(tree); }   // 広げた分だけ細長くなった横枝を太らせる
  if(p.species==='サクラ' && !p.sim?.tc){
    poiseCherry(tree,p);
    gatherCrown(tree,.7*THREE.MathUtils.smoothstep(p.age,12,35),p.sim?.forkH||0,.5);   // 1本だけ長く飛び出す枝を、樹冠の輪郭の近くまで縮める
    fadeStubs(tree);
    fitCherry(tree,p);
    const old=THREE.MathUtils.smoothstep(p.age,35,70);
    unhookLimbs(tree,.85*old,1.04,1.2,10);
    fanTwigs(tree,old,p.seed);
    gatherCrown(tree,.8*old,p.sim?.forkH||0,.5);   // 伸びた枝で1本だけ梢が離れるので、もう一度輪郭へ寄せる
    balanceCherry(tree,p);
    fillCherryCrown(tree,p);
    taperCherry(tree,old);
  }
  if(p.species==='マツ') dropBareTwigs(tree,p);
  // 桜は手首より細い枝まで丸める。角ばった折れは、花も付かない小枝にだけ残す。
  if(p.species==='サクラ') easeThickTurns(tree,!!p.sim?.tc,.012,.03);
  // ケヤキは幹の続きのような太い主枝だけを丸める。節ごとに折れたままだと、老木で腸詰めのように見える。
  if(p.species==='ケヤキ') easeThickTurns(tree,!!p.sim?.tc,.05,.12,false);
  if(p.species==='ケヤキ'){
    combLimbs(tree,THREE.MathUtils.smoothstep(p.age,15,60),!!p.sim?.tc);
    gatherCrown(tree,THREE.MathUtils.smoothstep(p.age,50,80),p.sim?.forkH||0,.6);
    if(!p.sim?.tc) unhookLimbs(tree);
    // 輪郭へ寄せると枝先の偏りが少し戻るので、2回繰り返す
    const loose=p.sim?.tc ? 0 : THREE.MathUtils.smoothstep(p.age,50,90);
    const rest={px:tree.px.slice(),py:tree.py.slice(),pz:tree.pz.slice()};
    for(let pass=0;pass<2;pass++){
      fanCrown(tree,p);
      loosenCrown(tree,loose,p.sim?.forkH||0);
      domeZelkova(tree,p);
    }
    if(!p.sim?.tc) carryTwigs(tree,rest);
    // 輪郭へ広げると、葉の少ない枝も伸びて1本だけ飛び出すので、周りの茂みへもう一度寄せる
    gatherCrown(tree,.8*THREE.MathUtils.smoothstep(p.age,20,45),p.sim?.forkH||0,.6);
    if(!p.sim?.tc) unhookLimbs(tree);
    curveTwigs(tree,p);
    if(!p.sim?.tc) easeTwigs(tree,THREE.MathUtils.smoothstep(p.age,4,14),p.sim?.forkH||0);
  }
  if(p.species==='モミジ'){
    if(!p.sim?.tc) drawInCrown(tree,1-.36*THREE.MathUtils.smoothstep(p.age,5,22));
    if(!p.sim?.tc){
      gatherCrown(tree,.75*THREE.MathUtils.smoothstep(p.age,10,25),p.sim.forkH,.5);
      fadeStubs(tree);
    }
    easeThickTurns(tree,!!p.sim?.tc,.012,.03);
    layPads(tree,THREE.MathUtils.smoothstep(p.age,6,18),p.seed,MAPLE_PADS);
    if(!p.sim?.tc) easeTwigs(tree,THREE.MathUtils.smoothstep(p.age,4,14),p.sim?.forkH||0,-Infinity);
    tierCrown(tree,.8*THREE.MathUtils.smoothstep(p.age,8,18),p.sim?.forkH||0,p.seed);
  }
  massTwigs(tree,p,src);
  witherLimbs(tree,p);
  return tree;
}
// 骨組みの控えがあれば成長を計算せずに使い、高さ・幅の倍率と、手で直した形を重ねる
function generate(p, quick = false){
  const kept=grownFor(p), grown=kept || {key:grownKey(p),...packGrown(raiseTree(p,quick))}, tree=unpackGrown(grown);
  if(!quick) tree.grown=grown;   // 保存と自動保存で使う（140 の grownNow）
  const rest={px:Float32Array.from(tree.px),py:Float32Array.from(tree.py),pz:Float32Array.from(tree.pz)};
  sculptTree(tree,p);
  tree.lean=measureLean(tree,p.species);
  const monitor=p.useTrunkCurve && p.trunkCurve && (p.trunkProfile?.some(q=>q[1] || q[2]) ||
    (p.trunkCurveMode==='bend' && p.trunkCurveRest && p.trunkCurve.some((q,i)=>q.some((x,k)=>x!==p.trunkCurveRest[i][k]))));
  const before=monitor && {px:tree.px.slice(),py:tree.py.slice(),pz:tree.pz.slice()};
  trunkBend(tree,p);
  applyTrunkProfile(tree,p);
  if(before) tree.contacts=editedLimbContacts(tree,before);
  shapeTree(tree,p,rest);
  agedWood(tree,p);
  return tree;
}
// その年の樹齢の値で、骨格と仕上げの形を作る（年をまたいだ形の履歴は generate で重ねる）
function shapeYear(p){
  let T;
  if (p.conifer) { T = growConifer(p, rng(p.seed)); if (p.prune > 0) T = lightPrune(T, p); if(p.breakage) T=breakCedar(T); }
  else {
    // シミュレーション結果は使い回す。樹齢を上げたときは続きの年だけ計算する
    const key = simKeyOf(p);
    if (!simCache || simCache.key !== key) simCache = { key, st: null };
    simCache.st = simBroadleaf(p.sim, p.age, simCache.st);
    T = viewAt(simCache.st, p.age);
  }
  shapeHabit(T,p);
  if(p.species==='マツ') T=shortenPineSnags(T,p);
  const light = T.light || null;
  const { px, py, pz, par, dx, dy, dz, kids } = T;
  // パイプモデル：親の断面積は子の和（r^e = Σ r_child^e）
  // 後段の対数補正で指数は相殺される。主軸を選ぶときの重みは従来値に固定。
  const pipeExponent = 2.3;
  const n = px.length;
  const rad = new Float32Array(n), tips = new Int32Array(n), cont = new Int32Array(n).fill(-1);
  for (let i = n - 1; i >= 0; i--) {
    if (!kids[i].length) { const wound=T.broken?.get(i);
      rad[i]=p.twig*(wound ? Math.min(9,Math.sqrt(wound.load)) : 1); tips[i] = 1; continue; }
    let s = 0, t = 0, best = -1, br = -1;
    // 続きの枝：太い子を選ぶ。ただし太さが近いときは、親の向きに近い（まっすぐ続く）子を選ぶ。
    // 太さだけで選ぶと、ほぼ同じ太さの分かれ目ごとに左右へ乗り移り、枝が節ごとにジグザグに見えるため
    const pq = par[i], ax = pq >= 0 ? px[i] - px[pq] : 0, ay = pq >= 0 ? py[i] - py[pq] : 1, az = pq >= 0 ? pz[i] - pz[pq] : 0, al = Math.hypot(ax, ay, az) || 1;
    for (const c of kids[i]) { s += Math.pow(rad[c], pipeExponent); t += tips[c];
      const cx = px[c] - px[i], cy = py[c] - py[i], cz = pz[c] - pz[i], cl = Math.hypot(cx, cy, cz) || 1, al2 = (ax * cx + ay * cy + az * cz) / (al * cl);
      const sc = rad[c] * (0.8 + 0.2 * al2); if (sc > br) { br = sc; best = c; } }
    rad[i] = Math.pow(s, 1 / pipeExponent); tips[i] = t; cont[i] = best;
  }
  // 樹齢に応じた幹の太さに合わせる。太い部分ほど大きく、枝先はそのままになるように対数で補間する
  const target = p.conifer ? 0.85 * (0.05 + 0.42 * Math.pow(p.g, 1.5)) * (S0(p).trunk ?? 1) : (0.03 + 0.5 * Math.pow(p.g, 1.3)) / 0.39 * (S0(p).dbh ?? 0.78) / 2;   // dbh：樹齢60年の胸高直径（m）。実測・資料の値（HANDOFF.md 参照）
  if (rad[0] > p.twig * 1.01) {
    const L0 = Math.log(rad[0] / p.twig), Lt = Math.log(target / p.twig);
    for (let i = 0; i < n; i++) if (rad[i] > p.twig) rad[i] = p.twig * Math.exp(Math.log(rad[i] / p.twig) / L0 * Lt);
  }
  // 長い枝ほど太くする：枝の長さ ÷ 半径 が一定以上にならないようにする（細くて極端に長い枝を防ぐ）
  const Lm = new Float32Array(n);
  for (let i = n - 1; i > 0; i--) { const q = par[i]; Lm[q] = Math.max(Lm[q], Lm[i] + Math.hypot(px[i]-px[q], py[i]-py[q], pz[i]-pz[q])); }
  for (let i = 1; i < n; i++) rad[i] = Math.min(Math.max(rad[i], Lm[i] / 140), rad[par[i]]);
  // 太さのメリハリ：太い主枝は少し太く(最大1.15倍)、中くらい〜細い枝ほど細くする（幹比の1.3乗）。
  // 実際の木では、数本の太い枝と多数の髪のように細い小枝の差が大きい（枝先は直径数mm）
  // 幹から直接出る枝（1段目）は細くせず太めに、2段目は中間、3段目以降は細くする
  { const R0 = rad[0], floor = p.twig * 0.6, lev = new Uint8Array(n), fork = !p.conifer && p.sim && p.sim.forkH > 0;
    for (let i = 1; i < n; i++) lev[i] = Math.min(3, lev[par[i]] + (cont[par[i]] === i ? 0 : 1));
    for (let i = 1; i < n; i++) {
      const x = rad[i] / R0, L = lev[i];
      // ほうき形（ケヤキ）の主枝は幹の続きなので、先のほうまで太さを保つ
      const f = L === 0 ? x : L === 1 ? (fork ? Math.min(0.85, 1.5 * Math.pow(x, 0.85)) : Math.min(0.8, x * 1.45)) : L === 2 ? (fork ? Math.min(0.6, x * 1.3) : Math.min(x * 1.15, 1.1 * Math.pow(x, 1.1))) : Math.min(x * 1.15, 1.23 * Math.pow(x, 1.3));
      rad[i] = Math.max(floor, R0 * f);
    }
    for (let i = 1; i < n; i++) rad[i] = Math.min(rad[i], rad[par[i]]); }
  // スギの横枝は幹に比べて細い（長さの約125分の1）。太いままだと付け根のふくらみが並び、幹が根元より太く見える。
  // 幹は枝のない所でも上へ少しずつ細くなり、樹冠の中の太さへ続く。
  if(p.conifer){
    const crown=.13*THREE.MathUtils.smoothstep(p.age,4,20)+.09*THREE.MathUtils.smoothstep(p.age,40,100), axis=new Uint8Array(n);
    const old=THREE.MathUtils.smoothstep(p.age,60,100);   // 老木は残った下枝が太る
    for(let i=0;i>=0;i=cont[i]) axis[i]=1;
    // 梢の太さは山形県のスギの細り式（相対高と、梢から9/10の高さの直径に対する比）を上限にする。
    // 枝の太さを足し上げるだけだと、老木の梢が実測の2倍まで太くなる。老木は梢の伸びが止まるので、少し太く残す。
    const above=y=>{ const x=THREE.MathUtils.clamp(1-y/p.H,.02,1); return ((1.4159*x-2.7159)*x+2.4019)*x; };
    let base=0; while(cont[base]>=0 && py[base]<.1*p.H) base=cont[base];
    const limit=y=>rad[base]*above(y)*(1.03+.22*old*THREE.MathUtils.smoothstep(y/p.H,.5,.9));
    const mature=THREE.MathUtils.smoothstep(p.age,20,50), top=new Float32Array(n).fill(Infinity);
    for(let i=cont[base];i>=0;i=cont[i]) top[i]=THREE.MathUtils.lerp(rad[i],Math.min(rad[i],limit(py[i])),mature);
    for(let i=1;i<n;i++){
      if(axis[i]) rad[i]*=1-crown*Math.min(1,py[i]/Math.max(1,p.clear))*THREE.MathUtils.smoothstep(p.H-py[i],0,.5*p.H);
      else rad[i]=Math.max(p.twig*.6,Math.min(rad[i],Lm[i]/(125-42*old)+p.twig));
      rad[i]=Math.max(p.twig*.6,Math.min(rad[i],top[i]));
      rad[i]=Math.min(rad[i],rad[par[i]]);
    }
  }
  // 成熟したクロマツは古い軸ほど肥大させる。全体の太さ倍率とは独立し、
  // 母枝から先へ滑らかに減衰させ、先端径を維持する。
  if(p.species==='マツ'){
    const maturity=THREE.MathUtils.smoothstep(p.age,8,57);
    const base=rad[0];
    for(let i=0;i<n;i++){
      const wood=THREE.MathUtils.smoothstep(rad[i]/base,0.06,0.95);
      const old=THREE.MathUtils.smoothstep(T.young[i],3,22);
      rad[i]*=1+maturity*old*(0.19*THREE.MathUtils.smoothstep(rad[i],p.twig,0.055)+0.36*wood);
      // 主幹を保ち、古い横枝にかかる肥大を軽減する。
      if(T.order[i]>0) rad[i]*=1-0.22*maturity*old*THREE.MathUtils.smoothstep(rad[i],0.015,0.11);
      if(i) rad[i]=Math.min(rad[i],rad[par[i]]);
    }
  }
  if(p.species==='マツ'){
    // 太い枝の延長だけをなだらかに絞る。側枝と末端径は独立に保つ。
    for(let i=n-1;i>0;i--){
      const q=par[i];
      if(cont[q]!==i || Lm[i]<0.3 || T.broken.has(i)) continue;
      const transition=THREE.MathUtils.smoothstep(Lm[i],0.3,1.7);
      const support=Math.min(rad[q]*0.72,rad[i]*1.35);
      rad[i]+=transition*Math.max(0,support-rad[i]);
    }
  }
  taperLongLimbs({px,py,pz,par,cont,kids,rad},p.twig);
  // 幹の太さ（倍率）：幹と枝を同じ割合で太く（細く）する。枝先の小枝（太さ twig の数倍まで）だけは元の太さへ戻していく。
  // 幹の太さの目標だけに掛けると、対数の補間で幹ばかり太くなり、枝が細く見えた（ユーザーの指摘）
  { const m = p.trunkThick ?? 1;
    if (Math.abs(m - 1) > 1e-3) for (let i = 0; i < n; i++) rad[i] *= 1 + (m - 1) * THREE.MathUtils.smoothstep(rad[i], p.twig * 1.5, p.twig * 6); }
  if(p.species==="ケヤキ") balanceLimbArea(rad,kids,1.08,1);
  trunkBow({ lean:T.lean, n, px, py, pz, par, dx, dy, dz, cont }, p);
  if(p.species==="マツ") bendOldPine({n,px,py,pz,par,dx,dy,dz,order:T.order},p);
  if(p.species==="サクラ" && !p.sim?.tc) spreadCherryArms({n,px,py,pz,par,dx,dz,cont,rad,kids},p.age);
  if(p.species==="サクラ" || p.species==="マツ") roundGrowthTurns({n,px,py,pz,par,dx,dy,dz,cont,rad},p.species==="マツ",p);
  // 折れと反りを含む実長で支持径を決め、細すぎる横枝は節間を詰める。
  if(p.species==="サクラ" || p.species==="マツ")
    supportLongBranches({px,py,pz,par,cont,rad,order:T.order,broken:T.broken},p.trunkThick??1,p.species==="サクラ" ? .065 : Infinity);
  if(p.species==="サクラ") balanceLimbArea(rad,kids,1.28);
  spaceMainLimbs({n,px,py,pz,par,dx,dy,dz,cont,rad,kids});
  const tree = { src:T.src, limb:T.limb, supportLimit:p.species==='マツ' ? 80 : 0, scars:T.scars||[], broken:T.broken ?? new Map(), n, px, py, pz, par, dx, dy, dz, kids, rad, tips, cont, light, order:T.order, young: T.young || null };
  if(p.species==="サクラ"){ refineCherryDiameter(tree,p.trunkThick??1); taperCherryLimbs(tree,p.age,p.trunkThick??1); }
  // 幹・根の肥大には展開前の生育履歴を使い、樹冠の姿勢で接合部を変えない。
  tree.growth = growthProfile(tree,p);
  if(p.breakage && (p.species==="マツ" || p.species==="サクラ")) retainSnags(tree,T,p);
  if(p.species==="ケヤキ") spreadZelkova(tree,p);
  return tree;
}

/* ---------- 幹のゆるい曲がり ----------
   まっすぐ育つ樹種でも、実際の幹は風や光の偏り、傷の回復などで数度ずつゆるく曲がり、完全な直線にはならない。
   見た目の幹（太い子をたどる筋）に沿って、波長の長い曲がり（樹高の約半分）と短い曲がり（約1/5）を重ね、
   幹の各節でその先の幹を少しずつ回す（幹から出た枝は向きを変えず、付け根と一緒に平行に動く）。成長シミュレーションの後で形だけを変えるので、
   枝ぶり（乱数の並び）は変わらない。曲がりの量は樹種の bow × パラメータの「幹の曲がり」。
   幹の向きの振れは標準で最大 4〜5° ほど。根元 0.5m は曲げない（地面との継ぎ目とルートフレアを崩さない） */
// 樹種名から決まる数（0〜996）
const speciesHash = k => { let h = 7; for (const c of k) h = (h * 31 + c.charCodeAt(0)) % 997; return h; };
function trunkBow(T, p){
  const S = SPECIES[p.species] || {}, amt = (S.bow ?? 1) * swayOf(p);
  if (amt <= 0.001 || T.n < 3) return;
  if (p.tc || (p.sim && p.sim.tc)) return;   // 幹のカーブを指定しているときは、そのカーブの形をそのまま使う（ゆるい曲がりを重ねない）
  const { n, px, py, pz, par, dx, dy, dz, cont } = T;
  const on = new Uint8Array(n); let k = 0, top = 0;
  while (k >= 0) { on[k] = 1; top = Math.max(top, py[k]); k = cont[k]; }
  if (top < 1) return;
  // シードと樹種ごとの位相（乱数列は消費しない）。樹種を混ぜないと、プリセットのシードが同じ樹種（サクラ・ナラ・カエデ・ブナは3）が
  // みな同じ向きに曲がっていた
  const sp = speciesHash(p.species);
  const hs = i => { const h = Math.sin((p.seed + 1) * 78.233 + sp * 0.7071 + i * 12.9898) * 43758.5453; return h - Math.floor(h); };
  const L1 = Math.max(2.5, top * 0.55), L2 = Math.max(1.2, top * 0.21);
  const th1 = 0.075 * amt, th2 = 0.035 * amt;   // 向きの振れ幅（rad）。曲率 = 振れ幅 × 2π/波長
  const ph = [0, 1, 2, 3].map(i => hs(i) * Math.PI * 2), dir1 = hs(4) * Math.PI * 2, dir2 = dir1 + (0.4 + hs(5)) * Math.PI;
  // ケヤキの下幹は根元と分岐を動かさず、中腹で緩く向きを変える。
  const sweep = p.species==='ケヤキ' ? amt*Math.min(0.18,top*0.009) : 0;
  const arcHeight = Math.min(4.5,top*0.24);
  // 受光の偏りで下幹を弓なりにし、分岐前で元の軸へ戻す。
  const lean = T.lean;
  const offset = s => s < arcHeight*0.62 ? 0.5*sweep*Math.sin(Math.PI*s/(arcHeight*0.62))**2 : 0;
  function drift(s){
    return s<arcHeight ? sweep*Math.sin(Math.PI*s/arcHeight)**2 : 0;
  }
  const kap = sAlong => {
    const a = th1 * 2 * Math.PI / L1 * Math.sin(2 * Math.PI * sAlong / L1 + ph[0]), b = th2 * 2 * Math.PI / L2 * Math.sin(2 * Math.PI * sAlong / L2 + ph[1]);
    const c = 0.5 * th1 * 2 * Math.PI / L1 * Math.sin(2 * Math.PI * sAlong / (L1 * 1.3) + ph[2]);   // 直交する向きにも少し（平面の中だけで曲がらないように）
    return [a * Math.cos(dir1) + b * Math.cos(dir2) - c * Math.sin(dir1), a * Math.sin(dir1) + b * Math.sin(dir2) + c * Math.cos(dir1)];
  };
  const ox = Float32Array.from(px), oy = Float32Array.from(py), oz = Float32Array.from(pz);
  const A = new Float32Array(n * 9); A[0] = A[4] = A[8] = 1;
  const along = new Float32Array(n), Q = new Array(9), C = new Array(9);
  const app = (ai, x, y, z) => [A[ai] * x + A[ai + 1] * y + A[ai + 2] * z, A[ai + 3] * x + A[ai + 4] * y + A[ai + 5] * z, A[ai + 6] * x + A[ai + 7] * y + A[ai + 8] * z];
  for (let i = 1; i < n; i++) {
    const q = par[i], ddx = ox[i] - ox[q], ddy = oy[i] - oy[q], ddz = oz[i] - oz[q], l = Math.hypot(ddx, ddy, ddz);
    if (on[i]) {
      along[i] = along[q] + l;
      // 根元から 0.5〜1.5m で曲がりを効かせ始める
      const w = Math.min(1, Math.max(0, (along[i] - 0.5) / 1.0));
      const [kx, kz] = kap(along[i]), km = Math.hypot(kx, kz), th = km * l * w;
      if (th > 1e-6) {
        // (kx,kz) の向きへ幹を倒す回転。回転軸は水平で、(kz,0,-kx) 方向
        const x = kz / km, z = -kx / km, c = Math.cos(th), sn = Math.sin(th), t = 1 - c;
        Q[0] = t * x * x + c; Q[1] = -sn * z; Q[2] = t * x * z;
        Q[3] = sn * z;        Q[4] = c;       Q[5] = -sn * x;
        Q[6] = t * x * z;     Q[7] = sn * x;  Q[8] = t * z * z + c;
        for (let r = 0; r < 3; r++) for (let cc = 0; cc < 3; cc++) C[r * 3 + cc] = A[q * 9 + r * 3] * Q[cc] + A[q * 9 + r * 3 + 1] * Q[3 + cc] + A[q * 9 + r * 3 + 2] * Q[6 + cc];
        for (let m = 0; m < 9; m++) A[i * 9 + m] = C[m];
      } else A.copyWithin(i * 9, q * 9, q * 9 + 9);
      // 節の回転はその節から先に効かせる（節 i 自身の位置は親の回転で決まる）
      const [ex, ey, ez] = app(q * 9, ddx, ddy, ddz);
      const shift=drift(along[i])-drift(along[q]);
      px[i] = px[q] + ex+shift*Math.cos(dir1+0.95); py[i] = py[q] + ey; pz[i] = pz[q] + ez+shift*Math.sin(dir1+0.95);
      if(lean && sweep){
        const delta=offset(along[i])-offset(along[q]);
        px[i]+=delta*lean.x; pz[i]+=delta*lean.z;
      }
      const d = app(i * 9, dx[i], dy[i], dz[i]), dl = Math.hypot(d[0], d[1], d[2]) || 1;
      dx[i] = d[0] / dl; dy[i] = d[1] / dl; dz[i] = d[2] / dl;
    } else {
      // 幹から出た枝は回さず、付け根の移動分だけ平行に動かす。枝ごと回すと、幹が大きく曲がったとき樹冠の上側の小枝と葉まで
      // 横へ倒れ、上から見て葉が薄くなった（実際の木では、曲がった後に伸びた枝と葉は光の方＝上へ向き直る）
      px[i] = px[q] + ddx; py[i] = py[q] + ddy; pz[i] = pz[q] + ddz;
    }
  }
}


/* ---------- 木全体をカーブに沿って曲げる（幹のカーブの「木全体を曲げる」） ----------
   カーブを作ったときの形（基準：p.trunkCurveRest。今の幹と樹冠の真ん中を通る線）を、編集したカーブ（p.trunkCurve）へ変える。
   空間ごと歪める（ケージ変形）と枝がぐにゃりと曲がって木らしさがなくなるので（ユーザーの指摘）、曲げるのは幹だけにする。
   1. 空間の変形 M を作る：両方のカーブを長さの割合で対応させ、平行移動の枠（ねじれの少ない枠）どうしの回転で、高さごとにずれを置き直す。
      回転は半分だけ（幹が傾いても枝は上へ向き直るので）。基準カーブの先端より上は、先端の向きの延長を基準にする
   2. 幹（根元から太い子をたどる筋）の節だけを M でなめらかに曲げる
   3. 幹以外の枝は、軸（付け根から太い子をたどる1本の枝）ごとに剛体として動かす。付け根は親の動いた位置に付いたまま、
      親の回転を受け継ぎ、さらに「その枝から先の重心」が M で動く先を向くように付け根まわりに回す。枝の形・長さ・分かれ方はそのまま。
      細い枝（先の節が少ない）ほど自分では回さず、親と一緒に動く
   成長シミュレーションは変えないので、点を動かしても速い */
function trunkBend(T, p){
  if (!p.useTrunkCurve || p.trunkCurveMode === 'guide' || !p.trunkCurve || !p.trunkCurveRest || p.trunkCurve.length !== p.trunkCurveRest.length) return;
  const sharp=p.trunkProfile?.map(q=>q[2]/100);
  if(!sharp?.some(Boolean) && p.trunkCurve.every((pt,i)=>pt.every((x,j)=>x===p.trunkCurveRest[i][j]))) return;
  const collar=Math.max(0.32,T.rad[0]*1.65);
  // 幹の太さ（高さごと）。太い所ほど急には曲がらない
  const rAt = trunkRadiusFn(T);
  const LR0 = trunkCurveLen(p.trunkCurveRest); if (LR0 < 0.1) return;
  const N = Math.max(16, Math.min(800, Math.ceil(LR0 / 0.05)));
  const sR = trunkBendPath(p.trunkCurveRest, N, rAt), sC = trunkBendPath(p.trunkCurve, N, rAt, sharp);
  const LR = pathLen(sR), cC = { getLength: () => pathLen(sC) };
  const frames = s => { const Ts = [], Ns = []; for (let i = 0; i <= N; i++) { const a = s[Math.max(0, i - 1)], b = s[Math.min(N, i + 1)]; Ts.push(b.clone().sub(a).normalize()); }
    let n0 = new THREE.Vector3(1, 0, 0); n0.addScaledVector(Ts[0], -n0.dot(Ts[0])).normalize(); if (n0.lengthSq() < 0.5) n0.set(0, 0, 1);
    Ns.push(n0); const q = new THREE.Quaternion();
    for (let i = 1; i <= N; i++) { q.setFromUnitVectors(Ts[i - 1], Ts[i]); Ns.push(Ns[i - 1].clone().applyQuaternion(q)); }
    return Ts.map((t, i) => new THREE.Matrix4().makeBasis(t, Ns[i], new THREE.Vector3().crossVectors(t, Ns[i]))); };
  const fR = frames(sR), fC = frames(sC), I = new THREE.Quaternion();
  const rq = fR.map((m, i) => I.clone().slerp(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().multiplyMatrices(fC[i], m.clone().transpose())), 0.16));
  const ys = new Float32Array(N + 1); let ym = -Infinity; for (let i = 0; i <= N; i++) { ym = Math.max(ym, sR[i].y); ys[i] = ym; }
  const tE = new THREE.Vector3().subVectors(sR[N], sR[N - 1]).normalize(), tEC = new THREE.Vector3().subVectors(sC[N], sC[N - 1]).normalize();
  const lenC = cC.getLength() / LR;
  const n = T.n, mx = new Float32Array(n), my = new Float32Array(n), mz = new Float32Array(n), kk = new Int32Array(n);
  const v = new THREE.Vector3(), base = new THREE.Vector3();
  // 1. 空間の変形 M（各節の行き先と、その高さの回転の番号）
  for (let i = 0; i < n; i++) {
    const y = T.py[i]; let k, ext = 0;
    if (y >= ys[N]) { k = N; ext = tE.y > 0.05 ? (y - sR[N].y) / tE.y : 0; }
    else { let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ys[m] <= y) lo = m; else hi = m; } k = y - ys[lo] > ys[hi] - y ? hi : lo; }
    base.copy(sR[k]).addScaledVector(tE, ext);
    v.set(T.px[i], y, T.pz[i]).sub(base).applyQuaternion(rq[k]).add(sC[k]).addScaledVector(tEC, ext * lenC);
    // 根張りの範囲は固定し、その上で変位を徐々に受け渡す。
    const weight=THREE.MathUtils.smoothstep(y,collar,collar*3.6);
    v.lerp(new THREE.Vector3(T.px[i],y,T.pz[i]),1-weight);
    mx[i] = v.x; my[i] = v.y; mz[i] = v.z; kk[i] = k;
  }
  // 枝ごとの「先の重心」（元の位置と M で動かした位置）と節の数。親は子より番号が小さい
  const cnt = new Float32Array(n), ox = new Float32Array(n), oy = new Float32Array(n), oz = new Float32Array(n), tx = new Float32Array(n), ty = new Float32Array(n), tz = new Float32Array(n);
  for (let i = n - 1; i >= 0; i--) {
    cnt[i] += 1; ox[i] += T.px[i]; oy[i] += T.py[i]; oz[i] += T.pz[i]; tx[i] += mx[i]; ty[i] += my[i]; tz[i] += mz[i];
    const q = T.par[i]; if (q >= 0) { cnt[q] += cnt[i]; ox[q] += ox[i]; oy[q] += oy[i]; oz[q] += oz[i]; tx[q] += tx[i]; ty[q] += ty[i]; tz[q] += tz[i]; }
  }
  // 幹：根元から太い子をたどる筋
  // ただし基準カーブから離れた所（ナラのように、太い子の筋が横へ張り出した枝へ移る所）から先は枝として扱う。
  // 高さだけで曲げると、垂れ下がった枝先が別の高さの枠で動いて、地面まで伸びる線になった
  const trunk = new Uint8Array(n);
  for (let i = 0; i >= 0; i = T.cont[i]) { const k = kk[i]; if (Math.hypot(T.px[i] - sR[k].x, T.pz[i] - sR[k].z) > Math.max(1.0, 4 * T.rad[i]) && T.py[i] <= ys[N]) break; trunk[i] = 1; }
  // 角ばらせた点は、いちばん近い幹の節を角に合わせる。幹の面は、そこで折れる（050）
  sharp?.forEach((s,k)=>{
    if(!s || !k || k===sharp.length-1) return;
    const [x,y,z]=p.trunkCurve[k]; let i=-1, near=Infinity;
    for(let j=T.cont[0];j>=0 && trunk[j];j=T.cont[j]){ const c=sC[kk[j]], d=Math.hypot(c.x-x,c.y-y,c.z-z); if(d<near){ near=d; i=j; } }
    if(i<0 || near>1.5*T.rad[i]+.3) return;
    const c=sC[kk[i]], w=s*THREE.MathUtils.smoothstep(T.py[i],collar,collar*3.6);
    const out=elbowKnee(...[k-1,k,k+1].map(j=>new THREE.Vector3(...p.trunkCurve[j])),T.rad[i]);
    // 近くの節も、離れるほど小さく一緒に動かす。角の節だけを出すと、こぶになる
    const at=j=>new THREE.Vector3(mx[j],my[j],mz[j]), home=at(i), reach=KNEE_REACH*T.rad[i], move=new THREE.Vector3(x-c.x+out.x,y-c.y+out.y,z-c.z+out.z).multiplyScalar(w);
    for(let j=T.cont[0];j>=0 && trunk[j];j=T.cont[j]){ const near=1-at(j).distanceTo(home)/reach; if(near>0){ mx[j]+=move.x*near; my[j]+=move.y*near; mz[j]+=move.z*near; } }
    (T.corner??=new Map()).set(i,w);
  });
  const nx = new Float32Array(n), ny = new Float32Array(n), nz = new Float32Array(n), Q = new Array(n);
  const d0 = new THREE.Vector3(), d1 = new THREE.Vector3(), qf = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    const q = T.par[i];
    if (trunk[i]) { nx[i] = mx[i]; ny[i] = my[i]; nz[i] = mz[i]; Q[i] = rq[kk[i]];
      if(q>=0){
        const step=Math.hypot(T.px[i]-T.px[q],T.py[i]-T.py[q],T.pz[i]-T.pz[q]);
        const delta=v.set(nx[i]-nx[q],ny[i]-ny[q],nz[i]-nz[q]);
        delta.clampLength(0.65*step,1.35*step);
        nx[i]=nx[q]+delta.x; ny[i]=ny[q]+delta.y; nz[i]=nz[q]+delta.z;
      } }   // 2. 幹はなめらかに曲げる
    else if (T.cont[q] === i && !trunk[q]) {                                              // 3. 同じ枝の続き：同じ剛体の動き
      Q[i] = Q[q]; v.set(T.px[i] - T.px[q], T.py[i] - T.py[q], T.pz[i] - T.pz[q]).applyQuaternion(Q[i]);
      nx[i] = nx[q] + v.x; ny[i] = ny[q] + v.y; nz[i] = nz[q] + v.z;
    } else {                                                                              // 3. 枝の付け根：親の回転を受け継ぎ、先の重心が向かう先へ回す
      const c = cnt[i], qp = Q[q];
      d0.set(ox[i] / c - T.px[q], oy[i] / c - T.py[q], oz[i] / c - T.pz[q]).applyQuaternion(qp);
      d1.set(tx[i] / c - nx[q], ty[i] / c - ny[q], tz[i] / c - nz[q]);
      let R = qp;
      if (d0.lengthSq() > 1e-6 && d1.lengthSq() > 1e-6) { qf.setFromUnitVectors(d0.normalize(), d1.normalize()); R = I.clone().slerp(qf, Math.min(0.22, c / 300, 0.20/Math.max(0.001,I.angleTo(qf)))).multiply(qp); }
      Q[i] = R; v.set(T.px[i] - T.px[q], T.py[i] - T.py[q], T.pz[i] - T.pz[q]).applyQuaternion(R);
      nx[i] = nx[q] + v.x; ny[i] = ny[q] + v.y; nz[i] = nz[q] + v.z;
    }
  }
  if(!T.leafRest) saveLeafRest(T);
  for (let i = 0; i < n; i++) {
    T.px[i] = nx[i]; T.py[i] = ny[i]; T.pz[i] = nz[i];
    v.set(T.dx[i], T.dy[i], T.dz[i]).applyQuaternion(Q[i]); T.dx[i] = v.x; T.dy[i] = v.y; T.dz[i] = v.z;
  }
}

/* ---------- 幹のカーブの線（木全体を曲げるとき） ----------
   実際の幹の曲がり方は2通りある。
   ・ゆるい曲がり：傾いた幹が「あて材」で少しずつ起き上がるときなどの、長い弧（数年かけて起き上がる。Hibbs 1981 のツガの主軸の観察）。
   ・角ばった曲がり（ドッグレッグ）：主軸の先が枯れたり折れたりして、すぐ下の側枝が代わりの主軸になった所。節で向きが急に変わり、
     その前後はほぼまっすぐ（ケヤキ・ナラ・サクラなど、仮軸分枝の木でよく見る）。
   そこで制御点を結ぶ折れ線を幹の骨組みとし、各点の角を丸める。向きの変化が小さい点（約15°未満）は区間の半分近くまで使って大きく丸め、
   大きい点（約45°以上）は幹の半径の ELBOW_R 倍の小さな半径で丸めて、節で折れ曲がったような形にする。その間はなめらかに切り替える。
   手で角ばらせた点（sharp。trunkProfile の3つ目）は、角度によらず CORNER_R 倍まで小さく丸め、前後をまっすぐにする。
   最初の版は点を通る Catmull-Rom でゴムのようにうねり、次の版は B スプライン＋曲がりの上限でゆるすぎた（大きな角度でも丸いだけ）（ユーザーの指摘） */
const ELBOW_R = 3, CORNER_R = 1.1, KNEE_REACH = 3;
const trunkRadiusFn = T => { const tY = [], tR = []; if (T && T.cont) for (let i = 0; i >= 0; i = T.cont[i]) { tY.push(T.py[i]); tR.push(T.rad[i]); }
  return y => { if (!tY.length) return 0.15; let k = 0; while (k < tY.length - 1 && tY[k + 1] < y) k++; return Math.max(0.06, tR[k]); }; };
const pathLen = S => { let L = 0; for (let i = 1; i < S.length; i++) L += S[i].distanceTo(S[i - 1]); return L; };
function resamplePath(S, N){
  const acc = [0]; for (let i = 1; i < S.length; i++) acc.push(acc[i - 1] + S[i].distanceTo(S[i - 1]));
  const L = acc[acc.length - 1], out = []; let j = 1;
  for (let k = 0; k <= N; k++) { const s = L * k / N; while (j < S.length - 1 && acc[j] < s) j++;
    const t = (s - acc[j - 1]) / ((acc[j] - acc[j - 1]) || 1); out.push(S[j - 1].clone().lerp(S[j], Math.min(1, Math.max(0, t)))); }
  return out;
}
// 角を丸めた折れ線（細かい点の並び）。rAt が無いときは幹の半径 0.15m とみなす
function elbowPoints(pts, rAt, sharp){
  // 前後とまっすぐに並ぶ点は、ないものとして丸める。線の上に点を足しただけでは、形が変わらない
  const all = pts.map(q => new THREE.Vector3(q[0], q[1], q[2])), bends = [all[0]], kept = [0];
  for (let i = 1; i < all.length; i++) if (i === all.length - 1 || (all[i].clone().sub(bends.at(-1)).angleTo(all[i + 1].clone().sub(all[i])) || 0) >= 1e-3) { bends.push(all[i]); kept.push(i); }
  sharp = sharp && kept.map(i => sharp[i]);
  const P = bends, n = P.length, out = [P[0].clone()];
  if (n < 3) { out.push(P[n - 1].clone()); return out; }
  const segL = []; for (let i = 0; i < n - 1; i++) segL.push(P[i].distanceTo(P[i + 1]));
  for (let i = 1; i < n - 1; i++) {
    const a = P[i].clone().sub(P[i - 1]).normalize(), b = P[i + 1].clone().sub(P[i]).normalize();
    const th = a.angleTo(b) || 0, maxT = 0.48 * Math.min(segL[i - 1], segL[i]);
    if (th < 1e-3 || maxT < 1e-3) { out.push(P[i].clone()); continue; }
    const w = THREE.MathUtils.smoothstep(th, 0.26, 0.79);   // 15°〜45°
    const r = (rAt ? rAt(P[i].y) : 0.15) * Math.tan(th / 2), s = sharp?.[i] || 0;
    const t = (maxT * (1 - w) + Math.min(maxT, ELBOW_R * r) * w) * (1 - s) + Math.min(maxT, CORNER_R * r) * s;
    const p0 = P[i].clone().addScaledVector(a, -t), p1 = P[i].clone().addScaledVector(b, t), m = 16;
    for (let k = 0; k <= m; k++) { const u = k / m;   // 2次ベジェで角を丸める（制御点は角）
      out.push(new THREE.Vector3().addScaledVector(p0, (1 - u) * (1 - u)).addScaledVector(P[i], 2 * u * (1 - u)).addScaledVector(p1, u * u)); }
  }
  out.push(P[n - 1].clone());
  return out;
}
// 角ばらせた所の、外側への張り出し。折れて脇の枝が継いだ幹は、曲がり角が少し出っ張る。a・b・c は角の前・角・後の位置、r は太さ
function elbowKnee(a, b, c, r){
  const u = b.clone().sub(a).normalize(), v = c.clone().sub(b).normalize();
  return u.sub(v).multiplyScalar(.5 * r);   // 長さは、曲がる角度の半分の正弦に比例する
}
const trunkCurveLen = pts => pathLen(elbowPoints(pts, null));
function trunkBendPath(pts, N, rAt, sharp){ return resamplePath(elbowPoints(pts, rAt, sharp), N); }

// 同じ枝の直近の弧に対し、弦が短くなりながら戻る節だけ伸長方向を修正。
// 側枝は付け根の移動に追従させ、節の長さと手動編集を保つ。
function limitBranchLoops({n,px,py,pz,par,cont,dx,dy,dz}){
  const V=i=>new THREE.Vector3(px[i],py[i],pz[i]);
  const old=Array.from({length:n},(_,i)=>V(i));
  const trunk=new Uint8Array(n);
  for(let i=0;i>=0;i=cont[i]) trunk[i]=1;
  const chord=new THREE.Vector3();
  for(let i=1;i<n;i++){
    if(trunk[i]) continue;
    const q=par[i], base=V(q), step=old[i].clone().sub(old[q]), len=step.length();
    let arc=len, worst=.58, axis=null, j=q;
    for(let k=1, child=i;k<12 && j>0 && cont[j]===child;k++){
      child=j;
      j=par[j];
      arc+=old[child].distanceTo(old[j]);
      if(k<2 || arc<.3) continue;
      chord.set(base.x-px[j],base.y-py[j],base.z-pz[j]);
      const dot=step.dot(chord);
      if(dot>=0) continue;
      const ratio=Math.sqrt(Math.max(0,chord.lengthSq()+2*dot+len*len))/arc;
      if(ratio<worst){ worst=ratio; axis=chord.clone().normalize(); }
    }
    if(axis){
      const along=step.dot(axis), side=step.addScaledVector(axis,-along);
      const lift=.35+.65*THREE.MathUtils.smoothstep(.58-worst,0,.28);
      side.addScaledVector(axis,Math.max(.1*len,side.length()*lift)).normalize();
      dx[i]=side.x; dy[i]=side.y; dz[i]=side.z;
      side.multiplyScalar(len);
    }
    px[i]=base.x+step.x; py[i]=base.y+step.y; pz[i]=base.z+step.z;
  }
}
