/* ---------- 主根を動かす ----------
   「造形」の「根」。主根の先の点を引くと向きと長さ、途中の点を引くと盛り上がりと曲がりが変わる。
   動かしている間は、手直し前の根の控え（088 の rootDraft）からやり直した根元の面を見せる。離すと本番の生成が始まる。
   編集はシードごとに持ち、シードを戻すと同じ主根の編集に戻る。開く・閉じるは 157-modeler.js が決める */
const rootEditor=(()=>{
  const panel=UIKit.el('div'), name=UIKit.el('p',{className:'target'});
  rootEditUI.append(panel); panel.append(name);
  const defaults={angle:0,length:100,bend:0,thickness:100,lift:0,burial:0}, state={...defaults};
  const LIMIT={angle:30,length:[70,170],bend:25,lift:100};
  const clamp=THREE.MathUtils.clamp;
  // live：今の骨格（157）。draft：編集を渡すと根元の面と主根を返す関数。now：いま見せている結果
  let live=null, draft=null, now=null, view=null, slot=0, handles=[], drag=null;
  const mine=e=>e.seed===P.seed && e.slot===slot;
  const selected=()=>P.rootEdits.find(mine);
  const plain=e=>Object.keys(defaults).every(k=>(e[k]??0)===defaults[k]);
  function withEdit(from,values){
    const edit={seed:P.seed,slot,...defaults,...from.find(mine),...values}, rest=from.filter(e=>!mine(e));
    if(!edit.burial) delete edit.burial;
    return plain(edit) ? rest : [...rest,edit];
  }
  function commit(){ tcShow(); schedule(false); sync(); }

  /* ---------- パネル ---------- */
  const ctls=[], actions={
    top:()=>aim(true), side:()=>aim(false),
    reset(){ if(selected()){ P.rootEdits=P.rootEdits.filter(e=>!mine(e)); show(); commit(); } }
  };
  function slider(parent,key,label,min,max,step=1){
    let from=null;
    const put=x=>{
      from??=P.rootEdits;
      if(from.length>=256 && !from.some(mine)) return;
      P.rootEdits=withEdit(from,{[key]:key==='burial' && x ? Math.max(1.5,x) : x});
    };
    ctls.push(UIKit.slider(parent,state,key,{min,max,step,label,def:()=>defaults[key],
      onDrag:x=>{ if(x===null){ if(from) treePreview.end(false); from=null; return; } if(draft){ put(x); show(true); } },
      onChange:x=>{ put(x); from=null; show(); commit(); }}));
  }
  slider(panel,'thickness','太さ（%）',70,140);
  slider(panel,'lift','地面からの盛り上がり',-LIMIT.lift,LIMIT.lift);
  const more=UIKit.el('details'); more.append(UIKit.el('summary',{textContent:'数値で調整'})); panel.append(more);
  slider(more,'angle','向き（°）',-LIMIT.angle,LIMIT.angle);
  slider(more,'length','長さ（%）',...LIMIT.length);
  slider(more,'bend','曲がり（°）',-LIMIT.bend,LIMIT.bend);
  slider(more,'burial','潜る距離（幹半径倍、0は自動）',0,7,.1);
  const note=UIKit.el('p',{className:'hint'}); panel.append(note);
  UIKit.button(panel,'上から見る',actions.top);
  UIKit.button(panel,'斜めから見る',actions.side);
  UIKit.breakRow(panel);
  const resetBtn=UIKit.button(panel,'この主根を元に戻す',actions.reset);

  /* ---------- 点と線 ---------- */
  const markers=new THREE.Group(); markers.visible=false; scene.add(markers);
  const dots=new THREE.Points(new THREE.BufferGeometry(),new THREE.PointsMaterial({
    size:18,map:TC.dot,alphaTest:.5,sizeAttenuation:false,vertexColors:true,depthTest:false,transparent:true,toneMapped:false}));
  const lines=new THREE.LineSegments(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({vertexColors:true,depthTest:false,transparent:true,toneMapped:false}));
  dots.renderOrder=999; lines.renderOrder=998; dots.frustumCulled=lines.frustumCulled=false;
  markers.add(lines,dots);
  const color=new THREE.Color(), attr=a=>new THREE.BufferAttribute(new Float32Array(a),3);
  // 主根の、土に入る手前の点と、その途中の点
  function ends(root){
    const R=live.tree.rad[0], height=rootSurface(P).height, away=root.pts.map(v=>Math.hypot(v.x,v.z)/R);
    let tip=root.handle;
    for(let i=root.handle;i<root.pts.length && away[i]<6.5;i++) if(root.pts[i].y+root.rs[i]*.6>(height?.(root.pts[i].x,root.pts[i].z)??0) || away[i]<3) tip=i;
    let mid=root.handle, first=Math.min(root.handle,Math.max(1,away.findIndex(d=>d>1.35)));
    while(mid<tip-1 && away[mid]<1+.5*away[tip]) mid++;
    // 根の背の高さ。幹の近くは根元の面、先は根の太さから求める（下げ方は 087 の rootDisplayPaths と同じ）
    const back=(v,r,d)=>d<1.9 ? reliefHeight(now.base,R,v.x,v.z) : Math.min(v.y+r,(height?.(v.x,v.z)??0)+.8*R/(1+.55*Math.max(0,d-1.65))+.16*r);
    const on=i=>root.pts[i].clone().setY(back(root.pts[i],root.rs[i],away[i])+.02);
    return { tip:on(tip), mid:on(mid), path:root.pts.slice(first,tip+1).map((_,i)=>on(i+first)) };
  }
  function draw(){
    handles=[]; const line=[], tint=[];
    for(const root of now?.mains||[]){
      const {tip,mid,path}=ends(root), on=root.id===slot;
      handles.push({id:root.id,kind:'tip',at:tip,color:on ? 0xff9a2e : 0xe9f4ff});
      if(on) handles.push({id:root.id,kind:'mid',at:mid,color:0xffe08a});
      color.set(on ? 0xff9a2e : 0xe9f4ff);
      for(let i=1;i<path.length;i++){ line.push(...path[i-1].toArray(),...path[i].toArray()); tint.push(...color.toArray(),...color.toArray()); }
    }
    for(const [m,p,c] of [[lines,line,tint],[dots,handles.flatMap(h=>h.at.toArray()),handles.flatMap(h=>color.set(h.color).toArray())]]){
      m.geometry.dispose(); m.geometry.setAttribute('position',attr(p)); m.geometry.setAttribute('color',attr(c));
    }
    invalidate();
  }
  function text(){
    const list=now?.mains||[];
    name.textContent=list.length ? '選択中：主根 '+(slot+1)+'（'+list.length+' 本のうち）' : '木を作っています…';
    note.textContent=now?.contacts?.length ? '主根どうしが重なっています：'+now.contacts.map(h=>(h.a+1)+'と'+(h.b+1)).join('、') : '';
    note.hidden=!note.textContent; resetBtn.show(!!selected());
    for(const k in defaults) state[k]=selected()?.[k] ?? defaults[k];
    ctls.forEach(c=>c.update());
  }
  function join(a,b){ const out=new Float32Array(a.length+b.length); out.set(a); out.set(b,a.length); return out; }
  // 編集を掛け直して見せる。moving のときは、根元の面を簡易表示で見せる
  function show(moving){
    if(!draft) return;
    now=draft(P.rootEdits);
    if(moving) treePreview.live({matrices:join(live.trunkMatrices,now.segments),count:(live.trunkMatrices.length+now.segments.length)/16,top:live.top,radius:live.radius,leaves:P.leaves ? live.pack?.m : null,base:now.base});
    draw(); text();
  }
  function sync(){
    if(!view) return;
    if(!now?.mains.some(r=>r.id===slot)) slot=now?.mains[0]?.id ?? 0;
    draw(); text();
  }
  function aim(top){
    if(!live) return;
    const d=Math.max(1.4,live.tree.rad[0]*14);
    controls.target.set(0,0,0);
    camera.position.set(0,top ? d : d*.45,top ? .001 : d);
    controls.update();
  }

  /* ---------- つかんで動かす ---------- */
  const ray=new THREE.Raycaster();
  function hitAt(e,plane){
    const r=canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height),camera);
    return ray.ray.intersectPlane(plane,new THREE.Vector3());
  }
  function stopDrag(){
    if(!drag) return;
    const id=drag.id;
    drag=null; controls.enabled=true;
    if(canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!view || !draft || drag || e.button!==0) return;
    const rect=canvas.getBoundingClientRect();
    let near=matchMedia('(any-pointer:coarse)').matches ? 26 : 18, pick=null;
    for(const h of handles){
      const v=h.at.clone().project(camera);
      const d=Math.hypot((v.x+1)*rect.width/2+rect.left-e.clientX,(1-v.y)*rect.height/2+rect.top-e.clientY);
      if(d<near && Math.abs(v.z)<=1){ near=d; pick=h; }
    }
    if(!pick) return;
    e.stopImmediatePropagation(); e.preventDefault(); slot=pick.id; draw(); text();
    if(P.rootEdits.length>=256 && !selected()){ UIKit.tell('根の編集の保存上限に達しました'); return; }
    // 先の点は地面に沿って、途中の点は画面に沿って動かす
    const normal=pick.kind==='tip' ? new THREE.Vector3(0,1,0) : camera.getWorldDirection(new THREE.Vector3());
    const plane=new THREE.Plane().setFromNormalAndCoplanarPoint(normal,pick.at), start=hitAt(e,plane);
    if(!start) return;
    drag={id:e.pointerId,kind:pick.kind,plane,start,at:pick.at.clone(),from:P.rootEdits,edit:{...defaults,...selected()},moved:false,x:e.clientX,y:e.clientY};
    canvas.setPointerCapture(e.pointerId); controls.enabled=false;
  },true);
  let frame=0, last=null;
  canvas.addEventListener('pointermove',e=>{
    if(!drag || drag.id!==e.pointerId) return;
    if(!drag.moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<3) return;
    const hit=hitAt(e,drag.plane); if(!hit) return;
    drag.moved=true; last=hit;
    if(!frame) frame=requestAnimationFrame(()=>{ frame=0; if(drag) move(); });
  },true);
  function move(){
    const {at,start,edit,kind,from}=drag, v=last.clone().sub(start).add(at), deg=180/Math.PI;
    const turn=Math.atan2(at.x*v.z-at.z*v.x,at.x*v.x+at.z*v.z)*deg, round=(x,m)=>clamp(Math.round(x),-m,m);
    let values;
    if(kind==='tip') values={angle:round(edit.angle+turn,LIMIT.angle),
      length:clamp(Math.round(edit.length*Math.hypot(v.x,v.z)/Math.hypot(at.x,at.z)),...LIMIT.length)};
    else {
      // 途中を横へ引くと、先の位置を保ったまま、そこだけがふくらむ
      const angle=round(edit.angle+turn,LIMIT.angle);
      values={angle,bend:round(edit.bend-(angle-edit.angle),LIMIT.bend),lift:round(edit.lift+(v.y-at.y)/(.002*live.tree.rad[0]),LIMIT.lift)};
    }
    P.rootEdits=withEdit(from,values);
    show(true);
  }
  function finish(e){
    if(!drag || e.pointerId!==drag.id) return;
    cancelAnimationFrame(frame); frame=0;
    const d=drag, keep=e.type==='pointerup' && d.moved;
    if(keep) move();
    stopDrag();
    if(keep){ commit(); return; }
    P.rootEdits=d.from;
    if(d.moved) treePreview.end(false);
    show();
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type,finish,true);

  /* ---------- 開く・閉じる ---------- */
  // 骨格ができたとき・開いたときに呼ぶ。主根の編集だけが変わったときは、控えを使い回す
  let made='';
  function use(next){
    if(!view){ live=next; return; }
    const key=JSON.stringify({...P,rootEdits:0});
    if(!next){ live=draft=now=null; made=''; markers.visible=false; text(); return; }
    live=next;
    if(!draft || key!==made){ draft=rootDraft(next.tree,derive(P)); made=key; }
    markers.visible=true; show(); sync();
  }
  function open(next){
    if(!P.roots){ close(); panel.hidden=true; return; }
    panel.hidden=false;
    const fresh=!view;
    if(fresh){ view={pos:camera.position.clone(),target:controls.target.clone()}; live=next; aim(false); }
    use(next);
    // 開いたときは、手前にある主根を選んでおく
    if(fresh && handles.length){ slot=handles.filter(h=>h.kind==='tip').sort((a,b)=>a.at.distanceTo(camera.position)-b.at.distanceTo(camera.position))[0].id; draw(); text(); }
  }
  function close(){
    if(!view) return;
    if(drag){ P.rootEdits=drag.from; stopDrag(); treePreview.end(false); }
    camera.position.copy(view.pos); controls.target.copy(view.target); controls.update();
    view=null; draft=now=null; made=''; markers.visible=false;
  }
  return {open,close,use,sync:()=>{ if(view) show(); },get handles(){ return handles; },get dragging(){ return !!drag; }};
})();
