// 木の静止座標を使い、幹・根・枝で同じ樹皮を共有する。溶接した断面の
// UVの折り返しを避け、風で変形しても模様が表面を滑らないようにする。
function jointPatch(mat){
  const prev=mat.onBeforeCompile, prevKey=mat.customProgramCacheKey;
  const tile={value:0.45};
  const detail={value:0};
  const patina={value:0};
  mat.userData.patina=patina;
  mat.userData.barkDetail=detail;
  mat.userData.barkTile=tile;
  mat.onBeforeCompile=(sh,r)=>{
    prev.call(mat,sh,r);
    sh.uniforms.patina=patina;
    sh.uniforms.barkDetail=detail;
    sh.uniforms.barkTile=tile;
    const vary='varying vec3 woodP; varying vec3 woodN; varying vec3 fracture;\n';
    sh.vertexShader='attribute vec3 aUV2; '+vary+sh.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\n woodP=position; woodN=normal; fracture=vec3(aUV2.xy,max(0.0,-aUV2.z));');
    const C=THREE.ShaderChunk;
    sh.fragmentShader=vary+`
      uniform float barkTile;
      uniform float barkDetail;
      uniform float patina;
      float oldWood(){
        return patina*(1.0-smoothstep(0.4,5.6,woodP.y))*(1.0-smoothstep(0.0,0.8,fracture.z));
      }
      vec3 barkCoord(){
        vec3 p=woodP/barkTile;
        // 大きなうねりで同じ剥離模様の縦並びを崩す。
        return p+0.14*sin(p.yzx*1.5+p.zxy)+0.055*sin(p.zxy*3.4);
      }
      vec3 barkWeights(){
        vec3 w=woodN*woodN; w*=w;
        return w/max(0.00001,w.x+w.y+w.z);
      }
      vec4 barkSample(sampler2D tex){
        vec3 p=barkCoord(), w=barkWeights();
        return w.x*texture2D(tex,p.zy)+w.y*texture2D(tex,p.xz)+w.z*texture2D(tex,p.xy);
      }
      vec4 woodColor(sampler2D tex){
        vec4 base=barkSample(tex);
        // 地際ほど黒ずみ、古い外皮が縦に割れる。静止座標で風揺れに追従。
        if(oldWood()>0.0){
          vec3 q=woodP;
          float streak=sin(21.0*q.x+17.0*q.z+2.3*sin(3.0*q.y+q.x*9.0));
          float scale=sin(39.0*q.z-52.0*q.x+4.0*sin(streak+q.y*5.0));
          float wear=smoothstep(-0.2,1.1,streak+0.6*scale);
          vec3 crust=texture2D(tex,vec2(q.x+q.z*0.71,q.y*0.33)*1.7).rgb;
          base.rgb=mix(base.rgb,crust*vec3(0.64,0.50,0.43),oldWood()*wear*0.66);
          base.rgb*=1.0-oldWood()*(0.16+0.29*(1.0-smoothstep(0.0,0.8,q.y)));
        }
        if(fracture.z<0.01) return base;
        vec2 q=fracture.xy;
        float r=length(q+vec2(0.08,0.04));
        float grain=sin(41.0*r+1.2*sin(q.y*9.0)+0.5*sin(q.x*27.0));
        float fibres=sin(98.0*q.x+7.0*q.y)*sin(51.0*q.x);
        vec3 cut=vec3(0.49,0.36,0.25)*(0.89+0.12*grain+0.09*fibres);
        return mix(base,vec4(cut,1.0),smoothstep(0.60,0.94,fracture.z));
      }
    `+sh.fragmentShader
      .replace('#include <map_fragment>',C.map_fragment.replace('texture2D( map, vMapUv )','woodColor(map)'))
      .replace('#include <roughnessmap_fragment>',C.roughnessmap_fragment.replace('texture2D( roughnessMap, vRoughnessMapUv )','barkSample(roughnessMap)')+`
        #ifdef USE_ROUGHNESSMAP
          float relief=(texelRoughness.b-0.5)*barkDetail*(1.0-smoothstep(0.1,0.8,fracture.z));
          diffuseColor.rgb*=1.0+relief;
          roughnessFactor=clamp(roughnessFactor-0.48*relief+0.12*oldWood(),0.08,1.0);
        #endif
      `)
      .replace('#include <aomap_fragment>',C.aomap_fragment.replace('texture2D( aoMap, vAoMapUv )','barkSample(aoMap)'))
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 pWood=barkCoord(), wWood=barkWeights();
          vec3 nWood=vec3(0.);
          ${['zy','xz','xy'].map((uv,i)=>`{
            vec3 sampleN=texture2D(normalMap,pWood.${uv}).xyz*2.0-1.0;
            // 異なる縮尺の法線を重ね、表皮の細かな凹凸を足す。
            if(barkDetail>0.0){
              vec2 micro=texture2D(normalMap,pWood.${uv}*2.73+vec2(0.32,0.71)).xy*2.0-1.0;
              sampleN.xy+=micro*barkDetail*(1.0+oldWood())*sampleN.z;
              sampleN=normalize(sampleN);
              sampleN=mix(sampleN,vec3(0.,0.,1.),smoothstep(0.1,0.8,fracture.z));
            }
            sampleN.xy*=normalScale;
            nWood+=wWood[${i}]*(getTangentFrame(-vViewPosition,nonPerturbedNormal,pWood.${uv})*sampleN);
          }`).join('\n')}
          normal=normalize(nWood+0.01*nonPerturbedNormal);
        #endif`);
  };
  mat.customProgramCacheKey=()=>prevKey.call(mat)+'-wood';
  return mat;
}
