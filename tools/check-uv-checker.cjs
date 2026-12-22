const fs=require('node:fs'),assert=require('node:assert/strict'),THREE=require('three');
const read=f=>fs.readFileSync(__dirname+'/../src/js/'+f,'utf8');
const s=read('100-materials.js'), barkMat=new THREE.MeshStandardMaterial(), trunk={material:barkMat};
const barkYoungMat=new THREE.MeshStandardMaterial(), BARK_MATS=[barkMat,barkYoungMat];
const WIRE=new Map([[barkMat,{}]]);
let redraw=0,mossSync=0;
const {uvChecker,updateChecker,displayedWoodMaterial}=new Function('THREE','BARK_MATS','barkMat','trunk','WIRE','renderer','windPatch','invalidate','syncMossMaterial',
  s.slice(s.indexOf('const uvChecker ='),s.indexOf('const wirePlain ='))+'\nreturn {uvChecker,updateChecker,displayedWoodMaterial}')
  (THREE,BARK_MATS,barkMat,trunk,WIRE,{capabilities:{getMaxAnisotropy:()=>4}},m=>m,()=>redraw++,()=>mossSync++);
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
assert.equal(redraw,6);assert.equal(mossSync,6);
assert.ok(read('171-fbx.js').includes('fbxTextures(barkMat,barkTint())'));
assert.ok(read('130-rebuild.js').includes('SkinnedMesh(geo, displayedWoodMaterial(geo))'));
const geo=new THREE.BufferGeometry(), atlasUV=new Float32Array([.2,.1,.7,.8]), repeat=new Float32Array([0,0,2,3]);
geo.setAttribute('uv',new THREE.BufferAttribute(atlasUV,2));
geo.userData.barkAtlas={repeat};trunk.geometry=geo;
uvChecker.cells=6;updateChecker();
assert.equal(trunk.material.map.channel,1);
assert.equal(geo.attributes.uv1.array,repeat);
assert.equal(geo.attributes.uv.array,atlasUV);
assert.equal(WIRE.get(trunk.material),WIRE.get(barkMat));
uvChecker.cells=0; updateChecker();assert.equal(trunk.material,barkMat);
assert.equal(geo.attributes.uv.array,atlasUV);
trunk.geometry=new THREE.BufferGeometry();uvChecker.cells=3;updateChecker();assert.equal(trunk.material.map.channel,0);
// 若木・老木の樹皮に分かれた形：チェッカー中は1枚、消すと2つの樹皮へ戻る
trunk.geometry=new THREE.BufferGeometry();trunk.geometry.addGroup(0,3,0);trunk.geometry.addGroup(3,3,1);
updateChecker();assert.ok(trunk.material.map&&!Array.isArray(trunk.material));
uvChecker.cells=0;updateChecker();assert.equal(trunk.material,BARK_MATS);
console.log('UV checker OK');
