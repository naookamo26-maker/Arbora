const fs=require('node:fs'), assert=require('node:assert/strict');
const dir=__dirname+'/../src/js/';
const read=f=>fs.readFileSync(dir+f,'utf8');
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-6]/.test(f)).map(read).join('\n');
const shapes=read('110-leaf-shapes.js').split('const LEAFTEX')[0];
const {newTree,shortenPineSnags,simBroadleaf,viewAt,generate,derive,P,leafMatrices,speciesDefaults,pineShootGeo,speciesLeafGeo,SPECIES}=new Function('THREE',src+'\nconst MAT={custom:{}};\n'+shapes+'\nreturn {newTree,shortenPineSnags,simBroadleaf,viewAt,generate,derive,P,leafMatrices,speciesDefaults,pineShootGeo,speciesLeafGeo,SPECIES}')(require('three'));
const rest=[[0,0,0],[0,2,0],[0,5,0],[0,10,0]];
for(const species of ['マツ','サクラ','ケヤキ','スギ','モミジ']){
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
  // 満開の桜の枝先に付く1つ目の花の小枝だけは、曲げた後の枝の延長へ向く（060）。ほかは向きも大きさも変わらない
  const tips=new Set(); let straight=1;
  if(p.blossom && species==='サクラ') a.forEach((m,i)=>{ if(!original.kids[m.node].length && a[i-1]?.node!==m.node) tips.add(i); });
  for(let i=0;i<a.length;i++){
    assert.equal(a[i].node,b[i].node);
    if(tips.has(i)) for(const [tree,{node,elements:e}] of [[original,a[i]],[moved,b[i]]]){
      const q=tree.par[node], v=['px','py','pz'].map(key=>tree[key][node]-tree[key][q]);
      straight=Math.min(straight,(e[4]*v[0]+e[5]*v[1]+e[6]*v[2])/Math.hypot(...v)/Math.hypot(e[4],e[5],e[6]));
      for(const k of [0,4,8]) assert.ok(Math.abs(Math.hypot(...e.slice(k,k+3))-Math.hypot(...a[i].elements.slice(k,k+3)))<1e-7);
    }
    else for(let k=0;k<12;k++) assert.equal(a[i].elements[k],b[i].elements[k]);
    assert.ok(b[i].elements.every(Number.isFinite));
  }
  if(species==='サクラ'){
    console.log('枝先の花の小枝',tips.size,'枝の延長とのずれ',(Math.acos(straight)*180/Math.PI).toFixed(0)+'度まで');
    // 横への開き .2 と垂れ leafDroop が重なっても、ずれは asin(.2+leafDroop) まで
    assert.ok(tips.size>0 && straight>Math.sqrt(1-(.2+p.leafDroop)**2)-1e-6,'枝先の花の小枝が、曲げた後の枝の延長を向いていない');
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
      if(tips.has(i)) assert.ok(Math.abs(y[k+1]-x[k+1])<1e-7);   // 枝の向きを回して戻すので、丸めの分だけ違う
      else assert.equal(y[k+1],x[k+1]);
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
