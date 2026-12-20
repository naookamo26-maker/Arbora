const fs=require('fs'),THREE=require('three'),dir=__dirname+'/../src/js/';
const code=fs.readdirSync(dir).sort().filter(f=>/^0[1-8]/.test(f)).map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const {P,speciesDefaults,derive,generate,treeProject,buildBranches,windRigOf}=new Function('THREE',code+'\nreturn {P,speciesDefaults,derive,generate,treeProject,buildBranches,windRigOf}')(THREE);
Object.assign(P,speciesDefaults('マツ'),{species:'マツ',seed:7,age:60,knobby:3,veteran:true,pruneYear:40,breakage:true});
const p=derive(P),t=generate(p),v=i=>new THREE.Vector3(t.px[i],t.py[i],t.pz[i]),tr=new Set(),lines=[];
for(let j=0;j>=0;j=t.cont[j]){tr.add(j);if(j)lines.push([new THREE.Line3(v(t.par[j]),v(j)),j])}

// マツ7の鋭角な主枝。付け根の先で幹の半径と枝の半径の合計を確保する。
const assert=require('node:assert/strict');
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
function crossings(pos,ix){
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
  const area=new THREE.Box3(new THREE.Vector3(.82,4.05,-4.75),new THREE.Vector3(2,5.05,-3.65));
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
const [faces,hits]=crossings(pos,ix);
assert.ok(faces>1000);
assert.equal(hits,0);
