/* ---------- 風（頂点シェーダー） ----------
   幹と主枝の大きくゆっくりした揺れは骨（085-wind-bones.js）が受け持つ。
   ここでは、その上に細い枝と葉を細かく速くそよがせる。葉は InstancedMesh なので、骨の行列もここで読む（aSk.x が骨の番号） */
const U = { uShow: { value: 0 }, uWhere: { value: 0 }, uOpen: { value: 1 }, uTop: { value: 10 }, uBloom: { value: 0 }, uGlow: { value: new THREE.Vector3(1.15, 1.3, 0.75) }, uSky: { value: new THREE.Vector3(0.75, 0.95, 0.55) }, uTint: { value: 0 }, uTime: { value: 0 }, uWind: { value: P.windOn ? P.wind : 0 }, uLeaf: { value: P.leafFlutter }, uDir: { value: new THREE.Vector3() }, uTrans: { value: P.translucency }, uAOs: { value: P.selfAO }, uClump: { value: P.clump }, uBones: { value: null }, uGust: { value: P.gust }, uPlain: { value: 0 }, uEye: { value: new THREE.Vector3() }, uNear: { value: 0 }, uFill: { value: 1 }, uBounce: { value: 0 }, uEven: { value: 0 }, uBarkLift: { value: 1 }, uBounceMap: { value: null }, uBounceFrom: { value: new THREE.Vector3() }, uBounceSize: { value: new THREE.Vector3(1, 1, 1) } };
const setDir = d => { const a = THREE.MathUtils.degToRad(d); U.uDir.value.set(Math.cos(a), 0, Math.sin(a)); }; setDir(P.windDir);
// 突風の強弱（0.4〜1）。uGust が大きいほど強弱の差が大きい。CPU 側（windGustJS）と同じ式
const WIND_GUST_GLSL = `float windGust(float t){ float g = 0.5 + 0.5 * sin(t * 0.31) * sin(t * 0.17 + 1.0) + 0.25 * sin(t * 0.53 + 2.0); return 1.0 - uGust * 0.6 * clamp(1.0 - g, 0.0, 1.0); }
`;
const windGustJS = t => { const g = 0.5 + 0.5 * Math.sin(t * 0.31) * Math.sin(t * 0.17 + 1.0) + 0.25 * Math.sin(t * 0.53 + 2.0); return 1 - P.gust * 0.6 * Math.min(1, Math.max(0, 1 - g)); };
// 骨のテクスチャから骨の行列を読む（three.js の skinning_pars_vertex と同じ並び）
const WIND_BONE_GLSL = `mat4 windBone(float i){
  int size = textureSize(uBones, 0).x, j = int(i) * 4, x = j % size, y = j / size;
  return mat4(texelFetch(uBones, ivec2(x, y), 0), texelFetch(uBones, ivec2(x + 1, y), 0), texelFetch(uBones, ivec2(x + 2, y), 0), texelFetch(uBones, ivec2(x + 3, y), 0));
}
`;
function windPatch(mat, leaf, trans){
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U); sh.uniforms.uMine = mat.userData.mine ??= { value: 0 };
    sh.vertexShader = 'uniform float uTime; uniform float uWind; uniform float uLeaf; uniform vec3 uDir;\nattribute vec3 aA; attribute vec3 aB;\n' + (trans ? 'attribute vec4 aAO; varying vec4 vAC;\n' : 'attribute float aAO; varying float vAO;\n') + (leaf ? 'uniform float uOpen; uniform float uTop; attribute vec2 aSk; uniform vec3 uEye; uniform float uNear; uniform highp sampler2D uBones;\n' + WIND_BONE_GLSL : '') + 'uniform float uGust;\n' + WIND_GUST_GLSL + sh.vertexShader.replace('#include <project_vertex>', `
      ${trans ? '// 葉：自己遮蔽(x)と房の法線(yzw)を1つの属性・1つのvaryingにまとめて渡す（GPUごとの上限に余裕を残す）\n      vec3 cnW = aAO.yzw; vAC = vec4(aAO.x, dot(cnW, cnW) > 1e-6 ? normalize(normalMatrix * cnW) : vec3(0.0));' : 'vAO = aAO;'}
      ${leaf ? `// 成長の再生の終わり（160）：葉・花を付け根から開く。小枝ごとに時間をずらし、下のほうを少し早くする。ふだんは uOpen = 1
      if (uOpen < 1.0) {
        vec3 op = instanceMatrix[3].xyz;
        float patchy = fract(sin(dot(floor(op * 1.4), vec3(12.99, 78.23, 37.72))) * 43758.5), own = fract(sin(dot(op, vec3(39.3, 11.1, 83.2))) * 9631.7);
        transformed *= smoothstep(0.0, 0.26, uOpen - 0.74 * (0.3 * clamp(op.y / uTop, 0.0, 1.0) + 0.55 * patchy + 0.15 * own));
      }` : ''}
      vec4 wp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
      #endif
      ${leaf ? '// 1) 骨：葉が付く枝の骨と一緒に動く（枝メッシュは SkinnedMesh の skinning で同じ骨に乗っている）\n      wp = windBone(aSk.x < 0.0 ? -aSk.x - 1.0 : aSk.x) * wp;' : ''}
      // 2) 細い枝のそよぎ（親の揺れを含む。骨の通る幹・主枝では aA・aB が 0）。骨より速く細かく揺らす
      //    以前は枝ごとにばらばらな向きの A·sin + B·cos で揺らしていたため、房ごとに楕円を描いてねじれるように見えた。
      //    いまは aA・aB の長さだけを「柔らかさ」（付け根からの長さと親の分を足したもの）として使い、
      //    向きは風下（＋少し横と上下）にそろえる。位相は場所で決め、風下へ流れる波にする（隣の枝どうしは同じように揺れる）
      float xw = dot(wp.xyz, uDir);
      float gust = windGust(uTime - xw / 7.0);                               // 突風の山が風下へ流れる
      // 位相の場所による変化はゆるやかにする（1本の長い枝の中で位相が大きく変わると、枝がS字にうねる）
      float ph = uTime * 1.7 - xw * 0.18 + 0.7 * sin(wp.x * 0.13 + wp.z * 0.17) + 0.5 * sin(wp.y * 0.15 - wp.z * 0.11);
      float flex = length(aA) + length(aB);
      vec3 side = normalize(vec3(-uDir.z, 0.0, uDir.x));
      vec3 sway = 1.8 * flex * (uDir * (0.45 + 0.3 * sin(ph) + 0.1 * sin(ph * 2.3 + 1.1)) + side * 0.12 * sin(ph * 0.8 + 2.0) + vec3(0.0, 0.08 * sin(ph * 1.9 + 0.4), 0.0));
      wp.xyz += uWind * gust * sway;
      ${leaf ? `// 3) 葉のそよぎ：葉ごとに独立した位相（小さく速い揺れなので、ばらばらでよい）
        vec3 ln = normalize(vec3(instanceMatrix[2].xyz));
        float face = 0.25 + 0.75 * abs(dot(ln, uDir)); // 風を正面に受ける葉ほどよく揺れる
        wp.xyz += (uDir * 0.6 + vec3(0.0, 1.0, 0.0)) * (uWind * gust * uLeaf * face * 0.05 * position.y * sin(uTime * 2.6 + aSk.y));` : ''}
      vec4 mvPosition = modelViewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;
      ${leaf && !mat.isMeshDepthMaterial ? '// 手元の小枝は別に細かい形で描く（112-leaf-lod.js の closeUp。aSk.x が負）。同じ小枝をここでは描かない\n      if (aSk.x >= 0.0 && distance(instanceMatrix[3].xyz, uEye) < uNear) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);' : ''}`).replace('#include <worldpos_vertex>', `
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
        reflectedLight.directDiffuse += uTrans * bloomNear() * back * material.diffuseColor * directLight.color * mix(mix(uGlow,vec3(1.2,0.92,1.04),uBloom), vec3(1.0), uPlain);`);
      sh.uniforms.uBloom = U.uBloom; sh.uniforms.uTrans = U.uTrans; sh.uniforms.uGlow = U.uGlow; sh.uniforms.uSky = U.uSky; sh.uniforms.uClump = U.uClump; sh.uniforms.uPlain = U.uPlain; sh.uniforms.uFill = U.uFill;
      // 房の法線：葉1枚ずつの向きではなく、房の中心から外へ向かう向きで陰影をつける（房が丸い塊として見える）。
      // 手元では花弁や葉それぞれの向きに戻し、1枚ずつの形が分かるようにする
      // 両面表示で裏返った面でも同じ向きを使うので、房の日なた側はどの葉も明るく、反対側は暗くなる
      // テクスチャなし（uPlain = 1）：1枚ごとの色（instanceColor）を外し、マテリアルの無彩色だけにする
      // 花は遠目には透ける光で雲のように明るく、手元では花弁の陰影が白飛びしない明るさにする
      sh.fragmentShader = LEAF_TINT_GLSL + 'uniform float uTint; uniform vec3 uGlow; uniform vec3 uSky; uniform float uBloom; uniform float uTrans; uniform float uClump; uniform float uPlain; uniform float uFill;\n' + sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', 'float bloomNear(){ return mix(1.0, mix(0.35, 1.0, smoothstep(1.0, 8.0, length(vViewPosition))), uBloom); }\n' + chunk)
        .replace('#include <color_fragment>', '#include <color_fragment>\n#if defined( USE_ROUGHNESSMAP ) && defined( USE_COLOR )\n  if (uTint > 0.0) diffuseColor.rgb = leafTint(diffuseColor.rgb, vColor, texture2D(roughnessMap, vRoughnessMapUv).rgb, uTint);\n#endif\n  diffuseColor.rgb = mix(diffuseColor.rgb, diffuse, uPlain);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  { vec3 cm = mix(normal, vAC.yzw, uClump * smoothstep(0.8, 7.0, length(vViewPosition)) * step(1e-3, dot(vAC.yzw, vAC.yzw))); if (dot(cm, cm) > 1e-6) normal = normalize(cm); }');
    }
    // 樹冠の自己遮蔽：空や地面から回り込む光（環境光）だけを、焼き込んだ遮蔽率で弱める（日光は影マップが受け持つ）
    sh.uniforms.uAOs = U.uAOs;
    sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
      float occ = mix(1.0, vAO, uAOs);
      reflectedLight.indirectDiffuse *= occ; reflectedLight.indirectSpecular *= occ * occ;
      ${trans ? '// 空の光が葉を透けてくる分（逆光側でも葉が真っ黒にならない）。uFill：高品質の静止画では空の光を影付きで当てるので弱める\n      reflectedLight.indirectDiffuse += uFill * uTrans * bloomNear() * material.diffuseColor * mix(mix(0.35 * occ * uSky, (0.32+0.32*occ)*vec3(1.0,0.78,0.94),uBloom), vec3(0.35 * occ), uPlain);' : ''}`);
    // 高品質の静止画（176）だけ：枝葉の中で散った光（174）を足す
    if (!mat.isMeshDepthMaterial && !mat.isMeshBasicMaterial) sh.fragmentShader = 'uniform float uBounce; uniform float uEven; uniform float uBarkLift; uniform highp sampler3D uBounceMap; uniform vec3 uBounceFrom; uniform vec3 uBounceSize;\n' + sh.fragmentShader.replace('reflectedLight.indirectDiffuse *= occ;', `reflectedLight.indirectDiffuse *= occ;
      if (uBounce > 0.0) reflectedLight.indirectDiffuse += uBounce * material.diffuseColor * texture(uBounceMap, (cameraPosition - vViewPosition * mat3(viewMatrix) - uBounceFrom) / uBounceSize).rgb;`)
      .replace('#include <lights_physical_fragment>', (trans ? '#ifdef USE_INSTANCING_COLOR\n  diffuseColor.rgb *= pow(max(vColor, vec3(0.01)), vec3(-uEven));\n#endif' : 'diffuseColor.rgb *= uBarkLift;') + '\n#include <lights_physical_fragment>');
    // 「材質」のページで、画像を1枚だけ見せる（142）。画像を持たない材質は灰色にする
    if (!mat.isMeshDepthMaterial && !mat.isMeshBasicMaterial) sh.fragmentShader = 'uniform int uShow; uniform int uWhere; uniform int uMine;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  if (uShow > 0) { vec3 one = vec3(0.35);\n' +
      [['USE_MAP', 'sRGBTransferOETF(vec4(texture2D(map, vMapUv).rgb, 1.0)).rgb'], ['USE_NORMALMAP', 'texture2D(normalMap, vNormalMapUv).rgb'], ['USE_ROUGHNESSMAP', 'vec3(texture2D(roughnessMap, vRoughnessMapUv).g)'], ['USE_AOMAP', 'vec3(texture2D(aoMap, vAoMapUv).r)']]
        .map(([has, color], i) => `#ifdef ${has}\n if (uShow == ${i + 1}) one = ${color};\n#endif\n`).join('') + ` gl_FragColor.rgb = one; }
  // 使われている場所を示す（142）。uWhere は 1 が木部か苔、2 が葉。その材質（uMine）だけを青くし、ほかは色を抜く。木部を見る間は、葉を描かない
  if (uWhere > 0) {
    ${leaf ? 'if (uWhere == 1) discard;' : ''}
    float lum = dot(gl_FragColor.rgb, vec3(0.3, 0.6, 0.1));
    if (${leaf ? 'false' : 'uMine == 0'}) gl_FragColor.rgb = mix(vec3(lum), vec3(0.78, 0.77, 0.73), 0.45);
    else if (uShow == 0) gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.16, 0.6, 1.0) * (0.45 + 1.1 * lum), 0.75);
  }`);
    if (sh.fragmentShader.includes('uAOs') || trans) sh.fragmentShader = 'uniform float uAOs;\n' + (trans ? 'varying vec4 vAC;\n#define vAO vAC.x\n' : 'varying float vAO;\n') + sh.fragmentShader;
  };
  mat.customProgramCacheKey = () => (leaf ? 'wind-leaf' : 'wind') + (trans ? '-trans' : '');
  return mat;
}

