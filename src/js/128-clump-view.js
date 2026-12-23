/* ---------- 樹冠の塊の表示 ----------
   塊を半透明の球（3軸の大きさが違う楕円体）で見せる。全部を1つの InstancedMesh と1つの材質で描く。
   置き方と色は外から渡す（編集は 157-modeler.js）。縁ほど濃く塗り、中の枝葉が透けて見えるようにする。 */
function makeClumpView(max=96){
  const material=new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, depthTest:false, toneMapped:false,
    vertexShader:`varying vec3 vN; varying vec3 vV; varying vec3 vC;
      void main(){
        vec4 p=modelViewMatrix*instanceMatrix*vec4(position,1.);
        // 楕円体の法線は、位置を半径の2乗で割った向き。行列の列の長さが半径
        vec3 r=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        vN=normalize(mat3(modelViewMatrix)*(position/r)); vV=normalize(-p.xyz); vC=instanceColor;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`varying vec3 vN; varying vec3 vV; varying vec3 vC;
      void main(){
        float edge=1.-abs(dot(normalize(vN),normalize(vV)));
        gl_FragColor=vec4(vC,.05+.75*smoothstep(.45,1.,edge));
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,4),material,max);
  mesh.setColorAt(0,new THREE.Color());
  mesh.count=0; mesh.frustumCulled=false; mesh.renderOrder=996;
  const m=new THREE.Matrix4(), c=new THREE.Color();
  // balls：clumpBalls（042）の結果。color(k) は塊 k の色を返す。null の塊は描かない
  function set(balls,color){
    let n=0;
    balls.forEach((b,k)=>{
      if(!b || n>=max) return;
      mesh.setMatrixAt(n,m.makeScale(...b.radius).setPosition(...b.center));
      mesh.setColorAt(n++,c.set(color(k)));
    });
    mesh.count=n;
    mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true;
  }
  return {mesh,set};
}
