// 細い枝の急な角を丸めた断面が、前後の軸に対して傾きすぎず、節から離れないことを確認する。
const assert=require('node:assert/strict'), THREE=require('three');
const code=require('node:fs').readFileSync(__dirname+'/../src/js/050-branch-mesh.js','utf8');
const round=new Function('THREE',code+'\nreturn roundThinTurns')(THREE);
const run=(deg,r,len)=>{
  const a=deg*Math.PI/180, node=new THREE.Vector3(0,len,0);
  const end=node.clone().add(new THREE.Vector3(Math.sin(a),Math.cos(a),0).multiplyScalar(len));
  const pts=[new THREE.Vector3(),node,end,end.clone().lerp(node,-.1)];
  const rs=[r,r,r*.8,0], A=pts.map((_,i)=>[i,0,0]), B=pts.map((_,i)=>[0,i,0]), nodes=new Map([[node,7]]);
  const tangents=round(pts,rs,A,B,nodes,1,0);
  assert.ok([rs,A,B].every(x=>x.length===pts.length));
  return {pts,rs,A,node,nodes,tangents};
};
for(const r of [.003,.02,.05]) for(const deg of [40,60,90,110,130,150]){
  const {pts,rs,A,node,nodes,tangents}=run(deg,r,20*r);
  assert.ok(tangents.size>=3,`${deg}度`);
  for(const [p,t] of tangents){
    const i=pts.indexOf(p);
    // 断面と前後の区間のずれは16°以内。面積は本来の96%以上を保つ。
    for(const j of [i-1,i]) assert.ok(pts[j+1].clone().sub(pts[j]).normalize().dot(t)>.96,`${deg}度`);
    assert.ok(rs[i]<=r+1e-12 && rs[i]>=r*.8-1e-12);
    assert.ok(A[i][0]>=A[i-1][0]);
  }
  const middle=pts.find(p=>nodes.get(p)===7 && tangents.has(p));
  assert.ok(middle);
  if(deg<=110) assert.ok(middle.distanceTo(node)<r);
}
// 緩い曲がり、太い枝、節の間が狭い所は変えない。
for(const [deg,r,len] of [[30,.003,.06],[90,.07,1],[120,.02,.03]]) assert.equal(run(deg,r,len).tangents.size,0);
console.log('細い枝の急な角の断面 OK');
