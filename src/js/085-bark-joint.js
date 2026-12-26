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
// 樹皮のない所の材質の番号。0〜3は樹皮、4は苔（133-lod.js）
const MOSS_WOOD=4, CUT_WOOD=5, DEAD_BARK=6, WOOD_SLOTS=7;
// 切り口の画像（099-bare-wood.js）の中の円の位置。0：切ったばかり、1：風化した切り口、2：空洞の内側
const HOLLOW_REACH=1.45;   // 空洞の画像が覆う範囲（口の半径に対する比）。口の外は樹皮の絵
const cutTile=k=>({u:.25+.5*(k%2),v:.25+.5*(k>>1),half:.235});
// 切り口・空洞・枯れ枝の面に、専用の材質と UV を割り当てる。scale：後で全部の UV に掛かる倍率
function markBareWood(g,scale=1){
  const mark=g.attributes.aUV2.array, ids=g.index.array, charts=g.userData.junctions?.charts, slots=g.userData.woodSlots=new Uint8Array(ids.length/3);
  const disc=(f,tile,reach)=>{
    const {u,v,half}=cutTile(tile);
    charts.set(f,[0,1,2].flatMap(j=>{
      const x=mark[3*ids[f+j]], y=mark[3*ids[f+j]+1], k=half/reach/Math.max(1,Math.hypot(x,y)/reach)/scale;
      return [u/scale+x*k,v/scale+y*k];
    }));
    slots[f/3]=CUT_WOOD;
  };
  for(let f=0;f<ids.length;f+=3){
    const a=3*ids[f], b=3*ids[f+1], c=3*ids[f+2], top=Math.max(mark[a+2],mark[b+2],mark[c+2]), low=Math.min(mark[a+2],mark[b+2],mark[c+2]);
    if(charts && top<-9.5) disc(f,top<CUT_FACE-.5 ? 1 : 0,1);
    else if(charts && low>.8){
      if([a,b,c].reduce((s,v)=>s+Math.hypot(mark[v],mark[v+1]),0)<3*1.25) disc(f,2,HOLLOW_REACH);
    }
    // 折れた先と、樹皮の落ちた枯れ枝
    else if(top<-7.5 || (low>-.5 && mark[a]+mark[b]+mark[c]>15 && mark[a+1]+mark[b+1]+mark[c+1]>1)) slots[f/3]=DEAD_BARK;
  }
  return g;
}
function groupBarkStages(g){
  const grade=g.userData.barkGrade;
  if(!grade) return g;
  const slots=g.userData.woodSlots;
  delete g.userData.barkGrade; delete g.userData.woodSlots;
  const ids=g.index.array, pos=g.attributes.position.array, J=g.userData.junctions;
  const base=J?.controlPoints??grade.length, seams=J?.seamSources;
  const at=v=>grade[v<base ? v : seams[v-base]];
  const wave=(x,y,z)=>Math.sin(x*9.1+1.7*Math.sin(y*7.3+z*3.1))*Math.sin(y*11.7+1.3*Math.sin(z*8.9+x*2.3))+
    .6*Math.sin(z*23.3+x*17.9)*Math.sin(y*27.1-z*5.3);
  const stages=Array.from({length:WOOD_SLOTS},()=>[]);
  for(let i=0;i<ids.length;i+=3){
    const a=ids[i],b=ids[i+1],c=ids[i+2], mean=(at(a)+at(b)+at(c))/3;
    const vary=mean>.05 && mean<.95 ? .1*wave(
      (pos[3*a]+pos[3*b]+pos[3*c])/3,(pos[3*a+1]+pos[3*b+1]+pos[3*c+1])/3,(pos[3*a+2]+pos[3*b+2]+pos[3*c+2])/3) : 0;
    stages[slots?.[i/3] || barkStage(mean+vary)].push(a,b,c);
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
  const name=BARK2_OF[p.species], scale=BARK2.tile(name)/barkImageTile(name);
  const g=groupBarkStages(woodRenderUV(markBareWood(sculptWood(buildBranches(t,p,{barkStages:true}),sculptOf(p)),scale)));
  // 形と凹凸を作り終えたあとで、UVを画像の幅へ合わせる
  if(scale!==1){
    const uv=g.attributes.uv;
    for(let i=0;i<uv.array.length;i++) uv.array[i]*=scale;
    uv.needsUpdate=true;
  }
  return g;
}
