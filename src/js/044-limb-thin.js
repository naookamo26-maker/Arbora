/* ---------- 枝ごとに花・葉と小枝を減らす ----------
   P.limbEdits の leaf（花・葉の量の倍率）と twig（残す小枝の割合）。選んだ枝と、その先の枝に効く。
   先の枝にも編集があるときは、続けて掛ける。
   小枝は、太い枝や選べる枝から出た細い側枝を、先まで丸ごと1本として扱う。割合が下がるほど落ちる小枝が増えるだけで、
   残る小枝は入れ替わらない。近くの小枝をまとめて落とし、花の房と房の間に空を見せる。枝の続きは残すので、切り口はできない */
const TWIG_RAD=.02;   // 小枝とみなす付け根の半径の上限（m）
function thinLimbs(B,M,edits){
  const {n,par,cont,key,rad}=B, {gone,gain}=M, {px,py,pz}=B.rest, at=new Map();
  for(let i=1;i<n;i++) if(key[i]>=0) at.set(key[i],i);
  const starts=new Set(edits.map(e=>at.get(e.id)));   // 手で直した枝は、ほかの枝の小枝としては落とさない
  const jobs=edits.filter(e=>e.leaf!==1 || e.twig<1).map(e=>({e,start:e.id ? at.get(e.id) : cont[0]})).filter(j=>j.start>0).sort((a,b)=>a.start-b.start);
  for(const {e,start} of jobs){
    // unit：小枝の番号（付け根の節）。0 は小枝ではない所、-1 は選んだ枝の外
    const unit=new Int32Array(n).fill(-1), long=new Map(), holds=new Uint8Array(n);
    for(const s of starts) for(let q=par[s];q>0 && !holds[q];q=par[q]) holds[q]=1;
    unit[start]=0;
    for(let i=start;i<n;i++){
      const q=par[i];
      if(i!==start){ if(unit[q]<0) continue; unit[i]=unit[q] || (cont[q]!==i && rad[i]<TWIG_RAD && !holds[i] && !starts.has(i) ? i : 0); }
      gain[i]*=e.leaf;
      if(unit[i] && !gone[i]) long.set(unit[i],(long.get(unit[i])||0)+Math.hypot(B.px[i]-B.px[q],B.py[i]-B.py[q],B.pz[i]-B.pz[q]));
    }
    if(e.twig>=1) continue;
    const wave=i=>Math.sin(3.1*px[i]+1.7*Math.sin(2.3*py[i]+pz[i]))*Math.sin(2.7*pz[i]+1.3*Math.sin(2.9*px[i]-py[i]));
    const order=[...long.keys()].map(i=>({i,score:wave(i)+1.1*rng(e.seed*13+(key[i]>=0 ? key[i] : i)*31)()})).sort((a,b)=>a.score-b.score || a.i-b.i);
    let rest=(1-e.twig)*[...long.values()].reduce((s,x)=>s+x,0);
    const drop=new Set();
    for(const {i} of order){ if(rest<.5*long.get(i)) break; rest-=long.get(i); drop.add(i); }
    for(let i=start;i<n;i++) if(drop.has(unit[i])) gone[i]=1;
  }
}
