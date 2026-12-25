/* ---------- 根（地表に見える根張り） ----------
   幹の根元のルートフレア（050 の FL）の張り出しの向きから、太い根（側根）を外へ伸ばし、地表の形に沿わせて這わせる。
   根は「地表の形」（ROOT_SURFACES）だけを見て育つので、平らな地面のほかに、岩などの形に差し替えられる。

   地表の形は次の2つの関数で表す（距離は m）。
     f(x, y, z)    ：地表からの符号付き距離（地上が正、地中が負）。正確な距離でなくてよいが、地表の近くでは距離に近いこと
     soil(x, y, z) ：その所の地表が土か（1）、岩か（0）。土なら根は先へ行くほど地中へ潜り、岩なら潜れずに表面を這って下へ流れる
   岩を足すときは、地面と岩の距離をなめらかに合わせ（smin）、soil を岩の近くで 0 にすればよい。

   地表での見え方は3つの値で決める（樹種ごとの値 × スライダー）。
     rootExpose：地表に根が見える範囲（幹から何 m 先まで根が見えるか）
     rootRise  ：根張りが幹を上る高さ（板根のように、根の付け根が幹の高い所から立ち上がる）
     rootLift  ：地面からの浮き上がり（根の断面のどれだけが地上に出るか）
   根の通り道：
     1. 主根の向きはフレアの張り出し（lob）に合わせる。太い張り出しほど太い根になる
     2. 毎歩、外向き・ゆらぎ（1次の自己回帰）・下り坂（岩の側面を流れ落ちる）・ほかの根を避ける向きを、地表の接平面で合わせる
     3. 進んだ先を地表へ引き戻す。根の中心の高さは「浮き上がり」と、幹からの距離で深くなる「潜り」で決める
     4. 途中で細い根を分ける（2段まで）。分けた分だけ親の根は細くなる
     5. 土の中に完全に潜ったら、そこで止める（見えない部分は作らない） */

// 地表の形を作る関数。p（パラメータ）を受け取り、{ f, soil, groundY, rock } を返す。
//   groundY：まわりの地面の高さ（地面のメッシュと人をこの高さへ置く）
//   rock   ：岩の形（表示用のメッシュを作るための距離関数。無ければ null）
const ROOT_SURFACES = {
  // 幹の原点と遠景は固定し、緩い傾斜と短い起伏を重ねる。単位は m。
  ground: p => {
    const k=p.groundRelief??0, a=p.seed*.73, smooth=THREE.MathUtils.smoothstep;
    const height=(x,z)=>{
      const r=Math.hypot(x,z);
      const u=x*Math.cos(a)+z*Math.sin(a), v=z*Math.cos(a)-x*Math.sin(a);
      return k*smooth(r,.18,1.5)*(1-smooth(r,5,8))*
        (.16*Math.sin(.84*u)+.067*Math.sin(2.8*v+a)*Math.cos(1.7*u)+.025*Math.sin(4*u+2*v));
    };
    return {f:k ? (x,y,z)=>y-height(x,z) : (x,y,z)=>y, height:k?height:null, soil:()=>1,groundY:0,rock:null};
  },
  // 岩の上（試作）：木の根元（原点）が岩のてっぺんに乗る。まわりの地面は岩の高さ rockH だけ下
  rock: p => {
    const H = p.rockH ?? 1.2, a = p.rockW ?? 2.2, b = H * 0.9, gY = -H, sd = (p.seed % 97) * 0.37;
    // でこぼこした楕円体。上は少し平ら（木が乗る）
    const rockRaw = (x, y, z) => {
      const qx = x / a, qy = y / b, qz = z / a, k = Math.hypot(qx, qy, qz) || 1e-6, nx = qx / k, ny = qy / k, nz = qz / k;
      const lump = 0.09 * (Math.sin(4.1 * nx + sd) * Math.sin(3.7 * nz + 1.3 * sd) + 0.6 * Math.sin(6.3 * ny + 5.1 * nx + sd) + 0.35 * Math.sin(9.7 * nz - 7.3 * ny));
      return (k - 1 - lump) * Math.min(a, b) * 0.9;
    };
    // てっぺん（x = z = 0 で距離 0 の高さ）を y = 0 にそろえる
    let lo = -b * 2, hi = b * 2; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (rockRaw(0, m, 0) > 0) hi = m; else lo = m; }
    const cy = lo, rock = (x, y, z) => rockRaw(x, y + cy, z);   // 中心は y = −cy
    const k = 0.35;   // 岩と地面の境のなめらかさ（m）
    const f = (x, y, z) => { const d1 = rock(x, y, z), d2 = y - gY, h = Math.max(k - Math.abs(d1 - d2), 0) / k; return Math.min(d1, d2) - h * h * k * 0.25; };
    const soil = (x, y, z) => THREE.MathUtils.smoothstep(rock(x, y, z) - (y - gY), -0.05, 0.15);
    return { f, soil, groundY: gY, rock, center: -cy };
  },
};
// 根の見え方（樹種の値 × スライダー）。桜の根は浅いが、若い木では土の中にあり、根元が少し広がるだけで芝へ入る。
// 根が地表へ盛り上がるのは老木なので、幹の太さに応じて少しずつ出す
function rootLook(p, R0){
  const SP = SPECIES[p.species] || {}, old = p.species==='サクラ' && p.rootSurface==='ground' ? .62*THREE.MathUtils.smoothstep(R0,.2,.42) : 1;
  const mix = low => low + (1 - low) * old;
  return { expose:(SP.rootExpose ?? 1)*(p.rootExpose ?? 1)*mix(.12), rise:(SP.rootRise ?? 1)*(p.rootRise ?? 1)*mix(.5),
    lift:(SP.rootLift ?? 1)*mix(.25), thick:(p.rootThick ?? 1)*mix(.72) };
}
let surfCache = null;
const rootSurface = p => {
  const key = [p.rootSurface, p.rockH, p.rockW, p.seed, p.groundRelief].join(',');
  if (!surfCache || surfCache.key !== key) surfCache = { key, S: (ROOT_SURFACES[p.rootSurface] || ROOT_SURFACES.ground)(p) };
  return surfCache.S;
};

// 地表の形に合わせて、地面・岩・人の表示を置き直す（rebuild から呼ぶ）
function surfaceGeometry(height){
  // 起伏が消える8mまでは10cm刻み。外側は同じ境界頂点から四角い帯を広げる。
  // 10cm幅の面を一度に1500mまで引き伸ばさず、斜めからのUV補間を安定させる。
  const n=height?160:16, stride=n+1;
  const g=new THREE.PlaneGeometry(16,16,n,n);
  const pos=Array.from(g.attributes.position.array), idx=Array.from(g.index.array);
  for(let i=0;i<pos.length;i+=3){
    const x=pos[i], z=-pos[i+1];
    pos[i+1]=height?.(x,z)??0;
    pos[i+2]=z;
  }
  let rim=[];
  for(let i=0;i<n;i++) rim.push(i);
  for(let i=0;i<n;i++) rim.push(n+i*stride);
  for(let i=0;i<n;i++) rim.push(n*stride+n-i);
  for(let i=0;i<n;i++) rim.push((n-i)*stride);
  const inner=rim;
  for(let step=1;step<=18;step++){
    const scale=(1500/8)**(step/18);
    const next=inner.map(v=>{
      const id=pos.length/3;
      pos.push(pos[3*v]*scale,0,pos[3*v+2]*scale);
      return id;
    });
    for(let i=0;i<rim.length;i++){
      const j=(i+1)%rim.length;
      idx.push(rim[i],rim[j],next[i],next[i],rim[j],next[j]);
    }
    rim=next;
  }
  const uv=[];
  for(let i=0;i<pos.length;i+=3) uv.push(pos[i]/4,-pos[i+2]/4);
  g.setIndex(idx);
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  return g;
}
let rockMesh = null;
function syncSurfaceScene(p){
  const S = rootSurface(p);
  ground.position.y = S.groundY;
  const key=S.height?surfCache.key:'flat';
  if(ground.userData.surface!==key){
    ground.userData.surface=key;
    const g=surfaceGeometry(S.height);
    ground.geometry.dispose();
    ground.geometry=g;
  }
  if (rockMesh && rockMesh.userData.key !== surfCache.key) { scene.remove(rockMesh); rockMesh.geometry.dispose(); rockMesh = null; }
  if (S.rock && !rockMesh) {
    // 球を岩の距離0の面へ引き寄せて形を作る
    const g = new THREE.IcosahedronGeometry(1, 6), pos = g.attributes.position, v = new THREE.Vector3(), col = new Float32Array(pos.count * 3), c = new THREE.Color();
    const a = p.rockW ?? 2.2, b = (p.rockH ?? 1.2) * 0.9;
    for (let i = 0; i < pos.count; i++) {
      v.set(pos.getX(i) * a, pos.getY(i) * b, pos.getZ(i) * a);
      const dir = v.clone().normalize();
      let lo = 0, hi = Math.max(a, b) * 3;   // 中心からの向きに沿って面を探す
      const cY = S.center;   // 岩の中心（てっぺんが y = 0）
      for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (S.rock(dir.x * m, cY + dir.y * m, dir.z * m) < 0) lo = m; else hi = m; }
      pos.setXYZ(i, dir.x * lo, cY + dir.y * lo, dir.z * lo);
      const n = 0.5 + 0.5 * Math.sin(dir.x * 13 + dir.z * 7) * Math.sin(dir.y * 11);
      c.setHSL(0.09, 0.05, 0.16 + 0.07 * n); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    rockMesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
    rockMesh.castShadow = rockMesh.receiveShadow = true; rockMesh.userData.key = surfCache.key;
    // 地面と同じく、環境光を控えめに（白く飛ばないように）
    rockMesh.material.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= 0.5;'); };
    scene.add(rockMesh);
  }
  person.position.y = S.height?.(person.position.x,person.position.z)??S.groundY;
}

// 地表の法線（距離の勾配）
function surfNormal(S, x, y, z){
  const e = 0.01, nx = S.f(x + e, y, z) - S.f(x - e, y, z), ny = S.f(x, y + e, z) - S.f(x, y - e, z), nz = S.f(x, y, z + e) - S.f(x, y, z - e);
  const l = Math.hypot(nx, ny, nz) || 1; return new THREE.Vector3(nx / l, ny / l, nz / l);
}

// 幹の肥大に合わせ、地中に入っても主根と一次側根の断面を保つ。
// 根の本数や分岐位置を変えず、細根と先端では追加の肥大を止める。
function rootGrowthFactor(R,depth,progress,r,rMin){
  const smooth=THREE.MathUtils.smoothstep;
  const maturity=smooth(R,.075,.42);
  const support=depth===0 ? 1 : depth===1 ? .6 : .18;
  return 1+maturity*support*smooth(r,rMin,3*rMin)*
    (.4+.62*smooth(progress,.08,1))*(1-smooth(progress,1.3,2));
}

// 残りの実長が長い根には、幹径に応じた支持断面を残す。
// 地表からの深さだけで急に細らせず、一次側根も分岐後しばらく厚くする。
function retainRootSection(root,R,rMin){
  if(root.depth>1) return;
  const {pts,rs}=root, smooth=THREE.MathUtils.smoothstep;
  const mature=smooth(R,.08,.4);
  if(!mature) return;
  const distance=[0];
  for(let i=1;i<pts.length;i++) distance.push(distance[i-1]+pts[i].distanceTo(pts[i-1]));
  const length=distance.at(-1);
  if(!length) return;
  const main=!!root.y0;
  const support=Math.min(rs[0]*.62, R*(main ? .53 : root.depth ? .2 : .32), length*(main ? .055 : .045));
  for(let i=1;i<rs.length-1;i++){
    const t=distance[i]/length;
    const extra=support*mature*smooth(t,0,.32)*(1-smooth(t,.32,1))*smooth(rs[i],rMin,2*rMin);
    // 追加断面積を合成。既存の節の膨らみを残し、途中からの再肥大を防ぐ。
    rs[i]=Math.max(rs[i],Math.min(rs[i-1],Math.hypot(rs[i],extra)));
  }
}

// 根の骨組みを育てる。戻り値は根ごとの点列 { pts, rs, nrm, depth, id, rise }
//   地表に見える部分のあと、地中も「地中の根の深さ」まで少しずつ潜りながら「地中の根の長さ」だけ伸ばす（書き出しで地面を外しても根がある）
//   根どうしは重なってよいが、めり込まないよう、近づいたら押し出す（地表ではほかの根の上へ乗り上げる向きに押す）
function growRoots(T, p, FL){ return finishRoots(T, p, FL, draftRoots(T, p, FL)); }
// 主根の手直しを掛ける前まで。造形のドラッグ中は、この結果を控えて finishRoots だけをやり直す（088 の rootDraft）
function draftRoots(T, p, FL){
  // 樹齢が若くルートフレアがまだ無い木（FL が null）は、張り出しなしとして根を伸ばす
  FL ??= { pineAge: 0, supports: [] };
  // 地面モードの骨格は地表からの相対高で育て、編集後に親子を一緒に地形へ沿わせる。
  const surface=rootSurface(p);
  const SP = SPECIES[p.species] || {}, S = surface.height ? ROOT_SURFACES.ground({}) : surface;
  const R = rng(p.seed * 53 + 11), R0 = T.rad[0];
  const look = rootLook(p, R0), { expose, rise, lift } = look;
  // 地表に根が見える長さ（m）。幹が太い（老木）ほど長い
  const Lexp = expose * (0.3 + 8 * R0);
  // 地中の根：深さの上限（m）と、地表から潜ったあとに伸ばす長さ（m）。幹が細い若木では浅く短い
  const ageK = Math.min(1, 0.25 + R0 / 0.3);
  const Dmax = Math.max(0.05, (SP.rootDepth ?? 1) * ageK);
  const Lund = Lexp * 0.8 + Dmax * 2.5;
  const roots = [];
  // 根どうしの距離を調べる格子（点と太さを登録して近くを探す）
  const cs = 0.5, grid = new Map(), key = (x, z) => Math.floor(x / cs) + ',' + Math.floor(z / cs);
  const addPt = (v, r, id, par, sPar) => { const k = key(v.x, v.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push({ x: v.x, y: v.y, z: v.z, r, id, par, sPar }); };
  const near = (v, fn) => { const cx = Math.floor(v.x / cs), cz = Math.floor(v.z / cs);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const L = grid.get((cx + a) + ',' + (cz + b)); if (L) for (const q of L) fn(q); } };
  // 近くの根から離れる向き（向きを決めるときの弱い力）
  const skip = (q, me, par, sNow, grace) => q.id === me || (q.id === par && sNow < grace);   // 自分と、出てすぐの間の親
  const rMin = Math.max(0.006, p.twig * 1.2);
  const queue = [];
  // 主根：本数は「根の本数」。方角はほぼ等間隔に少しずらし、太さも根ごとに変える
  const N = SP.rootN, ph = R() * Math.PI * 2, thick = look.thick;   // thick：根の太さの倍率
  for (let k = 0; k < N; k++) {
    const angle = ph + (k + (R() - 0.5) * 0.55) / N * Math.PI * 2, m = 0.6 + 0.6 * R();
    let {angle:a,scale}=T.growth?.root(angle) ?? {angle,scale:1};
    let reach=T.growth ? scale*(1+T.growth.strength*(0.28+0.42*Math.sin(a*2+p.seed))) : 1;
    let load=0;
    for(const limb of FL.supports){
      const side=Math.max(0,Math.cos(limb.angle-a));
      load=Math.max(load,side**3*limb.weight*Math.exp(-limb.y/(10*R0)));
    }
    if(FL.pineAge){
      scale+=FL.pineAge*(0.39*load-0.09);
      // 地表を走る支持根と早く潜る根を混ぜ、根張りの外周を揃えない。
      const site=Math.sin(2*a+p.seed)*0.35+0.65*vnoise1(p.seed+41,a*2);
      if(!S.rock){
        const dominance=THREE.MathUtils.clamp(0.42+site+0.45*load,0,1);
        scale*=1+FL.pineAge*(0.21*dominance-0.22);
        reach*=1+FL.pineAge*(1.65*dominance-0.36);
      }else reach+=FL.pineAge*(0.27+0.74*load+0.25*Math.sin(a*2+p.seed));
    }
    // 写真のケヤキのように、主根は付け根で幹の半分ほどの太さ（本数が多いほど少し細く）
    const rootHeight=FL.pineAge && !S.rock ? 1+FL.pineAge*(0.16*Math.min(2,reach)-0.34) : 1;
    const r0 = R0 * (0.24 + 0.19 * m) * Math.min(1.25, Math.sqrt(6 / Math.max(3, N))) * thick * 1.4 * scale;   // 太さの標準は、以前の1.2倍のさらに1.4倍（ユーザーが選んだ値を 1 にした。幹とつながる所は swell でさらに太く）
    const c = Math.cos(a), sn = Math.sin(a);
    // 幹の表面のすぐ内側、根元の少し上から出す（rise が大きいほど高い所から立ち上がる）。
    // 降りる間は幹に沿って曲がる：高い所ほど急に（真下に近く）、地面に近づくと水平へ寝る（板根の凹んだ曲線）
    const y0 = R0 * (0.25 + (0.55 + 0.4 * m) * rise * rootHeight) + r0 * 1.5, xs = R0 * 0.05;
    queue.push({ load, reach, p: new THREE.Vector3(c * xs, y0, sn * xs), d: new THREE.Vector3(c, -1.5, sn).normalize(), r: r0, depth: 0, s0: 0, sSoil: 0, par: -1, grace: 0, free: y0 * 1.6 + R0 * 0.4, y0 });
  }
  // 支える枝の荷重と元の太さから主根の強弱を決める。地表を走る距離は
  // 立ち上がりとは別に変え、太くてもすぐ潜る根を残す。
  if(!S.rock && N>0){
    const ranked=queue.map((q,i)=>({q,i,weight:q.r/R0+.32*q.load})).sort((a,b)=>a.weight-b.weight);
    const mature=THREE.MathUtils.smoothstep(R0,.06,.28);
    ranked.forEach(({q,i},index)=>{
      const rank=N===1 ? .5 : index/(N-1);
      const site=rng(p.seed*7919+101*i+17);
      const height=.44+1.04*rank+.32*(site()-.5);
      q.y0+=mature*(height-1)*(q.y0-.25*R0)*.74;
      q.p.y=q.y0;
      q.free=q.y0*1.6+R0*.4;
      q.reach*=1+mature*(.4*rank+.53*site()-.77);
      q.arch=mature*(site()-.5);
      q.turn=mature*(site()-.5)*.65;
      q.burial=1+mature*(site()-.5)*1.1;
      q.flare={height:THREE.MathUtils.clamp(q.y0/R0*(1.15+rank*.73),1.5,8),
        width:1+mature*(.53*rank+.23*site()-.12),
        weight:1+mature*(.88*rank-.42)};
    });
  }
  // 下へ向かう根（沈下根・直根）：幹の真下から斜め下へ。幹は横へ這う主根とこれらへ枝分かれして終わる（ユーザーの参考図）。
  // 地表には出ないので、地表への引き戻しはせず、ゆらぎと重力で地中を進む。本数は主根の rootDown 倍（深根性ほど多い）
  const ND = Math.round(N * (SP.rootDown ?? 0.5));
  for (let k = 0; k < ND; k++) {
    const a = ph + (k + 0.5 + (R() - 0.5) * 0.5) / ND * Math.PI * 2, tilt = 1.1 + 0.45 * R();   // 下向きの角度（水平から 63〜89°。直根に近いものはほぼ真下）
    const r0 = R0 * (0.2 + 0.14 * R()) * Math.min(1.25, Math.sqrt(6 / Math.max(3, N + ND))) * thick;
    const c = Math.cos(a), sn = Math.sin(a);
    queue.push({ p: new THREE.Vector3(c * R0 * 0.2, R0 * 0.2, sn * R0 * 0.2), d: new THREE.Vector3(c * Math.cos(tilt), -Math.sin(tilt), sn * Math.cos(tilt)).normalize(), r: r0, depth: 0, s0: 0, sSoil: Lexp, par: -1, grace: 0, free: R0 * 0.8, deep: true });
  }
  let id = 0;
  while (queue.length && roots.length < 160) {
    const q = queue.shift(), me = id++;
    const pts = [q.p.clone()], rs = [q.r], nrm = [surfNormal(S, q.p.x, q.p.y, q.p.z)];
    let v = q.p.clone(), d = q.d.clone(), r = q.r, s = 0, sSoil = q.sSoil, hPrev = q.depth ? S.f(q.p.x, q.p.y, q.p.z) : Infinity;   // 子は親の深さから始める
    // 根張りの高さは中心線と幹の稜で表し、断面全体の肥大は抑える。
    const swL=q.depth ? Math.max(.05,q.r*3) : R0*(1.8+.5*Math.max(0,rise-.6));
    const swell=s=>1+(q.y0 ? .32 : .5)*Math.exp(-s/swL);
    rs[0] = q.y0 ? Math.min(r * swell(0), R0 * 0.85) : r * swell(0);
    const wan = new THREE.Vector3(), sd = (p.seed * 131 + me * 17) % 9973;
    const Dr = Dmax * (0.45 + 0.75 * R()), Ddeep = Dmax * (1.4 + 1.2 * R());   // この根の地中の深さ / 下へ向かう根が届く深さ
    // 細り方：地表の部分はゆっくり（写真のように太いまま地中へ入る）、地中ではそれより早く
    const exposed=q.y0 && !S.rock;
    // 主根の肩からの水平距離で屈曲点を配置。成長用乱数列は消費しない。
    const shoulder=R0*(1.85+.38*Math.sin(sd*2.31));
    const span=R0*(1.7+.42*Math.cos(sd*1.53));
    const handed=Math.sin(sd*1.17)<0?-1:1;
    let run=0, forked=false;
    const lateral=q.depth===1 && !q.deep && !S.rock;
    const LtapA = Math.max(0.3, Lexp * (q.depth ? 1.5 : 3)), LtapU = Math.max(0.2, Lund * (q.depth ? 0.5 : 0.7));
    let nextBr = (0.6 + 0.8 * R()) * Math.max(0.6, Lexp * 0.5), nextSink = 0;
    for (let st = 0; st < 400; st++) {
      const ds = Math.min((exposed && sSoil<Lexp) || q.surfaceFork ? Math.max(.04,R0*.32) : 0.3, S.rock && !q.deep && v.y>S.groundY ? 0.115 : 0.3, Math.max(0.04, r * 1.4));
      const n = surfNormal(S, v.x, v.y, v.z);
      const soil = S.soil(v.x, v.y, v.z);
      const under = Math.max(0, sSoil - Lexp) / Math.max(0.1, Lund);   // 地中を進んだ割合
      // 向き：今の向き + 外向き + ゆらぎ + 下り坂 + ほかの根から離れる
      const out = new THREE.Vector3(v.x, 0, v.z); if (out.lengthSq() > 1e-6) out.normalize();
      const rnd = new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5);
      wan.multiplyScalar(0.9).addScaledVector(rnd, 0.1);
      const down = new THREE.Vector3(0, -1, 0).addScaledVector(n, n.y);
      const av = new THREE.Vector3();
      if (s > q.free) near(v, o => { if (skip(o, me, q.par, s, q.grace)) return;
        const dx = v.x - o.x, dz = v.z - o.z, dd = Math.hypot(dx, dz), lim = (r + o.r) * 2 + 0.1;
        if (dd < lim && dd > 1e-4) { av.x += dx / dd * (lim - dd) / lim; av.z += dz / dd * (lim - dd) / lim; } });
      const nd = q.deep ? d.clone().addScaledVector(out, 0.05).add(wan).addScaledVector(av, 0.35).add(new THREE.Vector3(0, -0.12, 0))   // 下へ向かう根：重力で下へ（垂直に近づく）
        : d.clone().addScaledVector(out, 0.12).add(wan).addScaledVector(down, 0.15 + 0.8 * (1 - soil)).addScaledVector(av, 0.35);
      // 根元の部分（幹の中から地表へ降りる所）は地表へ引き戻さず、まっすぐ降ろす
      const wSurf = q.deep ? 0 : THREE.MathUtils.smoothstep(s, q.free * 0.35, q.free);
      if (q.y0 && wSurf < 1) { // 根元から地表へ降りる所：高さに応じて傾きを決める（幹に沿って曲がりながら降りる）
        const t = THREE.MathUtils.clamp(S.f(v.x, v.y, v.z) / q.y0, 0, 1), th = 1.25 * Math.pow(t, 0.7);
        const fd = new THREE.Vector3(out.x * Math.cos(th), -Math.sin(th), out.z * Math.cos(th)).add(wan.clone().multiplyScalar(0.3));
        nd.lerp(fd.normalize().multiplyScalar(nd.length()), 1 - wSurf);
      }
      if (q.reach && (T.growth || FL.pineAge)) {
        const bend=(exposed ? .24 : .16)*(T.growth?.strength ?? FL.pineAge)*Math.sin(s/(R0*1.65)+me*2.4)*wSurf;
        nd.x-=out.z*bend; nd.z+=out.x*bend;
      }
      // 曲がりの外側が膨らむよう、方向転換と肥大を同じ区間に置く。
      let joint=0, undulation=0;
      // 主根の肩を過ぎてから横に曲がり、先では向きを少し戻す。
      if(exposed){
        const t=(run-shoulder)/span;
        const pulse=x=>Math.exp(-8*x*x);
        const first=pulse(t), back=pulse(t-1), last=pulse(t-2.25);
        const power=THREE.MathUtils.smoothstep(R0,.055,.23)*(1-THREE.MathUtils.smoothstep(sSoil/Math.max(.05,Lexp),.65,1.12));
        // 地表に沿う区間だけ、一度沈んでから背を出す。高い肩は持ち上げない。
        const dip=(run-shoulder)/span-.42*Math.sin(sd);
        undulation=power*wSurf*(.26*pulse(dip-1.12)-.46*pulse(dip-.18));
        const steer=handed*(first-1.45*back+.88*last)*power;
        joint=power*(.29*first+.36*back+.22*last-.115*pulse(t-.53)-.09*pulse(t-1.6));
        const turn=q.turn*wSurf*Math.sin(3.9*sSoil/Math.max(Lexp,.05))
          +steer*Math.min(.43,1.65*ds/span)*THREE.MathUtils.smoothstep(run/R0,.75,1.55);
        nd.x-=out.z*turn;
        nd.z+=out.x*turn;
      }
      if(q.surfaceFork && s<q.surfaceFork*.55)
        nd.lerp(q.d, .72*(1-s/(q.surfaceFork*.55)));
      if (wSurf > 0) nd.addScaledVector(n, -nd.dot(n) * wSurf);
      d.copy(nd.normalize());
      if(exposed) run+=ds*Math.hypot(d.x,d.z);
      v.addScaledVector(d, ds); s += ds;
      const sAll = q.s0 + s;
      // 幹を降りる区間は露出距離をほとんど消費しない。土に沿ってから距離を数える。
      const progress=exposed ? .09+.91*wSurf : q.reach && T.growth ? .22+.78*wSurf : 1;
      sSoil+=ds*soil*progress/(q.reach||1);
      // 根の中心の高さ（地表からの距離）。e = 1 で根の底が地表に接し、−1 で根の上が地表に並ぶ（見えなくなる）
      const hump = (q.arch||0)*Math.sin(1.45*sAll/R0)*.52*soil + (q.depth ? 0.15 : 0.35) * vnoise1(sd, sAll / 0.6) * soil * (1 - Math.min(1, under * 3));   // ところどころ地表へ盛り上がる
      // 地表の長さ Lexp の間に、だんだん土へ潜っていく。終わりで急に潜る形（3乗）だと、それまで地面に無理に沿って這って見えた（ユーザーの指摘）
      const bury = Math.pow(Math.max(0, sSoil) / Math.max(0.05, Lexp), 1.5) * 1.9*(q.burial??1);
      const thin = 1 - THREE.MathUtils.smoothstep(r, rMin * 1.5, rMin * 5);   // 細くなった根は地中へ潜らせる（先端の閉じ口を見せない）
      const e = (-0.35 + 0.65 * lift + hump - bury - 2 * thin) * soil + (0.8 - thin) * (1 - soil);   // 岩の上では表面に乗る
      // 中心の高さの目標。地中では深さ Dmax まで。急に潜らないよう、1歩で下がる量を抑える（勾配 0.45 まで）
      // 地中の深さの目標：根ごとに違う深さ Dr へ向かい、その後もゆっくり深くなる。上下にうねる（同じ深さで平らに揃わないように）
      const und = Math.min(1, under * 2.5), wav = Dr * 0.3 * vnoise1(sd + 3, sAll / 1.3) * und;
      let h = soil > 0.5 ? Math.min(e * r, -Dr * und - Dmax * 0.5 * under + wav) : e * r;
      if(undulation) h+=Math.min(r*.25-h,r*undulation);
      if (h < hPrev - 0.45 * ds) h = hPrev - 0.45 * ds;
      if (h > hPrev + 0.3 * ds && und > 0) h = hPrev + 0.3 * ds;
      if (wSurf > 0) for (let it = 0; it < 3; it++) {
        const fv = S.f(v.x, v.y, v.z), g = surfNormal(S, v.x, v.y, v.z);
        v.addScaledVector(g, -(fv - h) * wSurf);
      }
      // めり込みを防ぐ：ほかの根の中に入ったら押し出す。地表の近くでは上へ押して、根の上に乗り上げさせる
      // 主根は幹の中心近くから出る。幹の中にいる間は太さを「幹の半径 + 中心からの水平距離」までに抑え、切り口や尖った出だしを幹の外に見せない
      // 主根の上面を土に入る手前から絞る。地中になっても径は連続させる。
      const taper=exposed ? 1-.65*THREE.MathUtils.smoothstep(sSoil/Math.max(0.05,Lexp),.08,1.02) : 1;
      const rE = q.y0 ? taper*Math.min(r*swell(s),R0*.85+Math.hypot(v.x,v.z))
        : r*swell(s)*(q.surfaceFork ? 1-.5*THREE.MathUtils.smoothstep(s/q.surfaceFork,.22,1) : 1);
      if (s > q.free) for (let it = 0; it < 2; it++) near(v, o => { if (skip(o, me, q.par, s, q.grace)) return;
        let dx = v.x - o.x, dy = v.y - o.y, dz = v.z - o.z; const dd = Math.hypot(dx, dy, dz), lim = (rE * 1.15 + o.r * 1.15);
        if (dd >= lim) return;
        if (h > -rE * 1.5) dy = Math.max(dy, 0) + lim * 0.3;   // 地表の近く：上へ
        const l = Math.hypot(dx, dy, dz) || 1, push = Math.min(lim - dd, ds * 0.5);   // 1歩で動かす量を抑える（折れ曲がらないように。足りない分は次の歩で）
        v.x += dx / l * push; v.y += dy / l * push; v.z += dz / l * push; });
      // 岩上では衝突回避後にも距離を測り直し、外へ押された根を岩肌に戻す。
      if(S.rock && !q.deep && wSurf>0 && v.y>S.groundY){
        for(let pass=0;pass<4;pass++){
          const gap=S.rock(v.x,v.y,v.z)-0.34*rE;
          if(gap<=0) break;
          v.addScaledVector(surfNormal(S,v.x,v.y,v.z),-Math.min(gap,ds)*wSurf);
        }
      }
      // 他の根を避けた直後に太い先端だけが再び地表へ出るのを抑える。
      if(!S.rock && !q.deep && wSurf>0){
        const cover=THREE.MathUtils.smoothstep(sSoil/Math.max(Lexp,0.05),0.3,1);
        v.y-=Math.max(0,v.y-h)*cover*wSurf;
      }
      // 横根は親から離れるほど潜らせ、地下の細根は地面を突き抜けないようにする。
      if(!S.rock && q.depth && s>0){
        const f=THREE.MathUtils.smoothstep(s,0,Math.max(q.r*5,0.15));
        const limit=lateral && q.sSoil<Lexp*0.85 ? -rE*(0.2+1.15*f) : -1.35*rE;
        // 浅い分岐の一部は、親根の肩から横へ抜けた後に地中へ戻す。
        if(q.surfaceFork && s<q.surfaceFork*1.3){
          // 側根が主根の側面を抜けてから土に潜る。上面だけを短く見せる。
          const t=THREE.MathUtils.smoothstep(s/q.surfaceFork,.38,1);
          const crown=THREE.MathUtils.lerp(q.p.y,-rE*(.08+1.3*t),THREE.MathUtils.smoothstep(s,0,q.r*3));
          v.y=THREE.MathUtils.lerp(crown,Math.min(v.y,limit),THREE.MathUtils.smoothstep(s/q.surfaceFork,1,1.3));
        }else v.y-=f*Math.max(0,v.y-limit);
      }
      hPrev = S.f(v.x, v.y, v.z);
      // 細くなる。地表の部分はゆっくり、地中ではやや早く
      r *= Math.exp(-ds / (under > 0 ? LtapU : LtapA));
      // 肥大は断面に反映し、伸長・分岐判定に使う半径は維持する。
      const reachRatio=under>0 ? 1+under : sSoil/Math.max(.05,Lexp);
      const gain=S.rock ? 1 : rootGrowthFactor(R0,q.depth,reachRatio,rE,rMin);
      pts.push(v.clone()); rs.push(rE*gain*(1+joint)); nrm.push(surfNormal(S, v.x, v.y, v.z));
      addPt(v, rE, me, q.par, s);
      if (r < rMin || under >= 1 || v.y < -60 || (q.deep && S.f(v.x, v.y, v.z) < -Ddeep)) break;
      // 枝分かれ（2段まで）。地表では少なく、地中で増える
      // 沈下根：地中に入った横に這う根から、ほぼ真下へ伸びる根を出す（根の深い樹種ほど多い）
      if (!q.deep && under > 0 && q.depth < 2 && s > nextSink && r > rMin * 3 && S.f(v.x, v.y, v.z) < 0) {   // 地中に入ってから（幹を降りている間に出すと、細い棒が地面へ落ちて見えた）
        nextSink = s + (0.8 + 1.2 * R()) * Math.max(0.5, Lund * 0.25) / Math.max(0.2, (SP.rootDown ?? 0.5) * 2);
        const rc = r * (0.35 + 0.25 * R()), cd = new THREE.Vector3((R() - 0.5) * 0.3, -1, (R() - 0.5) * 0.3).addScaledVector(d, 0.2).normalize();
        queue.push({ p: v.clone(), d: cd, r: rc, depth: q.depth + 1, s0: sAll, sSoil: Lexp, par: me, grace: (r + rc) * 4, free: 0, deep: true });
      }
      // 横の枝は、地面の近く（または地中）まで降りてから出す。高い所で出すと、子が地面へまっすぐ落ちて細い棒のように見えた
      const forkNearSurface=exposed && !forked && wSurf>.32 && Math.hypot(v.x,v.z)>R0*1.94 &&
        v.y>-.45*rE && v.y<1.65*rE && sSoil<Lexp*.88;
      if (q.depth < 2 && (forkNearSurface || s > nextBr) && r > rMin * 3 && (forkNearSurface || wSurf >= 1 || (q.deep && s > q.free)) && (forkNearSurface || q.deep || S.f(v.x, v.y, v.z) < r * 1.2)) {
        nextBr = s + (0.6 + 0.8 * R()) * Math.max(0.6, Lexp * 0.5) * (under > 0 ? 0.5 : 1);
        const rc = forkNearSurface ? rE*(.52+.17*R()) : r*(.35+.3*R());
        const ang=(R()<.5 ? -1 : 1)*((forkNearSurface ? .78 : .35)+.4*R());
        const cd = d.clone().applyAxisAngle(n, ang);
        // 子は親の中から出るので、出てすぐの間は親とのめり込みを数えない
        const surfaceFork=forkNearSurface ? Math.min(Lexp*1.35,R0*(2.55+1.15*R())) : 0;
        if(surfaceFork){
          forked=true;
          // 子根を低く外へ開き、親根の続きは反対側へわずかに振る。
          cd.y=-.15;
          cd.normalize();
          d.applyAxisAngle(n,-.21*ang);
        }
        queue.push({ surfaceFork, forkRow:pts.length-1, p: v.clone(), d: cd, r: rc, depth: q.depth + 1, s0: sAll, sSoil, par: me, grace: (r + rc) * 4, free: 0, deep: q.deep });
        r = Math.pow(Math.max(1e-9, Math.pow(r, 2.3) - Math.pow(rc, 2.3) * 0.5), 1 / 2.3);   // 分けた分だけ細く（半分ほど）
      }
    }
    if(!S.rock && pts.length>1) rs[0]*=rootGrowthFactor(R0,q.depth,q.sSoil/Math.max(.05,Lexp),rs[0],rMin);
    if (pts.length >= 3) roots.push({ forkRow:q.forkRow, surfaceFork:q.surfaceFork, flare:q.flare, load:q.load, pts, rs, nrm, depth: q.depth, id: me, parent:q.par, rise, y0: q.y0 || 0 });
  }
  if(!S.rock) for(const rt of roots) retainRootSection(rt,R0,rMin);
  if(FL.rootTuck && !S.rock) easeRootPaths(roots,R0,FL.rootTuck,FL.rootCreep);
  // 桜は蛇行を少し残して均す。幹を出てすぐ横へ折れると、幹から続く稜線がそこで途切れて見える
  if(p.species==='サクラ' && !S.rock) easeRootPaths(roots,R0,.8*THREE.MathUtils.smoothstep(R0,.06,.2),false);
  // 主根の太さとその方向に張り出す枝の荷重から、幅広い支持根と細い根を分ける。
  const mains=roots.filter(rt=>rt.y0);
  for(const rt of mains){
    rt.handle=Math.max(0,rt.pts.findIndex(v=>Math.hypot(v.x,v.z)>2.1*R0));
    rt.original=Math.hypot(rt.pts[rt.handle].x,rt.pts[rt.handle].z);
    rt.mass=rt.rs[rt.handle]+R0*.32*rt.load;
  }
  for(const rt of mains){
    const rank=mains.filter(other=>other.mass<rt.mass).length/Math.max(1,mains.length-1);
    rt.load=.78*rank+.22*rt.load;
  }
  // 地表の二股で分岐後の合計断面積が親を超える分だけ緩和する。
  // 円相当の半径で近似し、節の直上を避けて測る。手動編集はこの後で適用。
  for(const child of roots) if(child.surfaceFork){
    const parent=mains.find(r=>r.id===child.parent);
    if(!parent) continue;
    const k=child.forkRow, before=parent.rs[Math.max(0,k-2)];
    const after=parent.rs[Math.min(k+2,parent.rs.length-1)];
    const scale=Math.max(.74,Math.min(1,before/Math.hypot(after,child.rs[2])));
    for(let i=k+1;i<parent.rs.length;i++)
      parent.rs[i]*=1+(scale-1)*THREE.MathUtils.smoothstep(i-k,0,2);
    for(let i=0;i<child.rs.length;i++) child.rs[i]*=scale;
  }
  // 方位の補正は露出量の調整より前に行い、若木の経路は保持する。
  if(!S.rock && p.species==='サクラ') guideCherryForks(roots,THREE.MathUtils.smoothstep(R0,.28,.32));
  if(!S.rock) settleRootGroups(roots,mains,R0,p.seed);
  // マツの外根は地表すれすれを長く走らず、肩から先で親子一緒に土へ入る。
  // 経路の分岐と荷重が決まってから、手動の再入位置と地形を反映する前に適用。
  const pineBank=S.rock ? 0 : FL.pineAge*THREE.MathUtils.smoothstep(FL.pineRoom??0,.05,.6);
  if(pineBank){
    const smooth=THREE.MathUtils.smoothstep;
    for(const rt of roots){
      if(rt.y0) rt.pineBank=pineBank;
      for(const v of rt.pts){
        const d=Math.hypot(v.x,v.z)/R0;
        const near=1-smooth(Math.abs(v.y)/R0,.55,1.65);
        v.y-=R0*.31*pineBank*near*smooth(d,3.45,5.9);
      }
    }
  }
  if(FL.rootTuck && !S.rock) tuckRootTips(roots,R0,FL.rootTuck,FL.rootReach,FL.rootTip,FL.rootBuried,FL.rootCreep);
  return roots;
}
// 主根の手直しと、その向きで決まる太さ・地形への沿わせ
function finishRoots(T, p, FL, roots){
  const surface=rootSurface(p), S=surface.height ? ROOT_SURFACES.ground({}) : surface, R0=T.rad[0], mains=roots.filter(rt=>rt.y0);
  shapeRoots(roots,p,R0,S);
  // 根の編集後の方向で受け持ちを決める。地表の経路・分岐数は維持。
  if(FL?.load && !S.rock) for(const rt of mains){
    const v=rt.pts[rt.handle], force=FL.load.support(v.x,v.z);
    rt.flare.weight*=1+.21*force;
    rt.flare.width*=1+.14*force;
    for(let i=0;i<rt.rs.length;i++){
      const distance=Math.hypot(rt.pts[i].x,rt.pts[i].z)/R0;
      rt.rs[i]*=1+.32*force*(1-THREE.MathUtils.smoothstep(distance,2,9));
    }
  }
  if(surface.height) for(const root of roots) root.pts.forEach((v,i)=>{
    v.y+=surface.height(v.x,v.z);
    root.nrm[i]=surfNormal(surface,v.x,v.y,v.z);
  });
  T.mainRoots=mains;
  T.rootContacts=p.rootEdits?.some(e=>e.seed===p.seed)?rootContacts(T.mainRoots,R0,surface.height):[];
  return roots;
}

// 地表の二股で、回避の押し戻しが親根を横切るほど強かった場合だけ、
// 分岐時の側へ進路を戻す。乱数・分岐行・断面・平面上の各歩の長さは保存する。
function guideCherryForks(roots,maturity){
  if(!maturity) return;
  const byId=new Map(roots.map(r=>[r.id,r])), moved=new Map();
  const clamp=THREE.MathUtils.clamp;
  const angle=(a,b)=>Math.atan2(b.z-a.z,b.x-a.x);
  const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
  for(const root of roots){
    const {pts,rs,forkRow:k}=root, parent=byId.get(root.parent);
    if(!parent || (!root.surfaceFork && !moved.has(parent.id))) continue;
    const line=parent.pts;
    // 子孫も親の移動に追従。沈下根は分岐行を持たないので元の始点で対応付ける。
    const row=k??moved.get(parent.id).findIndex(v=>v.distanceToSquared(pts[0])<1e-10);
    if(row<0) continue;
    const origin=line[row], end=line[Math.min(row+4,line.length-1)];
    if(moved.has(parent.id)){
      const delta=origin.clone().sub(pts[0]);
      for(const v of pts) v.add(delta);
    }
    if(k==null || origin.distanceTo(end)<rs[0]) continue;
    const axis=angle(origin,end), first=wrap(angle(origin,pts[1])-axis);
    const side=Math.sign(first);
    if(!side || Math.abs(first)>1.45) continue;
    const dx=Math.cos(axis), dz=Math.sin(axis);
    let reach=0, forward=0, turn=false;
    for(let i=1;i<pts.length;i++){
      const v=pts[i];
      if(v.y < -1.5*rs[i]) break;
      const gap=side*((v.z-origin.z)*dx-(v.x-origin.x)*dz);
      reach=Math.max(reach,gap);
      const advance=(v.x-origin.x)*dx+(v.z-origin.z)*dz;
      forward=Math.max(forward,advance);
      if((reach-gap>rs[0]*.65 && gap<rs[0]) || (!root.surfaceFork && forward-advance>rs[0])){ turn=true; break; }
    }
    if(!turn) continue;
    // 限定した扇形の中で元の蛇行を残す。地中では元の進行方向に徐々に戻す。
    const path=pts.map(v=>v.clone());
    // 折り返した孫根は押し上げ直後にほぼ鉛直に落ちることがある。
    // 分岐点は固定し、最初の数歩の傾きだけを均して断面の食い込みを防ぐ。
    if(!root.surfaceFork) for(let i=1;i<Math.min(5,path.length-1);i++)
      pts[i].y=THREE.MathUtils.lerp(path[i].y,(path[i-1].y+2*path[i].y+path[i+1].y)*.25,maturity);
    if(root.surfaceFork) moved.set(root.id,path);
    let heading=axis+first;
    for(let i=1;i<pts.length;i++){
      const a=path[i-1], b=path[i], step=Math.hypot(b.x-a.x,b.z-a.z);
      const raw=angle(a,b), offset=side*wrap(raw-axis);
      const steer=axis+side*clamp(offset,.34,.96);
      const soil=THREE.MathUtils.smoothstep(-b.y,rs[i],4*rs[i]);
      const target=steer+soil*wrap(raw-steer);
      const limit=clamp(.55*step/rs[i],.08,.48);
      heading+=clamp(wrap(target-heading),-limit,limit);
      const corrected=raw+maturity*wrap(heading-raw);
      pts[i].x=pts[i-1].x+step*Math.cos(corrected);
      pts[i].z=pts[i-1].z+step*Math.sin(corrected);
    }
  }
}

// 根の平面の経路を、付け根の向きを軸にした緩い蛇行へ均す。避け合いと横振りが重なると、
// 根が横へ折れてから戻り、かぎ形や輪に見える。各歩の長さ・高さ・太さと、分岐の行は変えない。
function easeRootPaths(roots,R0,strength,creep){
  const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a)), clamp=THREE.MathUtils.clamp;
  const heading=(a,b)=>Math.atan2(b.z-a.z,b.x-a.x);
  const before=new Map(roots.map(r=>[r.id,r.pts.map(v=>v.clone())])), byId=new Map(roots.map(r=>[r.id,r]));
  for(const root of roots){
    const {pts}=root, path=before.get(root.id), line=before.get(root.parent);
    let first=0, axis, bend;
    if(root.y0){
      first=pts.findIndex(v=>Math.hypot(v.x,v.z)>1.3*R0);
      if(first<0) continue;
      axis=Math.atan2(pts[first].z,pts[first].x); bend=creep ? .3 : .8;
    }else if(line){
      const row=root.forkRow ?? line.findIndex(v=>v.distanceToSquared(path[0])<1e-9);
      if(row<0) continue;
      const now=byId.get(root.parent).pts, dx=now[row].x-line[row].x, dz=now[row].z-line[row].z;
      for(const v of pts){ v.x+=dx; v.z+=dz; }
      if(!root.surfaceFork) continue;
      // 側根は、均した後の親の向きから開く。
      const along=heading(now[Math.max(0,row-1)],now[Math.min(row+3,now.length-1)]);
      const open=wrap(heading(path[0],path[Math.min(3,path.length-1)])-heading(line[Math.max(0,row-1)],line[Math.min(row+3,line.length-1)]));
      axis=along+(open<0 ? -1 : 1)*clamp(Math.abs(open),.45,.8); bend=.35;
    }else continue;
    let turn=0, run=0;
    for(let i=first+1;i<pts.length;i++){
      const step=Math.hypot(path[i].x-path[i-1].x,path[i].z-path[i-1].z), raw=heading(path[i-1],path[i]);
      run+=step;
      // 裾を離れた所から、幹の太さに合わせた波長で左右へうねらせる。
      const weave=!creep ? 0 : root.y0 ? .22*THREE.MathUtils.smoothstep(run,.4*R0,2*R0)*Math.sin(run/(1.15*R0)+2.4*root.id) : .2*Math.sin(run/(.9*R0)+1.7*root.id);
      const goal=bend*Math.tanh((wrap(raw-axis)+weave)/bend);
      turn+=(goal-turn)*(1-Math.exp(-step/(1.1*R0)));
      const to=raw+strength*wrap(axis+turn-raw);
      pts[i].x=pts[i-1].x+step*Math.cos(to); pts[i].z=pts[i-1].z+step*Math.sin(to);
    }
  }
}

// 進む向きが、それまでで最も振れた向きから limit（ラジアン）だけ戻る所の、経路に沿った距離
function turnBack(pts,along,first,R0,limit){
  let turn=0, most=0, least=0, last=null;
  for(let i=first,q=first;i<pts.length;i++){
    if(along[i]-along[q]<.5*R0) continue;
    const a=Math.atan2(pts[i].z-pts[q].z,pts[i].x-pts[q].x);
    if(last!==null) turn+=Math.atan2(Math.sin(a-last),Math.cos(a-last));
    most=Math.max(most,turn); least=Math.min(least,turn);
    if(Math.max(most-turn,turn-least)>limit && Math.min(most-turn,turn-least)<Math.max(most-turn,turn-least) && along[i]-along[first]>2.5*R0) return along[i];
    last=a; q=i;
  }
  return Infinity;
}

// ケヤキとモミジの根は、先へ向かって細くなりながら土へ浅く潜る。地表に出ている区間の後ろ側で断面を絞り、背の線を
// なだらかに地面の下まで導く（太いまま急に潜ると、丸い端が地面に載って見える）。平面上の経路と分岐は変えない。
// tip：背が隠れる所での太さの割合。小さいほど先がとがる。buried：側根をすべて土の中に通す（スギ）
// creep：先を沈めず、半分埋まったまま地表を長く這わせる（浅根のケヤキとモミジ）。値は裾を離れた所の太さで、付け根に対する割合
function tuckRootTips(roots,R0,strength,span=[5.2,2.8],tip=.1,buried=false,creep=0){
  if(!strength) return;
  const smooth=THREE.MathUtils.smoothstep, lerp=THREE.MathUtils.lerp, crest=.84;
  const drop=new Map(), slim=new Map();   // 根ごとの、各行を下げた量と細くした割合。子の根を同じだけ下げ、細くする
  const before=new Map(roots.map(r=>[r.id,r.pts.map(v=>v.clone())])), parents=new Map(roots.map(r=>[r.id,r]));
  for(const root of roots){
    const {pts,rs}=root, moved=new Float64Array(pts.length);
    const ratio=new Float64Array(pts.length).fill(1);
    drop.set(root.id,moved); slim.set(root.id,ratio);
    const line=before.get(root.parent);
    let twig=!root.y0 && (buried || !root.surfaceFork);
    if(line){
      const row=root.forkRow ?? line.findIndex(v=>v.distanceToSquared(root.pts[0])<1e-9);
      const shift=row>=0 ? drop.get(root.parent)[row] : 0;
      if(shift) for(let i=0;i<pts.length;i++){ pts[i].y-=shift; moved[i]=shift; }
      const thin=row>=0 ? slim.get(root.parent)[row] : 1;
      if(thin<1) for(let i=0;i<pts.length;i++){ rs[i]*=thin; ratio[i]=thin; }
      if(root.surfaceFork && row>=0 && !buried) twig=rs[1]<(creep ? .35 : .42)*parents.get(root.parent).rs[row];
    }
    if(twig){
      // 根の先から出る細い根と、親に比べて細すぎる側根は土の中だけを通す。地表へ抜けると、とげや小さな輪に見える。
      for(let i=1;i<pts.length;i++){
        const y=lerp(pts[i].y,Math.min(pts[i].y,-1.1*rs[i]-.02),strength);
        moved[i]+=pts[i].y-y; pts[i].y=y;
      }
      continue;
    }
    const along=[0];
    for(let i=1;i<pts.length;i++) along.push(along[i-1]+Math.hypot(pts[i].x-pts[i-1].x,pts[i].z-pts[i-1].z));
    if(creep){
      const first=root.y0 ? pts.findIndex(v=>Math.hypot(v.x,v.z)>1.5*R0) : 1;
      if(first<0 || first>=pts.length || pts[first].y+crest*rs[first]<=0) continue;
      // 裾を離れると早く細くなり、その後は太さをあまり変えずに地表を長く這う。届く距離は根ごとに大きく変える。
      const lot=Math.abs(Math.sin(root.id*12.9898+R0*31)*43758.5453)%1;
      let reach=R0*(root.y0 ? 3.4+9*lot**1.3 : 2.2+5*lot); const near=R0*(root.y0 ? .7 : .4);
      // うねりが反対へ大きく戻る主根は、戻る所で土へ入れる。奥へ折れた先だけが見えると、低い向きからは棒が立って見える。
      if(root.y0) reach=Math.min(reach,turnBack(pts,along,first,R0,.42)-along[first]);
      const r0=rs[first], top=pts[first].y+crest*r0, phase=lot*6.283;
      for(let i=first;i<pts.length;i++){
        const s=along[i]-along[first], t=Math.min(1,s/reach), fall=Math.exp(-s/near);
        const slender=r0*(root.y0 ? creep+(1-creep)*fall : .5+.5*fall)*(1-.6*t**1.5);
        const thin=lerp(1,Math.min(1,slender/rs[i]),strength);
        rs[i]*=thin; ratio[i]*=thin;
        // 背は、断面の半分ほどを地上に出したまま緩く上下し、先で土へ入る。
        const ridge=rs[i]*(.42+.36*Math.sin(s/(1.25*R0)+phase))*(1-smooth(t,.55,1))-.03*smooth(t,.7,1);
        const back=ridge+(top-ridge)*fall, deep=pts[i].y;
        const y=t<1 ? lerp(deep,back-crest*rs[i],strength) : Math.min(deep,-crest*rs[i]-.03);
        moved[i]+=deep-y; pts[i].y=y;
      }
      continue;
    }
    let first=root.y0 ? pts.findIndex(v=>Math.hypot(v.x,v.z)>1.5*R0) : 1, end=-1;
    if(first<0) continue;
    for(let i=first;i<pts.length;i++) if(pts[i].y+crest*rs[i]>0) end=i;
      else if(i>end+3) break;
    if(end<first) continue;
    // 太い根ほど長くかけて細くする。
    let from=lerp(along[first],along[end],root.y0 ? .22 : .1);
    let to=Math.max(along[end]+2.2*rs[first],from+(root.y0 ? 7 : 16)*rs[first]);
    if(root.y0){
      // 主根は裾の広がりが終わる所から背を下げ始め、span（幹の半径の何倍か）の所までに土に隠れる。
      // 太さを先に絞ってから長くかけて沈めるので、先は細く残る。届く距離は根ごとに変える。
      const reach=R0*(span[0]+span[1]*(.5+.5*Math.sin(root.id*2.7+R0*31))**2);
      from=Math.min(from,along[first]); to=Math.min(to,Math.max(from+(buried ? 2 : 4)*rs[first],along[first]+reach-1.5*R0));
    }
    const at=along.findIndex(d=>d>=from);
    if(at<0) continue;
    const top=Math.max(.35*rs[at],pts[at].y+crest*rs[at]);
    for(let i=at;i<pts.length;i++){
      const t=Math.min(1,(along[i]-from)/(to-from));
      const thin=lerp(1,root.y0 ? tip+(1-tip)*Math.exp(-2.6*t) : .16+.84*Math.exp(-2.2*t),strength);
      rs[i]*=thin; ratio[i]*=thin;
      const back=top*(1-t)**(root.y0 ? 2.3 : 1.7)-.02*t, deep=pts[i].y;
      const y=t<1 ? lerp(deep,back-crest*rs[i],strength*smooth(t,0,root.y0 ? .3 : .05)) : Math.min(deep,-crest*rs[i]-.03);
      moved[i]+=deep-y; pts[i].y=y;
    }
  }
}

// 長く露出している主根の偏りを地際全体で共有する。水平の経路や分岐は変えない。
function settleRootGroups(roots,mains,R,seed){
  const smooth=THREE.MathUtils.smoothstep, maturity=smooth(R,.085,.29);
  if(!maturity || mains.length<3) return;
  const spans=mains.map(r=>{
    let span=0;
    for(let i=0;i<r.pts.length;i++){
      const v=r.pts[i];
      if(v.y+.8*r.rs[i]>0) span=Math.max(span,Math.hypot(v.x,v.z)/R);
    }
    return span;
  });
  const mean=spans.reduce((a,b)=>a+b,0)/spans.length;
  const angles=mains.map(r=>Math.atan2(r.pts[r.handle].z,r.pts[r.handle].x));
  let x=0,z=0;
  angles.forEach((a,i)=>{
    const w=THREE.MathUtils.clamp(spans[i]-mean,-2,2);
    x+=w*Math.cos(a); z+=w*Math.sin(a);
  });
  const open=Math.hypot(x,z)>.25 ? Math.atan2(z,x) : seed*2.4;
  const cover=new Map();
  mains.forEach((r,i)=>{
    const shade=maturity*smooth(-Math.cos(angles[i]-open),-.08,.92);
    r.flare.cover=shade;
    cover.set(r.id,shade);
  });
  // 親と子に同じ空間変換を適用。深い根は動かさず、手動の再入位置はこの後で反映。
  for(const r of roots){
    const amount=cover.get(r.id)??cover.get(r.parent);
    if(!amount) continue;
    cover.set(r.id,amount);
    for(const v of r.pts){
      const d=Math.hypot(v.x,v.z)/R;
      const near=1-smooth(Math.abs(v.y)/R,.45,1.6);
      v.y-=R*.57*amount*near*smooth(d,1.55,3.85);
    }
  }
}

// 根の断面の縦・横の倍率（幹の近くの主根は縦に高い板根状、離れると上が平たく横に広い）
function rootSection(rt, along, R0){
  const kT = rt.depth === 0 ? Math.exp(-along / (R0 * (0.8 + 1.2 * rt.rise))) : 0;
  return [0.8 + (0.45 + 0.9 * Math.min(rt.rise, 1.2)) * kT, 1.2 - 0.3 * kT];   // 高く立ち上がる根でも、縦の伸ばしは控えめに（板のように尖らないように）
}

// 成木のサクラ。地面の起伏・断面の傾き・幅補正を含む実際の背で判定する。
// 接合輪と最初の露出区間を固定し、再浮上した部分だけ断面ごと経路を下げる。
function settleCherryTips(state,rt,S,A,pts,rs,base,seg,offset,strength){
  const parent=state.get(rt.parent);
  // 分岐行を持たない地下根も、元の親根の始点が一致する場合は補正量を継ぐ。
  const matched=parent && rt.forkRow==null ? parent.points.findIndex(v=>v.distanceToSquared(rt.pts[0])<1e-9) : -1;
  const row=rt.forkRow ?? (matched>=0 ? matched : undefined);
  const start=rt.y0 ? 1 : 0, stride=seg+1;
  const inherited=parent && row!=null && row>=parent.buried;
  let buried=inherited ? 0 : Infinity, below=0;
  const drop=new Float64Array(pts.length);
  drop[0]=parent && row!=null ? (parent.drop[row-parent.offset]??0) : 0;
  let change=drop[0]>0;
  for(let i=start;i<pts.length;i++){
    let top=-Infinity;
    for(let j=0;j<seg;j++){
      const k=3*(base+i*stride+j);
      top=Math.max(top,S.f(A.pos[k],A.pos[k+1],A.pos[k+2]));
    }
    // 一輪だけの谷は許容。側根は親の内部から抜けるまでは判定しない。
    if(i>=2 && top<-.0015){
      if(++below>=2 && top<-.003) buried=Math.min(buried,i);
    }else below=0;
    if(i<=buried || top<=0) continue;
    const radius=rs[i] || rs[i-1];
    drop[i]=strength*Math.min(top+Math.min(.006,.12*radius),.65*radius);
    change=true;
  }
  if(rt.depth<2) state.set(rt.id,{buried:buried+offset,drop,offset,points:rt.pts});
  if(!change) return false;
  // 前後の移動量の差を歩幅で制限し、急な曲げと先端の跳ね返りを避ける。
  for(let i=pts.length-2;i>buried;i--)
    drop[i]=Math.max(drop[i],drop[i+1]-.18*pts[i].distanceTo(pts[i+1]));
  for(let i=1;i<pts.length;i++){
    const step=pts[i].distanceTo(pts[i-1]);
    drop[i]=THREE.MathUtils.clamp(drop[i],drop[i-1]-.18*step,drop[i-1]+.3*step);
  }
  for(let i=0;i<pts.length;i++) if(drop[i]){
    pts[i]=pts[i].clone();
    pts[i].y-=drop[i];
    for(let j=0;j<=seg;j++) A.pos[3*(base+i*stride+j)+1]-=drop[i];
  }
  return true;
}

// 幹の列は隣の主根と分け合うので、主根が混み合うと、付け根を根の真上まで寄せられない（047 の spreadColumns）。
// 残ったずれを出口の1歩で埋めると根が横へ折れるので、付け根から先へ向かって少しずつ戻す。
// 主根から出た側根・沈下根も同じように回し、分岐を保つ。1本の編集で隣の主根の経路が動かないよう、元の根は変えずに写しを返す。
function leadRootExits(roots,sectors,pos,R,S){
  const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a)), swing=new Map();
  for(const {root,ring} of sectors){
    const x=ring.reduce((a,v)=>a+pos[3*v],0), z=ring.reduce((a,v)=>a+pos[3*v+2],0), r=Math.hypot(x,z)/ring.length;
    const v=root.pts.find(v=>Math.hypot(v.x,v.z)>=r) ?? root.pts.at(-1);
    swing.set(root.id,{r,a:wrap(Math.atan2(z,x)-Math.atan2(v.z,v.x))});
  }
  return roots.map(root=>{
    const s=swing.get(root.id) ?? swing.get(root.parent);
    if(!s) return root;
    swing.set(root.id,s);
    const pts=root.pts.map(({x,y,z})=>{
      const a=s.a*(1-THREE.MathUtils.smoothstep(Math.hypot(x,z),s.r,s.r+3*R)), c=Math.cos(a), n=Math.sin(a);
      const v=new THREE.Vector3(x*c-z*n,y,x*n+z*c);
      if(S.height) v.y+=S.height(v.x,v.z)-S.height(x,z);
      return v;
    });
    const copy={...root,pts,nrm:pts.map(v=>surfNormal(S,v.x,v.y,v.z))};
    const sector=sectors.find(s=>s.root===root);
    if(sector) sector.root=copy;
    return copy;
  });
}

function appendRoots(T, p, FL, A, sk){
  const roots = FL && FL.roots ? FL.roots : growRoots(T, p, FL), S = rootSurface(p), R0 = T.rad[0];
  // 地表の二股を親の断面に対応付ける。子の向きは手動編集後の中心線から取る。
  const maturity=!S.rock && p.species==='サクラ'
    ? THREE.MathUtils.smoothstep(p.age,12,40)*THREE.MathUtils.smoothstep(R0,.08,.24) : 0;
  const tips=maturity ? new Map() : null;
  const forks=new Map();
  for(const child of roots) if(child.surfaceFork) forks.set(child.parent,child);
  let tris = 0;
  for (const rt of roots) {
    // 主根は幹の断面から押し出す。幹の内部を通る骨格は描画に使わない。
    const {ring,k:first=0}=FL?.exits?.get(rt)??{};
    const pts=rt.pts.slice(first),rs=rt.rs.slice(first),nrm=rt.nrm.slice(first);
    if(ring){
      const center=new THREE.Vector3();
      for(const v of ring) center.add(new THREE.Vector3().fromArray(A.pos,3*v));
      center.divideScalar(ring.length);
      // 幹側の稜から遠ざかるほど低くなるよう、主根の背を地表へ導く。
      const crown=A.pos[3*ring[ring.length/2]+1];
      for(let i=0;i<pts.length;i++){
        const v=pts[i], distance=Math.hypot(v.x,v.z)/R0;
        const ceiling=crown/(1+.55*Math.max(0,distance-1.65));
        const drop=Math.max(0,S.f(v.x,v.y,v.z)+.84*rs[i]-ceiling);
        pts[i]=v.clone().setY(v.y-drop);
      }
      pts.unshift(center); rs.unshift(rt.rs[0]); nrm.unshift(nrm[0]);
    }
    const child=forks.get(rt.id);
    let forkAlong=0, forkDirection;
    if(child){
      const row=child.forkRow-first+(ring?1:0);
      for(let k=1;k<=row;k++) forkAlong+=pts[k].distanceTo(pts[k-1]);
      forkDirection=child.pts[Math.min(3,child.pts.length-1)].clone().sub(child.pts[0]).normalize();
    }
    // 先端を閉じる
    const L = pts.length, dEnd = pts[L - 1].clone().sub(pts[L - 2]).normalize();
    pts.push(pts[L - 1].clone().addScaledVector(dEnd, rs[L - 1] * 2)); rs.push(0); nrm.push(nrm[L - 1]);
    const r0 = rs[0], seg = ring ? ring.length : Math.min(16, Math.max(5, Math.round(2 * Math.PI * r0 / 0.05)));
    const tileL = BARK2.tile(BARK2_OF[p.species]), nU = Math.max(1, Math.round(2 * Math.PI * r0 / tileL));
    const S1=seg+1, base=A.pos.length/3-(ring ? S1 : 0);
    const tan = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3();
    const fC = pts.map(v => S.f(v.x, v.y, v.z));   // 根の中心の地表からの高さ

    const main = rt.depth === 0, Htop = rt.y0 ? Infinity : R0 * (0.5 + 1.0 * Math.min(rt.rise, 1));   // 主根は出だしを細くしてあるので、上側を切らない（切ると棚のような平らな面が出た）
    // 根ごとに位相をずらし、太い部分にだけ長手方向の緩い稜を残す。
    const profile=[];
    const phase=rt.id*2.39996, relief=Math.min(1.5,p.barkRelief??1)*THREE.MathUtils.smoothstep(p.age,4,38);
    let along = 0, dropped = false;
    for (let i = ring?1:0; i < pts.length; i++) {
      tan.subVectors(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
      // 断面の向き：N は地表の法線（上）に近い向き。根の断面を縦長にする（幹の近くの板根）ため
      N.copy(nrm[i]).addScaledVector(tan, -tan.dot(nrm[i])); if (N.lengthSq() < 1e-6) N.set(0, 1, 0); N.normalize();
      B.crossVectors(tan, N);
      if (i) along += pts[i].distanceTo(pts[i - 1]);
      // 幹の近くの主根は縦に高い（板根状）。高さは rise で変わり、幹から離れると丸くなる
      // 幹から離れた所は、上が平たく横に広い断面（土に押されて広がる）
      const [sy, width] = rootSection(rt, along, R0);
      const shoulder=rt.y0 ? 1-THREE.MathUtils.smoothstep(along/R0,2.5,7) : 0;
      // 幅広い裾は幹の外側から広げ、土へ入る手前で元の断面に戻す。
      const spread=rt.flare ? THREE.MathUtils.smoothstep(along/R0,.55,2.1)*shoulder : 0;
      // 地際の共有輪から離れた主根は、横への張り出しを抑えて丸い断面に戻す。
      const round=ring && rt.pineBank ? rt.pineBank*THREE.MathUtils.smoothstep(Math.hypot(pts[i].x,pts[i].z)/R0,2.45,3.45) : 0;
      const sx=ring ? (1+.24*rt.load)*(1-.16*round) : rt.y0 ? width*(1+(.88*rt.load-.27)*shoulder+spread*((rt.flare?.width??1)-.77)) : width;
      // 縦に高い断面は、出だし（細く始まる所）では効かせない（細い根が縦に伸びて、幹から薄い板のように飛び出していた）
      // 根が急に降りている所（幹に沿う所）では、断面を縦に伸ばさない。そこでは「縦」が水平に近い向きになり、
      // 伸ばすと幹のまわりに棚や刃のような面が出た
      const flat = Math.pow(1 - Math.min(1, Math.abs(tan.y)), 2);
      const syE = ring ? .84 : rt.y0 ? 1 + (sy - 1) * THREE.MathUtils.smoothstep(along, 0, R0 * 1.2) * flat * (1.24-.52*rt.load) : sy;
      const wD = main && rt.y0 && fC[i] > 0 ? 1 - THREE.MathUtils.smoothstep(along, R0 * 3, R0 * 6) : 0;   // 下の面を地面まで下ろす強さ
      const wB = main && rt.y0 ? Math.exp(-along / (R0 * (2 + 1.5 * Math.min(rt.rise, 2)))) : 0;
      const t=along/Math.max(.09,r0);
      // 楕円の長軸をゆっくり回し、片側の張りを根の背から側面へ移す。
      const shape=(rt.y0||rt.surfaceFork) && !S.rock
        ? THREE.MathUtils.smoothstep(rs[i],.025,.095)*THREE.MathUtils.smoothstep(t,0,1.35)
          *THREE.MathUtils.smoothstep(fC[i]/Math.max(.001,rs[i]),-1.15,-.25) : 0;
      const twist=.67*Math.sin(.48*t+phase)+.32*Math.sin(phase);
      const oval=.20*Math.cos(.93*t+phase);
      const distance=along-forkAlong;
      const fork=child ? 1-THREE.MathUtils.smoothstep(Math.abs(distance),0,Math.max(.08,rs[i])*(distance<0?3.4:1.7)) : 0;
      const side=child ? Math.sign(B.dot(forkDirection)) : 0;
      // 地表に出る肩の長さを幹径で測る。二股とその先の沈み込みを別々に作る。
      if(shape && ring){
        const u=along/R0, peak=.95+.38*Math.sin(phase);
        const hump=(center,width)=>Math.exp(-(((u-center)/width)**2));
        profile[i]=shape*(.39*hump(peak,1.05)-.34*hump(peak+1.22,.86)
          +.31*hump(peak+2.5,1.08)+.10*fork);
      }
      const grain=relief*THREE.MathUtils.smoothstep(rs[i],.035,.115)
        *THREE.MathUtils.smoothstep(t,0,1.15)*THREE.MathUtils.smoothstep(fC[i]/Math.max(.001,rs[i]),-1,0);
      for (let j = 0; j <= seg; j++) {
        const th = j / seg * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th);
        // 地中側（下半分）は縦に伸ばさない：地面の下に余計な肉を作らない
        const a=th+.16*Math.sin(.83*t+phase);
        const ripple=grain ? grain*THREE.MathUtils.smoothstep(c,-.45,.55)
          *(.058*Math.cos(3*a+phase)+.04*Math.sin(5*a-.46*t-phase)+.022*Math.cos(2*a+1.62*t)) : 0;
        // 分岐の手前から子根側へ幅を出す。下面と幹の共有輪には変位を残さない。
        const lobe=shape ? oval*Math.cos(2*(th-twist))+.135*Math.cos(th-twist-.6*Math.sin(phase))
          +fork*(.09+.29*Math.max(0,sn*side)**2) : 0;
        const rr = rs[i]*(1+ripple+shape*THREE.MathUtils.smoothstep(c,-.8,.05)*lobe);
        // 根の上側の高さは「幹を上る高さ」までに抑える（付け根の縦長の断面が幹から尖って突き出さないように）
        // 下側：幹の近くで地面より上を通る主根は、断面の下側を地面まで伸ばす（板根。根の下にすき間を作らない。ユーザーの指摘）
        const syj = c >= 0 ? Math.max(0.8, Math.min(syE, (Htop - pts[i].y) / Math.max(1e-3, rr))) : Math.max(1, 1 + (fC[i] / Math.max(1e-3, rr) + 0.2 - 1) * wB * flat);
        let px = pts[i].x + (N.x * c * syj + B.x * sn * sx) * rr, py = pts[i].y + (N.y * c * syj + B.y * sn * sx) * rr, pz = pts[i].z + (N.z * c * syj + B.z * sn * sx) * rr;
        let nx = N.x * c / syj + B.x * sn / sx, ny = N.y * c / syj + B.y * sn / sx, nz = N.z * c / syj + B.z * sn / sx; const nl = Math.hypot(nx, ny, nz) || 1;
        // 地面より上を通る主根は、下を向いた面をまっすぐ下へ（世界の鉛直に）地面まで下ろす。根が幹の高い所から出て
        // 斜めに降りると、根の下と幹・地面の間に隙間ができ、横から透けた（ユーザーの指摘）。断面の「縦」の向きで伸ばすと
        // 急に降りる所で棚や刃が出たので、ここでは鉛直に下ろす。下を向いていない面（縦に降りる所の側面）は動かさない
        if (wD > 0 && ny < 0) {
          const wv = wD * THREE.MathUtils.smoothstep(-ny / nl, 0.05, 0.6), fv = S.f(px, py, pz);
          if (fv > -0.02) { py -= (fv + 0.02) * wv; dropped = true; }
        }
        A.pos.push(px, py, pz); A.nor.push(nx / nl, ny / nl, nz / nl);
        A.swa.push(0, 0, 0); A.swb.push(0, 0, 0);
        A.uvs.push(j / seg * nU, along / tileL);
        A.uv2.push(0,0,0);
        A.skI.push(sk[0], sk[1], 0, 0); A.skW.push(1 - sk[2], sk[2], 0, 0);
      }
      // 根の発生年は未記録。木の年齢と局所径で近似し、共有輪は幹の値を残す。
      if(A.barkGrade){
        // 桜の皮目は枝だけのもの。根は細くても荒れた樹皮なので、枝より細い所まで古く数える。
        const thick=p.species==='サクラ' ? 8*rs[i] : rs[i];
        const own=barkMaturity(p.species,p.age*(.6+.4*THREE.MathUtils.smoothstep(thick,.03,.12)),thick);
        const grade=barkCarry(barkMaturity(p.species,p.age,T.rad[0]),own,along,rs[0]);
        for(let j=0;j<=seg;j++) A.barkGrade.push(grade);
      }
      // 節・荷重・扁平化を合成した実幅に緩い上限を設ける。共有輪は触らない。
      if(ring && rs[i]>0){
        const start=3*(base+i*S1);
        let width=0;
        for(let j=0;j<seg/2;j++){
          const a=start+3*j,b=a+3*seg/2;
          width=Math.max(width,Math.hypot(A.pos[a]-A.pos[b],A.pos[a+2]-A.pos[b+2]));
        }
        const limit=2*R0*(p.species==='サクラ'?.61:.74)*(p.rootThick??1);
        const scale=1/Math.pow(1+(width/Math.max(.001,limit))**4,.25);
        for(let j=0;j<=seg;j++){
          const a=start+3*j;
          A.pos[a]=pts[i].x+(A.pos[a]-pts[i].x)*scale;
          A.pos[a+2]=pts[i].z+(A.pos[a+2]-pts[i].z)*scale;
          const above=S.f(A.pos[a],A.pos[a+1],A.pos[a+2]);
          if(above>0) A.pos[a+1]+=above*(Math.sqrt(scale)-1);
        }
        rs[i]*=Math.sqrt(scale);
      }
    }
    if(tips && settleCherryTips(tips,rt,S,A,pts,rs,base,seg,first-(ring?1:0),maturity))
      dropped=true;
    if (dropped && !ring) { // 押し下げた所・下ろした所があるので、法線を隣の頂点から求め直す
      const P3 = (i, j) => { const o = (base + i * S1 + j) * 3; return new THREE.Vector3(A.pos[o], A.pos[o + 1], A.pos[o + 2]); }, nr = pts.length;
      for (let i = 0; i < nr; i++) for (let j = 0; j <= seg; j++) {
        const jp = j === seg ? 1 : j + 1, jm = j === 0 ? seg - 1 : j - 1;
        const n = P3(i, jp).sub(P3(i, jm)).cross(P3(Math.min(nr - 1, i + 1), j).sub(P3(Math.max(0, i - 1), j))).normalize();
        if (n.dot(P3(i, j).sub(pts[i])) < 0) n.negate();
        if (n.lengthSq() > 0.5) { const o = (base + i * S1 + j) * 3; A.nor[o] = n.x; A.nor[o + 1] = n.y; A.nor[o + 2] = n.z; }
      }
    }
    A.joins.push({pts, rs, seg, base, ring, origin:pts[0], radius:r0, root:true, profile, surfaceFork:rt.surfaceFork, ground:S,
      id:rt.id, parent:rt.parent, surface:!!rt.y0});
    tris += (pts.length-1)*seg*2;
  }
  T.rootInfo = { n: roots.length, tris };
}
