/* ---------- 造形：画面でつかんで形を直す ----------
   「造形」モードの本体。幹・枝（パス）、樹冠（全体を包む形）、根の3つの道具を、同じ操作にそろえる。
   押して選び、丸い点や線をドラッグして動かす。それ以外の所のドラッグは視点の回転のまま。
   幹のパスは 155、主根は 156 が受け持ち、ここでは開く・閉じるだけを決める。主枝と樹冠の計算は 042。
   ドラッグ中は、編集前の骨格（shapeBase）に編集を掛け直した枝と、同じだけ動かした葉を簡易表示で見せる。
   離すと本番の生成が始まる。 */
const modeler=(()=>{
  const LABEL={branch:'幹・枝',crown:'樹冠',root:'根'};
  const HINT={
    trunk:'幹の点をドラッグして曲げます。',
    limbs:'主枝を押して選び、点をドラッグして曲げます。',
    twigs:'主枝を押すと、そこから出る枝が表示されます。枝を押して選び、点をドラッグします。',
    crown:'線を押して選び、外へ引くとふくらみ、内へ引くとへこみます。横の線は上下にも動きます。上下の端の点で、高さを変えます。',
    root:'主根の先の点を引くと、向きと長さが変わります。黄色い点を引くと、盛り上がりと曲がりが変わります。'
  };
  const COLOR={idle:0xe9f4ff,dim:0x9db4c4,hover:0xffe08a,on:0xff9a2e,cut:0xff5a5a,shell:0x5cb8ff,back:0x5f8fae};
  const TOUCH=matchMedia('(any-pointer:coarse)').matches, NEAR=TOUCH ? 26 : 18;
  let open_=false, tool='branch', live=null, drag=null, tap=null, hover=null, limb=null, point=3, loop=null;
  // stage：見せる枝の段階。幹だけ → 主枝 → 選んだ主枝から出る枝
  const look={stage:'trunk',bare:false};

  /* ---------- 今の骨格 ---------- */
  // 生成の途中でも、骨格ができた時点で新しい木を編集できるようにする（130 の rebuild から呼ぶ）
  function grown(tree,{matrices,count,wood,top,radius,pack,base}){
    if(drag) stopDrag(false);
    live={ B:tree.shapeBase, tree, pack, top, radius, base, trunkMatrices:matrices.slice(0,wood*16), roots:matrices.slice(wood*16,count*16), Q:shapeMove(tree.shapeBase,P) };
    if(open_) sync();
  }
  const now=()=>live && (shapeMove(live.B,P) || live.B);
  const limbs=()=>live ? mainLimbs(live.B) : [];
  const limbNow=()=>limbs().find(l=>l.id===limb);
  // 今の段階で見せる枝
  function limbsShown(){
    if(look.stage==='trunk') return [];
    const all=limbs();
    if(look.stage==='limbs' || limb===null) return all.filter(l=>l.parent===null);
    const line=new Set([limb]);   // 選んだ枝と、その根元側の枝
    for(let l=limbNow();l && l.parent!==null;l=all.find(x=>x.id===l.parent)) line.add(l.parent);
    return all.filter(l=>line.has(l.id) || l.parent===limb || l.parent===(limbNow()?.parent ?? limb));
  }
  const blank=id=>({seed:P.seed,id,bend:LIMB_AT.map(()=>[0,0,0]),length:1,thick:1,cut:null});
  const limbEdit=id=>P.limbEdits.find(e=>e.seed===P.seed && e.id===id);
  const plain=e=>e.length===1 && e.thick===1 && e.cut===null && e.bend.every(v=>v.every(x=>!x));
  // 編集は毎回新しい配列に入れ替える（履歴は文字列なので、途中の値が混ざらないように）
  function putLimb(e){
    const rest=P.limbEdits.filter(x=>!(x.seed===P.seed && x.id===e.id));
    P.limbEdits=plain(e) ? rest : [...rest,e];
  }
  const shells=()=>live ? crownNow(live.B,P).shells : [];
  const crownEdit=key=>P.crownEdits.find(e=>e.seed===P.seed && e.key===key);
  const crownOf=key=>structuredClone(crownEdit(key) || crownBlank(P.seed,key));
  function putCrown(e){
    const rest=P.crownEdits.filter(x=>!(x.seed===P.seed && x.key===e.key));
    P.crownEdits=crownPlain(e) ? rest : [...rest,e];
  }
  const shellOn=()=>shells().find(s=>s.key===loop?.key) || shells()[0];
  function commit(text){ editHistory.say(text || ''); schedule(false); sync(); }

  /* ---------- 画面の中の表示 ---------- */
  const group=new THREE.Group(); group.visible=false; scene.add(group);
  const tubeMat=new THREE.MeshBasicMaterial({transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
  const tubeGeo=new THREE.CylinderGeometry(1,1,1,8,1,true).translate(0,.5,0);
  let tubes=null;
  const cage=makeCrownView(); group.add(cage.mesh);
  const dots=new THREE.Points(new THREE.BufferGeometry(),new THREE.PointsMaterial({
    size:18,map:TC.dot,alphaTest:.5,sizeAttenuation:false,vertexColors:true,depthTest:false,transparent:true,toneMapped:false}));
  dots.renderOrder=999; dots.frustumCulled=false; group.add(dots);
  let handles=[], paths=[];
  const color=new THREE.Color();
  // paths：{ id, pts:[[x,y,z]…], color, wide（太さの倍率）, face（形の中心。裏側へ回った所を細く暗くする） }
  function drawPaths(){
    let count=0;
    for(const p of paths) count+=p.pts.length-1;
    if(!tubes || tubes.instanceMatrix.count<count){
      if(tubes){ group.remove(tubes); tubes.dispose(); }
      tubes=new THREE.InstancedMesh(tubeGeo,tubeMat,Math.ceil(count*1.3)+8);
      tubes.setColorAt(0,color); tubes.frustumCulled=false; tubes.renderOrder=997; group.add(tubes);
    }
    let k=0;
    // 枝の太さではなく、画面で見やすい太さの線にする
    const thin=.0016*camera.position.distanceTo(controls.target);
    for(const p of paths) for(let i=1;i<p.pts.length;i++){
      const a=p.pts[i-1], b=p.pts[i], d=[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
      if(d[0]**2+d[1]**2+d[2]**2<1e-10) continue;
      const back=p.face && behind(p,a);
      segmentMatrix(tubes.instanceMatrix.array,k,...a,...d,thin*(p.wide||1)*(back ? .5 : 1));
      tubes.setColorAt(k++,color.set(back && p.color===COLOR.shell ? COLOR.back : p.color));
    }
    tubes.count=k; tubes.visible=k>0;
    tubes.instanceMatrix.needsUpdate=tubes.instanceColor.needsUpdate=true;
  }
  const behind=(p,a)=>(a[0]-p.face[0])*(camera.position.x-a[0])+(a[2]-p.face[1])*(camera.position.z-a[2])<0;
  function drawDots(){
    const g=dots.geometry; g.dispose();
    g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(handles.flatMap(h=>h.at)),3));
    g.setAttribute('color',new THREE.BufferAttribute(new Float32Array(handles.flatMap(h=>color.set(h.color).toArray())),3));
    dots.visible=handles.length>0;
  }
  const spot=(M,i)=>[M.px[i],M.py[i],M.pz[i]];
  // 枝の、割合 t の位置
  function along(l,M,t){
    let k=1;
    while(k<l.at.length-1 && l.at[k]<t) k++;
    const u=THREE.MathUtils.clamp((t-l.at[k-1])/((l.at[k]-l.at[k-1])||1),0,1), a=spot(M,l.nodes[k-1]), b=spot(M,l.nodes[k]);
    return a.map((x,c)=>x+(b[c]-x)*u);
  }
  // 輪と縦の線の id は「形の番号/ring か side/順番」
  const same=(id,l)=>!!l && id===[l.key,l.kind,l.at].join('/');
  function redraw(M=now()){
    handles=[]; paths=[];
    if(M && tool==='branch'){
      const B=live.B;
      if(look.stage!=='trunk'){
        const pts=[];
        for(let i=0,s=0;i>=0 && s<=B.axisLength;i=B.cont[i]){
          const c=B.cont[i];
          pts.push(spot(M,i));
          if(c>=0) s+=Math.hypot(B.px[c]-B.px[i],B.py[c]-B.py[i],B.pz[c]-B.pz[i]);
        }
        paths.push({id:null,pts,color:COLOR.dim,wide:.8});
      }
      for(const l of limbsShown()){
        const e=limbEdit(l.id), on=l.id===limb, faint=look.stage==='twigs' && limb!==null && !on && l.parent!==limb;
        // 根元の枝を切って、枝ごとなくなっているもの
        if(M.gone?.[l.nodes[0]] && !on) continue;
        const keep=e?.cut ?? 1, all=l.nodes.map(i=>spot(M,i)), end=l.at.filter(t=>t<=keep+1e-6).length;
        if(end>1) paths.push({id:l.id,pts:all.slice(0,end),wide:on ? 1.9 : faint ? .8 : 1,color:on ? COLOR.on : hover===l.id ? COLOR.hover : faint ? COLOR.dim : COLOR.idle});
        if(end<all.length) paths.push({id:l.id,pts:all.slice(Math.max(0,end-1)),wide:on ? 1.9 : 1,color:COLOR.cut});
        if(on) LIMB_AT.forEach((t,k)=>handles.push({kind:'limb',k,at:along(l,M,t),color:k===point ? 0xffffff : COLOR.on}));
      }
    }
    if(M && tool==='crown'){
      const list=shells();
      cage.set(list.map(s=>({shell:s,edit:crownEdit(s.key),color:list.length>1 && s===shellOn() ? 0x8fd0ff : COLOR.shell})));
      for(const s of list){
        const e=crownEdit(s.key), put=(kind,at,pts)=>{
          const id=[s.key,kind,at].join('/'), on=same(id,loop);
          paths.push({id,pts,face:s.center,wide:on ? 1.9 : 1,color:on ? COLOR.on : hover===id ? COLOR.hover : COLOR.shell});
        };
        for(let j=0;j<RINGS;j++) put('ring',j,Array.from({length:49},(_,i)=>shellPoint(s,e,j+1,i/48*SIDES)));
        for(let m=0;m<SIDES;m++) put('side',m,Array.from({length:25},(_,i)=>shellPoint(s,e,i/24*(RINGS+1),m)));
        for(const end of [0,RINGS+1]) handles.push({kind:'pole',shell:s,end,at:shellPoint(s,e,end,0),color:COLOR.idle});
        if(loop?.key===s.key){
          const add=(j,m)=>handles.push({kind:'knot',shell:s,j,m,at:shellPoint(s,e,j+1,m),color:COLOR.on});
          if(loop.kind==='ring') for(let m=0;m<SIDES;m++) add(loop.at,m); else for(let j=0;j<RINGS;j++) add(j,loop.at);
        }
      }
    }
    cage.mesh.visible=tool==='crown' && !!M;
    drawPaths(); drawDots(); invalidate();
  }
  // 視点が動いたら、樹冠の線の裏表を付け直す
  controls.addEventListener('change',()=>{ if(open_ && tool==='crown' && !drag && paths.length) drawPaths(); });

  /* ---------- 選ぶ ---------- */
  const v=new THREE.Vector3(), ray=new THREE.Raycaster(), ndc=new THREE.Vector2(), hit=new THREE.Vector3();
  function screen(at,r){ v.set(at[0],at[1],at[2]).project(camera); return v.z>1 ? null : [(v.x+1)/2*r.width+r.left,(1-v.y)/2*r.height+r.top]; }
  function aim(e){
    const r=canvas.getBoundingClientRect();
    ndc.set((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2);
    ray.setFromCamera(ndc,camera);
  }
  function handleAt(e){
    const r=canvas.getBoundingClientRect(); let best=null, near=NEAR;
    for(const h of handles){
      const s=screen(h.at,r); if(!s) continue;
      const d=Math.hypot(s[0]-e.clientX,s[1]-e.clientY)*(h.kind==='knot' && behind({face:h.shell.center},h.at) ? 1.6 : 1);
      if(d<near){ near=d; best=h; }
    }
    return best;
  }
  // いちばん近い線と、その線の上の点。樹冠は手前の線だけを選べる
  function lineAt(e){
    const r=canvas.getBoundingClientRect(); let best=null, near=TOUCH ? 20 : 11;
    for(const p of paths){
      if(p.id===null) continue;
      for(let i=1,a=screen(p.pts[0],r);i<p.pts.length;i++){
        const b=screen(p.pts[i],r);
        if(a && b && !(p.face && behind(p,p.pts[i]))){
          const dx=b[0]-a[0], dy=b[1]-a[1], u=THREE.MathUtils.clamp(((e.clientX-a[0])*dx+(e.clientY-a[1])*dy)/((dx*dx+dy*dy)||1),0,1);
          const d=Math.hypot(a[0]+dx*u-e.clientX,a[1]+dy*u-e.clientY);
          if(d<near){ near=d; best={id:p.id,at:p.pts[i-1].map((x,c)=>x+(p.pts[i][c]-x)*u)}; }
        }
        a=b;
      }
    }
    return best;
  }
  const readLoop=id=>{ const [key,kind,at]=id.split('/'); return {key:+key,kind,at:+at}; };
  function choose(id){
    if(tool==='branch'){ if(id===null || id===undefined) return; limb=id; point=3; }
    else loop=id ? readLoop(id) : null;
    hover=null; sync();
  }

  /* ---------- つかんで動かす ---------- */
  canvas.addEventListener('pointerdown',e=>{
    if(!open_ || tool==='root' || !live || playback) return;
    if(drag){ e.stopImmediatePropagation(); return; }
    if(e.button!==0){ tap=null; return; }
    let h=handleAt(e);
    if(!h && tool==='crown'){
      // 線もつかめる。指では、視点を回しにくくならないように、選んである線だけ
      const l=lineAt(e);
      if(l && (!TOUCH || same(l.id,loop))) h={kind:'loop',id:l.id,at:l.at};
    }
    if(!h){ tap=tap ? null : {id:e.pointerId,x:e.clientX,y:e.clientY}; return; }   // 2本目の指が触れたら選択ではない
    e.stopImmediatePropagation(); e.preventDefault(); tap=null;
    if(h.kind==='limb') point=h.k;
    if(h.kind==='loop') loop=readLoop(h.id);
    if(h.kind==='pole' && loop?.key!==h.shell.key) loop={key:h.shell.key,kind:'ring',at:h.end ? RINGS-1 : 0};
    const at=new THREE.Vector3(...h.at), plane=new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()),at);
    aim(e);
    if(!ray.ray.intersectPlane(plane,hit)) return;
    drag={h,plane,id:e.pointerId,x:e.clientX,y:e.clientY,start:hit.clone(),moved:false,limbs:P.limbEdits,crown:P.crownEdits,
      edit:h.kind==='limb' ? limbEdit(limb) || blank(limb) : crownOf(shellOn().key), shell:h.kind==='limb' ? null : shellOn()};
    controls.enabled=false; canvas.setPointerCapture(e.pointerId); canvas.style.cursor='grabbing';
    sync();
  },true);
  let frame_=0;
  canvas.addEventListener('pointermove',e=>{
    if(!open_ || tool==='root' || !live) return;
    if(!drag){
      if(e.pointerType==='touch' || e.buttons) return;
      const h=handleAt(e), next=h ? null : lineAt(e)?.id ?? null;
      canvas.style.cursor=h || (next!==null && tool==='crown') ? 'grab' : next!==null ? 'pointer' : '';
      if(next!==hover){ hover=next; redraw(); }
      return;
    }
    if(e.pointerId!==drag.id) return;
    if(!drag.moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4) return;
    aim(e);
    if(!ray.ray.intersectPlane(drag.plane,hit)) return;
    drag.moved=true; drag.to=hit.clone();
    // 計算は1コマに1回だけ
    if(!frame_) frame_=requestAnimationFrame(()=>{ frame_=0; if(drag?.to) move(); });
  },true);
  const fix=(x,[min,max])=>+THREE.MathUtils.clamp(x,min,max).toFixed(4);
  const soft=d=>d===0 ? 1 : ease.value && d===1 ? .45 : ease.value && d===2 ? .1 : 0;
  // 交点の半径に倍率を掛ける。near(j,m) は、つかんだ線や点からの離れ具合による効き（0〜1）
  function swell(e,ratio,near){ e.swell=e.swell.map((r,j)=>r.map((x,m)=>fix(x*ratio**near(j,m),SWELL))); return e; }
  const round_=(a,b)=>{ const d=Math.abs(a-b)%SIDES; return Math.min(d,SIDES-d); };
  const nearLoop=l=>(j,m)=>soft(l.kind==='ring' ? Math.abs(j-l.at) : round_(m,l.at));
  // 輪の高さを変える。隣の輪を追い越さない
  function lift(e,add){
    const y=e.rise.map((r,j)=>RING_T[j]+r+add(j)), gap=.02;
    const mid=y.map((_,j)=>j).sort((a,b)=>add(b)-add(a) || a-b);
    // 大きく動かした輪を優先し、ほかの輪を押しのける
    for(const at of [mid.reduce((a,b)=>Math.abs(add(b))>Math.abs(add(a)) ? b : a)]){
      for(let j=at+1;j<y.length;j++) y[j]=Math.max(y[j],y[j-1]+gap);
      for(let j=at-1;j>=0;j--) y[j]=Math.min(y[j],y[j+1]-gap);
    }
    e.rise=y.map((v,j)=>fix(v-RING_T[j],RISE)); return e;
  }
  function move(){
    const {h,start,to}=drag, d=to.clone().sub(start); let facing=false;
    if(h.kind==='limb'){
      const l=limbNow(); if(!l) return;
      const step=d.toArray(), bend=drag.edit.bend.map((q,k)=>{
        // 手前の点は付け根へ向かって少しずつ弱く、先の点は一緒に動かす
        const w=k<h.k ? (LIMB_AT[k]/LIMB_AT[h.k])**1.5 : k===h.k || carry.value ? 1 : 0;
        return q.map((x,c)=>fix(x+step[c]*w/l.length,[-3,3]));
      });
      putLimb({...drag.edit,bend});
    } else {
      const s=drag.shell, e=structuredClone(drag.edit), look_=drag.plane.normal;
      const flat=u=>u.clone().addScaledVector(look_,-u.dot(look_)), up=flat(new THREE.Vector3(0,1,0));
      if(h.kind==='pole'){
        const dy=d.dot(up)/Math.max(.1,up.lengthSq())/s.height;
        // 端を動かすと、反対の端へ向かって弱くなりながら、輪も付いてくる
        putCrown(lift(e,j=>dy*(h.end ? RING_T[j] : 1-RING_T[j])**2));
      } else {
        // つかんだ所の外向きの動きを半径に、残りの縦の動きを輪の高さにする
        const out=new THREE.Vector3(h.at[0]-s.center[0],0,h.at[2]-s.center[1]), r=out.length()||1, side=flat(out.divideScalar(r)), l2=side.lengthSq();
        const ring=h.kind==='loop' && loop.kind==='ring';
        const far=l2>.08 ? d.dot(side)/l2 : 0, rest=d.clone().addScaledVector(side,-far);
        const near=h.kind==='knot' ? (j,m)=>soft(Math.abs(j-h.j))*soft(round_(m,h.m)) : nearLoop(loop);
        // 正面を向いた点は、外向きと奥行きの区別がつかないので動かさない
        facing=l2<=.08 && !ring;
        swell(e,Math.max(.05,(r+far)/r),near);
        const dy=ring && up.lengthSq()>.05 ? rest.dot(up)/up.lengthSq()/s.height : 0;
        putCrown(ring ? lift(e,j=>dy*soft(Math.abs(j-1-loop.at))) : e);
      }
    }
    preview(); panel();
    if(facing) $('msg').textContent='ここは正面を向いています。視点を回して、横から引いてください';
  }
  function stopDrag(keep){
    const d=drag; drag=null; cancelAnimationFrame(frame_); frame_=0;
    controls.enabled=true; canvas.style.cursor='';
    if(d && canvas.hasPointerCapture(d.id)) canvas.releasePointerCapture(d.id);
    if(!d || (d.moved && keep)) return d;
    P.limbEdits=d.limbs; P.crownEdits=d.crown;
    if(d.moved) treePreview.end(false);
    return d;
  }
  function finish(e){
    if(tap && e.pointerId===tap.id){
      const t=tap; tap=null;
      if(open_ && e.type==='pointerup' && Math.hypot(e.clientX-t.x,e.clientY-t.y)<5) choose(lineAt(e)?.id ?? null);
    }
    if(!drag || e.pointerId!==drag.id) return;
    if(e.type==='pointerup' && drag.to) move();
    const d=stopDrag(e.type==='pointerup');
    if(d.moved && e.type==='pointerup') commit(); else sync();
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type,finish,true);

  /* ---------- 動かしている間の簡易表示 ---------- */
  function preview(){
    const {B,tree,pack,roots}=live, M=now(), C=live.Q || B, m=new Float32Array(B.n*16+roots.length); let k=0;
    for(let i=1;i<B.n;i++){
      if(M.gone?.[i]) continue;
      const q=B.par[i], dx=M.px[i]-M.px[q], dy=M.py[i]-M.py[q], dz=M.pz[i]-M.pz[q];
      if(dx*dx+dy*dy+dz*dz>1e-10) segmentMatrix(m,k++,M.px[q],M.py[q],M.pz[q],dx,dy,dz,Math.max(M.rad[i],.003));
    }
    m.set(roots,k*16);
    // 葉は、付いている節と同じだけ動かす。なくなった枝の葉は大きさを0にする
    let leaves=null;
    if(P.leaves && pack && !leavesVeiled()){
      leaves=pack.m.slice();
      for(let j=0;j<pack.count;j++){
        let i=pack.node[j];
        while(i>=(tree.liveNodeCount ?? tree.n)) i=tree.par[i];   // 古木の表現で足した小枝は、元の枝に合わせる
        const h=tree.home ? tree.home[i] : i, o=j*16;
        if(M.gone?.[h]) leaves.fill(0,o,o+12);
        else { leaves[o+12]+=M.px[h]-C.px[h]; leaves[o+13]+=M.py[h]-C.py[h]; leaves[o+14]+=M.pz[h]-C.pz[h]; }
      }
    }
    treePreview.live({matrices:m.subarray(0,k*16+roots.length),count:k+roots.length/16,top:live.top,radius:live.radius,leaves,base:live.base});
    redraw(M);
  }

  /* ---------- パネル ---------- */
  const tabs=K.el('div',{className:'tools',role:'group'}); tabs.setAttribute('aria-label','道具');
  const tab={};
  for(const id of Object.keys(LABEL)){
    tab[id]=K.el('button',{type:'button',textContent:LABEL[id],onclick:()=>use(id)});
    tabs.append(tab[id]);
  }
  const hint=K.el('p',{className:'hint'}), pane={};
  pane.branch=K.el('div',{className:'tool'}); pane.crown=K.el('div',{className:'tool'}); pane.root=rootEditUI;
  shapeUI.append(tabs,hint,pane.branch,pane.crown,pane.root);
  const state={length:100,thick:100,wide:100,high:0,leaf:100}, carry={value:true}, ease={value:true};
  // スライダーは、動かしている間も形を見せる。離したときに1手として残す
  function live_(parent,key,label,min,max,write,step=5,normal=100){
    let from=null;
    const put=x=>{ from??=[P.limbEdits,P.crownEdits]; [P.limbEdits,P.crownEdits]=from; write(x); };
    return K.slider(parent,state,key,{min,max,step,label,def:()=>normal,
      onDrag:x=>{ if(x===null){ if(from) treePreview.end(false); from=null; return; } if(live){ put(x); preview(); } },
      onChange:x=>{ put(x); from=null; commit(); }});
  }
  // 幹・枝
  const STAGES={trunk:'幹',limbs:'主枝',twigs:'その先の枝'}, stageTabs=K.el('div',{className:'tools small',role:'group'}), stageTab={};
  stageTabs.setAttribute('aria-label','表示する枝');
  for(const id of Object.keys(STAGES)){
    stageTab[id]=K.el('button',{type:'button',textContent:STAGES[id],onclick:()=>stage(id)});
    stageTabs.append(stageTab[id]);
  }
  function stage(id){
    if(drag) stopDrag(false);
    look.stage=id;
    if(id==='trunk') limb=null;
    // 主枝の段階に戻ったら、選んでいた枝の元の主枝を選ぶ
    if(id==='limbs') for(let l=limbNow();l && l.parent!==null;) l=limbs().find(x=>x.id===(limb=l.parent));
    hover=null; sync();
  }
  const branchName=K.el('p',{className:'target'}); pane.branch.append(stageTabs);
  K.toggle(pane.branch,look,'bare',{label:'葉を隠して編集',onChange:()=>veil()});
  pane.branch.append(branchName,$('tcpanel'));
  const limbBox=K.el('div'); pane.branch.append(limbBox);
  const eachLimb=f=>putLimb(f({...(limbEdit(limb) || blank(limb))}));
  const ctls=[live_(limbBox,'length','長さ（%）',40,180,x=>eachLimb(e=>({...e,length:x/100}))),
    live_(limbBox,'thick','太さ（%）',40,250,x=>eachLimb(e=>({...e,thick:x/100})))];
  K.toggle(limbBox,carry,'value',{label:'点より先も一緒に動かす'});
  const cutTip=K.button(limbBox,'選んだ点から先を切る',()=>{ eachLimb(e=>({...e,cut:LIMB_AT[point]})); commit('枝を切りました。「切った枝を戻す」か ↶ で戻せます'); });
  const cutAll=K.button(limbBox,'枝ごと切る',()=>{ eachLimb(e=>({...e,cut:0})); commit('枝を付け根から切りました。「切った枝を戻す」か ↶ で戻せます'); });
  const uncut=K.button(limbBox,'切った枝を戻す',()=>{ eachLimb(e=>({...e,cut:null})); commit(); });
  K.breakRow(limbBox);
  const limbReset=K.button(limbBox,'この枝を元の形に戻す',()=>{ P.limbEdits=P.limbEdits.filter(e=>!(e.seed===P.seed && e.id===limb)); commit(); });
  // 樹冠
  const crownName=K.el('p',{className:'target'}); pane.crown.append(crownName);
  const loopBox=K.el('div'); pane.crown.append(loopBox);
  const inLoop=(j,m)=>loop.kind==='ring' ? j===loop.at : m===loop.at;
  const meanSwell=e=>{ const a=e.swell.flatMap((r,j)=>r.filter((_,m)=>inLoop(j,m))); return a.reduce((s,x)=>s+x,0)/a.length; };
  ctls.push(live_(loopBox,'wide','張り出し（%）',SWELL[0]*100,SWELL[1]*100,x=>{ const e=crownOf(loop.key); putCrown(swell(e,x/100/meanSwell(e),nearLoop(loop))); }));
  const highCtl=live_(loopBox,'high','高さ（%）',-40,40,x=>{ const e=crownOf(loop.key), add=x/100-e.rise[loop.at+1]; putCrown(lift(e,j=>add*soft(Math.abs(j-1-loop.at)))); },1,0); ctls.push(highCtl);
  const loopReset=K.button(loopBox,'この線を元に戻す',()=>{
    const e=crownOf(loop.key); e.swell=e.swell.map((r,j)=>r.map((x,m)=>inLoop(j,m) ? 1 : x));
    putCrown(loop.kind==='ring' ? lift(e,j=>j-1===loop.at ? -e.rise[j] : 0) : e); commit();
  });
  K.toggle(pane.crown,ease,'value',{label:'隣の線も少し付いてくる'});
  const leafCtl=live_(pane.crown,'leaf','葉の量（%）',0,200,x=>{ const s=shellOn(); if(s) putCrown({...crownOf(s.key),leaf:x/100}); }); ctls.push(leafCtl);
  const allReset=K.button(pane.crown,'樹冠の形をすべて戻す',()=>{ P.crownEdits=P.crownEdits.filter(e=>e.seed!==P.seed); commit(); });
  addEventListener('keydown',e=>{
    if(!open_ || drag || e.key!=='Escape' || e.target.closest?.('input,select,textarea,[role=alertdialog]')) return;
    if(tool==='crown') choose(null); else if(tool==='branch' && limb!==null){ limb=limbNow()?.parent ?? null; sync(); }
  });
  function panel(){
    for(const id of Object.keys(LABEL)){ tab[id].setAttribute('aria-pressed',String(tool===id)); pane[id].hidden=tool!==id; }
    for(const id of Object.keys(STAGES)) stageTab[id].setAttribute('aria-pressed',String(look.stage===id));
    hint.textContent=tool==='root' && !P.roots ? '根を表示していません。「根」のページで表示すると、主根を直せます。' : HINT[tool==='branch' ? look.stage : tool];
    const l=limb===null ? null : limbNow(), e=l && limbEdit(l.id);
    branchName.textContent=!live ? '木を作っています…' : l ? '選択中：'+(l.parent===null ? '主枝' : '枝')+'（高さ '+live.B.py[l.nodes[0]].toFixed(1)+' m・長さ '+(l.length*(e?.length??1)).toFixed(1)+' m）' :
      look.stage==='trunk' ? '選択中：幹' : '枝を選んでください';
    limbBox.hidden=!l; $('tcpanel').hidden=look.stage!=='trunk';
    if(l){
      state.length=Math.round((e?.length??1)*100); state.thick=Math.round((e?.thick??1)*100);
      const cut=e?.cut!=null;
      uncut.show(cut); cutTip.show(!cut); cutAll.show(!cut); limbReset.show(!!e);
      cutTip.el.disabled=point===LIMB_AT.length-1;
    }
    const s=shellOn(), many=shells().length, c=s && (crownEdit(s.key) || crownBlank(P.seed,s.key));
    crownName.textContent=!live ? '木を作っています…' : (many>1 ? (s.key ? '離れた枝の葉' : '本体の樹冠')+'：' : '')+
      (!loop ? '線を選んでください' : loop.kind==='ring' ? '横の線（下から '+(loop.at+1)+' 本目）' : '縦の線');
    loopBox.hidden=!loop;
    if(c){
      if(loop){
        state.wide=Math.round(meanSwell(c)*100); state.high=Math.round(c.rise[loop.at+1]*100);
        highCtl.show(loop.kind==='ring');
        loopReset.show(c.swell.some((r,j)=>r.some((x,m)=>inLoop(j,m) && x!==1)) || (loop.kind==='ring' && c.rise[loop.at+1]!==0));
      }
      state.leaf=Math.round(c.leaf*100);
      leafCtl.name((P.species==='サクラ' && P.blossom ? '花の量' : '葉の量')+'（%）');
    }
    allReset.show(P.crownEdits.some(e=>e.seed===P.seed));
    for(const c of ctls) c.update();
  }

  /* ---------- 開く・閉じる ---------- */
  // 幹・枝を直す間、葉を隠す（表示だけ。130 の leavesVeiled）
  function veil(){ const on=open_ && tool==='branch' && look.bare; if(on!==leavesVeiled()) veilLeaves(on); }
  function sync(){
    if(!open_) return;
    if(limb!==null && live && !limbNow()) limb=null;   // 樹齢などを変えて、選んでいた枝がなくなった
    if(loop && live && !shells().some(s=>s.key===loop.key)) loop=null;
    if(tool==='branch' && look.stage==='trunk' && live) TC.open(); else TC.close();
    if(tool==='root') rootEditor.open(live); else rootEditor.close();
    group.visible=tool!=='root';
    veil(); redraw(); panel();
  }
  function use(id){
    if(drag) stopDrag(false);
    tool=id; hover=null; tap=null;
    sync();
  }
  function open(){
    if(playback){ stopGrowth(); schedule(false); }
    open_=true; use(tool);
  }
  function close(){
    if(drag) stopDrag(false);
    open_=false; hover=null; tap=null; group.visible=false; canvas.style.cursor='';
    TC.close(); rootEditor.close(); veil();
  }
  // 樹種・樹齢・シードが変わるとき。選択を外し、新しい骨格ができるまで表示を消す
  function reset(){
    if(drag) stopDrag(false);
    limb=null; loop=null; live=null; hover=null;
    TC.close();
    if(open_) sync(); else rootEditor.close();
  }
  // 戻す・やり直すのあと
  function synced(){ TC.synced(); sync(); }
  function leave(){ if(open_) UI.setMode('generate'); }
  panel();
  return { grown, open, close, use, stage, reset, synced, leave,
    // 試作版や検査から、見せたい枝・線を選んだ状態にする
    select(id){ choose(id); },
    get limbs(){ return limbs(); }, get shown(){ return limbsShown(); }, get shells(){ return shells(); }, get handles(){ return handles; }, get paths(){ return paths; },
    get base(){ return live?.B; }, get dragging(){ return !!drag || TC.dragging || rootEditor.dragging; } };
})();
