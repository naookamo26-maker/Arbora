/* ---------- 樹冠の形の表示 ----------
   葉のまとまり（042 の crownShells）を、半透明の面で見せる。縁ほど濃く塗り、中の枝葉が透けて見えるようにする。
   全部の形を1つの面と1つの材質で描く。輪と縦の線は 157-modeler.js が描く */
function makeCrownView(){
  const U=20, V=40, per=(U+1)*V;
  const material=new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, depthTest:false, toneMapped:false,
    vertexShader:`attribute vec3 tint; varying vec3 vN; varying vec3 vV; varying vec3 vC;
      void main(){ vec4 p=modelViewMatrix*vec4(position,1.); vN=normalMatrix*normal; vV=-p.xyz; vC=tint; gl_Position=projectionMatrix*p; }`,
    fragmentShader:`varying vec3 vN; varying vec3 vV; varying vec3 vC;
      void main(){
        float edge=1.-abs(dot(normalize(vN),normalize(vV)));
        gl_FragColor=vec4(vC,.06+.4*smoothstep(.5,1.,edge));
        #include <colorspace_fragment>
      }`,
  });
  const g=new THREE.BufferGeometry(), index=[];
  for(let k=0;k<SHELL_MAX;k++) for(let j=0;j<U;j++) for(let i=0;i<V;i++){
    const a=k*per+j*V+i, b=k*per+j*V+(i+1)%V;
    index.push(a,a+V,b,b,a+V,b+V);
  }
  g.setIndex(index);
  for(const n of ['position','tint']) g.setAttribute(n,new THREE.BufferAttribute(new Float32Array(3*per*SHELL_MAX),3));
  const mesh=new THREE.Mesh(g,material), c=new THREE.Color();
  mesh.frustumCulled=false; mesh.renderOrder=996;
  // list：{ shell, edit, color } の並び
  function set(list){
    const p=g.attributes.position, t=g.attributes.tint;
    list.forEach(({shell,edit,color},k)=>{
      c.set(color);
      for(let j=0;j<=U;j++) for(let i=0;i<V;i++){
        const o=k*per+j*V+i;
        p.setXYZ(o,...shellPoint(shell,edit,j/U*(RINGS+1),i/V*SIDES)); t.setXYZ(o,c.r,c.g,c.b);
      }
    });
    g.setDrawRange(0,list.length*U*V*6);
    p.needsUpdate=t.needsUpdate=true;
    g.computeVertexNormals();
  }
  return {mesh,set};
}
