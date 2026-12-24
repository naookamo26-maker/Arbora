/* ---------- 木部の面を減らす（LOD 用） ----------
   画面と同じ木部の三角形を、形の狂いが小さい所から順にまとめて減らす（二次誤差による辺の縮約）。
   頂点は新しく作らず、元の頂点のどれかへ寄せる。UV・風の揺れ・骨・遮蔽の値が元のまま使えるので、
   どの段でも樹皮の絵がずれず、同じように揺れる。
   ・UVの切れ目（seamSources）は、切れ目に沿ってだけ縮める。両側の頂点は対で動くので、すき間は開かない
   ・筒の周りは3面より減らない。目標に届かないときは、小枝を小さいものから外す。
     幹とつながった枝は、周りが3点になった所で枝先を切り落とし、切り口を1枚の面でふさぐ
   Worker でも動く（画面に触らない）。
   m：{ index, position, normal, uv, seams（切れ目の複製が指す元の頂点）, points（元の頂点の数） }
   goals：残す三角形の数（多い順）。tight：これより少ない段では、幹が歪むより先に小枝を減らす
   戻り値は段ごとの { index, face, normal } で、頂点の番号は元のまま。face は面ごとの、材質を引き継ぐ元の面の番号 */
function simplifyWood({ index, position: P3, normal, uv, seams, points }, goals, tight){
  const vertices = P3.length / 3, at = v => v < points ? v : seams[v - points];
  let ix = Uint32Array.from(index), faces = ix.length / 3, from = Uint32Array.from({ length: faces }, (_, f) => f);
  // 頂点ごとの誤差の式（対称行列の10個の値）と、まとめた面の法線の和
  const Q = new Float64Array(points * 10), N = new Float64Array(points * 3);
  const plane = (v, a, b, c, d, w) => { let o = v * 10; for (const x of [a*a, a*b, a*c, a*d, b*b, b*c, b*d, c*c, c*d, d*d]) Q[o++] += x * w; };
  const E = new Float64Array(6), G = new Float64Array(3);
  // 面の法線（長さは面積の2倍）を G に入れる。a の代わりに to を使って、動かした後の面も調べる
  const cross = (a, b, c) => {
    for (let k = 0; k < 3; k++) { E[k] = P3[b*3+k] - P3[a*3+k]; E[3+k] = P3[c*3+k] - P3[a*3+k]; }
    G[0] = E[1]*E[5] - E[2]*E[4]; G[1] = E[2]*E[3] - E[0]*E[5]; G[2] = E[0]*E[4] - E[1]*E[3];
    return Math.hypot(G[0], G[1], G[2]);
  };
  const flat = (a, b, c) => (uv[b*2] - uv[a*2]) * (uv[c*2+1] - uv[a*2+1]) - (uv[b*2+1] - uv[a*2+1]) * (uv[c*2] - uv[a*2]);
  const cost = (a, b) => {   // a を b へ寄せたときの誤差
    const x = P3[b*3], y = P3[b*3+1], z = P3[b*3+2]; let s = 0;
    for (let o = a * 10, k = 0; k < 2; k++, o = b * 10)
      s += Q[o]*x*x + 2*Q[o+1]*x*y + 2*Q[o+2]*x*z + 2*Q[o+3]*x + Q[o+4]*y*y + 2*Q[o+5]*y*z + 2*Q[o+6]*y + Q[o+7]*z*z + 2*Q[o+8]*z + Q[o+9];
    return Math.max(0, s);
  };
  for (let f = 0; f < faces; f++) {
    const v = [at(ix[f*3]), at(ix[f*3+1]), at(ix[f*3+2])], l = cross(...v);
    for (const p of v) for (let k = 0; k < 3; k++) N[p*3+k] += normal[p*3+k] * (l + 1e-12);
    if (l < 1e-14) continue;
    const [a, b, c] = [G[0]/l, G[1]/l, G[2]/l], d = -(a*P3[v[0]*3] + b*P3[v[0]*3+1] + c*P3[v[0]*3+2]);
    for (const p of v) plane(p, a, b, c, d, l / 6);
  }
  // 面のつながり：点ごとの面の一覧
  const start = new Uint32Array(points + 1); let around = new Uint32Array(0);
  function link(){
    start.fill(0);
    for (let i = 0; i < faces * 3; i++) start[at(ix[i]) + 1]++;
    for (let i = 0; i < points; i++) start[i+1] += start[i];
    around = new Uint32Array(faces * 3); const n = start.slice();
    for (let i = 0; i < faces * 3; i++) around[n[at(ix[i])]++] = i;   // 面の角の番号（面 = 番号 / 3）
  }
  // 辺 a→b を使う面の角。戻り値は [面の数, 切れ目か]。wedge に、a 側の頂点 → b 側の頂点の対応を入れる
  const wedge = new Map();
  function edge(a, b){
    wedge.clear(); let n = 0, clash = false;
    for (let i = start[a]; i < start[a+1]; i++) {
      const c = around[i], f = c - c % 3, va = ix[c];
      for (let k = 0; k < 3; k++) if (at(ix[f+k]) === b) { n++; const old = wedge.get(va); if (old !== undefined && old !== ix[f+k]) clash = true; wedge.set(va, ix[f+k]); }
    }
    return clash ? 0 : n;
  }
  // 切れ端の縁：1枚の面しか使っていない辺。縁に立つ面を誤差に足して、縁の形を守る
  const rim = new Uint8Array(points), mark = new Uint32Array(points); let stamp = 0;
  function rims(){
    for (let a = 0; a < points; a++) for (let i = start[a]; i < start[a+1]; i++) {
      const c = around[i], f = c - c % 3, b = at(ix[f + (c - f + 1) % 3]); let n = 0;
      for (let j = start[a]; j < start[a+1]; j++) { const g = around[j] - around[j] % 3; if (at(ix[g]) === b || at(ix[g+1]) === b || at(ix[g+2]) === b) n++; }
      if (n !== 1) continue;
      rim[a] = rim[b] = 1;
      const l = cross(at(ix[f]), at(ix[f+1]), at(ix[f+2])); if (l < 1e-14) continue;
      const n3 = [G[0]/l, G[1]/l, G[2]/l], e = [0, 1, 2].map(k => P3[b*3+k] - P3[a*3+k]), h = [e[1]*n3[2]-e[2]*n3[1], e[2]*n3[0]-e[0]*n3[2], e[0]*n3[1]-e[1]*n3[0]], s = Math.hypot(...h);
      if (s < 1e-9) continue;
      const d = -(h[0]*P3[a*3] + h[1]*P3[a*3+1] + h[2]*P3[a*3+2]) / s;
      for (const p of [a, b]) plane(p, h[0]/s, h[1]/s, h[2]/s, d, s * s);
    }
  }
  // a を b へ寄せてよいか。wedge は edge(a, b) の結果
  function allowed(a, b){
    const n = edge(a, b);
    if (!n || n > 2 || rim[a] && n !== 1) return false;
    stamp++; let shared = 0;
    for (let i = start[b]; i < start[b+1]; i++) { const f = around[i] - around[i] % 3; for (let k = 0; k < 3; k++) mark[at(ix[f+k])] = stamp; }
    mark[a] = mark[b] = 0;
    for (let i = start[a]; i < start[a+1]; i++) {
      const c = around[i], f = c - c % 3, q = ix[c], r = ix[f + (c - f + 1) % 3], s = ix[f + (c - f + 2) % 3], pr = at(r), ps = at(s);
      for (const p of [pr, ps]) if (mark[p] === stamp) { mark[p] = 0; shared++; }   // 両方につながる点。面の数より多ければ、筒がつぶれる
      if (pr === b || ps === b) continue;
      const to = wedge.get(q); if (to === undefined) return false;   // 切れ目をまたぐ
      const l0 = cross(a, pr, ps), x = G[0], y = G[1], z = G[2], l1 = cross(b, pr, ps);
      if (l1 < 1e-13 || (x*G[0] + y*G[1] + z*G[2]) < .25 * l0 * l1) return false;   // 面が裏返る・大きく折れる
      const u0 = flat(q, r, s), u1 = flat(to, r, s);
      if (u0 * u1 <= 0 && Math.abs(u0) > 1e-12 || Math.abs(u1) * l0 < .2 * Math.abs(u0) * l1) return false;   // 樹皮の絵が裏返る・引き伸びる
    }
    return shared === n;
  }
  // 木のてっぺんと、四方のいちばん外へ伸びた枝は動かさず、外しもしない。全体の輪郭を保つ
  const ends = [[0, 1], [0, -1], [1, 1], [2, 1], [2, -1]].map(([k, way]) => { let far = -1; for (let i = 0; i < faces * 3; i++) { const p = at(ix[i]); if (far < 0 || way * P3[p*3+k] > way * P3[far*3+k]) far = p; } return far; });
  // 1度に許すずれの幅（面からの平均の距離、m）。幹や太い枝がこれより歪むなら、先に小枝を外す。外せる小枝がなくなったら広げる。
  // 面の足りない軽い段（tight より少ない）だけで使う
  const SLACK = .003 * (P3[ends[0]*3+1] - P3[ends[1]*3+1]); let slack = SLACK;
  const weight = v => Q[v*10] + Q[v*10+4] + Q[v*10+7];   // 誤差の式に入れた面の広さの和
  const locked = new Uint32Array(points), near = new Int32Array(32), toll = new Float64Array(32); let round = 0;
  // 点ごとの、いちばん狂わない寄せ先と、その誤差。前の回から周りが変わった点（stale）だけを選び直す
  const best = new Int32Array(points).fill(-1), price = new Float64Array(points), stale = new Uint8Array(points).fill(1);
  function pass(goal){
    link(); if (!round++) rims();
    const list = [];
    for (let a = 0; a < points; a++) {
      if (start[a] === start[a+1] || ends.includes(a)) continue;
      if (!stale[a]) { if (best[a] >= 0) list.push(a); continue; }
      stale[a] = 0;
      // 狂いの小さい候補から順に、寄せてよいかを調べる（調べるほうが重いので、最初に通ったもので決める）
      let n = 0; stamp++;
      for (let i = start[a]; i < start[a+1]; i++) {
        const c = around[i], f = c - c % 3;
        for (let k = 1; k < 3; k++) { const b = at(ix[f + (c - f + k) % 3]); if (mark[b] !== stamp && n < 32) { mark[b] = stamp; near[n] = b; toll[n++] = cost(a, b); } }
      }
      let low = Infinity, to = -1;
      for (let t = 0; t < Math.min(n, 5); t++) {
        let j = 0; for (let k = 1; k < n; k++) if (toll[k] < toll[j]) j = k;
        if (toll[j] > slack * slack * (weight(a) + weight(near[j]))) { stale[a] = 1; break; }
        if (allowed(a, near[j])) { low = toll[j]; to = near[j]; break; }
        toll[j] = Infinity;
      }
      best[a] = to; price[a] = low;
      if (to >= 0) list.push(a);
    }
    list.sort((p, q) => price[p] - price[q]);
    // 安い順に寄せる。1回に進めすぎると先の順番が悪くなるので、残りの一部だけにする
    const limit = list.length ? price[list[Math.min(list.length - 1, Math.floor(list.length * .55))]] : 0;
    let left = faces, moved = 0; const swap = new Map();
    for (const a of list) {
      if (left <= goal || price[a] > limit && moved > 0) break;
      const b = best[a]; let busy = locked[a] === round || locked[b] === round;
      for (let i = start[a]; !busy && i < start[a+1]; i++) { const f = around[i] - around[i] % 3; for (let k = 0; k < 3; k++) if (locked[at(ix[f+k])] === round) busy = true; }
      if (busy) continue;
      if (!allowed(a, b) || cost(a, b) > 1.5 * price[a] + 1e-12) { stale[a] = 1; continue; }
      for (const [p, q] of wedge) swap.set(p, q);
      for (let i = start[a]; i < start[a+1]; i++) { const f = around[i] - around[i] % 3; for (let k = 0; k < 3; k++) { const p = at(ix[f+k]); locked[p] = round; stale[p] = 1; } }
      left -= rim[a] ? 1 : 2; moved++;
      for (let k = 0; k < 10; k++) Q[b*10+k] += Q[a*10+k];
      for (let k = 0; k < 3; k++) N[b*3+k] += N[a*3+k];
    }
    // 寄せた頂点へ付け替え、つぶれた面を捨てる
    let n = 0;
    for (let f = 0; f < faces; f++) {
      const v = [0, 1, 2].map(k => swap.get(ix[f*3+k]) ?? ix[f*3+k]);
      if (at(v[0]) === at(v[1]) || at(v[1]) === at(v[2]) || at(v[2]) === at(v[0])) continue;
      ix.set(v, n * 3); from[n++] = from[f];
    }
    const gone = faces - n; faces = n;
    return gone;
  }
  // 小枝を、表面積の小さいものから外す：離れた小枝は丸ごと、つながった枝は切れる所から先
  function prune(goal){
    link();
    // 辺ごとの、両側の面。3枚以上が使う辺は通れない（-2）
    const sides = new Map(), key = (p, q) => p < q ? p * points + q : q * points + p, size = new Float64Array(faces);
    for (let f = 0; f < faces; f++) {
      const v = [0, 1, 2].map(k => at(ix[f*3+k])); size[f] = cross(...v);
      for (let k = 0; k < 3; k++) { const e = key(v[k], v[(k+1)%3]), s = sides.get(e); if (!s) sides.set(e, [f, -1]); else if (s[1] === -1) s[1] = f; else s[1] = -2; }
    }
    // f から辺づたいに届く面。ring の辺は越えない。most 枚を超えるか、stop に着いたら null
    const seen = new Uint32Array(faces); let visit = 0;
    function reach(f, ring, most, stop){
      const out = [f]; seen[f] = ++visit;
      for (let i = 0; i < out.length; i++) {
        if (out.length > most) return null;
        const v = [0, 1, 2].map(k => at(ix[out[i]*3+k]));
        for (let k = 0; k < 3; k++) {
          const e = key(v[k], v[(k+1)%3]); if (ring.includes(e)) continue;
          for (const g of sides.get(e)) if (g >= 0 && seen[g] !== visit) { if (g === stop) return null; seen[g] = visit; out.push(g); }
        }
      }
      return out;
    }
    const copies = p => { const out = new Set(); for (let i = start[p]; i < start[p+1]; i++) out.add(ix[around[i]]); return out; };
    const parts = [], add = (list, ring) => { if (!list.some(f => [0, 1, 2].some(k => ends.includes(at(ix[f*3+k]))))) parts.push({ list, ring, area: list.reduce((t, f) => t + size[f], 0) }); };
    // 離れた小枝。いちばん面の多いもの（幹）は残す
    const done = new Uint8Array(faces), alone = [];
    for (let f = 0; f < faces; f++) if (!done[f]) { const list = reach(f, [], Infinity, -1); for (const g of list) done[g] = 1; alone.push(list); }
    const trunk = alone.reduce((p, q) => q.length > p.length ? q : p);
    for (const list of alone) if (list !== trunk) add(list, null);
    // つながった枝の切れる所：互いに辺でつながっているのに面がない3点。その先が木から離れるなら、枝先として外せる
    const MOST = 300, next = new Map();
    for (const e of sides.keys()) { const p = Math.floor(e / points), q = e % points; for (const [m, n] of [[p, q], [q, p]]) { const l = next.get(m); if (l) l.add(n); else next.set(m, new Set([n])); } }
    for (const [e, [f, g]] of sides) {
      const a = Math.floor(e / points), b = e % points; if (g < 0) continue;
      for (const c of next.get(a)) {
        if (c < b || !next.get(b).has(c)) continue;   // a < b < c の順に1度だけ調べる
        const ring = [e, key(b, c), key(c, a)];
        if ([f, g].some(t => [0, 1, 2].some(k => at(ix[t*3+k]) === c)) || ring.some(t => sides.get(t)[1] < 0)) continue;
        const one = reach(f, ring, MOST, g), two = reach(g, ring, MOST, f), list = one && two ? (one.length < two.length ? one : two) : one ?? two;
        if (list && list.length > 1) add(list, ring);
      }
    }
    parts.sort((p, q) => p.area - q.area);
    const gone = new Uint8Array(faces), keep = new Uint8Array(faces), caps = []; let left = faces;
    for (const { list, ring } of parts) {
      if (left <= goal) break;
      if (list.some(f => gone[f] || keep[f])) continue;
      if (ring) {
        const inside = new Set(list), stay = ring.map(e => sides.get(e).find(f => !inside.has(f)));
        if (stay.some(f => f === undefined || gone[f])) continue;
        // ふたは、残る側の頂点を使い、残る側の面と逆の順に回す
        const [p, q, r] = [Math.floor(ring[0] / points), ring[0] % points, ring[1] % points], f = stay[0] * 3, v = [0, 1, 2].map(k => at(ix[f+k]));
        const turn = v[(v.indexOf(p) + 1) % 3] === q ? [q, p, r] : [p, q, r], [A, B, C] = turn.map(copies);
        // UVの切れ目をまたぐ点は複製から選べる。樹皮の絵が裏返らず、いちばん伸びない組にする。なければ切らない
        let cap = null, least = Infinity;
        for (const a of A) for (const b of B) for (const c of C) { const u = flat(a, b, c); if (u > 1e-9 && u < least) { least = u; cap = [a, b, c]; } }
        if (!cap) continue;
        for (const t of stay) keep[t] = 1;
        for (const n of [p, q, r]) stale[n] = 1;
        for (const n of [p, q, r]) for (const o of next.get(n)) stale[o] = 1;
        caps.push([...cap, from[stay[0]]]); left++;
      }
      for (const f of list) gone[f] = 1;
      left -= list.length;
    }
    let n = 0;
    for (let f = 0; f < faces; f++) if (!gone[f]) { ix.copyWithin(n * 3, f * 3, f * 3 + 3); from[n++] = from[f]; }
    for (const [a, b, c, m] of caps) { ix.set([a, b, c], n * 3); from[n++] = m; }
    faces = n;
  }
  return goals.map(goal => {
    slack = goal < tight ? SLACK : Infinity;
    // 小枝だけで目標の半分を超えるときは、先に減らしておく（残りは、幹と主枝の丸みに使う）
    for (let i = 0; i < 200 && faces > goal; i++) {
      if (pass(goal) < Math.max(8, .004 * faces)) { const before = faces; prune(Math.max(goal, faces * .8)); if (before === faces) { if (slack === Infinity) break; slack = Infinity; } }
    }
    const out = new Float32Array(vertices * 3);
    for (let v = 0; v < vertices; v++) { const p = at(v) * 3, l = Math.hypot(N[p], N[p+1], N[p+2]) || 1; for (let k = 0; k < 3; k++) out[v*3+k] = N[p+k] / l; }
    return { index: ix.slice(0, faces * 3), face: from.slice(0, faces), normal: out };
  });
}
