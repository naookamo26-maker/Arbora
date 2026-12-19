// 太枝の付け根で断面が詰まり、外周だけが細くなった場合の回帰検査。
const assert=require('node:assert/strict'), THREE=require('three');
const code=require('node:fs').readFileSync(__dirname+'/../src/js/052-junction.js','utf8');
const fair=new Function('THREE',code+'\nreturn fairRingSpacing')(THREE);
for(const trunk of [true,false]){
  const pos=[],seg=8,pts=[],rs=[];
  const at=(i,j)=>i*seg+(j+seg)%seg;
  for(let i=0;i<=16;i++){
    const y=i===7 ? .799 : i*.1;
    pts.push(new THREE.Vector3(0,y,0));
    rs.push(1);
    for(let j=0;j<seg;j++){
      const r=(j===0?1.2:1)*(i===7?.87:1), a=2*Math.PI*j/seg;
      pos.push(r*Math.cos(a),y,r*Math.sin(a));
    }
  }
  const g={at,seg,pts,rs,first:0,last:16,cuts:new Set([at(11,3)])};
  const before=pos.slice();
  if(trunk) g.collar={top:0};
  else g.neck=[];
  fair(trunk?[g]:[{},g],pos,new Map(),pos.length/3,new Set());
  assert.ok(pos[3*at(8,0)+1]-pos[3*at(7,0)+1]>.06);
  assert.ok(pos[3*at(7,0)]>1.14);
  for(const v of [at(0,0),at(16,0),at(11,3),at(11,4)])
    assert.deepEqual(pos.slice(3*v,3*v+3),before.slice(3*v,3*v+3));
}
console.log('下幹・主枝の断面間隔と稜、端点と分岐境界 OK');
