const fs=require("fs"),THREE=require("three");
const dir=__dirname+'/../src/js/';
const code=fs.readdirSync(dir).sort().filter(f=>/^0[1-5]/.test(f))
  .map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const {SPECIES,P,derive,speciesDefaults,growRoots,rootSurface}=new Function('THREE',code+
  '\nreturn {SPECIES,P,derive,speciesDefaults,growRoots,rootSurface}')(THREE);
const assert=require('node:assert/strict');
// 既存の骨格を同じ条件で比較し、接合位置と手動編集用の方位がずれないことを確認する。
const base=new Function('THREE',code+'\nsettleRootGroups=()=>{}; return growRoots;')(THREE);
function visible(r){
  return Math.max(...r.pts.map((v,i)=>v.y+.8*r.rs[i]>0 ? Math.hypot(v.x,v.z) : 0));
}
let changed=0, shorter=0;
for(const species of Object.keys(SPECIES)){
  const defaults=speciesDefaults(species);
  for(const seed of [defaults.seed,17,42]) for(const R of [.07,.22,.4]){
    const p=derive({...P,...defaults,species,seed,groundRelief:0});
    const t={rad:[R]}, prev=base({rad:[R]},p), next=growRoots(t,p);
    assert.equal(next.length,prev.length);
    const terrain={...p,groundRelief:.65}, S=rootSurface(terrain);
    assert.equal(Math.abs(S.height(0,0)),0);
    assert.equal(Math.abs(S.height(9,0)),0);
    const raised=growRoots({rad:[R]},terrain);
    let maxShift=0;
    raised.forEach((r,i)=>{
      assert.deepEqual(r.rs,next[i].rs);
      r.pts.forEach((v,j)=>{
        const u=next[i].pts[j];
        assert.equal(v.x,u.x);
        assert.equal(v.z,u.z);
        assert.ok(Math.abs(S.f(v.x,v.y,v.z)-u.y)<1e-8);
        assert.ok(Math.abs(r.nrm[j].length()-1)<1e-6 && r.nrm[j].y>0);
        maxShift=Math.max(maxShift,Math.abs(v.y-u.y));
      });
    });
    assert.ok(maxShift>.001);
    assert.equal(rootSurface(p).height,null);
    const byId=new Map(next.map(r=>[r.id,r]));
    if(R>.1){
      const covers=t.mainRoots.map(r=>r.flare.cover);
      assert.ok(Math.min(...covers)<Math.max(...covers));
      if(next.some((r,i)=>r.y0 && visible(r)<visible(prev[i]))) shorter++;
    }
    let sunk=false;
    next.forEach((r,i)=>{
      const old=prev[i];
      assert.deepEqual(r.rs,old.rs);
      if(r.surfaceFork) assert.ok(r.pts[0].distanceTo(byId.get(r.parent).pts[r.forkRow])<1e-6);
      r.pts.forEach((v,j)=>{
        const u=old.pts[j];
        assert.equal(v.x,u.x);
        assert.equal(v.z,u.z);
        assert.ok(v.y<=u.y && v.y>=u.y-.57*R);
        if(Math.hypot(u.x,u.z)<1.55*R||Math.abs(u.y)>1.6*R) assert.equal(u.y,v.y);
        if(u.y>v.y) sunk=true;
      });
    });
    if(R===.07) assert.ok(!sunk);
    else if(sunk) changed++;
  }
}
assert.equal(changed,24);
assert.ok(shorter>=12);
console.log('主根の再入が早まった成木',shorter,'/ 24');
console.log('4樹種×3シード×3幹径。主根の方位・太さ、分岐点、幼木の維持 OK',changed);

// マツの外根を沈めても、幹側の肩と平面経路、親子の分岐位置は動かさない。
for(const seed of [7,12,27,42]){
  const R=.4,p=derive({...P,...speciesDefaults('マツ'),species:'マツ',seed,age:60,groundRelief:0});
  const grow=pineRoom=>growRoots({rad:[R]},p,{pineAge:1,pineRoom,supports:[]});
  const before=grow(0), after=grow(1), byId=new Map(after.map(r=>[r.id,r]));
  assert.equal(after.length,before.length);
  let sunk=false;
  after.forEach((r,i)=>{
    assert.deepEqual(r.rs,before[i].rs);
    if(r.surfaceFork) assert.ok(r.pts[0].distanceTo(byId.get(r.parent).pts[r.forkRow])<1e-6);
    r.pts.forEach((v,j)=>{
      const u=before[i].pts[j];
      assert.equal(v.x,u.x);
      assert.equal(v.z,u.z);
      if(Math.hypot(v.x,v.z)<=3.45*R) assert.equal(v.y,u.y);
      assert.ok(v.y<=u.y && u.y-v.y<=.31*R+1e-8);
      if(r.y0 && u.y-v.y>.01) sunk=true;
    });
  });
  assert.ok(sunk);
}
console.log('マツの外根の再入・肩と分岐位置の維持 OK');
