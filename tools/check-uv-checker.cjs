const fs=require('node:fs'),assert=require('node:assert/strict'),THREE=require('three');
const read=f=>fs.readFileSync(__dirname+'/../src/js/'+f,'utf8');
const s=read('100-materials.js'), barkMat=new THREE.MeshStandardMaterial(), trunk={material:barkMat};
const WIRE=new Map([[barkMat,{}]]);
let redraw=0;
const {uvChecker,updateChecker,displayedWoodMaterial}=new Function('THREE','barkMat','trunk','WIRE','renderer','windPatch','invalidate',
  s.slice(s.indexOf('const uvChecker ='),s.indexOf('const wirePlain ='))+'\nreturn {uvChecker,updateChecker,displayedWoodMaterial}')
  (THREE,barkMat,trunk,WIRE,{capabilities:{getMaxAnisotropy:()=>4}},m=>m,()=>redraw++);
assert.equal(displayedWoodMaterial(),barkMat);
for(const cells of [3,6,12,0,3,0]){
  uvChecker.cells=cells; updateChecker();
  assert.equal(trunk.material,displayedWoodMaterial());
  if(!cells){assert.equal(trunk.material,barkMat);continue;}
  const mat=trunk.material, map=mat.map;
  assert.equal(WIRE.get(mat),WIRE.get(barkMat));
  assert.equal(map.flipY,false);
  assert.deepEqual(map.repeat.toArray(),[cells,cells]);
  assert.equal(map.anisotropy,4);
  const ink=(u,v)=>map.image.data[4*(Math.floor(v*256)*256+Math.floor(u*256))]<40;
  assert.ok(ink(.5,.8)&&ink(.35,.55)&&!ink(.35,.25)&&!ink(.5,.9));
  assert.equal(barkMat.map,null);
}
assert.equal(redraw,6);
assert.ok(read('171-fbx.js').includes('fbxTextures(barkMat,barkTint())'));
assert.ok(read('130-rebuild.js').includes('SkinnedMesh(geo, displayedWoodMaterial())'));
console.log('UV checker OK');
