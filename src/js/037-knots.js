/* ---------- 枝の節：場所と大きさ ----------
   面を作るのは 053-knots。
   側枝が枯れ落ちた所は、跡を包んで太るので枝がふくらみ、表面に目の形の跡が残る。
   太りは横だけに進むため、跡の高さは落ちた枝の太さのまま、幅だけが年とともに広がって浅くなる（ブナの枝跡の調査）。
   それでも多くの跡は丸に近い。幅と高さの比は、モンゴリナラの実測の平均（約1.04）に合わせ、古い跡だけ横に伸ばす。
   場所は、広葉樹とマツでは成長計算の節の番号（T.src）から決めるので、樹齢を変えても枝を編集しても同じ所に残る。
   スギは枯れ上がった段の跡（T.scars）を使う。量は「幹と枝の節・うねり」（knobby）で変える。 */
// chance：1つの節に跡が残る割合、ring：同じ高さに並ぶ数の上限（マツは輪生）、size：落ちた枝の太さ（残る枝に対する比）、
// swell：節の所で枝全体が太る割合、mound：跡のふくらみ、lip：巻き込んだ縁、pit：くぼみ、brow：上に残る八の字のしわ（どれも落ちた枝の半径に対する比）
const KNOT_LOOK={
  'サクラ':{chance:.60,ring:1,size:[.30,.30],swell:.10,mound:.66,lip:.56,pit:1.00,brow:.12},
  'ケヤキ':{chance:.36,ring:1,size:[.26,.28],swell:.06,mound:.40,lip:.46,pit:.84,brow:.26},
  'モミジ':{chance:.36,ring:1,size:[.26,.28],swell:.06,mound:.40,lip:.46,pit:.80,brow:.26},
  'マツ':{chance:.70,ring:3,size:[.26,.28],swell:.08,mound:.60,lip:.58,pit:.95,brow:0},
  'スギ':{chance:1,ring:1,size:[0,0],swell:.012,mound:.42,lip:.40,pit:.90,brow:.12},
};
function placeKnots(T,p){
  const look=KNOT_LOOK[p.species], base=speciesDefaults(p.species).knobby, out=[];
  const gain=Math.min(1.8,Math.sqrt((p.knobby??base)/base));
  if(!look || !gain) return out;
  const {px,py,pz,rad,par,cont,kids}=T, smooth=THREE.MathUtils.smoothstep, marked=new Set(T.scars.map(a=>a.node));
  const V=i=>new THREE.Vector3(px[i],py[i],pz[i]);
  // years：跡ができてからの年数、age：その節の年齢。跡ができたときの太さから、広がりと埋もれ方を求める
  // share：同じ高さに並ぶ跡で、枝全体のふくらみを分け合う割合
  function add(center,axis,dir,r,limb,turn,years,age,show,share=1){
    const stretch=Math.min(2.4,Math.pow(age/Math.max(1,age-years),.8)), closed=smooth(years,2,8+260*limb);
    const fresh=1-.45*smooth(stretch,1.3,2.4);   // 太るほど浅くなる
    const amount=gain*show*fresh;
    if(amount<.06) return;
    const wide=1.05*limb*Math.min(1.5,.72+.21*stretch), at=center.clone().addScaledVector(dir,r);
    // 跡どうしが重なると、ふくらみが足されて樹皮が伸びる
    if(out.some(k=>k.at.distanceTo(at)<1.1*(k.wide+wide))) return;
    out.push({center:center.toArray(),axis:axis.toArray(),out:dir.toArray(),at,R:r,limb,turn,wide,closed,amount,share});
  }
  if(p.conifer){
    for(const a of T.scars){
      const i=a.node, q=cont[i];
      if(q<0 || par[i]<0 || py[i]<.6) continue;
      const axis=V(q).sub(V(par[i])).normalize(), dir=new THREE.Vector3(a.x,a.y,a.z);
      dir.addScaledVector(axis,-dir.dot(axis)).normalize();
      add(V(i),axis,dir,rad[i],Math.min(.03,.010+.0011*a.life),a.id*2.399%6.283,p.age-a.year,p.age-a.year+a.life,smooth(p.age-a.year,0,4));
    }
    return out;
  }
  const src=T.src;
  if(!src || !T.young) return out;
  for(let i=1;i<T.n;i++){
    const q=par[i], next=cont[i], r=rad[i];
    if(next<0 || r<.011 || !(src[i]>=0) || py[i]<.5 || T.deadWood?.has(i) || T.broken?.has(next)) continue;
    const R=rng(p.seed*9176+src[i]*7919), pick=R(), shift=R()-.5, count=1+Math.floor(look.ring*R()), turn=2*Math.PI*R();
    // 幹には、成長の記録から付けた大きな枝跡（053-weather）がある。重ならないように減らす
    const trunk=smooth(r,.6*rad[0],.8*rad[0]);
    if(pick>look.chance*(1-.5*trunk) || marked.has(i)) continue;
    // 太い分かれ目は、それ自体がふくらんでいるので付けない
    if([q,i,next].some(k=>kids[k].some(c=>c!==cont[k] && rad[c]>.45*rad[k]))) continue;
    const A=V(i), B=V(next), axis=B.clone().sub(V(q)).normalize(), length=A.distanceTo(B);
    if(B.clone().sub(A).normalize().dot(A.clone().sub(V(q)).normalize())<.8) continue;   // 急な曲がりの途中は、面が混み合うので避ける
    // マツは年ごとの節に枝が輪になって付く。ほかの樹種は節の間にも散らす
    const center=look.ring>1 ? A : shift>0 ? A.lerp(B,.9*shift) : A.lerp(V(q),-.9*shift);
    const side=new THREE.Vector3(0,1,0).cross(axis);
    if(side.lengthSq()<.01) side.set(1,0,0).cross(axis);
    side.normalize();
    const up=axis.clone().cross(side), age=T.young[i];
    for(let k=0;k<count;k++){
      const a=turn+2*Math.PI*(k+.5*(R()-.5))/count, size=look.size[0]+look.size[1]*R()**1.6, gone=.15+.7*R(), small=k ? .6+.4*R() : 1;
      const dir=up.clone().multiplyScalar(Math.cos(a)).addScaledVector(side,Math.sin(a));
      if([i,next].some(j=>kids[j].some(c=>c!==cont[j] && V(c).sub(V(j)).normalize().dot(dir)>.35))) continue;
      const years=gone*age, then=r*Math.pow(1-gone,.5);
      add(center,axis,dir,r,Math.min(.045,size*small*Math.min(r,1.3*then)),a,years,age,smooth(age,3,8)*smooth(r,.011,.018)*(k ? .85 : 1),1/count);
    }
  }
  return out;
}
