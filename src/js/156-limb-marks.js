/* ---------- 木の上の線とつまみ ----------
   造形（157）の枝の線、点、切る所、樹冠の輪、木全体を曲げる線（155）、主根（156-root-editor）と、選んだ点の太さ・角ばりのつまみを、キャンバスに重ねた SVG に描く。
   ここは描くだけで、つかむ・動かすは 157 が座標で判断する。描いたつまみには、画面での位置 xy（#stage の中の画素）を入れておく。
   つまみは枝を輪切りにする向きの輪で、水色の側を引くと太さ、反対側の黄色を引くと角ばりが変わる */
const limbMarks = (() => {
  const svg = $('marks'), DARK = '#10130f', LEAF = '#c5de78', THICK = '#5ccbff', SHARP = '#ffd23f', CUT = '#ff3b2f';
  const TRACK = 40, ring = thick => .3 + .7 * thick;   // 角ばりのつまみが動く長さ（画素）と、太さに応じた輪の大きさ
  // 線の見せ方：[縁の濃さ, 縁の太さ, 色, 濃さ, 太さ]
  const LOOK = { on: [1, 8, LEAF, 1, 3.5], hot: [.8, 7, '#fff', 1, 3], near: [.5, 5, '#fff', 1, 2.4], far: [.18, 3, '#fff', .5, 1.2], ring: [.5, 4.5, '#fff', 1, 1.8], side: [.3, 3, '#fff', .7, 1.2], picked: [.6, 7, LEAF, 1, 3], cutline: [1, 7, CUT, 1, 3.5, '#fff'] };
  const v = new THREE.Vector3();
  let W = 1, H = 1;
  function project(at){ v.set(at[0], at[1], at[2]).project(camera); return v.z > 1 ? null : { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H }; }
  const f = n => n.toFixed(1);
  // 点の並びを線にする。画面の後ろへ回った所と、hide が真の所では切る
  function trace(pts, hide){
    let d = '', pen = false;
    for (let i = 0; i < pts.length; i++) { const p = hide && hide(i) ? null : project(pts[i]); if (p) d += (pen ? 'L' : 'M') + f(p.x) + ' ' + f(p.y); pen = !!p; }
    return d;
  }
  function stroke(d, look, dim = 1){
    if (!d) return '';
    const [edge, wide, color, solid, thin, rim = DARK] = LOOK[look], line = (c, o, w) => `<path d="${d}" fill="none" stroke="${c}" stroke-opacity="${o * dim}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
    return line(rim, edge, wide) + line(color, solid, thin);
  }
  /* 点を引いたときに動く範囲。動く割合 pull に応じて、太く明るい帯にする。重なっても濃くならないように、帯をまとめて半透明にする */
  const PULL_STEPS = 10, cool = new THREE.Color('#7a3d12'), warm = new THREE.Color('#ff9a2e');
  function halo(list, faint){
    let s = '';
    for (let step = 1; step <= PULL_STEPS; step++) {   // 弱い所から描き、強い所を上に重ねる
      let d = ''; const w = step / PULL_STEPS;
      for (const { pts, pull } of list) for (let i = 1, pen = false; i < pts.length; i++) {
        const on = Math.round((pull[i - 1] + pull[i]) / 2 * PULL_STEPS) === step, a = on && project(pts[i - 1]), b = on && project(pts[i]);
        if (a && b) d += (pen ? '' : 'M' + f(a.x) + ' ' + f(a.y)) + 'L' + f(b.x) + ' ' + f(b.y); pen = !!(a && b);
      }
      if (d) s += `<path d="${d}" fill="none" stroke="#${cool.clone().lerp(warm, w).getHexString()}" stroke-width="${f((faint ? 2 : 6) + (faint ? 7 : 18) * w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    return s && `<g opacity="${faint ? .45 : .8}">${s}</g>`;
  }
  const dot = (p, r, fill, edge = DARK) => `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${r}" fill="${fill}" stroke="${edge}" stroke-width="2.5"/>`;
  function mark(h){
    const p = h.xy;
    switch (h.kind) {
      case 'limb': { const z = h.on ? 8 : 5.5; return `<rect x="${-z}" y="${-z}" width="${2 * z}" height="${2 * z}" rx="${z * (1 - .85 * h.sharp)}" transform="translate(${f(p.x)} ${f(p.y)}) rotate(45)" fill="${h.on ? '#fff' : h.pin ? '#be88ff' : LEAF}" stroke="${h.on && h.pin ? '#7d3fd0' : DARK}" stroke-width="2.5"/>`; }
      case 'seat': case 'base': return dot(p, h.on ? 8 : 6, h.on ? '#fff' : h.pin ? '#be88ff' : '#3fa9ff', h.on ? '#1d6fb8' : DARK);
      case 'spot': return dot(p, 8, LEAF);
      case 'plus': return dot(p, 9, '#fff') + `<path d="M${f(p.x - 4.5)} ${f(p.y)}h9M${f(p.x)} ${f(p.y - 4.5)}v9" stroke="${DARK}" stroke-width="2.4" stroke-linecap="round"/>`;
      case 'cut': return dot(p, h.on ? 8 : 5.5, h.on ? '#fff' : '#ff5b47', h.on ? '#d03526' : '#fff');
      case 'doom': return dot(p, 13, '#ff5b47', '#fff') + `<path d="M${f(p.x - 5)} ${f(p.y - 5)}l10 10m0 -10l-10 10" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>`;
      case 'pole': return dot(p, 6, '#fff');
      case 'rim': return dot(p, 7, h.on ? '#fff' : LEAF);
      case 'tip': return dot(p, h.on ? 8 : 6, h.on ? LEAF : '#fff');
      case 'mid': return dot(p, 7, SHARP);
      case 'knot': return dot(p, h.back ? 4.5 : 6.5, h.back ? '#8fa257' : LEAF);
    }
    return '';
  }

  /* ---------- 太さと角ばりのつまみ ---------- */
  const tag = (o, n, text) => { const w = 14 + [...text].reduce((s, c) => s + (c > '\u00ff' ? 13 : 7.6), 0), d = 20 + Math.abs(n.x) * w / 2 + Math.abs(n.y) * 11, want = o.x + n.x * d, x = Math.max(w / 2 + 4, Math.min(W - w / 2 - 4, want)), y = Math.abs(x - want) > 4 ? o.y + (n.y < 0 ? -28 : 28) : o.y + n.y * d; return `<rect x="${f(x - w / 2)}" y="${f(y - 11)}" width="${f(w)}" height="22" rx="6" fill="${DARK}" fill-opacity=".86"/><text x="${f(x)}" y="${f(y + 4.5)}" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">${text}</text>`; };
  const knob = (o, color, glyph, turn, ink = DARK) => `<g transform="translate(${f(o.x)} ${f(o.y)}) rotate(${f(turn)})"><circle r="12" fill="${color}" stroke="${DARK}" stroke-width="2.5"/><path d="${glyph}" fill="none" stroke="${ink}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  /* 選んだ点を消すつまみ。点から少し離した所に、太さ・角ばりのつまみ（grips）、線、ほかの点と重ならない向きを選んで置く。
     視点を少し回しただけで飛び移らないように、前の向きをひいきする */
  const TRASH = 'M-5 -4H5M-2 -4V-6H2V-4M-3.8 -4L-3 5.5H3L3.8 -4';
  let dropTurn = 0;
  function dropKnob(at, grips, handles, paths){
    const p = project(at); if (!p) return null;
    const free = clear(), far = isMobile() ? 54 : 46, line = paths.filter(q => q.look === 'on').flatMap(q => q.pts.map(project)).filter(q => q && Math.hypot(q.x - p.x, q.y - p.y) < 110), things = [...grips.map(g => g.xy), ...handles.map(h => h.xy)];
    let best = null, most = -Infinity;
    for (let k = 0; k < 16; k++) for (const r of [far, far + 24]) {
      const w = k * Math.PI / 8, n = { x: Math.cos(w), y: Math.sin(w) }, o = { x: p.x + n.x * r, y: p.y + n.y * r }, label = { x: o.x + n.x * 34, y: o.y + n.y * 26 }, gap = (list, q) => list.reduce((m, t) => Math.min(m, Math.hypot(t.x - q.x, t.y - q.y)), 60);
      const score = gap(things, o) + .6 * gap(things, label) + .5 * gap(line, o) + (free(o) && free(label) ? 0 : -200) - (r > far ? 12 : 0) + (k === dropTurn ? 14 : 0);
      if (score > most) { most = score; best = { k, n, o }; }
    }
    dropTurn = best.k;
    return { top: tag(best.o, best.n, '消す') + knob(best.o, '#fff', TRASH, 0, '#c22f20'), grip: { kind: 'drop', xy: best.o } };
  }
  /* 動く範囲の端のつまみ。線の上の端から横へ出した柄の先に置き、ほかのつまみと点から離れた側を選ぶ。side：前に選んだ側 */
  const RANGE = '#ff9a2e', rangeSide = {};
  function rangeKnob(g, things){
    const p = project(g.at), a = project(g.along[0]), b = project(g.along[1]); if (!p || !a || !b) return null;
    const free = clear(), m = Math.hypot(b.x - a.x, b.y - a.y), u = m > .5 ? { x: (b.x - a.x) / m, y: (b.y - a.y) / m } : { x: 0, y: -1 };
    let best = null, most = -Infinity;
    for (const s of g.hold ? [rangeSide[g.side]?.s ?? 1] : [1, -1]) for (const r of g.hold ? [rangeSide[g.side]?.r ?? 34] : [34, 52, 70]) {
      const n = { x: -u.y * s, y: u.x * s }, o = { x: p.x + n.x * r, y: p.y + n.y * r }, gap = things.reduce((m, t) => Math.min(m, Math.hypot(t.x - o.x, t.y - o.y)), 44);
      const score = gap - (free(o) ? 0 : 200) - .35 * (r - 34) + (rangeSide[g.side]?.s === s && rangeSide[g.side].r === r ? 8 : 0);
      if (score > most) { most = score; best = { s, r, n, o }; }
    }
    rangeSide[g.side] = { s: best.s, r: best.r };
    const { n, o } = best, d = `M${f(p.x - n.x * 9)} ${f(p.y - n.y * 9)}L${f(o.x)} ${f(o.y)}`;
    return { grip: { kind: 'range', side: g.side, xy: o, foot: p },
      stem: `<path d="${d}" stroke="${DARK}" stroke-width="6.5" stroke-linecap="round"/><path d="${d}" stroke="${RANGE}" stroke-width="3" stroke-linecap="round"/>`,
      knob: knob(o, RANGE, 'M-6.5 0H6.5M-3.5 -3L-6.5 0L-3.5 3M3.5 -3L6.5 0L3.5 3', Math.atan2(u.y, u.x) * 180 / Math.PI) + (g.quiet ? '' : tag(o, n, g.hold ? g.text : '範囲')) };
  }
  let side = null;   // 前に描いた向き。視点を回しても、つまみが左右へ飛び移らないようにする
  // 帯やボタンの下に隠れず、画面の中にある所か
  function clear(){
    const o = svg.getBoundingClientRect(), low = H - (isMobile() ? 12 : 0), over = ['display', 'tools', 'views', 'confirm'].map(id => $(id).getBoundingClientRect()).filter(r => r.width);
    return p => p.x > 16 && p.x < W - 16 && p.y > 16 && p.y < low - 16 && !over.some(r => p.x > r.left - o.left - 15 && p.x < r.right - o.left + 15 && p.y > r.top - o.top - 15 && p.y < r.bottom - o.top + 15);
  }
  // g：{ key, at, along（枝の向き）, radius（点の太さを掛ける前の半径）, thick, sharp（null なら角ばりは出さない）, hold（つかんでいるつまみ） }
  function gizmo(g){
    const c = new THREE.Vector3(...g.at), p = project(g.at); if (!p) return null;
    const look = c.clone().sub(camera.position), px = H / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / look.dot(camera.getWorldDirection(new THREE.Vector3())); look.normalize();
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1), a = g.along.clone().cross(look);
    if (a.length() < .05) a.copy(right).addScaledVector(g.along, -right.dot(g.along)); a.normalize();
    const free = clear(), base = Math.min(150, (isMobile() ? 42 : 32) + g.radius * px), R = base * ring(g.thick);
    if (side?.key !== g.key) side = { key: g.key, a: right.clone().addScaledVector(up, -.35), turn: 0 };
    if (a.dot(side.a) < 0) a.negate();
    const flat = d => { const x = d.dot(right), y = -d.dot(up), m = Math.hypot(x, y) || 1; return { x: x / m, y: y / m }; }, at = (d, r) => ({ x: p.x + d.x * r, y: p.y + d.y * r });
    const spin = (d, w) => { w *= Math.PI / 180; return { x: -d.x * Math.cos(w) + d.y * Math.sin(w), y: -d.x * Math.sin(w) - d.y * Math.cos(w) }; };
    if (!g.hold && !free(at(flat(a), R)) && free(at(flat(a), -R))) a.negate();
    side.a = a.clone(); const n = flat(a);
    if (!g.hold) side.turn = [side.turn, 0, 30, -30, 60, -60, 90, -90].find(w => { const d = spin(n, w); return free(at(d, R + 14)) && free(at(d, R + 14 + TRACK)); }) ?? side.turn;
    const m = spin(n, side.turn), b = g.along.clone().cross(a), half = [[], []];
    for (let k = 0; k <= 32; k++) for (const s of [0, 1]) { const w = Math.PI * (k / 32 + s), q = project(c.clone().addScaledVector(a, Math.cos(w) * R / px).addScaledVector(b, Math.sin(w) * R / px).toArray()); if (q) half[s].push(q); }
    const far = b.dot(look) > 0 ? 0 : 1, arc = (h, o) => { const d = 'M' + h.map(q => f(q.x) + ' ' + f(q.y)).join('L'); return `<path d="${d}" fill="none" stroke="${DARK}" stroke-opacity="${o}" stroke-width="6.5"/><path d="${d}" fill="none" stroke="${THICK}" stroke-opacity="${o}" stroke-width="3"/>`; };
    const t = at(n, R), grips = [{ kind: 'thick', xy: t, way: n, reach: R, base }];
    let tags = g.hold === 'limb' ? '' : tag(t, n, g.hold === 'thick' ? '太さ ' + Math.round(g.thick * 100) + '%' : '太さ'), knobs = knob(t, THICK, 'M-6.5 0H6.5M-3.5 -3L-6.5 0L-3.5 3M3.5 -3L6.5 0L3.5 3', Math.atan2(n.y, n.x) * 180 / Math.PI), rail = '';
    if (g.sharp !== null) {
      const s = g.sharp, h0 = at(m, R + 14), h1 = at(m, R + 14 + TRACK), h = at(m, R + 14 + TRACK * s), d = `M${f(h0.x)} ${f(h0.y)}L${f(h1.x)} ${f(h1.y)}`;
      rail = `<path d="${d}" stroke="${DARK}" stroke-width="7" stroke-linecap="round"/><path d="${d}" stroke="${SHARP}" stroke-width="3" stroke-linecap="round"/>`;
      if (g.hold !== 'limb') tags += tag(h, m, g.hold === 'sharp' ? '角ばり ' + Math.round(s * 100) + '%' : '角ばり');
      knobs += knob(h, SHARP, `M-6 4L${-6 + 6 * s} ${4 - 9 * s}Q0 -5 ${6 - 6 * s} ${4 - 9 * s}L6 4`, 0);
      grips.push({ kind: 'sharp', xy: h, way: m });
    }
    return { back: arc(half[far], .45), front: arc(half[1 - far], 1), top: rail + tags + knobs, grips };
  }

  /* paths：{ pts, look, face（樹冠の中心。裏側へ回った所を薄くする） }。handles：点。spot：つまみを出す点。drop：「消す」を出す点の位置。halos：動く範囲の帯 { pts, pull, faint（付いていく枝） }。ends：動く範囲の両端 { side, at, along（前後の位置）, hold, text }。line：引いている線（画素の並び）。
     戻り値は、画面での位置を入れたつまみの並び */
  function draw({ paths, handles, halos = [], ends = [], spot = null, drop = null, line = null }, behind){
    W = canvas.clientWidth || 1; H = canvas.clientHeight || 1; camera.updateMatrixWorld();
    const g = spot && gizmo(spot), over = [], under = [];
    for (const p of paths) {
      const to = p.look === 'on' ? over : under;
      if (p.face) { under.unshift(stroke(trace(p.pts, i => !behind(p, p.pts[i])), p.look, .3)); to.push(stroke(trace(p.pts, i => behind(p, p.pts[i])), p.look)); }
      else to.push(stroke(trace(p.pts), p.look));
    }
    const seen = handles.map(h => ({ ...h, xy: project(h.at) })).filter(h => h.xy);
    let s = halo(halos.filter(h => h.faint), true) + halo(halos.filter(h => !h.faint), false) + under.join('') + (g?.back ?? '') + over.join('') + (g?.front ?? '') + seen.sort((a, b) => !!a.on - !!b.on).map(mark).join('') + (g?.top ?? '');
    const others = [...g?.grips ?? []], stems = [];
    for (const e of ends) { const k = rangeKnob({ ...e, quiet: !e.hold && ends.some(x => x.hold) }, [...others, ...seen].map(h => h.xy)); if (k) { others.push(k.grip); stems.push(k); } }
    s += stems.map(k => k.stem).join('') + stems.map(k => k.knob).join('');
    const bin = drop && dropKnob(drop, others, seen, paths); if (bin) s += bin.top;
    if (line?.length > 1) s += stroke('M' + line.map(([x, y]) => f(x) + ' ' + f(y)).join('L'), 'cutline');
    svg.innerHTML = s;
    return [...seen, ...others, ...bin ? [bin.grip] : []];
  }
  return { draw, TRACK, ring, clear(){ svg.innerHTML = ''; } };
})();
