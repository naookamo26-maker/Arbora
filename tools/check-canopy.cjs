const fs=require('node:fs'), assert=require('node:assert/strict');
const dir=__dirname+'/../src/js/';
const read=f=>fs.readFileSync(dir+f,'utf8');
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-6]/.test(f)).map(read).join('\n');
const shapes=read('110-leaf-shapes.js').split('const LEAFTEX')[0];
const {generate,derive,P,speciesDefaults,leafMatrices}=new Function('THREE',src+'\nconst MAT={custom:{}};\n'+shapes+'\nreturn {generate,derive,P,speciesDefaults,leafMatrices}')(require('three'));
for(const [seed,age] of [[12,36],[17,36],[42,36],[12,50]]){
 const p=derive({...P,species:"ケヤキ",...speciesDefaults("ケヤキ"),seed,age}),t=generate(p);
 const points=leafMatrices(t,p).map(m=>m.elements.slice(12,15));
 const bins=Array(6).fill(0);
 for(const [x,y,z] of points) bins[Math.min(5,Math.floor(Math.hypot(x,z)/2))]++;
 console.log(seed,age,points.length,bins);
 assert.ok(bins[0]>points.length*0.01,'樹冠中央の葉が不足');
 assert.ok(bins[0]<points.length*0.15,'樹冠中央に葉が集中');
 if(process.argv[2] && age===36)fs.writeFileSync(process.argv[2]+seed+'.json',JSON.stringify(points));
}
