// 追加の減径処理だけを比較し、長く細い枝と細枝の保護、連続する二股を検証する。
const fs=require('node:fs'),assert=require('node:assert/strict');
const dir=__dirname+'/../src/js/';
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-6]/.test(f)).map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const {generate,derive,P,speciesDefaults}=new Function('THREE','check',src+`
  const refine=refineCherryDiameter;
  refineCherryDiameter=(t,m)=>{ const prev=t.rad.slice(); refine(t,m); check(t,prev,m); };
  // generate は形の履歴のために前の年の分も呼ぶ。数の確認は最後（その樹齢）の呼び出しだけで行う
  return {generate,derive,P,speciesDefaults};
`)(require('three'),check);
let seed;
let last=null;
function check(t,prev,m){ last=[{...t,rad:t.rad.slice(),px:t.px.slice(),py:t.py.slice(),pz:t.pz.slice(),kids:t.kids.map(k=>k.slice())},prev,m]; }   // 呼ばれた時点の値を控える
function verify(t,prev,m){
  const {px,py,pz,par,kids,rad}=t, reach=new Float64Array(rad.length);
  let protectedCount=0,reduced=0;
  assert.equal(rad[0],prev[0]);
  for(let i=rad.length-1;i>0;i--){
    const q=par[i], length=reach[i]+Math.hypot(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]);
    reach[q]=Math.max(reach[q],length);
    assert.ok(rad[i]>0 && rad[i]<=rad[q] && rad[i]<=prev[i]);
    if(prev[i]<=.065*m) assert.equal(rad[i],prev[i]);
    if(length>=1.5 && length*m>=80*prev[i]){
      assert.equal(rad[i],prev[i]);
      protectedCount++;
    }
    if(rad[i]<prev[i]*.98) reduced++;
    if(kids[i].length>1){
      const ratio=r=>kids[i].reduce((sum,j)=>sum+(r[j]/r[i])**2,0);
      assert.ok(ratio(rad)<=Math.max(1.10,ratio(prev))+1e-5);
    }
  }
  assert.ok(protectedCount && reduced);
  console.log(seed,'長枝の保護節数',protectedCount,'2%以上の減径節数',reduced);
}
for(seed of [7784,12,17]){
  const species='サクラ';
  generate(derive({...P,...speciesDefaults(species),species,seed}));
  verify(...last);
}
