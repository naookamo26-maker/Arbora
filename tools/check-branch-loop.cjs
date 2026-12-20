// 自動生成枝の巻き戻りを抑え、節間長と側枝の相対位置を保つ。
const assert=require('node:assert/strict'), fs=require('node:fs'), THREE=require('three');
const src=fs.readFileSync(__dirname+'/../src/js/040-generate.js','utf8');
const limit=new Function('THREE',src+'\nreturn limitBranchLoops;')(THREE);
const points=[[0,0,0],[0,1,0],[0,2,0]];
for(let i=1;i<=12;i++){
  const a=i*Math.PI/6;
  points.push([Math.sin(a),1,1-Math.cos(a)]);
}
points.push([0,1.5,0]);
const n=points.length;
const tree={n,par:[-1,0,1,1],cont:[1,2,-1],dx:[],dy:[],dz:[]};
for(let i=4;i<n;i++) tree.par[i]=i-1;
for(let i=3;i<n;i++) tree.cont[i]=i<n-2?i+1:-1;
for(const [k,key] of ['px','py','pz'].entries()) tree[key]=points.map(p=>p[k]);
limit(tree);
const v=i=>new THREE.Vector3(tree.px[i],tree.py[i],tree.pz[i]);
const old=i=>new THREE.Vector3(...points[i]);
for(let i=1;i<n;i++){
  const j=tree.par[i];
  assert.ok(Math.abs(v(i).distanceTo(v(j))-old(i).distanceTo(old(j)))<1e-9);
  if(i<6) assert.ok(v(i).distanceTo(old(i))<1e-9);
}
assert.ok(v(n-2).distanceTo(v(1))>1.5);
assert.ok(v(n-1).sub(v(n-2)).distanceTo(new THREE.Vector3(0,.5,0))<1e-9);
