// 根へ広がる裾で、樹皮の割れ目（UVの縦の向き）が幹の軸に沿って流れることを確かめる。
// 裾のUVを一枚のまま開くと、割れ目が横へ流れて根の背でぶつかり、幹がねじれて見える（047 の rootFlareCuts、054）。
const fs=require('fs'),assert=require('node:assert/strict'),THREE=require('three');
const dir=__dirname+'/../src/js/';
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-8]/.test(f)).map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const {P,derive,generate,speciesDefaults,buildBranches,windRigOf,woodRenderUV}=
  new Function('THREE',src+'\nreturn {P,derive,generate,speciesDefaults,buildBranches,windRigOf,woodRenderUV}')(THREE);
// limit：高さが幹の半径の1.2〜2.5倍の面で、面積の9割が収まる傾き（度）。直す前は、サクラが上から 51・64・47、マツが42、ケヤキが42だった
for(const [species,seed,age,limit] of [['サクラ',42,80,40],['サクラ',5,80,45],['サクラ',7784,50,38],['マツ',4990,100,33],['ケヤキ',7,90,34],['スギ',7,60,30]]){
  const p=derive({...P,...speciesDefaults(species),species,seed,age}), T=generate(p);
  T.rig=windRigOf(T);
  const g=woodRenderUV(buildBranches(T,p)), pos=g.attributes.position.array, uv=g.attributes.uv.array, idx=g.index.array, R=T.rad[0];
  const line=[]; for(let k=0;k>=0;k=T.cont[k]) line.push(new THREE.Vector3(T.px[k],T.py[k],T.pz[k]));
  const axis=y=>{
    const high=line.find(q=>q.y>=y+.8*R)??line.at(-1), low=line.findLast(q=>q.y<=y-.8*R)??line[0];
    return high.clone().sub(low).normalize();
  };
  const v=k=>new THREE.Vector3().fromArray(pos,3*k), list=[];
  for(let i=0;i<idx.length;i+=3){
    const [a,b,c]=[idx[i],idx[i+1],idx[i+2]], A=v(a), mid=A.clone().add(v(b)).add(v(c)).divideScalar(3);
    if(mid.y<1.2*R || mid.y>2.5*R || Math.hypot(mid.x,mid.z)>2*R) continue;
    const e=v(b).sub(A), f=v(c).sub(A), n=e.clone().cross(f), area=n.length();
    const u1=uv[2*b]-uv[2*a], w1=uv[2*b+1]-uv[2*a+1], u2=uv[2*c]-uv[2*a], w2=uv[2*c+1]-uv[2*a+1], turn=u1*w2-u2*w1;
    if(area<1e-9 || Math.abs(turn)<1e-12 || Math.abs(n.divideScalar(area).y)>.75) continue;
    const along=f.multiplyScalar(u1).addScaledVector(e,-u2).multiplyScalar(Math.sign(turn)).normalize(), up=axis(mid.y);
    up.addScaledVector(n,-n.dot(up)).normalize();
    list.push([along.angleTo(up)*180/Math.PI,area]);
  }
  list.sort((a,b)=>a[0]-b[0]);
  let left=.9*list.reduce((s,q)=>s+q[1],0);
  const tilt=list.find(q=>(left-=q[1])<=0)[0];
  console.log(species,seed,age+'年','樹皮の傾き',tilt.toFixed(0)+'度');
  assert.ok(tilt<limit,`${species}${seed}・${age}年の裾で樹皮が横へ流れる（${tilt.toFixed(0)}度）`);
}
console.log('裾の樹皮の流れ OK');
