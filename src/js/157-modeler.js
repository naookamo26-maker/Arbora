/* ---------- 造形：画面でつかんで形を直す ----------
   「造形」モードの本体。幹・枝（パス）、樹冠（塊）、根の3つの道具を、同じ操作にそろえる。
   押して選び、丸い点をドラッグして動かす。点のない所のドラッグは視点の回転のまま。
   幹のパスは 155、主根は 156 が受け持ち、ここでは開く・閉じるだけを決める。主枝と塊の計算は 042。
   ドラッグ中は、編集前の骨格（shapeBase）に編集を掛け直した枝と、同じだけ動かした葉を簡易表示で見せる。
   離すと本番の生成が始まる。 */
const modeler=(()=>{
  const LABEL={branch:'幹・枝',crown:'樹冠',root:'根'};
  const HINT={
    branch:'枝を押して選び、点をドラッグして曲げます。選んだものが橙色になります。',
    crown:'葉のまとまりを球で表しています。中心の点をドラッグすると、支える枝も付いてきます。右の黄色い点で大きさが変わります。',
    root:''   // 156 のパネルに説明がある
  };
  const COLOR={idle:0xe9f4ff,hover:0xffe08a,on:0xff9a2e,cut:0xff5a5a,clump:0x5cb8ff,off:0xff7a7a,added:0xa8f0b0,size:0xffe08a};
  const NEAR=matchMedia('(any-pointer:coarse)').matches ? 26 : 18;
  let open_=false, tool='branch', live=null, drag=null, tap=null, hover=null, limb=null, point=3;
  const picked=new Set();

  /* ---------- 今の骨格 ---------- */
  // 生成の途中でも、骨格ができた時点で新しい木を編集できるようにする（130 の rebuild から呼ぶ）
  function grown(tree,{matrices,count,wood,top,radius,pack}){
    if(drag) stopDrag(false);
    live={ B:tree.shapeBase, tree, pack, top, radius, roots:matrices.slice(wood*16,count*16), Q:shapeMove(tree.shapeBase,P) };
    if(open_) sync();
  }
  // 完成した木に入れ替わったとき。主根の編集は、完成した木の根を使う
  function built(){ if(open_ && tool==='root') rootEditor.open(); }
  const now=()=>live && (shapeMove(live.B,P) || live.B);
  const limbs=()=>live ? mainLimbs(live.B) : [];
  const limbNow=()=>limbs().find(l=>l.id===limb);
  const blank=id=>({seed:P.seed,id,bend:LIMB_AT.map(()=>[0,0,0]),length:1,thick:1,cut:null});
  const limbEdit=id=>P.limbEdits.find(e=>e.seed===P.seed && e.id===id);
  const plain=e=>e.length===1 && e.thick===1 && e.cut===null && e.bend.every(v=>v.every(x=>!x));
  // 編集は毎回新しい配列に入れ替える（履歴は文字列なので、途中の値が混ざらないように）
  function putLimb(e){
    const rest=P.limbEdits.filter(x=>!(x.seed===P.seed && x.id===e.id));
    P.limbEdits=plain(e) ? rest : [...rest,e];
  }
  const crownEdit=()=>P.clumpEdits.find(e=>e.seed===P.seed);
  let auto=null;   // まだ編集していない木の塊の並び
  function clumps(){
    const e=crownEdit();
    if(e) return e.clumps;
    if(!live) return [];
    if(auto?.B!==live.B || auto.grain!==grain.value) auto={B:live.B,grain:grain.value,list:clumpLayout(live.B,grain.value)};
    return auto.list;
  }
  function putClumps(list){
    const rest=P.clumpEdits.filter(e=>e.seed!==P.seed);
    P.clumpEdits=list.some(clumpTouched) ? [...rest,{seed:P.seed,grain:grain.value,clumps:list}] : rest;
  }
  const changeClumps=f=>putClumps(clumps().map((q,k)=>picked.has(k) ? f({...q,move:q.move.slice()},k) : q));
  function commit(text){ editHistory.say(text || ''); schedule(false); sync(); }

  /* ---------- 画面の中の表示 ---------- */
  const group=new THREE.Group(); group.visible=false; scene.add(group);
  const tubeMat=new THREE.MeshBasicMaterial({transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
  const tubeGeo=new THREE.CylinderGeometry(1,1,1,8,1,true).translate(0,.5,0);
  let tubes=null;
  const balls=makeClumpView(); group.add(balls.mesh);
  const dots=new THREE.Points(new THREE.BufferGeometry(),new THREE.PointsMaterial({
    size:18,map:TC.dot,alphaTest:.5,sizeAttenuation:false,vertexColors:true,depthTest:false,transparent:true,toneMapped:false}));
  dots.renderOrder=999; dots.frustumCulled=false; group.add(dots);
  let handles=[], paths=[], shown=[];
  const color=new THREE.Color();
  // paths：{ id（幹は 'trunk'）, pts:[[x,y,z]…], color, strong（選択中は太く） }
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
    for(const p of paths){
      color.set(p.color);
      for(let i=1;i<p.pts.length;i++){
        const a=p.pts[i-1], b=p.pts[i], d=[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
        if(d[0]**2+d[1]**2+d[2]**2<1e-10) continue;
        segmentMatrix(tubes.instanceMatrix.array,k,...a,...d,p.strong ? 1.9*thin : thin);
        tubes.setColorAt(k++,color);
      }
    }
    tubes.count=k; tubes.visible=k>0;
    tubes.instanceMatrix.needsUpdate=tubes.instanceColor.needsUpdate=true;
  }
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
  function redraw(M=now()){
    handles=[]; paths=[]; shown=[];
    if(M && tool==='branch'){
      const B=live.B;
      if(limb!==null){
        const pts=[];
        for(let i=0,s=0;i>=0 && s<=B.axisLength;i=B.cont[i]){
          const c=B.cont[i];
          pts.push(spot(M,i));
          if(c>=0) s+=Math.hypot(B.px[c]-B.px[i],B.py[c]-B.py[i],B.pz[c]-B.pz[i]);
        }
        paths.push({id:'trunk',pts,color:hover==='trunk' ? COLOR.hover : COLOR.idle});
      }
      for(const l of limbs()){
        const e=limbEdit(l.id), on=l.id===limb;
        // 根元の枝を切って、枝ごとなくなっているもの
        if(M.gone?.[l.nodes[0]] && !on) continue;
        const keep=e?.cut ?? 1, all=l.nodes.map(i=>spot(M,i)), end=l.at.filter(t=>t<=keep+1e-6).length;
        if(end>1) paths.push({id:l.id,pts:all.slice(0,end),strong:on,color:on ? COLOR.on : hover===l.id ? COLOR.hover : COLOR.idle});
        if(end<all.length) paths.push({id:l.id,pts:all.slice(Math.max(0,end-1)),strong:on,color:COLOR.cut});
        if(on) LIMB_AT.forEach((t,k)=>handles.push({kind:'limb',k,at:along(l,M,t),color:k===point ? 0xffffff : COLOR.on}));
      }
    }
    if(M && tool==='crown'){
      const list=clumps();
      shown=clumpBalls(live.B,list,M);
      balls.set(shown,k=>picked.has(k) ? COLOR.on : list[k].off ? COLOR.off : hover===k ? COLOR.hover : list[k].copy!=null ? COLOR.added : COLOR.clump);
      shown.forEach((b,k)=>{ if(b) handles.push({kind:'clump',k,at:b.center,color:picked.has(k) ? COLOR.on : list[k].off ? COLOR.off : COLOR.idle}); });
      if(picked.size===1){
        const k=[...picked][0], b=shown[k];
        if(b && !list[k].off) handles.push({kind:'size',k,at:rim(b),color:COLOR.size});
      }
    }
    balls.mesh.visible=tool==='crown' && !!M;
    drawPaths(); drawDots(); invalidate();
  }
  // 大きさのつまみ：画面で見て右の縁
  const right=new THREE.Vector3();
  function rim(b){
    right.setFromMatrixColumn(camera.matrixWorld,0);
    const r=1/Math.hypot(...b.radius.map((x,c)=>right.getComponent(c)/x));
    return b.center.map((x,c)=>x+right.getComponent(c)*r);
  }
  // 視点が動いたら、大きさのつまみを縁へ付け直す
  controls.addEventListener('change',()=>{
    const h=open_ && !drag && handles.find(h=>h.kind==='size');
    if(h){ h.at=rim(shown[h.k]); drawDots(); }
  });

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
      // 選んでいる物の点を少し優先する
      const d=Math.hypot(s[0]-e.clientX,s[1]-e.clientY)*(h.kind==='size' || picked.has(h.k) || h.kind==='limb' ? .8 : 1);
      if(d<near){ near=d; best=h; }
    }
    return best;
  }
  function thingAt(e){
    if(tool==='branch'){
      const r=canvas.getBoundingClientRect(); let best=null, near=NEAR*.8;
      for(const p of paths){
        let a=null;
        for(const q of p.pts){
          const b=screen(q,r);
          if(a && b){
            const dx=b[0]-a[0], dy=b[1]-a[1], u=THREE.MathUtils.clamp(((e.clientX-a[0])*dx+(e.clientY-a[1])*dy)/((dx*dx+dy*dy)||1),0,1);
            const d=Math.hypot(a[0]+dx*u-e.clientX,a[1]+dy*u-e.clientY);
            if(d<near){ near=d; best=p.id; }
          }
          a=b;
        }
      }
      return best;
    }
    if(tool==='crown'){
      aim(e); let best=null, near=Infinity;
      shown.forEach((b,k)=>{
        if(!b) return;
        const o=ray.ray.origin.toArray().map((x,c)=>(x-b.center[c])/b.radius[c]), d=ray.ray.direction.toArray().map((x,c)=>x/b.radius[c]);
        const A=d[0]**2+d[1]**2+d[2]**2, h=o[0]*d[0]+o[1]*d[1]+o[2]*d[2], C=o[0]**2+o[1]**2+o[2]**2-1, D=h*h-A*C;
        if(D<0) return;
        const t=(-h-Math.sqrt(D))/A;
        if(t>0 && t<near){ near=t; best=k; }
      });
      return best;
    }
    return null;
  }
  function choose(what,add){
    if(tool==='branch'){
      if(what===null) return;
      limb=what==='trunk' ? null : what; point=3;
    } else if(tool==='crown'){
      if(what===null){ if(!add) picked.clear(); }
      else if(add){ if(!picked.delete(what)) picked.add(what); }
      else { picked.clear(); picked.add(what); }
    }
    hover=null; sync();
  }

  /* ---------- つかんで動かす ---------- */
  const many={value:false};
  canvas.addEventListener('pointerdown',e=>{
    if(!open_ || tool==='root' || !live || playback) return;
    if(drag){ e.stopImmediatePropagation(); return; }
    if(e.button!==0){ tap=null; return; }
    const h=handleAt(e);
    if(!h){ tap=tap ? null : {id:e.pointerId,x:e.clientX,y:e.clientY}; return; }   // 2本目の指が触れたら選択ではない
    e.stopImmediatePropagation(); e.preventDefault(); tap=null;
    const add=e.shiftKey || many.value;
    if(h.kind==='clump' && !picked.has(h.k)){ if(!add) picked.clear(); picked.add(h.k); }
    else if(h.kind==='clump' && add) drag={drop:h.k};
    if(h.kind==='limb') point=h.k;
    const at=new THREE.Vector3(...h.at), plane=new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()),at);
    aim(e);
    if(!ray.ray.intersectPlane(plane,hit)){ drag=null; return; }
    drag={...drag,h,plane,id:e.pointerId,x:e.clientX,y:e.clientY,start:hit.clone(),moved:false,limbs:P.limbEdits,crown:P.clumpEdits,list:clumps(),
      edit:h.kind==='limb' ? limbEdit(limb) || blank(limb) : null, ball:shown[h.k]};
    controls.enabled=false; canvas.setPointerCapture(e.pointerId); canvas.style.cursor='grabbing';
    sync();
  },true);
  let frame_=0;
  canvas.addEventListener('pointermove',e=>{
    if(!open_ || tool==='root' || !live) return;
    if(!drag){
      if(e.pointerType==='touch' || e.buttons) return;
      const h=handleAt(e), next=h ? (h.kind==='limb' ? null : h.k) : thingAt(e);
      canvas.style.cursor=h ? 'grab' : next!==null ? 'pointer' : '';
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
  function move(){
    const {h,start,to}=drag, d=to.clone().sub(start).toArray(), top=live.B.top, fix=(x,most)=>+THREE.MathUtils.clamp(x,-most,most).toFixed(4);
    if(h.kind==='limb'){
      const l=limbNow(); if(!l) return;
      const bend=drag.edit.bend.map((q,k)=>{
        // 手前の点は付け根へ向かって少しずつ弱く、先の点は一緒に動かす
        const w=k<h.k ? (LIMB_AT[k]/LIMB_AT[h.k])**1.5 : k===h.k || carry.value ? 1 : 0;
        return q.map((x,c)=>fix(x+d[c]*w/l.length,3));
      });
      putLimb({...drag.edit,bend});
    } else if(h.kind==='clump'){
      putClumps(drag.list.map((q,k)=>picked.has(k) ? {...q,move:q.move.map((x,c)=>fix(x+d[c]/top,5))} : q));
    } else {
      const c=new THREE.Vector3(...drag.ball.center), ratio=to.distanceTo(c)/Math.max(.05,start.distanceTo(c));
      putClumps(drag.list.map((q,k)=>k===h.k ? {...q,size:+THREE.MathUtils.clamp(q.size*ratio,.4,2).toFixed(2)} : q));
    }
    preview(); panel();
  }
  function stopDrag(keep){
    const d=drag; drag=null; cancelAnimationFrame(frame_); frame_=0;
    controls.enabled=true; canvas.style.cursor='';
    if(d && canvas.hasPointerCapture(d.id)) canvas.releasePointerCapture(d.id);
    if(!d || (d.moved && keep)) return d;
    P.limbEdits=d.limbs; P.clumpEdits=d.crown;
    if(d.moved) treePreview.end(false);
    return d;
  }
  function finish(e){
    if(tap && e.pointerId===tap.id){
      const t=tap; tap=null;
      if(open_ && e.type==='pointerup' && Math.hypot(e.clientX-t.x,e.clientY-t.y)<5) choose(thingAt(e),e.shiftKey || many.value);
    }
    if(!drag || e.pointerId!==drag.id) return;
    if(e.type==='pointerup' && drag.to) move();
    const d=stopDrag(e.type==='pointerup');
    if(!d.moved && d.drop!==undefined) picked.delete(d.drop);
    if(d.moved && e.type==='pointerup') commit(); else sync();
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type,finish,true);

  /* ---------- 動かしている間の簡易表示 ---------- */
  function preview(){
    const {B,tree,pack,roots}=live, M=now(), C=live.Q || B;
    let extra=0;
    for(const c of M.copies||[]) extra+=c.nodes.length;
    const m=new Float32Array((B.n+extra)*16+roots.length); let k=0;
    const put=(a,b,r)=>{ const d=[b[0]-a[0],b[1]-a[1],b[2]-a[2]]; if(d[0]**2+d[1]**2+d[2]**2>1e-10) segmentMatrix(m,k++,...a,...d,Math.max(r,.003)); };
    for(let i=1;i<B.n;i++){
      if(M.gone?.[i]) continue;
      const q=B.par[i], dx=M.px[i]-M.px[q], dy=M.py[i]-M.py[q], dz=M.pz[i]-M.pz[q];
      if(dx*dx+dy*dy+dz*dz>1e-10) segmentMatrix(m,k++,M.px[q],M.py[q],M.pz[q],dx,dy,dz,Math.max(M.rad[i],.003));
    }
    for(const c of M.copies||[]) for(const s of c.nodes){
      const o=s.up<0 ? null : c.nodes[s.up];
      put(o ? [o.x,o.y,o.z] : [M.px[c.at],M.py[c.at],M.pz[c.at]],[s.x,s.y,s.z],s.r);
    }
    m.set(roots,k*16);
    // 葉は、付いている節と同じだけ動かす。なくなった枝の葉は大きさを0にする
    let leaves=null;
    if(P.leaves && pack){
      leaves=pack.m.slice();
      const was=clumps0(), next=crownEdit()?.clumps || [];
      for(let j=0;j<pack.count;j++){
        let i=pack.node[j];
        while(i>=(tree.liveNodeCount ?? tree.n)) i=tree.par[i];   // 古木の表現で足した小枝は、元の枝に合わせる
        const h=tree.home ? tree.home[i] : i, o=j*16;
        if(h<-1){
          const a=was[-2-h], b=next[-2-h];
          if(!a || !b || b.off){ leaves.fill(0,o,o+12); continue; }
          for(let c=0;c<3;c++) leaves[o+12+c]+=(b.move[c]-a.move[c])*B.top;
        } else if(M.gone?.[h]) leaves.fill(0,o,o+12);
        else { leaves[o+12]+=M.px[h]-C.px[h]; leaves[o+13]+=M.py[h]-C.py[h]; leaves[o+14]+=M.pz[h]-C.pz[h]; }
      }
    }
    treePreview.live({matrices:m.subarray(0,k*16+roots.length),count:k+roots.length/16,top:live.top,radius:live.radius,leaves});
    redraw(M);
  }
  // 今の葉を作ったときの塊（写した塊の葉がどれだけ動いたかを知るため）
  let made=[];
  const clumps0=()=>made;

  /* ---------- パネル ---------- */
  const tabs=K.el('div',{className:'tools',role:'group'}); tabs.setAttribute('aria-label','道具');
  const tab={};
  for(const id of Object.keys(LABEL)){
    tab[id]=K.el('button',{type:'button',textContent:LABEL[id],onclick:()=>use(id)});
    tabs.append(tab[id]);
  }
  const hint=K.el('p',{className:'hint'}), pane={};
  shapeUI.append(tabs,hint);
  pane.branch=K.el('div',{className:'tool'}); pane.crown=K.el('div',{className:'tool'}); pane.root=rootEditUI;
  shapeUI.append(pane.branch,pane.crown,pane.root);
  const state={length:100,thick:100,size:100,leaf:100}, carry={value:true}, grain={value:1};
  // スライダーは、動かしている間も形を見せる。離したときに1手として残す
  function live_(parent,key,label,min,max,write){
    let from=null;
    const put=x=>{ from??=[P.limbEdits,P.clumpEdits]; [P.limbEdits,P.clumpEdits]=from; write(x); };
    return K.slider(parent,state,key,{min,max,step:5,label,def:()=>100,
      onDrag:x=>{ if(x===null){ if(from) treePreview.end(false); from=null; return; } if(live){ put(x); preview(); } },
      onChange:x=>{ put(x); from=null; commit(); }});
  }
  // 幹・枝
  const branchName=K.el('p',{className:'target'}); pane.branch.append(branchName,$('tcpanel'));
  const limbBox=K.el('div'); pane.branch.append(limbBox);
  const eachLimb=f=>putLimb(f({...(limbEdit(limb) || blank(limb))}));
  const ctls=[live_(limbBox,'length','長さ（%）',40,180,x=>eachLimb(e=>({...e,length:x/100}))),
    live_(limbBox,'thick','太さ（%）',40,250,x=>eachLimb(e=>({...e,thick:x/100})))];
  K.toggle(limbBox,carry,'value',{label:'点より先も一緒に動かす'});
  const cutTip=K.button(limbBox,'選んだ点から先を切る',()=>{ eachLimb(e=>({...e,cut:LIMB_AT[point]})); commit('枝を切りました。「枝を戻す」か ↶ で戻せます'); });
  const cutAll=K.button(limbBox,'枝ごと切る',()=>{ eachLimb(e=>({...e,cut:0})); commit('枝を付け根から切りました。「枝を戻す」か ↶ で戻せます'); });
  const uncut=K.button(limbBox,'切った枝を戻す',()=>{ eachLimb(e=>({...e,cut:null})); commit(); });
  K.breakRow(limbBox);
  const limbReset=K.button(limbBox,'この枝を元の形に戻す',()=>{ P.limbEdits=P.limbEdits.filter(e=>!(e.seed===P.seed && e.id===limb)); commit(); });
  K.button(limbBox,'幹を選ぶ',()=>choose('trunk'));
  // 樹冠
  const crownName=K.el('p',{className:'target'}); pane.crown.append(crownName);
  const ballBox=K.el('div'); pane.crown.append(ballBox);
  ctls.push(live_(ballBox,'size','大きさ（%）',40,200,x=>changeClumps(q=>({...q,size:x/100}))));
  const leafCtl=live_(ballBox,'leaf','葉の量（%）',0,200,x=>changeClumps(q=>({...q,leaf:x/100}))); ctls.push(leafCtl);
  K.button(ballBox,'写して足す',()=>{
    const list=clumps().slice(), k=[...picked][0], q=list[k], b=shown[k], top=live.B.top;
    if(!b) return;
    if(list.length>=64) return K.tell('塊は64個までです。');
    // 幹からの距離を保って横へ回した所のうち、ほかの塊からいちばん離れた所へ置く。そこからドラッグで動かせる
    const [x,y,z]=b.center, r=Math.max(.12*top,Math.hypot(x,z)), from=Math.atan2(z,x), turn=Math.min(1.2,1.2*Math.max(b.radius[0],b.radius[2])/r);
    let best=null, room=-1;
    for(const side of [-2,-1.5,-1,1,1.5,2]) for(const up of [-.5,0,.5]){
      const a=from+side*turn, at=[r*Math.cos(a),Math.max(.15*top,y+up*b.radius[1]),r*Math.sin(a)];
      const gap=Math.min(...shown.filter(Boolean).map(o=>Math.hypot(...at.map((v,c)=>v-o.center[c]))));
      if(gap>room){ room=gap; best=at; }
    }
    list.push({c:best.map(a=>+(a/top).toFixed(4)),move:[0,0,0],size:Math.min(1.2,q.size),leaf:q.leaf,copy:q.copy ?? k});
    putClumps(list); picked.clear(); picked.add(list.length-1);
    commit('塊を足しました。点をドラッグして置き場所を決めてください');
  });
  const removeBtn=K.button(ballBox,'消す',()=>remove());
  const restoreBtn=K.button(ballBox,'消した塊を戻す',()=>{ changeClumps(({off,...q})=>q); commit(); });
  K.button(ballBox,'元の形に戻す',()=>{ changeClumps(q=>q.copy!=null ? q : {c:q.c,move:[0,0,0],size:1,leaf:1}); commit(); });
  K.toggle(pane.crown,many,'value',{label:'続けて押してまとめて選ぶ'});
  const grainCtl=K.select(pane.crown,grain,'value',{label:'塊の細かさ',options:{'大きく':0,'標準':1,'細かく':2},onChange:async next=>{
    const e=crownEdit();
    if(e && e.grain!==next){
      grain.value=e.grain; grainCtl.update();
      if(!await K.ask('塊の細かさを変えると、このシードの塊の編集は消えます。変えますか？',{ok:'変える',danger:true})) return;
      P.clumpEdits=P.clumpEdits.filter(x=>x!==e); grain.value=next; grainCtl.update(); picked.clear(); commit(); return;
    }
    picked.clear(); sync();
  }});
  const allReset=K.button(pane.crown,'樹冠の編集をすべて戻す',()=>{ picked.clear(); P.clumpEdits=P.clumpEdits.filter(e=>e.seed!==P.seed); commit(); });
  // 消す。写して足した塊は並びから外し、ほかの塊の写し元の番号は変わらない（写した塊は必ず後ろにある）
  function remove(){
    if(!picked.size) return;
    putClumps(clumps().flatMap((q,k)=>!picked.has(k) ? [q] : q.copy!=null ? [] : [{...q,off:true}]));
    picked.clear(); commit('塊を消しました。赤い球を選ぶか ↶ で戻せます');
  }
  addEventListener('keydown',e=>{
    if(!open_ || drag || e.target.closest?.('input,select,textarea,[role=alertdialog]')) return;
    if((e.key==='Delete' || e.key==='Backspace') && tool==='crown' && picked.size){ e.preventDefault(); remove(); }
    if(e.key==='Escape'){ if(tool==='crown') choose(null); else if(tool==='branch' && limb!==null) choose('trunk'); }
  });
  function panel(){
    for(const id of Object.keys(LABEL)){ tab[id].setAttribute('aria-pressed',String(tool===id)); pane[id].hidden=tool!==id; }
    hint.textContent=tool==='root' && !P.roots ? '根を表示していません。「根」のページで表示すると、主根を直せます。' : HINT[tool];
    hint.hidden=!hint.textContent;
    const l=limb===null ? null : limbNow(), e=l && limbEdit(l.id);
    branchName.textContent=!live ? '木を作っています…' : l ? '選択中：主枝（高さ '+live.B.py[l.nodes[0]].toFixed(1)+' m・長さ '+(l.length*(e?.length??1)).toFixed(1)+' m）' : '選択中：幹';
    limbBox.hidden=!l;
    if(l){
      state.length=Math.round((e?.length??1)*100); state.thick=Math.round((e?.thick??1)*100);
      const cut=e?.cut!=null;
      uncut.show(cut); cutTip.show(!cut); cutAll.show(!cut); limbReset.show(!!e);
      cutTip.el.disabled=point===LIMB_AT.length-1;
    }
    const list=clumps(), ks=[...picked].filter(k=>list[k]);
    crownName.textContent=!live ? '木を作っています…' : ks.length ? '選択中：'+ks.length+' 個の塊' : '塊を押して選んでください（'+list.length+' 個）';
    ballBox.hidden=!ks.length;
    if(ks.length){
      const q=list[ks[0]], gone=ks.every(k=>list[k].off);
      state.size=Math.round(q.size*100); state.leaf=Math.round(q.leaf*100);
      leafCtl.name(P.species==='サクラ' && P.blossom ? '花の量（%）' : '葉の量（%）');
      restoreBtn.show(gone); removeBtn.show(!gone);
    }
    allReset.show(!!crownEdit());
    for(const c of ctls) c.update();
  }

  /* ---------- 開く・閉じる ---------- */
  function sync(){
    if(!open_) return;
    const e=crownEdit(); if(e && grain.value!==e.grain){ grain.value=e.grain; grainCtl.update(); }
    const list=clumps();
    for(const k of [...picked]) if(!list[k]) picked.delete(k);
    if(limb!==null && live && !limbNow()) limb=null;   // 樹齢などを変えて、選んでいた枝がなくなった
    if(tool==='branch' && limb===null && live) TC.open(); else TC.close();
    if(tool!=='root') rootEditor.close();
    group.visible=tool!=='root';
    redraw(); panel();
  }
  function use(id){
    if(drag) stopDrag(false);
    tool=id; hover=null; tap=null;
    if(!open_) return;
    sync();
    if(id==='root' && !busyBuilding()) rootEditor.open();
  }
  // 作りかけの木があるうちは、前の木の根を編集しない
  const busyBuilding=()=>!live || live.tree!==tree;
  function open(){
    if(playback){ stopGrowth(); schedule(false); }
    open_=true; use(tool);
  }
  function close(){
    if(drag) stopDrag(false);
    open_=false; hover=null; tap=null; group.visible=false; canvas.style.cursor='';
    TC.close(); rootEditor.close();
  }
  // 樹種・樹齢・シードが変わるとき。選択を外し、新しい骨格ができるまで表示を消す
  function reset(){
    if(drag) stopDrag(false);
    limb=null; picked.clear(); live=null; hover=null;
    TC.close(); rootEditor.close();
    if(open_) sync();
  }
  // 戻す・やり直すのあと
  function synced(){ TC.synced(); sync(); }
  function leave(){ if(open_) UI.setMode('generate'); }
  panel();
  return { grown(t,g){ made=clumpEditOf(P)?.clumps || []; grown(t,g); }, built, open, close, use, reset, synced, leave,
    // 試作版や検査から、見せたい枝・塊を選んだ状態にする
    select(what){ if(tool==='crown'){ picked.clear(); for(const k of [what].flat()) picked.add(k); } else { limb=what==='trunk' ? null : what; } sync(); },
    get limbs(){ return limbs(); }, get clumps(){ return clumps(); }, get handles(){ return handles; },
    get base(){ return live?.B; }, get dragging(){ return !!drag || TC.dragging || rootEditor.dragging; } };
})();
