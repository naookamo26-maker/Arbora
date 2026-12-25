/* ---------- 小枝の塊 ----------
   桜とケヤキの細い枝を、大小の塊にまとめる。花にも葉にも同じ塊を使う。
   ケヤキ：枝先の混んだ所を中心に丸みを決め（leafLobes）、まわりの細い枝をその中へ引き寄せて、間に隙間を作る（drawLobes）。
   桜：大枝から分かれた枝ごとに、枝の長さと樹冠の広さから大小の平たい塊を決める。塊に届かない細い側枝は枯れ落ちたとみなして除き、
   塊と塊の間に空と大枝を見せる。花も塊へ寄せる（060-leaf-placement.js）。太さは除く前の値のままで、大枝の形は変わらない。
   返す tree.masses：節ごとの塊の中の濃さ weight（0〜1）、塊の番号 id、塊の外に残す花の割合 gap */
const MASS_DROP = .045;  // 除く側枝の付け根の半径の上限（m）
const MASS_CORE = .8;  // 塊を作らない樹冠の内側（広がりに対する比）
const MASS_SIZE = .36;  // 塊の半径の上限（広がりに対する比）
const MASS_SPACE = 1.45;   // 塊どうしの間隔（半径の和に対する比）
const MASS_EDGE = 1.6;     // この範囲（半径比）に塊のある枝先には、輪郭用の塊を足さない
const LOBE_FLAT = 1.35;    // ケヤキの葉のまとまりの平たさ（幅÷高さ）
const LOBE_SPACE = .84;    // ケヤキのまとまりどうしの間隔（半径の和に対する比）
const LOBE_PULL = .5;      // まとまりの縁の枝を、中心へ寄せる割合の上限
const MASS_FLAT = 2;   // 塊の平たさ（幅÷高さ）
// src：成長シミュレーションの節の番号。塊の大きさをこの番号で決め、樹齢が進んでも塊が入れ替わりにくいようにする
function massTwigs(T,p,src){
  const zelkova=p.species==='ケヤキ';
  if(!zelkova && p.species!=='サクラ' || p.sim?.tc) return;
  // ケヤキの老木は枝先が減ってまとまりが離れるので、寄せ方を弱める
  const mature=zelkova ? THREE.MathUtils.smoothstep(p.age,10,30)*(1-.6*THREE.MathUtils.smoothstep(p.age,70,110)) : THREE.MathUtils.smoothstep(p.age,18,36);
  if(!mature) return;
  // 老木は小枝が減るので、残った枝を落とさず、塊の外の枝にも花を残す（老いた桜は短い枝が増え、枝いっぱいに咲く）
  const old=zelkova ? 0 : THREE.MathUtils.smoothstep(p.age,55,95);
  const flat=zelkova ? LOBE_FLAT : MASS_FLAT, kept=zelkova ? leafLobes(T,p,src) : twigMasses(T,p.seed,src);
  if(!kept.length) return;
  if(zelkova){
    const rest={px:T.px.slice(),py:T.py.slice(),pz:T.pz.slice()};
    drawLobes(T,kept,mature);
    carryTwigs(T,rest);
  }
  const weight=new Float32Array(T.n), id=new Int32Array(T.n);
  const wave=(x,y,z)=>Math.sin(3.1*x+1.7*Math.sin(2.3*y+z))*Math.sin(2.7*z+1.3*Math.sin(2.9*x-y))+.5*Math.sin(6.3*y+4.1*x)*Math.sin(5.7*z-3.3*y);
  for(let i=0;i<T.n;i++){
    const x=T.px[i], y=T.py[i], z=T.pz[i];
    let best=9;
    kept.forEach((c,k)=>{ const d=Math.hypot(x-c.x,(y-c.y)*flat,z-c.z)/c.r; if(d<best){ best=d; id[i]=k; } });
    // ケヤキの葉は、まとまりの縁が薄く透けて隣へ続く。縁をそろえると、刈り込んだ玉に見える
    weight[i]=1-(zelkova ? THREE.MathUtils.smoothstep(best+.2*wave(x,y,z),.7,1.45) : THREE.MathUtils.smoothstep(best+.13*wave(x,y,z),.86,1.16));
  }
  T.masses={weight,id,gap:1-(zelkova ? .72 : .86)*mature*(1-.5*old), old};
  // 塊に届かない細い側枝。枝の続き（cont）は残し、太い切り口を作らない
  const top=weight.slice(), drop=new Uint8Array(T.n);
  for(let i=T.n-1;i>0;i--){
    if(T.broken?.has(i)) top[i]=1;
    top[T.par[i]]=Math.max(top[T.par[i]],top[i]);
  }
  for(let i=1;i<T.n;i++){
    const q=T.par[i];
    drop[i]=drop[q] || (T.cont[q]!==i && T.rad[i]<MASS_DROP && top[i]<.2*mature*(1-old)) ? 1 : 0;
  }
  // 除いた細い枝の長さ（半径2cm未満）。花の総数は除く前の枝の長さで決め、塊へ回す
  let lost=0;
  for(let i=1;i<T.n;i++) if(drop[i] && T.rad[i]<.02){ const q=T.par[i]; lost+=Math.hypot(T.px[i]-T.px[q],T.py[i]-T.py[q],T.pz[i]-T.pz[q]); }
  T.masses.lost=lost;
  // 塊の外に残る、先に小枝のほとんどない古い細枝は半分ほどに縮める。樹冠の内側で針金のように長く交差して見えるため
  const X=T.px.slice(), Y=T.py.slice(), Z=T.pz.slice(), S=THREE.MathUtils.smoothstep;
  for(let i=1;i<T.n;i++){
    const q=T.par[i], k=T.broken?.has(i) ? 1 : 1-.55*mature*(1-S(T.rad[i],.007,.014))*(1-S(top[i],.1,.5))*(1-S(T.tips[i],2,8));
    T.px[i]=T.px[q]+k*(X[i]-X[q]); T.py[i]=T.py[q]+k*(Y[i]-Y[q]); T.pz[i]=T.pz[q]+k*(Z[i]-Z[q]);
  }
  delete T.fill;
  dropNodes(T,drop);
}
// ケヤキの葉のまとまり。枝先の混んだ所を中心に、大小の丸みを樹冠の外側へ並べる
function leafLobes(T,p,src){
  const ends=[], forkH=p.sim?.forkH||0;
  for(let i=1;i<T.n;i++) if(!T.kids[i].length && T.rad[i]<.02) ends.push(i);
  if(ends.length<60) return [];
  let fork=0;
  while(T.cont[fork]>=0 && T.py[fork]<forkH*.9) fork=T.cont[fork];
  const X=T.px, Y=T.py, Z=T.pz, ox=X[fork], oy=Y[fork], oz=Z[fork];
  const far=ends.map(i=>Math.hypot(X[i]-ox,Y[i]-oy,Z[i]-oz)).sort((a,b)=>a-b), spread=far[Math.floor(.9*far.length)];
  const chance=(i,k)=>rng(p.seed*23+7+(src?.[i]??i)*31+k)();
  const gap=(c,x,y,z)=>{ const a=x-c.x, b=(y-c.y)*LOBE_FLAT, d=z-c.z; return a*a+b*b+d*d; };   // 距離の2乗
  const found=[];
  for(const i of ends){
    const u=chance(i,0);
    if(u>240/ends.length) continue;
    const r=spread*(.12+.16*chance(i,1)**1.5), c={x:X[i],y:Y[i],z:Z[i],r,n:0};
    // 近くの枝先の重心へ寄せ、もともと混んでいる所を中心にする
    for(let pass=0;pass<4;pass++){
      let x=0, y=0, z=0, n=0;
      for(const k of ends) if(gap(c,X[k],Y[k],Z[k])<r*r){ x+=X[k]; y+=Y[k]; z+=Z[k]; n++; }
      if(!n) break;
      c.x=x/n; c.y=y/n; c.z=z/n; c.n=n;
    }
    if(c.n<6) continue;
    const out=Math.hypot(c.x-ox,c.y-oy,c.z-oz)/spread;
    if(out<.5) continue;
    found.push({...c,rank:c.r*(.4+out)});
  }
  found.sort((a,b)=>b.rank-a.rank || b.n-a.n);
  const kept=[];
  for(const scale of [1,.65]) for(const f of found){
    const c={...f,r:f.r*scale};
    if(kept.every(k=>gap(k,c.x,c.y,c.z)>(LOBE_SPACE*(c.r+k.r))**2)) kept.push(c);
  }
  return kept.map(c=>({...c,ox,oz,spread}));
}
// 細い枝を、いちばん近いまとまりの中へ引き寄せる。まとまりの境目では引く力が釣り合うので、空間が滑らかに動き、枝は折れない。
// 幹の真上は弱く引き、梢の中央に穴をあけない
function drawLobes(T,lobes,amount){
  const {n,px,py,pz,par,dx,dy,dz,rad}=T, smooth=THREE.MathUtils.smoothstep, move=new Float64Array(3*n), {ox,oz,spread}=lobes[0];
  for(let i=1;i<n;i++){
    const w=amount*(1-smooth(rad[i],.015,.06))*(.3+.7*smooth(Math.hypot(px[i]-ox,pz[i]-oz)/spread,.1,.45));
    if(!w) continue;
    let sum=1e-3, a=0, b=0, c=0;
    for(const l of lobes){
      const x=l.x-px[i], y=l.y-py[i], z=l.z-pz[i], q=(x*x+(y*LOBE_FLAT)**2+z*z)/(l.r*l.r);
      if(q>9) continue;
      const g=Math.exp(-3*q), k=LOBE_PULL*smooth(Math.sqrt(q),.55,1.35)*g;
      sum+=g; a+=k*x; b+=k*y; c+=k*z;
    }
    move[3*i]=w*a/sum; move[3*i+1]=w*b/sum; move[3*i+2]=w*c/sum;
  }
  for(let i=1;i<n;i++){ px[i]+=move[3*i]; py[i]+=move[3*i+1]; pz[i]+=move[3*i+2]; }
  for(let i=1;i<n;i++){
    const q=par[i], x=px[i]-px[q], y=py[i]-py[q], z=pz[i]-pz[q], l=Math.hypot(x,y,z);
    if(l>1e-6){ dx[i]=x/l; dy[i]=y/l; dz[i]=z/l; }
  }
}
// 塊の中心と半径。大きく外側の塊から選び、重なる塊は除く
function twigMasses(T,seed,src){
  const ids=[];
  for(let i=1;i<T.n;i++) if(T.rad[i]<.03) ids.push(i);
  if(ids.length<50) return [];
  let cx=0, cy=0, cz=0, spread=0;
  for(const i of ids){ cx+=T.px[i]; cy+=T.py[i]; cz+=T.pz[i]; }
  cx/=ids.length; cy/=ids.length; cz/=ids.length;
  for(const i of ids) spread+=(T.px[i]-cx)**2+(T.py[i]-cy)**2+(T.pz[i]-cz)**2;
  spread=Math.sqrt(spread/ids.length);
  const chance=(i,k)=>rng(seed*17+3+(src?.[i]??i)*31+k)();
  const size=Float32Array.from({length:T.n},(_,i)=>spread*(.42+.55*chance(i,0)**1.4));
  const reach=new Float32Array(T.n), acc=new Float64Array(T.n*5);
  for(let i=T.n-1;i>0;i--){
    const q=T.par[i], a=5*i, x=T.px[i], y=T.py[i], z=T.pz[i];
    if(T.rad[i]<.03){ acc[a]++; acc[a+1]+=x; acc[a+2]+=y; acc[a+3]+=z; acc[a+4]+=x*x+y*y+z*z; }
    for(let k=0;k<5;k++) acc[5*q+k]+=acc[a+k];
    reach[q]=Math.max(reach[q],reach[i]+Math.hypot(x-T.px[q],y-T.py[q],z-T.pz[q]));
  }
  // 根元側から見て、初めて塊の長さに収まった枝を候補にする
  const inside=new Uint8Array(T.n), found=[];
  for(let i=1;i<T.n;i++){
    if(inside[T.par[i]]){ inside[i]=1; continue; }
    if(reach[i]>size[i]) continue;
    inside[i]=1;
    const n=acc[5*i];
    if(n<5) continue;
    const x=acc[5*i+1]/n, y=acc[5*i+2]/n, z=acc[5*i+3]/n;
    // 樹冠の内側と下側は塊を作らず、外側の塊の間から幹と大枝を見せる
    const out=Math.hypot(x-cx,y-cy,z-cz)/spread+.35*(y-cy)/spread;
    if(out<MASS_CORE) continue;
    const r=THREE.MathUtils.clamp(1.5*Math.sqrt(Math.max(0,acc[5*i+4]/n-x*x-y*y-z*z)),.09*spread,MASS_SIZE*spread);
    found.push({x,y,z,n,r,rank:r*(.6+.4*Math.min(1.3,out))});
  }
  found.sort((a,b)=>b.rank-a.rank||b.n-a.n);
  const kept=[];
  // 2巡目は小さい塊にして、残った広い空きを埋める（枝の少ない老木で、大枝だけの所が広がりすぎないように）
  for(const scale of [1,.6]) for(const f of found){
    const c={...f,r:f.r*scale};
    if(kept.every(k=>Math.hypot(c.x-k.x,(c.y-k.y)*MASS_FLAT,c.z-k.z)>MASS_SPACE*(c.r+k.r))) kept.push(c);
  }
  // 樹冠の空きに足した枝（046 fillCherryCrown）は、裸で残らないように、塊から離れた枝先へ塊を足す。塊どうしの間は空ける
  if(T.fill) for(const i of ids.filter(i=>T.fill[i] && !T.kids[i].length).sort((a,b)=>chance(a,2)-chance(b,2))){
    const x=T.px[i], y=T.py[i], z=T.pz[i], r=spread*(.13+.09*chance(i,3));
    if(kept.every(k=>Math.hypot(x-k.x,(y-k.y)*MASS_FLAT,z-k.z)>1.15*(k.r+r))) kept.push({x,y,z,r});
  }
  // 樹冠の輪郭に突き出た枝先には、必ず小さめの塊を付ける
  const outer=[];
  for(const i of ids){
    const d=Math.hypot(T.px[i]-cx,(T.py[i]-cy)*MASS_FLAT,T.pz[i]-cz)/spread;
    if(d>1.3) outer.push([d,i]);
  }
  outer.sort((a,b)=>b[0]-a[0]);
  for(const [,i] of outer){
    const x=T.px[i], y=T.py[i], z=T.pz[i];
    if(kept.some(k=>Math.hypot(x-k.x,(y-k.y)*MASS_FLAT,z-k.z)<MASS_EDGE*k.r)) continue;
    const r=spread*(.1+.1*chance(i,1)), f=1-.6*r/Math.hypot(x-cx,y-cy,z-cz);
    kept.push({x:cx+(x-cx)*f,y:cy+(y-cy)*f,z:cz+(z-cz)*f,r});
  }
  return kept;
}
// 老いた松で針葉を付ける節。細い枝（半径2cm未満）の一定割合に届くまで、古い節へも広げる。
// 老いた松は小枝が減り、同じ割合では小さな玉が離れて付くだけになるため、樹冠の広さに対して小枝が少ないほど枝に沿って長く付ける
function leafSpan(T, p){
  const len = new Float32Array(T.n); let thin = 0, wide = 1, keep = 1;
  for (let i = 1; i < T.n; i++) {
    const q = T.par[i]; len[i] = Math.hypot(T.px[i]-T.px[q], T.py[i]-T.py[q], T.pz[i]-T.pz[q]);
    if (T.rad[i] < 0.02) thin += len[i];
    wide = Math.max(wide, Math.hypot(T.px[i], T.pz[i]));
  }
  const has = i => !T.broken?.has(i) && T.young[i] <= p.leafYears * keep && T.tips[i] <= 6 * keep;
  const need = (0.2 + 0.42 * (1 - THREE.MathUtils.smoothstep(thin / (Math.PI * wide * wide), 0.5, 2))) * thin;
  for (; keep < 30; keep *= 1.25) { let l = 0; for (let i = 1; i < T.n; i++) if (T.rad[i] < 0.03 && has(i)) l += len[i]; if (l >= need) break; }
  return { thin, has };
}

// 松の、針葉の付かない細い枝を除く。古い細枝の先が針葉を失ったまま、枝棚の下で針金のように交差して見えるため。
// 先に針葉の付く範囲（leafSpan）を決めて木に残し、配置（060）も同じ範囲を使う。針葉を先端だけに付けた長い小枝は、
// 針葉のない区間を4分の3に縮めて、房を枝へ引き寄せる。太い枝と、折れた枝・剪定の切り口は残す
const BARE_DROP=.012;
function dropBareTwigs(T,p){
  if(!T.young) return;
  const span=leafSpan(T,p), leafy=new Uint8Array(T.n), drop=new Uint8Array(T.n), away=new Float32Array(T.n).fill(9);
  for(let i=T.n-1;i>0;i--){
    const q=T.par[i];
    if(T.broken?.has(i)) away[i]=0;
    else if(span.has(i)){ leafy[i]=1; away[i]=0; }
    away[q]=Math.min(away[q],away[i]+Math.hypot(T.px[i]-T.px[q],T.py[i]-T.py[q],T.pz[i]-T.pz[q]));
  }
  for(let i=1;i<T.n;i++) drop[i]=drop[T.par[i]] || (away[i]>=9 && T.rad[i]<BARE_DROP && (T.cont[T.par[i]]!==i || T.rad[T.par[i]]<BARE_DROP)) ? 1 : 0;
  T.leafy=leafy; T.leafThin=span.thin;
  const X=T.px.slice(), Y=T.py.slice(), Z=T.pz.slice();
  for(let i=1;i<T.n;i++){
    const q=T.par[i], k=!leafy[i] && !T.broken?.has(i) ? 1-.25*(1-THREE.MathUtils.smoothstep(T.rad[i],.004,.008)) : 1;
    T.px[i]=T.px[q]+k*(X[i]-X[q]); T.py[i]=T.py[q]+k*(Y[i]-Y[q]); T.pz[i]=T.pz[q]+k*(Z[i]-Z[q]);
  }
  dropNodes(T,drop);
}
// 印を付けた節を除き、番号を詰める。枝先の数だけ数え直し、太さは変えない
function dropNodes(T,drop){
  const n=T.n, map=new Int32Array(n).fill(-1), keep=[];
  for(let i=0;i<n;i++) if(!drop[i]){ map[i]=keep.length; keep.push(i); }
  if(keep.length!==n) pickNodes(T,keep,map);
}
// 節を keep の並びに入れ替える。map は元の番号から新しい番号（なくなる節は -1）
function pickNodes(T,keep,map){
  const pick=a=>a.constructor.from(keep,i=>a[i]);
  for(const k of ['px','py','pz','dx','dy','dz','rad','order','young','light','leafy','src','leafYaw','leafGain','home']) if(T[k]) T[k]=pick(T[k]);
  if(T.leafRest) for(const k in T.leafRest) T.leafRest[k]=pick(T.leafRest[k]);
  if(T.masses) for(const k of ['weight','id']) T.masses[k]=pick(T.masses[k]);
  T.par=pick(T.par).map(q=>q<0 ? -1 : map[q]);
  T.cont=pick(T.cont).map(c=>c<0 ? -1 : map[c]);
  T.kids=pick(T.kids).map(a=>a.map(c=>map[c]).filter(c=>c>=0));
  for(const k of ['broken','deadWood','deadWear','corner']) if(T[k]) T[k]=new Map([...T[k]].filter(([i])=>map[i]>=0).map(([i,v])=>[map[i],v]));
  T.scars=remapScars(T,map);
  T.n=keep.length;
  countTips(T);
}
function countTips(T){
  T.tips=new Int32Array(T.n);
  for(let i=T.n-1;i>=0;i--){ if(!T.kids[i].length) T.tips[i]=1; if(i) T.tips[T.par[i]]+=T.tips[i]; }
}
