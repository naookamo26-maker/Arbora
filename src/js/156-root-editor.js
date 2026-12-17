// 地表の主根だけを選択。シードを戻すと同じ主根の編集を復帰する。
const rootEditor=(()=>{
  const panel=gui.addFolder('主根の編集').hide();
  const markers=new THREE.Group();
  scene.add(markers);
  const state={slot:'1'}, defaults={angle:0,length:100,bend:0,thickness:100,lift:0};
  let view=null, slot=0, handles=[];
  const selected=()=>P.rootEdits.find(e=>e.seed===P.seed && e.slot===slot);
  const choice=panel.add(state,'slot',['1']).name('主根').onChange(v=>{slot=Number(v)-1;sync();});
  for(const [key,label,min,max] of [['angle','方向（°）',-30,30],['length','長さ（%）',70,170],
    ['bend','曲がり（°）',-25,25],['thickness','太さ（%）',70,140],['lift','地表への露出',-100,100]]){
    state[key]=defaults[key];
    panel.add(state,key,min,max,1).name(label).onFinishChange(()=>{
      let edit=selected();
      if(!edit){
        if(P.rootEdits.length>=256){sync();alert('根の編集の保存上限に達しました');return;}
        edit={seed:P.seed,slot,...defaults}; P.rootEdits.push(edit);
      }
      edit[key]=state[key]; tcShow(); schedule(false);
    });
  }
  function aim(top){
    const d=Math.max(1.4,tree.rad[0]*14);
    controls.target.set(0,0,0);
    camera.position.set(0,top?d:d*.38,top ? .001 : d);
    controls.update();
  }
  const actions={top:()=>aim(true),side:()=>aim(false),reset(){
    const edit=selected();
    if(edit){P.rootEdits=P.rootEdits.filter(e=>e!==edit);tcShow();schedule(false);}
  },close};
  for(const [key,label] of Object.entries({top:'上から見る',side:'斜めから見る',reset:'この主根を戻す',close:'編集を終了'}))
    panel.add(actions,key).name(label);
  const dot=new THREE.SphereGeometry(1,12,8);
  const colors=[0xffaa21,0x00eaff].map(color=>new THREE.MeshBasicMaterial({color,depthTest:false,transparent:true,toneMapped:false}));
  function sync(){
    if(!view) return;
    markers.clear(); handles=[];
    const list=tree.mainRoots||[];
    if(!list.length){close();return;}
    if(!list.some(r=>r.id===slot)) slot=list[0].id;
    Object.assign(state,defaults,selected(),{slot:String(slot+1)});
    panel.controllers.forEach(c=>c.updateDisplay());
    for(const root of list){
      const v=root.pts.find(v=>Math.hypot(v.x,v.z)>tree.rad[0]*2.1)||root.pts.at(-1);
      const mesh=new THREE.Mesh(dot,colors[+(root.id===slot)]);
      mesh.position.copy(v); mesh.position.y=Math.max(.02,v.y+root.rs[0]*.5);
      mesh.scale.setScalar(tree.rad[0]*.17); mesh.renderOrder=999;
      markers.add(mesh);handles.push({id:root.id,mesh});
    }
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!view || e.button!==0)return;
    const rect=canvas.getBoundingClientRect();
    for(const {mesh,id} of handles){
      const v=mesh.position.clone().project(camera);
      if(Math.hypot((v.x+1)*rect.width/2+rect.left-e.clientX,(1-v.y)*rect.height/2+rect.top-e.clientY)>16)continue;
      e.stopImmediatePropagation();slot=id;sync();return;
    }
  },true);
  function open(){
    if(view || !tree?.mainRoots?.length)return;
    TC.close();SK.close();
    view={pos:camera.position.clone(),target:controls.target.clone()};
    choice.options(tree.mainRoots.map(r=>String(r.id+1)));
    panel.show().open();gui.open();sync();aim(false);
    panel.domElement.scrollIntoView({block:'nearest'});
  }
  function close(){
    if(!view)return;
    camera.position.copy(view.pos);controls.target.copy(view.target);controls.update();
    view=null;markers.clear();handles=[];panel.hide();
  }
  return {open,close,sync};
})();
