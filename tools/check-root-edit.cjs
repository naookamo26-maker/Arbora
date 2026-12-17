const fs=require('node:fs'),assert=require('node:assert/strict'),THREE=require('three');
const {shapeRoots,rootContacts}=new Function('THREE','surfNormal',fs.readFileSync(__dirname+'/../src/js/056-root-edit.js','utf8')+'\nreturn {shapeRoots,rootContacts}')(THREE,()=>new THREE.Vector3(0,1,0));
function root(id,z){
  return {id,y0:1,pts:[0,1,2,3,4,5].map(x=>new THREE.Vector3(x,0,z)),rs:Array(6).fill(.22),nrm:[]};
}
const a=root(0,0),b=root(1,.15),c=root(2,1);
assert.equal(rootContacts([a,b,c],1).length,1);
assert.equal(rootContacts([a,c],1).length,0);
const edit={seed:7,slot:0,angle:0,length:100,thickness:100,bend:0,lift:0,burial:3};
shapeRoots([a,b],{seed:7,rootEdits:[edit]},1,{});
assert.equal(a.pts[1].y,0);
assert.ok(a.pts[3].y < -a.rs[3]);
assert.ok(b.pts.every(v=>v.y===0));
console.log('主根の干渉と再入位置 OK');
