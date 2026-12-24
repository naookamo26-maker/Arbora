/* Dev-only API; injected into the dedicated QA HTML, not the normal application.
 * Calls the same rebuild, materials and renderer as the actual app. */
(() => {
  const defaults = JSON.parse(JSON.stringify(P));
  const vec = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  const valid = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
  const tri = g => g ? (g.index?.count ?? g.attributes.position.count) / 3 : 0;
  const round = n => Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : null;
  let current = null, lastReport = null, running = false;
  /* QA_METERS */
  /* QA_MEASURES */
  /* QA_FIT */
  // 樹形の値と範囲は、保存データ（011-edit-state.js）と同じものを使う。項目が増えれば、ここでも使える
  const {seed:seedRange,age:ageRange,...shapeRanges}=treeProject.limits;
  const flags=[...treeProject.flags,'hdriBg','shadows'], ranges={...shapeRanges,envLight:[0,2]};
  const automatic=treeProject.autoKeys;
  function normalize(spec){
    if (!spec || !Object.hasOwn(SPECIES,spec.species)) throw Error('Unknown species');
    const opts = spec.params ?? {};
    if (!opts || Array.isArray(opts) || typeof opts !== 'object') throw Error('Invalid params');
    for (const [k,v] of Object.entries(opts)) {
      if (flags.includes(k) && typeof v === 'boolean') continue;
      if(k==='hdri' && typeof v==='string' && Object.hasOwn(HDRIS,v))continue;
      if (Object.hasOwn(ranges,k) && valid(v,...ranges[k])) continue;
      if (v===null && automatic.includes(k)) continue;
      throw Error('Unsupported parameter or value: '+k);
    }
    const species = spec.species, preset = speciesDefaults(species),
      seed = spec.seed ?? preset.seed, age = spec.age ?? preset.age;
    if (!Number.isInteger(seed)||!valid(seed,...seedRange)||!Number.isInteger(age)||!valid(age,...ageRange))
      throw Error('Seed or age out of range');
    const c = {species,seed,age,params:{...opts}};
    if (spec.edits !== undefined) c.edits = structuredClone(spec.edits);
    return c;
  }
  function geometryStats(g){
    if (!g) return null;
    const p=g.attributes.position, n=g.attributes.normal, uv=g.attributes.uv, ix=g.index;
    let nonFinite=0, invalidIndices=0, degenerate=0, uvZero=0, uvNegative=0;
    for (const a of [p,n,uv]) if(a) for(const v of a.array) if(!Number.isFinite(v)) nonFinite++;
    const areas=[];
    for (let i=0; i<(ix?.count??p.count); i+=3) {
      const a=ix?ix.getX(i):i,b=ix?ix.getX(i+1):i+1,c=ix?ix.getX(i+2):i+2;
      if(a>=p.count||b>=p.count||c>=p.count||a<0||b<0||c<0){invalidIndices++;continue;}
      const x=p.getX(b)-p.getX(a),y=p.getY(b)-p.getY(a),z=p.getZ(b)-p.getZ(a);
      const X=p.getX(c)-p.getX(a),Y=p.getY(c)-p.getY(a),Z=p.getZ(c)-p.getZ(a);
      const area=.5*Math.hypot(y*Z-z*Y,z*X-x*Z,x*Y-y*X);
      if(!Number.isFinite(area)) continue;
      if(area<=1e-12) degenerate++; else areas.push(area);
      if(uv){
        const d=(uv.getX(b)-uv.getX(a))*(uv.getY(c)-uv.getY(a))-(uv.getY(b)-uv.getY(a))*(uv.getX(c)-uv.getX(a));
        if(Math.abs(d)<=1e-12)uvZero++; else if(d<0)uvNegative++;
      }
    }
    areas.sort((a,b)=>a-b);
    // Scientific notation is retained for tiny faces.
    const q=f=>areas.length?areas[Math.floor(f*(areas.length-1))]:null;
    return {vertices:p.count,triangles:tri(g),nonFinite,invalidIndices,degenerate,uvZero,uvNegative,
      faceAreaM2:{p10:q(.1),median:q(.5),p90:q(.9)}};
  }
  function rootStats(){
    const s=rootSurface(derive(P));
    // A terrain height field exists for ground only. Do not interpret rock SDF as metres.
    if(P.rootSurface!=='ground')return {available:false,reason:'not ground'};
    const roots=(tree.mainRoots??[]).map(r=>{
      const points=r.pts.map((v,i)=>{
        const h=s.height?s.height(v.x,v.z):0, delta=v.y-h;
        return {position:[v.x,v.y,v.z].map(round),centerAboveM:delta,radiusM:r.rs[i],
          upperEstimateM:delta+r.rs[i]};
      });
      const start=Math.max(0,Math.floor((points.length-1)*.75)), tail=points.slice(start);
      const end=tail.at(-1); let low=tail[0].centerAboveM, maxRise=0;
      let lastVisible=null, reEmergenceCount=0, seenVisible=false, buriedAfterVisible=false, maxVisiblePitchDeg=0;
      for(let i=1;i<points.length;i++){
        const a=points[i-1],p=points[i];
        if(Math.hypot(p.position[0],p.position[2]) < 1.5*tree.rad[0]) continue;
        const visible=p.upperEstimateM>0;
        if(visible){
          lastVisible=p.position;
          if(buriedAfterVisible){reEmergenceCount++;buriedAfterVisible=false;}
          seenVisible=true;
          const step=Math.hypot(p.position[0]-a.position[0],p.position[2]-a.position[2]);
          if(step>1e-4)maxVisiblePitchDeg=Math.max(maxVisiblePitchDeg,Math.atan2(p.centerAboveM-a.centerAboveM,step)*180/Math.PI);
        }else if(seenVisible)buriedAfterVisible=true;
      }
      for(const p of tail){maxRise=Math.max(maxRise,p.centerAboveM-low);low=Math.min(low,p.centerAboveM);}
      return {id:r.id,pointCount:points.length,tip:end.position,tipCenterAboveM:round(end.centerAboveM),
        tipRadiusM:round(end.radiusM),tipUpperEstimateM:round(end.upperEstimateM),
        tailRiseM:round(maxRise),tailMaxUpperEstimateM:round(Math.max(...tail.map(p=>p.upperEstimateM))),
        lastVisibleEstimate:lastVisible,reEmergenceCount,maxVisiblePitchDeg:round(maxVisiblePitchDeg)};
    });
    return {available:true,method:'main-root centerline vs terrain, upper estimate = center + radius; not mesh contact',
      roots:roots.sort((a,b)=>b.maxVisiblePitchDeg-a.maxVisiblePitchDeg)};
  }
  function report(){
    if(!current)throw Error('Generate first');
    let top=0,minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
    for(let i=0;i<tree.n;i++){top=Math.max(top,tree.py[i]);minX=Math.min(minX,tree.px[i]);maxX=Math.max(maxX,tree.px[i]);minZ=Math.min(minZ,tree.pz[i]);maxZ=Math.max(maxZ,tree.pz[i]);}
    const wood=geometryStats(trunk.geometry), moss=geometryStats(mossMesh?.geometry);
    const gl=renderer.getContext(), ext=gl.getExtension('WEBGL_debug_renderer_info');
    const canopy=leaves?leaves.geometry.userData.lods.map(l=>l.count/3*leaves.count):[];
    return {schema:1,case:{species:current.species,seed:current.seed,age:current.age,params:current.params,...(current.edits&&{edits:current.edits})},
      effectiveParams:JSON.parse(JSON.stringify(P)),metrics:{heightM:round(top),widthM:round(Math.max(maxX-minX,maxZ-minZ)),
      baseDiameterM:round(tree.rad[0]*2),nodes:tree.n,wood,moss,sprigs:leaves?.count??0,canopyTrianglesByLod:canopy,
      worker:meshWorkerInfo.status,renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
      generationMs:current.elapsedMs},mainRoots:rootStats(),material:{barkFallback:imageBarkFallback.has(bark2Name()),
      barkMaps:BARK_MATS.map(m=>({base:!!m.map,normal:!!m.normalMap,ao:!!m.aoMap})),
      surfaceImages:surfaceTextures.size}};
  }
  // 手の編集は、保存データの edits と同じ形で受け取る（必要な項目だけでよい）。
  // sculpt は操作の配列だけでもよく、その場合は作る木のシードと樹齢を補う。
  // 検証と反映はアプリの「開く」と同じ処理に任せる
  // limbs（主枝）と crown（樹冠の形）は、parts() の番号と変える値だけの短い形でもよい。残りは「変えない」値で補う。
  // swell は全体で1つの倍率、または下からの5段それぞれの倍率でも書ける
  // adds（足す枝）は {on:{id, at}, size, pick}。on は付ける枝の番号（幹は 0）と、付け根からの割合、size は付ける所の太さに対する比、
  // pick は候補の何番目を使うか。limbs の seat（付け根を移す所）も {id, at} で書ける。足した枝にも移せる
  function placeOn(B,{id,at}){
    const path=id ? mainLimbs(B).find(l=>l.id===id) : trunkLimb(B);
    if(!path) throw Error('Unknown branch; use parts(): '+id);
    if(!valid(at,0,1)) throw Error('at must be 0 to 1');
    const k=Math.max(1,path.at.findIndex(v=>v>=at));
    return cutAddress(B,path.nodes[k],Math.min(1,Math.max(0,(at-path.at[k-1])/(path.at[k]-path.at[k-1]||1))));
  }
  function fillAdds(list){
    return list.reduce((done,{on,size=ADD_SIZE['ふつう'],pick=0,...e},k)=>{
      if(!on || Array.isArray(on)) return [...done,{seed:P.seed,no:k+1,...e,on}];
      const B=branched(tree.shapeBase,{seed:P.seed,branchAdds:done}), spot=placeOn(B,on), offers=branchOffers(B,spot,size);
      if(!offers.length) throw Error('No room for a branch at '+JSON.stringify(on));
      return [...done,{seed:P.seed,no:k+1,...offers[pick%offers.length],on:spot}];
    },[]);
  }
  function fillShape(edits){
    const out={...edits};
    if(Array.isArray(out.adds)) out.adds=fillAdds(out.adds);
    const placed=Array.isArray(out.limbs) && out.limbs.some(e=>e.seat && !Array.isArray(e.seat)) && branched(tree.shapeBase,{seed:P.seed,branchAdds:out.adds ?? P.branchAdds});
    if(Array.isArray(out.limbs)) out.limbs=out.limbs.map(({bend,points,...e})=>{
      if(e.seat && !Array.isArray(e.seat)) e.seat=placeOn(placed,e.seat);
      const list=points ?? bend?.map((move,k)=>({at:(k+1)/bend.length,move}));
      return {...limbBlank(P.seed,e.id),...e,...(list && {points:list.map(q=>({pin:false,move:[0,0,0],thick:1,sharp:0,...q}))})};
    });
    if(Array.isArray(out.crown)) out.crown=out.crown.map(e=>{
      const full={...crownBlank(P.seed,e.key ?? 0),...e}, rows=Array.isArray(full.swell)?full.swell:Array(RINGS).fill(full.swell);
      full.swell=rows.map(r=>Array.isArray(r)?r:Array(SIDES).fill(r));
      return full;
    });
    return out;
  }
  // cuts（枝を切る所）の短い形 {saw, list:[{id, keep, years}, {at:[x,y,z], years}]} を、保存する形に直す。
  // id と keep は parts() の枝の番号と、残す長さの割合。at は切る所の位置で、いちばん近い枝を選ぶ。
  // years は切ってからの年数（省くと 0）
  const shortCuts=edits=>Array.isArray(edits?.cuts?.list);
  const needsTree=edits=>shortCuts(edits) || !!edits?.adds?.some?.(e=>!e.from) || !!edits?.limbs?.some?.(e=>e.seat && !Array.isArray(e.seat));
  function fillCuts({saw=false,list}){
    const B=branched(tree.shapeBase,P), limbs=new Map(mainLimbs(B).map(l=>[l.id,l]));
    const cuts=list.map(({id,keep,at,years=0})=>{
      if(!Number.isInteger(years) || !valid(years,0,CUT_YEARS)) throw Error('years must be an integer from 0 to '+CUT_YEARS);
      if(vec(at)){
        let best=-1, near=Infinity, u=0;
        for(let i=1;i<B.n;i++){
          const q=B.par[i], a=[B.px[q],B.py[q],B.pz[q]], d=[B.px[i]-a[0],B.py[i]-a[1],B.pz[i]-a[2]];
          const t=Math.min(1,Math.max(0,d.reduce((s,v,k)=>s+v*(at[k]-a[k]),0)/(d.reduce((s,v)=>s+v*v,0)||1)));
          const gap=Math.hypot(...d.map((v,k)=>a[k]+v*t-at[k]))-B.rad[i];
          if(gap<near){ near=gap; best=i; u=t; }
        }
        if(best<0||near>.3) throw Error('No branch at '+at);
        return cutAddress(B,best,u,years);
      }
      const limb=limbs.get(id);
      if(!limb) throw Error('Unknown branch; use parts(): '+id);
      if(!valid(keep,0,1)) throw Error('keep must be 0 to 1');
      const k=Math.max(1,limb.at.findIndex(v=>v>=keep));
      return cutAddress(B,limb.nodes[k],(keep-limb.at[k-1])/(limb.at[k]-limb.at[k-1]||1),years);
    });
    return [{seed:P.seed,saw,cuts}];
  }
  // 編集できる枝（編集前の位置）と、樹冠の形の一覧。樹冠は、枝の編集を掛けた後の形で答える
  function parts(){
    if(!current||running)throw Error('Generate first; wait for completion');
    const B=branched(tree.shapeBase,P), cm=v=>Math.round(v*100)/100, spot=i=>[B.px[i],B.py[i],B.pz[i]].map(cm);
    return {
      limbs:[trunkLimb(B),...mainLimbs(B)].filter(Boolean).map(l=>({id:l.id,parent:l.parent,...(l.added && {added:l.added}),from:spot(l.nodes[0]),tip:spot(l.nodes.at(-1)),lengthM:cm(l.length),radiusCm:Math.round(B.rad[l.start]*1000)/10})),
      crown:crownNow(B,P).shells.map(s=>({key:s.key,center:s.center.map(cm),bottomM:cm(s.bottom),topM:cm(s.bottom+s.height),radius:s.radius.map((r,j)=>r.map(v=>cm(v*Math.sin(Math.PI*(j+1)/(RINGS+1)))))})),
    };
  }
  function applyEdits(edits){
    const doc=JSON.parse(treeProject.save());
    edits=fillShape(edits);
    if(!edits||typeof edits!=='object'||Object.keys(edits).some(k=>!Object.hasOwn(doc.edits,k)))
      throw Error('Unknown edits; use: '+Object.keys(doc.edits));
    for(const [k,v] of Object.entries(edits)) doc.edits[k]=k==='sculpt'&&v?{seed:P.seed,age:P.age,...(Array.isArray(v)?{strokes:v}:v)}:
      v===null||Array.isArray(v)?v:{...doc.edits[k],...v};
    treeProject.restore(JSON.stringify(doc));
  }
  const describe=()=>({species:Object.fromEntries(Object.entries(SPECIES_PRESET).map(([k,v])=>[k,{...v}])),
    ranges:structuredClone({seed:seedRange,age:ageRange,...ranges}),flags:[...flags],automatic:[...automatic],
    edits:Object.keys(JSON.parse(treeProject.save()).edits),hdri:Object.keys(HDRIS)});
  async function generateCase(spec){
    if(running)throw Error('QA operation already running');
    const c=normalize(spec); running=true; current=null;lastReport=null;frame=null;contacts=null;
    try{
      // Set species first (P's edit-state getters depend on it). Reset all values.
      const {species:unused,...base}=JSON.parse(JSON.stringify(defaults));
      P.species=c.species; Object.assign(P,base);
      Object.assign(P,speciesDefaults(c.species),c.params,{species:c.species,seed:c.seed,age:c.age,
        windOn:false,petals:false,person:false,textures:true,wire:false});
      if(needsTree(c.edits)){
        // 切る所・枝を足す所・付け根を移す所は枝の並びから決まるので、先に編集しない枝の木を作る
        const {cuts,adds,limbs,...others}=c.edits;
        applyEdits(others);
        if(await rebuild()===null) throw Error('Build cancelled');
        applyEdits({...(adds && {adds}),...(limbs && {limbs})});
        if(cuts) applyEdits({cuts:shortCuts(c.edits) ? fillCuts(cuts) : cuts});
      }else if(c.edits) applyEdits(c.edits);
      person.visible=false; U.uTime.value=0; U.uWind.value=0;
      envProbe.intensity=P.envLight; applyShading(); await setHDRI(P.hdri);
      const t=performance.now(); const result=await rebuild();
      if(result===null)throw Error('Build cancelled');
      await Promise.all([...imageBarkPending.values()]);
      const images=await Promise.all([...surfaceTextures].map(t=>t.userData.ready));
      if(images.some(v=>v===false))throw Error('Surface image unavailable');
      if(imageBarkFallback.has(bark2Name()))throw Error('Bark image fallback');
      if(mossMesh){await readyMoss(mossMesh.userData.barkStage);syncMossMaterial();}
      busy(false); current={...c,elapsedMs:Math.round(performance.now()-t)};
      lastReport=report();return lastReport;
    }finally{running=false;}
  }
  function poseFor(view,angle){
    const h=tree.py.reduce((m,y)=>Math.max(m,y),0), r=tree.rad[0], full=view==='full'||view==='wood';
    const wide=view==='root-wide'||view==='clay-wide';
    let extent=0;
    if(wide){
      const surface=rootSurface(derive(P)), pos=trunk.geometry.attributes.position;
      for(let i=0;i<pos.count;i++){
        const x=pos.getX(i),z=pos.getZ(i), y=pos.getY(i)-(surface.height?surface.height(x,z):surface.groundY??0);
        if(y>=0&&y<=Math.max(.8,r*1.5))extent=Math.max(extent,Math.hypot(x,z));
      }
    }
    const d=full?Math.max(h*1.8,tree.width*1.5):wide?Math.max(4,extent*2.9):Math.max(3,r*8.5);
    return {position:[Math.cos(angle)*d,full?h*.44:wide?Math.max(1.5,extent*.65):Math.max(.9,r*2.5),Math.sin(angle)*d],
      target:[0,full?h*.49:wide?Math.max(.5,r):Math.max(.55,r*1.2),0],fov:40};
  }
  async function capture(spec={}){
    if(!current||running)throw Error('Generate first; wait for completion');
    running=true;frame=null;
    try{
      const view=spec.view??'root',angle=spec.angle??.57,width=spec.width??960,height=spec.height??800;
      if(!['full','wood','root','clay','wire','root-wide','clay-wide'].includes(view)||!Number.isFinite(angle)||
        !Number.isInteger(width)||!Number.isInteger(height)||!valid(width,256,2048)||!valid(height,256,2048))
        throw Error('Invalid view');
      const pose=spec.pose??poseFor(view,angle);
      if(!vec(pose.position)||!vec(pose.target)||!valid(pose.fov,15,100)||
        new THREE.Vector3(...pose.position).distanceTo(new THREE.Vector3(...pose.target))<.01)throw Error('Invalid camera pose');
      const plain=view==='clay'||view==='clay-wide'||view==='wire';
      P.textures=!plain; applyTextures();
      if(!plain) { await Promise.all([...imageBarkPending.values()]); if(mossMesh){await readyMoss(mossMesh.userData.barkStage);syncMossMaterial();} }
      const foliage=view==='full' && (current.params.leaves??true);
      for(const m of leafChunks)m.visible=foliage;
      if(mossMesh)mossMesh.visible=!plain;
      renderer.setPixelRatio(1); renderer.setSize(width,height,false);
      camera.aspect=width/height; camera.fov=pose.fov;camera.updateProjectionMatrix();
      controls.target.set(...pose.target);camera.position.set(...pose.position);camera.lookAt(controls.target);
      camera.updateMatrixWorld(); leafView.level=3;updateLeafLod();U.uTime.value=0;windUpdate(0);
      P.wire=view==='wire';setFaceOffset(P.wire);
      renderer.shadowMap.needsUpdate=true;renderer.render(scene,camera);const draw={...renderer.info.render};
      if(P.wire)drawWireframe();
      frame={id:++sequence,cam:camera.clone(),width,height,draw,view};
      return {view,pose,width,height,captureId:frame.id,png:canvas.toDataURL('image/png')};
    }finally{running=false;}
  }
  // QA pages are disposable, noninteractive and never read/write saved projects.
  renderer.setAnimationLoop(null);
  window.arboraQA=Object.freeze({version:2,inspect,diagnose,measure,parts,loadTarget,targetGap,fit,describe,save:()=>treeProject.save(),generate:generateCase,report:()=>{if(!lastReport)throw Error('Generate first');return JSON.parse(JSON.stringify(lastReport));},capture});
})();
