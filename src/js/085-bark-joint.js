// GPUでは1頂点につき1組のUVを使う。切れ目の属性だけ複製し、FBX用の元頂点番号を残す。
function woodRenderUV(g){
  const info=g.userData.junctions, charts=info?.charts;
  if(!charts?.size) return g;
  const {uv}=g.attributes, count=uv.count, indices=g.index.array;
  const copies=[], coords=[], cache=new Map();
  for(const [face,chart] of charts){
    for(let j=0;j<3;j++){
      const v=indices[face+j],u=Math.fround(chart[2*j]),w=Math.fround(chart[2*j+1]);
      if(u===uv.getX(v) && w===uv.getY(v)) continue;
      const key=v+'/'+u+'/'+w;
      let dest=cache.get(key);
      if(dest===undefined){
        dest=count+copies.length;
        copies.push(v); coords.push(u,w);
        cache.set(key,dest);
      }
      if(!info.controlPoints){
        info.controlPoints=count;
        // 16bitの境界を越える場合も元の番号を保持する。
        g.setIndex(new THREE.Uint32BufferAttribute(indices,1));
      }
      g.index.array[face+j]=dest;
    }
  }
  delete info.charts;
  if(!copies.length) return g;
  info.seamSources=Uint32Array.from(copies);
  for(const [name,attr] of Object.entries(g.attributes)){
    const n=attr.itemSize,src=attr.array;
    const data=new src.constructor((count+copies.length)*n);
    data.set(src);
    if(name==='uv') data.set(coords,count*n);
    else for(let k=0;k<copies.length;k++) for(let j=0;j<n;j++)
      data[(count+k)*n+j]=src[copies[k]*n+j];
    g.setAttribute(name,new THREE.BufferAttribute(data,n,attr.normalized));
  }
  return g;
}

// 木口と腐朽した内壁を局所UVで描く。樹皮の全マップは標準のUV経路で読む。
function jointPatch(mat){
  const prev=mat.onBeforeCompile,prevKey=mat.customProgramCacheKey;
  mat.onBeforeCompile=(sh,r)=>{
    prev.call(mat,sh,r);
    const vary='varying vec3 fracture;\n';
    sh.vertexShader='attribute vec3 aUV2; '+vary+sh.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\n fracture=aUV2;');
    sh.fragmentShader=vary+sh.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      #ifdef USE_MAP
        if(fracture.z< -0.6 && length(fracture.xy)<1.0){
          vec2 q=fracture.xy;
          float r=length(q+vec2(0.08,0.04));
          float grain=sin(41.0*r+1.2*sin(q.y*9.0)+0.5*sin(q.x*27.0));
          float fibres=sin(98.0*q.x+7.0*q.y)*sin(51.0*q.x);
          diffuseColor.rgb=vec3(0.49,0.36,0.25)*(0.89+0.12*grain+0.09*fibres);
        }else if(fracture.z>0.8){
          vec2 q=fracture.xy;
          float grain=sin(q.x*42.0+2.0*sin(q.y*5.0)+sin(q.x*12.0));
          float r=length(q)+0.035*grain+0.055*sin(6.0*q.y+3.0*q.x);
          float fibre=0.85+0.11*grain+0.04*sin(127.0*q.x+18.0*q.y);
          vec3 wood=mix(vec3(.008,.004,.002),vec3(.14,.071,.032),smoothstep(.2,1.0,r));
          diffuseColor.rgb=mix(wood*fibre,diffuseColor.rgb,smoothstep(.78,1.13,r));
        }
      #endif`);
  };
  mat.customProgramCacheKey=()=>prevKey.call(mat)+'-wood-uv';
  return mat;
}
