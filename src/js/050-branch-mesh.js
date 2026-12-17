/* ---------- 枝メッシュ（平行移動フレームでチューブ化） ---------- */
// なめらかな1次元のノイズ（-1〜1）。整数点ごとのハッシュ値をコサインで補間する
const vnoise1 = (seed, x) => {
  const i = Math.floor(x), f = x - i, u = (1 - Math.cos(f * Math.PI)) / 2;
  const h = k => { const v = Math.sin((k + seed * 131.7) * 12.9898 + seed * 4.1414) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
  return h(i) * (1 - u) + h(i + 1) * u;
};
function buildBranches(T, p){
  const pos = [], nor = [], idx = [], swa = [], swb = [], uvs = [], col = [], uv2 = [], skI = [], skW = [];
  const RG = T.rig || null;   // 風の骨（085-wind-bones.js）。骨の通る幹・主枝は頂点シェーダーでは揺らさない
  // 節ごとの断面の向きと樹皮UVの位置（子の枝の付け根で、親の樹皮の模様を続けるのに使う）
  const FRM = new Array(T.n);
  const onTrunk = new Uint8Array(T.n); { let k = 0; while (k >= 0) { onTrunk[k] = 1; k = T.cont[k]; } }
  let trunkSeg = 8, FL0 = null;   // FL0：幹のルートフレア（根を伸ばす向きに使う）
  const maxR = T.rad[0];
  // 枝ごとの揺れ：sin(ωt+φ) の重ね合わせを A·sin(ωt) + B·cos(ωt) にまとめ、親の揺れを子へ受け継ぐ
  const SR = rng(p.seed * 13 + 7);
  T.swA = new Float32Array(T.n * 3); T.swB = new Float32Array(T.n * 3);
  const V = (i) => new THREE.Vector3(T.px[i], T.py[i], T.pz[i]);
  // 太い分かれ目（親の0.6倍以上の太さの子）を節ごとに数える。親の表面を、子の枝を包むように
  // 少しふくらませて（下の「包み込み」）、分かれ目の股をなめらかにする
  const forkKids = new Map();
  // 親の軸と子の向きのなす角の cos（親の前後の節から求める）。親に沿って立つ子（cos ≥ EMB_COS）だけを埋め込み・包み込みの対象にする
  const EMB_COS = 0.75;
  const axCos = (q, s) => { const nx = T.cont[q] >= 0 ? T.cont[q] : q, pv = T.par[q] >= 0 ? T.par[q] : q;
    const ax = new THREE.Vector3(T.px[nx] - T.px[pv], T.py[nx] - T.py[pv], T.pz[nx] - T.pz[pv]).normalize();
    return new THREE.Vector3(T.px[s] - T.px[q], T.py[s] - T.py[q], T.pz[s] - T.pz[q]).normalize().dot(ax); };
  for (let s = 1; s < T.n; s++) { const q = T.par[s]; if (q >= 0 && T.cont[q] !== s && T.rad[s] > 0.02 && T.rad[s] >= T.rad[q] * 0.6 && axCos(q, s) >= EMB_COS) { if (!forkKids.has(q)) forkKids.set(q, []); forkKids.get(q).push(s); } }
  for (let s = 0; s < T.n; s++) {
    const parent = T.par[s];
    if (parent >= 0 && T.cont[parent] === s) continue; // 親の続きは同じ鎖
    const pts = [], rs = [], nodeOf = new Map();
    if (parent >= 0) { pts.push(V(parent)); rs.push(T.rad[s]); }
    let k = s;
    while (k >= 0) { const v = V(k); nodeOf.set(v, k); pts.push(v); rs.push(T.rad[k]); k = T.cont[k]; }
    if (pts.length < 2) continue;
    // 太い枝分かれのすぐ上で、親の太さが一気に落ちると「肩」の段ができる（ケヤキの約4mの分かれ目）。
    // 太さが減る速さを 1m あたり 0.2m までに抑え、分かれ目の上で親を少しずつ細くする（細い枝には効かない）
    for (let i = parent >= 0 ? 2 : 1; i < pts.length; i++) rs[i] = Math.max(rs[i], rs[i-1] - 0.2 * pts[i].distanceTo(pts[i-1]));
    // 先端を閉じる
    const last = pts[pts.length-1], dirEnd = last.clone().sub(pts[pts.length-2]).normalize();
    pts.push(last.clone().addScaledVector(dirEnd, p.seg * 0.35)); rs.push(0);
    // ルートフレア：樹種の強さ × 樹齢で育つ。根元を細かく刻み、地中へ少し埋めて地面との継ぎ目を隠す
    let FL = null;
    if (parent < 0) {
      const SP = SPECIES[p.species] || {}, R0 = rs[0];
      const ageF = Math.pow(Math.min(1, Math.max(0, (p.age - 4) / 70)), 0.8);
      const F = (SP.flare ?? 0.6) * p.flare * ageF;
      if (F > 0.01) {
        const rise = (SP.rootRise ?? 1) * (p.rootRise ?? 1);
        const h = R0 * (2.2 + 2.0 * F) * (0.5 + 0.5 * rise);   // 張り出しが届く高さ（根張りが幹を上る高さで変わる）
        // 地中へ少し伸ばして地面との継ぎ目を隠す。根を表示するときは、幹は根へ枝分かれして終わる（下の FL.yF〜FL.yB で細って消える）。
        // そのための輪を下端（FL.yB）から根元まで細かく入れる
        const out = [], ro = [];
        const yB = pts[0].y - R0 * 0.6, yF = pts[0].y + R0 * 0.1;   // 細らせるのは地面より下だけ（地上で細らせると、根の間に棚のような面が出た）
        if (p.roots) { for (let j = 0; j < 6; j++) { out.push(pts[0].clone().setY(yB + (pts[0].y - yB) * j / 6)); ro.push(rs[0]); } }
        else { out.push(pts[0].clone().setY(pts[0].y - 0.3)); ro.push(rs[0]); }
        for (let i = 0; i < pts.length - 1; i++) {
          out.push(pts[i]); ro.push(rs[i]);
          if (pts[i].y < h * 1.2) {
            const n = Math.min(10, Math.ceil(pts[i].distanceTo(pts[i+1]) / (h / 7)));
            for (let k = 1; k < n; k++) { out.push(pts[i].clone().lerp(pts[i+1], k / n)); ro.push(rs[i] + (rs[i+1] - rs[i]) * k / n); }
          }
        }
        out.push(pts[pts.length-1]); ro.push(rs[rs.length-1]);
        pts.length = 0; pts.push(...out); rs.length = 0; rs.push(...ro);
        const FR = rng(p.seed * 31 + 5), nL = SP.lobes || 5, lob = [];
        for (let k = 0; k < nL; k++) lob.push({ a: (k + (FR() - 0.5) * 0.6) / nL * Math.PI * 2, m: 0.55 + FR() * 0.7, w: 3 + FR() * 5 });
        FL = { F, h, R0, lob, yB, yF }; FL0 = FL;
        // 根（055-roots.js）は幹のメッシュより先に育て、幹の根元が根の付け根を包み込むのに使う
        if (p.roots) {
          FL.roots = growRoots(T, p, FL); FL.fil = rootFillet(FL.roots, R0, rootSurface(p));
          // 根元の一体メッシュ（056-root-base.js）：幹の FL.yTop より下と根の付け根は、幹と根をなめらかに合わせた形の表面から作る。
          // 幹のチューブはその上から始める。下の輪の太さ（根で広げる前）は FL.tab に残し、一体メッシュの形に使う
          if (ROOT_BASE && FL.fil) {
            const kF = R0 * (0.35 + 0.1 * Math.min(rise, 2));
            let yT = FL.yF; for (const rt of FL.roots) if (rt.depth === 0 && rt.y0) yT = Math.max(yT, rt.pts[0].y + rt.rs[0] * 1.3);
            FL.yTop = yT + kF * 1.5; FL.k = kF; FL.tab = { rings: [] };
          }
        }
      }
    }

    const A0 = [0,0,0], B0 = [0,0,0];
    if (parent >= 0) for (let c = 0; c < 3; c++) { A0[c] = T.swA[parent*3+c]; B0[c] = T.swB[parent*3+c]; }
    const flex = parent < 0 || (RG && RG.isBoneChain(s)) ? 0 : Math.pow(1 - Math.min(1, T.rad[s] / maxR), 2);
    const phi = (SR() - 0.5) * 1.2, ang = SR() * Math.PI * 2;
    const dv = [Math.cos(ang), (SR() - 0.5) * 0.5, Math.sin(ang)];
    const ca = Math.cos(phi), sa = Math.sin(phi);
    const PA = [], PB = [];
    let along = 0;
    for (let i = 0; i < pts.length; i++) {
      if (i) along += pts[i].distanceTo(pts[i-1]);
      const w = flex * 0.05 * along;
      PA.push([A0[0] + w*ca*dv[0], A0[1] + w*ca*dv[1], A0[2] + w*ca*dv[2]]);
      PB.push([B0[0] + w*sa*dv[0], B0[1] + w*sa*dv[1], B0[2] + w*sa*dv[2]]);
    }
    { let kk = s, i = parent >= 0 ? 1 : 0;
      while (kk >= 0) { for (let c = 0; c < 3; c++) { T.swA[kk*3+c] = PA[i][c]; T.swB[kk*3+c] = PB[i][c]; } kk = T.cont[kk]; i++; } }

    // 枝の付け根。親の樹皮の模様を枝へ続けるため、付け根の数個の輪に親の樹皮UV（aUV2）を持たせる（J）。
    // (1) 溶接：親の表面に沿わせる。主幹からの枝は1.2cm超、それ以外は1cm超で親が4角以上のとき（細い枝の断面は4角）。
    //     親と太さが近い枝（親の0.6倍以上）は溶接しない。表面に貼り付けると、幹の「肩」が帯のように見えるため。
    // (2) 埋め込み：溶接しない2cm超の枝のうち、親の軸から約40°以内に立つもの（分かれ目の主枝や、親に沿って立つ枝）は、親の中心の少し下から
    //     親の軸に沿って生やし、曲線で枝の向きへ曲げる（Y字の分かれ目になる）。
    // (3) それ以外（細い枝と、横や下へ開く太い枝）は、付け根を太らせて親へ沈める（模様は混ぜない）
    let W = null, ringF = null, J = null;
    if (parent >= 0) {
      const Rt = T.rad[parent], rb = T.rad[s], PF = FRM[parent];
      const nx = T.cont[parent] >= 0 ? T.cont[parent] : parent, pv = T.par[parent] >= 0 ? T.par[parent] : parent;
      const ax = V(nx).sub(V(pv)).normalize();
      const d = pts[1].clone().sub(pts[0]).normalize();
      // 親と太さが近く、親に沿って立つ子だけを「分かれ目」として埋め込む。横や下へ開く太い子を埋め込むと、
      // 付け根が親の軸に沿っていったん上へ伸びてから折り返し（逆向きに伸びて見える）、親や隣の枝に埋まった
      const upC = d.dot(ax), fork = rb >= Rt * 0.6 && upC >= EMB_COS;
      const canW = PF && pts.length > 2 && rb < Rt * 0.6 && (onTrunk[parent] ? rb > 0.012 : rb > 0.01 && PF.seg >= 4);
      if (canW) {
        const dp = d.clone().addScaledVector(ax, -ax.dot(d)), A = dp.lengthSq();
        if (A > 0.08) {
          const Re = Rt * Math.cos(Math.PI / PF.seg) * 0.985;   // 多角形の親の内接円の少し内側
          const t0 = Re / Math.sqrt(A), L01 = pts[0].distanceTo(pts[1]);
          const rbase = Math.min(rb * 1.55, Re * 0.8);
          // 親の実際の太さは節の上下で変わる（分かれ目の上では急に細い）。付け根の輪は、その高さでの親の太さの円柱に沿わせる
          const kc = Math.cos(Math.PI / PF.seg) * 0.985, Rn = (FRM[nx] && nx !== parent ? FRM[nx].r : PF.r), Rp = (FRM[pv] && pv !== parent ? FRM[pv].r : PF.r);
          const Ln = Math.max(1e-3, V(nx).distanceTo(pts[0])), Lp = Math.max(1e-3, V(pv).distanceTo(pts[0]));
          const ReAt = h => kc * Math.min(Math.max(PF.r, Rt), h >= 0 ? PF.r + (Rn - PF.r) * Math.min(1, h / Ln) : PF.r + (Rp - PF.r) * Math.min(1, -h / Lp));
          W = { c: pts[0].clone(), ax, d, Re, ReAt, rbase, main: !!onTrunk[parent] };
          // 付け根の襟（ブランチカラー）：親の表面のすぐ外に、少し太い輪を2つ入れる
          const ins = [[t0 + rb * 0.45, 1.28], [t0 + rb * 1.5, 1.08]].filter(([t]) => t < L01 * 0.8);
          const nP = [pts[0]], nR = [rbase], nA = [PA[0]], nB = [PB[0]];
          for (const [t, m] of ins) {
            const u = t / L01;
            nP.push(pts[0].clone().addScaledVector(d, t)); nR.push(Math.min(rs[1] * m, Re * 0.9));
            nA.push(PA[0].map((v, c) => v + (PA[1][c] - v) * u)); nB.push(PB[0].map((v, c) => v + (PB[1][c] - v) * u));
          }
          pts.splice(0, 1, ...nP); rs.splice(0, 1, ...nR); PA.splice(0, 1, ...nA); PB.splice(0, 1, ...nB);
          // 付け根の暗い筋。主幹以外の枝では弱くする（暗い輪が帯のように目立ったため）
          ringF = W.main ? [0.72, 0.86, 0.95] : [0.9, 0.95, 0.98];
          ringF.length = 1 + ins.length;
          J = { PF, c: W.c, L0: 0, Lb: pts[0].distanceTo(pts[ringF.length - 1]) + rb * 1.5 };
        }
      }
      if (!W && PF && rb > 0.02 && PF.seg >= 4 && pts.length > 2 && upC >= EMB_COS) {
        // 埋め込み：枝の外側の面が親の表面のすぐ内側に沿うように、親の軸から (0.97·Rt − r0) ずらし、
        // 親の節より back だけ下から親の軸と平行に出発する。2次ベジェ（制御点は節の高さ）で枝の1つ目の節へ曲げる。
        // 分かれ目の上で親が急に細くなっても、主枝が親の輪郭を受け継ぐので段（肩）にならない
        const back = Math.min(Rt * 0.9, pts[0].distanceTo(V(pv)) * 0.8);
        const r0 = Math.min(Rt * 0.92, rb * 1.08), nI = 4;
        const e = d.clone().addScaledVector(ax, -ax.dot(d));
        if (e.lengthSq() < 1e-6) e.copy(PF.N); e.normalize();
        const off = Math.max(0, Rt * 0.97 - r0);
        const c1 = pts[0].clone().addScaledVector(e, off), p0 = c1.clone().addScaledVector(ax, -back), p2 = pts[1];
        const nP = [p0], nR = [r0], nA = [PA[0]], nB = [PB[0]];
        for (let k = 1; k < nI; k++) {
          const t = k / nI, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t;
          nP.push(new THREE.Vector3().addScaledVector(p0, a).addScaledVector(c1, b).addScaledVector(p2, c));
          nR.push(r0 + (rs[1] - r0) * t);
          nA.push(PA[0].map((v, q) => v + (PA[1][q] - v) * t)); nB.push(PB[0].map((v, q) => v + (PB[1][q] - v) * t));
        }
        pts.splice(0, 1, ...nP); rs.splice(0, 1, ...nR); PA.splice(0, 1, ...nA); PB.splice(0, 1, ...nB);
        // 親の模様のまま節の高さまで保ち（親の中に隠れている間）、そこから親の太さの1.5倍＋枝の太さの間で枝の模様へ移す
        J = { PF, c: V(parent), L0: back, Lb: back + Rt * 1.5 + rb };
      }
      if (!W && !J) rs[0] = Math.min(Rt * 0.9, rb * 1.45);  // 親の中心から太めに出して、出口をなめらかに
      if (J) { // 親の円柱座標での枝の向き（UVを枝の向きを中心に連続させ、継ぎ目をまたがないようにする）
        J.thC = Math.atan2(d.dot(J.PF.B), d.dot(J.PF.N));
      }
    }
    // 太い幹と枝は、節の間を曲線（Catmull-Rom）で2〜3分割して、折れ線のカクつきをなくす
    if (rs[0] >= 0.08 && pts.length > 2) {
      const i0 = W ? ringF.length - 1 : J ? 4 : 0;
      const nP = pts.slice(0, i0 + 1), nR = rs.slice(0, i0 + 1), nA = PA.slice(0, i0 + 1), nB = PB.slice(0, i0 + 1);
      const cr = (a, b, c, d, t) => { const t2 = t * t, t3 = t2 * t; return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3); };
      for (let i = i0; i < pts.length - 1; i++) {
        const L = pts[i].distanceTo(pts[i + 1]), r = Math.max(rs[i], 0.01);
        const a = pts[Math.max(i0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(pts.length - 1, i + 2)];
        // 曲がっている所（幹のカーブで曲げた所など）は、曲がりの角度に応じて細かく分ける（約2.3°ごと、最大8分割）
        const ang = (p0, p1, p2) => { const u = p1.clone().sub(p0), w = p2.clone().sub(p1); return u.lengthSq() > 1e-10 && w.lengthSq() > 1e-10 ? u.angleTo(w) : 0; };
        const bendA = Math.max(ang(a, b, c), ang(b, c, d));
        const n = Math.max(forkKids.has(nodeOf.get(pts[i])) ? 4 : Math.min(3, Math.max(1, Math.round(L / (r * 3)))), Math.min(8, Math.ceil(bendA / 0.04)));
        for (let k = 1; k < n; k++) {
          const t = k / n;
          nP.push(new THREE.Vector3(cr(a.x, b.x, c.x, d.x, t), cr(a.y, b.y, c.y, d.y, t), cr(a.z, b.z, c.z, d.z, t)));
          // 太さも曲線で補間し、節での折れ（肩）をなくす
          const ra = rs[Math.max(i0, i - 1)], rd = rs[Math.min(rs.length - 1, i + 2)];
          nR.push(Math.min(Math.max(rs[i], rs[i + 1]), Math.max(Math.min(rs[i], rs[i + 1]), cr(ra, rs[i], rs[i + 1], rd, t))));
          nA.push(PA[i].map((v, q) => v + (PA[i + 1][q] - v) * t)); nB.push(PB[i].map((v, q) => v + (PB[i + 1][q] - v) * t));
        }
        nP.push(pts[i + 1]); nR.push(rs[i + 1]); nA.push(PA[i + 1]); nB.push(PB[i + 1]);
      }
      for (const [dst, src] of [[pts, nP], [rs, nR], [PA, nA], [PB, nB]]) { dst.length = 0; dst.push(...src); }
    }
    // 軽量化(1)：細い小枝は区間を粗くする（節を1つおきに間引く。根元と先端は残す）
    const r0 = rs[0];
    if (!W && !J && r0 < 0.03 && pts.length > 4) {
      const keep = pts.map((_, i) => i === 0 || i >= pts.length - 2 || i % 2 === 0);
      for (const arr of [pts, rs, PA, PB]) { const f = arr.filter((_, i) => keep[i]); arr.length = 0; arr.push(...f); }
    }
    // 軽量化(2)：断面の角数を太さで変える。細い枝は3〜4角形、太い枝ほど滑らかに
    // 断面の角数は太さで決める（辺の長さが約8cmになるように）。上限は「断面の分割数」の2倍
    const segThick = Math.min(p.radial * 2, Math.max(5, Math.round(2 * Math.PI * r0 / 0.08)));
    const seg = FL ? Math.max(24, p.radial * 3) : W ? (W.main ? Math.max(8, segThick) : r0 >= 0.03 ? Math.max(6, segThick) : 4) : J ? (r0 >= 0.04 ? segThick : 4) : r0 < 0.03 ? 3 : r0 < 0.06 ? 4 : segThick;
    if (parent < 0) trunkSeg = seg;
    // 幹と太い枝の凸凹：実際の幹は同じ太さの円柱ではなく、ふくらみやくびれ、断面のゆがみ（楕円や稜）がある。
    // (1) 長さ方向のふくらみとくびれ（太さに比例した波長の2つのノイズ）
    // (2) 断面のゆがみ（楕円と三角の成分。向きが長さ方向にゆっくり回る）
    // 量は樹種の knob ×「幹の凸凹」。太さ2cm未満の枝には付けず、8cmで最大にする。親の表面が凹むと、溶接した子の付け根が
    // 浮いて見えるので、凹む側は小さく（−2%まで）、ふくらむ側を大きくする。付け根の輪（溶接・埋め込み）には付けない
    const KNb = (SPECIES[p.species]?.knob ?? 1) * (p.knobby ?? 1) * THREE.MathUtils.smoothstep(r0, 0.02, 0.08);
    const KN = KNb > 0.01 ? { a: KNb, sd: (p.seed * 977 + s * 131 + speciesHash(p.species) * 61) % 100003, lam: Math.min(3, Math.max(0.6, r0 * 9)), al: 0, rings: new Set() } : null;
    const base = pos.length / 3, S1 = seg + 1;
    // 樹皮のUV：周方向は整数回で一周（継ぎ目が出ない）、長さ方向は太さに応じた大きさで繰り返す
    // 実寸で貼る（樹種ごとの模様の大きさ）。細い枝は模様を少し縮めて、枝の太さに合わせる
    const tileL = Math.min(BARK2.tile(BARK2_OF[p.species]), Math.max(0.1, r0 * 4)), nU = Math.max(1, Math.round(2 * Math.PI * r0 / tileL));
    // 埋め込み・溶接の枝は、長さ方向の模様の位置を親の節にそろえて始める
    let WR = null; const wrRings = new Set();
    let N = null, vlen = J && Math.abs(J.PF.tile - tileL) < 1e-6 ? J.PF.v : 0, aJ = 0, skH = 1;
    // 根元の一体メッシュがあるとき、幹のチューブはこの輪から上だけ面を張る
    let iTop = -1;
    if (FL && FL.tab) { iTop = pts.findIndex(v => v.y > FL.yTop); if (iTop < 1) iTop = 1; FL.tab.seg = seg; FL.tab.nU = nU; FL.tab.tileL = tileL; FL.tab.iTop = iTop; }
    const prevT = new THREE.Vector3(), q = new THREE.Quaternion(), tan = new THREE.Vector3(), B = new THREE.Vector3();
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i-1)], b = pts[Math.min(pts.length-1, i+1)];
      tan.subVectors(b, a).normalize();
      if (!N) { N = Math.abs(tan.y) < 0.9 ? new THREE.Vector3(0,1,0).cross(tan).normalize() : new THREE.Vector3(1,0,0).cross(tan).normalize(); }
      else { q.setFromUnitVectors(prevT, tan); N.applyQuaternion(q).normalize(); }
      prevT.copy(tan);
      B.crossVectors(tan, N);
      if (i) { const dl = pts[i].distanceTo(pts[i-1]); vlen += dl; aJ += dl; if (KN) KN.al += dl; }
      { const nd = nodeOf.get(pts[i]); if (nd !== undefined) FRM[nd] = { N: N.clone(), B: B.clone(), T: tan.clone(), v: vlen, tile: tileL, nU, seg, r: rs[i] }; }
      // 親の模様の重み：付け根から L0 まで1、Lb で0。重みが0になった最初の輪まではUVを計算する（その先へ補間がにじまないように）
      // 包み込み：太い分かれ目の節から上 Lf の間は、親の表面を子の枝の断面の外形まで（親の節の太さを上限に）ふくらませる
      { const nd = nodeOf.get(pts[i]); if (nd !== undefined && forkKids.has(nd)) {
          const c = pts[i].clone(), ax = tan.clone(), Rn = rs[i], kids = [];
          for (const ks of forkKids.get(nd)) {
            const rb = T.rad[ks], p2 = V(ks), d = p2.clone().sub(c).normalize();
            const e = d.clone().addScaledVector(ax, -ax.dot(d)); if (e.lengthSq() < 1e-6) e.copy(N); e.normalize();
            const r0 = Math.min(Rn * 0.92, rb * 1.08), q0 = c.clone().addScaledVector(e, Math.max(0, Rn * 0.97 - r0));
            kids.push({ q0, p2, d, h2: Math.max(1e-3, p2.clone().sub(c).dot(ax)), r0, rb });
          }
          WR = { c, ax, Rn, kids, Lf: Rn * 1.6 };
        } }
      const wrH = WR ? pts[i].clone().sub(WR.c).dot(WR.ax) : -1, wrF = WR && wrH > 0 && wrH < WR.Lf ? 1 - THREE.MathUtils.smoothstep(wrH, 0, WR.Lf) : 0;
      if (wrF > 0) { wrRings.add(i - 1); wrRings.add(i); wrRings.add(i + 1); }
      const wrK = wrF > 0 ? WR.kids.map(k => { // その高さでの子の中心（親の軸からのずれ）と太さ
        const t = wrH / k.h2, ctr = t <= 1 ? k.q0.clone().lerp(k.p2, t) : k.p2.clone().addScaledVector(k.d, (wrH - k.h2) / Math.max(0.2, k.d.dot(WR.ax)));
        const o = ctr.sub(pts[i]); o.addScaledVector(tan, -tan.dot(o));
        return { o, r: t <= 1 ? k.r0 + (k.rb - k.r0) * t : k.rb };
      }) : null;
      const jw = J ? 1 - THREE.MathUtils.smoothstep(aJ, J.L0, J.Lb) : 0, jOn = J && (i === 0 || aJ - pts[i].distanceTo(pts[i-1]) < J.Lb);
      const sk = RG ? RG.ringSkin(s, pts[i].x, pts[i].y, pts[i].z, skH) : [0, 0, 0, 1]; skH = sk[3];
      // 凸凹の量（付け根の輪・親の模様を混ぜる輪・分かれ目の包み込み・先端の閉じ口には付けない）
      let kn = null;
      if (KN && !(W && i < ringF.length) && !(J && jw > 0.05) && !wrF && i < pts.length - 1 && rs[i] > 0) {
        const fade = Math.min(1, KN.al / (rs[0] * 2 + 0.05)) * Math.min(1, (pts.length - 2 - i) / 3 + 0.34);   // 付け根と先端の近くでは弱める
        const u = KN.al / KN.lam, a = KN.a * fade;
        const sw = 0.6 * vnoise1(KN.sd, u) + 0.4 * vnoise1(KN.sd + 7, u * 2.7);    // ふくらみとくびれ
        kn = { off: 0.025 * a, m: 0.08 * a * sw, e2: 0.06 * a * (0.6 + 0.4 * vnoise1(KN.sd + 3, u * 0.7)), p2: Math.PI * vnoise1(KN.sd + 11, u * 0.5),
          e3: 0.045 * a * vnoise1(KN.sd + 5, u * 1.3), p3: Math.PI * vnoise1(KN.sd + 13, u * 0.6) };
        KN.rings.add(i); if (!KN.base) KN.base = rs[i];   // 根元側の太さ。凸凹でこれより太くはしない（「幹の凸凹」を上げても、上が根元より太くならないように）
      }
      const tabR = FL && FL.tab && i <= iTop + 1 ? (FL.tab.rings[i] = { c: pts[i].clone(), N: N.clone(), B: B.clone(), T: tan.clone(), v: vlen, r: new Float32Array(seg + 1) }) : null;
      for (let j = 0; j <= seg; j++) {
        const th = j / seg * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th);
        const nx = N.x*c + B.x*sn, ny = N.y*c + B.y*sn, nz = N.z*c + B.z*sn;
        let rr = rs[i], rT = 0;
        if (FL) {
          const y = Math.max(0, pts[i].y), e = Math.exp(-y / (FL.h * 0.42)), e2 = Math.exp(-y / (FL.h * 0.45));
          let L = 0;
          for (const o of FL.lob) { const cth = Math.cos(th - o.a); if (cth > 0) L += o.m * Math.pow(cth, o.w); }
          // 根を表示するときは、張り出し（簡易的な根の表現）は付けず、根元をなめらかに少し太らせるだけにする。
          // 根（055-roots.js）が張り出しの代わりになる。両方付けると根と張り出しが重なって見えた（ユーザーの指摘）
          rr = p.roots ? rr * (1 + 0.3 * FL.F * e2) : rr * (1 + 0.3 * FL.F * e2) + FL.R0 * FL.F * (2.4 * L - 0.4) * e;
          // 根の付け根を包み込む：幹と根をなめらかに合わせた形（smooth union）の表面まで、幹の表面を外へ広げる
          // 幹は根元で根に分かれて終わる：yF から下で細り、yB で消える。幹と根をなめらかに合わせた形（smooth union）なので、
          // 根と根の間は股（Y字の分かれ目）になる。根の向きでは根の中に隠れる
          if (p.roots && FL.fil) rr *= Math.sqrt(THREE.MathUtils.smoothstep(pts[i].y, FL.yB, FL.yF));   // 根が1本も無いときは細らせない
          rT = rr;
          if (FL.fil && !(FL.tab && i < iTop)) rr = FL.fil(pts[i], nx, ny, nz, rr);   // 一体メッシュに置き換わる輪では計算しない
          if (!p.roots) rr = Math.max(rs[i] * 0.85, rr);
        }
        if (kn) { const v = kn.m + kn.e2 * Math.cos(2 * (th - kn.p2)) + kn.e3 * Math.cos(3 * (th - kn.p3)), kf = r => Math.min(r * (1 + Math.min(0.2, Math.max(-0.03, v + kn.off))), Math.max(r, KN.base * 0.97)); rr = kf(rr); rT = kf(rT); }
        if (tabR) tabR.r[j] = rT;
        if (FL && FL.tab && i === iTop) rr *= 1.006;   // 一体メッシュとの境の輪はわずかに太く（一体メッシュの縁を覆う）
        if (wrK) { let sp = 0; for (const k of wrK) sp = Math.max(sp, k.o.x * nx + k.o.y * ny + k.o.z * nz + k.r); rr += Math.max(0, Math.min(WR.Rn, sp) - rr) * wrF; }
        let px = pts[i].x + nx*rr, py = pts[i].y + ny*rr, pz = pts[i].z + nz*rr, qx = nx, qy = ny, qz = nz, cf = 1;
        if (W && i < ringF.length) {
          if (i === 0) { // 幹の円柱と、枝の母線の交点に置く（付け根の輪が幹の表面に沿う）
            const o = new THREE.Vector3(px, py, pz), w = o.clone().sub(W.c); w.addScaledVector(W.ax, -W.ax.dot(w));
            const dp = W.d.clone().addScaledVector(W.ax, -W.ax.dot(W.d));
            const a = dp.lengthSq(), b = 2 * w.dot(dp), h0 = o.clone().sub(W.c).dot(W.ax), hd = W.d.dot(W.ax);
            let t = 0, Re = W.Re;
            for (let it = 0; it < 3; it++) { // 交点の高さでの親の太さを使って解き直す
              const c = w.lengthSq() - Re * Re, D = b * b - 4 * a * c;
              t = D > 0 ? (-b + Math.sqrt(D)) / (2 * a) : 0;
              Re = W.ReAt(h0 + hd * t);
            }
            o.addScaledVector(W.d, t); px = o.x; py = o.y; pz = o.z;
          }
          // 法線を幹の法線へ寄せ、陰影の段差を消す
          const tn = new THREE.Vector3(px, py, pz).sub(W.c); tn.addScaledVector(W.ax, -W.ax.dot(tn)).normalize();
          const k = i === 0 ? 0.8 : i === 1 ? 0.3 : 0.1;
          const m = new THREE.Vector3(nx, ny, nz).multiplyScalar(1 - k).addScaledVector(tn, k).normalize();
          qx = m.x; qy = m.y; qz = m.z;
          // 付け根の暗い筋：上側ほど樹皮が押し寄せて暗くなる
          cf = ringF[i] * (1 - (i < 2 ? 0.22 : 0.08) * Math.max(0, ny));
        }
        pos.push(px, py, pz);
        nor.push(qx, qy, qz); col.push(cf, cf, cf);
        swa.push(...PA[i]); swb.push(...PB[i]);
        uvs.push(j / seg * nU, vlen / tileL);
        if (jOn) { // 親の樹皮UV：その点を親の円柱へ写した位置
          const F = J.PF, wx = px - J.c.x, wy = py - J.c.y, wz = pz - J.c.z;
          const h = wx * F.T.x + wy * F.T.y + wz * F.T.z;
          const rx = wx - F.T.x * h, ry = wy - F.T.y * h, rz = wz - F.T.z * h;
          let th = Math.atan2(rx * F.B.x + ry * F.B.y + rz * F.B.z, rx * F.N.x + ry * F.N.y + rz * F.N.z) - J.thC;
          th = J.thC + Math.atan2(Math.sin(th), Math.cos(th));
          uv2.push(th / (Math.PI * 2) * F.nU, (F.v + h) / F.tile, jw);
          if (!W && jw > 0) { // 埋め込みの枝：付け根の法線を親の表面の向き（親の軸からの放射方向）へ寄せ、親との境目の陰影の差をなくす
            const rl = Math.hypot(rx, ry, rz) || 1, kq = 0.6 * jw, o = nor.length - 3;
            const mx = nor[o] * (1 - kq) + rx / rl * kq, my = nor[o+1] * (1 - kq) + ry / rl * kq, mz = nor[o+2] * (1 - kq) + rz / rl * kq, ml = Math.hypot(mx, my, mz) || 1;
            nor[o] = mx / ml; nor[o+1] = my / ml; nor[o+2] = mz / ml;
          }
        } else uv2.push(0, 0, 0);
        skI.push(sk[0], sk[1], 0, 0); skW.push(1 - sk[2], sk[2], 0, 0);
      }
    }
    if (FL || wrRings.size || (KN && KN.rings.size)) { // 断面が丸くないので、法線を隣の頂点から求め直す（ルートフレア、分かれ目の包み込み、凸凹）
      const P3 = (i, j) => { const o = (base + i*S1 + j) * 3; return new THREE.Vector3(pos[o], pos[o+1], pos[o+2]); };
      const nr = pts.length;
      for (let i = 0; i < nr; i++) if (FL || wrRings.has(i) || (KN && KN.rings.has(i))) for (let j = 0; j <= seg; j++) {
        const jp = j === seg ? 1 : j + 1, jm = j === 0 ? seg - 1 : j - 1;
        const dT = P3(i, jp).sub(P3(i, jm)), dV = P3(Math.min(nr-1, i+1), j).sub(P3(Math.max(0, i-1), j));
        const n = dT.cross(dV).normalize(); // j が増える向き×上向き＝外向き（巻き順と合わせて確認）
        const radial = P3(i, j).sub(pts[i]);
        if (n.dot(radial) < 0) n.negate();
        const o = (base + i*S1 + j) * 3; nor[o] = n.x; nor[o+1] = n.y; nor[o+2] = n.z;
      }
    }
    for (let i = Math.max(0, iTop); i < pts.length - 1; i++) for (let j = 0; j < seg; j++) {
      const a = base + i*S1 + j, b = a + 1, c = a + S1, d = b + S1;
      idx.push(a, b, c, b, d, c); // 外向きが表になる巻き順
    }
  }
  // 根（055-roots.js）
  T.rootInfo = null;
  if (p.roots) appendRoots(T, p, FL0, FRM[0], { pos, nor, idx, swa, swb, uvs, col, uv2, skI, skW }, RG ? RG.ringSkin(0, T.px[0], T.py[0], T.pz[0], 1) : [0, 0, 0, 1], RG ? (x, y, z) => RG.ringSkin(0, x, y, z, 1) : null);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(swa, 3));
  g.setAttribute('aB', new THREE.Float32BufferAttribute(swb, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aUV2', new THREE.Float32BufferAttribute(uv2, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skI, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skW, 4));
  g.setIndex(idx);
  return g;
}

