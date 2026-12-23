const fs=require('fs'),THREE=require('three'),dir=__dirname+'/../src/js/';
const code=fs.readdirSync(dir).sort().filter(f=>/^0[1-8]/.test(f)).map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const {P,speciesDefaults,derive,generate,treeProject,buildBranches,windRigOf}=new Function('THREE',code+'\nreturn {P,speciesDefaults,derive,generate,treeProject,buildBranches,windRigOf}')(THREE);
Object.assign(P,speciesDefaults('マツ'),{species:'マツ',seed:7,age:60,knobby:3,veteran:true,pruneYear:40,breakage:true,
  trunkForm:0});   // 調べる場所を座標で決めているので、傾きが固定だった頃の形（039-trunk-lean.js）で比べる
const p=derive(P),t=generate(p),v=i=>new THREE.Vector3(t.px[i],t.py[i],t.pz[i]),tr=new Set(),lines=[];
for(let j=0;j>=0;j=t.cont[j]){tr.add(j);if(j)lines.push([new THREE.Line3(v(t.par[j]),v(j)),j])}

// マツ7の鋭角な主枝。付け根の先で幹の半径と枝の半径の合計を確保する。
const assert=require('node:assert/strict');
const scale=new Function('THREE',code+'\nreturn pineStemScale')(THREE);
const profile=[0,2,5,9,13].map(s=>scale(s,15,.5,1,1));
assert.ok(profile[0]>1.2 && profile.at(-1)<1);
assert.ok(profile.every((r,i)=>!i || r<=profile[i-1]));
assert.equal(scale(15,15,.02,1,1),1,'末端径を保持');
assert.equal(scale(0,15,1,0,1),1,'幼木の径を保持');
assert.equal(scale(0,15,1,1,0),1,'急傾斜での追加肥大を抑制');
for(const i of [24,27]){
  assert.ok(!tr.has(i));
  for(const [l,j] of lines){
    const u=l.closestPointToPointParameter(v(i),true);
    assert.ok(v(i).distanceTo(l.at(u,new THREE.Vector3()))>t.rad[i]+THREE.MathUtils.lerp(t.rad[t.par[j]],t.rad[j],u));
  }
}

// 主枝の交差が解けても密着しないようにする。
assert.ok(v(64).distanceTo(v(94))>2*(t.rad[64]+t.rad[94]));
t.rig=windRigOf(t);const g=buildBranches(t,p),ix=g.index.array,pos=g.attributes.position;
const a=new THREE.Vector3(),b=a.clone(),c=a.clone();let counts=[0,0,0,0,0],start=g.userData.junctions.start;
for(let i=start;i<ix.length;i+=3){
a.fromBufferAttribute(pos,ix[i]);if(a.y<.5)continue;b.fromBufferAttribute(pos,ix[i+1]);c.fromBufferAttribute(pos,ix[i+2]);const area=b.sub(a).cross(c.sub(a)).length()*500000;
counts[0]++;if(area<5)counts[1]++;if(area<20)counts[2]++;if(area<60)counts[3]++;if(area<1)counts[4]++}
console.log(ix.length/3,start,counts)
assert.ok(counts[0]>0 && counts[3]/counts[0]<.06);
// マツ7の主枝同士が交差していた範囲。辺を共有しない面の貫通を検査。
function crossings(pos,ix,area){
  const ray=new THREE.Ray(),hit=new THREE.Vector3(),faces=[];
  function pierces(a,b){
    for(let k=0;k<3;k++){
      const p=a[k],q=a[(k+1)%3];
      ray.origin.copy(p);
      ray.direction.subVectors(q,p).normalize();
      if(ray.intersectTriangle(b[0],b[1],b[2],false,hit)&&hit.distanceToSquared(p)<p.distanceToSquared(q))return true;
    }
    return false;
  }

  for(let i=0;i<ix.length;i+=3){
    const ids=[ix[i],ix[i+1],ix[i+2]];
    const pts=ids.map(j=>new THREE.Vector3().fromBufferAttribute(pos,j));
    const box=new THREE.Box3().setFromPoints(pts);
    if(area.intersectsBox(box))faces.push({box,pts,ids});
  }
  faces.sort((a,b)=>a.box.min.x-b.box.min.x);
  let count=0;
  for(let i=0;i<faces.length;i++){
    const a=faces[i];
    for(let j=i+1;j<faces.length;j++){
      const b=faces[j];
      if(b.box.min.x>a.box.max.x)break;
      if(!a.box.intersectsBox(b.box)||a.ids.some(v=>b.ids.includes(v)))continue;
      if(pierces(a.pts,b.pts)||pierces(b.pts,a.pts))count++;
    }
  }
  return [faces.length,count];
}
const [faces,hits]=crossings(pos,ix,new THREE.Box3(new THREE.Vector3(.82,4.05,-4.75),new THREE.Vector3(2,5.05,-3.65)));
assert.ok(faces>1000);
assert.equal(hits,0);
// 地際から最初の主枝まで。板状変位で枝股の向かい合う面を突き抜けない。
const [baseFaces,baseHits]=crossings(pos,ix.subarray(start),new THREE.Box3(
  new THREE.Vector3(-2,0,-2),new THREE.Vector3(2,3,2)));
assert.ok(baseFaces>10000);
assert.equal(baseHits,0,'マツ7の下幹・枝股で貫通');
console.log('マツ7 地際と枝股',baseFaces,'面、貫通',baseHits);
// 傾きをシードで決めた形でも、同じ枝の同じ範囲と地際を調べる
{
  P.trunkForm=1;
  const q=derive(P),u=generate(q),area=new THREE.Box3(new THREE.Vector3(.82,4.05,-4.75),new THREE.Vector3(2,5.05,-3.65));
  assert.equal(u.n,t.n);
  const inside=Array.from({length:t.n},(_,i)=>i).filter(i=>area.containsPoint(v(i)));
  assert.ok(inside.length);
  const move=new THREE.Vector3();
  for(const i of inside) move.add(new THREE.Vector3(u.px[i],u.py[i],u.pz[i]).sub(v(i)));
  area.translate(move.divideScalar(inside.length));
  u.rig=windRigOf(u);
  const h=buildBranches(u,q),at=h.attributes.position,faces=h.index.array;
  const [limb,limbHits]=crossings(at,faces,area);
  const [foot,footHits]=crossings(at,faces.subarray(h.userData.junctions.start),new THREE.Box3(new THREE.Vector3(-2,0,-2),new THREE.Vector3(2,3,2)));
  console.log('マツ7 新しい傾き',u.lean.deg.toFixed(1)+'°','主枝',limb,'面、貫通',limbHits,'地際',foot,'面、貫通',footHits);
  assert.ok(limb>1000 && foot>10000);
  assert.equal(limbHits,0);
  assert.ok(footHits<=4,'地際の貫通が、傾きをシードで決めたとき（4組）より増えた');   // 残る4組は HANDOFF.md に記録
}

// 支持根の共有面は地形からの高さだけを変える。接地線、上端、重複頂点を検査。
const lift=new Function('THREE',code+'\nreturn liftPineRoots')(THREE);
function shoulder(maturity,x,z,depth=0){
  const root={ring:true,last:2,rs:[1,.5,.4],pts:[null,{x:1,y:.125-depth,z:0},{x:2.6,y:.325-depth,z:0}]};
  const trunk={rs:[1],pineMaturity:maturity};
  const soil={f:(x,y,z)=>y-.125*x},pos=[],ix=[],blend=new Set();
  for(let i=0;i<=64;i++){
    pos.push(x,.125*x+(i-4)/20,z);
    ix.push(i,i,i);
  }
  lift(trunk,soil,pos,ix,0,blend,[root]);
  const heights=[];
  for(let i=0;i<=64;i++){
    assert.equal(pos[3*i],x);
    assert.equal(pos[3*i+2],z);
    const h=pos[3*i+1]-.125*x;
    if(i) assert.ok(h>heights[i-1],'変位で上下が逆転');
    if(i<=4 || i>=60) assert.ok(Math.abs(h-(i-4)/20)<1e-9);
    heights.push(h);
  }
  return heights[12];
}
const high=shoulder(1,2,0);
assert.ok(high>shoulder(.5,2,0) && high>shoulder(1,0,2));
assert.ok(high>shoulder(1,2,0,.55));
assert.ok(high>shoulder(1,4,0) && high<1);
assert.ok(Math.abs(shoulder(0,2,0)-.4)<1e-9);
console.log('支持根の方向・接地線・年齢・高さの順序 OK');
