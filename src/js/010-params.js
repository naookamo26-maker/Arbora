/* ---------- 乱数（シード固定） ---------- */
function rng(seed){ let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* ---------- パラメータ ---------- */
// 主な操作は「樹種・樹齢・広がり・枝の密度・葉の量」。細かい値は樹齢から自動で決まる
const P = {
  species: 'ケヤキ', age: 40, seed: 7, upright: 0.5, leader: 0.5, rough: 0.55, prune: 0.6, density: 1.0, tipDensity: 1.6, crown: null, useCrown: true, photoLeaf: true, twigs: true, bend: 0.5, leafAmount: 1.1, open: 0.6, sunTint: 0.5, sunTop: true, clump: 0.5, clumpSize: 0.8,
  tropism: 0.0, jitter: 0.12,
  // 幹のカーブ（制御点 [x,y,z] m の配列。1点目は根元 0,0,0）。trunkCurveRest は作ったときの形（木全体を曲げるときの基準）。
  // trunkCurveMode：'bend' は育った木全体をカーブに沿って曲げる、'guide' は主軸がカーブに沿って育つ（成長の道しるべ）。trunkFollow は 'guide' で沿う強さ
  trunkCurve: null, trunkCurveRest: null, trunkCurveMode: 'bend', useTrunkCurve: true, trunkFollow: 0.9,
  twig: 0.005, exponent: 2.3, flare: 1.0,
  // 根（055-roots.js）：表示、地表に見える範囲・幹を上る高さ・浮き上がり（樹種の値への倍率）、地表の形
  roots: true, rootCount: 6, rootDepth: 1.0, rootUnder: 1.0, rootDownMul: 1.0, rootThick: 1.0, rootExpose: 0.3, rootRise: 2.6, rootLift: 1.0, rootSurface: 'ground', rockH: 1.2, rockW: 2.2, radial: 8, trunkBend: 1.0, trunkThick: 1.0, knobby: 1.0,
  leaves: true, textures: true, person: true, leafZone: 4, leafSize: 0.16, leafTilt: 45, leafDroop: 0.25,
  barkColor: '#5e574f', leafColor: '#4f8a3c', leafVar: 0.08,
  windOn: true, wind: 0.5, windSpeed: 1.0, gust: 0.6, limbSway: 1.0, showBones: false, exportBones: true, branchSway: 1.0, leafFlutter: 0.1, windDir: 30, trunkSway: 1.0, translucency: 0.9, hdri: '晴れ時々くもりの空', hdriBg: true, envLight: 0.85, selfAO: 0.5,
};
// 樹種ごとの性質。スライダー（枝の立ち上がり・主幹の強さ）は 0.5 が各樹種の標準
//  H: 樹高の目安の倍率 / lam: 側枝への配り方（小さいほど側枝が育つ） / lamL, lead, tropL: 主幹の強さ
//  trop: 枝の上向き傾向 / beta: 枝の出る角度 / gnarl: 枝のうねり / shed: 日陰での枯れやすさ / clear: 枝下高 / grav: 枝の垂れ
//  rootDown: 下へ向かう根の本数（主根の本数への比）。深根性ほど多い
//  rootN: 主根の本数の標準 / rootDepth: 地中の根の深さ（m）。深根性（ナラ・マツ・スギ・ケヤキ）は深く、浅根性は浅く
//  rootExpose / rootRise / rootLift: 根の地表での見え方（055-roots.js）。地表に根が見える範囲・根張りが幹を上る高さ・地面からの浮き上がり。標準は 0.3・2.6・1（ユーザーが選んだ値）
//    浅根性で根が地表に出やすい（サクラ・ブナ・カエデ）は大きく、深根性（スギ・ナラ）や細身の木（シラカバ）は小さく
//  bow: 幹のゆるい曲がり（040 の trunkBow）/ knob: 幹と太い枝の凸凹（050 の表面のゆらぎ）。どちらも 1 が標準
const SPECIES = {
  'ケヤキ':   { rootDown: 0.5, rootN: 6, rootDepth: 1.2, rootExpose: 1.0, rootRise: 1.1, rootLift: 1.0, bow: 0.7, knob: 1.0, shadeIntol: 0.8, tipBias: 1.25, spurTips: 20, spurAge: 8, spur: 2, lamB: 0.58, wave: 0.3, smooth: 0.85, trunkWave: 0, dbh: 0.85, forkH: 4.4, fountain: 1, scafUp: 0, scafLam: 0.72, straight: 0.4, bendMul: 0.15, scaf: 7, spread: 5, flare: 1.0, lobes: 6, kind: 'sim', leafColor: '#5d8f3a', barkColor: '#7a7268', leafSize: 0.12, H: 1.1, lam: 0.46, lamL: 0.44, lead: 0.12, tropL: 0.25, trop: 0.16, beta: 16, gnarl: 0.0, shed: 0.0, clear: 0.22, grav: 0, vmax: 9, bark: { fx: 20, cs: 6, cw: .1, plates: .35, lent: .15, gm: 1, ns: 3 }, veins: 9, leafShape: 'ovate', cluster: 3, note: 'ほうき形。3〜4mのまっすぐな幹から太い主枝が噴水のようにまっすぐ放射状に伸びる' },
  'サクラ':   { rootDown: 0.3, rootN: 6, rootDepth: 0.6, rootExpose: 1.5, rootRise: 0.7, rootLift: 1.4, bow: 1.2, knob: 1.4, shadeIntol: 0.7, tipBias: 1.1, spurTips: 40, spurAge: 10, spur: 5, wave: 0.5, scafLam: 0.66, lamB: 0.58, smooth: 0.7, forkH: 2.6, trunkWave: 0.3, dbh: 0.75, bendMul: 1.0, scaf: 9, scaf2: 9, spread: 5, flare: 0.7, lobes: 5, kind: 'sim', leafColor: '#4e8236', barkColor: '#4a3a33', leafSize: 0.17, H: 0.9, lam: 0.44, lamL: 0.45, lead: 0.18, tropL: 0.15, trop: 0.1, beta: 56, gnarl: 0.18, shed: 0.0, clear: 0.3, grav: 0.02, vmax: 15, bark: { fx: 16, cs: 5, cw: .06, plates: .1, lent: .7, gm: 1, ns: 2.5 }, veins: 8, leafShape: 'broad', cluster: 3, note: '2〜3mの短い幹から太い枝が斜めに数本分かれ、横に大きく広がる傘形（樹高10〜15m、横幅は樹高より広い）' },
  'シラカバ': { rootDown: 0.3, rootN: 5, rootDepth: 0.5, rootExpose: 0.6, rootRise: 0.4, rootLift: 0.8, bow: 0.9, knob: 0.6, keepLeader: true, shadeIntol: 1.0, tipBias: 1.2, spurTips: 60, spurAge: 15, spur: 3, wave: 0.6, lamB: 0.55, smooth: 0.75, trunkWave: 0.3, dbh: 0.42, bendMul: 1.0, scaf: 10, flare: 0.35, lobes: 4, leafMul: 0.7, kind: 'sim', leafColor: '#79a94a', barkColor: '#e6e1d8', leafSize: 0.12, H: 1.1, lam: 0.52, lamL: 0.72, lead: 1.0, tropL: 0.8, trop: 0.18, beta: 40, gnarl: 0.0, shed: 0.12, clear: 0.4, grav: 0.05, vmax: 8, bark: { fx: 8, cs: 5, cw: .05, plates: .05, lent: .85, gm: .8, ns: 2 }, veins: 7, leafShape: 'triangle', cluster: 3, note: '白い幹がまっすぐ通る細身の樹形。日を好み枝が枯れやすく、枝先は垂れる' },
  'ナラ':     { rootDown: 0.8, rootN: 6, rootDepth: 1.5, rootExpose: 0.7, rootRise: 0.9, rootLift: 0.8, bow: 1.2, knob: 1.5, shadeIntol: 0.75, tipBias: 1.7, spurTips: 12, spurAge: 5, spur: 0.6, lamB: 0.5, smooth: 0.3, trunkWave: 0.5, dbh: 0.75, scaf: 8, flare: 0.8, lobes: 5, kind: 'sim', leafColor: '#4c7a32', barkColor: '#5a4f45', leafSize: 0.15, H: 1.05, lam: 0.49, lamL: 0.5, lead: 0.5, tropL: 0.3, trop: 0.08, beta: 60, gnarl: 0.42, shed: 0.0, clear: 0.2, grav: 0, vmax: 8, bark: { fx: 28, cs: 7, cw: .22, plates: .75, lent: 0, gm: 1.3, ns: 6 }, veins: 6, leafShape: 'lobed', cluster: 3, note: '枝がうねりながら横へ広がる、どっしりした丸い樹冠' },
  'カエデ':   { rootDown: 0.4, rootN: 5, rootDepth: 0.7, rootExpose: 1.2, rootRise: 0.6, rootLift: 1.1, bow: 1.1, knob: 1.1, shadeIntol: 0.6, tipBias: 1.1, spurTips: 30, spurAge: 8, spur: 2.5, wave: 0.6, lamB: 0.55, smooth: 0.65, forkH: 2.0, trunkWave: 0.3, dbh: 0.55, scaf: 7, flare: 0.6, lobes: 5, opp: true, kind: 'sim', leafColor: '#5f9a3a', barkColor: '#6e6a62', leafSize: 0.2, H: 0.85, lam: 0.48, lamL: 0.46, lead: 0.25, tropL: 0.3, trop: 0.16, beta: 42, gnarl: 0.05, shed: -0.05, clear: 0.18, grav: 0.01, vmax: 10, bark: { fx: 14, cs: 6, cw: .08, plates: .2, lent: .1, gm: 1, ns: 2.5 }, veins: 5, leafShape: 'palmate', cluster: 3, note: '低い位置から幹が分かれ、横に広がる傘形の樹冠。枝と葉は対生（左右に対で出る）、手のひら形の葉' },
  'ブナ':     { rootDown: 0.3, rootN: 7, rootDepth: 0.6, rootExpose: 1.4, rootRise: 1.2, rootLift: 1.2, bow: 0.8, knob: 0.7, shadeIntol: 0.6, tipBias: 1.0, spurTips: 20, spurAge: 12, spur: 2, wave: 0.5, lamB: 0.56, smooth: 0.75, trunkWave: 0.25, dbh: 0.8, scaf: 14, flare: 0.9, lobes: 5, kind: 'sim', leafColor: '#5b9a3c', barkColor: '#8d8c86', leafSize: 0.14, H: 1.2, lam: 0.5, lamL: 0.58, lead: 0.8, tropL: 0.4, trop: 0.08, beta: 45, gnarl: 0.0, shed: -0.1, clear: 0.22, grav: 0.01, vmax: 8, bark: { fx: 10, cs: 4, cw: .05, plates: .05, lent: .1, gm: .8, ns: 1.5 }, veins: 9, leafShape: 'ovate', cluster: 3, note: '日陰に強く、内側や下の枝も残って葉が密。灰色のなめらかな幹' },
  'マツ':     { rootDown: 0.8, rootN: 5, rootDepth: 1.5, rootExpose: 0.9, rootRise: 0.6, rootLift: 1.0, bow: 0.6, knob: 1.3, smooth: 0.85, trunkWave: 3, dbh: 0.6, scaf: 10, flare: 0.6, lobes: 5, leafYears: 2, kind: 'sim', leafColor: '#3d6b3a', barkColor: '#6b4a3a', leafSize: 0.3, leafMul: 2, H: 0.95, lam: 0.47, lamL: 0.5, lead: 0.5, tropL: 0.35, trop: 0.0, beta: 65, gnarl: 0.4, shed: 0.2, clear: 0.5, grav: 0, vmax: 6, needle: true, bark: { fx: 12, cs: 5, cw: .2, plates: .85, lent: 0, gm: 1.2, ns: 6 }, veins: 1, leafShape: 'pine', cluster: 1, note: '日を好み枝がまばら。うねる幹と枝が水平に広がり、針葉は枝先だけに房状につく' },
  'スギ':     { rootDown: 0.6, rootN: 8, rootDepth: 1.2, rootExpose: 0.5, rootRise: 1.3, rootLift: 0.7, bow: 0.5, knob: 0.9, flare: 0.85, lobes: 7, cone: { perYear: 3, nb: [2, 3], pw: 0.6, eTop: 0.95, eSlope: 0.95, droop: 0.6, flat: 0.8 }, kind: 'conifer', leafColor: '#2f5a35', barkColor: '#6a4a3a', leafSize: 0.42, H: 1.1, aspect: 2.6, bark: { fx: 40, cs: 4, cw: .05, plates: .1, lent: 0, gm: 1.4, ns: 5 }, veins: 1, leafShape: 'cedar', cluster: 1, note: 'まっすぐな主幹。段が目立たず、上まで葉が詰まった細長い円錐形で、枝先はやや垂れる' },
  'モミ':     { rootDown: 0.4, rootN: 6, rootDepth: 0.8, rootExpose: 0.8, rootRise: 0.8, rootLift: 0.9, bow: 0.4, knob: 0.7, flare: 0.65, lobes: 6, cone: { perYear: 1, nb: [4, 6], pw: 0.95, eTop: 0.4, eSlope: 0.6, droop: 0.2 }, kind: 'conifer', leafColor: '#2b4f3a', barkColor: '#5b524b', leafSize: 0.42, H: 0.95, aspect: 1.8, bark: { fx: 14, cs: 6, cw: .1, plates: .3, lent: .2, gm: 1, ns: 3 }, veins: 1, leafShape: 'fir', cluster: 1, note: '段になった枝が水平に広がる、幅のある円錐形' },
};
// 樹種を選んだときにスライダーへ入れる値
// 樹種を選んだときの初期値（その樹種らしさがいちばん出る樹齢とシード）。樹齢は各樹種の成木らしい姿になる年数、
// シードは各3通りを描いて比べ、資料・写真の樹形にいちばん近いものを選んだ（HANDOFF.md 参照）
const SPECIES_PRESET = { 'ケヤキ': { age: 50, seed: 12 }, 'サクラ': { age: 50, seed: 3 }, 'シラカバ': { age: 40, seed: 12 }, 'ナラ': { age: 70, seed: 3 }, 'カエデ': { age: 50, seed: 3 }, 'ブナ': { age: 70, seed: 3 }, 'マツ': { age: 60, seed: 7 }, 'スギ': { age: 60, seed: 7 }, 'モミ': { age: 60, seed: 7 } };
const speciesDefaults = k => { const S = SPECIES[k]; return { leafColor: S.leafColor, barkColor: S.barkColor, leafSize: S.leafSize, upright: 0.5, leader: 0.5, open: 0.6, density: 1.0, bend: 0.5, prune: 0.6, rootCount: S.rootN ?? 6, ...(SPECIES_PRESET[k] || {}) }; };
Object.assign(P, speciesDefaults(P.species));

// 樹齢から内部の値を決める。成長は若いうちに速く、老齢でゆるやかになる
const growth = (t, tau) => 1 - Math.exp(-Math.max(0, t) / tau);
// 樹冠の輪郭（スケッチ）：高さごとの左右の半幅（m）。正面（z方向から見た図）の左＝-x、右＝+x。
// 奥行き方向は左右の幅を方角に応じてなめらかにつなぐ（幹を軸に回した形）。
// 戻り値は「輪郭までの余裕（m）」。正なら内側、負なら外側
function crownMargin(C, x, y, z){
  if (y < 0) return -1;
  const f = y / C.H * C.n - 0.5; if (f > C.n - 0.5) return -(y - C.H) - 0.01;
  const i0 = Math.max(0, Math.min(C.n - 1, Math.floor(f))), i1 = Math.min(C.n - 1, i0 + 1), t = Math.max(0, Math.min(1, f - i0));
  const wl = C.L[i0] + (C.L[i1] - C.L[i0]) * t, wr = C.R[i0] + (C.R[i1] - C.R[i0]) * t;
  const r = Math.hypot(x, z), c = r > 1e-6 ? x / r : 0;
  const w = wr * (1 + c) / 2 + wl * (1 - c) / 2;
  return w - r;
}
const crownTop = C => { if (C.top) return C.top; let t = 0; for (let i = 0; i < C.n; i++) if (C.L[i] + C.R[i] > 0.05) t = (i + 1) / C.n * C.H; return t; };
// 幹のカーブを成長シミュレーションへ渡す形にする（使わないときは null）
const trunkCurveParam = p => p.trunkCurveMode === 'guide' && p.useTrunkCurve && p.trunkCurve && p.trunkCurve.length >= 2 ? { pts: p.trunkCurve, w: p.trunkFollow } : null;
function derive(p){
  const S = SPECIES[p.species], conifer = S.kind === 'conifer';
  if (conifer) {
    const Hc = t => S.H * 1.15 * (0.3 + 27 * growth(t, 45));   // t 年目の樹高
    const g = growth(p.age, 45), H = Hc(p.age), aspect = S.aspect * (0.6 + 0.8 * p.upright);
    return { ...p, conifer: true, crown: null, g, H, Hc,
      clear: H * (0.12 + 0.25 * g * g),          // 下枝が落ちて幹が見える高さ
      Rb: H * (1 - 0.12 - 0.25 * g * g) / (2 * aspect),   // 樹冠の根元の半径
      seg: 0.2, needle: true, tc: trunkCurveParam(p),
      leafZone: p.leafZone + 6, leafPer: 3 * p.leafAmount, leafTilt: 70 };
  }
  const g = growth(p.age, 40), o = p.open || 0;
  // 輪郭のスケッチがあるときは、描いたときの樹齢でその高さに届くように、成長量と伸びる速さを合わせる
  const crown = p.useCrown && p.crown ? p.crown : null;
  // 孤立木（o）：周りに木がなく横からも光が入る。下枝が残り、太い枝が横へ張り出し、背は低めで横に広い樹冠になる
  const Hb = t => S.H * 1.25 * (1.2 + 20 * growth(t, 40));          // 目安の樹高
  const dH = t => S.H * 1.25 * 20 / 40 * Math.exp(-t / 40);          // 1年に伸びる高さ
  const sC = crown ? Math.min(2.5, Math.max(0.4, crownTop(crown) / (0.92 * Hb(crown.age)))) : 1;
  const inter = t => 1.25 * (0.25 + 0.17 * Math.min(1, t / 30));   // 節間を長めにして枝分かれの数を抑える（枝の総延長は同じ）                  // 節間の長さ
  return { ...p, conifer: false, g, H: Hb(p.age), needle: !!S.needle, leafTilt: S.needle ? 60 : p.leafTilt, seg: inter(p.age),
    // 成長シミュレーションの値（樹齢によらない。年ごとの値は関数で渡す）
    sim: { seed: p.seed, species: p.species, inter,
      vmax: t => S.vmax / 1.25 * (1 + 0.8 * o) * p.density * (sC * Hb(t)) ** 2, open: o, crown, sC, scafUp: S.scafUp || 0, keepLeader: !!S.keepLeader, scafLam: S.scafLam || 0, fountain: S.fountain || 0, straight: S.straight ?? 1, forkH: (S.forkH || 0) * Math.sqrt(sC), bendK: 0.003 * p.bend * (S.bendMul ?? 1), crownK: t => Hb(t) / Hb(crown ? crown.age : 1),
      maxShoot: t => sC * dH(t) * 1.15 / inter(t),   // 1本の芽が1年に伸びる節の数の上限（端数は確率）
      alpha: 2, shadeK: 0.6, xi: 0.3,
      // 成長に使う太陽の向き。sunTop（既定）は真上で、どの向きに回して置いても偏りのない木に育つ。
      // オフにすると画面の太陽（SUN_DIR）と同じ斜めの向きになり、太陽側へ茂る
      tc: trunkCurveParam(p),
      sunX: p.sunTop ? 0 : 0.16, sunZ: p.sunTop ? 0 : 0.12,
      lam: S.lam - 0.04 * o, lamB: (S.lamB ?? S.lam) - 0.04 * o, lamLeader: S.lamL + 0.3 * (p.leader - 0.5),
      trop: S.trop + 0.25 * (p.upright - 0.5) - 0.06 * o, tropLeader: S.tropL + 0.6 * (p.leader - 0.5) - 0.1 * o, grav: S.grav,
      noise: 0.08 + 0.25 * p.rough + S.gnarl, noiseTrunk: (0.08 + 0.25 * p.rough + 0.3 * S.gnarl) * (S.trunkWave ?? 1), trunkWave: S.trunkWave ?? 1, smooth: S.smooth ?? 0.5, gradSat: 0.2, wave: S.wave ?? 1, rough: p.rough, wiggle: 0.6, outward: 0.08, avoid: 0.22,
      beta: THREE.MathUtils.degToRad(S.beta - 24 * (p.upright - 0.5) + 12 * o),
      budP: Math.min(1, 0.4 + 0.35 * p.density), breakV: 1, tipBreak: p.tipDensity ?? 1, budLife: 2,
      shedTh: Math.max(0.03, (0.1 + 0.3 * p.prune + S.shed) * (1 - 0.55 * o)), leaderMin: Math.max(0.1 - 0.06 * o, (S.lead + 0.4 * (p.leader - 0.5)) ), whip: 2.5, clearFrac: S.clear * (1 - 0.2 * o), opp: !!S.opp,
      scaf: S.scaf ?? 8, scaf2: S.scaf2 ?? 5, spread: THREE.MathUtils.degToRad(S.spread ?? 9), scafGap: 0.45, scafTop: 0.12 },
    open: o, crown, crownS: crown ? Hb(p.age) / Hb(crown.age) : 1,
    leafPer: 16 * p.leafAmount * (1 + 1.5 * g * g) * (S.leafMul || 1) * Math.sqrt(5 / S.cluster), spray: 0.3 + 0.15 * g, leafYears: (S.leafYears ?? 3 + Math.round(4 * g * g)) + Math.round(1 * o), /* 老木ほど古い枝の短枝にも葉がつく */ leafSize: p.leafSize * (1 + 0.4 * g) };
}

