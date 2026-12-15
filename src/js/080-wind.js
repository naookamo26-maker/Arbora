/* ---------- 風（頂点シェーダー） ---------- */
const U = { uTime: { value: 0 }, uWind: { value: P.wind }, uH: { value: 8 }, uBranch: { value: P.branchSway }, uLeaf: { value: P.leafFlutter }, uDir: { value: new THREE.Vector3() }, uTrunk: { value: P.trunkSway }, uTrans: { value: P.translucency }, uAOs: { value: P.selfAO }, uClump: { value: P.clump } };
const setDir = d => { const a = THREE.MathUtils.degToRad(d); U.uDir.value.set(Math.cos(a), 0, Math.sin(a)); }; setDir(P.windDir);
function windPatch(mat, leaf, trans){
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'uniform float uTime; uniform float uWind; uniform float uH; uniform float uBranch; uniform float uLeaf; uniform vec3 uDir; uniform float uTrunk;\nattribute vec3 aA; attribute vec3 aB;\n' + (trans ? 'attribute vec4 aAO; varying vec4 vAC;\n' : 'attribute float aAO; varying float vAO;\n') + (leaf ? 'attribute float aPh;\n' : '') + sh.vertexShader.replace('#include <project_vertex>', `
      ${trans ? '// 葉：自己遮蔽(x)と房の法線(yzw)を1つの属性・1つのvaryingにまとめて渡す（GPUごとの上限に余裕を残す）\n      vec3 cnW = aAO.yzw; vAC = vec4(aAO.x, dot(cnW, cnW) > 1e-6 ? normalize(normalMatrix * cnW) : vec3(0.0));' : 'vAO = aAO;'}
      vec4 wp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
      #endif
      // 1) 幹全体のしなり：位相は木全体で共通（場所で位相をずらさないので波打たない）
      float gust = 0.7 + 0.3 * sin(uTime * 0.31) * sin(uTime * 0.17 + 1.0);
      float h = uTrunk * 1.6 * pow(max(wp.y, 0.0) / uH, 1.5); // 根元から曲がり始める
      vec3 side = vec3(-uDir.z, 0.0, uDir.x);
      // 風下へ押されて傾き、その位置を中心に揺れ戻る（左右対称に振れない）
      vec3 bend = uDir * (0.10 + 0.07 * sin(uTime * 0.8) + 0.025 * sin(uTime * 1.9 + 0.7)) + side * 0.03 * sin(uTime * 0.6 + 1.2);
      // 2) 枝ごとの揺れ（親の揺れを含む）
      vec3 osc = aA * sin(uTime * 1.1) + aB * cos(uTime * 1.1);
      // 枝の揺れは風の向きに沿った成分を主にし、柔らかい枝ほど風下へ押される
      vec3 sway = uBranch * 1.8 * (dot(osc, uDir) * uDir * 0.8 + osc * 0.3 + uDir * 0.45 * (length(aA) + length(aB)));
      wp.xyz += uWind * gust * (h * bend + sway);
      ${leaf ? `// 3) 葉のそよぎ：葉ごとに独立した位相
        vec3 ln = normalize(vec3(instanceMatrix[2].xyz));
        float face = 0.25 + 0.75 * abs(dot(ln, uDir)); // 風を正面に受ける葉ほどよく揺れる
        wp.xyz += (uDir * 0.6 + vec3(0.0, 1.0, 0.0)) * (uWind * gust * uLeaf * face * 0.05 * position.y * sin(uTime * 2.2 + aPh));` : ''}
      vec4 mvPosition = modelViewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;`).replace('#include <worldpos_vertex>', `
      // 影を受ける側の位置にも風の変位を反映する（影を落とす側とずれないように）
      #if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
        vec4 worldPosition = modelMatrix * wp;
      #endif`);
    if (trans) {
      // 葉の透け：葉の裏側から当たる日光を、影を考慮したまま黄緑がかった光として足す
      const chunk = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
        'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
        `float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
        float back = 0.7 * saturate( dot( -geometryNormal, directLight.direction ) ) + 0.8 * pow( saturate( dot( -geometryViewDir, directLight.direction ) ), 4.0 );
        reflectedLight.directDiffuse += uTrans * back * material.diffuseColor * directLight.color * vec3( 1.15, 1.3, 0.75 );`);
      sh.uniforms.uTrans = U.uTrans; sh.uniforms.uClump = U.uClump;
      // 房の法線：葉1枚ずつの向きではなく、房の中心から外へ向かう向きで陰影をつける（房が丸い塊として見える）。
      // 両面表示で裏返った面でも同じ向きを使うので、房の日なた側はどの葉も明るく、反対側は暗くなる
      sh.fragmentShader = 'uniform float uTrans; uniform float uClump;\n' + sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', chunk)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  { vec3 cm = mix(normal, vAC.yzw, uClump * step(1e-3, dot(vAC.yzw, vAC.yzw))); if (dot(cm, cm) > 1e-6) normal = normalize(cm); }');
    }
    // 樹冠の自己遮蔽：空や地面から回り込む光（環境光）だけを、焼き込んだ遮蔽率で弱める（日光は影マップが受け持つ）
    sh.uniforms.uAOs = U.uAOs;
    sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
      float occ = mix(1.0, vAO, uAOs);
      reflectedLight.indirectDiffuse *= occ; reflectedLight.indirectSpecular *= occ * occ;
      ${trans ? '// 空の光が葉を透けてくる分（逆光側でも葉が真っ黒にならない）\n      reflectedLight.indirectDiffuse += uTrans * 0.35 * occ * material.diffuseColor * vec3(0.75, 0.95, 0.55);' : ''}`);
    if (sh.fragmentShader.includes('uAOs') || trans) sh.fragmentShader = 'uniform float uAOs;\n' + (trans ? 'varying vec4 vAC;\n#define vAO vAC.x\n' : 'varying float vAO;\n') + sh.fragmentShader;
  };
  mat.customProgramCacheKey = () => (leaf ? 'wind-leaf' : 'wind') + (trans ? '-trans' : '');
  return mat;
}

