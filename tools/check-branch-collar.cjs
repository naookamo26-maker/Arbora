// 枝軸 +X、幹軸 +Y。枝の下面と股の両脇を区別し、枝襟が一周しないことを検査。
const assert=require('node:assert/strict'), THREE=require('three');
const code=require('node:fs').readFileSync(__dirname+'/../src/js/052-junction.js','utf8');
const collar=new Function('THREE',code+'\nreturn branchCollar')(THREE);
const V=THREE.Vector3;
function sample(length,R,cherryCollar=0){
  const pos=[],seg=16;
  for(const x of [1,1.5,2]) for(let i=0;i<seg;i++){
    const a=2*Math.PI*i/seg;
    pos.push(x,Math.cos(a),Math.sin(a));
  }
  const ring=k=>Array.from({length:seg},(_,i)=>k*seg+i);
  const g={cherryCollar,fork:{axis:new V(0,1,0),origin:new V(),R,rim:ring(0)},neck:ring(1),
    first:0,last:1,pts:[new V(2,0,0),new V(length,0,0)],rs:[1,.5],radius:1,
    seg,at:(i,j)=>2*seg+j};
  return collar(g,pos);
}
const long=sample(20,2), short=sample(4,2), split=sample(20,1);
assert.ok(long.get(24).y<short.get(24).y && long.get(24).y<split.get(24).y);
assert.ok(long.get(2).z>.08 && long.get(14).z<-.08);
assert.ok(long.get(16).length()<1e-8);
assert.ok(long.get(24).length()>long.get(8).length() && long.get(24).length()>long.get(40).length());
for(const delta of long.values()) assert.ok(delta.x===0 && delta.length()<=.30);
console.log('張り出し・二股・枝襟と股の筋の方向 OK');

const mature=sample(20,2,1),young=sample(20,2,.1);
assert.ok(mature.get(20).z>young.get(20).z && young.get(20).z>long.get(20).z);
assert.ok(mature.get(20).z>sample(4,2,1).get(20).z);
assert.ok(mature.get(20).z>sample(20,1,1).get(20).z);
assert.ok(mature.get(16).length()<1e-8);
assert.ok(mature.get(20).z>mature.get(4).z && mature.get(20).z>mature.get(36).z);
console.log('サクラの枝襟の成熟度・荷重・両端の減衰 OK');
