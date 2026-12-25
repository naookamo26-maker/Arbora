const fs=require('fs'), assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/../dist/arbora-offline.html','utf8');
const src=JSON.parse(html.match(/^const MESH_WORKER = (.+);$/m)[1]).src;
let result;
const run=new Function('postMessage','onmessage',src+fs.readFileSync(__dirname+'/../src/js/091-ground.js','utf8')+'\nreturn {P,onmessage,speciesDefaults,surfaceGeometry,groundHeight}')((d,b)=>{if(!d.ready) result=structuredClone(d,{transfer:b})});
for(const species of ['ケヤキ','サクラ','マツ','スギ','モミジ']){
  for(let id=0;id<8;id++){
    const p={...run.P,...run.speciesDefaults(species),species,seed:7784+id,age:20,blossom:id%2===0};
    run.onmessage({data:{thumb:true,id,p,leaf:true}});
    assert.equal(result.error,undefined);
    assert.equal(result.id,id);
    assert.ok(result.seg.length && result.leaves.length && result.leaves.every(Number.isFinite));
  }
  console.log(species,8);
}
for(const groundRelief of [0,.65]){
  const g=run.surfaceGeometry(run.groundHeight({groundRelief,seed:7784}));
  const {position:v,uv}=g.attributes, ix=g.index.array;
  let area=0;
  for(let i=0;i<ix.length;i+=3){
    const a=ix[i],b=ix[i+1],c=ix[i+2];
    const d=(v.getZ(b)-v.getZ(a))*(v.getX(c)-v.getX(a))-(v.getX(b)-v.getX(a))*(v.getZ(c)-v.getZ(a));
    assert.ok(d>0);
    area+=d/2;
    assert.equal(uv.getX(a),v.getX(a)/4);
    assert.equal(uv.getY(a),-v.getZ(a)/4);
  }
  assert.ok(Math.abs(area-9000000)<.1);
  console.log(groundRelief,ix.length/3,area);
}
