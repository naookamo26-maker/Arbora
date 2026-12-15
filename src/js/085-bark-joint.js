/* ---------- 枝の付け根：親の樹皮の模様を枝へ溶かす ---------- */
// buildBranches が付け根の頂点に持たせた aUV2（xy＝親の樹皮UV、z＝重み）で、親の模様から枝の模様へ混ぜる。
// 色・凹凸（法線）・粗さ・AOすべてを混ぜるので、付け根で模様が切り替わって見えない。
// 風のシェーダー（windPatch）の onBeforeCompile を包む形にして、風の処理とは別のファイルに置く。
function jointPatch(mat){
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    const C = THREE.ShaderChunk, mixT = (tex, uv) => `mix( texture2D( ${tex}, ${uv} ), texture2D( ${tex}, vUV2.xy ), vUV2.z )`;
    sh.vertexShader = 'attribute vec3 aUV2; varying vec3 vUV2;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vUV2 = aUV2;');
    sh.fragmentShader = 'varying vec3 vUV2;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', C.map_fragment.replace('texture2D( map, vMapUv )', mixT('map', 'vMapUv')))
      .replace('#include <roughnessmap_fragment>', C.roughnessmap_fragment.replace('texture2D( roughnessMap, vRoughnessMapUv )', mixT('roughnessMap', 'vRoughnessMapUv')))
      .replace('#include <aomap_fragment>', C.aomap_fragment.replace('texture2D( aoMap, vAoMapUv )', mixT('aoMap', 'vAoMapUv')))
      .replace('#include <normal_fragment_maps>', C.normal_fragment_maps.replace('normal = normalize( tbn * mapN );', `normal = normalize( tbn * mapN );
        #ifndef USE_TANGENT
        { // 親の模様の法線：親のUVの向きから接空間を作り直して求め、重みで混ぜる
          mat3 tbnP = getTangentFrame( - vViewPosition, nonPerturbedNormal, vUV2.xy );
          vec3 mapP = texture2D( normalMap, vUV2.xy ).xyz * 2.0 - 1.0; mapP.xy *= normalScale;
          normal = normalize( mix( normal, normalize( tbnP * mapP ), vUV2.z ) ); }
        #endif`));
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '-joint';
  return mat;
}
