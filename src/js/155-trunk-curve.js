/* ---------- 幹のパス（3Dビューで制御点をドラッグして編集） ----------
   開く・閉じるは 157-modeler.js が決める（「全体調整」を選んでいる間だけ開く）。
   P.trunkCurve は制御点 [x,y,z]（m）の配列。1点目は根元（0,0,0）で動かさない（太さだけ変えられる）。
   カーブは成長の「道しるべ」で、主軸がこのカーブに沿って伸びる（020・030 の trunkSteer / trunkCurveAt）。
   編集中は、カーブの線と制御点を木の手前に重ねて表示する（描くのは 156-limb-marks）。点のドラッグは、
   カメラに向いた平面の上で動かす（視点を回すと、奥行き方向にも動かせる） */
const TC = (() => {
  // 点は丸く描く（白い円のテクスチャを頂点色で塗る）
  const dot = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.beginPath(); x.arc(32, 32, 26, 0, Math.PI * 2); x.fill(); x.lineWidth = 6; x.strokeStyle = 'rgba(16,19,15,0.9)'; x.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const group = new THREE.Group(); group.visible = false; scene.add(group);   // 干渉の印（contacts）だけを入れる
  let open_ = false, drag = null, hover = -1, onDraw = null, curve = [];   // onDraw：線・点・選択が変わったとき（157 が木の上に描き、点の太さと角ばりを設定欄に出す）
  const msg = t => $('tcmsg').textContent = t;
  // 編集前の骨格（157 が持つ）。主枝や塊の編集を掛ける前の形から、幹のパスを作る
  const bare = () => modeler.base;
  const curveOf = a => new THREE.CatmullRomCurve3(a.map(q => new THREE.Vector3(q[0], q[1], q[2])), false, 'centripetal');

  // いまの木の幹（主軸）をたどって、なめらかな制御点を作る。広葉樹はシミュレーションの主軸（ord 0）、針葉樹は太い子をたどった筋
  function fromTree(){
    const tree = bare();
    // 根元から分かれ目までは、描画中の木の幹（ゆるい曲がりを含む、太い子をたどる筋）を、シミュレーションの主軸（ord 0）の長さまで使う。
    // 分かれ目のある樹種（ケヤキ・サクラなど）は主軸がそこで終わるので、その先は樹冠の真ん中（高さごとの枝の重心）を通して、てっぺん近くまで延ばす。
    // 太い主枝をたどると、横へ寝た枝に乗り移って変なカーブになるため（ユーザーの提案）
    const Lmax = tree?.axisLength ?? Infinity;
    const path = [];
    if (tree) for (let i = 0, l = 0; i >= 0;) { path.push([tree.px[i], tree.py[i], tree.pz[i]]); const c = tree.cont[i]; if (c < 0) break;
      l += Math.hypot(tree.px[c] - tree.px[i], tree.py[c] - tree.py[i], tree.pz[c] - tree.pz[i]); if (l > Lmax + 0.01) break; i = c; }
    const top = rebuildTop();
    if (tree && path.length && path[path.length - 1][1] < top * 0.8) {
      const y0 = path[path.length - 1][1], end = top * 0.92, nb = 8, step = (end - y0) / nb, cen = [];
      for (let k = 1; k <= nb; k++) { const h = y0 + step * k; let sx = 0, sz = 0, c = 0;
        for (let i = 0; i < tree.n; i++) if (Math.abs(tree.py[i] - h) < step) { sx += tree.px[i]; sz += tree.pz[i]; c++; }
        cen.push(c ? [sx / c, h, sz / c] : null); }
      for (let it = 0; it < 2; it++) { const c0 = cen.map(q => q && q.slice());
        for (let k = 0; k < nb; k++) { if (!c0[k]) continue; let sx = 0, sz = 0, c = 0; for (let d = -1; d <= 1; d++) { const q = c0[k + d]; if (q) { sx += q[0]; sz += q[2]; c++; } } cen[k][0] = sx / c; cen[k][2] = sz / c; } }
      // 重心はなめらかにし、分かれ目の点から少しずつ寄せる（いきなり横へ折れないように）
      const last = path[path.length - 1];
      cen.forEach((q, k) => { if (!q) return; const w = Math.min(1, (k + 1) / 3); path.push([last[0] + (q[0] - last[0]) * w, q[1], last[2] + (q[2] - last[2]) * w]); });
    }
    let L = 0; const acc = [0]; for (let i = 1; i < path.length; i++) acc.push(L += Math.hypot(path[i][0] - path[i-1][0], path[i][1] - path[i-1][1], path[i][2] - path[i-1][2]));
    if (L < 1) return straight(Math.max(3, rebuildTop() * 0.6));
    const share=acc.map(l=>l/L), out=[[0,0,0]];
    for(const t of curveSpots(path,share,L)){ const i=share.findIndex(x=>x>=t-1e-4); out.push(path[i].map(x=>+x.toFixed(3))); }
    return out;
  }
  const rebuildTop = () => { let t = 0; const tree = bare(); if (tree) for (const y of tree.py) t = Math.max(t, y); return t; };
  const straight = (h, n = 5) => Array.from({ length: n }, (_, k) => [0, +(h * k / (n - 1)).toFixed(3), 0]);

  const selected=new Set(), action=$('tcaction');
  action.onchange=()=>{
    selected.clear();
    msg(action.value==='multi'?'点をタップして選択。白い点をまとめてドラッグできます。':
      action.value==='pin'?'点をタップして固定・解除。紫の点は動きません。':'点をドラッグして移動します');
    redraw();
  };
  function groupWeights(i){
    const points=P.trunkCurveRest;
    const keys=selected.has(i)?[...selected]:[i];
    const masks=keys.map(k=>trunkWeights(points,k,pull));
    return points.map((_,j)=>P.trunkPins.includes(j)?0:Math.max(...masks.map(m=>m[j])));
  }
  $('tcflatten').onclick=()=>{
    if(!P.trunkLocal || drag) return;
    P.trunkCurve=P.trunkCurve.map((q,i)=>q.map((v,k)=>+(v-P.trunkLocal[i][k]).toFixed(6)));
    P.trunkLocal=null;
    redraw(); regrow(); msg('全体の曲がりを残して局所調整を解除しました');
  };
  const pull={back:50,front:50,carry:false}, layer=$('tclayer');   // pull：点を引いたときに動く範囲（012 の trunkWeights）
  layer.onchange=()=>{
    pull.back=pull.front=layer.value==='local'?0:50; pull.carry=false; redraw();
    msg(layer.value==='local'?'この調整は「局所を解除」で取り除けます':'局所の調整を残して全体を曲げます');
  };

  function changeBend(factor){
    const old=P.trunkCurve;
    const next=adjustTrunkBend(old,selected,P.trunkPins,factor);
    if(!next.some((p,i)=>p.some((v,k)=>Math.abs(v-old[i][k])>1e-6))){
      msg('直線上の点は、先にドラッグして曲げてください'); return;
    }
    if(layer.value==='local') P.trunkLocal=next.map((p,i)=>p.map((v,k)=>
      +(v-old[i][k]+(P.trunkLocal?.[i][k]||0)).toFixed(6)));
    P.trunkCurve=next;
    redraw(); regrow(); msg(factor>0?'選択箇所の曲がりを強めました':'選択箇所の曲がりを緩めました');
  }
  $('tcsoften').onclick=()=>changeBend(-.2);
  $('tcsharpen').onclick=()=>changeBend(.2);
  const profileActions={tcleft:[1,-15],tcright:[1,15],tcneutral:null};
  for(const [id,op] of Object.entries(profileActions)) $(id).onclick=()=>{
    if(drag || !selected.size) return;
    const next=P.trunkCurve.map((_,i)=>{
      const q=P.trunkProfile?.[i]?.slice() || [0,0,0];
      if(!i || !selected.has(i) || P.trunkPins.includes(i)) return q;
      if(!op) return [0,0,0];
      const [k,d]=op;
      q[k]=THREE.MathUtils.clamp(q[k]+d,-90,90);
      return q;
    });
    if(JSON.stringify(next)===JSON.stringify(P.trunkProfile)) return;
    P.trunkProfile=next;
    redraw(); regrow(); msg('選択点の値を隣の点まで滑らかにつなぎます');
  };
  function redraw(){
    for(const id of Object.keys(profileActions)) $(id).disabled=!!drag || !selected.size;
    const values=new Set([...selected].map(i=>P.trunkProfile?.[i]?.[1]||0));
    $('tcangle').textContent=!values.size?'—':values.size>1?'混在':[...values][0]+'°';
    action.disabled=!!drag;
    $('tcflatten').disabled=!P.trunkLocal || !!drag || !!P.trunkPins.length;
    for(const id of ['tcadd','tcstraight','tcnow']) $(id).disabled=!!drag || (id!=='tcadd' && !!P.trunkPins.length);
    $('tcdel').disabled=!P.trunkCurve || !droppable();
    const a = P.trunkCurve; if (!a) return;
    const editable=[...selected].some(i=>i>0 && i<a.length-1 && !P.trunkPins.includes(i));
    $('tcsoften').disabled=$('tcsharpen').disabled=!!drag || !editable;
    // 木全体を曲げるときは、点を結ぶ折れ線の角を丸めた線（小さな角はなめらかに、大きな角は節で折れたように）
    curve = P.trunkCurveMode !== 'guide' ? elbowPoints(a, trunkRadiusFn(bare()), P.trunkProfile?.map(q=>q[2]/100)) : curveOf(a).getPoints(Math.max(32, a.length * 24));
    onDraw?.();
  }
  // 木の上に描く線と点（156-limb-marks の形）
  // 選んだ点（なければ、指している点）を引いたときに動く範囲。点ごとの割合（groupWeights）を線の上でつなぐ。根元の近くは、木が動かない（040 の trunkBend）
  function halos(){
    const k = selected.size ? [...selected][0] : hover; if (!(k > 0) || P.trunkPins.includes(k)) return [];
    const w = drag?.weights ?? groupWeights(k), a = P.trunkCurve.map(q => new THREE.Vector3(...q)), line = new THREE.Line3(), on = new THREE.Vector3(), tree = bare(), foot = tree ? Math.max(.32, tree.rad[0] * 1.65) : 0;
    const pull = curve.map(q => {
      let near = Infinity, out = 0;
      for (let i = 0; i < a.length - 1; i++) { line.set(a[i], a[i + 1]); const u = line.closestPointToPointParameter(q, true) || 0, d = line.at(u, on).distanceToSquared(q); if (d < near) { near = d; out = w[i] + (w[i + 1] - w[i]) * u; } }
      return P.trunkCurveMode === 'guide' ? out : out * THREE.MathUtils.smoothstep(q.y, foot, foot * 3.6);
    });
    return [{ pts: curve.map(q => q.toArray()), pull }];
  }
  // 動く範囲の両端のつまみのための、線の上の位置（157 の rangeEnds）
  function span(){
    const i = selected.size === 1 && action.value === 'move' ? [...selected][0] : 0; if (!i || !open_ || drag || P.trunkPins.includes(i)) return null;
    const a = P.trunkCurve, stops = [0]; for (let k = 1; k < a.length; k++) stops.push(stops[k - 1] + Math.hypot(...P.trunkCurveRest[k].map((v, c) => v - P.trunkCurveRest[k - 1][c])));
    const all = stops.at(-1) || 1, at = stops.map(s => s / all);
    return { pull, pts: a, at, here: at[i], back: i > 1 && !P.trunkPins.includes(i - 1) ? at[i - 1] : null, front: i < a.length - 1 && !P.trunkPins.includes(i + 1) ? at[i + 1] : null, low: 0, high: 1 };
  }
  const marks = () => !open_ || !P.trunkCurve ? { paths: [], handles: [] } : {
    drop: P.trunkCurve[droppable() || -1], halos: halos(),
    paths: [{ pts: curve.map(q => q.toArray()), look: 'on' }],
    handles: P.trunkCurve.map((at, i) => ({ kind: i ? 'limb' : 'base', at, on: selected.has(i), pin: P.trunkPins.includes(i), sharp: (P.trunkProfile?.[i]?.[2] ?? 0) / 100 })) };
  // 編集したら、カーブに沿って育て直す（カメラはそのまま）
  const regrow = () => { treePreview.end(true); P.useTrunkCurve = true; tcShow(); refresh(); schedule(false); };

  // 画面上でいちばん近い制御点（CSS px で、マウスは 18、指は 27 以内）
  const v3 = new THREE.Vector3();
  function pick(e){
    const r = canvas.getBoundingClientRect(); let best = -1, bd = (e.pointerType === 'touch' ? 27 : 18) ** 2;
    P.trunkCurve.forEach((q, i) => { v3.set(q[0], q[1], q[2]).project(camera); if (v3.z > 1) return;
      const sx = (v3.x + 1) / 2 * r.width + r.left, sy = (1 - v3.y) / 2 * r.height + r.top, d = (sx - e.clientX) ** 2 + (sy - e.clientY) ** 2;
      if (d < bd) { bd = d; best = i; } });
    return best;
  }
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
  const onRay = (e, plane) => { const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(ndc, camera); return ray.ray.intersectPlane(plane, hit); };
  // OrbitControls より先に受け取る（capture）。点をつかんだときだけ、視点の回転を止める
  canvas.addEventListener('pointerdown', e => {
    if (drag || !open_ || !P.trunkCurve || e.button !== 0 || modeler.onKnob?.(e)) return;
    const i = pick(e); if (i < 0) return;
    e.stopImmediatePropagation(); e.preventDefault();
    grab(e, i);
  }, true);
  // 点 i をつかむ。動かせるときは真
  function grab(e, i){
    if(!i){   // 根元は動かせない。選んで太さだけを変える
      if(action.value==='move'){ selected.clear(); selected.add(0); msg('根元は動かせません。太さを変えられます'); redraw(); }
      return;
    }
    if(action.value==='pin'){
      P.trunkPins=P.trunkPins.includes(i)?P.trunkPins.filter(k=>k!==i):[...P.trunkPins,i];
      msg(P.trunkPins.length?'紫の点は固定中。全体のリセットは固定解除後に行えます。':'固定を解除しました');
      editHistory.record();   // 木は作り直さないが、固定も1手として残す
      redraw(); return;
    }
    if(P.trunkPins.includes(i)){ msg('「固定・解除」で固定を外せます'); return; }
    const multi=action.value==='multi', already=selected.has(i);
    if(!multi) selected.clear();
    selected.add(i);
    const q = P.trunkCurve[i], n = camera.getWorldDirection(new THREE.Vector3());
    drag = { i, multi, already, x:e.clientX, y:e.clientY, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, new THREE.Vector3(q[0], q[1], q[2])), moved: false };
    if(!onRay(e,drag.plane)){drag=null;return;}
    Object.assign(drag,{id:e.pointerId,start:hit.clone(),points:P.trunkCurve,
      local:P.trunkLocal,detail:layer.value==='local',weights:groupWeights(i)});
    controls.enabled = false; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; redraw(); return true;
  }
  canvas.addEventListener('pointermove', e => {
    if (!open_ || !P.trunkCurve) return;
    if (!drag) { const h = pick(e); if (h !== hover) { hover = h; canvas.style.cursor = h > 0 ? 'grab' : ''; if (!selected.size) onDraw?.(); } return; }
    if(e.pointerId!==drag.id || !onRay(e,drag.plane)) return;
    if(!drag.moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4) return;
    const delta=hit.clone().sub(drag.start).toArray();
    P.trunkCurve=moveTrunk(drag.points,drag.weights,delta);
    if(drag.detail) P.trunkLocal=P.trunkCurve.map((q,i)=>q.map((v,k)=>
      +(v-drag.points[i][k]+(drag.local?.[i][k]||0)).toFixed(6)));
    drag.moved=true;
    redraw();
    // ドラッグ中も、曲げた木を簡易表示で見せる。育て直す設定のときは時間がかかるので、離してから作る
    if(P.trunkCurveMode!=='guide') treePreview.request({useTrunkCurve:true});
  }, true);
  const end = e => {
    if (!drag || e.pointerId!==drag.id) return;
    if(e.type==='pointercancel'){
      P.trunkCurve=drag.points; P.trunkLocal=drag.local; drag.moved=false; treePreview.end(false);
      if(drag.fresh){ for(const [k,v] of drag.fresh) P[k]=v; selected.clear(); }
    }
    if(drag.multi && !drag.moved){
      if(e.type==='pointercancel'?!drag.already:drag.already) selected.delete(drag.i);
      msg(selected.size+'点を選択中。白い点をドラッグして移動します');
    }
    v3.set(...P.trunkCurve[drag.i]).project(camera); const box = canvas.getBoundingClientRect();
    const off = e.type === 'pointerup' && e.pointerType === 'touch' && !drag.moved ? Math.hypot((v3.x + 1) / 2 * box.width + box.left - e.clientX, (1 - v3.y) / 2 * box.height + box.top - e.clientY) : 0;
    const moved = drag.moved, fresh = drag.fresh && e.type !== 'pointercancel'; drag = null; controls.enabled = true; canvas.style.cursor = hover > 0 ? 'grab' : ''; redraw();
    if (moved) { regrow(); msg(P.trunkCurveMode==='guide' ? 'カーブに沿って育て直しました' : '枝葉を保って幹を曲げました'); }
    else if (fresh) added();
    else if (off > modeler.POINT_TAP) modeler.bendTap(e);   // 点と点の間を指で押した
  };
  canvas.addEventListener('pointerup', end, true); canvas.addEventListener('pointercancel', end, true);

  /* 点を足す・消す。木全体を曲げるときは点を結ぶ折れ線の上に足すので、形は変わらない（040 の elbowPoints が、まっすぐに並ぶ点を数えない） */
  const MOST = 10, NEAR = .15;   // 点の数の上限、隣の点との間隔の下限（m）
  // 線の上の位置 at の、[点の番号, その次の点までの割合]
  function place(at){
    const a = P.trunkCurve, q = new THREE.Vector3(...at);
    if (P.trunkCurveMode === 'guide') { const c = curveOf(a), n = 40 * (a.length - 1); let best = 0, near = Infinity; for (let k = 0; k <= n; k++) { const d = c.getPoint(k / n).distanceTo(q); if (d < near) { near = d; best = k; } } const i = Math.min(a.length - 2, Math.floor(best / 40)); return [i, best / 40 - i]; }
    let out = [0, 0], near = Infinity; const line = new THREE.Line3(), on = new THREE.Vector3();
    for (let i = 0; i < a.length - 1; i++) { line.set(new THREE.Vector3(...a[i]), new THREE.Vector3(...a[i + 1])); const u = line.closestPointToPointParameter(q, true) || 0, d = line.at(u, on).distanceTo(q); if (d < near) { near = d; out = [i, u]; } }
    return out;
  }
  const roomy = ([i, u]) => { const a = P.trunkCurve, l = Math.hypot(...a[i].map((v, k) => a[i + 1][k] - v)); return a.length < MOST && Math.min(u, 1 - u) * l >= NEAR; };
  const canAdd = at => !drag && action.value === 'move' && !!P.trunkCurve && roomy(place(at));
  function insert([bi, u]){
    const mix = a => a && a.toSpliced(bi + 1, 0, a[bi].map((v, k) => +(v + (a[bi + 1][k] - v) * u).toFixed(6)));
    const on = a => a && (P.trunkCurveMode === 'guide' ? a.toSpliced(bi + 1, 0, curveOf(a).getPoint((bi + u) / (a.length - 1)).toArray().map(v => +v.toFixed(6))) : mix(a));
    const pr = P.trunkProfile, s = u * u * (3 - 2 * u);   // 太さとねじれは、点の間をつなぐ値（041）。角ばりは付けない
    P.trunkProfile = pr && pr.toSpliced(bi + 1, 0, [0, 1, 2].map(k => k === 2 ? 0 : pr[bi][k] + (pr[bi + 1][k] - pr[bi][k]) * s));
    P.trunkCurve = on(P.trunkCurve); P.trunkCurveRest = on(P.trunkCurveRest); P.trunkLocal = mix(P.trunkLocal);
    P.trunkPins = P.trunkPins.map(k => k > bi ? k + 1 : k);
    selected.clear(); selected.add(bi + 1);
  }
  // 点を足しただけで木の形が変わるのは、太さやねじれを付けたときと、線に沿って育て直すときだけ
  function added(){
    redraw();
    if (P.trunkCurveMode === 'guide' || P.trunkProfile) regrow(); else editHistory.record();
    msg('点を足しました（' + P.trunkCurve.length + '個）');
  }
  // 線の上の位置 at に足す。e を渡すと、そのまま引いて動かせる
  function add(at, e){
    if (drag || !P.trunkCurve || action.value !== 'move') return;
    const to = place(at); if (!roomy(to)) return msg(P.trunkCurve.length >= MOST ? '点は' + MOST + '個までです' : '点の間が狭いので、ここには足せません');
    const undo = ['trunkCurve', 'trunkCurveRest', 'trunkProfile', 'trunkLocal', 'trunkPins'].map(k => [k, P[k]]);
    insert(to);
    if (e && grab(e, to[0] + 1)) drag.fresh = undo; else added();
  }
  // 選んでいる点。根元と先端は消せない
  const droppable = () => { const [i] = selected; return open_ && !drag && action.value === 'move' && selected.size === 1 && i > 0 && i < P.trunkCurve.length - 1 && !P.trunkPins.includes(i) ? i : 0; };
  function drop(){
    const i = droppable(); if (!i) return;
    for (const k of ['trunkCurve', 'trunkCurveRest', 'trunkProfile', 'trunkLocal']) P[k] = P[k] && P[k].toSpliced(i, 1);
    P.trunkPins = P.trunkPins.map(k => k > i ? k - 1 : k);
    selected.clear(); redraw(); regrow(); msg('点を消しました（' + P.trunkCurve.length + '個）');
  }
  // いちばん長い区間の真ん中に足す
  $('tcadd').onclick = () => {
    const a = P.trunkCurve, long = i => Math.hypot(...a[i].map((v, k) => a[i + 1][k] - v)); let bi = 0;
    for (let i = 1; i < a.length - 1; i++) if (long(i) > long(bi)) bi = i;
    if (!roomy([bi, .5])) return msg(a.length >= MOST ? '点は' + MOST + '個までです' : '点の間が狭いので、足せません');
    insert([bi, .5]); added();
  };
  $('tcdel').onclick = drop;
  $('tcstraight').onclick = () => { P.trunkLocal=null; const a = P.trunkCurve, h = a.reduce((m, q) => Math.max(m, q[1]), 0); P.trunkCurve = straight(Math.max(1, h), a.length); redraw(); regrow(); msg('まっすぐな幹に戻して育て直しました'); };
  $('tcnow').onclick = () => { if (!P.trunkCurveRest) return; P.trunkLocal=null; P.trunkProfile=null; P.trunkCurve = P.trunkCurveRest.map(q => q.slice()); redraw(); regrow(); msg('幹を元の形に戻しました'); };


  // まだ動かしていないパスは、樹齢などが変わったら今の木から作り直す。traced は最後に木から作ったパス（点を足したり消したりしたら、作り直さない）
  let traced='';
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const untouched=()=>!P.trunkCurve || (same(P.trunkCurve,P.trunkCurveRest) && !P.trunkProfile && !P.trunkPins.length && P.trunkCurveMode==='bend' && JSON.stringify(P.trunkCurve)===traced);
  function trace(){
    if(!bare() || drag) return;
    const next=fromTree();
    if(same(next,P.trunkCurveRest)) traced=JSON.stringify(next);
    if(same(next,P.trunkCurveRest) || !untouched()) return;
    traced=JSON.stringify(next);
    P.trunkCurve=next; P.trunkCurveRest=next.map(q=>q.slice()); P.trunkLocal=null;
    editHistory.amend();
  }
  function open(){
    if(!open_){ selected.clear(); action.value='move'; msg(''); }
    trace();
    if(!P.trunkCurve) return;
    open_ = true; group.visible = true; $('tcpanel').hidden=false; tcShow(); redraw();
  }
  // 戻す・やり直すのあと：選択を外して描き直す。カーブを作る前まで戻ったら編集を終える
  function synced(){
    if(!open_) return;
    if(!P.trunkCurve){ close(); return; }
    selected.clear(); redraw();
  }
  function close(){ open_ = false; drag = null; hover = -1; group.visible = false; controls.enabled = true; canvas.style.cursor = ''; $('tcpanel').hidden=true; }
  const alerts=new THREE.Points(new THREE.BufferGeometry(),new THREE.PointsMaterial({
    color:0xff2742,size:16,map:dot,alphaTest:.5,sizeAttenuation:false,depthTest:false,transparent:true,toneMapped:false
  }));
  alerts.visible=false; alerts.renderOrder=998; group.add(alerts);
  function contacts(points=[]){
    alerts.visible=points.length>0;
    alerts.geometry.dispose();
    alerts.geometry=new THREE.BufferGeometry().setFromPoints(points);
    $('tccontacts').hidden=!points.length;
    $('tccontacts').textContent='赤い点は主枝が干渉する可能性のある位置です（'+points.length+'か所）';
  }
  // 選んでいる点の太さと角ばり（%）。固定した点は変えられない
  const chosen=()=>[...selected].filter(i=>!P.trunkPins.includes(i));
  function spot(){
    const list=open_ && P.trunkCurve ? chosen() : [];
    if(!list.length) return null;
    const mean=k=>Math.round(list.reduce((s,i)=>s+(P.trunkProfile?.[i]?.[k]||0),0)/list.length);
    return {thick:100+mean(0),sharp:P.trunkCurveMode==='guide' || list.includes(0) ? null : mean(2)};
  }
  function setSpot(key,value){
    const list=chosen(), k=key==='thick' ? 0 : 2;
    P.useTrunkCurve=true;
    P.trunkProfile=P.trunkCurve.map((_,i)=>{ const q=P.trunkProfile?.[i] || [0,0,0]; return list.includes(i) ? q.with(k,k ? value : value-100) : q; });
    redraw();
  }
  return { open, close, pull, get span(){ return span(); }, add, canAdd, drop, spot, setSpot, regrow, get marks(){ return marks(); }, set onDraw(f){ onDraw=f; }, redraw, contacts, synced, get dragging(){ return !!drag; } };
})();
