/* ---------- ループ ---------- */
function resize(){ const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let frame = 0, shadowDirty = true;
renderer.shadowMap.autoUpdate = false;
renderer.setAnimationLoop(t => {
  const dt = Math.min((t - lastTime) / 1000, 0.1); lastTime = t;
  if (!still) U.uTime.value += dt * P.windSpeed;
  windUpdate(U.uTime.value);   // 幹と主枝の骨を回す
  controls.update();
  sky.position.copy(camera.position); // 空は常にカメラを中心に置き、描画範囲から外れないようにする
  // 影は3フレームに1回だけ描き直す（風が止まっていれば描き直さない）
  if ((++frame % 3 === 0 && P.windOn && P.wind > 0 && !still) || shadowDirty) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; }
  renderer.render(scene, camera);
});
setHDRI(P.hdri);
schedule(true);
