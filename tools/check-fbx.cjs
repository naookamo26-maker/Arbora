const fs=require('node:fs'), THREE=require('three'), assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/../src/js/171-fbx.js','utf8').split('// デスクトップ')[0];
const treeFBX=new Function('THREE',source+'\nreturn treeFBX')(THREE);
(async()=>{
 const wood=new THREE.Mesh(new THREE.BoxGeometry(1,2,1));
 const leaves=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial(),2);
 for(let i=0;i<2;i++){
   leaves.setMatrixAt(i,new THREE.Matrix4().makeTranslation(i,2,0));
   leaves.setColorAt(i,new THREE.Color(0x238321));
 }
 const b=await treeFBX(wood,leaves,{barkColor:'#765443',leafColor:'#238321'});
 const data=Buffer.from(await b.arrayBuffer());
 assert.equal(data.readUInt32LE(23),7400);
 if(process.argv[2])fs.writeFileSync(process.argv[2],data);
 console.log(data.length);
})();
