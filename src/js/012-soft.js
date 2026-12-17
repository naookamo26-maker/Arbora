// 基準形状の折れ線に沿った距離で重みを固定する。
function trunkWeights(points,index,radius){
  const s=[0];
  for(let i=1;i<points.length;i++)
    s.push(s[i-1]+Math.hypot(...points[i].map((v,k)=>v-points[i-1][k])));
  const reach=radius*s[s.length-1];
  return s.map((x,i)=>{
    if(!i) return 0;
    if(i===index) return 1;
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
