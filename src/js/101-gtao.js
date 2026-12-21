/* ---------- Viewport GTAO (not exported or serialized) ---------- */
// OFF allocates no render targets and keeps the original direct render path.
const gtaoView={enabled:false,strength:1};
let gtaoRuntime=null;
const gtaoSize=new THREE.Vector2();
function disposeGtao(){
  const a=gtaoRuntime;
  if(!a)return;
  gtaoRuntime=null;
  a.pass.dispose();
  a.pass.gtaoMaterial.dispose();a.pass.blendMaterial.dispose();
  a.wood.dispose();a.leaf.dispose();a.double.dispose();a.back.dispose();
  a.quad.geometry.dispose();a.quad.material.dispose();
}
function changeGtao(on){
  if(!on)disposeGtao();
  invalidate();
}
function createGtao(w,h){
  if(!renderer.extensions.has('EXT_color_buffer_float')) throw Error('浮動小数点の描画バッファに非対応');
  const pass=new GTAOPass(scene,camera,w,h);
  pass.output=GTAOPass.OUTPUT.Off;
  pass.updateGtaoMaterial({radius:.50,thickness:.60,distanceFallOff:1,scale:1,samples:24,screenSpaceRadius:false});
  pass.updatePdMaterial({radius:5,rings:2,samples:12,depthPhi:2,normalPhi:3});
  // Unlike a single scene.overrideMaterial, preserve the tree's custom wind
  // deformation and skinning in the normal/depth pass. No material is retained.
  const wood=windPatch(new THREE.MeshNormalMaterial(),false);
  const leaf=windPatch(new THREE.MeshNormalMaterial({side:THREE.DoubleSide}),true);
  const double=new THREE.MeshNormalMaterial({side:THREE.DoubleSide});
  const back=new THREE.MeshNormalMaterial({side:THREE.BackSide});
  const normalFor=m=>m===leafMat?leaf:m===barkMat?wood:m?.side===THREE.DoubleSide?double:m?.side===THREE.BackSide?back:pass.normalMaterial;
  pass.renderOverride=(r,normalMat,target,clearColor,clearAlpha)=>{
    const saved=[],hidden=[];
    const oldTarget=r.getRenderTarget(),oldAuto=r.autoClear,oldShadow=r.shadowMap.needsUpdate;
    const oldColor=r.getClearColor(new THREE.Color()),oldAlpha=r.getClearAlpha();
    const bg=scene.background,override=scene.overrideMaterial;
    try{
      // No AO from the sky or decorative helpers/petals; retain normal/depth
      // for ground, tree, rock and the scale person.
      scene.traverseVisible(o=>{
        if(o===sky||o.userData.noWire){hidden.push(o);o.visible=false;return}
        if(!o.isMesh)return;
        saved.push([o,o.material]);
        o.material=o===trunk?wood:o===leaves?leaf:Array.isArray(o.material)?o.material.map(normalFor):normalFor(o.material);
      });
      scene.background=null;scene.overrideMaterial=null;
      r.setRenderTarget(target);r.autoClear=false;r.shadowMap.needsUpdate=false;
      r.setClearColor(clearColor??0x7777ff,clearAlpha??1);r.clear(true,true,true);
      r.render(scene,camera);
    }finally{
      for(const [o,material] of saved)o.material=material;
      for(const o of hidden)o.visible=true;
      scene.background=bg;scene.overrideMaterial=override;
      r.setRenderTarget(oldTarget);r.autoClear=oldAuto;r.shadowMap.needsUpdate=oldShadow;
      r.setClearColor(oldColor,oldAlpha);
    }
  };
  // Composite onto the original already tone-mapped display. The pass never
  // changes exposure, sky gradient, textures, material uniforms or exported UVs.
  const mat=new THREE.ShaderMaterial({
    uniforms:{tAO:{value:pass.gtaoMap},tDepth:{value:pass.depthTexture},strength:{value:1}},
    vertexShader:'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:'uniform sampler2D tAO; uniform sampler2D tDepth; uniform float strength; varying vec2 vUv; void main(){float d=texture2D(tDepth,vUv).x; float a=d>=0.9999999?1.:clamp(texture2D(tAO,vUv).r,0.,1.); gl_FragColor=vec4(vec3(pow(max(a,0.001),strength*0.55)),1.);}',
    depthTest:false,depthWrite:false,toneMapped:false,transparent:true,
    blending:THREE.CustomBlending,blendEquation:THREE.AddEquation,blendSrc:THREE.DstColorFactor,blendDst:THREE.ZeroFactor,
    blendSrcAlpha:THREE.ZeroFactor,blendDstAlpha:THREE.OneFactor
  });
  const quadScene=new THREE.Scene(),quadCamera=new THREE.Camera(),quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),mat);
  quad.frustumCulled=false;quadScene.add(quad);
  return {pass,wood,leaf,double,back,quadScene,quadCamera,quad,w,h};
}
function drawViewportGtao(){
  // UV and wire diagnostics must be unmodified, and the preview skeleton has no full surface.
  if(!gtaoView.enabled||gtaoView.strength<=0||P.wire||uvChecker.cells||!trunk?.visible)return;
  const target=renderer.getRenderTarget(),auto=renderer.autoClear,shadow=renderer.shadowMap.needsUpdate;
  const clear=renderer.getClearColor(new THREE.Color()),alpha=renderer.getClearAlpha();
  try{
    renderer.getDrawingBufferSize(gtaoSize);
    // Half resolution contains the extra G-buffer and denoising cost.
    const w=Math.max(1,Math.round(gtaoSize.x*.5)),h=Math.max(1,Math.round(gtaoSize.y*.5));
    const a=gtaoRuntime??(gtaoRuntime=createGtao(w,h));
    if(a.w!==w||a.h!==h){a.pass.setSize(w,h);a.w=w;a.h=h}
    renderer.shadowMap.needsUpdate=false;
    a.pass.render(renderer,null,null);
    renderer.setRenderTarget(target);renderer.autoClear=false;
    a.quad.material.uniforms.strength.value=gtaoView.strength;
    renderer.render(a.quadScene,a.quadCamera);
  }catch(e){
    console.warn('Viewport GTAO disabled:',e);
    if(gtaoRuntime?.pass._visibilityCache?.size)gtaoRuntime.pass.restoreVisibility();
    gtaoView.enabled=false;disposeGtao();gtaoCtl.update();
    $('msg').textContent='GTAOを利用できないため従来の表示に戻しました。';
  }finally{
    renderer.setRenderTarget(target);renderer.autoClear=auto;renderer.shadowMap.needsUpdate=shadow;
    renderer.setClearColor(clear,alpha);
  }
}
