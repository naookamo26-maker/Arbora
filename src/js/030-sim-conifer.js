// 針葉樹：まっすぐな主幹に、段ごとの輪生枝と左右の小枝をつける
// 針葉樹：まっすぐな主幹に段ごとの輪生枝をつけ、枝ごとに平たい「葉の棚」をつくる
//  ・下の枝は下向き、中ほどは水平、上の枝は上向き
//  ・枝の長さや本数を段ごとに崩し、ところどころ枝を欠かせて左右非対称にする
//  ・各枝は2段階の小枝で水平に広がり、棚状の葉の塊になる（段と段のあいだに隙間ができる）
function growConifer(p, R0){
  const T = newTree(), add = T.add, seg = p.seg;
  const trunk = [add(0, 0, 0, -1, 0, 1, 0)];
  let x = 0, z = 0, R = R0;
  // 幹のカーブがあるときは、根元から順にカーブに沿って節を置く。先端より上は、先端の向きから 3m ほどでまっすぐ上へ戻す。
  // 段の枝は高さ÷節の長さ番目の節につくので、高さ（y）で p.H まで積む
  const TC = p.tc ? trunkCurveOf(p.tc) : null, q = [0, 0, 0];
  let s = 0, cx = 0, cy = 0, cz = 0;
  for (let y = seg; y <= p.H; y += seg) {
    const lx = (R()-0.5) * 0.02, lz = (R()-0.5) * 0.02;
    if (TC) {
      trunkCurveAt(TC, s + 2 * seg, q); const w = TC.w * THREE.MathUtils.smoothstep(s,0.65,1.9) * Math.exp(-Math.max(0, s - TC.L) / 3);
      let ux = (q[0] - cx) * w + lx * seg * (1 - w), uy = (q[1] - cy) * w + seg * (1 - w), uz = (q[2] - cz) * w + lz * seg * (1 - w);
      const l = Math.hypot(ux, uy, uz) || 1; ux /= l; uy /= l; uz /= l;
      if (uy < 0.2) { uy = 0.2; const l2 = Math.hypot(ux, uy, uz); ux /= l2; uy /= l2; uz /= l2; }   // 下向きには伸ばさない（段の高さがずれるため）
      cx += ux * seg / uy; cy += seg; cz += uz * seg / uy; s += seg / uy;
      trunk.push(add(cx, cy, cz, trunk[trunk.length-1], ux, uy, uz));
      continue;
    }
    x += lx * seg; z += lz * seg;
    trunk.push(add(x, y, z, trunk[trunk.length-1], lx, 1, lz));
  }
  const C = SPECIES[p.species].cone || {}, flat = C.flat || 0;
  T.storm=new Map();
  T.scars=[];
  let damage;
  const smooth = THREE.MathUtils.smoothstep;
  // sag：枝の途中で下がる角度、rise：先で起き上がる角度（ラジアン）。スギの枝は自重で弓なりに垂れ、先だけ光へ向いて起きる
  const grow = (from, dir, len, sag, rise, level) => {
    let j = from, d = dir.clone(), s = 0, k = 0, az = Math.atan2(dir.z, dir.x);
    const pitch = Math.asin(THREE.MathUtils.clamp(dir.y / dir.length(), -1, 1));
    const steps = Math.max(1, Math.round(len / seg));
    for (let i = 0; i < steps; i++) {
      const tt = i / steps;
      const e = Math.min(1.35, pitch - sag * smooth(tt, 0, 0.6) + rise * smooth(tt, 0.45, 1)) + (R()-0.5) * 0.12;
      az += (R()-0.5) * 0.16;
      d.set(Math.cos(e) * Math.cos(az), Math.sin(e), Math.cos(e) * Math.sin(az));
      j = add(T.px[j] + d.x*seg, T.py[j] + d.y*seg, T.pz[j] + d.z*seg, j, d.x, d.y, d.z);
      if(level===0 && damage && i===2 && steps>=5) T.storm.set(j,damage);
      s += seg;
      // 幹に近い側は日陰で小枝が枯れ落ち、葉の塊は枝の外側に集まる
      if (level < 2 && i < steps - 1 && !(level === 0 && steps > 4 && tt < inner)) {
        // 小枝：水平面内で左右に交互に出し、枝全体が平たい棚になるようにする
        const h = new THREE.Vector3(-d.z, 0, d.x).normalize().multiplyScalar(k++ % 2 ? 1 : -1);
        // スギは小枝が四方に立体的に出て、棚にならず円柱状の房になる（flat が大きいほど立体的）
        if (flat > 0) { const up = new THREE.Vector3().crossVectors(d, h).normalize(); h.addScaledVector(up, (R() - 0.5) * 2 * flat).normalize(); }
        const sd = d.clone().multiplyScalar(0.6).add(h); if (flat <= 0) sd.y *= 0.3; sd.normalize();
        const rem = len - s;
        const f = level === 0 ? 0.5 : 0.65;
        const l2 = Math.min(len * f, rem * 0.9 + 0.25) * (0.55 + 0.45 * R()) * Math.sqrt(p.density);
        // 小枝も付け根から垂れ、先で起きる
        if (l2 > seg * 0.9) grow(j, sd, l2, 0.25 + 0.5 * sag, 0.35 + 0.5 * rise, level + 1);
      }
    }
  };
  let inner = 0;
  const span = p.H - p.clear;
  // 老木は梢の伸びが止まって先が丸くなり、枝が抜けて間隔と長さがふぞろいになる（一般的な知識による。資料は未確認）
  const old = smooth(p.age, 60, 100);
  // 針葉樹は1年に1段ずつ輪生枝をつくる。t 年目の段は、その年の樹高の位置にできる
  const perYear = C.perYear || 1, pw = C.pw ?? 0.85, nbMin = C.nb ? C.nb[0] : 4, nbVar = C.nb ? C.nb[1] - C.nb[0] : 2;
  // 1本立ちの杉（写真）は、樹冠の幅が樹高の約半分で下ほど広く、輪郭はこぶ状の塊が重なってでこぼこする。
  // 向きと高さでゆっくり変わる波で、近くの枝をまとめて伸び縮みさせる。
  const wide = 1 + 0.42 * smooth(p.age, 6, 45), lumpy = C.lump ? C.lump * smooth(p.age, 12, 70) : 0, lumpH = 0.55 + 0.055 * span;
  const ph = [1, 2, 3].map(k => rng(p.seed * 613 + k * 97)() * Math.PI * 2);
  const lobe = (az, y) => (Math.sin(2 * az + 1.3 * y / lumpH + ph[0]) + Math.sin(3 * az - 1.7 * y / lumpH + ph[1]) + 0.8 * Math.sin(az + 0.6 * y / lumpH + ph[2])) / 2;
  const eTop = C.eTop ?? 0.5, eSlope = C.eSlope ?? 0.68, droopK = C.droop ?? 0.35;
  for (let t = 1; t < p.age; t++) for (let u = 0; u < perYear; u++) {
    R = rng(p.seed * 7919 + t * 104729 + u * 7307);           // 段ごとに乱数を分け、樹齢を変えても同じ段は同じ形を保つ
    // 輪生がはっきりした種（モミ）は1年1段。スギは1年に数か所から不規則に枝を出すので段が目立たない
    const y = perYear > 1 ? p.Hc(t - 1 + (u + 0.3 + 0.4 * R()) / perYear) : p.Hc(t);
    if(y>p.H-.2 || (!p.veteran && y<p.clear)) continue;
    // 樹冠下端がこの段を越えた年を求める。方位には段の最初の側枝を使う。
    let lost=Infinity;
    if(y<p.clear){
      lost=t+1;
      while(lost<=p.age && y>=p.Hc(lost)*(.12+.25*(1-Math.exp(-lost/45))**2)) lost++;
    }
    const prune=p.veteran && !u && p.pruneYear>=10 && p.age>=p.pruneYear &&
      t===p.pruneYear-6 && p.pruneYear<=lost;
    let recorded=false;
    const ti = Math.min(trunk.length - 1, Math.round(y / seg));
    const rel = (p.H - y) / span;                                  // 1 = 樹冠の下端, 0 = 頂上
    const L = p.Rb * wide * Math.pow(rel, (pw + 0.62 * (wide - 1)) * (1 - 0.12 * old)) * 1.05 * rel / (rel + 0.05 - 0.03 * old) + 0.15
      + 0.13 * old * p.Rb * smooth(rel, 0.01, 0.12) * (1 - smooth(rel, 0.12, 0.6));   // 老木の丸い梢   // pw が小さいほど上の方まで太い（円柱寄り）。頂上の近くだけは細くとがらせる
    inner = 0.30 * smooth(rel, 0.15, 0.7) * smooth(p.age, 25, 60);
    const elev = eTop - eSlope * rel + p.tropism;                  // 上:斜め上 / 中:水平 / 下:わずかに下向き
    const nb = Math.max(perYear > 1 ? 1 : 3, Math.round((nbMin + R() * nbVar) * Math.sqrt(p.density)));
    const a0 = R() * Math.PI * 2;
    for (let b = 0; b < nb; b++) {
      // 落ちた枝の跡は、樹齢が進んでも同じ方位に残す（以前の保存データは当時の選び方のまま）
      const gap = p.veteran==='age' && lost<=p.age ? 0.18 : 0.18 + (0.16 + 0.16 * smooth(rel, 0.45, 1)) * old;
      if (R() < gap * (0.5 + p.rough)) continue;                  // ところどころ枝を欠かす
      const az = a0 + b * Math.PI * 2 / nb + (R()-0.5) * 0.7;
      const swell = lumpy * lobe(az, y);
      const e = elev + (R()-0.5) * 0.25;
      const dir = new THREE.Vector3(Math.cos(e)*Math.cos(az), Math.sin(e), Math.cos(e)*Math.sin(az));
      if((prune || lost<=p.age) && !recorded){
        recorded=true;
        const year=prune?p.pruneYear:lost;
        if(year-t>=4) T.scars.push({node:trunk[ti],id:t*100+u,year,life:year-t,
          pruned:prune,x:Math.cos(az),y:0,z:Math.sin(az)});
        if(lost<=p.age) break;
        continue;
      }
      damage=null;
      if(p.breakage){
        const year=t+7;
        if(year<=p.age && stormYear(p.seed,year) && u===0 && b===0) damage={year,load:32};
      }
      // 同じ段の枝も付く高さをずらし、樹冠の輪郭が段々にならないようにする
      const node = b ? THREE.MathUtils.clamp(ti + Math.round((R()-0.5) * 5), 1, trunk.length - 1) : ti;
      grow(trunk[node], dir, L * (0.72 - 0.17 * old + (0.56 + 0.34 * old) * R() * (0.5 + p.rough)) * (1 + swell), 0.12 + rel * droopK, (C.rise ? C.rise[0] + C.rise[1] * rel : 0.30 + 0.65 * rel), 0);
    }
  }
  return T;
}

