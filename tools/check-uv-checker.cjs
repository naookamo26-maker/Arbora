const fs=require('node:fs'),assert=require('node:assert/strict'),THREE=require('three');
const read=f=>fs.readFileSync(__dirname+'/../src/js/'+f,'utf8');
const s=read('100-materials.js'), barkMat=new THREE.MeshStandardMaterial(), trunk={material:barkMat};
const BARK_MATS=[barkMat,...[1,2,3].map(()=>new THREE.MeshStandardMaterial())];
const LOD_WOOD_MATS=[...BARK_MATS,new THREE.MeshStandardMaterial()];
const WIRE=new Map([[barkMat,{}]]);
let redraw=0,mossSync=0,lodSync=0;
const {uvChecker,updateChecker,displayedWoodMaterial}=new Function('THREE','BARK_MATS','barkMat','trunk','WIRE','renderer','windPatch','invalidate','syncMossMaterial','LOD_WOOD_MATS','lodView',
  s.slice(s.indexOf('const uvChecker ='),s.indexOf('const wirePlain ='))+'\nreturn {uvChecker,updateChecker,displayedWoodMaterial}')
  (THREE,BARK_MATS,barkMat,trunk,WIRE,{capabilities:{getMaxAnisotropy:()=>4}},m=>m,()=>redraw++,()=>mossSync++,LOD_WOOD_MATS,{recheck:()=>lodSync++});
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
assert.equal(redraw,6);assert.equal(mossSync,6);assert.equal(lodSync,6);
assert.ok(read('171-fbx.js').includes('fbxTextures(BARK_MATS[bark],barkTint())'));
assert.ok(read('130-rebuild.js').includes('SkinnedMesh(geo, displayedWoodMaterial(geo))'));
// 若木・老木の樹皮に分かれた形：チェッカー中は1枚、消すと2つの樹皮へ戻る
trunk.geometry=new THREE.BufferGeometry();trunk.geometry.addGroup(0,3,0);trunk.geometry.addGroup(3,3,1);
uvChecker.cells=3;updateChecker();assert.ok(trunk.material.map&&!Array.isArray(trunk.material));
uvChecker.cells=0;updateChecker();assert.equal(trunk.material,LOD_WOOD_MATS);
console.log('UV checker OK');
