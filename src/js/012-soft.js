// 基準形状の折れ線に沿った距離で重みを固定する。pull は点を引いたときに動く範囲（全長に対する%）：back は根元側、front は先側、carry なら先側はすべて同じだけ動く
function trunkWeights(points,index,pull){
  const s=[0];
  for(let i=1;i<points.length;i++)
    s.push(s[i-1]+Math.hypot(...points[i].map((v,k)=>v-points[i-1][k])));
  return s.map((x,i)=>{
    if(!i) return 0;
    if(i===index) return 1;
    if(i>index && pull.carry) return 1;
    const reach=(i<index ? pull.back : pull.front)/100*s[s.length-1];
    if(!reach) return 0;
    const t=Math.max(0,1-Math.abs(x-s[index])/reach);
    return t*t*(3-2*t);
  });
}
function moveTrunk(points,weights,delta){
  return points.map((q,i)=>!weights[i]?q.slice():q.map((v,k)=>{
    const change=delta[k]*weights[i];
    return +(k===1?Math.max(Math.min(v,.1),v+change):v+change).toFixed(4);
  }));
}

// 隣接点を結ぶ線からのずれを増減。区間の長さが異なる直線上の点は動かさない。
function adjustTrunkBend(points,selected,pins,factor){
  return points.map((p,i)=>{
    if(!i || i===points.length-1 || !selected.has(i) || pins.includes(i)) return p;
    const a=points[i-1], b=points[i+1];
    const distance=q=>Math.hypot(...p.map((v,k)=>v-q[k]));
    const l=distance(a), r=distance(b);
    if(Math.min(l,r)<.001) return p;
    return p.map((v,k)=>{
      const center=a[k]+(b[k]-a[k])*l/(l+r);
      const x=v+(v-center)*factor;
      return +(k===1?Math.max(Math.min(v,.1),x):x).toFixed(6);
    });
  });
}
