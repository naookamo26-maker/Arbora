// 風雪などによる枝折れの造形モデル。成長の乱数列を消費せず、年とシードで再現する。
function stormYear(seed,year){
  // 12年ごとに1回、年は区間ごとにずらす。
  const block=Math.floor(year/12);
  return block>0 && year%12===Math.floor(rng(seed*967+block*7307)()*9);
}

function breakLateral(st,p){
  const {T,year}=st;
  if(!stormYear(p.seed,year)) return;
  const n=T.par.length, count=new Uint32Array(n);
  const random=rng(p.seed*65537+year);
  let best=0,cut=-1;
  for(let i=n-1;i>0;i--){
    if(T.dead[i]!==Infinity) continue;
    count[T.par[i]]+=++count[i];
    const q=T.par[i];
    // 幹・主軸を避け、数年以上伸びた側枝の途中で折る。
    if(!T.ord[i] || T.ord[i]>2 || T.next[q]!==i || year-T.born[i]<3 ||
       count[i]<8 || count[i]>Math.min(180,n*0.09) || T.dy[i]>0.85) continue;
    const score=Math.sqrt(count[i])*(1.1-Math.abs(T.dy[i]))*(0.6+random());
    if(score>best){best=score;cut=i;}
  }
  if(cut<0) return;
  const pending=T.kids[cut].slice();
  while(pending.length){
    const i=pending.pop();
    if(T.dead[i]!==Infinity) continue;
    T.dead[i]=year;
    pending.push(...T.kids[i]);
  }
  T.bud[cut]=0;
  T.lb[cut]=T.lb2[cut]=null;
  T.broken ??= new Map();
  T.broken.set(cut,{year,load:count[cut]});
}

// スギは段ごとに再生成するので、段ができた年と枝番号から折れた年を復元する。
function breakCedar(T,p){
  const U=newTree(), map=new Int32Array(T.par.length).fill(-1);
  U.broken=new Map();
  if(T.light) U.light=[];
  for(let i=0;i<T.par.length;i++){
    const q=T.par[i], parent=i ? map[q] : -1;
    if(i && (parent<0 || U.broken.has(parent))) continue;
    map[i]=U.add(T.px[i],T.py[i],T.pz[i],parent,T.dx[i],T.dy[i],T.dz[i]);
    if(U.light) U.light.push(T.light[i]);
    if(T.storm?.has(i) && T.kids[i].length) U.broken.set(map[i],T.storm.get(i));
  }
  return U;
}
