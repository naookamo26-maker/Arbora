/* ---------- 枝メッシュ（平行移動フレームでチューブ化） ---------- */
// なめらかな1次元のノイズ（-1〜1）。整数点ごとのハッシュ値をコサインで補間する
const vnoise1 = (seed, x) => {
  const i = Math.floor(x), f = x - i, u = (1 - Math.cos(f * Math.PI)) / 2;
  const h = k => { const v = Math.sin((k + seed * 131.7) * 12.9898 + seed * 4.1414) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
  return h(i) * (1 - u) + h(i + 1) * u;
};
// 根元からの隔たり。立った幹では地面からの高さと同じ。横へ寝たり、いったん下がったりする幹では、軸の長さで測る。
// 根元だけに効かせる処理が、地面の近くまで下がった幹の途中にも掛かるのを防ぐ
const riseOf=(y,along)=>y+Math.max(0,along-1.25*Math.max(0,y));
// 根を伸ばす向きの手がかり：マツの樹齢の効き、樹冠の荷重、幹から出る主枝の向き。
// 枝メッシュ（buildBranches）と簡易表示の根（087-skeleton.js の previewRoots）で共有する
function rootBasis(T, p){
  const maxR = T.rad[0];
  const pineAge=p.species==='マツ' ? THREE.MathUtils.smoothstep(p.age,12,64) : 0;
  const load=crownLoad(T,p);
  const supports=[];
  for(let q=0,along=0;q>=0 && T.rad[q]>maxR*0.28;q=T.cont[q]){
    if(q) along+=Math.hypot(T.px[q]-T.px[T.par[q]],T.py[q]-T.py[T.par[q]],T.pz[q]-T.pz[T.par[q]]);
    for(const k of T.kids[q]){
      if(k===T.cont[q] || T.rad[k]<maxR*0.1) continue;
      // 最初の節の向きは股で急に変わる。数半径先の荷重方向を使う。
      let j=k;
      while(T.cont[j]>=0 && Math.hypot(T.px[j]-T.px[q],T.py[j]-T.py[q],T.pz[j]-T.pz[q])<6*T.rad[k])j=T.cont[j];
      const angle=pineAge?Math.atan2(T.dz[k],T.dx[k]):Math.atan2(T.pz[j]-T.pz[q],T.px[j]-T.px[q]);
      supports.push({y:riseOf(T.py[q],along),angle,weight:Math.min(1,T.rad[k]/maxR*2)});
    }
  }
  // 地際の水平な輪から斜めの断面に戻す内側には、隆起を加える余地が少ない。
  // formRootCollar と同じ高さを基準に、急傾斜では追加の肥大を抑える。
  let pineRoom=0;
  if(pineAge){
    let i=0;
    while(T.cont[i]>=0 && T.py[i]<4.5*maxR) i=T.cont[i];
    const slope=Math.hypot(T.px[i],T.pz[i])/Math.max(maxR,T.py[i]);
    pineRoom=1-THREE.MathUtils.smoothstep(slope,.42,.72);
  }
  // 太さのそろったケヤキの根だけ、先を細くして土へ潜らせる（055 の tuckRootTips）
  const cedar=p.species==='スギ', rootTuck=cedar || p.species==='ケヤキ' ? THREE.MathUtils.smoothstep(maxR,.06,.2) : 0;
  // 根の背が土に隠れるまでの距離（幹の半径の何倍か。最小と、根ごとに足す幅）。
  // スギの露出した根の端までの差し渡しは胸高直径の1.8〜2.7倍（秋田県の21林分）で、ケヤキよりずっと短い。
  const rootReach=cedar ? [1.4,3.4] : [5.2,2.8], rootTip=cedar ? .42 : .1;
  return { pineAge, pineRoom, load, supports, rootTuck, rootReach, rootTip, rootBuried:cedar, rootCreep:p.species==='ケヤキ' };
}
// 根元の張り出しの強さ（樹種 × スライダー × 樹齢）。0.01 以下なら張り出しなし（growRoots に FL を渡さない）
function flareStrength(p){
  const SP = SPECIES[p.species] || {};
  const ageF = Math.pow(Math.min(1, Math.max(0, (p.age - 4) / 70)), 0.8);
  return (SP.flare ?? 0.6) * ageF;
}
// 補間や巻き込みで増えた断面には、前後の節の枝齢を軸の弧長で補間する。
// 幹の地下部分と末端の蓋は直近の節の値を使う。永続IDはG1で扱う。
function barkRingAges(pts,arc,nodeOf,young,initial){
  const ages=new Float32Array(pts.length);
  ages[0]=initial;
  let prev=0;
  for(let i=1;i<pts.length;i++){
    const age=young?.[nodeOf.get(pts[i])];
    if(!Number.isFinite(age)) continue;
    const span=arc[i]-arc[prev];
    for(let j=prev+1;j<i;j++){
      ages[j]=THREE.MathUtils.lerp(ages[prev],age,span>0?(arc[j]-arc[prev])/span:0);
    }
    ages[i]=age;
    prev=i;
  }
  ages.fill(ages[prev],prev+1);
  return ages;
}
// 細い枝の急な角（35°超）を円弧に置き換え、断面を約30°ごとに回す。
// 1つの断面だけで曲げると、断面が前後の軸に対して斜めになり、曲がりの面内で枝が薄く潰れる。
// 円弧は節から半径の0.9倍以内を通し、節に付く葉や子の枝を表面から離さない。110°を超える折り返しだけは、
// 内側の面が重ならないよう円弧の半径（太さの1.2倍）を優先する。
// 戻り値は、円弧の上の点 → その点での枝の向き
const THIN_TURN = 35 * Math.PI / 180;
function roundThinTurns(pts, rs, PA, PB, nodeOf, first, clear){
  const tangents = new Map(), src = pts.slice(), R = rs.slice(), A = PA.slice(), B = PB.slice();
  const nP = [], nR = [], nA = [], nB = [];
  const mix = (a, b, t) => a.map((x, k) => x + (b[k] - x) * t);
  let along = 0;
  for (let i = 0; i < src.length; i++) {
    if (i) along += src[i].distanceTo(src[i-1]);
    const r = R[i];
    let done = false;
    if (i >= first && i < src.length - 2 && r > 0 && r < 0.06 && along > clear) {
      const u = src[i].clone().sub(src[i-1]), v = src[i+1].clone().sub(src[i]), lu = u.length(), lv = v.length();
      const angle = lu > 1e-6 && lv > 1e-6 ? u.angleTo(v) : 0;
      const axis = u.clone().cross(v);
      if (angle > THIN_TURN && axis.lengthSq() > 1e-12 * lu * lu * lv * lv) {
        u.divideScalar(lu); v.divideScalar(lv); axis.normalize();
        const half = angle / 2, want = Math.max(1.2 * r, 0.9 * r / (1 / Math.cos(half) - 1));
        const cut = Math.min(want * Math.tan(half), 0.45 * lu, 0.45 * lv), bend = cut / Math.tan(half);
        const start = src[i].clone().addScaledVector(u, -cut), inward = axis.clone().cross(u);
        const n = bend < 0.9 * r ? 0 : Math.max(2, 2 * Math.ceil(angle / (Math.PI / 3)));   // 断面の間が狭く、円弧の内側が重なる所は変えない。偶数にして、中央の断面を元の節に対応させる
        for (let k = 0; n && k <= n; k++) {
          const th = angle * k / n, t = 2 * k / n - 1, side = t < 0 ? -1 : 1;   // t：-1〜1。0 が節
          const f = Math.abs(t) * cut / (side < 0 ? lu : lv);
          const point = start.clone().addScaledVector(inward, bend * (1 - Math.cos(th))).addScaledVector(u, bend * Math.sin(th));
          tangents.set(point, u.clone().applyAxisAngle(axis, th));
          nP.push(point); nR.push(r + (R[i+side] - r) * f); nA.push(mix(A[i], A[i+side], f)); nB.push(mix(B[i], B[i+side], f));
          if (2 * k === n && nodeOf.has(src[i])) nodeOf.set(point, nodeOf.get(src[i]));
        }
        done = n > 0;
      }
    }
    if (!done) { nP.push(src[i]); nR.push(r); nA.push(A[i]); nB.push(B[i]); }
  }
  if (tangents.size) for (const [dst, from] of [[pts, nP], [rs, nR], [PA, nA], [PB, nB]]) { dst.length = 0; for (const x of from) dst.push(x); }
  return tangents;
}
// 輪の断面積。中心から見た隣り合う頂点の三角形を足す。
function ringArea(pos,start,seg,center){
  const a=new THREE.Vector3(), b=new THREE.Vector3(), total=new THREE.Vector3();
  for(let j=0;j<seg;j++){
    a.fromArray(pos,start+3*j).sub(center); b.fromArray(pos,start+3*j+3).sub(center);
    total.add(a.cross(b));
  }
  return total.length()/2;
}

// 木口を表す aUV2 の第3成分。値を大きく離し、隣の樹皮との補間で枝の先まで木口の色が伸びるのを防ぐ（085-bark-joint.js と同じ値）
const CUT_FACE=-10;

function buildBranches(T, p, {barkStages=false}={}){
  const pos = [], nor = [], idx = [], swa = [], swb = [], uvs = [], uv2 = [], skI = [], skW = [];
  const barkGrade=barkStages ? [] : null, nodeGrade=barkStages && barkNodeGrades(T,p);   // 樹皮の古さ（085-bark-joint.js）
  const RG = T.rig || null;   // 風の骨（085-wind-bones.js）。骨の通る幹・主枝は頂点シェーダーでは揺らさない
  // 節ごとの断面の向きと樹皮UVの位置（子の枝の付け根で、親の樹皮の模様を続けるのに使う）
  let trunkGrid;
  const joins = [], limbAt = new Map();
  const loose = [], chainOf = new Array(T.n).fill(null);   // 一体の面に入らない枝と、節から枝への対応（053-seat-branches.js）
  const FRM = new Array(T.n), turned = new Map();   // turned：角を丸めてずれた節の、新しい中心
  const onTrunk = new Uint8Array(T.n); { let k = 0; while (k >= 0) { onTrunk[k] = 1; k = T.cont[k]; } }
  let FL0 = null;   // FL0：幹のルートフレア（根を伸ばす向きに使う）
  const maxR = T.rad[0];
  // スギは細い横枝が幹に何段も付く。全部を一体にすると付け根の広がりが重なって幹が太るので、
  // いちばん太い枝とほぼ同じ太さの数本だけを一体にし、残りは幹の面へ差し込む（053）。
  const slim=p.species==='スギ';
  let stout=0;
  if(slim) for(let q=0;q>=0;q=T.cont[q]) for(const c of T.kids[q]) if(c!==T.cont[q]) stout=Math.max(stout,T.rad[c]);
  const mainBranch=(q,c)=>slim ? T.rad[c]>=Math.max(.025,stout*.95) :
    RG?.isBoneChain(c) || T.rad[c]>=Math.max(.025,maxR*.16) || (T.rad[c]>=.04 && T.rad[c]>T.rad[q]*.25);
  const secondaryMin=Math.max(.025,maxR*.11);
  const {pineAge,pineRoom,load,supports,rootTuck,rootReach,rootTip,rootBuried,rootCreep}=rootBasis(T,p);
  const pineSupport=pineAge*pineRoom;
  // 3より上は緩やかに増やし、極端な断面の反転を避ける。
  const knob=p.knobby??1;
  const relief=knob<=3 ? knob : 3+0.45*(knob-3);
  const cherryAge=p.species==='サクラ' ? THREE.MathUtils.smoothstep(p.age,12,62) : 0;
  // 枝ごとの揺れ：sin(ωt+φ) の重ね合わせを A·sin(ωt) + B·cos(ωt) にまとめ、親の揺れを子へ受け継ぐ
  const SR = rng(p.seed * 13 + 7);
  T.swA = new Float32Array(T.n * 3); T.swB = new Float32Array(T.n * 3);
  const V = (i) => new THREE.Vector3(T.px[i], T.py[i], T.pz[i]);
  // 太い分かれ目（親の0.6倍以上の太さの子）を節ごとに数える。親の表面を、子の枝を包むように
  // 少しふくらませて（下の「包み込み」）、分かれ目の股をなめらかにする
  const forkKids = new Map();
  // 親の軸と子の向きのなす角の cos（親の前後の節から求める）。親に沿って立つ子（cos ≥ EMB_COS）だけを埋め込み・包み込みの対象にする
  const EMB_COS = 0.75;
  const axCos = (q, s) => { const nx = T.cont[q] >= 0 ? T.cont[q] : q, pv = T.par[q] >= 0 ? T.par[q] : q;
    const ax = new THREE.Vector3(T.px[nx] - T.px[pv], T.py[nx] - T.py[pv], T.pz[nx] - T.pz[pv]).normalize();
    return new THREE.Vector3(T.px[s] - T.px[q], T.py[s] - T.py[q], T.pz[s] - T.pz[q]).normalize().dot(ax); };
  for (let s = 1; s < T.n; s++) { const q = T.par[s]; if (q >= 0 && T.cont[q] !== s && T.rad[s] > 0.02 && T.rad[s] >= T.rad[q] * 0.6 && axCos(q, s) >= EMB_COS) { if (!forkKids.has(q)) forkKids.set(q, []); forkKids.get(q).push(s); } }
  for (let s = 0; s < T.n; s++) {
    const parent = T.par[s];
    if (parent >= 0 && T.cont[parent] === s) continue; // 親の続きは同じ鎖
    const pts = [], rs = [], nodeOf = new Map();
    // 角を丸めた所から出る細い枝は、ずれた親の中心から始める（元の節に残すと、親から離れて浮く）
    if (parent >= 0) { pts.push(T.rad[s] < 0.02 && turned.has(parent) ? turned.get(parent).clone() : V(parent)); rs.push(T.rad[s]); }
    let k = s;
    while (k >= 0) { const v = V(k); nodeOf.set(v, k); pts.push(v); rs.push(T.rad[k]); k = T.cont[k]; }
    if (pts.length < 2) continue;
    // 細かく刻むのは、はっきり現れた傷の周りだけ。跡が浅いうちは、もとの刻みで足りる
    const sites=T.wounds?.filter(w=>w.show>=.35 && pts.some(v=>nodeOf.get(v)===w.node));
    // 太い枝分かれのすぐ上で、親の太さが一気に落ちると「肩」の段ができる（ケヤキの約4mの分かれ目）。
    // 太さが減る速さを 1m あたり 0.2m までに抑え、分かれ目の上で親を少しずつ細くする（細い枝には効かない）
    for (let i = parent >= 0 ? 2 : 1; i < pts.length; i++) rs[i] = Math.max(rs[i], rs[i-1] - 0.2 * pts[i].distanceTo(pts[i-1]));
    // 先端を閉じる
    const last = pts[pts.length-1], dirEnd = last.clone().sub(pts[pts.length-2]).normalize();
    const wound=T.broken?.get(nodeOf.get(last));
    const dry=T.deadWood?.has(s);
    const fracture=wound || (dry && !T.kids[nodeOf.get(last)].length ? {year:T.deadWood.get(s)} : null);
    const wear=T.deadWear?.get(s);   // 枯れ枝の風化（0：枯れた直後、1：樹皮が落ちた銀灰色の木部）
    const endWear=wear??(wound ? THREE.MathUtils.smoothstep(p.age-wound.year,0,12) : 0);
    const cutRadius=rs[rs.length-1];
    pts.push(last.clone().addScaledVector(dirEnd, wound?.saw ? cutRadius*0.05 : fracture ? cutRadius*0.42 : p.seg * 0.35)); rs.push(0);
    // ルートフレア：樹種の強さ × 樹齢で育つ。根元を細かく刻み、地中へ少し埋めて地面との継ぎ目を隠す
    let FL = null;
    if (parent < 0) {
      const SP = SPECIES[p.species] || {}, R0 = rs[0];
      const F = flareStrength(p);
      if (F > 0.01) {
        const { rise } = rootLook(p, R0);
        const h = R0 * (2.2 + 2.0 * F) * (0.5 + 0.5 * rise);   // 張り出しが届く高さ（根張りが幹を上る高さで変わる）
        // 地中へ少し伸ばして地面との継ぎ目を隠す。根を表示するときは、幹は根へ枝分かれして終わる（下の FL.yF〜FL.yB で細って消える）。
        // そのための輪を下端（FL.yB）から根元まで細かく入れる
        const out = [], ro = [];
        const yB = pts[0].y - R0 * 0.6, yF = pts[0].y + R0 * 0.1;   // 細らせるのは地面より下だけ（地上で細らせると、根の間に棚のような面が出た）
        if (p.roots) { for (let j = 0; j < 6; j++) { out.push(pts[0].clone().setY(yB + (pts[0].y - yB) * j / 6)); ro.push(rs[0]); } }
        else { out.push(pts[0].clone().setY(pts[0].y - 0.3)); ro.push(rs[0]); }
        for (let i = 0; i < pts.length - 1; i++) {
          out.push(pts[i]); ro.push(rs[i]);
          if (pts[i].y < h * 1.2) {
            const n = Math.min(10, Math.ceil(pts[i].distanceTo(pts[i+1]) / (h / 7)));
            for (let k = 1; k < n; k++) { out.push(pts[i].clone().lerp(pts[i+1], k / n)); ro.push(rs[i] + (rs[i+1] - rs[i]) * k / n); }
          }
        }
        out.push(pts[pts.length-1]); ro.push(rs[rs.length-1]);
        pts.length = 0; pts.push(...out); rs.length = 0; rs.push(...ro);
        const FR = rng(p.seed * 31 + 5), nL = SP.lobes || 5, lob = [];
        for (let k = 0; k < nL; k++) lob.push({ a: (k + (FR() - 0.5) * 0.6) / nL * Math.PI * 2, m: 0.55 + FR() * 0.7, w: 3 + FR() * 5 });
        FL = { F, h, R0, lob, yB, yF, pineAge, pineRoom, supports, load, rootTuck, rootReach, rootTip, rootBuried, rootCreep }; FL0 = FL;
        // 根（055-roots.js）は幹のメッシュより先に育て、幹の根元が根の付け根を包み込むのに使う
        if (p.roots) { FL.roots = growRoots(T, p, FL); FL.ribs = FL.roots.filter(rt => rt.y0).map(rt => {
          const v = rt.pts[rt.flare && rt.handle ? rt.handle : Math.min(3,rt.pts.length-1)];
          return {flare:rt.flare,a:Math.atan2(v.z,v.x), strength:Math.min(1,rt.y0/(4*R0))*(.78+.44*rt.load)};
        });
        // 主枝の下の隆起を同じ側の主根へ徐々に寄せる。角度は短い側を補間。
        for(const limb of supports){
          let best=0;
          for(const rib of FL.ribs){
            const diff=rib.a-limb.angle;
            const score=Math.cos(diff)*rib.strength;
            if(score>best){
              best=score;
              limb.toRoot=Math.atan2(Math.sin(diff),Math.cos(diff));
            }
          }
        }
        FL.hasRoots = FL.roots.length > 0; }
      }
    }

    const A0 = [0,0,0], B0 = [0,0,0];
    if (parent >= 0) for (let c = 0; c < 3; c++) { A0[c] = T.swA[parent*3+c]; B0[c] = T.swB[parent*3+c]; }
    const flex = parent < 0 || (RG && RG.isBoneChain(s)) ? 0 : Math.pow(1 - Math.min(1, T.rad[s] / maxR), 2);
    const phi = (SR() - 0.5) * 1.2, ang = SR() * Math.PI * 2;
    const dv = [Math.cos(ang), (SR() - 0.5) * 0.5, Math.sin(ang)];
    const ca = Math.cos(phi), sa = Math.sin(phi);
    const PA = [], PB = [];
    let along = 0;
    // 幹の途中に残る枯れ枝は、樹皮から出た長さだけで揺れ幅を決める。幹の芯から数えると、太い幹では付け根ごと数cm滑って見える
    const buried = s >= (T.liveNodeCount ?? T.n) ? 1 : 0;
    for (let i = 0; i < pts.length; i++) {
      if (i > buried) along += pts[i].distanceTo(pts[i-1]);
      const w = flex * 0.05 * along;
      PA.push([A0[0] + w*ca*dv[0], A0[1] + w*ca*dv[1], A0[2] + w*ca*dv[2]]);
      PB.push([B0[0] + w*sa*dv[0], B0[1] + w*sa*dv[1], B0[2] + w*sa*dv[2]]);
    }
    { let kk = s, i = parent >= 0 ? 1 : 0;
      while (kk >= 0) { for (let c = 0; c < 3; c++) { T.swA[kk*3+c] = PA[i][c]; T.swB[kk*3+c] = PB[i][c]; } kk = T.cont[kk]; i++; } }

    // 枝の付け根。付け根の法線を親へなじませる（J）。
    // (1) 溶接：親の表面に沿わせる。主幹からの枝は1.2cm超、それ以外は1cm超で親が4角以上のとき（細い枝の断面は4角）。
    //     親と太さが近い枝（親の0.6倍以上）は溶接しない。表面に貼り付けると、幹の「肩」が帯のように見えるため。
    // (2) 埋め込み：溶接しない2cm超の枝のうち、親の軸から約40°以内に立つもの（分かれ目の主枝や、親に沿って立つ枝）は、親の中心の少し下から
    //     親の軸に沿って生やし、曲線で枝の向きへ曲げる（Y字の分かれ目になる）。
    // (3) それ以外（細い枝と、横や下へ開く太い枝）は、付け根を太らせて親へ沈める（模様は混ぜない）
    let W = null, collarRings = 0, J = null;
    if (parent >= 0) {
      const Rt = T.rad[parent], rb = T.rad[s], PF = FRM[parent];
      const nx = T.cont[parent] >= 0 ? T.cont[parent] : parent, pv = T.par[parent] >= 0 ? T.par[parent] : parent;
      const ax = V(nx).sub(V(pv)).normalize();
      const d = pts[1].clone().sub(pts[0]).normalize();
      const upC = d.dot(ax);
      const canW = PF && pts.length > 2 && rb < Rt * 0.6 && (onTrunk[parent] ? rb > 0.012 : rb > 0.01 && PF.seg >= 4);
      if (canW) {
        const dp = d.clone().addScaledVector(ax, -ax.dot(d)), A = dp.lengthSq();
        if (A > 0.08) {
          const Ri = Rt * Math.cos(Math.PI / PF.seg) * 0.985;   // 多角形の親の内接円の少し内側
          const rbase = Math.min(rb * 1.55, Ri * 0.8);
          // 桜では、親が節で折れている分だけ付け根を深く沈める。前後の節の平均の軸に沿わせるので、折れが大きいと付け根の輪が親の面の外へ出て枝が浮く
          const bent = p.species==='サクラ' && nx !== parent && pv !== parent ? V(parent).sub(V(pv)).angleTo(V(nx).sub(V(parent))) : 0;
          const L01 = pts[0].distanceTo(pts[1]);
          // 太い親は面をならすときに細くなって、付いた枝が浮くことがあるので、少し深く沈める。親の面からわずかに出るだけの折れた短枝は、もっと深くする
          const stub = p.species==='サクラ' ? (L01 < 2 * Rt ? .2 : .15 * THREE.MathUtils.smoothstep(Rt, .05, .1)) * Ri : 0;
          const sink = Math.min(Ri * .45, stub + 1.4 * rbase * Math.tan(Math.min(1.2, bent) / 2)), Re = Ri - sink;
          const t0 = Re / Math.sqrt(A);
          // 親の実際の太さは節の上下で変わる（分かれ目の上では急に細い）。付け根の輪は、その高さでの親の太さの円柱に沿わせる
          const kc = Math.cos(Math.PI / PF.seg) * 0.985, Rn = (FRM[nx] && nx !== parent ? FRM[nx].r : PF.r), Rp = (FRM[pv] && pv !== parent ? FRM[pv].r : PF.r);
          const Ln = Math.max(1e-3, V(nx).distanceTo(pts[0])), Lp = Math.max(1e-3, V(pv).distanceTo(pts[0]));
          const ReAt = h => -sink + kc * Math.min(Math.max(PF.r, Rt), h >= 0 ? PF.r + (Rn - PF.r) * Math.min(1, h / Ln) : PF.r + (Rp - PF.r) * Math.min(1, -h / Lp));
          W = { c: pts[0].clone(), ax, d, Re, ReAt, rbase, main: !!onTrunk[parent] };
          // 付け根の襟（ブランチカラー）：親の表面のすぐ外に、少し太い輪を2つ入れる
          const ins = [[t0 + rb * 0.45, 1.28], [t0 + rb * 1.5, 1.08]].filter(([t]) => t < L01 * 0.8);
          const nP = [pts[0]], nR = [rbase], nA = [PA[0]], nB = [PB[0]];
          for (const [t, m] of ins) {
            const u = t / L01;
            nP.push(pts[0].clone().addScaledVector(d, t)); nR.push(Math.min(rs[1] * m, Re * 0.9));
            nA.push(PA[0].map((v, c) => v + (PA[1][c] - v) * u)); nB.push(PB[0].map((v, c) => v + (PB[1][c] - v) * u));
          }
          pts.splice(0, 1, ...nP); rs.splice(0, 1, ...nR); PA.splice(0, 1, ...nA); PB.splice(0, 1, ...nB);
          // 枝の襟に加えた断面数を保持する。
          collarRings = 1 + ins.length;
          J = { PF, c: W.c, L0: 0, Lb: pts[0].distanceTo(pts[collarRings - 1]) + rb * 1.5 };
        }
      }
      if (!W && PF && rb > 0.02 && PF.seg >= 4 && pts.length > 2 && upC >= EMB_COS) {
        // 埋め込み：枝の外側の面が親の表面のすぐ内側に沿うように、親の軸から (0.97·Rt − r0) ずらし、
        // 親の節より back だけ下から親の軸と平行に出発する。2次ベジェ（制御点は節の高さ）で枝の1つ目の節へ曲げる。
        // 分かれ目の上で親が急に細くなっても、主枝が親の輪郭を受け継ぐので段（肩）にならない
        const back = Math.min(Rt * 0.9, pts[0].distanceTo(V(pv)) * 0.8);
        const r0 = Math.min(Rt * 0.92, rb * 1.08), nI = 4;
        const e = d.clone().addScaledVector(ax, -ax.dot(d));
        if (e.lengthSq() < 1e-6) e.copy(PF.N); e.normalize();
        const off = Math.max(0, Rt * 0.97 - r0);
        const c1 = pts[0].clone().addScaledVector(e, off), p2 = pts[1];
        // 出発点は、折れ曲がった親の中にも必ず収まるように、親の実際の軸へ寄せて細くする
        const p0 = pts[0].clone().lerp(V(pv), back / Math.max(1e-6, pts[0].distanceTo(V(pv)))).addScaledVector(e, off * .35);
        const rI = r0 * .72;
        const nP = [p0], nR = [rI], nA = [PA[0]], nB = [PB[0]];
        for (let k = 1; k < nI; k++) {
          const t = k / nI, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t;
          nP.push(new THREE.Vector3().addScaledVector(p0, a).addScaledVector(c1, b).addScaledVector(p2, c));
          nR.push(rI + (rs[1] - rI) * THREE.MathUtils.smoothstep(t, 0, .8));
          nA.push(PA[0].map((v, q) => v + (PA[1][q] - v) * t)); nB.push(PB[0].map((v, q) => v + (PB[1][q] - v) * t));
        }
        pts.splice(0, 1, ...nP); rs.splice(0, 1, ...nR); PA.splice(0, 1, ...nA); PB.splice(0, 1, ...nB);
        // 親の模様のまま節の高さまで保ち（親の中に隠れている間）、そこから親の太さの1.5倍＋枝の太さの間で枝の模様へ移す
        J = { PF, c: V(parent), L0: back, Lb: back + Rt * 1.5 + rb };
      }
      if (!W && !J) rs[0] = Math.min(Rt * 0.72, rb * 1.45);  // 親の中心から太めに出して、出口をなめらかに

    }
    // 太い幹と枝は、節の間を曲線（Catmull-Rom）で2〜3分割して、折れ線のカクつきをなくす
    if (rs[0] >= 0.08 && pts.length > 2) {
      const i0 = W ? collarRings - 1 : J ? 4 : 0;
      const nP = pts.slice(0, i0 + 1), nR = rs.slice(0, i0 + 1), nA = PA.slice(0, i0 + 1), nB = PB.slice(0, i0 + 1);
      const cr = (a, b, c, d, t) => { const t2 = t * t, t3 = t2 * t; return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3); };
      // 各節で前後の半径勾配を共有。太さが増減する境界では勾配をゼロにして
      // 補間後の切り詰めによる段差を避ける（単調3次エルミート補間）。
      const slope = new Float64Array(pts.length);
      for(let i=i0+1;i<pts.length-1;i++){
        const left=(rs[i]-rs[i-1])/Math.max(1e-6,pts[i].distanceTo(pts[i-1]));
        const right=(rs[i+1]-rs[i])/Math.max(1e-6,pts[i+1].distanceTo(pts[i]));
        if(left*right>0) slope[i]=2*left*right/(left+right);
      }
      for (let i = i0; i < pts.length - 1; i++) {
        const L = pts[i].distanceTo(pts[i + 1]), r = Math.max(rs[i], 0.01);
        let a = pts[Math.max(i0, i - 1)], d = pts[Math.min(pts.length - 1, i + 2)];
        const b = pts[i], c = pts[i + 1];
        // 曲がっている所（幹のカーブで曲げた所など）は、曲がりの角度に応じて細かく分ける（約2.3°ごと、最大8分割）
        const ang = (p0, p1, p2) => { const u = p1.clone().sub(p0), w = p2.clone().sub(p1); return u.lengthSq() > 1e-10 && w.lengthSq() > 1e-10 ? u.angleTo(w) : 0; };
        const bendA = Math.max(ang(a, b, c), ang(b, c, d));
        // 手で角ばらせた節（T.corner）では、その前後をまっすぐにして折る
        const sharp=[b,c].map(v=>T.corner?.get(nodeOf.get(v)) || 0);
        if(sharp[0]) a=a.clone().lerp(b.clone().multiplyScalar(2).sub(c),sharp[0]);
        if(sharp[1]) d=d.clone().lerp(c.clone().multiplyScalar(2).sub(b),sharp[1]);
        // 傷口の縁と内部に十分な断面を確保する。
        let rings=1;
        for(const w of sites||[]){
          const distance=b.distanceTo(V(w.node));
          // 傷の周囲は接合時にも細分割される。小さな傷で幹全周の輪が過密にならないようにする。
          const pitch=Math.max(.032,.4*w.size);
          if(distance<L+1.6*w.size) rings=Math.max(rings,Math.min(12,Math.ceil(L/pitch)));
        }
        const desired = Math.max(rings,forkKids.has(nodeOf.get(pts[i])) ? 4 : Math.min(3, Math.max(1, Math.round(L / (r * 3)))), Math.min(8, Math.ceil(bendA / 0.04)));
        // 松と桜の太い木部は角度だけで割らず、接合後の縦横の辺長を近づける。
        const spacingLimit=pineAge ? .064 : cherryAge ? .055*THREE.MathUtils.smoothstep(r,.045,.12) : 0;
        const n = spacingLimit ? Math.min(desired, Math.max(1, Math.round(L/spacingLimit))) : desired;
        for (let k = 1; k < n; k++) {
          const t = k / n;
          const point=new THREE.Vector3(cr(a.x, b.x, c.x, d.x, t), cr(a.y, b.y, c.y, d.y, t), cr(a.z, b.z, c.z, d.z, t));
          // サクラとマツは中心線だけ直線補間に寄せ、節の角と滑らかな太さを両立。
          if(p.species==='サクラ' || p.species==='マツ') point.lerp(b.clone().lerp(c,t),p.species==='サクラ' ? .48 : .45);
          nP.push(point);
          // 太さも曲線で補間し、節での折れ（肩）をなくす
          const ra=rs[i+1]-2*L*slope[i], rd=rs[i]+2*L*slope[i+1];
          nR.push(Math.min(Math.max(rs[i], rs[i + 1]), Math.max(Math.min(rs[i], rs[i + 1]), cr(ra, rs[i], rs[i + 1], rd, t))));
          nA.push(PA[i].map((v, q) => v + (PA[i + 1][q] - v) * t)); nB.push(PB[i].map((v, q) => v + (PB[i + 1][q] - v) * t));
        }
        nP.push(pts[i + 1]); nR.push(rs[i + 1]); nA.push(PA[i + 1]); nB.push(PB[i + 1]);
      }
      for (const [dst, src] of [[pts, nP], [rs, nR], [PA, nA], [PB, nB]]) { dst.length = 0; dst.push(...src); }
    }
    const main = onTrunk[parent] && mainBranch(parent,s);
    const joined = main || (limbAt.has(parent) && T.rad[s]>=secondaryMin);
    // 薄い股が節間いっぱいに広がらないよう、接合する枝の出口と親の両側に断面を足す。
    // 元の節を保持し、揺れと半径も同じ比率で補間する。
    if (parent < 0 || joined) {
      const spacing = pts.map((v,i)=>{
        const node=nodeOf.get(v);
        if(node!==undefined && slim && parent<0){   // 断面が粗いと付け根が何倍も縦に広がるので、枝の太さで刻む
          const c=T.kids[node].filter(c=>c!==T.cont[node] && mainBranch(node,c));
          return c.length ? .8*Math.min(...c.map(c=>T.rad[c])) : 0;
        }
        if(node===undefined || rs[i]>.12) return 0;
        const fork=(parent<0 || main) && T.kids[node].some(c=>c!==T.cont[node] &&
          (parent<0 ? mainBranch(node,c) : T.rad[c]>=secondaryMin));
        return fork ? rs[i] : 0;
      });
      if(joined && T.rad[s]<.08){
        for(let i=0;i<pts.length && pts[i].distanceToSquared(pts[0])<(3*T.rad[s])**2;i++) spacing[i]=T.rad[s];
      }
      for(let i=spacing.length-2;i>=0;i--){
        const r=spacing[i] && spacing[i+1] ? Math.min(spacing[i],spacing[i+1]) : spacing[i] || spacing[i+1];
        if(!r || !rs[i+1]) continue;
        const n=Math.min(16,Math.ceil(pts[i].distanceTo(pts[i+1])/(1.25*r)));
        let added=0;
        for(let k=n-1;k>0;k--){
          if((!spacing[i] || k>4) && (!spacing[i+1] || n-k>4)) continue;
          const t=k/n;
          pts.splice(i+1,0,pts[i].clone().lerp(pts[i+1+added],t));
          rs.splice(i+1,0,THREE.MathUtils.lerp(rs[i],rs[i+1+added],t));
          for(const a of [PA,PB]) a.splice(i+1,0,a[i].map((x,j)=>THREE.MathUtils.lerp(x,a[i+1+added][j],t)));
          added++;
        }
      }
    }
    // 軽量化(1)：細い小枝は区間を粗くする（節を1つおきに間引く。根元と先端は残す）
    const r0 = rs[0];
    if (!joined && !FL?.hasRoots && !W && !J && r0 < 0.03 && pts.length > 4) {
      // 急な角の節は残す。間引くと角が斜めに切り取られ、その節から出る枝や葉が宙に浮く
      const keep = pts.map((v, i) => i === 0 || i >= pts.length - 2 || i % 2 === 0 ||
        v.clone().sub(pts[i-1]).angleTo(pts[i+1].clone().sub(v)) > THIN_TURN ||
        // 別の枝が出る節は、間引いた後の直線から枝の太さの分も離れるなら残す
        (nodeOf.has(v) && T.kids[nodeOf.get(v)].length > 1 && new THREE.Line3(pts[i-1], pts[i+1]).closestPointToPoint(v, true, new THREE.Vector3()).distanceTo(v) > .8 * rs[i]));
      for (const arr of [pts, rs, PA, PB]) { const f = arr.filter((_, i) => keep[i]); arr.length = 0; arr.push(...f); }
    }
    // 親の軸に埋め込んだ枝（J）は、曲線が終わる最初の節から丸める。ここを残すと、二股のすぐ先の折れで枝が帯のように潰れる
    const turns = FL ? null : roundThinTurns(pts, rs, PA, PB, nodeOf, J && !W ? Math.max(1, pts.findIndex(v => nodeOf.has(v))) : Math.max(1, collarRings), W ? J.Lb : 0);
    // 付け根の筒の口を丸く閉じる。親が細い所や曲がった所では、開いた口が親の外から見えるため
    let dome = 0;
    if (parent >= 0 && !W && !joined && rs[0] >= 0.012 && pts.length > 2) {
      const back = pts[0].clone().sub(pts[1]).normalize(), r = rs[0], end = pts[0].clone();
      for (const [t, m] of [[.45, .84], [.8, .45], [.9, .02]]) {
        pts.unshift(end.clone().addScaledVector(back, t * r)); rs.unshift(r * m); PA.unshift(PA[0]); PB.unshift(PB[0]); dome++;
      }
    }
    if (turns) for (const v of turns.keys()) if (nodeOf.has(v)) turned.set(nodeOf.get(v), v);
    // 軽量化(2)：断面の角数を太さで変える。細い枝は3〜4角形、太い枝ほど滑らかに
    // 断面の角数は太さで決める（辺の長さが約8cmになるように）。上限は「断面の分割数」の2倍
    // 凸凹（こぶ・幹の筋）の強い太枝は辺を約4.5cmまで細かくし、上限も4倍まで上げる。粗い多角形の1〜2頂点にこぶが乗ると、
    // 枝に沿った縦の稜線（折り目）に見える
    const fineSeg = THREE.MathUtils.smoothstep((SPECIES[p.species]?.knob ?? 1) * relief, 1, 2.5) * THREE.MathUtils.smoothstep(r0, 0.08, 0.16);
    const segThick = Math.min(Math.round(p.radial * (2 + 2 * fineSeg)), Math.max(5, Math.round(2 * Math.PI * r0 / (0.08 - 0.035 * fineSeg))));
    const baseSegments = FL ? Math.max(p.rootSurface==='ground' ? 5*(FL.ribs?.length??0) : 0,T.growth || cherryAge || pineAge ? 40 : 24, p.radial * 3) : W ? (W.main ? Math.max(8, segThick) : r0 >= 0.03 ? Math.max(6, segThick) : r0 >= .02 ? 5 : 4) : J ? (r0 >= 0.04 ? Math.max(6, segThick) : r0 >= .02 ? 6 : 4) : r0 < 0.02 ? 3 : r0 < .03 ? 5 : r0 < 0.06 ? 6 : segThick;
    // 一体の面に入る枝は、四角い断面のまま接合部をならすと平たくつぶれる
    const seg=joined && !FL && !sites?.length ? Math.max(8, baseSegments) : sites?.length ? Math.max(baseSegments,FL?(cherryAge?40:48):28) : baseSegments;
    // 幹と太い枝の凸凹：実際の幹は同じ太さの円柱ではなく、ふくらみやくびれ、断面のゆがみ（楕円や稜）がある。
    // (1) 長さ方向のふくらみとくびれ（太さに比例した波長の2つのノイズ）
    // (2) 断面のゆがみ（楕円と三角の成分。向きが長さ方向にゆっくり回る）
    // 量は樹種の knob ×「幹の凸凹」。太さ2cm未満の枝には付けず、8cmで最大にする。親の表面が凹むと、溶接した子の付け根が
    // 浮いて見えるので、凹む側は小さく（−2%まで）、ふくらむ側を大きくする。付け根の輪（溶接・埋め込み）には付けない
    const KNb = (SPECIES[p.species]?.knob ?? 1) * relief * THREE.MathUtils.smoothstep(r0, 0.02, 0.08);
    const KN = KNb > 0.01 ? { a: KNb, sd: (p.seed * 977 + s * 131 + speciesHash(p.species) * 61) % 100003, lam: Math.min(3, Math.max(0.6, r0 * 9)), al: 0, rings: new Set() } : null;
    const base = pos.length / 3, S1 = seg + 1;
    // 細枝は各断面の周長に合わせる。主枝は接合時に実測する。
    const tileL = BARK2.tile(BARK2_OF[p.species]), nU = Math.max(1, Math.round(2 * Math.PI * r0 / tileL));
    const perimeterScale=2*seg*Math.sin(Math.PI/seg)/tileL;
    // 埋め込み・溶接の枝は、長さ方向の模様の位置を親の節にそろえて始める
    let WR = null; const wrRings = new Set();
    let N = null, vlen = J && Math.abs(J.PF.tile - tileL) < 1e-6 ? J.PF.v : 0, aJ = 0, skH = 1;
    const prevT = new THREE.Vector3(), q = new THREE.Quaternion(), tan = new THREE.Vector3(), B = new THREE.Vector3();
    // 太い枝の急な曲がりでは、断面の向きを前後の太さ1.5倍ぶんの範囲でならす。節の前後だけで断面を回すと、
    // 曲がりの内側で隣の輪が追い越して面が裏返り、溝のように見える。断面が斜めになるぶん、曲がりの面内で
    // 断面を伸ばして元の太さを保つ（斜めに切った円柱の断面と同じ楕円）
    // 手で折った口（042 の cutBranches）：折れ面の途中にも輪を足し、斜めに裂けた木部とささくれを作る
    const snapped=!!wound?.cut && !wound.saw, faceAt=pts.length-2, torn=snapped ? rng(Math.round(1e4*(last.x+31*last.y+977*last.z))+s) : null;
    const tear=[];
    if(snapped){
      for(const [k,size] of [[1,.7],[2,.36]]){
        pts.splice(pts.length-1,0,last.clone().addScaledVector(dirEnd,.1*k*cutRadius)); rs.splice(rs.length-1,0,size*cutRadius);
        for(const a of [PA,PB]) a.splice(a.length-1,0,a[a.length-1]);
      }
      const lean=torn()*2*Math.PI, skew=.35+.5*torn();
      for(const [k,size,spike,lift] of [[0,1,.55,0],[1,.7,1.5,.1],[2,.36,1.1,.15]])
        tear[k]=Array.from({length:seg},(_,j)=>lift+skew*size*Math.cos(2*Math.PI*j/seg-lean)+spike*torn()**2.5);
    }
    const arc = [0];
    for (let i = 1; i < pts.length; i++) arc.push(arc[i-1] + pts[i].distanceTo(pts[i-1]));
    const arcAt = (u, k) => { // k：探し始める節（u を含む区間の近く）
      k = Math.max(1, k); while (k > 1 && arc[k-1] > u) k--; while (k < arc.length - 1 && arc[k] < u) k++;
      const L = arc[k] - arc[k-1];
      return pts[k-1].clone().lerp(pts[k], L > 1e-9 ? Math.min(1, Math.max(0, (u - arc[k-1]) / L)) : 0);
    };
    const bendS0 = J ? J.Lb : 0, bendS1 = arc[Math.max(0, pts.length - 2)], tc = new THREE.Vector3(), mU = new THREE.Vector3();
    // 幹の、輪ごとの根元からの隔たり
    const ground=FL ? arc[Math.max(0,pts.findIndex(v=>v.y>=0))] : 0, rise=pts.map((v,i)=>s ? v.y : riseOf(v.y,arc[i]-ground));
    let girth = Infinity;   // ケヤキの幹：1つ下の断面の広さ（円に直した半径）
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i-1)], b = pts[Math.min(pts.length-1, i+1)];
      tan.subVectors(b, a).normalize();
      let mK = 0;
      if (i > 0 && i < pts.length - 2 && rs[i] >= 0.04 && arc[i] > bendS0) {
        const h = Math.min(1.5 * rs[i], arc[i] - bendS0, bendS1 - arc[i]);
        if (h > Math.min(arc[i] - arc[i-1], arc[i+1] - arc[i])) {
          tc.copy(tan);
          tan.subVectors(arcAt(arc[i] + h, i + 1), arcAt(arc[i] - h, i)).normalize();
          const cs = Math.max(0.6, tan.dot(tc));
          mU.copy(tc).addScaledVector(tan, -tan.dot(tc));
          if (mU.lengthSq() > 1e-8) { mU.normalize(); mK = 1 / cs - 1; }
        }
      }
      const turn = turns?.get(pts[i]);
      if (turn) { tan.copy(turn); mK = 0; }   // 丸めた角は円弧の接線に垂直な断面にする
      // 太い下幹は節の前後にわたって断面を回す。折れの内側で隣の輪が
      // 追い越すと、根と幹の境に横向きの折り返しができる。
      if(s===0 && FL?.hasRoots && p.rootSurface==='ground' && rise[i]<6*maxR && tan.y>0){
        let lo=i,hi=i;
        while(lo>0 && pts[i].distanceTo(pts[lo])<1.45*maxR) lo--;
        while(hi+1<pts.length && pts[i].distanceTo(pts[hi])<1.45*maxR) hi++;
        const axis=pts[hi].clone().sub(pts[lo]).normalize();
        if(axis.y>0){
          const h=rise[i]/maxR;
          const tilt=THREE.MathUtils.smoothstep(h,.5,5.4);
          axis.set(axis.x*tilt,axis.y,axis.z*tilt).normalize();
          // 寝た幹の断面まで水平に近づけると、幹が板のようにつぶれる。根元から離れたら、幹の向きに従わせる
          const lying=THREE.MathUtils.smoothstep(h,1,3)*(1-THREE.MathUtils.smoothstep(tan.y,.35,.7));
          tan.lerp(axis,(1-THREE.MathUtils.smoothstep(h,4,6))*(1-lying)).normalize();
          mK=0;
        }
      }
      if (!N) { N = Math.abs(tan.y) < 0.9 ? new THREE.Vector3(0,1,0).cross(tan).normalize() : new THREE.Vector3(1,0,0).cross(tan).normalize(); }
      else { q.setFromUnitVectors(prevT, tan); N.applyQuaternion(q).normalize(); }
      prevT.copy(tan);
      B.crossVectors(tan, N);
      if (i) { const dl = pts[i].distanceTo(pts[i-1]); vlen += dl; aJ += dl; if (KN) KN.al += dl; }
      { const nd = nodeOf.get(pts[i]); if (nd !== undefined) FRM[nd] = { N: N.clone(), B: B.clone(), T: tan.clone(), v: vlen, tile: tileL, nU, seg, r: rs[i] }; }
      // 付け根の法線を親になじませる重み。
      // 包み込み：太い分かれ目の節から上 Lf の間は、親の表面を子の枝の断面の外形まで（親の節の太さを上限に）ふくらませる
      { const nd = nodeOf.get(pts[i]); if (nd !== undefined && forkKids.has(nd)) {
          const c = pts[i].clone(), ax = tan.clone(), Rn = rs[i], kids = [];
          for (const ks of forkKids.get(nd)) {
            const rb = T.rad[ks], p2 = V(ks), d = p2.clone().sub(c).normalize();
            const e = d.clone().addScaledVector(ax, -ax.dot(d)); if (e.lengthSq() < 1e-6) e.copy(N); e.normalize();
            const r0 = Math.min(Rn * 0.92, rb * 1.08), q0 = c.clone().addScaledVector(e, Math.max(0, Rn * 0.97 - r0));
            kids.push({ q0, p2, d, h2: Math.max(1e-3, p2.clone().sub(c).dot(ax)), r0, rb });
          }
          WR = { c, ax, Rn, kids, Lf: Rn * 1.6 };
        } }
      const wrH = WR ? pts[i].clone().sub(WR.c).dot(WR.ax) : -1, wrF = WR && wrH > 0 && wrH < WR.Lf ? 1 - THREE.MathUtils.smoothstep(wrH, 0, WR.Lf) : 0;
      if (wrF > 0) { wrRings.add(i - 1); wrRings.add(i); wrRings.add(i + 1); }
      const wrK = wrF > 0 ? WR.kids.map(k => { // その高さでの子の中心（親の軸からのずれ）と太さ
        const t = wrH / k.h2, ctr = t <= 1 ? k.q0.clone().lerp(k.p2, t) : k.p2.clone().addScaledVector(k.d, (wrH - k.h2) / Math.max(0.2, k.d.dot(WR.ax)));
        const o = ctr.sub(pts[i]); o.addScaledVector(tan, -tan.dot(o));
        return { o, r: t <= 1 ? k.r0 + (k.rb - k.r0) * t : k.rb };
      }) : null;
      const jw = J ? 1 - THREE.MathUtils.smoothstep(aJ, J.L0, J.Lb) : 0, jOn = J && (i === 0 || aJ - pts[i].distanceTo(pts[i-1]) < J.Lb);
      const sk = RG ? RG.ringSkin(s, pts[i].x, pts[i].y, pts[i].z, skH) : [0, 0, 0, 1]; skH = sk[3];
      // 凸凹の量（付け根の輪・親の模様を混ぜる輪・分かれ目の包み込み・先端の閉じ口には付けない）
      let kn = null;
      if (KN && !(W && i < collarRings) && !(J && jw > 0.05) && !wrF && i < pts.length - 1 && rs[i] > 0) {
        const fade = Math.min(1, KN.al / (rs[0] * 2 + 0.05)) * Math.min(1, (pts.length - 2 - i) / 3 + 0.34);   // 付け根と先端の近くでは弱める
        const u = KN.al / KN.lam, a = KN.a * fade;
        const sw = 0.6 * vnoise1(KN.sd, u) + 0.4 * vnoise1(KN.sd + 7, u * 2.7);    // ふくらみとくびれ
        kn = { off: 0.025 * a, m: 0.08 * a * sw, e2: 0.06 * a * (0.6 + 0.4 * vnoise1(KN.sd + 3, u * 0.7)), p2: Math.PI * vnoise1(KN.sd + 11, u * 0.5),
          e3: 0.045 * a * vnoise1(KN.sd + 5, u * 1.3), p3: Math.PI * vnoise1(KN.sd + 13, u * 0.6) };
        // 古いサクラの幹の筋と、枝の痕に似た局所的なふくらみ。
        if(cherryAge && (s===0 || T.rad[s]>.05)){
          kn.age=cherryAge*fade*THREE.MathUtils.smoothstep(rs[i],0.03,s===0?0.23:0.13)*KNb/(1+0.37*Math.max(0,KNb-1.4));
          // 太い木部にゆったりした肥大とくびれを重ね、分岐の接合面では弱める。
          // 間隔は枝の太さに合わせる（太さの約9倍ごと）。同じ間隔の波にせず、周期の違う2つを重ねる。
          const beat=s===0 ? 3.6 : .7/Math.max(.05,KN.base||rs[i]), t=KN.al*beat;
          const swell=s===0 ? Math.sin(t+KN.sd+.55*Math.sin(KN.al*1.8)) : .62*Math.sin(t+KN.sd)+.38*Math.sin(1.73*t+2*KN.sd);
          kn.girth=(s===0 ? (swell>0 ? .07 : .10) : (swell>0 ? .06 : .09)*THREE.MathUtils.smoothstep(KN.al,2*rs[0],9*rs[0]))*Math.min(1,kn.age)*swell;
          kn.angle=KN.sd+KN.al*1.45;
          kn.scar=Math.pow(Math.max(0,Math.cos(KN.al*5.4+KN.sd)),5);
        }
        KN.rings.add(i); if (!KN.base) KN.base = rs[i];   // 根元側の太さ。凸凹でこれより太くはしない（「幹の凸凹」を上げても、上が根元より太くならないように）
      }
      // 枝の下に偏った肥大を残し、縦の稜線を緩くねじる。地際は根の形状に委ねる。
      const ageWood=s===0 && pineAge ? pineAge*(Math.min(1.5,knob)+0.13*Math.max(0,knob-3))*
        THREE.MathUtils.smoothstep(pts[i].y,0.16,0.85)*THREE.MathUtils.smoothstep(rs[i]/maxR,0.22,0.78) : 0;
      const twist=p.seed*1.73+0.59*aJ+0.28*Math.sin(aJ*1.68);
      // 主幹の弧長で先細りを連続させ、元の枝別の支持径・末端径を保つ。
      const stemScale=s===0 && pineAge ? pineStemScale(Math.max(0,aJ+(FL?.yB??0)),
        arc[pts.length-2]+(FL?.yB??0),rs[i]/maxR,pineAge,pineRoom) : 1;
      const moment=s===0 && load && rs[i]>.16*maxR ? load.at(Math.max(0,aJ+(FL?.yB??0))) : null;
      const profile=s===0 && T.growth && rs[i]>0.12*maxR
        ? T.growth.section(aJ-(FL ? -FL.yB : 0)) : null;
      for (let j = 0; j <= seg; j++) {
        const th = j / seg * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th);
        const nx = N.x*c + B.x*sn, ny = N.y*c + B.y*sn, nz = N.z*c + B.z*sn;
        let rr = rs[i];
        if (FL) {
          const y = Math.max(0, rise[i]), e = Math.exp(-y / (FL.h * 0.42)), e2 = Math.exp(-y / (FL.h * 0.45));
          let L = 0;
          for (const o of FL.lob) { const cth = Math.cos(th - o.a); if (cth > 0) L += o.m * Math.pow(cth, o.w); }
          // 根を表示するときは、張り出し（簡易的な根の表現）は付けず、根元をなめらかに少し太らせるだけにする。
          // 根（055-roots.js）が張り出しの代わりになる。両方付けると根と張り出しが重なって見えた（ユーザーの指摘）
          rr = p.roots ? rr * (1 + 0.3 * FL.F * e2) : rr * (1 + 0.3 * FL.F * e2) + FL.R0 * FL.F * (2.4 * L - 0.4) * e;
          // 地下の幹を細くする。主根と幹の間の曲面は接合部の細分割で作る。
          if (p.roots && FL.hasRoots) rr *= Math.sqrt(THREE.MathUtils.smoothstep(pts[i].y, FL.yB, FL.yF));   // 根が1本も無いときは細らせない
          if (FL.hasRoots) rr *= 1 + 0.08*e;
          // 主根の稜線を幹の上へ細く延ばす。根ごとに高さを変える。
          if (FL.ribs && p.rootSurface!=='ground' && y < FL.R0*7) {
            const angle = Math.atan2(nz,nx), t=y/FL.R0;
            let ridge=0;
            for(const rib of FL.ribs) {
              const c=Math.max(0,Math.cos(angle-rib.a+0.06*Math.sin(t+rib.a)));
              const f=rib.flare;
              const fade=f ? f.weight*(1-THREE.MathUtils.smoothstep(t,.25*f.height,f.height)) : 1;
              ridge=Math.max(ridge,rib.strength*fade*Math.pow(c,14/(f?.width??1)));
            }
            rr += FL.R0*0.32*ridge*FL.F*Math.exp(-t*0.36)*THREE.MathUtils.smoothstep(t,0,0.7);
          }
          if (!p.roots) rr = Math.max(rs[i] * 0.85, rr);
        }
        if (kn) { // 上下の制限はなめらかにかける（角があると、枝に沿った縦の折り目になる）
          rr*=1+(kn.girth??0); const v = kn.m + kn.e2 * Math.cos(2 * (th - kn.p2)) + kn.e3 * Math.cos(3 * (th - kn.p3));
          const smax = (a, b, k) => 0.5 * (a + b + Math.hypot(a - b, k)), smin = (a, b, k) => 0.5 * (a + b - Math.hypot(a - b, k));
          const cap = Math.max(rr, KN.base * 0.97);
          rr = smin(rr * (1 + smin(0.2, smax(-0.03, v + kn.off, 0.04), 0.06)), cap, 0.04 * cap); }
        if(kn?.age){
          const side=Math.max(0,Math.cos(th-kn.angle));
          // 主枝には、枝に沿ってゆるくねじれる筋と、重みを支える下側の張りを付ける。
          const cord=s===0 ? 0 : .05*Math.cos(2*(th-kn.angle*.21))+.034*Math.cos(5*th-kn.angle*.9)+.085*Math.max(0,-ny)**2*Math.exp(-KN.al/(9*KN.base));
          rr*=1+kn.age*(0.036*Math.cos(3*(th-kn.angle*0.38))+cord+0.135*kn.scar*side**6);
        }
        if(ageWood || (s===0 && !pineAge && pts[i].y>0)){
          const angle=Math.atan2(nz,nx);
          let support=0;
          for(const limb of supports){
            const d=(limb.y-rise[i])/maxR;
            if(!pineAge){
              // 枝下の張り出しを主根の稜へつなぐ。付け根を過ぎたら急に切らず股まで減衰。
              if(d< -1.4 || d>7) continue;
              const toward=THREE.MathUtils.smoothstep(d,0,6)*(limb.toRoot||0);
              const side=Math.max(0,Math.cos(angle-limb.angle-toward));
              const strength=THREE.MathUtils.smoothstep(limb.weight,.45,1);
              const band=THREE.MathUtils.smoothstep(d,-1.4,.7)*(1-THREE.MathUtils.smoothstep(d,.7,7));
              support=Math.max(support,strength*band*side**3);
              continue;
            }
            if(d<0) continue;
            if(limb.toRoot!=null && limb.y<maxR*11){
              const u=THREE.MathUtils.smoothstep(rise[i],0,limb.y);
              const dir=limb.angle+(1-u)*limb.toRoot;
              const rib=Math.max(0,Math.cos(angle-dir))**9;
              support=Math.max(support,limb.weight*rib*(.83*(1-.72*u)+.49*pineSupport*(1-u*u)));
            }
            if(d>5) continue;
            const alignment=Math.max(0,Math.cos(angle-limb.angle+0.13*d));
            support=Math.max(support,limb.weight*alignment**4*Math.sin(Math.PI*d/5)**2);
          }
          const ridge=0.065*Math.cos(2*(angle-twist))+0.041*Math.cos(3*angle-twist)
            +0.034*Math.cos(5*angle-2*twist);
          if(!pineAge) rr+=.42*support*rs[i]*THREE.MathUtils.smoothstep(rise[i],0,2*maxR);
          rr*=1+ageWood*(ridge+0.21*support+0.13*Math.exp(-pts[i].y*0.72));
        }
        // 接合部の共有頂点を保ち、主枝の下側へ稜線を引き継ぐ。
        if(pineAge && kn && s!==0 && T.order[s]===1){
          const start=J ? J.Lb : r0;
          const flare=THREE.MathUtils.smoothstep(aJ,start,start+1.4*r0)
            *Math.exp(-aJ/(10*r0))*THREE.MathUtils.smoothstep(rs[i],0.045,0.15);
          rr*=1+(.18+.08*pineSupport)*pineAge*flare*Math.max(0,-ny)**3*Math.min(1,knob)*(1+0.1*Math.max(0,knob-3));
        }
        if(profile) rr*=profile(nx,nz);
        if(moment){
          const side=Math.max(0,nx*moment.x+nz*moment.z);
          rr*=1+.16*side*THREE.MathUtils.smoothstep(rs[i]/maxR,.16,.45);
        }
        rr*=stemScale;
        if (wrK) { let sp = 0; for (const k of wrK) sp = Math.max(sp, k.o.x * nx + k.o.y * ny + k.o.z * nz + k.r); rr += Math.max(0, Math.min(WR.Rn, sp) - rr) * wrF; }
        let px = pts[i].x + nx*rr, py = pts[i].y + ny*rr, pz = pts[i].z + nz*rr, qx = nx, qy = ny, qz = nz;
        if (mK) { // 斜めの断面を曲がりの面内で伸ばし、法線は元の軸（tc）に垂直にする
          const du = (nx*mU.x + ny*mU.y + nz*mU.z) * mK * rr;
          px += mU.x*du; py += mU.y*du; pz += mU.z*du;
          const dt = nx*tc.x + ny*tc.y + nz*tc.z, ql = Math.hypot(nx - dt*tc.x, ny - dt*tc.y, nz - dt*tc.z) || 1;
          qx = (nx - dt*tc.x) / ql; qy = (ny - dt*tc.y) / ql; qz = (nz - dt*tc.z) / ql;
        }
        if (W && i < collarRings) {
          if (i === 0) { // 幹の円柱と、枝の母線の交点に置く（付け根の輪が幹の表面に沿う）
            const o = new THREE.Vector3(px, py, pz), w = o.clone().sub(W.c); w.addScaledVector(W.ax, -W.ax.dot(w));
            const dp = W.d.clone().addScaledVector(W.ax, -W.ax.dot(W.d));
            const a = dp.lengthSq(), b = 2 * w.dot(dp), h0 = o.clone().sub(W.c).dot(W.ax), hd = W.d.dot(W.ax);
            let t = 0, Re = W.Re;
            for (let it = 0; it < 3; it++) { // 交点の高さでの親の太さを使って解き直す
              const c = w.lengthSq() - Re * Re, D = b * b - 4 * a * c;
              t = D > 0 ? (-b + Math.sqrt(D)) / (2 * a) : 0;
              Re = W.ReAt(h0 + hd * t);
            }
            o.addScaledVector(W.d, t); px = o.x; py = o.y; pz = o.z;
          }
          // 法線を幹の法線へ寄せ、陰影の段差を消す
          const tn = new THREE.Vector3(px, py, pz).sub(W.c); tn.addScaledVector(W.ax, -W.ax.dot(tn)).normalize();
          const k = i === 0 ? 0.8 : i === 1 ? 0.3 : 0.1;
          const m = new THREE.Vector3(nx, ny, nz).multiplyScalar(1 - k).addScaledVector(tn, k).normalize();
          qx = m.x; qy = m.y; qz = m.z;
        }
        // 折れ口は短く、幹の軸方向にささくれを残す。のこぎりで切った口は平らにする
        const endFace=fracture && i>=faceAt;
        if(snapped && endFace && i<pts.length-1){
          const long=cutRadius*tear[i-faceAt][j%seg];
          px+=dirEnd.x*long; py+=dirEnd.y*long; pz+=dirEnd.z*long;
        } else if(endFace && i===pts.length-2){
          const splinter=(wound?.saw ? .06 : 1)*cutRadius*(0.18*Math.cos(th*3)+0.23*Math.cos(th));
          px+=dirEnd.x*splinter; py+=dirEnd.y*splinter; pz+=dirEnd.z*splinter;
        }
        if(endFace && i===pts.length-1){
          qx=dirEnd.x; qy=dirEnd.y; qz=dirEnd.z;
        }
        pos.push(px, py, pz);
        nor.push(qx, qy, qz);
        swa.push(...PA[i]); swb.push(...PB[i]);
        uvs.push(nU*0.5+(j/seg-0.5)*perimeterScale*rs[i], vlen / tileL);
        if(snapped && endFace) uv2.push(endWear,0,-9);   // 裂けた木部。縁より下の樹皮へ、1区間でなじむ
        else if(endFace){
          // 木口のローカル座標。負の第3成分で通常の樹皮から区別し、CUT_FACE から下へ離れるほど風化を表す。
          const rim=i===pts.length-2 ? 1 : 0;
          uv2.push(rim*c,rim*sn,CUT_FACE-endWear);
        } else if (jOn) { // 埋め込み部の法線を整える
          const F = J.PF, wx = px - J.c.x, wy = py - J.c.y, wz = pz - J.c.z;
          const h = wx * F.T.x + wy * F.T.y + wz * F.T.z;
          const rx = wx - F.T.x * h, ry = wy - F.T.y * h, rz = wz - F.T.z * h;
          uv2.push(0,0,0);
          if (!W && jw > 0) { // 埋め込みの枝：付け根の法線を親の表面の向き（親の軸からの放射方向）へ寄せ、親との境目の陰影の差をなくす
            const rl = Math.hypot(rx, ry, rz) || 1, kq = 0.6 * jw, o = nor.length - 3;
            const mx = nor[o] * (1 - kq) + rx / rl * kq, my = nor[o+1] * (1 - kq) + ry / rl * kq, mz = nor[o+2] * (1 - kq) + rz / rl * kq, ml = Math.hypot(mx, my, mz) || 1;
            nor[o] = mx / ml; nor[o+1] = my / ml; nor[o+2] = mz / ml;
          }
        } else if(wear!==undefined) uv2.push(i<2 ? 0 : 9,wear,0);
        else uv2.push(0, 0, 0);
        skI.push(sk[0], sk[1], 0, 0); skW.push(1 - sk[2], sk[2], 0, 0);
      }
      // 主枝を支える稜・枝下の張り・荷重の偏りは、どれも分かれ目の下で太る側へ働く。重なると幹の中腹が
      // 根元より太く見えるので、ケヤキは断面の形だけを残し、広さは根元から上へ必ず細くする。
      if(s===0 && p.species==='ケヤキ' && rs[i]>.12*maxR && pts[i].y>0){
        const o=(base+i*S1)*3, size=Math.sqrt(ringArea(pos,o,seg,pts[i])/Math.PI);
        const limit=girth*Math.exp(-.016*(i ? arc[i]-arc[i-1] : 0)/maxR);
        if(size>limit){
          const k=limit/size;
          for(let v=o;v<pos.length;v+=3){
            pos[v]=pts[i].x+(pos[v]-pts[i].x)*k;
            pos[v+1]=pts[i].y+(pos[v+1]-pts[i].y)*k;
            pos[v+2]=pts[i].z+(pos[v+2]-pts[i].z)*k;
          }
        }
        girth=Math.min(size,limit);
      }
    }
    if (FL || wrRings.size || (KN && KN.rings.size) || snapped) { // 断面が丸くないので、法線を隣の頂点から求め直す（ルートフレア、分かれ目の包み込み、凸凹）
      const P3 = (i, j) => { const o = (base + i*S1 + j) * 3; return new THREE.Vector3(pos[o], pos[o+1], pos[o+2]); };
      const nr = pts.length;
      for (let i = 0; i < nr; i++) if (FL || wrRings.has(i) || (KN && KN.rings.has(i)) || (snapped && i>=faceAt)) for (let j = 0; j <= seg; j++) {
        const jp = j === seg ? 1 : j + 1, jm = j === 0 ? seg - 1 : j - 1;
        const dT = P3(i, jp).sub(P3(i, jm)), dV = P3(Math.min(nr-1, i+1), j).sub(P3(Math.max(0, i-1), j));
        const n = dT.cross(dV).normalize(); // j が増える向き×上向き＝外向き（巻き順と合わせて確認）
        if (n.lengthSq() < .5) continue;   // 先端の1点に集まる輪は、隣から求まらないので元の向きのままにする
        const radial = P3(i, j).sub(pts[i]);
        if(n.dot(snapped && i>faceAt ? dirEnd : radial)<0) n.negate();   // 折れ面は枝の先の側が表
        const o = (base + i*S1 + j) * 3; nor[o] = n.x; nor[o+1] = n.y; nor[o+2] = n.z;
      }
    }
    const barkAges=((pineAge && pineRoom) || p.species==='サクラ') && p.barkRelief!==0 && (s===0 || joined)
      ? barkRingAges(pts,arc,nodeOf,T.young,T.young?.[s]??p.age) : null;
    // 形状の凹凸設定とは独立に、形成時からの年数と現在の半径を接合へ渡す。
    if(barkGrade){
      const grades=barkRingAges(pts,arc,nodeOf,nodeGrade,nodeGrade[s ? T.par[s] : 0]);
      for(let i=0;i<pts.length;i++){
        for(let j=0;j<S1;j++) barkGrade.push(grades[i]);
      }
    }
    // 幹・主枝の面は根を育てた後、一体で組み立てる。
    if (s === 0) {
      trunkGrid = {pts, rs, rise, seg, base, barkAges, pineSupport, pineMaturity:pineAge*pineRoom, wrap:nU, tile:tileL, barkName:BARK2_OF[p.species], barkStrength:(p.barkRelief??1)*THREE.MathUtils.smoothstep(p.age,4,38), buried:!!FL?.hasRoots};
      if(p.species==='サクラ' && p.age>26 && barkAges && p.barkRelief!==0)
        trunkGrid.peel={seed:p.seed,age:p.age};
      if(p.species==='ケヤキ') trunkGrid.slim=true;   // 分かれ目の下を太らせず、扇の柄のようにすぼめる（052 の slimStem）
      if(p.species==='サクラ') trunkGrid.cherryHeight=BARK2.materialName('sakura',p.age);
      if(FL?.hasRoots && p.rootSurface==='ground'){
        const maturity=THREE.MathUtils.smoothstep(p.age,4,45);
        if(cherryAge) trunkGrid.cherryShoulder=trunkGrid.flute=maturity*cherryAge;
        // ケヤキは根の背を浅い筋として幹へ延ばす。谷は桜より浅く、なめらかにする。
        if(p.species==='ケヤキ') trunkGrid.flute=.62*THREE.MathUtils.smoothstep(p.age,16,60);
        // スギは裾が大きく広がり、根の背が細い筋になって幹へ上がる。
        if(p.species==='スギ'){
          trunkGrid.cedarFoot=THREE.MathUtils.smoothstep(p.age,12,55);
          trunkGrid.flute=trunkGrid.cedarFoot;
        }
        formRootCollar(trunkGrid,FL.roots,pos,maxR,Math.min(1,FL.F*(1.25+maturity)),load);
        if(trunkGrid.collar && p.species==='サクラ') FL.roots=leadRootExits(FL.roots,trunkGrid.collar.sectors,pos,maxR,rootSurface(p));
        FL.exits=new Map(trunkGrid.collar?.sectors.map(s=>[s.root,s]));
      }
      continue;
    }
    // 垂れ枝のUVは鎖全体で回転する。節ごとの上下反転で樹皮を分断しない。
    const reverseUV=last.y < pts[0].y - .05*last.distanceTo(pts[0]);
    if (joined) {
      const growFork=main && (p.species==='サクラ'||p.species==='マツ') && T.rad[s]>=maxR*.26;
      const limb={pts,rs,seg,base,barkAges,wrap:nU,reverseUV,growFork,origin:V(parent),radius:T.rad[s],parentLimb:limbAt.get(parent)};
      // 枝襟は樹齢よりもその枝の形成からの年数を優先。切り口は対象外。
      if(growFork && cherryAge){
        const years=T.young?.[s]??p.age;
        limb.cherryCollar=THREE.MathUtils.smoothstep(years,7,34)*
          THREE.MathUtils.smoothstep(p.age,12,38);
      }
      joins.push(limb);
      if(main) for(let node=s;node>=0;node=T.cont[node]) limbAt.set(node,limb);
      continue;
    }
    if(reverseUV) for(let k=base*2;k<uvs.length;k++) uvs[k]=-uvs[k];
    const chain={base,S1,dome,last:pts.length-1,parent:chainOf[parent],center:[T.px[parent],T.py[parent],T.pz[parent]],r:T.rad[s],R:T.rad[parent],outward:slim && onTrunk[parent],idx:[idx.length,0]};
    for(let node=s;node>=0;node=T.cont[node]) chainOf[node]=chain;
    loose.push(chain);
    for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < seg; j++) {
      const a = base + i*S1 + j, b = a + 1, c = a + S1, d = b + S1;
      idx.push(a, b, c, b, d, c); // 外向きが表になる巻き順
    }
    chain.idx[1]=idx.length;
  }
  // 根（055-roots.js）
  T.rootInfo = null;
  if (p.roots) appendRoots(T, p, FL0, { joins, pos, nor, idx, swa, swb, uvs, uv2, skI, skW, barkGrade }, RG ? RG.ringSkin(0, T.px[0], T.py[0], T.pz[0], 1) : [0, 0, 0, 1]);
  const g = new THREE.BufferGeometry();
  const channels=[[swa,3],[swb,3],[uvs,2],[uv2,3]];
  if(barkGrade) channels.push([barkGrade,1]);
  const tint=trunkGrid?.peel ? new Array(pos.length/3).fill(0) : null;
  if(tint){trunkGrid.peel.tint=tint; channels.push([tint,1]);}
  const shade=T.knots?.length ? new Array(pos.length/3).fill(0) : null;   // 枝の節の暗さ（053-knots）
  if(shade) channels.push([shade,1]);
  channels.push([skI,4],[skW,4]);
  if (trunkGrid) g.userData.junctions = trunkJunctions(pos, nor, idx, trunkGrid, joins, channels);
  if (g.userData.junctions) seatBranches(loose, pos, uvs, idx, g.userData.junctions.start, trunkGrid.tile);
  if (g.userData.junctions && slim) weldBranches(loose, pos, nor, idx, channels, g.userData.junctions, trunkGrid.tile);
  if (shade) formKnots(T, p, pos, nor, idx, channels, g.userData.junctions, shade);
  if (g.userData.junctions) compactWood(idx, [[pos,3],[nor,3],...channels]);
  if(barkGrade) g.userData.barkGrade=Float32Array.from(barkGrade);
  const peeled=tint && g.userData.junctions?.peel?.added;
  if(peeled || shade){
    // 内皮の色と、枝の節の暗さだけを標準材質の頂点色へ。無地表示とベース画像には影響させない。
    const color=new Float32Array(pos.length);
    for(let i=0;i<pos.length/3;i++){
      const a=peeled ? tint[i] : 0, s=shade?.[i] ?? 0;
      color[3*i]=(1+.28*a)*(1-.62*s); color[3*i+1]=(1-.13*a)*(1-.68*s); color[3*i+2]=(1-.32*a)*(1-.72*s);
    }
    g.setAttribute('color',new THREE.BufferAttribute(color,3));
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(swa, 3));
  g.setAttribute('aB', new THREE.Float32BufferAttribute(swb, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aUV2', new THREE.Float32BufferAttribute(uv2, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skI, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skW, 4));
  g.setIndex(idx);
  // 浅い落枝痕から深い傷へ、傷ごとの強さ show で受け渡す
  if(cherryAge || pineAge) weatherWood(g,T,p,cherryAge||pineAge);
  else if(p.species==='ケヤキ') weatherWood(g,T,p,.8*THREE.MathUtils.smoothstep(p.age,24,55));
  if(T.wounds?.length) veteranSurface(g,T);
  for(const [j,w] of T.broken || []) if(w.snag){
    const outward=V(j).sub(V(T.par[j])).normalize().applyAxisAngle(new THREE.Vector3(0,1,0),0.85);
    (g.userData.snagViews??=[]).push({center:V(j),outward,size:T.rad[j]*2});
  }
  return g;
}

