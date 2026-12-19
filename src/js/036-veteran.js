// その年の下枝を一つ剪定。主軸・大きな二股は残し、翌年から光と成長に反映する。
function pruneLowerLimb(T,year){
  const count=new Uint32Array(T.par.length);
  for(let i=count.length-1;i>0;i--) if(T.dead[i]===Infinity) count[T.par[i]]+=++count[i];
  let best=0,cut;
  for(let i=1;i<count.length;i++){
    const q=T.par[i];
    if(T.ord[i]!==T.ord[q]+1 || T.ord[i]>2 || year-T.born[i]<4 ||
       count[i]<3 || count[i]>.12*count[0] || T.py[q]<.75 || T.broken?.has(q)) continue;
    const score=Math.sqrt(count[i])/(1+T.py[q])**2;
    if(score>best){best=score;cut=i;}
  }
  if(!cut) return;
  T.pruned=cut;
  const stack=[cut];
  while(stack.length){
    const i=stack.pop();
    if(T.dead[i]!==Infinity) continue;
    T.dead[i]=year;
    stack.push(...T.kids[i]);
  }
}

function remapScars(T,map){
  return (T.scars||[]).filter(a=>map[a.node]>=0).map(a=>({...a,node:map[a.node]}));
}

// 造形用の近似。発生年と生存期間を固定し、小傷は早く閉じ、大傷では巻き込みと腐朽が競合する。
function woundState(a,p){
  const elapsed=p.age-a.year, smooth=THREE.MathUtils.smoothstep;
  const strength=smooth(a.life,4,21);
  const close=smooth(elapsed,0,9+35*strength);
  const decay=(a.pruned ? .3 : 1)*smooth(a.life,10,20)*smooth(elapsed,9,33)*
    (p.species==='サクラ'?1:p.species==='ケヤキ' ? .8 : .5);
  const opening=1-close*(.96-.66*decay);
  return {elapsed,strength,close,decay,opening};
}

function ageWood(T,p){
  const V=i=>new THREE.Vector3(T.px[i],T.py[i],T.pz[i]);
  const sites=[], deadWood=new Map(), sprouts=new Set();
  T.liveNodeCount=T.n; T.wounds=sites; T.deadWood=deadWood; T.sprouts=sprouts;
  const cuts=T.scars.slice().sort((a,b)=>Number(b.pruned)-Number(a.pruned) ||
    T.rad[b.node]*b.life-T.rad[a.node]*a.life);
  for(const a of cuts){
    const i=a.node,r=T.rad[i];
    if(T.par[i]<0 || T.cont[i]<0 || r<(a.pruned ? .03 : .065) || T.py[i]<Math.max(.55,1.7*r)) continue;
    const axis=V(T.cont[i]).sub(V(T.par[i])).normalize();
    const out=new THREE.Vector3(a.x,a.y,a.z);
    out.addScaledVector(axis,-out.dot(axis));
    if(out.lengthSq()<.03) continue;
    out.normalize();
    const state=woundState(a,p);
    const size=Math.min(r*(.28+.36*state.strength),.028+.009*a.life);
    const center=V(i).addScaledVector(out,r);
    if(sites.some(w=>center.distanceTo(w.center)<1.65*(size+w.size))) continue;
    if(!a.pruned && T.kids[i].some(k=>k!==T.cont[i] && V(k).sub(V(i)).normalize().dot(out)>.78)) continue;
    sites.push({...a,...state,center,out,axis,size});
    if(sites.length===10) break;
  }
  // 骨格を後から延長。生枝の太さ、成長の乱数列、元の節番号を保つ。
  const radii=[],next=[];
  function add(q,pt,r,dead,continuation){
    const j=T.n++,d=pt.clone().sub(V(q)).normalize();
    T.par.push(q); T.kids[q].push(j); T.kids.push([]);
    for(const k of ['x','y','z']){
      T['p'+k].push(pt[k]); T['d'+k].push(d[k]);
      if(T.leafRest){
        T.leafRest['p'+k].push(pt[k]); T.leafRest['d'+k].push(d[k]);
      }
    }
    if(continuation) next[q-T.rad.length]=j;
    next.push(-1); radii.push(r);
    T.order?.push(T.order[q]+(continuation?0:1));
    T.young?.push(dead ? dead.life+dead.elapsed : 1); T.light?.push(.7);
    if(dead) deadWood.set(j,dead.year);
    return j;
  }
  let dry=0,buds=0;
  for(const w of sites){
    const {node:i,out,axis,center,size,elapsed}=w;
    const side=axis.clone().cross(out), R=rng(p.seed*113+w.id*2927);
    const sign=R()<.5?-1:1;
    if(!w.pruned && dry<2 && w.life>=6 && elapsed<18+R()*9){
      // 脱落前の枯れ枝は短い側枝を残し、時間とともに短くなる。
      w.dry=true; dry++;
      let q=i;
      const length=Math.min(1.35,size*9)*(1-.024*elapsed);
      for(let k=1;k<=4;k++){
        const t=k/4;
        const pt=center.clone().addScaledVector(out,length*t)
          .addScaledVector(side,sign*length*(.15*t+.085*Math.sin(5*t)));
        pt.y+=length*(.26*t-.42*t*t);
        q=add(q,pt,size*(.44-.35*t),w,k>1);
        if(k===2){
          const tip=pt.clone().addScaledVector(side,-sign*.26*length).addScaledVector(out,.19*length);
          tip.y+=.13*length;
          add(q,tip,size*.105,w,false);
        }
      }
      continue;
    }
    if(p.needle || buds>=2 || elapsed<1 || elapsed>32 || (!w.pruned && w.life<9)) continue;
    w.bud=true; buds++;
    const length=(.16+.68*THREE.MathUtils.smoothstep(elapsed,0,9))*(.7+.5*R());
    let q=i;
    for(let k=0;k<=4;k++){
      const t=k/4;
      const pt=center.clone().addScaledVector(side,sign*(size*.93+length*.25*t))
        .addScaledVector(out,length*(.55*t-.22*t*t)+size*.12);
      pt.y+=length*(.28*t+.61*t*t)+size*.32;
      q=add(q,pt,.003+length*.014*(1-t),false,k>0);
      if(k>=2) sprouts.add(q);
    }
  }
  if(!next.length) return;
  for(const key of ['rad','tips','cont']){
    const b=new T[key].constructor(T.n);
    b.set(T[key]);
    if(key==='tips') b.fill(1,T[key].length);
    else b.set(key==='rad'?radii:next,T[key].length);
    T[key]=b;
  }
}
