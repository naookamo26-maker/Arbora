/* ---------- 風（頂点シェーダー） ----------
   幹と主枝の大きくゆっくりした揺れは骨（085-wind-bones.js）が受け持つ。
   ここでは、その上に細い枝と葉を細かく速くそよがせる。葉は InstancedMesh なので、骨の行列もここで読む（aSk.x が骨の番号） */
const U = { uTime: { value: 0 }, uWind: { value: P.windOn ? P.wind : 0 }, uBranch: { value: P.branchSway }, uLeaf: { value: P.leafFlutter }, uDir: { value: new THREE.Vector3() }, uTrans: { value: P.translucency }, uAOs: { value: P.selfAO }, uClump: { value: P.clump }, uBones: { value: null } };
const setDir = d => { const a = THREE.MathUtils.degToRad(d); U.uDir.value.set(Math.cos(a), 0, Math.sin(a)); }; setDir(P.windDir);
// 骨のテクスチャから骨の行列を読む（three.js の skinning_pars_vertex と同じ並び）
const WIND_BONE_GLSL = `mat4 windBone(float i){
  int size = textureSize(uBones, 0).x, j = int(i) * 4, x = j % size, y = j / size;
  return mat4(texelFetch(uBones, ivec2(x, y), 0), texelFetch(uBones, ivec2(x + 1, y), 0), texelFetch(uBones, ivec2(x + 2, y), 0), texelFetch(uBones, ivec2(x + 3, y), 0));
}
`;
function windPatch(mat, leaf, trans){
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'uniform float uTime; uniform float uWind; uniform float uBranch; uniform float uLeaf; uniform vec3 uDir;\nattribute vec3 aA; attribute vec3 aB;\n' + (trans ? 'attribute vec4 aAO; varying vec4 vAC;\n' : 'attribute float aAO; varying float vAO;\n') + (leaf ? 'attribute vec2 aSk; uniform highp sampler2D uBones;\n' + WIND_BONE_GLSL : '') + sh.vertexShader.replace('#include <project_vertex>', `
      ${trans ? '// 葉：自己遮蔽(x)と房の法線(yzw)を1つの属性・1つのvaryingにまとめて渡す（GPUごとの上限に余裕を残す）\n      vec3 cnW = aAO.yzw; vAC = vec4(aAO.x, dot(cnW, cnW) > 1e-6 ? normalize(normalMatrix * cnW) : vec3(0.0));' : 'vAO = aAO;'}
      vec4 wp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
      #endif
      ${leaf ? '// 1) 骨：葉が付く枝の骨と一緒に動く（枝メッシュは SkinnedMesh の skinning で同じ骨に乗っている）\n      wp = windBone(aSk.x) * wp;' : ''}
      // 2) 細い枝のそよぎ（親の揺れを含む。骨の通る幹・主枝では aA・aB が 0）。骨より速く細かく揺らす
      float gust = 0.7 + 0.3 * sin(uTime * 0.31) * sin(uTime * 0.17 + 1.0);
      vec3 osc = aA * sin(uTime * 1.7) + aB * cos(uTime * 1.7) + 0.3 * (aB * sin(uTime * 3.9 + 0.5) - aA * cos(uTime * 3.9 + 0.5));
      // 枝の揺れは風の向きに沿った成分を主にし、柔らかい枝ほど風下へ押される
      vec3 sway = uBranch * 1.8 * (dot(osc, uDir) * uDir * 0.8 + osc * 0.3 + uDir * 0.45 * (length(aA) + length(aB)));
      wp.xyz += uWind * gust * sway;
      ${leaf ? `// 3) 葉のそよぎ：葉ごとに独立した位相
        vec3 ln = normalize(vec3(instanceMatrix[2].xyz));
        float face = 0.25 + 0.75 * abs(dot(ln, uDir)); // 風を正面に受ける葉ほどよく揺れる
        wp.xyz += (uDir * 0.6 + vec3(0.0, 1.0, 0.0)) * (uWind * gust * uLeaf * face * 0.05 * position.y * sin(uTime * 2.6 + aSk.y));` : ''}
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

