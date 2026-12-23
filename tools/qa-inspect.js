// Inside the QA closure only. All IDs are scoped to one generated tree.
let frame = null, sequence = 0, contacts = null;
const xyz = v => v.toArray().map(round);
const V = () => new THREE.Vector3();
const nodeAt = i => new THREE.Vector3(tree.px[i],tree.py[i],tree.pz[i]);
const foliageKind = () => ['マツ','スギ'].includes(P.species) ? 'needles' :
  P.species==='サクラ' && P.blossom ? 'flowers' : 'leaves';
function materialInfo(m){
  const maps = {};
  for(const k of ['map','normalMap','roughnessMap','metalnessMap','aoMap','bumpMap']){
    const t=m[k];
    if(t) maps[k]={size:[t.image?.width,t.image?.height],repeat:t.repeat.toArray(),colorSpace:t.colorSpace};
  }
  return {type:m.type,name:m.name,roughness:m.roughness,metalness:m.metalness,
    normalScale:m.normalScale?.toArray(),opacity:m.opacity,maps};
}
function tag(i){
  const {junctions:j,qaTags:t}=trunk.geometry.userData;
  const v=i>=t.length/2 ? j?.seamSources?.[i-t.length/2] : i;
  return {owner:t[2*v]||0,row:t[2*v+1]??-1};
}
// Interpolate the actual two PlaneGeometry triangles per cell, including relief.
function soil(x,z){
  const g=ground.geometry, n=g.parameters.widthSegments, p=g.attributes.position;
  if(Math.max(Math.abs(x),Math.abs(z))>=8) return ground.position.y;
  const u=(x+8)*n/16,v=(z+8)*n/16,a=Math.floor(u),b=Math.floor(v);
  const i=b*(n+1)+a, sx=u-a, sz=v-b;
  const A=p.getY(i),B=p.getY(i+n+1),C=p.getY(i+n+2),D=p.getY(i+1);
  return ground.position.y+(sx+sz<=1 ? A*(1-sx-sz)+D*sx+B*sz :
    C*(sx+sz-1)+D*(1-sz)+B*(1-sx));
}
function rootRows(){
  if(contacts) return contacts;
  const g=trunk.geometry, p=g.attributes.position, t=g.userData.qaTags;
  const roots=new Map(g.userData.qaRoots.map(r=>[r.id,{...r,rows:[]}]));
  for(let i=0;i<t.length/2;i++){
    const id=-t[i*2]-1,k=t[i*2+1];
    if(id<0||k<0) continue;
    const r=roots.get(id), row=r.rows[k]??={k,n:0,min:Infinity,max:-Infinity,sum:V()};
    const v=V().fromBufferAttribute(p,i), h=v.y-soil(v.x,v.z);
    if(h<row.min){row.min=h;row.bottom=xyz(v);}
    if(h>row.max){row.max=h;row.top=xyz(v);}
    row.sum.add(v);
    row.n++;
  }
  for(const r of roots.values()){
    let prev=null,before=null,run=0,longest=0,peak=null,last=null,complete=0,maxTurn=null,maxHeight=0;
    for(const row of r.rows){
      if(!row || row.n!==r.segments){prev=before=null;run=0;continue;}
      complete++;
      row.center=row.sum.divideScalar(r.segments);
      if(!peak||row.min>peak.min) peak=row;
      if(row.max>0) last=row;
      run=prev && prev.min>0 && row.min>0 ? run+row.center.distanceTo(prev.center) : 0;
      maxHeight=Math.max(maxHeight,row.max-row.min);
      if(before && prev){
        const a=prev.center.clone().sub(before.center),b=row.center.clone().sub(prev.center);
        if(a.lengthSq()*b.lengthSq()>1e-18)maxTurn=Math.max(maxTurn,THREE.MathUtils.radToDeg(a.angleTo(b)));
      }
      longest=Math.max(longest,run); before=prev;prev=row;
    }
    const brief=q=>q?{row:q.k,bottomM:round(q.min),topM:round(q.max),bottomXYZ:q.bottom,topXYZ:q.top}:null;
    r.summary={id:r.id,parent:r.parent,depth:r.depth,main:r.main,complete,
      maxTurnEstimateDeg:round(maxTurn),maxVerticalSpanVsGroundM:complete?round(maxHeight):null,
      highestBottom:brief(peak),lastExposed:brief(last),floatingRunEstimateM:complete?round(longest):null};
  }
  return contacts=roots;
}
function forkDepth(node){
  let depth=0;
  for(let i=node;tree.par[i]>=0;i=tree.par[i]) if(tree.cont[tree.par[i]]!==i)depth++;
  return depth;
}
function provenance(hit){
  const {object:m,face:f}=hit;
  if(m===trunk){
    const vertices=[f.a,f.b,f.c].map(tag), owner=vertices[0].owner;
    if(!owner||!vertices.every(v=>v.owner===owner))
      return {part:'wood',source:'unknown/mixed',vertices};
    if(owner>0){
      const node=owner-1;
      return {part:node===0?'trunk':'branch',source:'chain',startNode:node,
        parent:tree.par[node],order:tree.order?.[node]??null,forkDepth:forkDepth(node),startRadiusM:round(tree.rad[node]),vertices};
    }
    const id=-owner-1,r=trunk.geometry.userData.qaRoots.find(q=>q.id===id);
    const rows=P.rootSurface==='ground'?rootRows().get(id):null;
    return {part:r.main?'mainRoot':r.depth?'sideRoot':'deepRoot',source:'root',id,
      parent:r.parent,depth:r.depth,vertices,contact:rows?.summary,
      sections:[...new Set(vertices.map(v=>v.row))].map(k=>rows?.rows[k]).filter(Boolean)
        .map(q=>({row:q.k,vertices:q.n,bottomM:round(q.min),topM:round(q.max),topXYZ:q.top}))};
  }
  if(leafChunks.includes(m)){
    const id=m.userData.off+hit.instanceId, lod=m.userData.lod;
    const end=leaves.geometry.userData.lods[lod].qaEnd;
    const mat=new THREE.Matrix4(); leaves.getMatrixAt(id,mat);
    return {part:f.a>=end?'sprigStem':foliageKind(),source:'sprig',id,lod,
      node:leaves.userData.qaNodes[id],cluster:leaves.userData.cid[id],
      origin:xyz(V().setFromMatrixPosition(mat)),axis:xyz(V().setFromMatrixColumn(mat,1).normalize()),
      scale:xyz(V().setFromMatrixScale(mat))};
  }
  return {part:m===mossMesh?'moss':m===ground?'ground':m===rockMesh?'rock':'other',source:'object only'};
}
function inspect(captureId,x,y){
  if(!frame||frame.id!==captureId||running) throw Error('Capture missing or stale');
  const {width,height,cam}=frame;
  if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||x>=width||y<0||y>=height) throw Error('Invalid pixel');
  const ray=new THREE.Raycaster();
  ray.setFromCamera({x:(x+.5)*2/width-1,y:1-(y+.5)*2/height},cam);
  const objects=[];
  scene.traverseVisible(o=>{if(o.isMesh) objects.push(o);});
  const result={captureId,x,y,case:structuredClone(lastReport.case),method:'pixel-center geometry ray'};
  const h=ray.intersectObjects(objects,false).find(q=>Math.abs(q.point.clone().project(cam).z)<=1);
  if(!h) return {...result,hit:false};
  const m=h.object,slot=h.face.materialIndex,mat=Array.isArray(m.material)?m.material[slot]:m.material;
  const transform=m.matrixWorld.clone();
  if(m.isInstancedMesh){const a=new THREE.Matrix4();m.getMatrixAt(h.instanceId,a);transform.multiply(a);}
  const points=[h.face.a,h.face.b,h.face.c].map(i=>m.getVertexPosition(i,V()).applyMatrix4(transform));
  const tri=new THREE.Triangle(...points);
  return {...result,hit:true,position:xyz(h.point),normal:xyz(tri.getNormal(V())),uv:h.uv&&xyz(h.uv),
    face:h.faceIndex,areaM2:tri.getArea(),materialSlot:slot,material:materialInfo(mat),
    aboveGroundM:P.rootSurface==='ground'?round(h.point.y-soil(h.point.x,h.point.z)):null,
    ...provenance(h)};
}
// Each meter documents its domain. Do not turn heuristics into a pass/fail gate.
function structure(){
  const groups={},cells=new Map(),examples=[];
  let forks=0, candidates=0;
  for(let i=1;i<tree.n;i++){
    const p=tree.par[i];
    if(p<0) continue;
    const a=nodeAt(i),b=nodeAt(p),r=tree.rad[i],q=tree.par[p];
    const order=forkDepth(i), g=groups[order]??={count:0,lengthM:0,minRadiusM:Infinity,maxRadiusM:0};
    g.count++;g.lengthM+=a.distanceTo(b);
    g.minRadiusM=Math.min(g.minRadiusM,r);g.maxRadiusM=Math.max(g.maxRadiusM,r);
    const fork=tree.cont[p]!==i;
    if(fork) forks++;
    if(q>=0 && a.distanceToSquared(b)>1e-10 && b.distanceToSquared(nodeAt(q))>1e-10){
      const deg=THREE.MathUtils.radToDeg(a.clone().sub(b).angleTo(b.clone().sub(nodeAt(q))));
      const key=fork?'maxFork':'maxTurn';
      if(!g[key]||deg>g[key].degrees)g[key]={node:i,degrees:round(deg),radiusRatio:round(r/tree.rad[p])};
    }
    // Partial candidate list for non-adjacent node spheres, not a mesh collision test.
    if(r<.02) continue;
    const cell=[a.x,a.y,a.z].map(x=>Math.floor(x/.25));
    const key=cell.join(),bucket=cells.get(key)??[];
    for(const j of bucket){
      if(j===p||j===q||tree.par[j]===p) continue;
      const overlap=r+tree.rad[j]-a.distanceTo(nodeAt(j));
      if(overlap>0){
        candidates++;
        if(examples.length<8) examples.push({nodes:[i,j],overlapM:round(overlap)});
      }
    }
    bucket.push(i);cells.set(key,bucket);
  }
  return {skeletonByForkDepth:groups,forks,intersectionEstimate:{method:'same 25cm cell, node spheres r>=2cm; incomplete',candidates,examples},
    junctions:{seamCopies:trunk.geometry.userData.junctions?.seamSources?.length??0,
      meshConnectivity:connectivity()}};
}
function roots(){
  if(P.rootSurface!=='ground')return {unavailable:'non-ground'};
  const rows=Array.from(rootRows().values(),r=>r.summary);
  return {method:'complete original rings vs triangulated ground; run length is sampled',
    total:rows.length,withSamples:rows.filter(r=>r.complete).length,
    mains:rows.filter(r=>r.main),otherExposed:rows.filter(r=>!r.main&&r.lastExposed)
      .sort((a,b)=>b.highestBottom.bottomM-a.highestBottom.bottomM).slice(0,20)};
}
function canopy(){
  if(!leaves||!leafChunks.some(m=>m.visible)) return {unavailable:'no visible foliage'};
  const box=new THREE.Box3(),m=new THREE.Matrix4(),p=V(),axis=V(),grid=new Map();
  let up=0,scale=0,visible=0,sumX=0,sumY=0;
  const {cam,width,height}=frame;
  for(let i=0;i<leaves.count;i++){
    leaves.getMatrixAt(i,m);
    p.setFromMatrixPosition(m);box.expandByPoint(p);
    axis.setFromMatrixColumn(m,1);scale+=axis.length();up+=Math.abs(axis.normalize().y);
    p.project(cam);
    if(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))>1) continue;
    visible++;sumX+=p.x;sumY+=p.y;
    const x=Math.floor((1+p.x)*width/16),y=Math.floor((1-p.y)*height/16);
    if(!grid.has(y)) grid.set(y,new Set());
    grid.get(y).add(x);
  }
  let occupied=0,span=0;
  for(const xs of grid.values()){occupied+=xs.size;span+=Math.max(...xs)-Math.min(...xs)+1;}
  const s=box.getSize(V()),n=leaves.count;
  return {kind:foliageKind(),sprigs:n,boundsM:[xyz(box.min),xyz(box.max)],meanAxisScale:round(scale/n),
    meanAbsAxisY:round(up/n),sprigsPerBoxM3:round(n/(s.x*s.y*s.z)),
    estimate:{method:'projected sprig origins, 8px cells; no occlusion',inFrame:visible,
      centroidNDC:visible?[round(sumX/visible),round(sumY/visible)]:null,
      silhouetteCells:span,innerGapFraction:round(1-occupied/span),extraOriginsPerOccupiedCell:round(visible/occupied-1)}};
}
function connectivity(){
  const g=trunk.geometry, ix=g.index.array, j=g.userData.junctions, n=g.userData.qaTags.length/2;
  const links=new Int32Array(n).fill(-1), used=new Uint8Array(n);
  const vertex=i=>i<n?i:j.seamSources[i-n];
  function find(i){
    while(links[i]>=0){if(links[links[i]]>=0)links[i]=links[links[i]];i=links[i];}
    return i;
  }
  for(let i=0;i<ix.length;i+=3){
    let a=find(vertex(ix[i]));
    for(let k=0;k<3;k++){
      const v=vertex(ix[i+k]);used[v]=1;
      let b=find(v);
      if(a===b)continue;
      if(links[a]>links[b]) [a,b]=[b,a];
      links[a]+=links[b];links[b]=a;
    }
  }
  let components=0,largest=0;
  for(let i=0;i<n;i++)if(used[i]&&links[i]<0){components++;largest=Math.max(largest,-links[i]);}
  return {method:'shared vertices after UV seam remap; separate shells may intersect',components,largest};
}
function materials(){
  const g=trunk.geometry, {position:p,uv:u}=g.attributes,ix=g.index.array;
  const a=V(),b=V(),c=V(),cross=V();
  const bark=BARK2_OF[P.species],tileM=['sakura','keyaki'].includes(bark) ? .8:BARK2.tile(bark);
  let area=0,uvArea=0,flipped=0,collapsed=0,stretch=0,validArea=0,inBand=0,trunkArea=0,down=0;
  for(let i=0;i<ix.length;i+=3){
    const x=ix[i],y=ix[i+1],z=ix[i+2];
    a.fromBufferAttribute(p,x);b.fromBufferAttribute(p,y).sub(a);c.fromBufferAttribute(p,z).sub(a);
    const world=cross.crossVectors(b,c).length();
    if(world<1e-12) continue;
    const s=u.getX(y)-u.getX(x),t=u.getY(y)-u.getY(x),h=u.getX(z)-u.getX(x),k=u.getY(z)-u.getY(x);
    const det=s*k-t*h;
    area+=world;uvArea+=Math.abs(det);
    if(det<0) flipped++;
    if(Math.abs(det)<1e-12){collapsed++;continue;}
    const density=tileM*Math.sqrt(Math.abs(det)/world);
    if(density>=.8&&density<=1.25)inBand+=world;
    if(tag(x).owner===1&&tag(y).owner===1&&tag(z).owner===1){
      trunkArea+=world;
      if((s*c.y-h*b.y)/det<0)down+=world;
    }
    // trace(J^T J) / |det J| = condition number + its reciprocal.
    const v=((s*s+t*t)*c.lengthSq()+(h*h+k*k)*b.lengthSq()-2*(s*h+t*k)*b.dot(c))/(world*Math.abs(det));
    stretch+=world*(v+Math.sqrt(Math.max(0,v*v-4)))/2;
    validArea+=world;
  }
  const describe=m=>m?[].concat(m.material).map(materialInfo):[];
  return {wood:{bark,tileM,densityBandAreaFraction:round(inBand/area),trunkNegativeVAxisYFraction:round(down/trunkArea),
    surfaceM2:round(area/2),rmsUvPerM:round(Math.sqrt(uvArea/area)),
    areaWeightedStretch:round(stretch/validArea),flipped,collapsed,
    uvSeamCopies:g.userData.junctions?.seamSources?.length??0,materials:describe(trunk)},
    foliage:describe(leaves),ground:describe(ground),moss:describe(mossMesh)};
}
function cost(){
  const buffers=new Set();
  const include=a=>{if(a?.array)buffers.add(a.array.buffer);};
  for(const m of [trunk,mossMesh,leaves,...leafChunks,closeUp]){
    if(!m)continue;
    Object.values(m.geometry.attributes).forEach(include);
    include(m.geometry.index);include(m.instanceMatrix);include(m.instanceColor);
  }
  const {qaTags}=trunk.geometry.userData;
  return {draw:{...frame.draw},lod:leafView.level,allSprigsTrianglesByLod:lastReport.metrics.canopyTrianglesByLod,
    treeBufferBytes:[...buffers].reduce((sum,b)=>sum+b.byteLength,0),
    tagBytes:qaTags.byteLength+(leaves?.userData.qaNodes.byteLength??0),
    rendererObjects:{...renderer.info.memory},export:{fbx:'not run',lodSwitching:'not run',
      preflight:['wood','moss'].map(part=>{
        const g=lastReport.metrics[part];
        return g?{part,invalidIndices:g.invalidIndices,nonFinite:g.nonFinite,degenerate:g.degenerate}:null;
      }).filter(Boolean)}};
}
// Rasterize only the selected foliage LOD. No render-state changes and no extra GPU allocation.
function silhouette(){
  if(!leaves||!leafChunks.some(m=>m.visible))return {unavailable:'no visible foliage'};
  const {width:w,height:h,cam}=frame,mask=new Uint32Array(w*h);
  const vp=new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);
  const mat=new THREE.Matrix4(), transform=new THREE.Matrix4();
  const a=V(),b=V(),c=V();
  const project=(v,p,i)=>{
    v.fromBufferAttribute(p,i).applyMatrix4(transform);
    v.x=(v.x+1)*w/2-.5;
    v.y=(1-v.y)*h/2-.5;
  };
  let clipped=0;
  for(const chunk of leafChunks){
    if(!chunk.visible) continue;
    const g=chunk.geometry,p=g.attributes.position,{start,count}=g.drawRange;
    if(g.index||!Number.isFinite(count))throw Error('Expected non-indexed foliage LOD');
    for(let n=0;n<chunk.count;n++){
      chunk.getMatrixAt(n,mat);
      transform.multiplyMatrices(vp,chunk.matrixWorld).multiply(mat);
      for(let i=start;i<start+count;i+=3){
        project(a,p,i);project(b,p,i+1);project(c,p,i+2);
        if(Math.max(Math.abs(a.z),Math.abs(b.z),Math.abs(c.z))>1){clipped++;continue;}
        const x0=Math.max(0,Math.ceil(Math.min(a.x,b.x,c.x))),x1=Math.min(w-1,Math.floor(Math.max(a.x,b.x,c.x)));
        const y0=Math.max(0,Math.ceil(Math.min(a.y,b.y,c.y))),y1=Math.min(h-1,Math.floor(Math.max(a.y,b.y,c.y)));
        const dx=b.x-a.x,dy=b.y-a.y,ex=c.x-a.x,ey=c.y-a.y,det=dx*ey-dy*ex;
        if(Math.abs(det)<1e-12||x0>x1) continue;
        for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
          const u=((x-a.x)*ey-(y-a.y)*ex)/det,v=((y-a.y)*dx-(x-a.x)*dy)/det;
          if(u>=0&&v>=0&&u+v<=1)mask[y*w+x]++;
        }
      }
    }
  }
  let pixels=0,overlap=0,span=0,sx=0,sy=0;
  for(let y=0;y<h;y++){
    let lo=w,hi=-1;
    for(let x=0;x<w;x++){
      const count=mask[y*w+x];
      if(!count)continue;
      pixels++;if(count>1)overlap++;
      sx+=x;sy+=y;lo=Math.min(lo,x);hi=x;
    }
    if(hi>=0)span+=hi-lo+1;
  }
  return {method:'double-sided sprig triangles, pixel centers, no wood/ground occlusion',
    pixels,span,skippedDepthTriangles:clipped,centroidPx:pixels?[round(sx/pixels),round(sy/pixels)]:null,
    innerGapFraction:round(1-pixels/span),overlapFraction:round(overlap/pixels)};
}
const meters={structure,roots,canopy,silhouette,materials,cost};
function diagnose(names){
  if(!frame||running)throw Error('Capture first');
  if(!Array.isArray(names)||names.some(k=>typeof k!=='string'||!Object.hasOwn(meters,k)))throw Error('Unknown meters');
  const start=performance.now(),out={captureId:frame.id};
  for(const k of new Set(names))out[k]=meters[k]();
  return {...out,elapsedMs:round(performance.now()-start)};
}
