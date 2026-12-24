/* ---------- 木部の面を減らす（LOD 用） ----------
   画面と同じ木部の三角形を、形の狂いが小さい所から順にまとめて減らす（二次誤差による辺の縮約）。
   頂点は新しく作らず、元の頂点のどれかへ寄せる。UV・風の揺れ・骨・遮蔽の値が元のまま使えるので、
   どの段でも樹皮の絵がずれず、同じように揺れる。
   ・UVの切れ目（seamSources）は、切れ目に沿ってだけ縮める。両側の頂点は対で動くので、すき間は開かない
   ・筒の周りは3面より減らない。目標に届かないときは、離れた小枝を小さいものから外す
   Worker でも動く（画面に触らない）。
   m：{ index, position, normal, uv, seams（切れ目の複製が指す元の頂点）, points（元の頂点の数）, material（面ごとの材質の番号） }
   goals：残す三角形の数（多い順）。戻り値は段ごとの { index, material, normal } で、頂点の番号は元のまま */
function simplifyWood({ index, position: P3, normal, uv, seams, points, material }, goals){
  const vertices = P3.length / 3, at = v => v < points ? v : seams[v - points];
  let ix = Uint32Array.from(index), mat = Uint8Array.from(material), faces = ix.length / 3;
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
  const locked = new Uint32Array(points), near = new Int32Array(32), toll = new Float64Array(32); let round = 0;
  // 点ごとの、いちばん狂わない寄せ先と、その誤差。前の回から周りが変わった点（stale）だけを選び直す
  const best = new Int32Array(points).fill(-1), price = new Float64Array(points), stale = new Uint8Array(points).fill(1);
  function pass(goal){
    link(); if (!round++) rims();
    const list = [];
    for (let a = 0; a < points; a++) {
      if (start[a] === start[a+1]) continue;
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
      ix.set(v, n * 3); mat[n++] = mat[f];
    }
    const gone = faces - n; faces = n;
    return gone;
  }
  // 離れた小枝を、小さいものから外す
  function prune(goal){
    const up = Int32Array.from({ length: points }, (_, i) => i), top = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    for (let f = 0; f < faces; f++) { const a = top(at(ix[f*3])); up[top(at(ix[f*3+1]))] = a; up[top(at(ix[f*3+2]))] = top(a); }
    const size = new Map(), many = new Map();
    for (let f = 0; f < faces; f++) { const r = top(at(ix[f*3])); size.set(r, (size.get(r) || 0) + cross(at(ix[f*3]), at(ix[f*3+1]), at(ix[f*3+2]))); many.set(r, (many.get(r) || 0) + 1); }
    const order = [...size.keys()].sort((a, b) => size.get(a) - size.get(b)), drop = new Set(); let left = faces;
    order.pop();   // いちばん大きいもの（幹）は残す
    for (const r of order) { if (left <= goal) break; drop.add(r); left -= many.get(r); }
    let n = 0;
    for (let f = 0; f < faces; f++) if (!drop.has(top(at(ix[f*3])))) { ix.copyWithin(n * 3, f * 3, f * 3 + 3); mat[n++] = mat[f]; }
    faces = n;
  }
  return goals.map(goal => {
    // 小枝だけで目標の半分を超えるときは、先に減らしておく（残りは、幹と主枝の丸みに使う）
    for (let i = 0; i < 60 && faces > goal; i++) {
      if (pass(goal) < Math.max(8, .004 * faces)) { const before = faces; prune(Math.max(goal, faces * .8)); if (before === faces) break; }
    }
    const out = new Float32Array(vertices * 3);
    for (let v = 0; v < vertices; v++) { const p = at(v) * 3, l = Math.hypot(N[p], N[p+1], N[p+2]) || 1; for (let k = 0; k < 3; k++) out[v*3+k] = N[p+k] / l; }
    return { index: ix.slice(0, faces * 3), material: mat.slice(0, faces), normal: out };
  });
}
