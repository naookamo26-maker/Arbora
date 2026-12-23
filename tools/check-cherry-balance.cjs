// サクラの樹冠の釣り合いを調べる。
// 1. 1本だけ遠くへ突き出す枝がない（方位12等分の枝先の届く距離で、最大 / 中央値）
// 2. 枝先が地面近くまで垂れない
// 使い方: node tools/check-cherry-balance.cjs [シード,樹齢 ...]
const fs=require('fs'),path=require('path'),THREE=require('three');
const dir=path.join(__dirname,'../src/js');
const code=fs.readdirSync(dir).filter(n=>/^0[1-8]/.test(n)).sort().map(n=>fs.readFileSync(path.join(dir,n),'utf8')).join('\n');
const app=new Function('THREE',code+';return {P,speciesDefaults,derive,generate}')(THREE);
const REACH=1.4, LOW=1.2;
const cases=process.argv.length>2 ? process.argv.slice(2)
  : ['9464,76','8967,76','303,76','42,100','957,76','1371,76','5338,67','4943,83','1423,99','7784,50','2718,30'];
let failed=0;
for(const c of cases){
  const [seed,age]=c.split(',').map(Number);
  const T=app.generate(app.derive({...app.P,...app.speciesDefaults('サクラ'),species:'サクラ',seed,age}));
  let f=0; while(T.cont[f]>=0 && T.py[f]<1.6) f=T.cont[f];
  const bins=Array.from({length:12},()=>[]); let low=Infinity;
  for(let i=1;i<T.n;i++) if(!T.kids[i].length){
    const x=T.px[i]-T.px[f], z=T.pz[i]-T.pz[f];
    bins[Math.floor((Math.atan2(z,x)/(2*Math.PI)+1)*12)%12].push(Math.hypot(x,z));
    low=Math.min(low,T.py[i]);
  }
  const reach=bins.map(b=>{ b.sort((p,q)=>p-q); return b.length>4 ? b[Math.floor(b.length*.95)] : 0; }).sort((a,b)=>a-b);
  const ratio=reach[11]/reach[6], ok=ratio<=REACH && low>=LOW;
  if(!ok) failed++;
  console.log(`${ok?'OK':'NG'} シード${seed} ${age}年: 届く距離の最大/中央値 ${ratio.toFixed(2)}（上限${REACH}）、枝先の下端 ${low.toFixed(1)} m（下限${LOW}）`);
}
if(failed) process.exit(1);
