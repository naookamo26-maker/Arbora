// 横へ寝て、いったん地面の近くまで沈んでから立ち上がる幹：根元だけに効かせる処理が途中にも掛かって、幹が板のようにつぶれないか。
// 幹の軸から周りの面までの距離が、骨格の太さより大きく欠けないことを確かめる
const fs=require('node:fs'), assert=require('node:assert/strict'), THREE=require('three');
const dir=__dirname+'/../src/js/';
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-8]/.test(f)).map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const a=new Function('THREE',src+'\nreturn {P,speciesDefaults,derive,generate,woodMaterialGeometry}')(THREE), {P}=a;
const v=()=>new THREE.Vector3(), A=v(), B=v(), C=v(), hit=v(), ray=new THREE.Ray();
for(const [species,seed,age] of [['サクラ',101,32],['サクラ',7784,50],['ケヤキ',12,40],['マツ',7,50],['スギ',7,45],['モミジ',12,50]]){
  Object.assign(P,{species},a.speciesDefaults(species),{seed,age,trunkCurve:null});
  const plain=a.generate(a.derive(P)), R=plain.rad[0], at=(...q)=>q.map(x=>+(x*R).toFixed(3));
  let y=0; for(let i=0;i>=0;i=plain.cont[i]) y=Math.max(y,plain.py[i]);
  const top=y/R;
  P.trunkCurveRest=[0,5,10,15,20,26,32].map(h=>at(0,Math.min(h,.9*top),0));
  P.trunkCurve=[[0,0,0],[-2.6,4.9,0],[-6,4.5,0],[-9.2,2,0],[-12.3,3.8,0],[-14.5,8,0],[-15,14,0]].map(q=>at(...q));
  const T=a.generate(a.derive(P)), g=a.woodMaterialGeometry(T,a.derive(P)), pos=g.attributes.position.array, idx=g.index.array;
  let least=Infinity, where='', far=0, n=0;
  for(let i=T.cont[0];T.cont[i]>=0 && far<20*R;i=T.cont[i]){
    const o=v().set(T.px[i],T.py[i],T.pz[i]), c=T.cont[i], q=T.par[i];
    far+=o.distanceTo(A.set(T.px[q],T.py[q],T.pz[q]));
    if(far<7*R) continue;
    const way=v().set(T.px[c]-T.px[q],T.py[c]-T.py[q],T.pz[c]-T.pz[q]).normalize(), x=v().set(0,1,0).addScaledVector(way,-way.y).normalize(), z=x.clone().cross(way), near=[], reach=[];
    for(let f=0;f<idx.length;f+=3) if([0,1,2].some(k=>A.fromArray(pos,3*idx[f+k]).distanceToSquared(o)<9*R*R)) near.push(f);
    for(let k=0;k<12;k++){
      ray.set(o,v().addScaledVector(x,Math.cos(k*Math.PI/6)).addScaledVector(z,Math.sin(k*Math.PI/6)));
      let d=Infinity;
      for(const f of near) if(ray.intersectTriangle(A.fromArray(pos,3*idx[f]),B.fromArray(pos,3*idx[f+1]),C.fromArray(pos,3*idx[f+2]),false,hit)) d=Math.min(d,hit.distanceTo(o));
      reach.push(d/T.rad[i]);
    }
    // 幹へ差し込んだ細い枝の面に当たる向きがあるので、小さい方から4番目で見る
    const thin=reach.sort((a,b)=>a-b)[3];
    if(thin<least){ least=thin; where=[T.px[i],T.py[i]].map(x=>x.toFixed(2)).join(); }
    n++;
  }
  console.log(species,seed,age+'年','幹の節',n,'いちばん薄い所（骨格の太さに対する比）',least.toFixed(2),where);
  if(!process.env.LOOK) assert.ok(n>5 && least>.8,'横へ寝た幹がつぶれている');
}
