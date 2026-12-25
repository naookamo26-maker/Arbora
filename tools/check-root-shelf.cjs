// 幹の下が根の上へ棚のように張り出していないか。方位と高さごとに幹の軸から外側の面までの距離を測り、
// 上と下の両方より引っ込んでいる深さ（くびれ）を、高さ1.4Rまで調べる。
// それより上は、枝分かれへ向かって幹が太るので数えない。長さは根元の半径 R との比。
// 直す前は、サクラが上から .062・.064・.027 だった（047 の formRootCollar の肩が、地際の輪の上だけを太らせていた）
const fs=require('fs'),THREE=require('three'),assert=require('node:assert/strict'),dir=__dirname+'/../src/js/';
const code=fs.readdirSync(dir).sort().filter(f=>/^0[1-8]/.test(f)).map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const {P,speciesDefaults,derive,generate,buildBranches,windRigOf}=new Function('THREE',code+'\nreturn {P,speciesDefaults,derive,generate,buildBranches,windRigOf}')(THREE);
const AROUND=72, ROWS=36, STEP=.1;
for(const [species,seed,age,limit] of [['サクラ',42,80,.04],['サクラ',5,80,.055],['サクラ',7784,50,.02],['マツ',7,60,.03],['ケヤキ',7,90,.01],['モミジ',12,50,.03]]){
  Object.assign(P,speciesDefaults(species),{species,seed,age});
  const p=derive(P), t=generate(p);
  t.rig=windRigOf(t); t.wounds=[];   // 根元の空洞は、くぼんでいるのが正しい
  const g=buildBranches(t,p), pos=g.attributes.position.array, idx=g.index.array, R=t.rad[0], path=[];
  for(let j=0;j>=0;j=t.cont[j]) if(t.py[j]>=0) path.push(new THREE.Vector3(t.px[j],t.py[j],t.pz[j]));
  const axis=y=>{
    let i=1; while(i<path.length-1 && path[i].y<y) i++;
    const a=path[i-1], b=path[i];
    return a.clone().lerp(b,THREE.MathUtils.clamp((y-a.y)/Math.max(1e-6,b.y-a.y),0,1));
  };
  const outer=Array.from({length:AROUND},()=>new Float64Array(ROWS)), v=new THREE.Vector3();
  for(let i=g.userData.junctions.start;i<idx.length;i+=3){
    const q=[0,1,2].map(k=>new THREE.Vector3().fromArray(pos,3*idx[i+k]));
    if(Math.min(...q.map(a=>a.y))>ROWS*STEP*R) continue;
    for(let a=0;a<=4;a++) for(let b=0;a+b<=4;b++){
      v.set(0,0,0).addScaledVector(q[0],a/4).addScaledVector(q[1],b/4).addScaledVector(q[2],1-(a+b)/4);
      const row=Math.floor(v.y/R/STEP); if(row<0 || row>=ROWS) continue;
      const c=axis(v.y), x=v.x-c.x, z=v.z-c.z, d=Math.hypot(x,z)/R; if(d>=3.2) continue;
      const line=outer[Math.floor((Math.atan2(z,x)/2/Math.PI+1)*AROUND)%AROUND];
      line[row]=Math.max(line[row],d);
    }
  }
  let sum=0;
  for(const line of outer){
    let deep=0;
    for(let h=1;h<14;h++) if(line[h]) deep=Math.max(deep,Math.min(Math.max(...line.slice(0,h)),Math.max(...line.slice(h+1,20)))-line[h]);
    sum+=deep/AROUND;
  }
  console.log(species,seed,age,'根元のくびれの平均',sum.toFixed(3),'R');
  assert.ok(sum<limit,`${species}${seed}・${age}年の根元のくびれが ${limit}R を超えた`);
}
