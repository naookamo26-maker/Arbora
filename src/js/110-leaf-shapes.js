const LEAF_GEO = leafGeometry();
// 広葉樹用：5枚の葉を扇状に重ねた小枝ひとまとまり（インスタンス1つで葉5枚ぶんの密度になる）
const LEAF_CLUSTER = (() => {
  const src = LEAF_GEO.toNonIndexed(), pos = [], nor = [], uv = [], m = new THREE.Matrix4(), v = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  [[-0.9, 0.05, 0.35], [-0.45, 0.25, -0.2], [0, 0.4, 0.1], [0.45, 0.25, -0.25], [0.9, 0.05, 0.3]].forEach(([a, off, tw], k) => {
    const sc = k === 2 ? 1 : 0.85;
    m.makeRotationY(tw).premultiply(new THREE.Matrix4().makeRotationZ(-a)).scale(new THREE.Vector3(sc, sc, sc));
    m.premultiply(new THREE.Matrix4().makeTranslation(0, off * 0.6, 0));
    nm.getNormalMatrix(m);
    for (let i = 0; i < src.attributes.position.count; i++) {
      v.fromBufferAttribute(src.attributes.position, i).applyMatrix4(m); pos.push(v.x, v.y * 0.85, v.z);
      v.fromBufferAttribute(src.attributes.normal, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z);
      uv.push(src.attributes.uv.getX(i), src.attributes.uv.getY(i));
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
})();
/* ---------- 樹種ごとの葉の形（ジオメトリで作る。テクスチャの透過は使わない） ----------
   葉は y=0（葉柄）〜 y=1（先端）の向き。輪郭の点を並べ、中心から扇形に三角形を張る。
   主脈に沿って少し折り、立体感を出す。軽さのため、輪郭の点は6〜11点に抑える */
function shapeGeo(outline, cy = 0.45, fold = 0.1){
  const pos = [0, cy, 0], uv = [0.5, cy], idx = [];
  let w = 0; for (const [x] of outline) w = Math.max(w, Math.abs(x));
  for (const [x, y] of outline) { pos.push(x, y, fold * Math.abs(x) / (w || 1)); uv.push(0.5 + x / (2 * (w || 1)), y); }
  const n = outline.length;
  for (let i = 0; i < n; i++) idx.push(0, 1 + i, 1 + (i + 1) % n);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// 左右対称の葉：half(y) が y での半幅。右側を下から上へ、左側を上から下へ回る
function symLeaf(half, n = 3){
  const ys = Array.from({ length: n }, (_, i) => (i + 1) / (n + 1)), out = [[0, 0]];
  for (const y of ys) out.push([half(y), y]);
  out.push([0, 1]);
  for (const y of ys.slice().reverse()) out.push([-half(y), y]);
  return out;
}
// 細い葉を何本か並べた形（針葉）。each: [付け根x, 付け根y, 角度, 長さ, 幅]
function bladeGeo(blades){
  const pos = [], uv = [], idx = [];
  for (const [x, y, a, L, w] of blades) {
    const dx = Math.sin(a), dy = Math.cos(a), k = pos.length / 3;
    pos.push(x - dy * w, y + dx * w, 0,  x + dy * w, y - dx * w, 0,  x + dx * L, y + dy * L, 0.02);
    uv.push(0.3, 0, 0.7, 0, 0.5, 1); idx.push(k, k + 1, k + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// クロマツの短枝。二本の針葉が同じ基部から開き、枝先の周りを螺旋状に巡る。
function pineShootGeo(){
  const pos=[],uv=[],R=rng(841);
  const tri=(a,b,c)=>{pos.push(...a,...b,...c);uv.push(0.3,0,0.7,0,0.5,1);};
  // 共通の基部から横へ開き、両側の芽は中央より低い位置で立ち上がる。
  const fork=[0,0.34,0], stems=[[[0,0,0],fork]];
  for(const sign of [0,-1,1]){
    const elbow=[sign*0.86,sign ? 0.63 : 0.85,sign*0.21];
    const tip=[sign*1.09,sign ? 1.23 : 1.64,0.12];
    stems.push([fork,elbow],[elbow,tip]);
    for(let i=0;i<8;i++){
      const t=i/8, az=i*2.39996+sign*1.7;
      const y=elbow[1]+(tip[1]-elbow[1])*t;
      const x=elbow[0]+(tip[0]-elbow[0])*t,z=elbow[2]+(tip[2]-elbow[2])*t;
      const pitch=1.23-0.83*t+0.13*R(), len=0.72+0.32*R();
      for(const pair of [-1,1]){
        const a=az+pair*0.13, c=Math.cos(a), d=Math.sin(a), w=0.015;
        tri([x-d*w,y,z+c*w],[x+d*w,y,z-c*w],
            [x+c*Math.sin(pitch)*len,y+len*Math.cos(pitch),z+d*Math.sin(pitch)*len]);
      }
    }
  }
  for(const [start,end] of stems){
    const offset=(v,k)=>[v[0],v[1],v[2]+k*0.026];
    tri(offset(start,-1),offset(start,1),offset(end,-1));
    tri(offset(end,-1),offset(start,1),offset(end,1));
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.computeVertexNormals();
  return geo;
}
const LEAF_SHAPES = {
  // 楕円形で先がとがる（ケヤキ・ブナ）
  ovate:    () => shapeGeo(symLeaf(y => 0.2 * Math.pow(Math.sin(Math.PI * Math.pow(y, 0.85)), 0.8), 4)),
  // 卵形でやや幅広（サクラ）
  broad:    () => shapeGeo(symLeaf(y => 0.27 * Math.pow(Math.sin(Math.PI * Math.pow(y, 0.75)), 0.7), 4)),
  // 三角に近い卵形（シラカバ）
  triangle: () => shapeGeo(symLeaf(y => 0.33 * Math.min(1, y * 3) * Math.pow(1 - y, 0.85), 4), 0.35),
  // 切れ込みのある倒卵形（ナラ）：出っ張りとくびれを交互に
  lobed:    () => shapeGeo(symLeaf(y => 0.26 * Math.pow(Math.sin(Math.PI * Math.pow(y, 1.25)), 0.7) * ([0.55, 1, 0.6, 1, 0.65][Math.round(y * 6) - 1] ?? 1), 5), 0.5),
  // 手のひら形（カエデ）：中心から5つの裂片
  palmate:  () => { const out = [];
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + Math.PI / 10 + i * Math.PI / 5, tip = i % 2 === 0, r = tip ? (i === 4 ? 0.5 : i === 2 || i === 6 ? 0.47 : 0.36) : 0.27;
      out.push([Math.cos(a + (tip ? 0 : 0)) * r, 0.45 + Math.sin(a) * r]); }
    // 葉柄のくぼみ
    out.unshift([0, 0.32]);
    // 時計回りを反時計回りに並べ替え（中心から見て順番どおり）
    const o2 = out.map(([x, y]) => [x, y, Math.atan2(y - 0.45, x)]).sort((p, q) => p[2] - q[2]).map(([x, y]) => [x, y]);
    return shapeGeo(o2, 0.45, 0.06); },
  // 2〜3本ずつ束になった長い針葉（マツ）
  pine: pineShootGeo,
  // 小枝のまわりに短い針葉がらせん状につく（スギ）
  cedar:    () => bladeGeo([[0, 0, 0, 1, 0.025], ...Array.from({ length: 8 }, (_, i) => [0, 0.1 + i * 0.1, (i % 2 ? 1 : -1) * 0.7, 0.22 - i * 0.012, 0.022])]),
  // 平たい小枝の両側に針葉が櫛の歯のように並ぶ（モミ）
  fir:      () => bladeGeo([[0, 0, 0, 1, 0.02], ...Array.from({ length: 12 }, (_, i) => [0, 0.08 + Math.floor(i / 2) * 0.15, (i % 2 ? 1 : -1) * 1.15, 0.26, 0.025])]),
};
// 何枚かの葉をまとめて1つの房にする（インスタンス1つで複数枚を描き、軽くする）
function clusterGeo(srcs, n){
  const list = (Array.isArray(srcs) ? srcs : [srcs]).map(g => g.toNonIndexed());
  if (n <= 1) return Array.isArray(srcs) ? list[0] : srcs;
  const pos = [], nor = [], uv = [], m = new THREE.Matrix4(), v = new THREE.Vector3(), nm = new THREE.Matrix3();
  const lay = n === 3 ? [[-0.6, 0.1, 0.3], [0, 0.35, 0.05], [0.6, 0.1, -0.25]] : n === 4 ? [[-0.8, 0.05, 0.35], [-0.27, 0.3, -0.2], [0.27, 0.3, 0.1], [0.8, 0.05, -0.25]]
    : [[-0.9, 0.05, 0.35], [-0.45, 0.25, -0.2], [0, 0.4, 0.1], [0.45, 0.25, -0.25], [0.9, 0.05, 0.3]];
  lay.forEach(([a, off, tw], k) => {
    const sc = k === (lay.length >> 1) ? 1 : 0.85;
    m.makeRotationY(tw).premultiply(new THREE.Matrix4().makeRotationZ(-a)).scale(new THREE.Vector3(sc, sc, sc));
    m.premultiply(new THREE.Matrix4().makeTranslation(0, off * 0.6, 0));
    nm.getNormalMatrix(m);
    const src = list[k % list.length];
    for (let i = 0; i < src.attributes.position.count; i++) {
      v.fromBufferAttribute(src.attributes.position, i).applyMatrix4(m); pos.push(v.x, v.y * 0.85, v.z);
      v.fromBufferAttribute(src.attributes.normal, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z);
      uv.push(src.attributes.uv.getX(i), src.attributes.uv.getY(i));
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
const leafGeoCache = {};
/* ---------- 写真素材の葉（ambientCG LeafSet024、CC0。ブナの葉9枚） ----------
   透過（アルファ）は使わず、写真の葉の輪郭を12点の多角形にした（三角形の数は手続きで作る葉とほぼ同じ）ジオメトリを作り、写真をその形のとおりに貼る。
   輪郭は素材の切り抜き（Opacity）から中心の周りに放射状にたどって求めた。座標は葉柄側 y=0、先端 y=1 */
const LEAFSET = [{"p":[[0.0,0.0],[0.1991,0.1221],[0.3187,0.2829],[0.4045,0.467],[0.3435,0.6653],[0.2086,0.8283],[0.0,1.0],[-0.1943,0.8036],[-0.3146,0.6486],[-0.3776,0.467],[-0.3503,0.2647],[-0.2173,0.0905]],"uv":[[0.1654,0.6875],[0.2258,0.7245],[0.2621,0.7733],[0.2881,0.8291],[0.2696,0.8892],[0.2287,0.9386],[0.1654,0.9907],[0.1065,0.9311],[0.0701,0.8841],[0.051,0.8291],[0.0592,0.7677],[0.0995,0.7149]],"c":[0.0,0.467],"cuv":[0.1654,0.8291]},{"p":[[0.0,0.0],[0.215,0.0921],[0.3275,0.2754],[0.3748,0.4645],[0.3145,0.6461],[0.195,0.8022],[0.0,1.0],[-0.205,0.8196],[-0.3232,0.6511],[-0.3732,0.4645],[-0.3261,0.2763],[-0.1941,0.1283]],"uv":[[0.4997,0.7061],[0.5615,0.7325],[0.5939,0.7852],[0.6075,0.8396],[0.5901,0.8917],[0.5558,0.9366],[0.4997,0.9935],[0.4408,0.9416],[0.4069,0.8932],[0.3925,0.8396],[0.406,0.7855],[0.444,0.7429]],"c":[0.0,0.4645],"cuv":[0.4997,0.8396]},{"p":[[0.0,0.0],[0.2145,0.1034],[0.3328,0.2828],[0.3859,0.4749],[0.3256,0.6629],[0.2021,0.8249],[0.0,1.0],[-0.2021,0.8249],[-0.3457,0.6745],[-0.3744,0.4749],[-0.3271,0.2861],[-0.2062,0.1177]],"uv":[[0.8335,0.6943],[0.8957,0.7244],[0.9301,0.7764],[0.9455,0.8322],[0.928,0.8868],[0.8921,0.9339],[0.8335,0.9847],[0.7748,0.9339],[0.7331,0.8902],[0.7248,0.8322],[0.7385,0.7774],[0.7736,0.7285]],"c":[0.0,0.4749],"cuv":[0.8335,0.8322]},{"p":[[0.0,0.0],[0.2097,0.0996],[0.38,0.2435],[0.4002,0.4629],[0.3481,0.6639],[0.2115,0.8292],[0.0,1.0],[-0.2062,0.8201],[-0.3283,0.6525],[-0.3949,0.4629],[-0.3846,0.2409],[-0.2264,0.0707]],"uv":[[0.1657,0.3672],[0.2232,0.3945],[0.2698,0.4339],[0.2754,0.494],[0.2611,0.5491],[0.2237,0.5944],[0.1657,0.6412],[0.1092,0.5919],[0.0758,0.546],[0.0575,0.494],[0.0603,0.4332],[0.1037,0.3866]],"c":[0.0,0.4629],"cuv":[0.1657,0.494]},{"p":[[0.0,0.0],[0.2172,0.0826],[0.3526,0.2552],[0.3868,0.4588],[0.3262,0.6471],[0.2044,0.8129],[0.0,1.0],[-0.2087,0.8202],[-0.3277,0.648],[-0.3851,0.4588],[-0.3585,0.2518],[-0.2112,0.0929]],"uv":[[0.5017,0.3613],[0.5632,0.3848],[0.6016,0.4337],[0.6113,0.4914],[0.5941,0.5448],[0.5596,0.5918],[0.5017,0.6448],[0.4425,0.5938],[0.4088,0.545],[0.3925,0.4914],[0.4,0.4327],[0.4418,0.3877]],"c":[0.0,0.4588],"cuv":[0.5017,0.4914]},{"p":[[0.0,0.0],[0.2197,0.088],[0.3366,0.2742],[0.368,0.4686],[0.3325,0.6605],[0.2039,0.8216],[0.0,1.0],[-0.2046,0.823],[-0.3256,0.6565],[-0.3442,0.4686],[-0.3352,0.275],[-0.2261,0.077]],"uv":[[0.8288,0.3457],[0.8954,0.3724],[0.9308,0.4288],[0.9403,0.4878],[0.9296,0.546],[0.8906,0.5948],[0.8288,0.6489],[0.7667,0.5952],[0.7301,0.5448],[0.7244,0.4878],[0.7271,0.4291],[0.7602,0.3691]],"c":[0.0,0.4686],"cuv":[0.8288,0.4878]},{"p":[[0.0,0.0],[0.193,0.159],[0.3204,0.3083],[0.3491,0.4933],[0.3302,0.6839],[0.2131,0.8625],[0.0,1.0],[-0.1946,0.8304],[-0.2828,0.6566],[-0.3732,0.4933],[-0.3246,0.3059],[-0.2059,0.1367]],"uv":[[0.1662,0.0225],[0.224,0.07],[0.262,0.1146],[0.2706,0.17],[0.265,0.2269],[0.23,0.2803],[0.1662,0.3215],[0.108,0.2708],[0.0817,0.2188],[0.0547,0.17],[0.0692,0.1139],[0.1047,0.0633]],"c":[0.0,0.4933],"cuv":[0.1662,0.17]},{"p":[[0.0,0.0],[0.2355,0.0735],[0.3738,0.2655],[0.3941,0.4813],[0.3487,0.6826],[0.2167,0.8566],[0.0,1.0],[-0.2303,0.8803],[-0.3753,0.698],[-0.3958,0.4813],[-0.3487,0.28],[-0.2158,0.1075]],"uv":[[0.5002,0.0234],[0.5666,0.0442],[0.6056,0.0983],[0.6113,0.1591],[0.5985,0.2159],[0.5613,0.2649],[0.5002,0.3053],[0.4353,0.2716],[0.3944,0.2202],[0.3886,0.1591],[0.4019,0.1024],[0.4394,0.0537]],"c":[0.0,0.4813],"cuv":[0.5002,0.1591]},{"p":[[0.0,0.0],[0.2043,0.1386],[0.3278,0.3032],[0.3838,0.4924],[0.3232,0.679],[0.2052,0.8478],[0.0,1.0],[-0.2299,0.8906],[-0.3845,0.7144],[-0.3325,0.4924],[-0.3615,0.2837],[-0.2228,0.1064]],"uv":[[0.836,0.0371],[0.8916,0.0748],[0.9252,0.1195],[0.9404,0.171],[0.9239,0.2218],[0.8918,0.2676],[0.836,0.309],[0.7735,0.2793],[0.7315,0.2314],[0.7456,0.171],[0.7377,0.1143],[0.7754,0.066]],"c":[0.0,0.4924],"cuv":[0.836,0.171]}];
const PHOTO_SHAPES = ['ovate', 'broad'];   // 写真の葉（卵形）が合う樹種の葉の形
// 葉の形（写真の輪郭の多角形）は質感の有無に関係なく使う。質感を切ったときは写真を貼らないだけなので、木を作り直さずに切り替えられる
const photoLeafOn = S => !!(P.photoLeaf && PHOTO_SHAPES.includes(S.leafShape));
function photoLeafGeo(v, wk, fold = 0.08){
  const pos = [v.c[0] * wk, v.c[1], 0], uv = [...v.cuv], idx = [];
  let w = 0; for (const [x] of v.p) w = Math.max(w, Math.abs(x));
  for (let i = 0; i < v.p.length; i++) { const [x, y] = v.p[i]; pos.push(x * wk, y, fold * Math.abs(x) / w); uv.push(v.uv[i][0], v.uv[i][1]); }
  const n = v.p.length; for (let i = 0; i < n; i++) idx.push(0, 1 + i, 1 + (i + 1) % n);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/* ---------- 葉の付いた小枝（The Grove の Twigs の考え方。形はここで手続きで作る） ----------
   葉を1枚ずつ散らすのではなく、今年伸びた短い軸に葉が互い違い（対生の樹種は左右対）に並んだ「小枝」を1単位として枝に付ける。
   葉は小枝の面の中で左右へ開き、面は配置のときに空（上）へ向ける。日なたの葉が重ならずに平たく並ぶ（葉のモザイク）。
   座標は葉の長さ＝1。軸は +y、葉の面の法線は +z */
function twigGeo(srcs, opp, seed){
  const R = rng(seed), list = srcs.map(g => g.index ? g.toNonIndexed() : g);
  const pos = [], nor = [], uv = [], m = new THREE.Matrix4(), v = new THREE.Vector3(), nm = new THREE.Matrix3();
  const put = (src, M) => {
    nm.getNormalMatrix(M);
    for (let i = 0; i < src.attributes.position.count; i++) {
      v.fromBufferAttribute(src.attributes.position, i).applyMatrix4(M); pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(src.attributes.normal, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z);
      uv.push(src.attributes.uv.getX(i), src.attributes.uv.getY(i));
    }
  };
  // 葉の並び：[軸上の位置, 左右(-1/1/0=先端), 大きさ]
  const lay = [];
  if (opp) { lay.push([0.12, -1, 0.8], [0.12, 1, 0.8], [0.5, -1, 0.95], [0.5, 1, 0.95], [0.78, 0, 0.9]); }
  else { for (let i = 0; i < 6; i++) lay.push([0.08 + i * 0.13, i % 2 ? 1 : -1, 0.72 + 0.05 * i]); lay.push([0.86, 0, 0.95]); }
  const stemL = opp ? 0.82 : 0.9;
  lay.forEach(([y, sd, sc], k) => {
    const src = list[k % list.length];
    // 付け根に近い葉ほど大きく開く。先端の葉は軸の延長
    const ang = sd === 0 ? (R() - 0.5) * 0.2 : sd * (0.95 - 0.35 * y + (R() - 0.5) * 0.25);
    const pet = sd === 0 ? 0 : 0.07;
    const M = new THREE.Matrix4().makeRotationY((R() - 0.5) * 0.5)                    // 葉の左右のねじれ
      .premultiply(new THREE.Matrix4().makeRotationX(-0.12 - R() * 0.18))              // 葉先が少し垂れる（面の外へ）
      .premultiply(new THREE.Matrix4().makeScale(sc, sc, sc))
      .premultiply(new THREE.Matrix4().makeTranslation(0, pet, 0))
      .premultiply(new THREE.Matrix4().makeRotationZ(-ang))
      .premultiply(new THREE.Matrix4().makeTranslation(0, y * stemL, 0));
    put(src, M);
  });
  // 軸（今年の小枝）：細い三角柱。色は葉の付け根あたりの明るさを使う
  const r = 0.012, uvS = list[0].attributes.uv, u0 = uvS.getX(0), v0 = uvS.getY(0);
  const ring = y => [0, 1, 2].map(i => [Math.cos(i * 2.094) * r, y, Math.sin(i * 2.094) * r]);
  const a = ring(-0.05), b = ring(stemL);
  for (let i = 0; i < 3; i++) { const j = (i + 1) % 3;
    for (const q of [a[i], b[i], b[j], a[i], b[j], a[j]]) { pos.push(...q); const l = Math.hypot(q[0], q[2]) || 1; nor.push(q[0] / l, 0, q[2] / l); uv.push(u0, v0); } }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
// 樹種の葉の房。複雑な形ほど1房の枚数を減らして三角形の数をそろえる
// 一つの短枝から三輪。花柄の先で向きと開き方を変える。
// 花柄・花弁・雄しべにそれぞれ縦のグラデーションを割り当てる。
// 桜の花房：不透明の単一アトラス（花柄・花弁・雄しべ）。花弁の輪郭はメッシュで表現する。
function blossomMap(){
  const cv=document.createElement('canvas');
  cv.width=768; cv.height=256;
  const ctx=cv.getContext('2d'), im=ctx.createImageData(cv.width,cv.height);
  const cl=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
  const ss=(a,b,x)=>{const t=cl((x-a)/(b-a));return t*t*(3-2*t);};
  const mix=(a,b,t)=>a+(b-a)*t;
  const noise=(x,y)=>{const n=Math.sin(x*124.7+y*91.7)*43758.5453;return n-Math.floor(n);};
  const veins=[-.62,-.40,-.19,0,.19,.40,.62];
  for(let y=0;y<cv.height;y++) for(let x=0;x<cv.width;x++){
    const part=Math.floor(x/256),u=(x%256+.5)/256,v=1-(y+.5)/256;
    let c;
    if(part===1){
      const ux=cl((u-.04)/.92),vy=cl((v-.035)/.93),dx=ux-.5;
      const root=Math.exp(-Math.pow(vy/.26,1.45)),pink=Math.exp(-Math.pow(vy/.53,1.8))*.35;
      const rim=ss(.28,.50,Math.abs(dx))*ss(.43,.93,vy);
      let vein=0;
      for(const k of veins){
        const line=.5+k*(.075+.69*Math.pow(vy,.82))+.012*Math.sin(vy*17+k*8);
        vein=Math.max(vein,Math.exp(-Math.pow((ux-line)/(.008+.008*vy),2))*ss(.03,.22,vy)*(1-ss(.62,.95,vy)));
      }
      const m=(noise(x,y)-.5)*2.2+Math.sin(ux*47+vy*23)*.9, r=cl(root*.61+pink*.35,0,.73);
      const edge=ss(.77,.97,vy)*(.3+.7*Math.pow(Math.abs(dx)*2,.7));
      c=[mix(250,197,r)-vein*2-rim*3+edge*3+m,
         mix(242,83,r)-vein*7-rim*10-edge*5+m,
         mix(244,126,r)-vein*4-rim*4-edge*3+m];
    }else if(part===0){
      const t=ss(.10,.98,v),m=2*(noise(x,y)-.5);
      c=[mix(146,120,t)+m,mix(99,65,t)+m,mix(82,78,t)+m];
    }else{
      const a=ss(.76,.91,v),m=(noise(x,y)-.5)*3;
      c=[mix(242,218,a)+m,mix(223,170,a)+m,mix(205,75,a)+m];
    }
    const i=(y*cv.width+x)*4;
    im.data[i]=cl(c[0],0,255);im.data[i+1]=cl(c[1],0,255);im.data[i+2]=cl(c[2],0,255);im.data[i+3]=255;
  }
  ctx.putImageData(im,0,0);
  const tex=new THREE.CanvasTexture(cv);
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.anisotropy=4;
  return tex;
}
function cherryBlossoms(){
  const pos=[],uv=[],petalRanges=[];
  function tri(a,b,c,part,coords){
    for(const v of [a,b,c]) pos.push(v.x,v.y,v.z);
    if(coords){uv.push(...coords);return;}
    const u=(part+.5)/3;
    uv.push(u,0,u-.1,1,u+.1,1);
  }
  const V=THREE.Vector3,ringUV=[[.06,.54],[.12,.79],[.34,.96],[.5,.87],[.66,.96],[.88,.79],[.94,.54]];
  const petalUV=(u,v)=>[(1+(.04+.92*u))/3,.035+.93*v];
  for(let k=0;k<3;k++){
    const angle=k*2.39996;
    const axis=new V(Math.cos(angle),0.8+0.44*k,Math.sin(angle)).normalize();
    const center=axis.clone().multiplyScalar(0.60+k*0.17);
    const x=new V(-Math.sin(angle),0,Math.cos(angle));
    const z=new V().crossVectors(x,axis);
    const origin=new V();
    for(const v of [x,z]) tri(center,origin.clone().addScaledVector(v,-0.012),origin.clone().addScaledVector(v,0.012),0);
    const point=(a,r,h)=>center.clone().addScaledVector(x,r*Math.cos(a)).addScaledVector(z,r*Math.sin(a)).addScaledVector(axis,h);
    for(let j=0;j<5;j++){
      const a=2*Math.PI*j/5+angle;
      // 花弁は従来の6面のまま。先端の切れ込み、丸み、細い雄しべを造形で表現。
      const ring=[[-0.62402,0.15403,0.026],[-0.55258,0.28196,0.06],[-0.19127,0.35243,0.09],
                  [0,0.315,0.081],[0.19127,0.35243,0.09],[0.55258,0.28196,0.06],[0.62402,0.15403,0.026]]
        .map(([delta,r,h])=>point(a+delta,r,h*(0.85+k*0.2)));
      const start=pos.length/3;
      for(let i=1;i<ring.length;i++) tri(center,ring[i],ring[i-1],1,
        [...petalUV(.5,.055),...petalUV(...ringUV[i]),...petalUV(...ringUV[i-1])]);
      petalRanges.push([start,pos.length/3]);
      tri(point(a,0.01,0.015),point(a+0.060,0.105,0.115),point(a-0.060,0.105,0.115),2);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  // 同じ花弁内の共有位置だけで法線を平滑化。花弁間には別の面方向を残す。
  const p=g.attributes.position,n=g.attributes.normal;
  for(const [start,end] of petalRanges){
    const groups=new Map();
    for(let i=start;i<end;i++){
      const key=[p.getX(i),p.getY(i),p.getZ(i)].join(',');
      let group=groups.get(key);if(!group)groups.set(key,group=[]);group.push(i);
    }
    for(const group of groups.values()){
      const v=new V();
      for(const i of group)v.add(new V().fromBufferAttribute(n,i));
      v.normalize();
      for(const i of group)n.setXYZ(i,v.x,v.y,v.z);
    }
  }
  n.needsUpdate=true;
  return g;
}


function speciesLeafGeo(S,p=P){
  if(p.species==='サクラ' && p.blossom) return leafGeoCache.blossom ??= cherryBlossoms();
  const photo = photoLeafOn(S), tw = twigOn(S), k = S.leafShape + ':' + S.cluster + (photo ? ':photo' : '') + (tw ? ':twig' + !!S.opp : '');
  if (leafGeoCache[k]) return leafGeoCache[k];
  if(S.leafShape==='pine') return (leafGeoCache[k]=pineShootGeo());
  if (tw) {
    const src = photo ? [0, 4, 2, 1, 5, 3, 6, 7, 8].map(i => photoLeafGeo(LEAFSET[i], S.leafShape === 'ovate' ? 0.72 : 0.9)) : [LEAF_SHAPES[S.leafShape]()];
    return (leafGeoCache[k] = twigGeo(src, !!S.opp, 11));
  }
  // 写真の葉：房の中の葉ごとに9枚の写真を順に使い分ける（虫食いの3枚は少なめ）。ケヤキは写真より細身なので幅を詰める
  const src = photo ? [0, 4, 2, 1, 5, 3, 7, 6, 8].slice(0, Math.max(1, S.cluster)).map(i => photoLeafGeo(LEAFSET[i], S.leafShape === 'ovate' ? 0.72 : 0.9)) : LEAF_SHAPES[S.leafShape]();
  return (leafGeoCache[k] = clusterGeo(src, S.cluster));
}
// 写真の葉のテクスチャ（明暗・法線・粗さ）。単体HTML版ではページに埋め込んだもの（window.__LEAFTEX__）を使う
const LEAFTEX = { tex: null, loading: false };
function photoLeafTex(){
  if (LEAFTEX.tex || LEAFTEX.loading) return LEAFTEX.tex;
  LEAFTEX.loading = true;
  const ld = new THREE.TextureLoader(), url = f => (window.__LEAFTEX__ && window.__LEAFTEX__[f]) || 'leaf/' + f;
  const get = (f, srgb) => new Promise((ok, ng) => ld.load(url(f), t => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; ok(t); }, undefined, ng));
  Promise.all([get('leafset024_gray.jpg', true), get('leafset024_normal.jpg'), get('leafset024_rough.jpg')]).then(([map, normal, rough]) => {
    LEAFTEX.tex = { map, normal, rough }; MAT.key = null; applyTextures();
  }).catch(e => { console.error(e); LEAFTEX.loading = false; $('msg').textContent = '葉の写真素材を読み込めませんでした'; });
  return null;
}

let leafGeo = LEAF_GEO;
let trunk = null, leaves = null, tree = null, lastTime = 0;
/* 葉の描画の分割：1回の描画に載る頂点が多すぎると、一部のスマホ（Pixel など）のGPUで頂点が飛んで壊れる。
   葉のデータは leaves（画面には出さない）にまとめて持ち、描画は1回あたりの頂点数が約120万以下になるように分けた InstancedMesh で行う。
   位置・法線・UV のバッファは共有し、インスタンスごとの値（行列・色・自己遮蔽・風）だけを切り分けて写す */
let leafChunks = [];
function clearLeafChunks(){ for (const m of leafChunks) { scene.remove(m); m.geometry.dispose(); m.dispose(); } leafChunks = []; }
function buildLeafChunks(){
  clearLeafChunks(); if (!leaves) return;
  const g = leaves.geometry, vpi = g.index ? g.index.count : g.attributes.position.count;
  const per = Math.max(1000, Math.min(16000, Math.floor(1.2e6 / Math.max(1, vpi))));
  for (let o = 0; o < leaves.count; o += per) {
    const c = Math.min(per, leaves.count - o), cg = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(g.attributes)) cg.setAttribute(k, a.isInstancedBufferAttribute ? new THREE.InstancedBufferAttribute(new Float32Array(c * a.itemSize), a.itemSize) : a);
    if (g.index) cg.setIndex(g.index);
    const m = new THREE.InstancedMesh(cg, leaves.material, c);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(c * 3), 3);
    m.castShadow = m.receiveShadow = true; m.customDepthMaterial = leaves.customDepthMaterial;
    m.userData.off = o; leafChunks.push(m); scene.add(m);
  }
  syncLeafChunks();
}
function syncLeafChunks(){
  if (!leaves) return;
  for (const m of leafChunks) {
    const o = m.userData.off, c = m.count;
    m.instanceMatrix.array.set(leaves.instanceMatrix.array.subarray(o * 16, (o + c) * 16)); m.instanceMatrix.needsUpdate = true;
    if (leaves.instanceColor) { m.instanceColor.array.set(leaves.instanceColor.array.subarray(o * 3, (o + c) * 3)); m.instanceColor.needsUpdate = true; }
    for (const [k, a] of Object.entries(leaves.geometry.attributes)) if (a.isInstancedBufferAttribute) {
      const b = m.geometry.attributes[k]; b.array.set(a.array.subarray(o * a.itemSize, (o + c) * a.itemSize)); b.needsUpdate = true; }
    m.computeBoundingSphere();
  }
}

function colorLeaves(){
  if (!leaves) return;
  const R = rng(P.seed * 17 + 3), base = new THREE.Color(P.leafColor), hsl = {}, c = new THREE.Color();
  base.getHSL(hsl);
  // 日なたの葉（樹冠の外側・上側）は黄緑で明るく、内側や下側の葉は濃い緑にする。明るさの目安は焼き込んだ自己遮蔽
  const ao = leaves.geometry.attributes.aAO, m4 = new THREE.Matrix4(), cid = leaves.userData.cid;
  // 色ムラは房ごとに決める（葉1枚ずつだと細かなざらつきになる）。葉ごとのムラは少しだけ残す
  const cH = id => { const r = rng(P.seed * 131 + id * 7 + 11); return [r() - 0.5, r() - 0.5, r() - 0.5]; };
  for (let i = 0; i < leaves.count; i++) {
    let t = 0;
    if (ao && P.sunTint > 0) {
      leaves.getMatrixAt(i, m4);
      const up = m4.elements[9] / (Math.hypot(m4.elements[8], m4.elements[9], m4.elements[10]) || 1);   // 葉の表が上を向くほど日なた
      t = THREE.MathUtils.clamp((ao.getX(i) - 0.55) * 2.6 + 0.25 * Math.abs(up), -1, 1) * P.sunTint;
    }
    const q = cid ? cH(cid[i]) : [R() - 0.5, R() - 0.5, R() - 0.5], wl = cid ? 0.35 : 0;
    c.setHSL(hsl.h - 0.035 * Math.max(t, 0) + 0.012 * Math.max(-t, 0) + (q[0] + wl * (R()-0.5)) * P.leafVar * 0.6,
      THREE.MathUtils.clamp(hsl.s + 0.06 * t + (q[1] + wl * (R()-0.5)) * P.leafVar, 0, 1),
      THREE.MathUtils.clamp(hsl.l * (1 + 0.28 * t) + (q[2] + wl * (R()-0.5)) * P.leafVar * 1.5, 0, 1));
    if(P.species==='サクラ' && P.blossom) c.setRGB(1,0.95+q[1]*0.1,0.98+q[2]*0.04);
    leaves.setColorAt(i, c);
  }
  leaves.instanceColor.needsUpdate = true;
  syncLeafChunks();
}

