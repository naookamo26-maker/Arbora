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

// 樹皮の古さ（0：若い樹皮、1：古い樹皮）。枝ができてからの年数と太さの両方で決める。
// [年数の下限, 上限, 半径の下限, 上限]。0.5 を境に樹皮の画像を替える
const BARK_AGING = { 'サクラ':[20,50,.145,.295], 'マツ':[7,26,.022,.085], 'ケヤキ':[22,58,.10,.33], 'スギ':[5,20,.018,.07], 'モミジ':[16,48,.06,.19] };
function barkMaturity(species,years,radius){
  const a=BARK_AGING[species];
  if(!a) return 1;
  const s=THREE.MathUtils.smoothstep;
  return Math.sqrt(s(years,a[0],a[1])*s(radius,a[2],a[3]));
}
// 枝の付け根では親の樹皮が枝へ続き、離れるにつれて枝自身の古さへ移る。桜の細い枝は少し短い距離で皮目の樹皮に替わる。太い主枝は、割れた樹皮が途中で急に終わって見えないように、4m ほどかけて替わる。along：親の表面からの距離、r：付け根の半径
function barkCarry(parent,own,along,r,species){
  const reach=species==='サクラ' ? 11*Math.min(r,.2)*(1+1.2*THREE.MathUtils.smoothstep(r,.08,.2)) : Math.min(2.2,16*r);
  return parent>own ? THREE.MathUtils.lerp(parent,own,THREE.MathUtils.smoothstep(along,0,Math.max(.25,reach))) : own;
}
function barkNodeGrades(T,p){
  const out=new Float32Array(T.n), root=new Int32Array(T.n), from=new Float32Array(T.n);
  for(let i=0;i<T.n;i++){
    const own=barkMaturity(p.species,T.young?.[i]??p.age,T.rad[i]), q=T.par[i];
    if(!i){ out[0]=own; continue; }
    const step=Math.hypot(T.px[i]-T.px[q],T.py[i]-T.py[q],T.pz[i]-T.pz[q]), first=T.cont[q]!==i;
    root[i]=first ? i : root[q];
    from[i]=first ? Math.max(0,step-T.rad[q]) : from[q]+step;
    out[i]=root[i] ? barkCarry(out[T.par[root[i]]],own,from[i],T.rad[root[i]],p.species) : own;
  }
  return out;
}
// 面を古い順に4段階へ並べ替え、段階ごとの材質に分ける。UVと頂点は共有したままなので、頂点も切れ目も増えない。
// 隣り合う段階の差は小さく、境目も場所ごとのむらで前後させるので、切り替わりの線は見えない
const BARK_STAGES=[.76,.5,.24];
const barkStage=grade=>{let k=0;while(k<BARK_STAGES.length && grade<=BARK_STAGES[k]) k++;return k;};
function groupBarkStages(g){
  const grade=g.userData.barkGrade;
  if(!grade) return g;
  delete g.userData.barkGrade;
  const ids=g.index.array, pos=g.attributes.position.array, J=g.userData.junctions;
  const base=J?.controlPoints??grade.length, seams=J?.seamSources;
  const at=v=>grade[v<base ? v : seams[v-base]];
  const wave=(x,y,z)=>Math.sin(x*9.1+1.7*Math.sin(y*7.3+z*3.1))*Math.sin(y*11.7+1.3*Math.sin(z*8.9+x*2.3))+
    .6*Math.sin(z*23.3+x*17.9)*Math.sin(y*27.1-z*5.3);
  const stages=[[],[],[],[]];
  for(let i=0;i<ids.length;i+=3){
    const a=ids[i],b=ids[i+1],c=ids[i+2], mean=(at(a)+at(b)+at(c))/3;
    const vary=mean>.05 && mean<.95 ? .1*wave(
      (pos[3*a]+pos[3*b]+pos[3*c])/3,(pos[3*a+1]+pos[3*b+1]+pos[3*c+1])/3,(pos[3*a+2]+pos[3*b+2]+pos[3*c+2])/3) : 0;
    stages[barkStage(mean+vary)].push(a,b,c);
  }
  const out=new ids.constructor(ids.length);
  let n=0;
  stages.forEach((faces,k)=>{ if(faces.length){ out.set(faces,n); g.addGroup(n,faces.length,k); n+=faces.length; } });
  g.setIndex(new THREE.BufferAttribute(out,1));
  return g;
}

// 元の反復UVで形状・高さ・接合を確定してから、表示とFBX用にだけ配置する。
// 樹皮の画像1枚が覆う幅（m）。桜・ケヤキ・モミジは、形の凹凸のタイルより大きい画像を貼る。画面・遠景の木部・FBXで共通
const BARK_IMAGE_TILE={sakura:.8,keyaki:.8,momiji:.8};
const barkImageTile=name=>BARK_IMAGE_TILE[name]??BARK2.tile(name);
function woodMaterialGeometry(t,p){
  const g=groupBarkStages(woodRenderUV(sculptWood(buildBranches(t,p,{barkStages:true}),sculptOf(p))));
  // 形と凹凸を作り終えたあとで、UVを画像の幅へ合わせる
  const name=BARK2_OF[p.species], scale=BARK2.tile(name)/barkImageTile(name);
  if(scale!==1){
    const uv=g.attributes.uv;
    for(let i=0;i<uv.array.length;i++) uv.array[i]*=scale;
    uv.needsUpdate=true;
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
        if(fracture.z< -9.5 && length(fracture.xy)<1.05){
          // 木口。z=-10（CUT_FACE）は切ったばかり、-11 に近づくほど風化して灰色になり、放射状に割れる
          vec2 q=fracture.xy;
          float worn=clamp(-fracture.z-10.0,0.0,1.0);
          float r=length(q+vec2(0.08,0.04));
          float grain=sin(41.0*r+1.2*sin(q.y*9.0)+0.5*sin(q.x*27.0));
          float fibres=sin(98.0*q.x+7.0*q.y)*sin(51.0*q.x);
          float ray=abs(sin(2.5*atan(q.y+0.04,q.x+0.08)+0.9*sin(r*5.0)));
          float check=worn*(1.0-smoothstep(0.02,0.11,ray))*smoothstep(0.08,0.35,r)*(1.0-smoothstep(0.7,0.98,r));
          vec3 tone=mix(vec3(0.49,0.36,0.25),vec3(0.19,0.165,0.14),worn);
          diffuseColor.rgb=tone*(0.89+0.12*grain+0.09*fibres)*(1.0-0.75*check);
        }else if(fracture.z>0.8){
          // 腐朽した空洞。奥は暗く、縁は灰色に風化した木部。縁の線は木目に沿ってゆがむ
          vec2 q=fracture.xy;
          float a=atan(q.y,q.x);
          float r=length(q)+0.05*sin(3.0*a+0.7)+0.03*sin(7.0*a+1.3);
          float grain=sin(a*23.0+2.0*sin(a*5.0))*smoothstep(0.25,0.6,r);
          vec3 wood=mix(vec3(.005,.0035,.0025),vec3(.05,.033,.021),smoothstep(.25,.80,r));
          wood=mix(wood,vec3(.15,.118,.088),smoothstep(.80,.98,r))*(0.86+0.14*grain);
          diffuseColor.rgb=mix(wood,diffuseColor.rgb*mix(0.62,1.0,smoothstep(1.0,1.35,r)),smoothstep(.96,1.04,r));
        }else if(fracture.z< -7.5){
          // 折れた先。樹皮がはがれて裂けた木部。x は風化（0〜1）
          float tone=dot(diffuseColor.rgb,vec3(0.3,0.55,0.15));
          diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(0.33,0.25,0.175),vec3(0.2,0.18,0.155),fracture.x)*(0.6+2.0*tone),smoothstep(7.5,9.0,-fracture.z));
        }else if(fracture.x>2.0){
          // 枯れ枝。樹皮の割れやむらに沿って灰色の木部が出る。暗い所には樹皮を残す
          float tone=dot(diffuseColor.rgb,vec3(0.3,0.55,0.15));
          float bare=smoothstep(2.0,8.0,fracture.x)*fracture.y*(0.45+0.5*smoothstep(0.03,0.14,tone));
          diffuseColor.rgb=mix(diffuseColor.rgb*mix(1.0,0.8,fracture.y),vec3(0.185,0.168,0.148)*(0.45+3.2*min(tone,0.25)),bare);
        }
      #endif`);
  };
  mat.customProgramCacheKey=()=>prevKey.call(mat)+'-wood-uv2';
  return mat;
}

// ケヤキの樹皮の画像は0.8mごとに繰り返すので、同じはがれ跡が縦に並んで見える。木の上の位置から決まるむらに沿って、
// 画像をずらした面どうしを移り変わらせる。UVは変えないので、縫い目も密度もそのまま。むらの元は形の座標で、風で揺れても動かない。
// 色・法線・粗さ・遮蔽と、苔を重ねた樹皮は、どれも同じだけずらす
function scatterPatch(mat){
  const prev=mat.onBeforeCompile, prevKey=mat.customProgramCacheKey;
  mat.onBeforeCompile=(sh,r)=>{
    prev.call(mat,sh,r);
    sh.vertexShader='varying vec3 vBarkAt;\n'+sh.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\n vBarkAt=position;');
    const head=`uniform float uScatter; varying vec3 vBarkAt;
      float barkHash(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
      float barkPatch(vec3 p){
        vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(mix(barkHash(i),barkHash(i+vec3(1,0,0)),f.x),mix(barkHash(i+vec3(0,1,0)),barkHash(i+vec3(1,1,0)),f.x),f.y),
          mix(mix(barkHash(i+vec3(0,0,1)),barkHash(i+vec3(1,0,1)),f.x),mix(barkHash(i+vec3(0,1,1)),barkHash(i+vec3(1,1,1)),f.x),f.y),f.z);
      }
      vec4 barkTexel(sampler2D m,vec2 uv){
        if(uScatter<.5) return texture2D(m,uv);
        vec2 gx=dFdx(uv), gy=dFdy(uv);
        float n=9.0*barkPatch(vBarkAt*2.9+40.0), i=floor(n), t=smoothstep(.40,.60,n-i);
        vec4 a=textureGrad(m,uv+fract(i*vec2(.381,.617)),gx,gy);
        return t<=0.0 ? a : mix(a,textureGrad(m,uv+fract((i+1.0)*vec2(.381,.617)),gx,gy),t);
      }\n`;
    let frag=sh.fragmentShader;
    for(const [chunk,map,uv] of [['map_fragment','map','vMapUv'],['normal_fragment_maps','normalMap','vNormalMapUv'],['roughnessmap_fragment','roughnessMap','vRoughnessMapUv'],['aomap_fragment','aoMap','vAoMapUv']])
      frag=frag.replace(`#include <${chunk}>`,THREE.ShaderChunk[chunk].replaceAll(`texture2D( ${map}, ${uv} )`,`barkTexel( ${map}, ${uv} )`));
    sh.fragmentShader=head+frag;
  };
  mat.customProgramCacheKey=()=>prevKey.call(mat)+'-scatter';
  return mat;
}
