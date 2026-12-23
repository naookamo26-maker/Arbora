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
const BARK_AGING = { 'サクラ':[20,50,.145,.295], 'マツ':[7,26,.022,.085], 'ケヤキ':[22,58,.10,.33], 'スギ':[5,20,.018,.07] };
function barkMaturity(species,years,radius){
  const a=BARK_AGING[species];
  if(!a) return 1;
  const s=THREE.MathUtils.smoothstep;
  return Math.sqrt(s(years,a[0],a[1])*s(radius,a[2],a[3]));
}
// 枝の付け根では親の樹皮が枝へ続き、離れるにつれて枝自身の古さへ移る。桜は少し短い距離で皮目の樹皮に替わる。along：親の表面からの距離、r：付け根の半径
function barkCarry(parent,own,along,r,species){
  const reach=species==='サクラ' ? Math.min(2.2,11*r) : Math.min(2.2,16*r);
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
// The single repeating image material uses the ordinary UVs; retain the atlas helper for explicit atlas experiments.
function woodMaterialGeometry(t,p){
  const g=groupBarkStages(woodRenderUV(buildBranches(t,p,{barkAtlas:false,barkStages:true})));
  // Geometry-independent display UV scaling after the shape/height pipeline. Cherry uses
  // 0.8m rather than the original 0.4m material tile; FBX sees the same coordinates.
  const tileScale={sakura:.5,keyaki:.35/.8}[BARK2_OF[p.species]];
  if(tileScale){
    const uv=g.attributes.uv;
    for(let i=0;i<uv.array.length;i++) uv.array[i]*=tileScale;
    uv.needsUpdate=true;
  }
  return g;
}

function woodDisplayGeometry(g){
  woodRenderUV(g);
  const score=g.userData.barkScore;
  if(!score || !BARK2.atlas) return g;
  delete g.userData.barkScore;
  const {width,height,pad,tiles}=BARK2.atlas;
  const info=g.userData.junctions??={}, uv=g.attributes.uv;
  let controls=info.controlPoints??uv.count, ids=g.index.array;
  const original=controls, extra=[], counts=[0,0,0];
  const point=i=>i<original ? i : i<uv.count ? info.seamSources[i-original] : extra[i-uv.count].point;
  const u=i=>i<uv.count ? uv.getX(i) : extra[i-uv.count].u;
  const v=i=>i<uv.count ? uv.getY(i) : extra[i-uv.count].v;
  const age=i=>i<uv.count ? score[point(i)] : extra[i-uv.count].age;
  // 3頂点の平均が24年・38年相当を越える位置で段階を切り替える。
  const stage=(a,b,c)=>{
    const t=age(a)+age(b)+age(c);
    return t>=114 ? 2 : t>=72 ? 1 : 0;
  };
  // 例外的に長い辺はUVを圧縮せず分割。継ぎ目の反対側も同じ制御点を使う。
  // 1周で各面の1辺だけを選ぶため、選択辺は端点を共有させない。
  const edge=(a,b)=>Math.min(a,b)*0x4000000+Math.max(a,b);
  for(;;){
    const cuts=new Map(), busy=new Set();
    for(let i=0;i<ids.length;i+=3){
      const a=ids[i],b=ids[i+1],c=ids[i+2], {size,span}=tiles[stage(a,b,c)];
      const x=Math.min(u(a),u(b),u(c)), y=Math.min(v(a),v(b),v(c));
      const dx=(Math.max(u(a),u(b),u(c))-Math.floor(x))*size/(span-2*pad);
      const dy=(Math.max(v(a),v(b),v(c))-Math.floor(y))*size/(height-2*pad);
      if(Math.max(dx,dy)<=1) continue;
      const read=dx>dy ? u : v;
      const tri=[a,b,c].sort((j,k)=>read(j)-read(k));
      const l=point(tri[0]),r=point(tri[2]);
      if(busy.has(l)||busy.has(r)) continue;
      busy.add(l); busy.add(r); cuts.set(edge(l,r),controls++);
    }
    if(!cuts.size) break;
    const split=[], mid=new Map();
    let start=info.start;
    for(let i=0;i<ids.length;i+=3){
      if(i===info.start) start=split.length;
      let j=0;
      for(;j<3;j++){
        const a=ids[i+j],b=ids[i+(j+1)%3],c=ids[i+(j+2)%3];
        if(!busy.has(point(a))) continue;
        const cp=cuts.get(edge(point(a),point(b)));
        if(cp===undefined) continue;
        const key=edge(a,b);
        if(!mid.has(key)){
          mid.set(key,uv.count+extra.length);
          extra.push({a,b,point:cp,u:(u(a)+u(b))/2,v:(v(a)+v(b))/2,age:(age(a)+age(b))/2});
        }
        const m=mid.get(key);
        split.push(a,m,c,m,b,c);
        break;
      }
      if(j===3) split.push(ids[i],ids[i+1],ids[i+2]);
    }
    info.start=start;
    ids=split;
  }

  // 各頂点の候補を連結して調べ、隣接面と最も多く共有できる整数移動を選ぶ。
  const head=new Int32Array(uv.count+extra.length).fill(-1);
  const next=[], group=[], source=[], seams=[], coords=[], index=new Uint32Array(ids.length);
  const lookup=(j,key)=>{
    for(let n=head[j];n>=0;n=next[n]) if(group[n]===key) return n;
    return -1;
  };
  for(let i=0;i<ids.length;i+=3){
    const a=ids[i],b=ids[i+1],c=ids[i+2],k=stage(a,b,c);
    const {size,span,left}=tiles[k];
    counts[k]++;
    const x=Math.floor(Math.min(u(a),u(b),u(c))), y=Math.floor(Math.min(v(a),v(b),v(c)));
    const x0=Math.ceil(Math.max(u(a),u(b),u(c))-(span-2*pad)/size);
    const y0=Math.ceil(Math.max(v(a),v(b),v(c))-(height-2*pad)/size);
    let best=-1,key,du,dv;
    for(let h=x;h>=x0;h--) for(let l=y;l>=y0;l--){
      const id=(h*0x100000+l)*3+k;
      const hits=(lookup(a,id)>=0)+(lookup(b,id)>=0)+(lookup(c,id)>=0);
      if(hits>best){best=hits;key=id;du=h;dv=l;}
    }
    for(let j=i;j<i+3;j++){
      const s=ids[j];
      let n=lookup(s,key);
      if(n<0){
        const cp=point(s);
        n=source[cp]===undefined ? cp : controls+seams.push(cp)-1;
        next[n]=head[s]; head[s]=n; source[n]=s; group[n]=key;
        coords[2*n]=(left+pad+(u(s)-du)*size)/width;
        coords[2*n+1]=(pad+(v(s)-dv)*size)/height;
      }
      index[j]=n;
    }
  }
  // 中点の全属性を補間し、骨は同じ番号を合算して上位4本を正規化する。
  const attrs=g.attributes, repeat=new Float32Array(2*source.length);
  for(const [name,attr] of Object.entries(attrs)){
    const {array,itemSize:n}=attr, data=new array.constructor(n*source.length);
    const temp=[];
    const read=(s,j)=>s<uv.count ? array[n*s+j] : temp[n*(s-uv.count)+j];
    for(const m of extra){
      if(name==='skinIndex'||name==='skinWeight'){
        if(!m.bones){
          const weights=new Map();
          for(const s of [m.a,m.b]) for(let j=0;j<4;j++){
            const [id,w]=s<uv.count ? [attrs.skinIndex.array[4*s+j],attrs.skinWeight.array[4*s+j]] : extra[s-uv.count].bones[j];
            weights.set(id,(weights.get(id)||0)+w);
          }
          const pairs=[...weights].sort((a,b)=>b[1]-a[1]).slice(0,4);
          const sum=pairs.reduce((a,b)=>a+b[1],0)||1;
          m.bones=Array.from({length:4},(_,j)=>pairs[j]?[pairs[j][0],pairs[j][1]/sum]:[0,0]);
        }
        for(const pair of m.bones) temp.push(pair[name==='skinIndex'?0:1]);
      }else{
        for(let j=0;j<n;j++) temp.push((read(m.a,j)+read(m.b,j))*.5);
        if(name==='normal'){
          const i=temp.length-3, len=Math.hypot(temp[i],temp[i+1],temp[i+2])||1;
          for(let j=i;j<i+3;j++) temp[j]/=len;
        }
      }
    }
    for(let i=0;i<source.length;i++) for(let j=0;j<n;j++)
      data[n*i+j]=read(source[i]??i,j);
    if(name==='uv'){repeat.set(data); data.set(coords);}
    g.setAttribute(name,new THREE.BufferAttribute(data,n,attr.normalized));
  }
  info.controlPoints=controls;
  info.seamSources=Uint32Array.from(seams);
  g.userData.barkAtlas={repeat,counts,splits:controls-original,previous:uv.count};
  g.setIndex(new THREE.BufferAttribute(index,1));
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
          // 折れた先。樹皮がはがれて裂けた木部
          float tone=dot(diffuseColor.rgb,vec3(0.3,0.55,0.15));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.17,0.145,0.115)*(0.55+2.6*tone),smoothstep(7.5,9.0,-fracture.z));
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
