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
  T.lb[cut]=null;
  T.broken ??= new Map();
  T.broken.set(cut,{year,load:count[cut]});
}

// スギは段ごとに再生成するので、段ができた年と枝番号から折れた年を復元する。
function breakCedar(T){
  const U=newTree(), map=new Int32Array(T.par.length).fill(-1);
  U.broken=new Map(); U.limb=new Map();
  if(T.light) U.light=[];
  for(let i=0;i<T.par.length;i++){
    const q=T.par[i], parent=i ? map[q] : -1;
    if(i && (parent<0 || U.broken.has(parent))) continue;
    map[i]=U.add(T.px[i],T.py[i],T.pz[i],parent,T.dx[i],T.dy[i],T.dz[i]);
    if(U.light) U.light.push(T.light[i]);
    if(T.limb?.has(i)) U.limb.set(map[i],T.limb.get(i));
    if(T.storm?.has(i) && T.kids[i].length) U.broken.set(map[i],T.storm.get(i));
  }
  U.scars=remapScars(T,map);
  return U;
}

// 枯れた側枝の一部は、付け根の外側で折れて短い残枝になる。
// 生きた枝の通水面積と主軸が変わらないよう、肥大計算の後に復元する。
function retainSnags(tree,T,p){
  const {px,py,pz,rad,par,cont}=tree;
  const chosen=[];
  for(const a of tree.scars){
    const i=a.node, age=p.age-a.year;
    if(a.life<8 || age>18 || rad[i]<0.065 || py[i]<0.8 || cont[i]<0 || par[i]<0) continue;
    const v=j=>new THREE.Vector3(px[j],py[j],pz[j]);
    const axis=v(cont[i]).sub(v(par[i])).normalize();
    const d=new THREE.Vector3(a.x,a.y,a.z).normalize();
    if(Math.abs(d.dot(axis))>0.86) continue;
    d.addScaledVector(axis,-0.6*d.dot(axis)).normalize();
    if(T.kids[i].some(j=>v(j).sub(v(i)).normalize().dot(d)>0.72)) continue;
    const score=Math.sqrt(a.life*rad[i])/(1+0.32*py[i]+0.06*age);
    chosen.push({a,d,score,base:v(i)});
  }
  const kept=[];
  for(const c of chosen.sort((a,b)=>b.score-a.score)){
    if(kept.some(k=>k.base.distanceTo(c.base)<1.2)) continue;
    kept.push(c);
    if(kept.length===(p.age>=45?2:1)) break;
  }
  if(!kept.length) return;
  tree.n+=kept.length;
  for(const key of ['rad','tips','cont']){
    const prev=tree[key];
    tree[key]=new prev.constructor(tree.n);
    tree[key].set(prev);
  }
  for(const {a,d,base} of kept){
    const i=a.node, r=Math.min(rad[i]*0.34,0.013+0.0016*a.life);
    const length=rad[i]*1.14+r*(4.2-0.14*(p.age-a.year));
    const end=base.addScaledVector(d,length);
    const j=T.add(end.x,end.y,end.z,i,d.x,d.y,d.z);
    tree.cont[j]=-1;
    tree.rad[j]=r;
    tree.order.push(tree.order[i]+1);
    tree.young.push(p.age-a.year+a.life);
    tree.broken.set(j,{year:a.year,load:a.life,snag:true});
    tree.scars.splice(tree.scars.indexOf(a),1);
  }
}
