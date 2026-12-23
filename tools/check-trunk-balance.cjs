// 幹が根元より上で太く見えないかを、全身の釣り合いで調べる。
// 部分ごとの検査（段差・傾き・UV）は通っても、枝の付け根の盛り上がりが重なると、幹の中腹が根元より太い木になる。
// 出来上がった木部を水平に切り、軸から外へ切れ目なく続く木部の広さを、円に直した半径で比べる。
//   node tools/check-trunk-balance.cjs [樹種,シード,樹齢 ...]
const fs=require('fs'), path=require('path');
const THREE=require('three');
const dir=path.join(__dirname,'../src/js');
const code=fs.readdirSync(dir).filter(n=>/^0[1-8]/.test(n)).sort().map(n=>fs.readFileSync(path.join(dir,n),'utf8')).join('\n');
const A=new Function('THREE',code+'\nreturn {P,derive,generate,buildBranches,windRigOf,speciesDefaults};')(THREE);

const cases=process.argv.length>2 ? process.argv.slice(2).map(s=>s.split(',')) :
  [12,7,17].flatMap(seed=>[20,50,100].map(age=>['ケヤキ',seed,age]));

// 軸から48方位へ半直線を伸ばし、重なった枝も含めて最初に外へ抜ける所までを木部とみなす。
function girth(P,I,y,cx,cz,reach){
  const N=48, hits=Array.from({length:N},()=>[]);
  for(let i=0;i<I.length;i+=3){
    const v=[3*I[i],3*I[i+1],3*I[i+2]], up=v.map(o=>P[o+1]>y);
    if(up[0]===up[1] && up[1]===up[2]) continue;
    const q=[];
    for(let k=0;k<3;k++){
      const a=v[k], b=v[(k+1)%3];
      if((P[a+1]>y)===(P[b+1]>y)) continue;
      const t=(y-P[a+1])/(P[b+1]-P[a+1]);
      q.push([P[a]+(P[b]-P[a])*t-cx,P[a+2]+(P[b+2]-P[a+2])*t-cz,P[a+1]>y]);
    }
    const [a,b]=q;
    if(Math.min(Math.hypot(a[0],a[1]),Math.hypot(b[0],b[1]))>reach) continue;
    for(let n=0;n<N;n++){
      const x=Math.cos(2*Math.PI*n/N), z=Math.sin(2*Math.PI*n/N), s=x*a[1]-z*a[0], e=x*b[1]-z*b[0];
      if((s>0)===(e>0)) continue;
      const t=s/(s-e), r=x*(a[0]+(b[0]-a[0])*t)+z*(a[1]+(b[1]-a[1])*t);
      if(r>0) hits[n].push([r,(s>0)===a[2]]);
    }
  }
  let area=0;
  for(const h of hits){
    if(!h.length) continue;
    h.sort((a,b)=>a[0]-b[0]);
    const out=h.at(-1)[1];
    let depth=h.reduce((sum,x)=>sum+(x[1]===out ? 1 : -1),0), r=h[0][0];
    for(const x of h){ if(depth<=0) break; depth-=x[1]===out ? 1 : -1; r=x[0]; }
    area+=r*r/N;
  }
  return Math.sqrt(area);
}

let bad=0;
for(const [species,seed,age] of cases){
  Object.assign(A.P,A.speciesDefaults(species),{species,seed:+seed,age:+age});
  const p=A.derive(A.P), T=A.generate(p);
  T.rig=A.windRigOf(T);
  const g=A.buildBranches(T,p), P=g.attributes.position.array, I=g.index.array, R=T.rad[0];
  const axis=[];
  for(let i=0;i>=0;i=T.cont[i]) axis.push(i);
  const node=axis.find(i=>T.kids[i].some(k=>k!==T.cont[i] && T.rad[k]>=.26*R));
  const fork=T.py[node];
  const center=y=>{
    const k=Math.max(1,axis.findIndex(i=>T.py[i]>=y)), a=axis[k-1], b=axis[k], t=(y-T.py[a])/(T.py[b]-T.py[a]||1);
    return [T.px[a]+(T.px[b]-T.px[a])*t,T.pz[a]+(T.pz[b]-T.pz[a])*t];
  };
  const at=y=>girth(P,I,y,...center(y),5*R);
  // 根張りの上から分かれ目の手前まで。いちばん細い所を基準に、それより上がどれだけ太るかを見る。
  let slim=Infinity, swell=0;
  for(let y=Math.min(3*R,.4*fork);y<=fork-1.2*R;y+=.15){ const r=at(y); slim=Math.min(slim,r); swell=Math.max(swell,r/slim); }
  // 分かれ目では枝へ開くぶん広がってよいが、根元の高さ0.5mより太く見えてはならない。
  const crotch=at(fork)/slim, foot=at(.5)/slim;
  // 分かれ目の上で、枝の断面積の合計が幹を大きく上回らないこと。
  let limbs=0;
  for(const h of [fork+1,fork+2.5,fork+4]){
    let area=0;
    for(let i=1;i<T.n;i++) if((T.py[T.par[i]]-h)*(T.py[i]-h)<0) area+=T.rad[i]**2;
    limbs=Math.max(limbs,area/(R*R));
  }
  const ok=swell<=1.08 && crotch<=1.25 && limbs<=1.3;
  if(!ok) bad++;
  console.log(`${ok?'OK':'NG'} ${species} ${seed}/${age}年 分かれ目${fork.toFixed(1)}m 中腹のふくらみ${swell.toFixed(3)}倍 分かれ目${crotch.toFixed(2)}倍 根元${foot.toFixed(2)}倍 枝の断面積${limbs.toFixed(2)}`);
}
if(bad){ console.error(`${bad}本で幹の釣り合いが崩れている`); process.exit(1); }
