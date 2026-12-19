// 地表の主根だけを選択。シードを戻すと同じ主根の編集を復帰する。
const rootEditor=(()=>{
  // パネルは「根」モードの「主根の編集」の中に出す（140-ui.js）
  const panel=UIKit.el('div',{className:'editor'});
  rootEditUI.append(panel);
  const markers=new THREE.Group();
  scene.add(markers);
  const state={slot:'1'}, defaults={angle:0,length:100,bend:0,thickness:100,lift:0,burial:0};
  let drag=null,view=null, slot=0, handles=[];
  const selected=()=>P.rootEdits.find(e=>e.seed===P.seed && e.slot===slot);
  const hint=UIKit.el('p');
  panel.append(hint);
  const undo=[],redo=[];
  function history(from,to){
    if(!from.length || drag)return;
    to.push(P.rootEdits);P.rootEdits=from.pop();tcShow();schedule(false);
  }
  function commit(values){
    if(values && !selected() && P.rootEdits.length>=256){sync();UIKit.tell('根の編集の保存上限に達しました');return;}
    undo.push(P.rootEdits);if(undo.length>60)undo.shift();redo.length=0;
    const edit={seed:P.seed,slot,...defaults,...selected(),...values};
    if(!edit.burial)delete edit.burial;
    P.rootEdits=P.rootEdits.filter(e=>e!==selected());
    if(values)P.rootEdits.push(edit);
    tcShow();schedule(false);
  }
  const choice=UIKit.select(panel,state,'slot',{label:'主根',options:['1'],onChange:v=>{slot=Number(v)-1;sync();}});
  const ctls=[choice];
  for(const [key,label,min,max] of [['angle','方向（°）',-30,30],['length','長さ（%）',70,170],
    ['bend','曲がり（°）',-25,25],['thickness','太さ（%）',70,140],['lift','地表への露出',-100,100],['burial','潜る距離（幹半径倍）',0,7]]){
    state[key]=defaults[key];
    ctls.push(UIKit.slider(panel,state,key,{min,max,step:key==='burial' ? .1 : 1,label,def:()=>defaults[key],onChange:()=>{
      if(key==='burial' && state[key])state[key]=Math.max(1.5,state[key]);
      commit({[key]:state[key]});
    }}));
  }
  function aim(top){
    const d=Math.max(1.4,tree.rad[0]*14);
    controls.target.set(0,0,0);
    camera.position.set(0,top?d:d*.38,top ? .001 : d);
    controls.update();
  }
  const actions={undo:()=>history(undo,redo),redo:()=>history(redo,undo),top:()=>aim(true),side:()=>aim(false),reset(){
    if(selected())commit(null);
  },close};
  for(const [key,label] of Object.entries({top:'上から見る',side:'斜めから見る',undo:'戻す',redo:'やり直す',reset:'この主根を戻す',close:'編集を終了'})){
    if(key==='undo' || key==='close') UIKit.breakRow(panel);
    UIKit.button(panel,label,actions[key],{main:key==='close'});
  }
  const dot=new THREE.SphereGeometry(1,12,8);
  const colors=[0xffaa21,0x00eaff,0xff2742].map(color=>new THREE.MeshBasicMaterial({color,depthTest:false,transparent:true,toneMapped:false}));
  const guide=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineDashedMaterial({
    color:0x00eaff,transparent:true,depthTest:false,toneMapped:false
  }));
  guide.renderOrder=998;
  function sync(){
    if(!view) return;
    stopDrag();
    markers.clear(); handles=[];
    const hits=tree.rootContacts||[];
    hint.textContent='点をドラッグして方向と長さを調整。潜る距離は0で自動、短くすると手前で地中へ戻ります。'+
      (hits.length?' 赤は主根の重なり候補 '+hits.map(h=>(h.a+1)+'と'+(h.b+1)).join('、'):'');
    for(const h of hits){
      const m=new THREE.Mesh(dot,colors[2]);m.position.copy(h.center);
      m.scale.setScalar(tree.rad[0]*.12);m.renderOrder=1000;markers.add(m);
    }
    const list=tree.mainRoots||[];
    if(!list.length){close();return;}
    if(!list.some(r=>r.id===slot)) slot=list[0].id;
    Object.assign(state,defaults,selected(),{slot:String(slot+1)});
    ctls.forEach(c=>c.update());
    const height=v=>rootSurface(P).height?.(v.x,v.z)??0;
    for(const root of list){
      const v=root.pts[root.handle];
      const mesh=new THREE.Mesh(dot,colors[+(root.id===slot)]);
      mesh.position.copy(v); mesh.position.y=Math.max(height(v)+.02,v.y+root.rs[0]*.5);
      if(root.id===slot && v.y+root.rs[root.handle]<height(v)){
        const pts=root.pts.slice(0,root.handle+1).map((q,i)=>
          new THREE.Vector3(q.x,Math.max(height(q)+.02,q.y+root.rs[i]),q.z));
        guide.geometry.dispose();
        guide.geometry=new THREE.BufferGeometry().setFromPoints(pts.slice(Math.max(0,pts.findLastIndex(q=>q.y>height(q)+.02)-1)));
        guide.material.dashSize=tree.rad[0]*.12;
        guide.material.gapSize=tree.rad[0]*.08;
        guide.computeLineDistances();markers.add(guide);
      }
      mesh.scale.setScalar(tree.rad[0]*.17); mesh.renderOrder=999;
      markers.add(mesh);handles.push({id:root.id,mesh,original:root.original});
    }
  }
  const ray=new THREE.Raycaster();
  function ground(e,plane){
    const r=canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height),camera);
    return ray.ray.intersectPlane(plane,new THREE.Vector3());
  }
  function stopDrag(){
    if(!drag)return;
    const id=drag.id;
    drag=null;controls.enabled=true;
    if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!view || drag || e.button!==0)return;
    const rect=canvas.getBoundingClientRect();
    let best=19, pick;
    for(const h of handles){
      const v=h.mesh.position.clone().project(camera);
      const d=Math.hypot((v.x+1)*rect.width/2+rect.left-e.clientX,(1-v.y)*rect.height/2+rect.top-e.clientY);
      if(d<best && Math.abs(v.z)<=1){best=d; pick=h;}
    }
    if(!pick)return;
    e.stopImmediatePropagation();e.preventDefault();slot=pick.id;sync();
    const mesh=handles.find(h=>h.id===slot).mesh;
    const origin=mesh.position.clone(), plane=new THREE.Plane(new THREE.Vector3(0,1,0),-origin.y);
    const start=ground(e,plane);
    if(!start)return;
    const dist=Math.hypot(origin.x,origin.z);
    const w=THREE.MathUtils.smoothstep(pick.original/tree.rad[0],.6,2.6);
    if(w<.01 || dist<.001)return;
    drag={id:e.pointerId,mesh,origin,plane,start,dist,w,angle:state.angle,length:state.length};
    canvas.setPointerCapture(e.pointerId);controls.enabled=false;
  },true);
  canvas.addEventListener('pointermove',e=>{
    if(!drag || drag.id!==e.pointerId)return;
    const d=drag, hit=ground(e,d.plane);
    if(!hit)return;
    const v=hit.sub(d.start).add(d.origin);
    const turn=Math.atan2(d.origin.x*v.z-d.origin.z*v.x,d.origin.x*v.x+d.origin.z*v.z);
    const ratio=Math.hypot(v.x,v.z)/d.dist;
    const factor=1+d.w*(d.length/100-1);
    state.angle=THREE.MathUtils.clamp(Math.round(d.angle+turn*180/Math.PI),-30,30);
    state.length=THREE.MathUtils.clamp(Math.round(100*(1+(ratio*factor-1)/d.w)),70,170);
    markers.remove(guide);
    const scale=(1+d.w*(state.length/100-1))/factor;
    d.mesh.position.copy(d.origin).applyAxisAngle(new THREE.Vector3(0,1,0),(d.angle-state.angle)*Math.PI/180);
    d.mesh.position.x*=scale;d.mesh.position.z*=scale;
    ctls.forEach(c=>c.update());
  },true);
  function finish(e){
    if(!drag || e.pointerId!==drag.id)return;
    const changed=drag.angle!==state.angle || drag.length!==state.length;
    stopDrag();
    if(e.type==='pointerup' && changed) commit({angle:state.angle,length:state.length});
    else sync();
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,finish,true);
  function open(){
    if(view || !tree?.mainRoots?.length)return;
    TC.close();SK.close();undo.length=redo.length=0;
    view={pos:camera.position.clone(),target:controls.target.clone()};
    choice.options(tree.mainRoots.map(r=>String(r.id+1)));
    panel.classList.add('on');sync();aim(false);
  }
  function close(){
    if(!view)return;
    stopDrag();camera.position.copy(view.pos);controls.target.copy(view.target);controls.update();
    view=null;markers.clear();handles=[];panel.classList.remove('on');
  }
  return {open,close,sync};
})();
