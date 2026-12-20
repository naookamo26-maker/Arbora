// 候補・簡易表示のWorkerと本体で小枝の判定を共有する。
const twigOn = S => !!(P.twigs && S.kind === 'sim' && !S.needle && !['pine', 'cedar', 'fir'].includes(S.leafShape));
const twigLeaves = S => S.opp ? 5 : 7;
/* ---------- 葉 ---------- */
function leafGeometry(){
  // 軽量化のため葉は2枚の三角形だけのひし形にする（中央の葉脈で少し折って立体感を残す）
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0,  0.2, 0.38, 0.07,  0.02, 1, 0,  -0.2, 0.38, 0.07], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0.5, 0,  1, 0.38,  0.55, 1,  0, 0.38], 2));   // 葉のUV：横が幅、縦が長さ
  g.computeVertexNormals();
  return g;
}
const GOLDEN = Math.PI * (3 - Math.sqrt(5)); // 137.5°

function leafMatrices(tree, p, leafTri){   // leafTri：葉1つの三角形数（Worker では葉の形を作れないので画面側から渡す）
  if(p.leafAmount===0) return [];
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
  const isLeafNode0 = i => !(T.young ? T.young[i] > p.leafYears || T.tips[i] > 6 : T.tips[i] > p.leafZone);
  // 短枝の葉：広葉樹の多くは、数年前に伸びた枝の途中にも短枝（ほとんど伸びない枝）が毎年出て、そこに数枚の葉をつける。
  // サクラ・ブナは短枝が多く、古い枝の途中まで葉がつく。シラカバの短枝は2枚、カエデは対生の1対。
  // ナラは葉が枝先に集まり（輪生状）、枝の途中の短枝は少ない。ケヤキは細い小枝の先に葉が並び、太い枝の途中にはほとんどつかない。
  // spur：短枝1か所あたりの葉の量（房の数）。spurAge：短枝が葉をつけ続ける枝の年数。spurTips：その先の枝先の数がこれ以下の枝だけ
  const SPx = SPECIES[p.species] || {}, spur = T.young && !p.needle ? (SPx.spur ?? 1) : 0, spurAge = SPx.spurAge ?? 10, spurTips = SPx.spurTips ?? 24;
  const isSpur = i => spur > 0 && !isLeafNode0(i) && T.young[i] <= spurAge && T.tips[i] <= spurTips;
  const liveCount=T.liveNodeCount??T.n;
  const isLeafNode = i => i>=liveCount ? T.sprouts.has(i) : !T.broken?.has(i) && (isLeafNode0(i) || isSpur(i));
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
  const pineLoad=i=>1/Math.sqrt(1+0.22*(shoots.get(clumpOf[i])-1));
  const rawBase = i => isSpur(i) ? spur * (shellOf ? shellOf(i) : 1) * (1 - 0.5 * T.young[i] / (spurAge + 1)) : (p.leafPer + (T.kids[i].length ? 0 : 1)) * (T.light ? 0.4 + 0.6 * T.light[i] : 1) * (T.young ? Math.max(0.3, 1 - 0.18 * T.young[i]) : 1) * (shellOf ? shellOf(i) : 1) * (T.tips[i] <= 2 ? tipB : tipO);
  // 満開時は若い短枝の周囲にも房を重ね、枝ごとに花の濃淡を作る。
  const bloomWeight=i=>(isSpur(i) ? 2.8 : 1)*(1+0.23*Math.sin(clumpOf[i]*1.73+p.seed));
  const rawOf=i=>T.sprouts?.has(i) ? 2*p.leafAmount : rawBase(i)*(blooming ? bloomWeight(i) : 1)*(pine ? pineLoad(i)*(1+0.85*apex(i)) : 1);
  // 葉の上限を超えるときは、途中で打ち切らずに全体を同じ割合で減らす（樹冠の一部だけ葉がなくなるのを防ぐ）
  let sum = 0; for (let i = 1; i < T.n; i++) if (isLeafNode(i)) sum += rawOf(i);
  // 小枝：1つに葉が twigLeaves 枚。葉の総数は房のときと同じにして、置く数を減らす
  const SP = SPECIES[p.species], TW = !blooming && !p.needle && twigOn(SP), perK = TW ? SP.cluster / twigLeaves(SP) : 1;
  sum *= perK;
  // 葉の三角形の総数にも上限を設ける（約140万）。スマホ（Pixel など）のGPUは1フレームに描ける三角形の量に限りがあり、
  // 超えると葉ではなく幹や枝の頂点まで飛んで壊れる。小枝や写真の葉は1つあたりの三角形が多いので、そのぶん置く数を減らす
  const triPer = Math.max(1, leafTri ?? speciesLeafGeo(SP,p).attributes.position.count / 3);
  const capK = Math.min(1, Math.min(TW ? 58000 * perK : 58000, (pine ? 1.37e6 : 1.4e6) / triPer) / Math.max(1, sum));   // 1つの描画で65535枚を超えると、一部の端末（モバイルGPU）で頂点が壊れて表示されるため6万枚未満に抑える
  let k = 0;
  for (let i = 1; i < T.n; i++) {
    if (!isLeafNode(i)) continue;
    if (!T.sprouts?.has(i) && floorL > 0 && T.py[i] < floorL * 0.95 && R() > (T.py[i] - floorL * 0.6) / (floorL * 0.35)) continue;   // 広葉樹はここ数年に伸びた細い枝に葉をつける（古い枝の短枝にも葉が出る）
    t.set(T.dx[i], T.dy[i], T.dz[i]).normalize();
    n.set(0,1,0); if (Math.abs(t.y) > 0.9) n.set(1,0,0);
    n.crossVectors(n, t).normalize(); b.crossVectors(t, n);
    // 樹冠全体の枚数制限で萌芽が裸にならないよう、先端に最低一房を残す。
    const tip=T.sprouts?.has(i) && !T.kids[i].length;
    const raw=Math.max(tip?1:0,rawOf(i)*capK*perK);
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
      if (TW && m === 0 && !T.kids[i].length) ax.copy(t).addScaledVector(o, 0.25);   // 枝先の小枝は枝の延長に付く
      if(pine){
        // 針葉を支える新梢は枝の上面から光へ立ち上がる。
        // 同じ節の芽も周囲へ扇状に開かせ、葉群の下に空間を残す。
        ax.multiplyScalar(0.28).addScaledVector(t,0.18);
        ax.x+=0.49*Math.cos(th);
        ax.z+=0.49*Math.sin(th);
        ax.y=Math.abs(ax.y)*0.6+0.72-0.3*p.leafDroop;
      }else{
        ax.y -= p.leafDroop * (TW ? 0.5 : 1);
        if(p.needle) ax.y*=0.35;
      }
      ax.normalize();
      if(pine){
        // 三つ又の左右を水平に保つ。
        side.set(-ax.z,0,ax.x);
        if(side.lengthSq()<1e-8) side.set(1,0,0);
        side.normalize();
        nn.crossVectors(side,ax).normalize();
      }else if (TW) {
        // 小枝の面（葉の面）を空へ向ける：上向きのベクトルから軸の成分を除いた向きを法線にする。少しだけばらつかせる
        nn.set((R() - 0.5) * 0.5, 1, (R() - 0.5) * 0.5).addScaledVector(ax, -ax.y);
        if (nn.lengthSq() < 1e-4) nn.copy(o); nn.normalize();
        side.crossVectors(ax, nn).normalize(); nn.crossVectors(side, ax).normalize();
      } else {
      side.crossVectors(ax, o); if (side.lengthSq() < 1e-6) side.set(1,0,0); side.normalize();
      nn.crossVectors(side, ax).normalize();
      }
      const sc = (T.sprouts?.has(i) ? .74 : 1) * (pine ? 0.82+0.16*pineLoad(i)+0.12*apex(i) : 1) * (blooming ? 0.16 : p.leafSize) * (0.75 + R() * 0.5) * Math.min(1.6, 1 / Math.sqrt(capK));   // 数を減らした分は葉を少し大きくして量感を保つ
      const m4 = new THREE.Matrix4().makeBasis(side.clone().multiplyScalar(sc), ax.clone().multiplyScalar(sc), nn.clone().multiplyScalar(sc));
      const f = R();
      if(pine || cherry || T.sprouts?.has(i)){
        const q=T.par[i], u=pine ? 0.96*f : f;
        m4.setPosition(T.px[i]*(1-u)+T.px[q]*u,T.py[i]*(1-u)+T.py[q]*u,T.pz[i]*(1-u)+T.pz[q]*u);
      }else m4.setPosition(T.px[i] - T.dx[i]*p.seg*f, T.py[i] - T.dy[i]*p.seg*f, T.pz[i] - T.dz[i]*p.seg*f);
      if (p.spray && !pine && !cherry && !T.sprouts?.has(i)) {
        // シミュレーションしない細かな小枝の分：枝のまわりに房状に散らして、樹冠の密度を出す（小枝そのものが広がるので控えめ）
        const rr = p.spray * (TW ? 0.5 : 1) * (1 + 0.5 * sh) * Math.sqrt(R());
        m4.elements[12] += o.x * rr + t.x * p.spray * 0.6 * R(); m4.elements[13] += o.y * rr + t.y * p.spray * 0.6 * R(); m4.elements[14] += o.z * rr + t.z * p.spray * 0.6 * R();
      }
      if (p.crown && p.crownS * crownMargin(p.crown, m4.elements[12] / p.crownS, m4.elements[13] / p.crownS, m4.elements[14] / p.crownS) < -1.5) continue;   // 輪郭から大きくはみ出す葉だけ付けない（縁は枝先の葉のままにする）
      m4.node = i; m4.clump = clumpOf[i];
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
  // 房の中心を求め、葉を中心へ少し寄せて房を締める（房と房のあいだに隙間ができる）
  const cen = new Map();
  for (const m of out) { let c = cen.get(m.clump); if (!c) cen.set(m.clump, c = [0, 0, 0, 0]); c[0] += m.elements[12]; c[1] += m.elements[13]; c[2] += m.elements[14]; c[3]++; }
  let gx = 0, gy = 0, gz = 0; for (const m of out) { gx += m.elements[12]; gy += m.elements[13]; gz += m.elements[14]; }
  if (out.length) { gx /= out.length; gy /= out.length; gz /= out.length; }
  const ids = new Map(); let nid = 0;
  for (const [key, c] of cen) { c[0] /= c[3]; c[1] /= c[3]; c[2] /= c[3]; ids.set(key, nid++); }
  const tight = (pine || cherry) ? 0 : (p.clumpTight ?? 0.25), v = new THREE.Vector3(), w = new THREE.Vector3();
  for (const m of out) {
    const c = cen.get(m.clump), e = m.elements;
    if (c[3] > 2) { e[12] += (c[0] - e[12]) * tight; e[13] += (c[1] - e[13]) * tight; e[14] += (c[2] - e[14]) * tight; }
    // 房の法線：房の中心から外へ向く向き（房が丸い塊として光る）。樹冠全体の外向きと上向きも少し混ぜる
    v.set(e[12] - c[0], e[13] - c[1], e[14] - c[2]); const l = v.length();
    if (l > 1e-4) v.multiplyScalar(1 / l); else v.set(0, 1, 0);
    w.set(e[12] - gx, (e[13] - gy) * 0.6, e[14] - gz).normalize();
    v.multiplyScalar(c[3] > 2 ? 1 : 0.3).addScaledVector(w, 0.45).add(new THREE.Vector3(0, 0.25, 0)).normalize();
    m.cn = [v.x, v.y, v.z]; m.cid = ids.get(m.clump);
  }
  return out;
}

