const assert=require('node:assert/strict'),fs=require('fs'),THREE=require('three');
const html=fs.readFileSync(__dirname+'/../dist/arbora-offline.html','utf8');
const src=JSON.parse(html.match(/^const MESH_WORKER = (.+);$/m)[1]).src;
let result;
const run=new Function('postMessage','onmessage',src+'\nreturn {P,onmessage,speciesDefaults,generate,derive,skeletonMatrices}')((d,b)=>{if(!d.ready)result=structuredClone(d,{transfer:b})});
const sun=new THREE.DirectionalLight(),scene=fs.readFileSync(__dirname+'/../src/js/090-scene.js','utf8');
const fit=new Function('THREE','sun',scene.slice(scene.indexOf('const SUN_DIR'),scene.indexOf('sun.shadow.bias')).replace('scene.add(sun.target);','')+';return fitShadow')(THREE,sun);
for(const species of ['サクラ','ケヤキ','マツ','スギ','モミジ']){
  const p={...run.P,...run.speciesDefaults(species),species,age:35,seed:7784};
  run.onmessage({data:{id:1,preview:true,p,leaf:{tri:12}}});
  assert.ok(!result.error,result.error);
  const t=run.generate(run.derive(run.P),true),local=run.skeletonMatrices(t,run.derive(run.P));
  assert.equal(local.radius,result.radius);
  assert.equal(local.top,result.top);
  fit(result.top,2*(result.radius+p.leafSize));
  sun.updateMatrixWorld();sun.target.updateMatrixWorld();sun.shadow.updateMatrices(sun);
  const point=new THREE.Vector3(),dir=sun.position.clone().sub(sun.target.position);
  for(let i=0;i<t.n;i++){
    point.set(t.px[i],t.py[i],t.pz[i]);
    assert.ok(sun.shadow.getFrustum().containsPoint(point));
    point.addScaledVector(dir,-point.y/dir.y);
    assert.ok(sun.shadow.getFrustum().containsPoint(point));
  }
  console.log(species,t.n);
}
