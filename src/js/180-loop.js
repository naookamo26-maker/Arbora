/* ---------- ループ ---------- */
// 3Dビューは帯や設定欄を除いた範囲（style.css の #stage）。大きさが変わったら描画の解像度を合わせる
function resize(){ const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
// 大きさを変えるとキャンバスの中身が消える。画面に出る前に描き直して、空の画面が一瞬見えるのを防ぐ
// （ResizeObserver はそのコマの描画のあとに呼ばれるので、次のコマを待つと間に合わない）
new ResizeObserver(() => {
  const s = renderer.getSize(new THREE.Vector2());
  if (s.x === Math.max(1, canvas.clientWidth) && s.y === Math.max(1, canvas.clientHeight)) return;
  if (still.on) { resize(); still.restart(); return; }   // 静止画は描き直しから
  resize(); renderer.render(scene, camera); if (P.wire) drawWireframe(); invalidate();
}).observe(canvas); resize();
let frame = 0, shadowDirty = true;
renderer.shadowMap.autoUpdate = false;

/* 描画の間引き（フレームスキップ）
   1. 何も変わっていないフレームは描かない。シーンの中身（位置・材質・頂点・テクスチャの版・色・共通の値）から
      毎フレーム小さな指紋を作り、前に描いたときと同じで、カメラもほとんど動いていなければ飛ばす。
      操作の直後と、念のため2秒に1回は描く
   2. 風だけが動いているときは、重い木ほど描く回数を減らす（30 → 15 コマ／秒）
   3. カメラを回している間は、重ければ解像度を下げ、止まったら元の細かさで描き直す */
const BASE_DPR = renderer.getPixelRatio();
let lastSig = NaN, lastDraw = -1e9, drewLast = false, touchedAt = -1e9, frameCost = 16, moving = false, lowRes = false, wantLow = false, stillSince = 0;
const invalidate = () => { touchedAt = performance.now(); };
for (const ev of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'input', 'change'])
  addEventListener(ev, invalidate, { capture: true, passive: true });
controls.addEventListener('start', () => { moving = true; invalidate(); });
controls.addEventListener('end', () => { moving = false; invalidate(); });
function sigOf(){
  let h = 0, k = 1;
  const add = x => { if (Number.isFinite(x)) h += x * (k = (k * 1.618034) % 7.3 + 1); };   // drawRange.count は既定で Infinity
  const vec = v => { if (typeof v === 'number') add(v); else if (v && v.isColor) { add(v.r); add(v.g); add(v.b); } else if (v && (v.isVector3 || v.isVector2)) { add(v.x); add(v.y); add(v.z); } };
  scene.updateMatrixWorld();
  add(scene.background?.id); add(scene.environment?.id); add(scene.environment?.version);
  scene.traverseVisible(o => {
    add(o.id);
    for (const e of o.matrixWorld.elements) add(e);
    if (o.isLight) { add(o.intensity); vec(o.color); }
    if (o.count !== undefined) add(o.count);
    if (o.instanceMatrix) add(o.instanceMatrix.version);
    if (o.instanceColor) add(o.instanceColor.version);
    const g = o.geometry;
    if (g) { add(g.id); add(g.drawRange.count); for (const a of Object.values(g.attributes)) add(a.version); if (g.index) add(g.index.version); }
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) {
      add(m.id); add(m.version); add(m.opacity); vec(m.color); vec(m.emissive);
      for (const t of [m.map, m.normalMap, m.roughnessMap, m.aoMap, m.alphaMap]) if (t) { add(t.id); add(t.version); }
      if (m.uniforms) for (const [n, u] of Object.entries(m.uniforms)) if (n !== 'uTime' && n !== 'uBones') vec(u.value);
    }
  });
  for (const [n, u] of Object.entries(U)) if (n !== 'uTime' && n !== 'uBones') vec(u.value);
  return h;
}
// カメラの動き：前に描いたときとの差のいちばん大きい値。中身の指紋とは別に測る
const lastCam = new Float64Array(32).fill(NaN);
function camDelta(save){
  camera.updateMatrixWorld();
  const a = camera.matrixWorld.elements, b = camera.projectionMatrix.elements;
  let d = 0;
  for (let i = 0; i < 16; i++) { d = Math.max(d, Math.abs(a[i] - lastCam[i]) || 0, Math.abs(b[i] - lastCam[16 + i]) || 0); if (save) { lastCam[i] = a[i]; lastCam[16 + i] = b[i]; } }
  return Number.isNaN(lastCam[0]) ? 1 : d;
}
function setLowRes(on){
  if (on === lowRes) return;
  lowRes = on;
  renderer.setPixelRatio(on ? Math.max(1, BASE_DPR * 0.6) : BASE_DPR);
  resize();
}
renderer.setAnimationLoop(t => {
  const dt = Math.min((t - lastTime) / 1000, 0.1); lastTime = t;
  if (still.step(t)) return;   // 高品質の静止画の間は、風も時間も止める
  const windy = P.windOn && P.wind > 0 && !treePreview.shown && !growthShow.running,   // 簡易表示の木は揺れないので、風のためには描かない
    falling = petals.active();
  if (windy) U.uTime.value += dt;
  controls.update();
  lodView.update(); materialPage.update();
  updateLeafLod();
  if (frame % 3 === 0 && backdrop.follow(0.02)) shadowDirty = true;   // スタジオの光は視点に付いてくる
  const now = performance.now(), sig = sigOf(), cd = camDelta(false), changed = sig !== lastSig || cd > 1e-4;
  if (sig !== lastSig || cd > 2e-3) stillSince = now;
  // カメラが止まってしばらくしたら元の解像度に戻して描き直す
  // 解像度の切り替えはキャンバスを消すので、描く直前にだけ行い、そのコマは必ず描く
  const before = lowRes;
  if (lowRes && !moving && now - stillSince > 150) setLowRes(false);
  else if (wantLow && moving) setLowRes(true);
  wantLow = false;
  let draw = before !== lowRes || changed || shadowDirty || now - touchedAt < 600 || now - lastDraw > 2000, cap = 0;
  if (!draw && (windy || falling)) { cap = frameCost > 40 ? 66 : 33; draw = now - lastDraw >= cap - 4; }
  if (!draw) { drewLast = false; return; }
  windUpdate(U.uTime.value);   // 幹と主枝の骨を回す
  if (falling) petals.update(Math.min((now - lastDraw) / 1000, 0.1));   // 花びらは描くコマごとに進める
  const wire = P.wire; setFaceOffset(wire);
  // 影は3フレームに1回だけ描き直す（風が止まっていれば描き直さない）
  if ((++frame % 3 === 0 && windy) || shadowDirty) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; }
  const t0 = performance.now();
  renderer.render(scene, camera);
  if (wire) drawWireframe();
  // 描画の重さ：続けて描いたときの間隔（GPU 待ちも含む。間引いたときは間引いた分を引く）と、render 自体の時間の大きいほう
  const gap = drewLast || cap ? Math.min(now - lastDraw - cap, 500) : 0;
  frameCost = frameCost * 0.85 + Math.max(performance.now() - t0, gap) * 0.15;
  if (moving && changed && frameCost > 28) wantLow = true;
  lastDraw = now; drewLast = true; lastSig = sigOf(); camDelta(true);
});
setHDRI(P.hdri);
UI.start();
editHistory.start();   // 前回の作業があれば読み込む
schedule(true);
