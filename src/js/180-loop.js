/* ---------- ループ ---------- */
// 3Dビューはツールバーやパラメータ欄を除いた範囲（style.css の #view）。大きさが変わったら描画の解像度を合わせる
function resize(){ const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
new ResizeObserver(resize).observe(canvas); resize();
let frame = 0, shadowDirty = true;
renderer.shadowMap.autoUpdate = false;
renderer.setAnimationLoop(t => {
  const dt = Math.min((t - lastTime) / 1000, 0.1); lastTime = t;
  if (P.windOn && P.wind > 0) U.uTime.value += dt * P.windSpeed;
  windUpdate(U.uTime.value);   // 幹と主枝の骨を回す
  controls.update();
  sky.position.copy(camera.position); // 空は常にカメラを中心に置き、描画範囲から外れないようにする
  // 影は3フレームに1回だけ描き直す（風が止まっていれば描き直さない）
  if ((++frame % 3 === 0 && P.windOn && P.wind > 0) || shadowDirty) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; }
  renderer.render(scene, camera);
});
setHDRI(P.hdri);
UI.start();
editHistory.start();   // 前回の作業があれば読み込む
schedule(true);
