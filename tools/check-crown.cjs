const fs = require('node:fs');
const assert = require('node:assert/strict');
const dir = __dirname + '/../src/js/';
const code = fs.readdirSync(dir).filter(n => /^0[1-4]/.test(n)).sort()
  .map(n => fs.readFileSync(dir+n,'utf8')).join('\n');
const make = new Function('THREE',code+`
  const spread=spreadZelkova;
  return (seed,age,enabled)=>{
    spreadZelkova=enabled ? spread : ()=>{};
    // 主枝の展開そのものを比べるので、年をまたいだ形の履歴は重ねない（その年の形だけを作る）
    return shapeYear(derive({...P,species:"ケヤキ",...speciesDefaults("ケヤキ"),age,seed}));
  };`)(require('three'));
const length = (t,i,q) => Math.hypot(t.px[i]-t.px[q],t.py[i]-t.py[q],t.pz[i]-t.pz[q]);
for(const seed of [12,17,42]){
  for(const age of [8,36]){
    const a=make(seed,age,false), b=make(seed,age,true);
    assert.deepEqual(a.par,b.par);
    assert.deepEqual(a.rad,b.rad);
    for(let i=1;i<a.n;i++){
      const q=a.par[i];
      assert.ok(Math.abs(length(a,i,q)-length(b,i,q))<1e-6);
    }
    const width=t=>Math.max(...t.px)-Math.min(...t.px);
    if(age===8) assert.deepEqual(a.px,b.px);
    else {
      assert.ok(width(b)>width(a));
      console.log(seed,width(a).toFixed(2),width(b).toFixed(2));
    }
  }
}
// 成木を見た後でも、若木の骨格を同じ座標で再現できること。
const young=make(12,18,true);
const adult=make(12,36,true);
for(const [age,reference] of [[18,young],[36,adult]]){
  const replay=make(12,age,true);
  for(const key of ['px','py','pz','rad','par']) assert.deepEqual(replay[key],reference[key]);
}
console.log('巻き戻し・再成長 OK');
// 主軸候補の交代を年次シミュレーションで検査する。
const history = new Function('THREE',code+`
  return seed=>{
    const p=derive({...P,species:"ケヤキ",...speciesDefaults("ケヤキ"),seed}).sim;
    let st;
    const leaders=new Set();
    for(let year=1;year<=36;year++){
      st=simBroadleaf(p,year,st);
      if(st.leader!==undefined) leaders.add(st.leader);
    }
    const T=st.T, heights=[];
    for(let i=0;i<T.par.length;i++){
      if(T.ord[i]===1 && T.ord[T.par[i]]===0 && T.dead[i]===Infinity)
        heights.push(T.py[T.par[i]]);
    }
    return {leaders:leaders.size,heights};
  };
`)(require('three'));
for(const seed of [12,17,42]){
  const {leaders,heights}=history(seed);
  assert.ok(leaders>=2,'主軸の交代');
  assert.equal(new Set(heights).size,heights.length,'同一節の主枝が重複');
  assert.ok(Math.max(...heights)-Math.min(...heights)>1,'主枝の発生位置が集中');
  console.log(seed,'主枝の高さ',heights.map(h=>h.toFixed(1)));
}
console.log('主軸の交代 OK');
