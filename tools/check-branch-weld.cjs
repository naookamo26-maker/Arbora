// スギの枝が幹の面とひとつながりになっていることを確認する（053-weld-branches.js）。
// 一体の面に開いた辺・重なった辺がなく、UVが裏返らず、太めの枝の大半が頂点を共有してつながること。
// 使い方：node tools/check-branch-weld.cjs [シード,樹齢 ...]
const assert=require('node:assert/strict'), fs=require('node:fs'), THREE=require('three');
const dir=__dirname+'/../src/js/';
const code=fs.readdirSync(dir).filter(n=>/^0[1-8]/.test(n)).sort().map(n=>fs.readFileSync(dir+n,'utf8')).join('\n');
const app=new Function('THREE',code+';return {P,speciesDefaults,derive,generate,windRigOf,buildBranches};')(THREE);
const list=process.argv.length>2 ? process.argv.slice(2) : ['7,15','3,30','7,60'];
for(const item of list){
  const [seed,age]=item.split(',').map(Number);
  const p=app.derive({...app.P,...app.speciesDefaults('スギ'),species:'スギ',seed,age}), tree=app.generate(p);
  tree.rig=app.windRigOf(tree);
  const g=app.buildBranches(tree,p,{barkAtlas:false,barkStages:true}), J=g.userData.junctions;
  const ix=g.index.array, n=g.attributes.position.count, edges=new Map();
  for(let i=J.start;i<ix.length;i+=3) for(let k=0;k<3;k++){
    const a=ix[i+k], b=ix[i+(k+1)%3], key=Math.min(a,b)*n+Math.max(a,b), sign=a<b ? 1 : -1;
    if(edges.has(key)) assert.equal(edges.get(key),-sign,'辺の重複または面の向きの不一致');
    edges.set(key,edges.has(key) ? 0 : sign);
  }
  assert.ok([...edges.values()].every(v=>v===0),'開いた辺');
  let turned=0;
  for(const [,u] of J.charts) if(!((u[2]-u[0])*(u[5]-u[1])-(u[4]-u[0])*(u[3]-u[1])>0)) turned++;
  assert.equal(turned,0,'UVの裏返り');
  const share=J.welded/(J.welded+J.inserted);
  console.log('スギ',seed,age,'つながった枝',J.welded,'差し込みのまま',J.inserted,'面',ix.length/3);
  assert.ok(share>.8,'幹の面とつながった枝が少ない');
}
