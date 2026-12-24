const fs=require('node:fs'), assert=require('node:assert/strict');
const dir=__dirname+'/../src/js/';
const read=f=>fs.readFileSync(dir+f,'utf8');
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-6]/.test(f)).map(read).join('\n');
const shapes=read('110-leaf-shapes.js').split('const LEAFTEX')[0];
const {newTree,shortenPineSnags,simBroadleaf,viewAt,generate,derive,P,leafMatrices,speciesDefaults,pineShootGeo,speciesLeafGeo,SPECIES}=new Function('THREE',src+'\nconst MAT={custom:{}};\n'+shapes+'\nreturn {newTree,shortenPineSnags,simBroadleaf,viewAt,generate,derive,P,leafMatrices,speciesDefaults,pineShootGeo,speciesLeafGeo,SPECIES}')(require('three'));
const rest=[[0,0,0],[0,2,0],[0,5,0],[0,10,0]];
for(const species of ['マツ','サクラ','ケヤキ','スギ']){
  const settings={...P,...speciesDefaults(species),species,age:species==='マツ'?60:30,seed:4990};
  const p=derive(settings), original=generate(p);
  if(species==='マツ') assert.ok(Math.max(...original.py)>10);
  const edit=pts=>generate(derive({...settings,trunkCurveRest:rest,trunkCurve:pts}));
  const same=edit(rest);
  for(const key of ['px','py','pz']) assert.deepEqual(same[key],original[key]);
  const moved=edit([rest[0],[5,0.1,-3],rest[2],rest[3]]);
  assert.equal(original.n,moved.n);
  assert.ok(moved.px.some((x,i)=>Math.abs(x-original.px[i])>0.3));
  for(let i=0;i<moved.n;i++){
    for(const key of ['px','py','pz']){
      assert.ok(Number.isFinite(moved[key][i]));
      if(original.py[i]<original.rad[0]*1.6 && !original.order?.[i])
        assert.ok(Math.abs(moved[key][i]-original[key][i])<1e-5);
    }
  }
  const a=leafMatrices(original,p), b=leafMatrices(moved,p);
  assert.equal(a.length,b.length);
  for(let i=0;i<a.length;i++){
    assert.equal(a[i].node,b[i].node);
    for(let k=0;k<12;k++) assert.equal(a[i].elements[k],b[i].elements[k]);
    assert.ok(b[i].elements.every(Number.isFinite));
  }
  const spin=generate(derive({...settings,trunkCurveRest:rest,trunkCurve:rest,
    trunkProfile:[[0,0,0],[0,75,0],[0,-45,0],[0,35,0]]}));
  const leaves=leafMatrices(spin,p);
  assert.equal(leaves.length,a.length);
  let turned=0;
  for(let i=0;i<a.length;i++){
    const x=a[i].elements,y=leaves[i].elements;
    assert.equal(a[i].node,leaves[i].node);
    assert.ok(y.every(Number.isFinite));
    for(const k of [0,4,8]){
      assert.equal(y[k+1],x[k+1]);
      assert.ok(Math.abs(Math.hypot(y[k],y[k+2])-Math.hypot(x[k],x[k+2]))<1e-7);
    }
    if(Math.abs(x[0]-y[0])>1e-6) turned++;
  }
  assert.ok(turned>0);
  console.log(species,'葉の回転',turned,'曲げの干渉候補',moved.contacts.length);
  console.log(species,'樹高',Math.max(...original.py).toFixed(1),'葉',a.length);
}
const contacts=new Function('THREE',src+'\nreturn editedLimbContacts')(require('three'));
const base={n:5,par:[-1,0,1,0,3],rad:[.12,.1,.1,.1,.1],px:[0,-1,1,0,0],
  py:[-3,0,0,-1,1],pz:[0,0,0,1,1]};
const crossed={...base,pz:[0,0,0,0,0]};
assert.equal(contacts(base,base).length,0);
assert.ok(contacts(crossed,base).some(v=>v.length()<.01));
assert.equal(contacts(crossed,crossed).length,0);
