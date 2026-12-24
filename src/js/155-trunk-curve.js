/* ---------- 幹のパス（3Dビューで制御点をドラッグして編集） ----------
   開く・閉じるは 157-modeler.js が決める（「造形」で幹を選んでいる間だけ開く）。
   P.trunkCurve は制御点 [x,y,z]（m）の配列。1点目は根元（0,0,0）で動かさない（太さだけ変えられる）。
   カーブは成長の「道しるべ」で、主軸がこのカーブに沿って伸びる（020・030 の trunkSteer / trunkCurveAt）。
   編集中は、カーブの線と制御点を木の手前に重ねて表示する（奥行きで隠れない）。点のドラッグは、
   カメラに向いた平面の上で動かす（視点を回すと、奥行き方向にも動かせる） */
const TC = (() => {
  const group = new THREE.Group(); group.visible = false; group.renderOrder = 999;
  const lineGeo = new THREE.BufferGeometry(), ptGeo = new THREE.BufferGeometry();
  const lineMat = new THREE.LineBasicMaterial({ color: 0xffb02e, depthTest: false, transparent: true, opacity: 0.95, toneMapped: false });
  // 点は丸く描く（白い円のテクスチャを頂点色で塗る）
  const dot = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.beginPath(); x.arc(32, 32, 26, 0, Math.PI * 2); x.fill(); x.lineWidth = 6; x.strokeStyle = 'rgba(40,30,20,0.9)'; x.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const ptMat = new THREE.PointsMaterial({ size: 18, map: dot, alphaTest: 0.5, sizeAttenuation: false, vertexColors: true, depthTest: false, transparent: true, toneMapped: false });
  const line = new THREE.Line(lineGeo, lineMat), pts = new THREE.Points(ptGeo, ptMat);
  line.renderOrder = pts.renderOrder = 999; line.frustumCulled = pts.frustumCulled = false;
  const cageGeo = new THREE.BufferGeometry(), cage = new THREE.Line(cageGeo, new THREE.LineDashedMaterial({ color: 0xffb02e, dashSize: 0.3, gapSize: 0.25, depthTest: false, transparent: true, opacity: 0.6, toneMapped: false }));
  cage.renderOrder = 998; cage.frustumCulled = false;
  group.add(line, cage, pts); scene.add(group);
  const C_BASE = new THREE.Color(0x9a9a9a), C_PT = new THREE.Color(0xffb02e), C_ON = new THREE.Color(0xff5a2e);
  let open_ = false, drag = null, hover = -1, onPick = null;   // onPick：選んだ点が変わったとき（157 が、点の太さと角ばりのスライダーを出す）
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
  const cyan=new THREE.Color(0x00e8ff), pinColor=new THREE.Color(0xbe88ff);
  action.onchange=()=>{
    selected.clear();
    msg(action.value==='multi'?'点をタップして選択。水色の点をまとめてドラッグできます。':
      action.value==='pin'?'点をタップして固定・解除。紫の点は動きません。':'点をドラッグして移動します');
    redraw();
  };
  function groupWeights(i){
    const points=P.trunkCurveRest;
    const keys=selected.has(i)?[...selected]:[i];
    const masks=keys.map(k=>trunkWeights(points,k,+radius.value/100));
    return points.map((_,j)=>P.trunkPins.includes(j)?0:Math.max(...masks.map(m=>m[j])));
  }
  $('tcflatten').onclick=()=>{
    if(!P.trunkLocal || drag) return;
    P.trunkCurve=P.trunkCurve.map((q,i)=>q.map((v,k)=>+(v-P.trunkLocal[i][k]).toFixed(6)));
    P.trunkLocal=null;
    redraw(); regrow(); msg('全体の曲がりを残して局所調整を解除しました');
  };
  const radius=$('tcradius'), layer=$('tclayer');
  radius.oninput=()=>{ $('tcvalue').textContent=+radius.value?radius.value+'%':'1点'; redraw(); };
  layer.onchange=()=>{
    radius.value=layer.value==='local'?0:50;
    radius.oninput();
    msg(layer.value==='local'?'この調整は「局所を解除」で取り除けます':'局所の調整を残して全体を曲げます');
  };

  function updateLine(geo,points){
    if(geo.attributes.position && geo.attributes.position.count!==points.length){
      geo.dispose();
      geo.deleteAttribute('position');
    }
    geo.setFromPoints(points);
    geo.computeBoundingSphere();
  }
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
    onPick?.();
    action.disabled=!!drag;
    $('tcflatten').disabled=!P.trunkLocal || !!drag || !!P.trunkPins.length;
    for(const id of ['tcadd','tcdel','tcstraight','tcnow']) $(id).disabled=!!drag || (id!=='tcadd' && !!P.trunkPins.length);
    const a = P.trunkCurve; if (!a) return;
    const editable=[...selected].some(i=>i>0 && i<a.length-1 && !P.trunkPins.includes(i));
    $('tcsoften').disabled=$('tcsharpen').disabled=!!drag || !editable;
    // 木全体を曲げるときは、点を結ぶ折れ線の角を丸めた線（小さな角はなめらかに、大きな角は節で折れたように）。点どうしは点線で結ぶ
    const bend = P.trunkCurveMode !== 'guide';
    updateLine(lineGeo,bend ? elbowPoints(a, trunkRadiusFn(bare()), P.trunkProfile?.map(q=>q[2]/100)) : curveOf(a).getPoints(Math.max(32, a.length * 24)));
    updateLine(cageGeo,a.map(q => new THREE.Vector3(q[0], q[1], q[2]))); cage.computeLineDistances(); cage.visible = bend;
    const pos = new Float32Array(a.length * 3), col = new Float32Array(a.length * 3);
    const weights=drag?.weights || (hover>0?groupWeights(hover):[]);
    a.forEach((q,i)=>{
      pos.set(q,i*3);
      (P.trunkPins.includes(i)?pinColor:selected.has(i)?cyan:i?C_PT.clone().lerp(C_ON,weights[i]||0):C_BASE).toArray(col,i*3);
    });
    ptGeo.dispose();
    ptGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); ptGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    ptGeo.computeBoundingSphere();
  }
  // 編集したら、カーブに沿って育て直す（カメラはそのまま）
  const regrow = () => { treePreview.end(true); P.useTrunkCurve = true; tcShow(); refresh(); schedule(false); };

  // 画面上でいちばん近い制御点（CSS px で 18 以内）
  const v3 = new THREE.Vector3();
  function pick(e){
    const r = canvas.getBoundingClientRect(); let best = -1, bd = 18 * 18;
    P.trunkCurve.forEach((q, i) => { v3.set(q[0], q[1], q[2]).project(camera); if (v3.z > 1) return;
      const sx = (v3.x + 1) / 2 * r.width + r.left, sy = (1 - v3.y) / 2 * r.height + r.top, d = (sx - e.clientX) ** 2 + (sy - e.clientY) ** 2;
      if (d < bd) { bd = d; best = i; } });
    return best;
  }
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
  const onRay = (e, plane) => { const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(ndc, camera); return ray.ray.intersectPlane(plane, hit); };
  // OrbitControls より先に受け取る（capture）。点をつかんだときだけ、視点の回転を止める
  canvas.addEventListener('pointerdown', e => {
    if (drag || !open_ || !P.trunkCurve || e.button !== 0) return;
    const i = pick(e); if (i < 0) return;
    e.stopImmediatePropagation(); e.preventDefault();
    if(!i){   // 根元は動かせない。選んで太さだけを変える
      if(action.value==='move'){ selected.clear(); selected.add(0); msg('根元は動かせません。太さを変えられます'); redraw(); }
      return;
    }
    if(action.value==='pin'){
      P.trunkPins=P.trunkPins.includes(i)?P.trunkPins.filter(k=>k!==i):[...P.trunkPins,i];
      msg(P.trunkPins.length?'紫の点は固定中。全体のリセットや点の削除は固定解除後に行えます。':'固定を解除しました');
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
    controls.enabled = false; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; redraw();
  }, true);
  canvas.addEventListener('pointermove', e => {
    if (!open_ || !P.trunkCurve) return;
    if (!drag) { const h = pick(e); if (h !== hover) { hover = h; canvas.style.cursor = h > 0 ? 'grab' : ''; redraw(); } return; }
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
    }
    if(drag.multi && !drag.moved){
      if(e.type==='pointercancel'?!drag.already:drag.already) selected.delete(drag.i);
      msg(selected.size+'点を選択中。水色の点をドラッグして移動します');
    }
    const moved = drag.moved; drag = null; controls.enabled = true; canvas.style.cursor = hover > 0 ? 'grab' : ''; redraw();
    if (moved) { regrow(); msg(P.trunkCurveMode==='guide' ? 'カーブに沿って育て直しました' : '枝葉を保って幹を曲げました'); }
  };
  canvas.addEventListener('pointerup', end, true); canvas.addEventListener('pointercancel', end, true);

  $('tcadd').onclick = () => {
    const a = P.trunkCurve; if (a.length >= 10) { msg('点は10個までです'); return; }
    const c = curveOf(a); let bi = 0, bl = -1;
    for (let i = 0; i < a.length - 1; i++) { const l = Math.hypot(a[i+1][0] - a[i][0], a[i+1][1] - a[i][1], a[i+1][2] - a[i][2]); if (l > bl) { bl = l; bi = i; } }
    if(P.trunkProfile){
      const pr=P.trunkProfile;
      pr.splice(bi+1,0,pr[bi].map((v,k)=>(v+pr[bi+1][k])/2));
    }
    selected.clear(); P.trunkPins=P.trunkPins.map(k=>k>bi?k+1:k);
    const u = (bi + 0.5) / (a.length - 1), m = P.trunkCurveMode !== 'guide' ? new THREE.Vector3(...a[bi]).lerp(new THREE.Vector3(...a[bi + 1]), 0.5) : c.getPoint(u); a.splice(bi + 1, 0, [+m.x.toFixed(3), +m.y.toFixed(3), +m.z.toFixed(3)]);
    // 基準の形（木全体を曲げるときの元の形）にも、同じ位置に点を足す
    if (P.trunkCurveRest) { const R0 = P.trunkCurveRest, r = P.trunkCurveMode !== 'guide' ? new THREE.Vector3(...R0[bi]).lerp(new THREE.Vector3(...R0[bi + 1]), 0.5) : curveOf(R0).getPoint(u); P.trunkCurveRest.splice(bi + 1, 0, [+r.x.toFixed(3), +r.y.toFixed(3), +r.z.toFixed(3)]); }
    if(P.trunkLocal){
      const l=P.trunkLocal;
      l.splice(bi+1,0,l[bi].map((v,k)=>(v+l[bi+1][k])/2));
    }
    redraw(); regrow(); msg('点を増やしました（' + a.length + '個）');
  };
  $('tcdel').onclick = () => {
    const a = P.trunkCurve; if (a.length <= 2) { msg('これ以上は減らせません'); return; }
    // 先端の点を残し、両隣を結ぶ線からのずれがいちばん小さい途中の点を消す
    let bi = a.length - 1, bd = Infinity;
    for (let i = 1; i < a.length - 1; i++) { const p0 = a[i-1], p1 = a[i+1], q = a[i], m = [0, 1, 2].map(k => (p0[k] + p1[k]) / 2), d = Math.hypot(q[0] - m[0], q[1] - m[1], q[2] - m[2]); if (d < bd) { bd = d; bi = i; } }
    selected.clear(); if(P.trunkLocal) P.trunkLocal.splice(bi,1);
    P.trunkProfile?.splice(bi,1);
    a.splice(bi, 1); if (P.trunkCurveRest) P.trunkCurveRest.splice(bi, 1); redraw(); regrow(); msg('点を減らして育て直しました（' + a.length + '個）');
  };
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
  return { open, close, spot, setSpot, regrow, set onPick(f){ onPick=f; }, redraw, contacts, synced, dot, get dragging(){ return !!drag; } };
})();
