function remapScars(T,map){
  return (T.scars||[]).filter(a=>map[a.node]>=0).map(a=>({...a,node:map[a.node]}));
}

// 造形用の近似。発生年と生存期間を固定し、小傷は早く閉じ、大傷では巻き込みと腐朽が競合する。
function woundState(a,p){
  const elapsed=p.age-a.year, smooth=THREE.MathUtils.smoothstep;
  const strength=smooth(a.life,4,21);
  const close=smooth(elapsed,0,9+35*strength);
  const decay=smooth(a.life,10,20)*smooth(elapsed,9,33)*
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
  return {add,finish};
}

/* ---------- 樹齢に連動する古木の表現 ----------
   老いの度合い（0〜1）を樹種ごとの樹齢から決め、傷・枯れ枝・萌芽の強さと数をここから導く。
   年をまたいで急に現れたり入れ替わったりしないように、
   ・傷は古い順に場所を確保し、強さ（show）を樹齢・枝の太さ・隣の傷との間隔で連続に変える
   ・枯れる年、萌芽の出る年は、部位ごとに決まった乱数が老いの度合いを超える年とする（樹齢を戻せば元に戻る） */
// 老いの始まる樹齢と、出そろう樹齢。サクラは50年を過ぎると老木らしくなるという資料に合う。
// 【推測】マツ・ケヤキ・スギの値は、裏付ける資料が見つかっていない
const VETERAN_AGES={ 'サクラ':[30,65], 'マツ':[45,100], 'ケヤキ':[45,110], 'スギ':[55,120] };
// 外から見える空洞が増え始める樹齢と、出そろう樹齢。
// サクラ：1978年ごろ植えた12本のうち6本、樹齢約100年の生き残りはすべてに幹の腐朽がある（森林総合研究所、新宿御苑の調査）。
// ケヤキ：樹齢300年を超える11本のうち10本は中が傷んでいたが、8本は外から穴が見えなかった（韓国・浦項の調査）。
// マツ：ヨーロッパアカマツで幹の腐れが多くなるのは約400年から。スギも1000年を超えて生き、腐りにくい。どちらも150年までは空洞を作らない。
// 【推測】始まりと終わりの年そのものは、上の資料に矛盾しないように決めた
const CAVITY_AGES={ 'サクラ':[40,90], 'ケヤキ':[100,250], 'マツ':[200,450], 'スギ':[300,1000] };
// 【推測】以下の割合は、資料が見つからず見た目で決めた（スギの scar だけは、枝の太さが4cmまでという調査に合わせた）。
// cavity：大きな傷が空洞まで進む割合、base：根元に空洞が開く木の割合、mark：幹に跡が残るか、wither：老いきった木で1年に枯れる側枝の割合、
// stub：枯れ上がった下枝が残る割合、sprout：傷の縁から芽が出る割合、
// shoot：芽の長さ（最長の1本の下限と幅、残りの下限と幅。m）、scar：傷の半径の上限（m）。
// サクラの芽は、幹に1〜2輪が小さく付く胴吹き桜の姿に合わせて短くする。長いと、花の付いた枝が幹から生えて見える
const VETERAN_RATES={
  'サクラ':{cavity:.4,base:.5,mark:1,wither:.0035,stub:.5,sprout:.35,shoot:[.07,.07,.04,.05],scar:.2}, 'ケヤキ':{cavity:.4,base:.3,mark:1,wither:.004,stub:.4,sprout:.3,shoot:[.75,.35,.3,.45],scar:.2},
  'マツ':{cavity:.12,base:0,mark:1,wither:.006,stub:.6,sprout:0,scar:.18}, 'スギ':{cavity:.08,base:0,mark:0,wither:0,stub:1,sprout:0,scar:.045}
};
function veteranLevel(species,age){
  const a=VETERAN_AGES[species];
  return a ? THREE.MathUtils.smoothstep(age,a[0],a[1]) : 0;
}
const cavityLevel=(species,age)=>THREE.MathUtils.smoothstep(age,...CAVITY_AGES[species]);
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

// 根元の空洞。幹の芯の腐朽は根元に多く、木目に沿った縦長の口が開く（街路樹の桜の診断でも、腐朽は地上5〜15cmの断面で測られている）。
// 【推測】口の大きさと、開いてから育ちきるまでの40年は見た目で決めた
function baseHollow(T,p,rates){
  const R=rng(p.seed*7919+31), pick=R()/(rates.base||1e-9), angle=R()*2*Math.PI, scale=.8+.4*R(), height=.30+.22*R();
  if(pick>=1 || T.rad[0]<.15) return null;
  const smooth=THREE.MathUtils.smoothstep;
  let start=CAVITY_AGES[p.species][0];
  while(cavityLevel(p.species,start)<pick) start++;
  const grow=smooth(p.age-start,0,40);
  if(!grow) return null;
  let i=T.cont[0];
  while(i>=0 && T.cont[i]>=0 && T.py[i]<height) i=T.cont[i];
  if(i<0 || T.cont[i]<0) return null;
  const at=k=>new THREE.Vector3(T.px[k],T.py[k],T.pz[k]);
  const axis=at(T.cont[i]).sub(at(T.par[i])).normalize(), out=new THREE.Vector3(Math.cos(angle),0,Math.sin(angle));
  out.addScaledVector(axis,-out.dot(axis)).normalize();
  // 骨格の太さは根元の広がりを含まないので、面を探す幅 reach を広く取る
  const center=at(T.par[i]).lerp(at(i),THREE.MathUtils.clamp((height-T.py[T.par[i]])/(T.py[i]-T.py[T.par[i]]),0,1)).addScaledVector(out,1.15*T.rad[i]);
  return {node:i,id:-1,year:start,life:0,base:true,elapsed:p.age-start,close:.55,decay:grow,opening:.3+.55*grow,show:smooth(grow,0,.4),
    dry:false,hold:1,size:Math.min(.26,.42*T.rad[i])*scale,tall:1.7,reach:3,center,axis,out,pick:{seed:0}};
}

function agedWood(T,p){
  const V=i=>new THREE.Vector3(T.px[i],T.py[i],T.pz[i]);
  const smooth=THREE.MathUtils.smoothstep, clamp=THREE.MathUtils.clamp;
  const level=veteranLevel(p.species,p.age), rates=VETERAN_RATES[p.species];
  delete T.src;
  const deadWood=T.deadWood??=new Map(), deadWear=T.deadWear??=new Map();
  const sites=T.wounds=[], sprouts=T.sprouts=new Set();
  T.liveNodeCount=T.n;
  if(!rates) return;
  const cuts=T.scars.slice().sort((a,b)=>a.year-b.year || a.id-b.id);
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
    w.decay*=cavityLevel(p.species,p.age)*(pick.cavity<rates.cavity ? 1 : .12)*smooth(w.size,.05,.10);
    w.opening=1-w.close*(.96-.66*w.decay);
    w.center=V(i).addScaledVector(out,r);
    let room=1;
    for(const k of sites) room*=smooth(w.center.distanceTo(k.center)/(w.size+k.size),1.5,2.1);
    if(T.kids[i].some(k=>k!==T.cont[i] && V(k).sub(V(i)).normalize().dot(out)>.78)) room=0;
    if(!room) continue;
    w.show=rates.mark*level*room*smooth(r,.08,.14)*smooth(a.life,5,10);   // 細い枝の小さな跡は、年ごとの太さの変化で点滅して見えるので出さない
    const stub=a.life>=6 && r>.05 && pick.stub<rates.stub*veteranLevel(p.species,a.year);
    w.dry=stub && w.elapsed<pick.limit;
    w.hold=stub ? smooth(w.elapsed,pick.limit,pick.limit+8) : 1;   // 枯れ枝が落ちてから、跡がゆっくりくぼむ
    if(w.show>=.03 || w.dry) sites.push(w);
  }
  const hollow=baseHollow(T,p,rates);
  if(hollow) sites.push(hollow);
  const {add,finish}=extendWood(T,deadWood);
  for(const w of sites){
    const {node:i,out,axis}=w, r=T.rad[i], R=rng(w.pick.seed);
    const side=axis.clone().cross(out);
    // 元の枝の角度を残し、急な枝でも付け根が親の中に埋まらないようにする。
    const tilt=clamp(new THREE.Vector3(w.x,w.y,w.z).dot(axis),-.55,.65);
    const direction=out.clone().multiplyScalar(Math.sqrt(1-tilt*tilt)).addScaledVector(axis,tilt);
    if(w.dry){ dryBranch(w,direction,side,r,R); continue; }
    if(!rates.sprout || w.life<9) continue;
    const start=Math.max(w.year,veteranYear(p.species,w.pick.sprout/rates.sprout));
    // 萌芽は30年あまりで枯れ、同じ所から出直す
    const years=Math.max(0,p.age-start)%38, vigour=smooth(years,0,9)*(1-smooth(years,22,34));
    if(years>=1 && vigour>.04) sproutCluster(w,side,vigour,R);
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

  // 傷の縁から出る萌芽。長さの違う数本が、開いてから上へ立ち上がる。
  function sproutCluster(w,side,vigour,R){
    const [lead,leadVary,rest,restVary]=rates.shoot, short=lead<.2;
    const count=short ? 1+Math.floor(2*R()) : 2+Math.floor(3*R()), steps=short ? 2 : 4;
    w.bud=count;
    for(let s=0;s<count;s++){
      const turn=(s%2?-1:1)*(.55+.75*R()), length=(s ? rest+restVary*R() : lead+leadVary*R())*vigour, sway=.5*(R()-.5);
      if(length<.03) continue;
      const root=side.clone().multiplyScalar(Math.sin(turn)).addScaledVector(w.axis,(w.axis.y<0?-1:1)*Math.cos(turn)*.8);
      const pt=w.center.clone().addScaledVector(root,.95*w.size).addScaledVector(w.out,.02*w.size);
      const d=root.multiplyScalar(.55).addScaledVector(w.out,.75).normalize();
      // 幹の面は骨格の太さから数cmずれるので、芽の根を樹皮の内側から始めて、付け根が浮かないようにする
      const thick=.0022+.011*length;
      let q=add(w.node,pt.clone().addScaledVector(w.out,-Math.min(.08,.5*T.rad[w.node])),thick,false,false);
      for(let k=0;k<=steps;k++){
        if(k){
          d.addScaledVector(side,.22*sway).add(new THREE.Vector3(0,.42,0)).normalize();
          pt.addScaledVector(d,length/steps);
        }
        q=add(q,pt,thick-.011*length*k/(1.15*steps),false,true);
        if(k>=(short ? steps : 1)) sprouts.add(q);   // 短い芽は先だけに花や葉を付ける
      }
    }
  }
}
