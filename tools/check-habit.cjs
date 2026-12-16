const fs=require('node:fs'), assert=require('node:assert/strict');
const dir=__dirname+'/../src/js/';
const read=f=>fs.readFileSync(dir+f,'utf8');
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-6]/.test(f)).map(read).join('\n');
const shapes=read('110-leaf-shapes.js').split('const LEAFTEX')[0];
const {generate,derive,P,leafMatrices,speciesDefaults,pineShootGeo,speciesLeafGeo,SPECIES}=new Function('THREE',src+'\nconst MAT={custom:{}};\n'+shapes+'\nreturn {generate,derive,P,leafMatrices,speciesDefaults,pineShootGeo,speciesLeafGeo,SPECIES}')(require('three'));
// 二葉の基部を共有し、先端は分かれる。
const needles=pineShootGeo().attributes.position;
for(let i=0;i<54;i+=6){
  assert.equal(needles.getY(i),needles.getY(i+3));
  assert.ok(Math.hypot(needles.getX(i+2)-needles.getX(i+5),needles.getZ(i+2)-needles.getZ(i+5))>0);
}
for(const species of ['サクラ','マツ']){
  const defaults=speciesDefaults(species);
  for(const seed of [defaults.seed,12,17]){
    const p=derive({...P,...defaults,species,seed}),t=generate(p);
    const top=Math.max(...t.py), width=Math.max(...t.px)-Math.min(...t.px);
    assert.equal(Math.min(...t.py),0);
    if(species==='サクラ'){
      assert.ok(width>top);
      const forks=t.py.filter((_,i)=>t.order[i]===1 && t.order[t.par[i]]===0);
      assert.ok(forks.length>=2 && Math.min(...forks)<3.5);
    }
    if(species==='マツ'){
      assert.ok(t.rad[0]*2>0.90 && t.rad[0]*2<0.96);
      assert.ok(Math.min(...t.rad)<0.006);
      for(let i=1;i<t.n;i++) assert.ok(t.rad[i]<=t.rad[t.par[i]]);
    }else{
      const bloom={...p,blossom:true};
      const geo=speciesLeafGeo(SPECIES[species],bloom);
      assert.ok(geo.attributes.color && geo.attributes.normal.array.every(Number.isFinite));
      const flowers=leafMatrices(t,bloom);
      assert.ok(flowers.length>0 && flowers.length*geo.attributes.position.count/3<1450000);
      assert.ok(flowers.every(m=>m.elements.every(Number.isFinite)));
      assert.notEqual(geo,speciesLeafGeo(SPECIES[species],p));
    }
    const leaves=leafMatrices(t,p);
    assert.ok(leaves.length>0);
    for(const m of leaves){
      const i=m.node, q=t.par[i];
      if(species==='マツ') assert.ok(t.young[i]<=p.leafYears);
      // 房の基部は、短縮後の節間から外れない。
      for(const [axis,k] of [[t.px,12],[t.py,13],[t.pz,14]]){
        const v=m.elements[k];
        assert.ok(v>=Math.min(axis[i],axis[q])-1e-7 && v<=Math.max(axis[i],axis[q])+1e-7);
      }
    }
    console.log(species,seed,'樹高',top.toFixed(1),'幅',width.toFixed(1));
  }
}
