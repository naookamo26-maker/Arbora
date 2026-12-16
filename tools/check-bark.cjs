const fs=require('node:fs'), assert=require('node:assert/strict');
const src=fs.readFileSync(__dirname+'/../src/js/100-materials.js','utf8');
const bark=new Function(src.slice(src.indexOf('function BARK2_FACTORY'),src.indexOf('const BARK2 ='))+'return BARK2_FACTORY()')();
for(const name of ['keyaki','sakura','matsu','sugi']){
  const R=process.argv[2]?512:128;
  const {C,N,O}=bark.build(name,R);
  for(const data of [C,N,O]) assert.equal(data.length,R*R*4);
  let mean=0,contrast=0;
  for(let i=0;i<C.length;i+=4){
    assert.equal(C[i+3],255);
    assert.ok(N[i+2]>=127 && O[i+1]>0);
    mean+=C[i]; contrast+=C[i]**2;
  }
  assert.ok(contrast/R**2-(mean/R**2)**2>10);
  if(process.argv[2]) fs.writeFileSync(process.argv[2]+name+'.rgba',C);
  console.log(name,'OK');
}
