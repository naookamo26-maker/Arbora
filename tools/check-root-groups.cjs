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
const adults=6*Object.keys(SPECIES).length;   // 3シード × 成木の幹径2つ
assert.equal(changed,adults);
assert.ok(shorter>=12);
console.log('主根の再入が早まった成木',shorter,'/ '+adults);
console.log(Object.keys(SPECIES).length+'樹種×3シード×3幹径。主根の方位・太さ、分岐点、幼木の維持 OK',changed);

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

// ケヤキの根の先は、平面経路と分岐を保ったまま細くなり、太いまま土へ潜らない。
// 平面経路を均す処理（easeRootPaths）は止めて、先細りだけを比べる。均す処理は次の検査で見る。
const tuckOnly=new Function('THREE',code+'\neaseRootPaths=()=>{}; return growRoots;')(THREE);
// rootCreep：.25 はケヤキ（地表を長く這う。050 の rootBasis と同じ値）。0 はスギも使う、先を沈める形
for(const rootCreep of [0,.25]) for(const seed of [7,12,17,42]){
  const R=.38,p=derive({...P,...speciesDefaults('ケヤキ'),species:'ケヤキ',seed,age:50,groundRelief:0});
  const grow=rootTuck=>tuckOnly({rad:[R]},p,{pineAge:0,supports:[],rootTuck,rootCreep});
  const before=grow(0), after=grow(1), byId=new Map(after.map(r=>[r.id,r]));
  assert.equal(after.length,before.length);
  let thinner=0,mains=0;
  after.forEach((r,i)=>{
    if(r.surfaceFork) assert.ok(r.pts[0].distanceTo(byId.get(r.parent).pts[r.forkRow])<1e-6);
    r.pts.forEach((v,j)=>{
      const u=before[i].pts[j];
      assert.equal(v.x,u.x);
      assert.equal(v.z,u.z);
      assert.ok(Number.isFinite(v.y) && r.rs[j]>0 && r.rs[j]<=before[i].rs[j]+1e-9);
    });
    if(!r.y0) return;
    // 土へ入る所（背が最後に地表を切る所）の太さを比べる
    const entry=q=>{let k=-1;q.pts.forEach((v,j)=>{if(v.y+.84*q.rs[j]>0) k=j;else if(k>=0 && j>k+3) return;});return q.rs[k];};
    mains++; if(entry(r)<.75*entry(before[i])) thinner++;
  });
  assert.ok(thinner>=.75*mains,'根の先が細くならない '+seed+' '+thinner+'/'+mains);
}
console.log('ケヤキの根の先細り・平面経路と分岐位置の維持 OK');

// ケヤキの根の平面経路を均しても、高さ・太さ・各歩の長さ・分岐の接続は変わらず、かぎ形の折れ曲がりが残らない。
const ease=new Function('THREE',code+'\nreturn easeRootPaths;')(THREE);
let hooked=0;
for(const creep of [false,true]) for(const seed of [1,5,7,12,17,42]) for(const R of [.2,.38,.52]){
  const p=derive({...P,...speciesDefaults('ケヤキ'),species:'ケヤキ',seed,age:50,groundRelief:0});
  const before=growRoots({rad:[R]},p,{pineAge:0,supports:[]});
  const after=before.map(r=>({...r,pts:r.pts.map(v=>v.clone()),rs:r.rs.slice()}));
  ease(after,R,1,creep);
  const byId=new Map(after.map(r=>[r.id,r]));
  const step=(a,b)=>Math.hypot(b.x-a.x,b.z-a.z);
  // 付け根の向きからの、進む向きの最大のずれ
  const sway=r=>{
    const k=r.pts.findIndex(v=>Math.hypot(v.x,v.z)>1.3*R), axis=Math.atan2(r.pts[k].z,r.pts[k].x);
    let most=0;
    for(let i=k+1;i<r.pts.length;i++) if(step(r.pts[i-1],r.pts[i])>.01){
      const a=Math.atan2(r.pts[i].z-r.pts[i-1].z,r.pts[i].x-r.pts[i-1].x)-axis;
      most=Math.max(most,Math.abs(Math.atan2(Math.sin(a),Math.cos(a))));
    }
    return most;
  };
  after.forEach((r,i)=>{
    const old=before[i];
    assert.deepEqual(r.rs,old.rs);
    if(r.surfaceFork) assert.ok(r.pts[0].distanceTo(byId.get(r.parent).pts[r.forkRow])<1e-6);
    r.pts.forEach((v,j)=>{
      assert.equal(v.y,old.pts[j].y);
      if(j) assert.ok(Math.abs(step(r.pts[j-1],v)-step(old.pts[j-1],old.pts[j]))<1e-9);
    });
    if(!r.y0) return;
    if(sway(old)>.8) hooked++;
    assert.ok(sway(r)<=(creep ? .4 : .8)+1e-6,'根が横へ折れている '+seed+' '+R);
  });
}
assert.ok(hooked>0);
console.log('ケヤキの根の経路を均す処理 OK（直す前に大きく折れていた主根',hooked,'本）');

// 桜の成熟側根が親根を横切るとき、方位と子孫接合を補正し、若木には適用しない。
const guide=new Function('THREE',code+'\nreturn guideCherryForks;')(THREE);
const V=(x,y,z)=>new THREE.Vector3(x,y,z);
const rootFixture=()=>{const parent={id:0,parent:-1,pts:[0,1,2,3,4].map(x=>V(x,0,0)),rs:Array(5).fill(.2)};const child={id:1,parent:0,surfaceFork:1,forkRow:0,pts:[V(0,0,0),V(.3,0,.25),V(.6,0,.35),V(.9,0,.02),V(1.2,-.02,-.12)],rs:Array(5).fill(.1)};const grandchild={id:2,parent:1,pts:[child.pts[3].clone(),V(.95,-.2,.15),V(1,-.3,.2)],rs:Array(3).fill(.05)};return [parent,child,grandchild];};
const young=rootFixture(),before=rootFixture();guide(young,0);assert.deepEqual(young,before);const old=rootFixture(),mature=rootFixture();guide(mature,1);assert.deepEqual(old[0],mature[0]);assert.deepEqual(old[1].rs,mature[1].rs);assert.deepEqual(old[2].rs,mature[2].rs);assert.ok(mature[1].pts.slice(1).every(v=>v.z>=0));assert.ok(mature[1].pts.at(-1).distanceTo(old[1].pts.at(-1))>.1);assert.ok(mature[2].pts[0].distanceTo(mature[1].pts[3])<1e-10);for(let i=1;i<old[1].pts.length;i++){const step=(p,q)=>Math.hypot(p.x-q.x,p.z-q.z);assert.ok(Math.abs(step(old[1].pts[i],old[1].pts[i-1])-step(mature[1].pts[i],mature[1].pts[i-1]))<1e-10)}
console.log('サクラの成熟側根の折り返し・子孫接続・若木維持 OK');

// 埋没後に再露出した断面のみを補正し、分岐行がない地下子根も親根に追従する。
{
  const settle=new Function('THREE',code+'\nreturn settleCherryTips;')(THREE);
  const rt={id:1,parent:0,depth:1,y0:0,pts:[V(0,0,0),V(.1,0,0),V(.2,-.03,0),V(.3,-.03,0),V(.4,0,0),V(.5,-.03,0)],rs:Array(6).fill(.03)};const S={f:(x,y,z)=>y},state=new Map(),seg=4,offset=0,make=(pts,tops)=>({pos:pts.flatMap((p,i)=>Array.from({length:5},(_,j)=>[p.x+(j%2)*.005,tops[i]-(j===0?0:.01),p.z]).flat())});const pts=rt.pts.map(p=>p.clone()),A=make(pts,[.02,.02,-.015,-.015,.012,-.015]);const before=A.pos.slice();assert.ok(settle(state,rt,S,A,pts,rt.rs,0,seg,offset,1));assert.deepEqual(A.pos.slice(0,15),before.slice(0,15));assert.ok(pts[4].y<rt.pts[4].y);assert.ok(A.pos[3*(4*5)+1]<0);
const child={id:2,parent:1,depth:2,pts:[rt.pts[4].clone(),V(.42,-.04,.01),V(.44,-.08,.02)],rs:[.015,.012,.01]},cp=child.pts.map(p=>p.clone()),B=make(cp,[.002,-.01,-.03]);assert.ok(settle(state,child,S,B,cp,child.rs,0,seg,offset,1));assert.ok(cp[0].distanceTo(pts[4])<1e-10);console.log('サクラの再露出抑制・初期断面維持・地下子根追従 OK');

}
