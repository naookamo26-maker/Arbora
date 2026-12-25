// ケヤキとモミジの小枝が途中で急に折れたり、下を向いた枝がかぎ形に上へ向き直ったりしないことを、いくつかのシードと樹齢で確かめる。
const assert=require('node:assert/strict'), fs=require('node:fs'), dir=__dirname+'/../src/js/';
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-6]/.test(f)).map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const {generate,derive,P,speciesDefaults}=new Function('THREE',src+'\nreturn {generate,derive,P,speciesDefaults}')(require('three'));
const DEG=180/Math.PI;
// モミジは、枝先を棚へ寄せる段差の分だけ多めに許す
for(const [species,sharpest,hooked] of [['ケヤキ',1,1.2],['モミジ',2,2.5]]) for(const [seed,age] of [[12,50],[5,50],[7,20],[42,80],[12,100]]){
  const T=generate(derive({...P,...speciesDefaults(species),species,seed,age}));
  const way=Array.from({length:T.n},(_,i)=>{
    const q=T.par[i]; if(q<0) return [0,1,0];
    const d=[T.px[i]-T.px[q],T.py[i]-T.py[q],T.pz[i]-T.pz[q]], l=Math.hypot(...d)||1;
    return d.map(v=>v/l);
  });
  let joints=0, sharp=0, hooks=0;
  for(let i=1;i<T.n;i++){
    const q=T.par[i];
    if(q<1 || T.rad[i]>=.02 || T.cont[q]!==i) continue;
    joints++;
    if(Math.acos(Math.min(1,way[i].reduce((s,v,k)=>s+v*way[q][k],0)))*DEG>45) sharp++;
    // 続きの枝を4節さかのぼる間に、上向きの成分が0.75以上増えていたら、かぎ形とみなす
    for(let k=q,s=0;s<4 && k>0;s++,k=T.par[k]){
      if(way[i][1]-way[k][1]>.75){ hooks++; break; }
      if(T.cont[T.par[k]]!==k) break;
    }
  }
  const s=100*sharp/joints, h=100*hooks/joints;
  console.log(`${species} シード${seed}・${age}年：45度を超える折れ ${s.toFixed(2)}%、かぎ形 ${h.toFixed(2)}%`);
  assert.ok(joints>500 && s<sharpest && h<hooked,`${species}の小枝の折れ シード${seed}・${age}年`);
}
