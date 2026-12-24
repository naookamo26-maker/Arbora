/* ---------- 葉・花・針葉の配置 ----------
   置く単位は「小枝」（sprig。110-leaf-shapes.js）。軸に葉や花が実寸で付いた長さ20〜45cmのまとまりで、必ず枝の上から生える。
   数は三角形の予算ではなく細い枝の長さと樹冠の広さで決め、描く細かさは距離に応じて変える（112-leaf-lod.js）。 */
const BLOOM_UNIT = 0.1;    // 花の小枝の座標の単位（m）
const SPRIG_MAX = 48000;   // 置く小枝の数の上限（針葉樹は 58000）
const PINE_SPRIG_MAX = 36000;   // 松の上限。全景で描く三角形を約140万までに収める
const BLOOM_PUFF = .7;    // 花の玉の中心どうしの間隔（m）
const GOLDEN = Math.PI * (3 - Math.sqrt(5)); // 137.5°

// density に true を渡すと、小枝を置かずに、置く密さだけを返す（042 の shapeTree が、編集の前後で密さをそろえるのに使う）
function leafMatrices(tree, p, density=false){
  if(p.leafAmount===0) return density ? null : [];
  // 配置判定と乱数は編集前と共通。
  const T=tree.leafRest ? {...tree,...tree.leafRest} : tree;
  const R = rng(p.seed * 31 + 5);
  const out = [];
  const t = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3(), o = new THREE.Vector3(), ax = new THREE.Vector3(), side = new THREE.Vector3(), nn = new THREE.Vector3();
  const pine=p.species==='マツ', cherry=p.species==='サクラ';
  const blooming=cherry && p.blossom;
  const tilt = THREE.MathUtils.degToRad(p.leafTilt);
  // 葉の房：枝先から測った広がりが D 以下の小枝のまとまりを1つの房とする（その親はもっと大きい）。
  // 長い枝の途中の葉は、D 四方の格子で房に分ける
  const D = p.clumpSize || 0.8, Lm = new Float32Array(T.n), clumpOf = new Int32Array(T.n);
  for (let i = T.n - 1; i > 0; i--) { const q = T.par[i]; Lm[q] = Math.max(Lm[q], Lm[i] + Math.hypot(T.px[i]-T.px[q], T.py[i]-T.py[q], T.pz[i]-T.pz[q])); }
  for (let i = 0; i < T.n; i++) {
    if (Lm[i] > D) { clumpOf[i] = -1 - ((Math.floor(T.px[i] / D) * 73856093) ^ (Math.floor(T.py[i] / D) * 19349663) ^ (Math.floor(T.pz[i] / D) * 83492791)); continue; }
    const q = T.par[i];
    clumpOf[i] = q >= 0 && Lm[q] <= D ? clumpOf[q] : i;
  }
  // 細い枝（半径2cm未満）の長さ。葉の付く枝がこの一定割合に届くまで、古い短枝や太めの枝にも葉を付ける（keep）。
  // 老木は若い枝が少なく、若木と同じ条件では数か所の枝先にだけ葉が固まるため
  const len = new Float32Array(T.n); let thin = 0;
  for (let i = 1; i < T.n; i++) { const q = T.par[i]; len[i] = Math.hypot(T.px[i]-T.px[q], T.py[i]-T.py[q], T.pz[i]-T.pz[q]); if (T.rad[i] < 0.02) thin += len[i]; }
  if (T.leafThin) thin = T.leafThin;   // 針葉のない細枝を除く前の長さ
  let keep = 1, allThin = false;
  const isLeafNode0 = i => !(T.young ? T.young[i] > p.leafYears * keep || T.tips[i] > 6 * keep : T.tips[i] > p.leafZone);
  // 短枝の葉：広葉樹の多くは、数年前に伸びた枝の途中にも短枝（ほとんど伸びない枝）が毎年出て、そこに数枚の葉をつける。
  // サクラ・ブナは短枝が多く、古い枝の途中まで葉がつく。シラカバの短枝は2枚、カエデは対生の1対。
  // ナラは葉が枝先に集まり（輪生状）、枝の途中の短枝は少ない。ケヤキは細い小枝の先に葉が並び、太い枝の途中にはほとんどつかない。
  // spur：短枝1か所あたりの葉の量（房の数）。spurAge：短枝が葉をつけ続ける枝の年数。spurTips：その先の枝先の数がこれ以下の枝だけ
  const SPx = SPECIES[p.species] || {}, spur = T.young && !p.needle ? (SPx.spur ?? 1) : 0, spurAge = SPx.spurAge ?? 10, spurTips = SPx.spurTips ?? 24;
  const isSpur = i => spur > 0 && !isLeafNode0(i) && (allThin && T.rad[i] < 0.035 + 0.03 * (tree.masses?.old || 0) || T.young[i] <= spurAge * keep && T.tips[i] <= spurTips * keep);
  const isLeafNode = i => !T.broken?.has(i) && !T.deadWood?.has(i) && (T.leafy ? T.leafy[i] === 1 : isLeafNode0(i) || isSpur(i));
  if (T.young) {
    const need = (p.needle ? 0.2 : 0.6) * thin;
    for (; keep < 8; keep *= 1.25) { let l = 0; for (let i = 1; i < T.n; i++) if (T.rad[i] < 0.03 && isLeafNode(i)) l += len[i]; if (l >= need) break; }
  }
  // 満開の桜は古い短枝にも毎年花が付く。直径7cmまでの枝は年数によらずすべて花の対象にし、花のない枝を残さない
  allThin = blooming;
  // 枝先への集まり方：tipBias が大きいほど葉が枝先に集まる（ナラ）。小さいと枝に沿って並ぶ（ブナ・カエデ）
  const tipB = SPx.tipBias ?? 1.25, tipO = Math.max(0.2, 2.05 - tipB);
  // 陰への強さ：shadeIntol が大きいほど樹冠の内側（日陰）に葉が少ない。陽樹のシラカバは大きく、陰樹のブナ・カエデは小さい
  const shadeI = SPx.shadeIntol ?? 0.8;
  // 孤立木：葉は樹冠の外側の殻に厚く集まり、内側は暗くまばらになる。
  // 樹冠の中心から見た方向ごとに、いちばん外の枝までの距離を測り、そこからの深さで葉の数を変える
  const sh = p.open || 0, AZ = 16, EL = 8;
  let shellOf = null;
  if (sh > 0 && T.young) {
    let cx = 0, cy = 0, cz = 0, cn = 0;
    for (let i = 1; i < T.n; i++) if (isLeafNode(i)) { cx += T.px[i]; cy += T.py[i]; cz += T.pz[i]; cn++; }
    if (cn) {
      cx /= cn; cy /= cn; cz /= cn;
      const far = new Float32Array(AZ * EL);
      const bin = i => { const x = T.px[i] - cx, y = T.py[i] - cy, z = T.pz[i] - cz, d = Math.hypot(x, y, z) || 1e-6;
        const a = Math.min(AZ - 1, Math.floor((Math.atan2(z, x) / (2 * Math.PI) + 0.5) * AZ)), e = Math.min(EL - 1, Math.floor((y / d * 0.5 + 0.5) * EL)); return [e * AZ + a, d]; };
      for (let i = 1; i < T.n; i++) if (isLeafNode(i)) { const [b, d] = bin(i); if (d > far[b]) far[b] = d; }
      // 隣の方向とならして、殻の形をなめらかにする
      const f2 = far.slice();
      for (let e = 0; e < EL; e++) for (let a = 0; a < AZ; a++) { let m = far[e * AZ + a]; for (let da = -1; da <= 1; da++) m = Math.max(m, 0.92 * far[e * AZ + (a + da + AZ) % AZ]); f2[e * AZ + a] = m; }
      const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      shellOf = i => { const [b, d] = bin(i), r = d / (f2[b] || d);
        return 1 + sh * (pine ? 0.24 : 1) * (1.0 * ss(0.62, 0.92, r) - 0.875 * shadeI * (1 - ss(0.35, 0.7, r))); };
    }
  }
  // 孤立木：地面近くの葉は付けない（幹と太い枝が見えるように）。下端の少し上から徐々に減らす
  let floorL = 0; if (sh > 0) { let top = 0; for (let i = 0; i < T.n; i++) top = Math.max(top, T.py[i]); floorL = Math.max(1.2, 0.22 * top) * sh; }
  // 松は同じ短枝群の中で新梢が密集するほど一芽あたりの葉を減らす。
  // 疎な上部は房を保ち、混み合った棚には枝が透ける隙間を残す。
  const shoots = new Map();
  if(pine) for(let i=1;i<T.n;i++) if(isLeafNode(i)){
    const id=clumpOf[i];
    shoots.set(id,(shoots.get(id)||0)+1);
  }
  const pineTop=pine ? Math.max(1,T.py.reduce((a,b)=>Math.max(a,b),0)) : 1;
  const apex=i=>THREE.MathUtils.smoothstep(T.py[i]/pineTop,0.70,0.94);
  // 小枝の減った古木は、残った小枝が長く茂る
  const pineFull=pine ? 1+0.18*THREE.MathUtils.smoothstep(p.age,35,65)+0.14*THREE.MathUtils.smoothstep(p.age,70,100) : 1;
  // 房ごとの濃淡。濃く茂る房と、枝の透ける房を混ぜる
  const denseOf=new Map(), pineDense=i=>{
    const id=clumpOf[i];
    if(!denseOf.has(id)) denseOf.set(id,.5+1.1*rng(p.seed*37+id)());
    return denseOf.get(id);
  };
  const pineLoad=i=>1/Math.sqrt(1+0.22*(shoots.get(clumpOf[i])-1));
  const rawBase = i => isSpur(i) ? spur * (shellOf ? shellOf(i) : 1) * (1 - 0.5 * Math.min(1, T.young[i] / (spurAge * keep + 1))) : (p.leafPer + (T.kids[i].length ? 0 : 1)) * (T.light ? 0.4 + 0.6 * T.light[i] : 1) * (T.young ? Math.max(0.3, 1 - 0.18 * T.young[i]) : 1) * (shellOf ? shellOf(i) : 1) * (T.tips[i] <= 2 ? tipB : tipO);
  // 満開時は、枝が少ない場所（樹冠から突き出た枝など）ほど1節あたりの花を増やし、混み合った場所の分を回す。
  // 節の数が同じ重みだと、まわりに小枝のない枝だけ花がまばらで裸に見える
  const cellOf=i=>`${Math.floor(T.px[i]/0.6)},${Math.floor(T.py[i]/0.6)},${Math.floor(T.pz[i]/0.6)}`, wood=new Map();
  let crowd=0, crowdN=0;
  if(blooming){
    for(let i=1;i<T.n;i++) if(isLeafNode(i)) wood.set(cellOf(i),(wood.get(cellOf(i))||0)+1);
    for(const c of wood.values()){ crowd+=c*c; crowdN+=c; }
    crowd/=Math.max(1,crowdN);
  }
  const room=i=>blooming ? THREE.MathUtils.clamp(Math.sqrt(crowd/(wood.get(cellOf(i))||1)),0.7,3) : 1;
  // 満開時は若い短枝の周囲にも房を重ね、枝ごとに花の濃淡を作る。
  // 小枝の塊（049-twig-masses.js）の外は花を減らし、塊の間に空と枝を見せる
  const mass=blooming ? tree.masses : null;
  const puffs=blooming ? bloomPuffs(T,p.seed,isLeafNode) : null;
  const full=i=>(mass && i<mass.weight.length ? mass.gap+(1-mass.gap)*mass.weight[i] : 1)*(puffs ? puffs.weight[i] : 1);
  const bloomWeight=i=>(isSpur(i) ? 2.8 : 1)*(1+0.23*Math.sin(clumpOf[i]*1.73+p.seed));
  const rawOf=i=>rawBase(i)*(blooming ? bloomWeight(i)*room(i)*full(i) : 1)*(pine ? pineLoad(i)*(1+0.85*apex(i))*pineDense(i) : 1);
  let sum = 0, nodes = 0; for (let i = 1; i < T.n; i++) if (isLeafNode(i)) { sum += rawOf(i); nodes += room(i)*full(i); }
  // 小枝の数：細い枝1mあたりの本数（SPECIES の sprigs）を基準にし、枝の少ない老木では樹冠の広さも見て補う
  const SP = SPECIES[p.species], broad = !blooming && !p.needle;
  let want = sum;
  if (T.young) {
    let w = 0; for (let i = 1; i < T.n; i++) w = Math.max(w, Math.hypot(T.px[i], T.pz[i]));
    const byLength = (thin + (blooming && tree.masses ? .8*tree.masses.lost : 0)) * SP.sprigs;
    want = Math.max(byLength, Math.sqrt(byLength * SP.sprigArea * Math.PI * w * w)) * p.leafAmount / baseShape.leafAmount;
  }
  // 枝張りを縮めても花の量は減らさない。樹冠が狭い分だけ花を密にする
  if(blooming && tree.masses) want/=Math.min(1,cherrySpread(p.age));
  const most = T.young ? (pine ? PINE_SPRIG_MAX : SPRIG_MAX) : 58000;
  want = Math.min(want, most);
  // 上限を超えるときも途中で打ち切らず、全体を同じ割合で減らす。半分は葉の付く節へ均等に配り、裸の枝を残さない
  const even = T.young ? 0.5 : 0;
  let perNode = want / Math.max(1, nodes), perRaw = want / Math.max(1e-6, sum);
  if (density) return [perNode, perRaw];
  // 造形で枝を消した・樹冠の形を変えたときは、残りの葉の密さを編集前と同じにする。描ける数には上限を置く
  if (tree.leafEven) { perNode *= tree.leafEven[0]; perRaw *= tree.leafEven[1]; }
  const gainOf = i => T.leafGain?.[i] ?? 1;
  if (T.leafGain) {
    let all = 0; for (let i = 1; i < T.n; i++) if (isLeafNode(i)) all += ((1-even)*rawOf(i)*perRaw + even*perNode*room(i)*full(i)) * gainOf(i);
    const fit = Math.min(1, Math.min(1.4 * most, 58000) / Math.max(1, all)); perNode *= fit; perRaw *= fit;
  }
  let k = 0;
  for (let i = 1; i < T.n; i++) {
    if (!isLeafNode(i)) continue;
    if (floorL > 0 && T.py[i] < floorL * 0.95 && R() > (T.py[i] - floorL * 0.6) / (floorL * 0.35)) continue;   // 広葉樹はここ数年に伸びた細い枝に葉をつける（古い枝の短枝にも葉が出る）
    t.set(T.dx[i], T.dy[i], T.dz[i]).normalize();
    n.set(0,1,0); if (Math.abs(t.y) > 0.9) n.set(1,0,0);
    n.crossVectors(n, t).normalize(); b.crossVectors(t, n);
    const lone=mass && !T.kids[i].length && T.rad[i]<.02;   // 塊の外に残した枝先にも花束を1つ付ける
    const gain=gainOf(i), raw=Math.max(lone && gain>.5 ? 1 : 0,Math.max(lone?1:0,(1-even)*rawOf(i)*perRaw + even*perNode*room(i)*full(i))*gain);
    const per = Math.floor(raw) + (R() < raw % 1 ? 1 : 0);
    for (let m = 0; m < per; m++, k++) {
      const th = k * GOLDEN;
      o.copy(n).multiplyScalar(Math.cos(th)).addScaledVector(b, Math.sin(th));
      ax.copy(o).multiplyScalar(Math.sin(tilt)).addScaledVector(t, Math.cos(tilt));
      if (blooming) {
        // 花柄を枝の周囲に開き、枝先ほど外側へ向ける。
        ax.addScaledVector(t,0.24+0.32*Math.cos(th*0.37));
        ax.y+=0.27*Math.sin(th*0.73);
      }
      if (blooming && m === 0 && !T.kids[i].length) {
        // 枝先の花の小枝は枝の延長に付け、節の先へ伸びる枝の端まで花で包む。造形で曲げた枝は、曲げた後の向きに合わせる
        const q=T.par[i], w=tree.leafYaw?.[i] || 0, x=tree.px[i]-tree.px[q], z=tree.pz[i]-tree.pz[q];
        ax.set(Math.cos(w)*x-Math.sin(w)*z,tree.py[i]-tree.py[q],Math.cos(w)*z+Math.sin(w)*x).normalize().addScaledVector(o,.2);
      }
      if (broad && m === 0 && !T.kids[i].length) ax.copy(t).addScaledVector(o, 0.25);   // 枝先の小枝は枝の延長に付く
      if(pine){
        // 針葉を支える新梢は枝の上面から光へ立ち上がる。
        // 同じ節の芽も周囲へ扇状に開かせ、葉群の下に空間を残す。
        // 棚の縁へ寝かせて広げ、樹頂だけは立てる。
        const rise=apex(i);
        ax.multiplyScalar(0.28).addScaledVector(t,0.30);
        ax.x+=0.62*Math.cos(th);
        ax.z+=0.62*Math.sin(th);
        ax.y=Math.abs(ax.y)*0.4+0.30+0.45*rise+0.38*Math.abs(Math.sin(th*0.73))-0.3*p.leafDroop;   // 立つ芽と寝る芽を混ぜて、棚に厚みを出す
      }else{
        ax.y -= p.leafDroop * (broad ? 0.5 : 1);
        if(p.needle) ax.y*=0.35;
        if(p.needle && m===0 && !T.kids[i].length) ax.copy(t).addScaledVector(o,0.3);   // スギの枝先の小枝は枝の延長に付き、起きた先の形を見せる
      }
      ax.normalize();
      if(pine){
        // 三つ又の左右を水平に保つ。
        side.set(-ax.z,0,ax.x);
        if(side.lengthSq()<1e-8) side.set(1,0,0);
        side.normalize();
        nn.crossVectors(side,ax).normalize();
      }else if (broad) {
        // 小枝の面（葉の面）を空へ向ける：上向きのベクトルから軸の成分を除いた向きを法線にする。少しだけばらつかせる
        nn.set((R() - 0.5) * 0.5, 1, (R() - 0.5) * 0.5).addScaledVector(ax, -ax.y);
        if (nn.lengthSq() < 1e-4) nn.copy(o); nn.normalize();
        side.crossVectors(ax, nn).normalize(); nn.crossVectors(side, ax).normalize();
      } else {
      side.crossVectors(ax, o); if (side.lengthSq() < 1e-6) side.set(1,0,0); side.normalize();
      nn.crossVectors(side, ax).normalize();
      }
      // 大きさは実寸のまま。個体差だけを付け、数を減らした分を拡大で補うことはしない
      const sc = (pine ? (0.82+0.16*pineLoad(i)+0.12*apex(i))*pineFull : 1) * (blooming ? BLOOM_UNIT : p.leafSize) * (blooming ? 0.88 + R() * 0.24 : 0.8 + R() * 0.4);
      const m4 = new THREE.Matrix4().makeBasis(side.clone().multiplyScalar(sc), ax.clone().multiplyScalar(sc), nn.clone().multiplyScalar(sc));
      // 花の付いた枝先は、先端まで花で隠す。節の途中にだけ付くと、残りが針のように出る
      const f = R() * (blooming && !m && !T.kids[i].length ? .2 : 1);
      if(T.young){
        const q=T.par[i], u=pine ? 0.96*f : f;
        m4.setPosition(T.px[i]*(1-u)+T.px[q]*u,T.py[i]*(1-u)+T.py[q]*u,T.pz[i]*(1-u)+T.pz[q]*u);
      }else m4.setPosition(T.px[i] - T.dx[i]*p.seg*f, T.py[i] - T.dy[i]*p.seg*f, T.pz[i] - T.dz[i]*p.seg*f);
      if(puffs) m4.puff=puffs.near[i];
      m4.node = i; m4.clump = clumpOf[i]; if(mass) m4.mass=mass.id[i]??-1;
      if(tree.leafRest){
        const q=T.par[i], u=pine ? 0.96*f : f;
        if(tree.leafYaw?.[i]){
          // 葉の付け根を軸に水平回転。行列のY成分と各軸の長さは変えない。
          const e=m4.elements, angle=tree.leafYaw[i], cs=Math.cos(angle), sn=Math.sin(angle);
          const x0=T.px[i]*(1-u)+T.px[q]*u, z0=T.pz[i]*(1-u)+T.pz[q]*u;
          e[12]-=x0; e[14]-=z0;
          for(let j=0;j<=12;j+=4){
            const x=e[j],z=e[j+2];
            e[j]=cs*x+sn*z; e[j+2]=cs*z-sn*x;
          }
          e[12]+=x0; e[14]+=z0;
        }
        for(const [k,key] of ['px','py','pz'].entries()){
          m4.elements[12+k]+=(tree[key][i]-T[key][i])*(1-u)+(tree[key][q]-T[key][q])*u;
        }
      }
      out.push(m4);
      if (out.length >= 60000) break;
    }
    if (out.length >= 60000) break;
  }
  // 房の中心を求める
  const cen = new Map();
  for (const m of out) { let c = cen.get(m.clump); if (!c) cen.set(m.clump, c = [0, 0, 0, 0]); c[0] += m.elements[12]; c[1] += m.elements[13]; c[2] += m.elements[14]; c[3]++; }
  let gx = 0, gy = 0, gz = 0; for (const m of out) { gx += m.elements[12]; gy += m.elements[13]; gz += m.elements[14]; }
  if (out.length) { gx /= out.length; gy /= out.length; gz /= out.length; }
  const hearts=new Map();
  for(const m of out) if(m.mass>=0){
    let c=hearts.get(m.mass); if(!c) hearts.set(m.mass,c=[0,0,0,0]);
    for(let k=0;k<3;k++) c[k]+=m.elements[12+k];
    c[3]++;
  }
  for(const c of hearts.values()) for(let k=0;k<3;k++) c[k]/=c[3];
  const ids = new Map(); let nid = 0;
  for (const [key, c] of cen) { c[0] /= c[3]; c[1] /= c[3]; c[2] /= c[3]; ids.set(key, nid++); }
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  for (const m of out) {
    const c = cen.get(m.clump), e = m.elements;
    // 房の法線：房の中心から外へ向く向き（房が丸い塊として光る）。樹冠全体の外向きと上向きも少し混ぜる
    v.set(e[12] - c[0], e[13] - c[1], e[14] - c[2]); const l = v.length();
    if (l > 1e-4) v.multiplyScalar(1 / l); else v.set(0, 1, 0);
    const b=hearts.get(m.mass);
    if(b){
      // 大きな塊の丸みでも光を受け、上側は明るく下側は陰になる
      w.set(e[12]-b[0],1.3*(e[13]-b[1]),e[14]-b[2]);
      v.multiplyScalar(.35).addScaledVector(w,1.5/(w.length()||1));
    }
    if(m.puff>=0){
      // 花の玉ごとの丸み。隣の玉との谷は互いに横を向き、上側は日なた、下側は陰になる
      const a=puffs.at[m.puff], h=.13/(Math.hypot(e[4],e[5],e[6])||1);
      w.set(e[12]+h*e[4]-a[0],1.2*(e[13]+h*e[5]-a[1]),e[14]+h*e[6]-a[2]);
      v.normalize().addScaledVector(w,2/(w.length()||1));
    }
    v.multiplyScalar(c[3] > 2 ? 1 : 0.3).addScaledVector(w.set(e[12] - gx, (e[13] - gy) * 0.6, e[14] - gz).normalize(), 0.45).add(new THREE.Vector3(0, 0.25, 0)).normalize();
    m.cn = [v.x, v.y, v.z]; m.cid = ids.get(m.clump);
  }
  return out;
}

// 花の玉。満開の枝は短枝ごとの花束が集まって、こぶし二つほどから頭ほどの玉が連なって見える。
// 細い枝の上に玉の中心を一定の間隔で選び、中心の近くへ花を寄せて、玉と玉の間に谷を作る。
// 返す値：玉の中心 at、節ごとの一番近い玉 near、花の濃さ weight
function bloomPuffs(T,seed,has){
  const S=BLOOM_PUFF, {n,px,py,pz}=T, at=[], cells=new Map(), ids=[], lot=new Float32Array(n), R=rng(seed*41+9);
  const key=(x,y,z)=>`${x},${y},${z}`, cell=v=>Math.floor(v/S);
  for(let i=1;i<n;i++) if(has(i)){ ids.push(i); lot[i]=R(); }
  const find=(x,y,z,reach)=>{
    let best=reach, hit=-1; const a=cell(x), b=cell(y), c=cell(z);
    for(let u=-1;u<2;u++) for(let v=-1;v<2;v++) for(let w=-1;w<2;w++) for(const k of cells.get(key(a+u,b+v,c+w))||[]){
      const d=Math.hypot(x-at[k][0],y-at[k][1],z-at[k][2]);
      if(d<best){ best=d; hit=k; }
    }
    return [hit,best];
  };
  for(const i of ids.slice().sort((a,b)=>lot[a]-lot[b])){
    if(find(px[i],py[i],pz[i],S*(.8+.35*(lot[i]*17%1)))[0]>=0) continue;
    const k=key(cell(px[i]),cell(py[i]),cell(pz[i]));
    if(!cells.has(k)) cells.set(k,[]);
    cells.get(k).push(at.length); at.push([px[i],py[i],pz[i]]);
  }
  const near=new Int32Array(n).fill(-1), weight=new Float32Array(n).fill(1);
  for(const i of ids){
    const [k,d]=find(px[i],py[i],pz[i],1.2*S);
    near[i]=k; weight[i]=1-.9*THREE.MathUtils.smoothstep(d/S,.22,.62);
  }
  return {at,near,weight};
}
