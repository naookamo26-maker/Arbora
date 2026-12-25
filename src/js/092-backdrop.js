/* ---------- 背景と光 ----------
   「空と地面」と、無地の「スタジオ」。ふだんの画面と高品質の静止画（176）が同じ設定（P.backdrop）を使う。初めはスタジオで、選んだ背景は保存しない */
const backdrop = (() => {
  const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), color = (r, g, b) => new THREE.Color().setRGB(r, g, b);
  const SUN_COLOR = sun.color.clone(), SUN_POWER = sun.intensity;

  /* ---------- 光の設定 ----------
     key：主光源の向き・色・強さ・広がり（度）。radiance(d)：向き d から来る光（主光源を除く。「光の強さ」を掛ける前の値）。
     trans・bounce：静止画で、光の側から花や葉を透ける量と、枝葉の中で散った光（174）を足す量。
     studio は写真のスタジオのように、光の向きをカメラに合わせる */
  const EXPOSURE = 1.35, FLOOR = color(0.41, 0.39, 0.36);   // 床の反射率
  const SETUPS = {
    studio(view){
      const right = V().crossVectors(UP, view), rim = V().addScaledVector(right, 0.9).addScaledVector(UP, 0.35).addScaledVector(view, -0.5).normalize();
      return {
        trans: 0.25, bounce: 0.7,
        key: { dir: V().addScaledVector(right, -0.8).addScaledVector(UP, 1).addScaledVector(view, 0.6).normalize(), color: color(1, 0.92, 0.8), intensity: 4.7, spread: 5 },
        radiance(d){
          // 水平に近い向きには、床から続く明るい壁がある。幹はこの光を横から受ける（強すぎると、幹の下側の陰が消えて平たく見える）
          const top = 0.22 + 0.2 * d.y, low = 0.36 * Math.exp(-5 * Math.max(0, d.y)), cool = 1.5 * Math.exp(5 * (d.dot(rim) - 1));
          return d.y < 0 ? [0.38, 0.36, 0.32] : [top + low + 0.62 * cool, top * 1.03 + low * 0.95 + 0.8 * cool, top * 1.08 + low * 0.87 + cool];
        },
      };
    },
    sky(){
      const sh = DAYLIGHT[HDRIS[P.hdri] ?? 'builtin'].sh;
      return {
        trans: 0.55, bounce: 1.15,
        key: { dir: SUN_DIR.clone(), color: SUN_COLOR, intensity: SUN_POWER, spread: 0.27 },
        radiance(d){ const b = basis(d); return [0, 1, 2].map(c => Math.max(0, b.reduce((s, v, i) => s + v * sh[3 * i + c], 0))); },
      };
    },
  };
  // three.js の LightProbe と同じ並びの球面調和
  const basis = d => { const b = []; THREE.SphericalHarmonics3.getBasisAt(d, b); return b; };

  /* ---------- 環境から来る光の向きを選ぶ表 ----------
     半球を格子に分け、明るい所ほど多く選ぶ。選びやすさで割るので、平均は元の明るさに一致する */
  const ROWS = 24, COLS = 48;
  function tableOf(radiance){
    const cells = [], sh = new THREE.SphericalHarmonics3(), solid = 4 * Math.PI / (ROWS * COLS);
    let sum = 0;
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
      const d = direction((i + 0.5) / COLS, (j + 0.5) / ROWS), L = radiance(d), w = 0.05 + L[0] * 0.3 + L[1] * 0.6 + L[2] * 0.1;
      sum += w; cells.push(sum);
      basis(d).forEach((v, k) => { sh.coefficients[k].x += v * L[0] * solid; sh.coefficients[k].y += v * L[1] * solid; sh.coefficients[k].z += v * L[2] * solid; });
    }
    return { cells, sum, sh };
  }
  // 高さを等分すると、どの行も同じ立体角になる
  function direction(u, v){ const y = 1 - 2 * v, r = Math.sqrt(Math.max(0, 1 - y * y)), a = u * Math.PI * 2; return V(r * Math.cos(a), y, r * Math.sin(a)); }
  function pick(table, radiance, u, v, w){
    const t = u * table.sum; let a = 0, b = table.cells.length - 1;
    while (a < b) { const m = (a + b) >> 1; if (table.cells[m] < t) a = m + 1; else b = m; }
    const share = (table.cells[a] - (a ? table.cells[a - 1] : 0)) / table.sum, d = direction((a % COLS + v) / COLS, ((a / COLS | 0) + w) / ROWS);
    const k = 4 * Math.PI / (ROWS * COLS) / share;
    return { d, E: radiance(d).map(x => x * k) };
  }
  /* ---------- 無地の背景 ----------
     手前は影の落ちる明るい床で、奥へ行くほど、見上げる角度だけで決まる暗い壁の色へ溶ける */
  const B = { uNearC: { value: color(0.5, 0.5, 0.5) }, uFarC: { value: color(0.029, 0.033, 0.036) }, uReach: { value: 10 }, uAmbient: { value: 1 } };   // uAmbient：床が受ける環境光。静止画では空の光を影付きで当てるので 0
  const BACKDROP = `uniform vec3 uNearC; uniform vec3 uFarC; uniform float uReach;
    // 木の少し奥の床から上を、暗い壁へ変える。離れて見ても、床と壁の境が線に見えない
    vec3 backdrop(vec3 d){ float low = clamp(-cameraPosition.y / (length(cameraPosition.xz) + 2.0 * uReach), -0.2, -0.02); float near = 1.0 - smoothstep(low, low + 0.24, d.y); return mix(uFarC, uNearC, near * near); }\n`;
  const wall = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 24), new THREE.ShaderMaterial({
    uniforms: B, side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); }',
    fragmentShader: BACKDROP + 'varying vec3 vD; void main(){ gl_FragColor = vec4(backdrop(normalize(vD)), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  }));
  wall.frustumCulled = false; wall.renderOrder = -10; wall.visible = false; scene.add(wall);
  const floorMat = new THREE.MeshLambertMaterial({ color: FLOOR });
  floorMat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, B);
    sh.vertexShader = 'varying vec3 vP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');   // 起伏の陰影は出さない
    sh.fragmentShader = 'varying vec3 vP; uniform float uAmbient;\n' + BACKDROP + sh.fragmentShader.replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= uAmbient;').replace('#include <opaque_fragment>', `
      outgoingLight = mix(outgoingLight, backdrop(normalize(vP - cameraPosition)), smoothstep(0.6, 4.5, length(vP.xz) / uReach));
      #include <opaque_fragment>`);
  };

  /* ---------- 切り替え ---------- */
  let light = null, table = null, turn = 0;
  const seen = V(), studio = () => P.backdrop === 'studio', gain = () => studio() ? P.envLight / 0.85 : P.envLight;   // 0.85：光の強さの標準
  const viewDir = () => { const v = V().subVectors(camera.position, controls.target).setY(0); return v.lengthSq() < 1e-6 ? v.set(0, 0, 1) : v.normalize(); };
  function relight(){
    light = SETUPS[P.backdrop](seen.copy(viewDir()));
    light.key.dir.applyAxisAngle(UP, THREE.MathUtils.degToRad(turn));
    table = tableOf(light.radiance);
    if (studio()) envProbe.sh.copy(table.sh); else envProbe.sh.fromArray(DAYLIGHT[HDRIS[P.hdri] ?? 'builtin'].sh);
    envProbe.intensity = gain(); hemi.intensity = studio() ? 0 : HEMI;
    sun.color.copy(light.key.color); sun.intensity = light.key.intensity;
    aimSun(light.key.dir);
    // 影のない床の明るさを、そのまま背景の手前の色にする（床と背景の継ぎ目が出ない）
    const E = table.sh.getIrradianceAt(UP, V()).multiplyScalar(gain() / Math.PI), k = light.key.intensity * light.key.dir.y / Math.PI;
    B.uNearC.value.setRGB(E.x + k * light.key.color.r, E.y + k * light.key.color.g, E.z + k * light.key.color.b).multiply(FLOOR);
  }
  // 背景・光・木の大きさのどれかが変わったら呼ぶ
  function apply(){
    // スタジオは、明るい所をなだらかに抑える変換（AgX）で見せる。花の濃淡と、暗い樹皮の色が両方残る
    renderer.toneMapping = studio() ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = studio() ? EXPOSURE : 1;
    wall.visible = studio(); ground.material = studio() ? floorMat : groundMat;
    if (tree) { let r = 0; for (let i = 0; i < tree.n; i++) r = Math.max(r, Math.hypot(tree.px[i], tree.pz[i])); B.uReach.value = Math.max(3, r * 1.3); }
    relight();
    shadowDirty = true; invalidate();
  }
  // スタジオの光は視点に付いてくる。向きが limit ラジアンより変わったときだけ当て直し、true を返す
  function follow(limit = 0){
    if (!studio() || viewDir().angleTo(seen) <= limit) return false;
    relight(); return true;
  }
  return { apply, follow, studio, wall, ambient: B.uAmbient,
    get light(){ return light; }, get gain(){ return gain(); }, sample: (u, v, w) => pick(table, light.radiance, u, v, w),
    get turn(){ return turn; }, set turn(deg){ turn = deg; } };
})();
