// 太い枝の急な折れを丸める処理：折れは緩くなり、付け根・先端・細い枝は動かず、側枝は付け根と一緒に動くことを確認する。
const assert=require('node:assert/strict'), THREE=require('three');
const code=require('node:fs').readFileSync(__dirname+'/../src/js/045-limbs.js','utf8');
const ease=new Function('THREE',code+'\nreturn easeThickTurns')(THREE);
// 上へ5節、そこから横へ5節。折れの節（5番）に側枝を2節付ける
function tree(radius){
  const P=[]; for(let i=0;i<=5;i++) P.push([0,.4*i,0]); for(let i=1;i<=5;i++) P.push([.4*i,2,0]);
  const main=P.length; P.push([0,2,.3],[0,2,.6]);
  const n=P.length, par=P.map((_,i)=>i===main?5:i-1), cont=P.map((_,i)=>i===main-1||i===n-1?-1:i+1);
  const f=k=>Float64Array.from(P,p=>p[k]);
  return {main,n,px:f(0),py:f(1),pz:f(2),par,cont,dx:new Float64Array(n),dy:new Float64Array(n),dz:new Float64Array(n),
    rad:Float64Array.from(P,(_,i)=>i<main?radius:radius*.2),broken:new Map(),kids:P.map((_,i)=>par.flatMap((q,j)=>q===i?[j]:[]))};
}
const at=(T,i)=>new THREE.Vector3(T.px[i],T.py[i],T.pz[i]);
const sharpest=T=>{let m=0;for(let i=1;i<T.main-1;i++)m=Math.max(m,at(T,i).sub(at(T,i-1)).angleTo(at(T,i+1).sub(at(T,i))));return m*180/Math.PI;};
for(const radius of [.1,.2]){
  const before=tree(radius), T=tree(radius); ease(T,false);
  assert.ok(sharpest(before)>89 && sharpest(T)<52,`半径${radius}: ${sharpest(T)}度`);
  for(const i of [0,1,T.main-1]) assert.ok(at(T,i).distanceTo(at(before,i))<1e-9,'付け根と先端');
  const shift=at(T,5).sub(at(before,5));
  assert.ok(shift.length()>.02 && shift.length()<.4);
  for(const i of [T.main,T.main+1]) assert.ok(at(T,i).sub(at(before,i)).distanceTo(shift)<1e-6,'側枝');
  assert.ok([...T.px,...T.py,...T.pz,...T.dx,...T.dy,...T.dz].every(Number.isFinite));
}
const thin=tree(.02), same=tree(.02); ease(thin,false);
for(let i=0;i<thin.n;i++) assert.ok(at(thin,i).distanceTo(at(same,i))<1e-12,'細い枝');
console.log('太い枝の急な折れ OK');
