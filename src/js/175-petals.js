/* ---------- 桜の花びら ----------
   満開のサクラのとき、花房のあたりから花びらを落とす。風の向き・強さ・突風に合わせて流れ、
   ひらひら回りながら落ちて、地面にしばらく積もってから小さくなって消える。消えた花びらは樹冠から出直す。
   1枚の InstancedMesh（PC 3200枚・スマホ 1400枚）で描き、影は落とさない。環境の「表示」で切り替える（保存しない）。 */
const petals = (() => {
  const N = matchMedia('(max-width:760px)').matches ? 1400 : 3200;
  // 花びら1枚：長さ約5cm（実物は約1.5cm。離れて見ても粒が分かるよう大きめ）。先端に浅い切れ込みを入れ、少し反らせる
  const geo = (() => {
    const s = new THREE.Shape(), L = 0.05, W = 0.019;
    s.moveTo(0, 0);
    s.bezierCurveTo(W * 0.9, L * 0.12, W * 1.25, L * 0.62, W * 0.62, L * 0.97);
    s.quadraticCurveTo(W * 0.28, L * 1.02, 0, L * 0.88);
    s.quadraticCurveTo(-W * 0.28, L * 1.02, -W * 0.62, L * 0.97);
    s.bezierCurveTo(-W * 1.25, L * 0.62, -W * 0.9, L * 0.12, 0, 0);
    const g = new THREE.ShapeGeometry(s, 5), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      p.setZ(i, (x / W) ** 2 * 0.005 - (y / L) ** 2 * 0.0034);
      p.setY(i, y - L * 0.5);   // 回転の中心を花びらの真ん中に
    }
    g.computeVertexNormals();
    return g;
  })();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, side: THREE.DoubleSide, emissive: 0x4a3238 });
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false; mesh.visible = false; mesh.userData.noWire = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  // 花びらの色ムラ。テクスチャなし表示では色を外し、樹皮・葉と同じ無彩色にする（100-materials.js の PLAIN_COLOR）
  let plain = null;
  function recolor(){
    if (plain === !P.textures) return;
    plain = !P.textures;
    const c = new THREE.Color(), R = rng(311);
    for (let i = 0; i < N; i++) { const k = R(); if (plain) c.setRGB(1, 1, 1); else c.setRGB(1, 0.8 + 0.1 * k, 0.86 + 0.07 * k); mesh.setColorAt(i, c); }
    mesh.instanceColor.needsUpdate = true;
    mat.color.set(plain ? PLAIN_COLOR : 0xffffff); mat.emissive.set(plain ? 0x000000 : 0x4a3238);
  }
  recolor();

  // 花びらごとの状態。st：0 落ちている、1 地面
  const px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N), gy = new Float32Array(N);
  const fall = new Float32Array(N), ph = new Float32Array(N), spin = new Float32Array(N), life = new Float32Array(N), st = new Uint8Array(N);
  const rot = Array.from({ length: N }, () => new THREE.Quaternion()), axis = Array.from({ length: N }, () => new THREE.Vector3());
  let veiled = false, sources = null, surface = null, R = rng(1), clock = 0;
  const q = new THREE.Quaternion(), m = new THREE.Matrix4(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), sc = new THREE.Vector3();
  const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const groundAt = (x, z) => surface ? (surface.height?.(x, z) ?? surface.groundY) : 0;
  const active = () => !veiled && P.petals && P.leaves && P.species === 'サクラ' && P.blossom && !!sources && !!trunk?.visible;   // 簡易表示と成長の再生の間は散らさない

  // 花房の位置から1枚出す。y を渡したときは、その高さから落ち始める（最初の一画面を埋めるため）
  function spawn(i, y) {
    const k = Math.floor(R() * sources.length / 3) * 3;
    px[i] = sources[k] + (R() - 0.5) * 0.4; pz[i] = sources[k + 2] + (R() - 0.5) * 0.4;
    py[i] = y ?? sources[k + 1] - R() * 0.2;
    gy[i] = groundAt(px[i], pz[i]) + 0.004;
    fall[i] = 0.5 + 0.45 * R(); ph[i] = R() * 100; spin[i] = (1.5 + 3 * R()) * (R() < 0.5 ? -1 : 1);
    axis[i].set(R() - 0.5, R() - 0.5, R() - 0.5).normalize();
    rot[i].setFromAxisAngle(v.set(R() - 0.5, R() - 0.5, R() - 0.5).normalize(), R() * 6.3);
    st[i] = 0; life[i] = 0;
  }
  function land(i) {
    st[i] = 1; py[i] = gy[i]; life[i] = 18 + 22 * R();   // 地面に残る秒数
    rot[i].setFromAxisAngle(v.set(0, 1, 0), R() * 6.3).multiply(flat);
  }
  function write(i) {
    const s = st[i] && life[i] < 1.5 ? Math.max(0, life[i] / 1.5) : 1;   // 消える前に縮む
    m.compose(v.set(px[i], py[i], pz[i]), rot[i], sc.copy(one).multiplyScalar(s));
    mesh.setMatrixAt(i, m);
  }

  // 木を作り直したときに呼ぶ（130-rebuild.js）。花房の位置を拾い、初めの状態を散らしておく
  function reset(leafMesh, S) {
    surface = S; sources = null;
    if (leafMesh && P.species === 'サクラ' && P.blossom) {
      const n = leafMesh.count, step = Math.max(1, Math.floor(n / 1500)), a = [];
      for (let i = 0; i < n; i += step) { leafMesh.getMatrixAt(i, m); a.push(m.elements[12], m.elements[13], m.elements[14]); }
      if (a.length) sources = new Float32Array(a);
    }
    mesh.visible = active();
    if (!sources) return;
    R = rng(P.seed * 13 + 5);
    for (let i = 0; i < N; i++) {
      spawn(i);
      if (R() < 0.6) { land(i); life[i] *= R(); }       // すでに積もっている分
      else py[i] = gy[i] + (py[i] - gy[i]) * R();         // 落ちている途中の分
      write(i);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  function sync() { mesh.visible = active(); }

  // 描画のたびに呼ぶ（180-loop.js）。dt は秒
  function update(dt) {
    if (!(mesh.visible = active())) return;
    clock += dt;
    const w = P.windOn ? P.wind : 0, gust = windGustJS(clock), dir = U.uDir.value;
    const drift = 1.1 * w * gust;   // 風下への流れ（m/秒）
    for (let i = 0; i < N; i++) {
      if (st[i]) {
        if ((life[i] -= dt) <= 0) spawn(i);
      } else {
        const t = clock * 2.2 + ph[i], swing = Math.sin(t), lift = Math.cos(t * 1.3 + ph[i]);
        // ひらひら：左右に振れ、振れの端で少し止まる。風が強いほど流れの揺らぎも大きい
        px[i] += (dir.x * drift * (0.75 + 0.5 * Math.sin(ph[i])) + 0.22 * swing * Math.cos(ph[i])) * dt;
        pz[i] += (dir.z * drift * (0.75 + 0.5 * Math.cos(ph[i])) + 0.22 * swing * Math.sin(ph[i])) * dt;
        py[i] -= fall[i] * (0.8 + 0.35 * lift) * dt;
        rot[i].multiply(q.setFromAxisAngle(axis[i], spin[i] * (0.6 + 0.5 * Math.abs(swing)) * dt));
        if (Math.abs(px[i]) > 60 || Math.abs(pz[i]) > 60) spawn(i);
        else if (py[i] < gy[i] + 0.3 && py[i] <= (gy[i] = groundAt(px[i], pz[i]) + 0.004)) land(i);   // 地面の高さは近づいてから測り直す
      }
      write(i);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  // 高品質の静止画（176）で、無地の背景の間だけ隠す
  function veil(on) { veiled = on; sync(); }
  return { reset, sync, veil, update, active, recolor };
})();
