// 根へ広がる裾で、樹皮の割れ目（UVの縦の向き）が、根の付け根から幹へ上がる稜線に沿って流れることを確かめる。
// 裾のUVを一枚のまま開くと、割れ目が横へ流れて根の背でぶつかり、幹がねじれて見える（047 の rootFlareCuts、054）。
// 稜線は斜めに走ることがあるので、幹の軸ではなく、いちばん近い稜線の向きからの傾きを測る。
// あわせて、根が幹を出た直後に横へ折れて、稜線が途切れないことを確かめる（047 の spreadColumns、055 の leadRootExits）。
const fs=require('fs'),assert=require('node:assert/strict'),THREE=require('three');
const dir=__dirname+'/../src/js/', hook='function rootFlareCuts(trunk,grids,pos){';
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-8]/.test(f)).map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
assert.ok(src.includes(hook));
const seen={};   // 形が確定したときの、主根の付け根の中心と経路
const {P,derive,generate,speciesDefaults,buildBranches,windRigOf,woodRenderUV}=new Function('THREE','seen',
  src.replace(hook,hook+`seen.roots=grids.filter(g=>g.ring).map(g=>({path:g.pts,mouth:g.ring.reduce((c,v)=>c.add(new THREE.Vector3().fromArray(pos,3*v)),new THREE.Vector3()).divideScalar(g.ring.length)}));`)
  +'\nreturn {P,derive,generate,speciesDefaults,buildBranches,windRigOf,woodRenderUV}')(THREE,seen);
const deg=180/Math.PI, wrap=a=>a-2*Math.PI*Math.round(a/2/Math.PI);
// limit：高さが幹の半径の1.2〜2.5倍の面で、面積の9割が収まる傾き（度）。UVを一枚のまま開いていたときは、上から 49・64・45・36・37・10 だった。
// サクラ42は、主根が幹の傾きに対してどの向きに並ぶかで 21〜52 の間で変わる（根の並びを0.2ラジアンずつ回して測った）
// kink：地表に見える主根が幹を出てから2歩の間に、放射方向から横へ折れる角度（度）。付け根が等間隔だったときは、サクラが上から 80・86・75 だった
for(const [species,seed,age,limit,kink] of [['サクラ',42,80,46,25],['サクラ',5,80,40,25],['サクラ',7784,50,30,28],['マツ',4990,100,28,45],['ケヤキ',7,90,22,35],['スギ',7,60,18,35]]){
  const p=derive({...P,...speciesDefaults(species),species,seed,age}), T=generate(p);
  T.rig=windRigOf(T);
  const g=woodRenderUV(buildBranches(T,p)), pos=g.attributes.position.array, uv=g.attributes.uv.array, idx=g.index.array, R=T.rad[0];
  const line=[];
  for(let k=0;k>=0;k=T.cont[k]) line.push(new THREE.Vector3(T.px[k],T.py[k],T.pz[k]));
  const axis=y=>{
    let i=1; while(i<line.length-1 && line[i].y<y) i++;
    const a=line[i-1], b=line[i];
    return a.clone().lerp(b,THREE.MathUtils.clamp((y-a.y)/Math.max(1e-6,b.y-a.y),0,1));
  };
  const ridges=seen.roots.map(({mouth})=>{
    const a=Math.atan2(mouth.z,mouth.x), top=axis(3*R).add(new THREE.Vector3(Math.cos(a),0,Math.sin(a)).multiplyScalar(1.15*R));
    return {mouth,top,way:top.clone().sub(mouth).normalize()};
  });
  const V=k=>new THREE.Vector3().fromArray(pos,3*k), tilts=[];
  let total=0;
  for(let i=0;i<idx.length;i+=3){
    const [i0,i1,i2]=[idx[i],idx[i+1],idx[i+2]], a=V(i0), e=V(i1).sub(a), f=V(i2).sub(a);
    const m=a.clone().addScaledVector(e,1/3).addScaledVector(f,1/3);
    if(m.y<1.2*R || m.y>2.5*R || Math.hypot(m.x,m.z)>2*R) continue;
    const n=e.clone().cross(f), area=n.length();
    if(area<1e-9) continue;
    n.divideScalar(area);
    const u1=uv[2*i1]-uv[2*i0], w1=uv[2*i1+1]-uv[2*i0+1], u2=uv[2*i2]-uv[2*i0], w2=uv[2*i2+1]-uv[2*i0+1], D=u1*w2-u2*w1;
    if(Math.abs(n.y)>.75 || Math.abs(D)<1e-12) continue;
    const c=axis(m.y), around=Math.atan2(m.z-c.z,m.x-c.x);
    let near=null, best=Infinity;
    for(const r of ridges){
      const q=r.mouth.clone().lerp(r.top,THREE.MathUtils.clamp((m.y-r.mouth.y)/(r.top.y-r.mouth.y),0,1));
      const gap=Math.abs(wrap(Math.atan2(q.z-c.z,q.x-c.x)-around));
      if(gap<best){ best=gap; near=r; }
    }
    const along=f.multiplyScalar(u1).addScaledVector(e,-u2).multiplyScalar(Math.sign(D));
    const up=near.way.clone().addScaledVector(n,-n.dot(near.way)).normalize(), side=n.clone().cross(up);
    tilts.push([Math.abs(Math.atan2(along.dot(side),along.dot(up)))*deg,area]);
    total+=area;
  }
  tilts.sort((a,b)=>a[0]-b[0]);
  let sum=0, tilt=0;
  for(const [a,w] of tilts){ if(sum>=.9*total) break; sum+=w; tilt=a; }
  let bend=0;
  for(const {path} of seen.roots) for(let k=1;k<=2;k++) if(path[k].y>-.5*R)
    bend=Math.max(bend,Math.abs(wrap(Math.atan2(path[k].z-path[k-1].z,path[k].x-path[k-1].x)-Math.atan2(path[0].z,path[0].x)))*deg);
  console.log(species,seed,`${age}年 樹皮の傾き ${tilt.toFixed(0)}度、根の出口の折れ ${bend.toFixed(0)}度`);
  assert.ok(tilt<=limit,`${species}${seed}・${age}年の裾で樹皮が横へ流れる（${tilt.toFixed(0)}度）`);
  assert.ok(bend<=kink,`${species}${seed}・${age}年の主根が、幹を出てすぐ横へ折れる（${bend.toFixed(0)}度）`);
}
