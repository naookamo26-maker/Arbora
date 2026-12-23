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

// 骨格を後から延長する。生枝の太さ、成長の乱数列、元の節番号を保つ。
function extendWood(T,deadWood){
  const radii=[],next=[],live=T.rad.length;
  function add(q,pt,r,dead,continuation){
    const j=T.n++,d=pt.clone().sub(new THREE.Vector3(T.px[q],T.py[q],T.pz[q])).normalize();
    T.par.push(q); T.kids[q].push(j); T.kids.push([]);
    for(const k of ['x','y','z']){
      T['p'+k].push(pt[k]); T['d'+k].push(d[k]);
      if(T.leafRest){
        T.leafRest['p'+k].push(pt[k]); T.leafRest['d'+k].push(d[k]);
      }
    }
    if(continuation) next[q-live]=j;
    next.push(-1); radii.push(r);
    T.order?.push(T.order[q]+(continuation?0:1));
    T.young?.push(dead ? dead.life+dead.elapsed : 1); T.light?.push(.7);
    if(dead) deadWood.set(j,dead.year);
    return j;
  }
  function finish(){
    if(!next.length) return;
    for(const key of ['rad','tips','cont']){
      const b=new T[key].constructor(T.n);
      b.set(T[key]);
      if(key==='tips') b.fill(1,T[key].length);
      else b.set(key==='rad'?radii:next,T[key].length);
      T[key]=b;
    }
    // 小枝の塊（049）は節ごとの値なので、足した節も親と同じ塊に入れる
    if(T.masses){
      const {weight,id}=T.masses, w=new Float32Array(T.n).fill(1), k=new Int32Array(T.n);
      w.set(weight); k.set(id);
      for(let i=id.length;i<T.n;i++) k[i]=k[T.par[i]];
      Object.assign(T.masses,{weight:w,id:k});
    }
  }
  return {add,finish,radiusOf:j=>radii[j-live]};
}

// 以前の「古木」をオンにした保存データ用。形を変えないこと。樹齢に連動する表現は下の agedWood。
function ageWood(T,p){
  const V=i=>new THREE.Vector3(T.px[i],T.py[i],T.pz[i]);
  const sites=[], deadWood=new Map(), sprouts=new Set();
  T.liveNodeCount=T.n; T.wounds=sites; T.deadWood=deadWood; T.sprouts=sprouts;
  T.pruneTips=new Map();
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
  const {add,finish,radiusOf}=extendWood(T,deadWood);
  let dry=0,buds=0;
  for(const w of sites){
    const {node:i,out,axis,center,size,elapsed}=w;
    const side=axis.clone().cross(out), R=rng(p.seed*113+w.id*2927);
    const sign=R()<.5?-1:1;
    if(w.pruned){
      // 枝の角度を残し、急な枝でも木口の下端が親の中に埋まらないようにする。
      const tilt=THREE.MathUtils.clamp(new THREE.Vector3(w.x,w.y,w.z).dot(axis),-.55,.65);
      const direction=out.clone().multiplyScalar(Math.sqrt(1-tilt*tilt)).addScaledVector(axis,tilt);
      const radius=Math.min(.44*T.rad[i],.78*size);
      const clearance=radius*(1.92-.52*w.close+.55*Math.abs(tilt));
      const cut=V(i).addScaledVector(direction,(T.rad[i]+clearance)/direction.dot(out));
      w.tip=add(i,cut,radius,false,false);
      T.pruneTips.set(w.tip,w);
    }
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
    // 剪定後の芽は残った枝の襟から立ち上がる。
    const base=w.pruned ? V(i).lerp(V(w.tip),.82) : center;
    const width=w.pruned ? radiusOf(w.tip) : size;
    let q=i;
    for(let k=0;k<=4;k++){
      const t=k/4;
      const pt=base.clone().addScaledVector(side,sign*(width*.93+length*.25*t))
        .addScaledVector(out,length*(.55*t-.22*t*t)+width*.12);
      pt.y+=length*(.28*t+.61*t*t)+width*.32;
      q=add(q,pt,.003+length*.014*(1-t),false,k>0);
      if(k>=2) sprouts.add(q);
    }
  }
  finish();
}

/* ---------- 樹齢に連動する古木の表現 ----------
   老いの度合い（0〜1）を樹種ごとの樹齢から決め、傷・枯れ枝・萌芽の強さと数をここから導く。
   年をまたいで急に現れたり入れ替わったりしないように、
   ・傷は古い順に場所を確保し、強さ（show）を樹齢・枝の太さ・隣の傷との間隔で連続に変える
   ・枯れる年、萌芽の出る年は、部位ごとに決まった乱数が老いの度合いを超える年とする（樹齢を戻せば元に戻る） */
// 老いの始まる樹齢と、出そろう樹齢。サクラ（染井吉野）は衰えが早く、スギは遅い。資料の数値ではなく、見た目で決めた目安
const VETERAN_AGES={ 'サクラ':[30,65], 'マツ':[45,100], 'ケヤキ':[45,110], 'スギ':[55,120] };
// cavity：大きな傷が空洞まで進む割合（針葉樹は樹脂でふさがりやすい）、wither：老いきった木で1年に枯れる側枝の割合、
// stub：枯れ上がった下枝が残る割合、sprout：傷の縁から芽が出る割合、
// scar：傷の半径の上限（m）
const VETERAN_RATES={
  'サクラ':{cavity:.5,wither:.0035,stub:.5,sprout:.55,scar:.2}, 'ケヤキ':{cavity:.4,wither:.004,stub:.4,sprout:.3,scar:.2},
  'マツ':{cavity:.12,wither:.006,stub:.6,sprout:0,scar:.18}, 'スギ':{cavity:.08,wither:0,stub:1,sprout:0,scar:.07}
};
function veteranLevel(species,age){
  const a=VETERAN_AGES[species];
  return a ? THREE.MathUtils.smoothstep(age,a[0],a[1]) : 0;
}
// 老いの度合いが u に届く樹齢（veteranLevel の逆関数）
function veteranYear(species,u){
  const a=VETERAN_AGES[species];
  if(!a || u>=1) return Infinity;
  return a[0]+(a[1]-a[0])*(.5-Math.sin(Math.asin(1-2*u)/3));
}

// 老いの度合いを年ごとに足し、合計が need に届く樹齢を返す。老いきったあとも同じ割合で枯れ続ける
function witherYear(species,need,limit){
  let sum=0;
  for(let y=VETERAN_AGES[species][0];y<=limit;y++) if((sum+=veteranLevel(species,y))>=need) return y;
  return Infinity;
}

// 樹冠の内側と下側の細い側枝が枯れる。葉を落とし、細い小枝から先に失い、最後は枝ごと落ちる。
function witherLimbs(T,p){
  const level=veteranLevel(p.species,p.age), rate=VETERAN_RATES[p.species]?.wither;
  T.deadWood=new Map(); T.deadWear=new Map();
  if(!level || !rate || !T.src) return;
  const {n,px,py,pz,par,rad,cont,young,order,src}=T, smooth=THREE.MathUtils.smoothstep;
  const reach=new Float32Array(n);
  let top=0;
  for(let i=n-1;i>0;i--){
    const q=par[i];
    reach[q]=Math.max(reach[q],reach[i]+Math.hypot(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]));
    top=Math.max(top,py[i]);
  }
  const base=new Int32Array(n), found=new Map(), drop=new Uint8Array(n);
  let budget=.1*T.tips[0];
  for(let i=1;i<n;i++){
    const q=par[i];
    base[i]=base[q];
    if(!base[i] && cont[q]!==i && order[i]>0 && src[i]!=null && !T.broken?.has(i) && rad[i]<.05 && rad[q]>.025 &&
       T.tips[i]>1 && reach[i]>.4 && reach[i]<3.6 && py[i]<.8*top){
      const R=rng(p.seed*6151+src[i]*97), need=R()/rate;
      const year=Math.max(witherYear(p.species,need,p.age),p.age-young[i]+8), limit=12+12*R();
      const elapsed=p.age-year;
      if(elapsed>=0 && budget>=T.tips[i]){
        budget-=T.tips[i];
        base[i]=i;
        found.set(i,{year,elapsed,fallen:elapsed>limit,thin:.0042+.007*smooth(elapsed,0,limit)});
      }
    }
    const w=found.get(base[i]);
    if(!w) continue;
    drop[i]=drop[q] || w.fallen || (i!==base[i] && rad[i]<w.thin) ? 1 : 0;
    T.deadWood.set(i,w.year);
  }
  dropNodes(T,drop);
  for(const [i,year] of T.deadWood) T.deadWear.set(i,smooth(p.age-year,0,7));
}

// 枯れた側枝の本数（統計の表示用）
const witheredLimbs=T=>[...T.deadWood||[]].filter(([i])=>i<T.liveNodeCount && !T.deadWood.has(T.par[i])).length;

function agedWood(T,p){
  const V=i=>new THREE.Vector3(T.px[i],T.py[i],T.pz[i]);
  const smooth=THREE.MathUtils.smoothstep, clamp=THREE.MathUtils.clamp;
  const level=veteranLevel(p.species,p.age), rates=VETERAN_RATES[p.species];
  delete T.src;
  const deadWood=T.deadWood??=new Map(), deadWear=T.deadWear??=new Map();
  const sites=T.wounds=[], sprouts=T.sprouts=new Set();
  T.liveNodeCount=T.n; T.pruneTips=new Map();
  if(!rates) return;
  const cuts=T.scars.slice().sort((a,b)=>Number(b.pruned)-Number(a.pruned) || a.year-b.year || a.id-b.id);
  for(const a of cuts){
    const i=a.node,r=T.rad[i];
    if(T.par[i]<0 || T.cont[i]<0 || T.py[i]<Math.max(.55,1.7*r)) continue;
    const axis=V(T.cont[i]).sub(V(T.par[i])).normalize();
    const out=new THREE.Vector3(a.x,a.y,a.z);
    out.addScaledVector(axis,-out.dot(axis));
    if(out.lengthSq()<.03) continue;
    out.normalize();
    // 乱数の並びは傷ごとに固定する。条件で読み飛ばすと、樹齢によって別の傷になる
    const R=rng(p.seed*113+a.id*2927), pick={cavity:R(),stub:R(),limit:14+10*R(),sprout:R(),seed:Math.floor(1e6*R())};
    const w={...a,...woundState(a,p),out,axis,pick};
    w.size=Math.min(r*(.28+.36*w.strength),.028+.009*a.life,rates.scar);
    // 小さな傷は腐る前にふさがる
    if(!a.pruned) w.decay*=level*(pick.cavity<rates.cavity ? 1 : .12)*smooth(w.size,.05,.10);
    w.opening=1-w.close*(.96-.66*w.decay);
    w.center=V(i).addScaledVector(out,r);
    let room=1;
    for(const k of sites) room*=smooth(w.center.distanceTo(k.center)/(w.size+k.size),1.5,2.1);
    if(!a.pruned && T.kids[i].some(k=>k!==T.cont[i] && V(k).sub(V(i)).normalize().dot(out)>.78)) room=0;
    if(!room || (a.pruned && r<.03)) continue;
    w.show=a.pruned ? 1 : level*room*smooth(r,.08,.14)*smooth(a.life,5,10);   // 細い枝の小さな跡は、年ごとの太さの変化で点滅して見えるので出さない
    const stub=!a.pruned && a.life>=6 && r>.05 && pick.stub<rates.stub*veteranLevel(p.species,a.year);
    w.dry=stub && w.elapsed<pick.limit;
    w.hold=stub ? smooth(w.elapsed,pick.limit,pick.limit+8) : 1;   // 枯れ枝が落ちてから、跡がゆっくりくぼむ
    w.wear=smooth(w.elapsed,0,12);
    if(w.show>=.03 || w.dry) sites.push(w);
  }
  const {add,finish}=extendWood(T,deadWood);
  for(const w of sites){
    const {node:i,out,axis}=w, r=T.rad[i], R=rng(w.pick.seed);
    const side=axis.clone().cross(out);
    // 元の枝の角度を残し、急な枝でも付け根が親の中に埋まらないようにする。
    const tilt=clamp(new THREE.Vector3(w.x,w.y,w.z).dot(axis),-.55,.65);
    const direction=out.clone().multiplyScalar(Math.sqrt(1-tilt*tilt)).addScaledVector(axis,tilt);
    let from=w.center, width=w.size;
    if(w.pruned){
      const radius=Math.min(.44*r,.78*w.size);
      const clearance=radius*(1.92-.52*w.close+.55*Math.abs(tilt));
      const cut=V(i).addScaledVector(direction,(r+clearance)/direction.dot(out));
      w.tip=add(i,cut,radius,false,false);
      T.pruneTips.set(w.tip,w);
      from=V(i).lerp(cut,.82); width=radius;
    }
    if(w.dry){ dryBranch(w,direction,side,r,R); continue; }
    if(!rates.sprout || !(w.pruned || w.life>=9)) continue;
    const start=w.pruned ? w.year : Math.max(w.year,veteranYear(p.species,w.pick.sprout/rates.sprout));
    // 萌芽は30年あまりで枯れ、同じ所から出直す
    const years=Math.max(0,p.age-start)%38, vigour=smooth(years,0,9)*(1-smooth(years,22,34));
    if(years>=1 && vigour>.04) sproutCluster(w,from,width,side,vigour,R);
  }
  finish();

  // 枯れ上がった下枝。先と小枝から折れて短くなり、樹皮が落ちて銀灰色の木部が残る。
  function dryBranch(w,direction,side,r,R){
    const left=1-.85*w.elapsed/w.pick.limit, fine=1-smooth(w.elapsed,1,.75*w.pick.limit);
    const length=Math.min(2.4,.35+.11*w.life)*(.7+.5*R()), thick=Math.min(.42*w.size,.010+.0018*w.life);
    const steps=6, step=length/steps, wear=smooth(w.elapsed,0,7);
    const put=(q,pt,rad,go)=>{ const j=add(q,pt,Math.max(.0025,rad),w,go); deadWear.set(j,wear); return j; };
    const pt=V(w.node).addScaledVector(direction,.98*r/direction.dot(w.out)), d=direction.clone();
    let q=put(w.node,pt,thick,false), turn=R()<.5?-1:1;
    for(let k=1;k<=steps;k++){
      // 小枝の乱数は、折れて無くなったあとも読んでおく（残りの形を変えない）
      const bendSide=.34*(R()-.5), bendUp=.30*(R()-.55), twig=(.16+.24*R())*length*(1-.55*k/steps), lift=R()-.35;
      const rest=left*steps-(k-1);
      if(rest<=.12) continue;
      d.addScaledVector(side,bendSide).add(new THREE.Vector3(0,bendUp-.05,0)).normalize();
      pt.addScaledVector(d,step*Math.min(1,rest));
      q=put(q,pt,thick*(1-.68*k/steps),true);
      turn=-turn;
      const l=twig*fine;
      if(k===steps || rest<1 || l<.07) continue;
      const e=d.clone().multiplyScalar(.75).addScaledVector(side,.75*turn).add(new THREE.Vector3(0,.5*lift,0)).normalize();
      const mid=pt.clone().addScaledVector(e,.55*l), j=put(q,mid,.42*thick*(1-.6*k/steps),false);
      e.addScaledVector(d,.35).add(new THREE.Vector3(0,.3*lift,0)).normalize();
      put(j,mid.clone().addScaledVector(e,.45*l),.24*thick*(1-.6*k/steps),true);
    }
  }

  // 傷の縁や切り口の襟から出る萌芽。長さの違う数本が、開いてから上へ立ち上がる。
  function sproutCluster(w,from,width,side,vigour,R){
    const count=2+Math.floor(3*R());
    w.bud=count;
    for(let s=0;s<count;s++){
      const turn=(s%2?-1:1)*(.55+.75*R()), length=(s ? .3+.45*R() : .75+.35*R())*vigour, sway=.5*(R()-.5);
      if(length<.05) continue;
      const root=side.clone().multiplyScalar(Math.sin(turn)).addScaledVector(w.axis,(w.axis.y<0?-1:1)*Math.cos(turn)*.8);
      const pt=from.clone().addScaledVector(root,.95*width).addScaledVector(w.out,.02*width);
      const d=root.multiplyScalar(.55).addScaledVector(w.out,.75).normalize();
      let q=w.node;
      for(let k=0;k<=4;k++){
        if(k){
          d.addScaledVector(side,.22*sway).add(new THREE.Vector3(0,.42,0)).normalize();
          pt.addScaledVector(d,length/4);
        }
        q=add(q,pt,.0022+.011*length*(1-k/4.6),false,k>0);
        if(k>=1) sprouts.add(q);
      }
    }
  }
}
