const fs=require('node:fs'), assert=require('node:assert/strict'), THREE=require('three');
const src=fs.readFileSync(require('node:path').join(__dirname,'../src/js/110-leaf-shapes.js'),'utf8');
const section=src.slice(src.indexOf('function blossomMap(){'),src.indexOf('function speciesLeafGeo'));
let pixels;
const document={createElement(){return {width:0,height:0,getContext(){return {
 createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4),width:w,height:h};},
 putImageData(im){pixels=im;}
};}};}};
const {cherryBlossoms,blossomMap}=new Function('THREE','document',section+'\nreturn {cherryBlossoms,blossomMap}')(THREE,document);
const geom=cherryBlossoms(),p=geom.attributes.position,n=geom.attributes.normal,uv=geom.attributes.uv;
assert.equal(p.count/3,111);
assert.equal(p.count,n.count);assert.equal(p.count,uv.count);
assert.ok(p.array.every(Number.isFinite));assert.ok(uv.array.every(x=>Number.isFinite(x)&&x>=0&&x<=1));
for(let i=0;i<n.count;i++)assert.ok(Math.abs(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))-1)<1e-5);
const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
for(let i=0;i<p.count;i+=3){a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1).sub(a);c.fromBufferAttribute(p,i+2).sub(a);assert.ok(b.cross(c).lengthSq()>1e-13,'degenerate triangle');}
const tex=blossomMap();
assert.equal(pixels.width,768);assert.equal(pixels.height,256);
for(let i=3;i<pixels.data.length;i+=4)assert.equal(pixels.data[i],255,'blossom atlas must remain fully opaque');
assert.equal(tex.colorSpace,THREE.SRGBColorSpace);assert.equal(tex.generateMipmaps,true);
console.log('Sakura blossom: 111 triangles, finite normals/UV, no degenerate triangles, 768x256 opaque atlas, mipmaps enabled');
