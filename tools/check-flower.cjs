const fs=require('node:fs'), assert=require('node:assert/strict'), THREE=require('three');
const src=fs.readFileSync(require('node:path').join(__dirname,'../src/js/110-leaf-shapes.js'),'utf8');
const section=src.slice(src.indexOf('function cherryBlossoms(){'),src.indexOf('function speciesLeafGeo'));
const cherryBlossoms=new Function('THREE',section+'\nreturn cherryBlossoms')(THREE);
const geom=cherryBlossoms(),p=geom.attributes.position,n=geom.attributes.normal,uv=geom.attributes.uv;
assert.equal(p.count/3,111);
assert.equal(p.count,n.count);assert.equal(p.count,uv.count);
assert.ok(p.array.every(Number.isFinite));assert.ok(uv.array.every(x=>Number.isFinite(x)&&x>=0&&x<=1));
for(let i=0;i<n.count;i++)assert.ok(Math.abs(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))-1)<1e-5);
const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
for(let i=0;i<p.count;i+=3){a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1).sub(a);c.fromBufferAttribute(p,i+2).sub(a);assert.ok(b.cross(c).lengthSq()>1e-13,'degenerate triangle');}
const jpg=fs.readFileSync(require('node:path').join(__dirname,'../assets/surface/cherry-blossom.jpg'));
assert.equal(jpg.readUInt16BE(0),0xffd8);
let dimensions;
for(let i=2;i+8<jpg.length;){
  assert.equal(jpg[i],0xff);
  const marker=jpg[i+1], size=jpg.readUInt16BE(i+2);
  if(marker===0xc0 || marker===0xc2){
    dimensions=[jpg.readUInt16BE(i+7),jpg.readUInt16BE(i+5),jpg[i+9]];
    break;
  }
  if(marker===0xda || size<2)break;
  i+=2+size;
}
assert.deepEqual(dimensions,[768,256,3],'expected a 768x256 opaque RGB atlas');
console.log('Sakura blossom: 111 triangles, finite normals/UV, no degenerate triangles, 768x256 opaque image atlas');
