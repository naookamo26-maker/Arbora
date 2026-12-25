/* ---------- 葉・花・針葉の形 ----------
   置く単位は「小枝」。軸に葉・花・針葉が実寸の比で付いたまとまりを、不透明なポリゴンだけで作る（透過テクスチャは使わない）。
   どの小枝も、同じ付き方のまま細かさだけが違う5段階を1つのジオメトリに続けて持つ（userData.lods に範囲）。
     0 手元：花弁や葉の輪郭まで　1 近景：花弁1枚・葉1枚の形　2 中景：花・葉1つを1面　3 全景：近くの2〜3つを1つに　4 遠景：約6つを1つに
   面をまとめるときは面積の合計を保つので、距離が変わっても樹冠の濃さと色は変わらない。
   座標は +y が小枝の先、+z が葉の表。単位は広葉樹が葉身の長さ、桜の花が 10cm（BLOOM_UNIT）、マツが針葉の長さ、スギが小枝の長さ */
const LOD_COUNT = 5;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// 三角形をためる入れ物。法線を渡さなければ面の向きにする
function triSoup(){
  const pos = [], nor = [], uv = [], e = V3(), f = V3();
  return { pos, nor, uv,
    tri(a, b, c, ua, ub, uc, normals){
      const n = normals || Array(3).fill(e.subVectors(b, a).cross(f.subVectors(c, a)).normalize().clone());
      [a, b, c].forEach((p, i) => { pos.push(p.x, p.y, p.z); nor.push(n[i].x, n[i].y, n[i].z); });
      uv.push(...ua, ...ub, ...uc);
    },
    geometry(lods, feature){
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.userData = { lods, feature };   // feature：1つの葉・花の大きさ（座標の単位）。表示上の画素数から細かさを選ぶ
      return g;
    } };
}
// 細い軸。sides が 3 なら三角柱、0 なら1枚の細い三角形
function addStem(S, a, b, r, sides, uv){
  const d = V3().subVectors(b, a).normalize(), x = V3(d.y, -d.x, 0);
  if (x.lengthSq() < 1e-4) x.set(0, 0, 1);
  x.normalize(); const z = V3().crossVectors(d, x);
  if (!sides) { const k = V3().addVectors(x, z).multiplyScalar(r * 0.7); S.tri(V3().subVectors(a, k), V3().addVectors(a, k), b, uv, uv, uv); return; }
  const at = (p, i, k) => p.clone().addScaledVector(x, Math.cos(i * 2.094) * r * k).addScaledVector(z, Math.sin(i * 2.094) * r * k);
  for (let i = 0; i < sides; i++) {
    const a0 = at(a, i, 1), a1 = at(a, i + 1, 1), b0 = at(b, i, 0.7), b1 = at(b, i + 1, 0.7);
    S.tri(a0, a1, b0, uv, uv, uv); S.tri(b0, a1, b1, uv, uv, uv);
  }
}
/* 小枝を5段階で組み立てる。
   stems：[始点, 終点, 半径]。units：葉・花1つずつの行列（付いている順）。
   draw(S, 段, 行列)：段 0〜2 の葉・花を1つ描く。段 3・4 は隣り合う葉・花の中央に、面積を合わせて大きくした段 2 の形を置く */
function sprigGeo(stems, units, draw, feature, stemUV, merge = [2, 5]){
  const S = triSoup(), lods = [];
  for (let L = 0; L < LOD_COUNT; L++) {
    const start = S.pos.length / 3, step = merge[L - 3] ?? 1;
    if (step === 1) units.forEach(m => draw(S, L, m));
    else for (let i = 0; i < units.length; i += step) {
      const group = units.slice(i, i + step), c = V3(), p = V3();
      for (const m of group) c.add(p.setFromMatrixPosition(m));
      const m = group[group.length >> 1].clone().scale(V3(1, 1, 1).multiplyScalar(Math.sqrt(group.length)));
      draw(S, 2, m.setPosition(c.multiplyScalar(1 / group.length)));
    }
    if (L < 4) for (const [a, b, r] of L === 3 ? stems.slice(0, 1) : stems) addStem(S, a, b, r, L === 0 ? 3 : 0, stemUV);
    lods.push({ start, count: S.pos.length / 3 - start });
  }
  return S.geometry(lods, feature);
}

/* ---------- 広葉樹の葉 ----------
   輪郭は不揃いの9種類。UVは葉の画像の全面を使う（アルファなし） */
const LEAFSET=Array.from({length:9},(_,i)=>{
 const r=rng(1907+i*51), w=.34+.038*r(), shape=.81+.20*r(), lean=(r()-.5)*.062;
 const ys=[.11,.28,.47,.66,.84], p=[[0,0]],h=(y,k)=>w*Math.sin(Math.PI*y**shape)**.79*(1+k*.063*Math.sin(8*y+i));
 for(const y of ys)p.push([h(y,1)+lean*y,y]);
 p.push([lean,1]);for(const y of ys.slice().reverse())p.push([-h(y,-1)+lean*y,y]);
 const c=[lean*.42,.45],uv=([u,v])=>[Math.min(1,Math.max(0,.5+u*1.28)),v];
 return {p,uv:p.map(uv),c,cuv:uv(c)};
});
// ケヤキの葉。側脈の先が前を向いた歯になり、先は長くとがる。側脈の間は少しふくらむ（1枚あたり三角形50枚）
const toothedLeaves=({seed,n,width,shape,notch,puff})=>Array.from({length:5},(_,i)=>{
 const r=rng(seed+i*37), w=width+.04*r(), peak=shape+.10*r(), lean=(r()-.5)*.05, uv=([x,y])=>[Math.min(1,Math.max(0,.5+x*1.28)),Math.min(1,y)];
 const half=y=>w*Math.sin(Math.PI*Math.min(1,y)**peak)**.72*(1-.20*y*y), side=[];
 for(const s of [1,-1]){
  const edge=[[0,0,0]];
  for(let k=0;k<n;k++){
   const y=.085+.86*(k+.012*s)/n, top=Math.min(.97,y+.075), x=half(top);
   edge.push([s*(x+notch*1.75*(1-.5*y))+lean*y,top+.018,0], [s*Math.max(.012,x-notch)+lean*y,top+.030,puff]);   // 歯の先、すぐ上の切れ込み
  }
  side.push([s,edge]);
 }
 const mid=Array.from({length:n+1},(_,k)=>[lean*k/n*.9,k/n*.93,-.8*puff]), tip=[lean,1.02,0], tris=[];
 for(const [s,edge] of side){
  const face=(a,b,c)=>tris.push(s>0?[a,b,c]:[a,c,b]);
  for(let k=0;k<n;k++){ const [e,t,q]=[edge[2*k],edge[2*k+1],edge[2*k+2]]; face(mid[k],e,t); face(mid[k],t,mid[k+1]); face(mid[k+1],t,q); }
  face(mid[n],edge[2*n],tip);
 }
 return tris.map(t=>({p:t,uv:t.map(uv)}));
});
const TOOTHED=toothedLeaves({seed:611,n:8,width:.325,shape:.80,notch:.016,puff:.010});
// 桜の葉。中ほどより先が広い卵形で、先は急に細くとがり、縁の歯は細かい。側脈の間のふくらみを強めて、つやに凹凸を出す
const CHERRY_LEAVES=toothedLeaves({seed:877,n:9,width:.335,shape:1.02,notch:.009,puff:.016});
// wk：輪郭の幅の倍率。葉は主脈で少し折れ、先が反って垂れる。toothed：歯のある葉
function drawLeaf(S, L, m, wk, v, toothed){
  const at = (x, y) => V3(x * wk, y, 0.16 * Math.abs(x) - 0.13 * y * y).applyMatrix4(m), uvOf = (x, y) => [.5 + x * 1.28, y];
  if (L === 0 && toothed) {
    for (const { p, uv } of toothed) S.tri(...p.map(([x, y, z]) => V3(x * wk, y, .16 * Math.abs(x) - .13 * y * y + z).applyMatrix4(m)), ...uv);
  } else if (L === 0) {
    const c = at(...v.c), n = v.p.length;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; S.tri(c, at(...v.p[i]), at(...v.p[j]), v.cuv, v.uv[i], v.uv[j]); }
  } else if (L === 1) {
    const o = [[0, 0], [.33, .34], [.25, .72], [0, 1], [-.25, .72], [-.33, .34]], q = o.map(p => at(...p)), t = o.map(p => uvOf(...p));
    for (const [a, b, c] of [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5]]) S.tri(q[a], q[b], q[c], t[a], t[b], t[c]);
  } else {
    const o = [[-.42, .22], [.42, .22], [0, 1.18]];   // 面積は輪郭と同じ
    S.tri(...o.map(p => at(...p)), ...[[-.3, .25], [.3, .25], [0, .9]].map(p => uvOf(...p)));
  }
}
/* 葉の付いた小枝。葉は互い違いに左右へ開き、小枝の面（葉の面）を空へ向けて並ぶ（葉のモザイク）。
   main：軸の長さと葉の数。sides：横に出る短い枝 [軸上の位置, 左右, 長さ, 葉の数]。fine：カードの画像を撮るための細かい葉（111）で作る。shape はその輪郭 */
function leafSprigGeo({ main, sides, wk, petiole, droop, seed, merge, toothed, shape }, fine = false){
  const R = rng(seed), stems = [], units = [], kinds = [], shoots = [];
  const shoot = (o, ang, length, n) => {
    const d = V3(Math.sin(ang), Math.cos(ang), -droop), at = t => o.clone().addScaledVector(d, t * length).add(V3(0, 0, -droop * length * t * t * 0.4));
    stems.push([o.clone(), at(0.96), 0.016]); shoots.push({ at, n });
    for (let k = 0; k < n; k++) {
      const t = (k + 1) / n, end = k === n - 1, sd = end ? 0 : k % 2 ? 1 : -1, sc = (0.68 + 0.32 * Math.sin(Math.PI * (0.2 + 0.65 * t))) * (0.92 + 0.16 * R());
      const a = ang + (sd ? sd * (1.12 - 0.4 * t + (R() - 0.5) * 0.3) : (R() - 0.5) * 0.3);
      units.push(new THREE.Matrix4().makeRotationY((R() - 0.5) * 0.7)
        .premultiply(new THREE.Matrix4().makeRotationX(-0.1 - R() * 0.35))
        .scale(V3(sc, sc, sc))
        .premultiply(new THREE.Matrix4().makeTranslation(0, sd ? petiole : 0, 0))
        .premultiply(new THREE.Matrix4().makeRotationZ(-a))
        .setPosition(at(t * 0.96).add(V3(Math.sin(a), Math.cos(a), 0).multiplyScalar(sd ? petiole : 0))));
      kinds.push(units.length % LEAFSET.length);
    }
  };
  shoot(V3(), 0, main[0], main[1]);
  for (const [t, sd, length, n] of sides) shoot(V3(0, main[0] * t, -droop * main[0] * t * (1 + 0.4 * t)), sd * 0.85, length, n);
  if (fine) return fineSprigs.leaves({ shoots, units, petiole, shape, seed });
  const kindOf = new Map(units.map((m, i) => [m, [LEAFSET[kinds[i]], toothed?.[kinds[i] % toothed.length]]]));
  return sprigGeo(stems, units, (S, L, m) => drawLeaf(S, L, m, wk, ...kindOf.get(m) ?? []), 1, LEAFSET[0].uv[0], merge);
}

/* ---------- 桜の花 ----------
   長さ約27cmの小枝に、4〜5輪の花束が5か所。花束は小枝から出た短枝の先に付き、花柄が一点から四方へ開く。花は直径約4cm、花柄は約2.5cm（ソメイヨシノの実寸）。
   画像は、花1輪の全体（上端は小枝・花柄・がく・つぼみの色見本）・花弁・雄しべを横に並べた1枚（アルファなし、tools/make-blossom-atlas.py）。花弁の輪郭と先の切れ込みはメッシュで表す */
const petalUV=(u,v)=>[(1+(.04+.92*u))/3,.035+.93*v], SWATCH=k=>[(.125+.25*k)/3,1-12/256], TWIG_UV=SWATCH(0), STEM_UV=SWATCH(1), CALYX_UV=SWATCH(2), BUD_UV=SWATCH(3);
// 花1輪を描いた画像の、中心から (x, y) の位置（花の半径が1）
const FLOWER_UV=(x,y)=>[(128+88*x)/768,1-(168-88*y)/256];
// 手元の花弁1枚（三角形12枚）。[横, 根元から先, 高さ]。縁を中央より高くして浅い椀形にする。輪郭は中ほどが一番広く、先へ細まる◇寄りの楕円
const PETAL=(()=>{
  const half=[[.20,.25,.09],[.365,.54,.24],[.27,.82,.35],[.09,1,.37]];
  const pts=[[0,0,0],[0,.36,.04],[0,.68,.13],[0,.94,.30],...half,...half.map(([u,v,h])=>[-u,v,h])];   // 根元・中央2点・切れ込み・右の縁・左の縁
  const right=[[0,1,4],[1,5,4],[1,2,5],[2,6,5],[2,7,6],[2,3,7]], tris=[...right,...right.map(([a,b,c])=>[a,c>3?c+4:c,b>3?b+4:b])];
  // 花弁の中の法線は、隣り合う面の平均でなめらかにつなぐ
  const P3=pts.map(([u,v,h])=>V3(v,h,u)), nor=pts.map(()=>V3());
  for(const t of tris){
    const [a,b,c]=t.map(i=>P3[i]), n=V3().subVectors(b,a).cross(V3().subVectors(c,a));
    if(n.y<0){ t.reverse(); n.negate(); }
    for(const i of t) nor[i].add(n);
  }
  nor.forEach(n=>n.normalize());
  return {P3,nor,tris,uv:pts.map(([u,v])=>petalUV(.5+1.05*u,.055+.92*v))};
})();
// 花1輪。行列の y 軸が花の正面、大きさが花の半径
function drawFlower(S, L, m){
  const at=(a,r,h)=>V3(r*Math.cos(a),h,r*Math.sin(a)).applyMatrix4(m);
  if(L===2){
    // 花1輪を1面で表す。画像の花が面の中央に入り、角には隣の花の一部が見える
    const q=[0,1,2].map(i=>i*2.094+Math.PI/2), p=q.map(a=>at(a,1.38,.14)), uv=q.map(a=>FLOWER_UV(1.6*Math.cos(a),1.6*Math.sin(a)));
    S.tri(p[0],p[2],p[1],uv[0],uv[2],uv[1]);
    return;
  }
  const c=at(0,0,0);
  for(let j=0;j<5;j++){
    const a=2*Math.PI*j/5;
    if(L===1){
      // 花弁1枚を、根元・左右・先の左右の5点にする。先を平たくし、法線を花の正面へ寄せて丸みを出す
      const p=[c,at(a-.55,.72,.22),at(a-.17,1.03,.32),at(a+.17,1.03,.32),at(a+.55,.72,.22)], t=[[.5,.055],[.1,.55],[.32,.95],[.68,.95],[.9,.55]].map(q=>petalUV(...q));
      const n=[[a,0],[a-.55,.5],[a-.17,.62],[a+.17,.62],[a+.55,.5]].map(([b,k])=>V3(-k*Math.cos(b),1,-k*Math.sin(b)).transformDirection(m));
      for(const [i,j] of [[2,1],[3,2],[4,3]]) S.tri(p[0],p[i],p[j],t[0],t[i],t[j],[n[0],n[i],n[j]]);
      continue;
    }
    const turn=new THREE.Matrix4().makeRotationY(-a).premultiply(m), P=PETAL.P3.map(p=>p.clone().applyMatrix4(turn)), n=PETAL.nor.map(v=>v.clone().transformDirection(turn));
    for(const t of PETAL.tris) S.tri(...t.map(i=>P[i]),...t.map(i=>PETAL.uv[i]),t.map(i=>n[i]));
    const s=a+.63;
    S.tri(at(s,.03,.04),at(s+.13,.38,.44),at(s-.13,.38,.44),[2.5/3,0],[2.6/3,1],[2.4/3,1]);
  }
}
// 花束の外側の花（段2）。花弁の先を結ぶ五角形で、輪郭に花の丸みを出す
function drawPentagon(S, m){
  const a=i=>Math.PI/2+i*2*Math.PI/5, p=[0,1,2,3,4].map(i=>V3(1.06*Math.cos(a(i)),i%2?.20:.30,1.06*Math.sin(a(i))).applyMatrix4(m)), uv=[0,1,2,3,4].map(i=>FLOWER_UV(1.02*Math.cos(a(i)),1.02*Math.sin(a(i))));
  for(const [i,j,k] of [[0,2,1],[0,3,2],[0,4,3]]) S.tri(p[i],p[j],p[k],uv[i],uv[j],uv[k]);
}
// つぼみ：両端のとがった粒。o は付け根、d は向き
function addBud(S, o, d, length, r){
  const x=V3().crossVectors(d,Math.abs(d.y)<.9?V3(0,1,0):V3(1,0,0)).normalize(), z=V3().crossVectors(d,x), tip=o.clone().addScaledVector(d,length);
  const ring=[0,1,2,3].map(i=>o.clone().addScaledVector(d,length*.55).addScaledVector(x,r*Math.cos(i*Math.PI/2)).addScaledVector(z,r*Math.sin(i*Math.PI/2)));
  ring.forEach((p,i)=>{ const q=ring[(i+1)%4]; S.tri(o,q,p,CALYX_UV,BUD_UV,BUD_UV); S.tri(p,q,tip,BUD_UV,BUD_UV,BUD_UV); });
}
// fine：カードの画像を撮るための細かい花（111）で、同じ並びの小枝を作る
function cherryBlossoms(fine=false){
  const R=rng(77), path=[V3(),V3(.07,1.25,-.10),V3(-.02,2.5,-.04)], stems=[[path[0],path[1],.02],[path[1],path[2],.015]];
  const units=[], info=new Map(), spurs=[], buds=[];
  const along=t=>t<.5 ? path[0].clone().lerp(path[1],2*t) : path[1].clone().lerp(path[2],2*t-1);
  // 短枝の出る位置と花の数。最後の1つは枝先で、枝の向きへ開く
  [[.13,5],[.34,5],[.55,4],[.77,5],[1,5]].forEach(([t,n],u)=>{
    const from=along(t), az=u*2.4+.5, axis=t===1 ? V3(.1,1,-.05).normalize() : V3(Math.cos(az),.55,Math.sin(az)).normalize();
    const o=from.clone().addScaledVector(axis,t===1 ? .03 : .07+.07*R());
    if(t<1) spurs.push([from,o]);
    const x=V3().crossVectors(axis,Math.abs(axis.y)<.9?V3(0,1,0):V3(1,0,0)).normalize(), z=V3().crossVectors(x,axis), group=[];
    for(let k=0;k<n;k++){
      // 1輪は軸の先、残りはその周りへ傾けて開く
      const spread=k ? 1.12+.32*R() : .12, turn=k*2*Math.PI/(n-1)+.5*(R()-.5)+u;
      const d=axis.clone().multiplyScalar(Math.cos(spread)).addScaledVector(x,Math.sin(spread)*Math.cos(turn)).addScaledVector(z,Math.sin(spread)*Math.sin(turn)).normalize();
      const face=d.clone().add(V3((R()-.5)*.8,(R()-.5)*.8,(R()-.5)*.8)).normalize();
      const fx=V3().crossVectors(face,Math.abs(face.y)<.9?V3(0,1,0):V3(1,0,0)).normalize(), fz=V3().crossVectors(fx,face), roll=R()*6.3;
      const x2=fx.clone().multiplyScalar(Math.cos(roll)).addScaledVector(fz,Math.sin(roll)), z2=V3().crossVectors(x2,face), r=.2*(.9+.2*R());
      // 花束ごとに1輪は開きかけ。椀形に立ち上がり、口がすぼむ
      const half=k===n-1&&u%2===0, wide=half ? .62*r : r, tall=half ? 1.7*r : r;
      const p=o.clone().addScaledVector(d,(k ? .24 : .30)+.09*R());
      const m=new THREE.Matrix4().makeBasis(x2.multiplyScalar(wide),face.multiplyScalar(tall),z2.multiplyScalar(wide)).setPosition(p);
      units.push(m); group.push(m); info.set(m,{foot:o,half,far:along(t).distanceTo(p)});
    }
    if(u%2) for(let k=0;k<2;k++){
      const a=R()*6.3, d=axis.clone().addScaledVector(x,.8*Math.cos(a)).addScaledVector(z,.8*Math.sin(a)).normalize();
      buds.push([o,o.clone().addScaledVector(d,.17+.1*R()),d]);
    }
    // 段2の面数を抑える：一番外の花は五角形、残りのうち2輪は隣の面を広げて兼ねる
    const open=group.filter(m=>!info.get(m).half).sort((a,b)=>info.get(b).far-info.get(a).far);
    info.get(open[0]).face='outer';
    group.filter(m=>m!==open[0]).slice(0,2).forEach(m=>info.get(m).face='skip');
  });
  if(fine) return fineSprigs.blossoms({path,units,info,spurs,buds});
  if(fine) return fineSprigs.maple({stems,units,info});
  return sprigGeo(stems,units,(S,L,m)=>{
    const f=info.get(m);
    if(L===2 && f){
      if(f.face==='outer') drawPentagon(S,m.clone().scale(V3(1.22,1.22,1.22)));
      else if(f.face!=='skip') drawFlower(S,2,m.clone().scale(V3(1.17,1.17,1.17)));
      return;
    }
    drawFlower(S,L,m);
    if(L>1) return;
    const base=V3().setFromMatrixPosition(m);
    addStem(S,f.foot,base,.0065,L?0:3,STEM_UV);
    if(L===0){ // がく
      const e=m.elements, up=V3(e[4],e[5],e[6]).normalize();
      addStem(S,base.clone().addScaledVector(up,-.055),base.clone().addScaledVector(up,.012),.019,3,CALYX_UV);
    }
    if(m===units[0]){
      for(const [a,b] of spurs) addStem(S,a,b,.02,L?0:3,TWIG_UV);
      for(const [a,b,d] of buds){ addStem(S,a,b,.0065,0,STEM_UV); if(L===0) addBud(S,b,d,.13,.036); else addStem(S,b,b.clone().addScaledVector(d,.13),.05,0,BUD_UV); }
    }
  },.4,TWIG_UV);
}

/* ---------- マツ ----------
   クロマツの枝先。真ん中の新梢の左右に横の新梢が開いた平たい一枝で、どれも先が上（+z）へ反る。針葉は同じ基部から開く二葉が螺旋状に巡り、
   基部の組ほど大きく開き、先の組ほど前へ寄って、新梢の先に白い冬芽がのぞく（二葉の組が先頭に並ぶ）。針葉は約10cm。
   UVは pineLeafMap（100-materials.js）：左の4分の3が針葉（v=0 が基部）、右端が下から軸・枯れた針葉・冬芽の色 */
const PINE_STEM_UV=[.89,.17], PINE_OLD_UV=[.89,.5], PINE_BUD_UV=[.89,.84];
function pineShootGeo(fine=false){
  const S=triSoup(),lods=[],R=rng(841),fork=V3(0,.62,.04),shoots=[[fork,V3(.05,2.0,.62)]],pairs=[],SHOOTS=5,N=22;
  for(let k=1;k<SHOOTS;k++){
    const side=k%2?1:-1,out=k<3;   // 付け根側の2本は横へ、先側の2本は前へ開く
    shoots.push([V3(0,.20+.13*k,.02*k),V3(side*(out?1.32:.82),(out?.92:1.62)+.2*R(),.50+.24*R())]);
  }
  const frame=(a,b)=>{ const d=V3().subVectors(b,a).normalize(),x=V3().crossVectors(d,Math.abs(d.y)<.95?V3(0,1,0):V3(1,0,0)).normalize(); return {d,x,z:V3().crossVectors(d,x)}; };
  if(fine) return fineSprigs.pine({fork,shoots,frame});
  for(let i=0;i<N;i++) for(const [a,b] of shoots){
    const t=i/(N-1),{d,x,z}=frame(a,b);
    // 棚の下側へ向く針葉は寝かせ、葉の層の下に空間を残す
    const az=i*2.39996+R()*.5,down=Math.max(0,-(x.z*Math.cos(az)+z.z*Math.sin(az)));
    pairs.push({o:V3().lerpVectors(a,b,.22+.76*t),d,x,z,az,pitch:(1.22-.80*t**1.4+.2*(R()-.5))*(1-.35*down),len:(.80+.28*R())*(1-.18*t),tone:Math.floor(3*R())*.25,old:i<4 && (i+pairs.length)%3===0});   // old：付け根に残る、枯れて茶色くなった古い針葉
  }
  const needle=(q,da,w,k=1,ends=true)=>{   // ends：葉鞘と葉先の色まで使う（遠目の段では緑だけにして、樹冠の色をにごらせない）
    const a=q.az+da,out=q.x.clone().multiplyScalar(Math.cos(a)).addScaledVector(q.z,Math.sin(a)),side=q.x.clone().multiplyScalar(-Math.sin(a)).addScaledVector(q.z,Math.cos(a));
    if(k===1) side.y=0;   // 二葉の基部は同じ高さでそろえる
    const tip=q.o.clone().addScaledVector(out,Math.sin(q.pitch)*q.len).addScaledVector(q.d,Math.cos(q.pitch)*q.len);
    if(q.old) S.tri(q.o.clone().addScaledVector(side,-w),q.o.clone().addScaledVector(side,w),tip,PINE_OLD_UV,PINE_OLD_UV,PINE_OLD_UV);
    else S.tri(q.o.clone().addScaledVector(side,-w),q.o.clone().addScaledVector(side,w),tip,[q.tone+.04,ends?.01:.2],[q.tone+.21,ends?.01:.2],[q.tone+.125,ends?.99:.8]);
  };
  // 冬芽：先のとがった紡錘形。手元では周りに小さな芽が2つ付く
  const bud=(o,d,len,r,round)=>{
    if(!round){ addStem(S,o,o.clone().addScaledVector(d,len),r*1.6,0,PINE_BUD_UV); return; }
    const x=V3().crossVectors(d,V3(0,0,1)).normalize(),z=V3().crossVectors(x,d),tip=o.clone().addScaledVector(d,len);
    const ring=i=>o.clone().addScaledVector(d,.32*len).addScaledVector(x,r*Math.cos(i*2.094)).addScaledVector(z,r*Math.sin(i*2.094));
    for(let i=0;i<3;i++){ S.tri(o,ring(i+1),ring(i),PINE_STEM_UV,PINE_BUD_UV,PINE_BUD_UV); S.tri(ring(i),ring(i+1),tip,PINE_BUD_UV,PINE_BUD_UV,PINE_BUD_UV); }
  };
  for(let L=0;L<LOD_COUNT;L++){
    const start=S.pos.length/3;
    if(L===0) for(const q of pairs){needle(q,-.11,.0125);needle(q,.11,.0125);}
    else {
      const skip=[0,1,2,3,9][L];   // 間引いた分だけ幅を広げ、面積を保つ
      pairs.forEach((q,i)=>{const s=Math.floor(i/SHOOTS)+i%SHOOTS*2;if(s%skip===0) needle(q,0,.0255*skip,2,L<2);});
    }
    if(L<4) addStem(S,V3(),fork,.034,L===0?3:0,PINE_STEM_UV);
    if(L<3) shoots.forEach(([a,b],k)=>{
      const d=V3().subVectors(b,a).normalize();
      addStem(S,a,b,.024,L===0?3:0,PINE_STEM_UV);
      if(k===0 || L<2 && k===3) bud(b,d,k?.14:.19,k?.024:.032,L===0);
      if(L===0 && k===0) for(const s of [-1,1]) bud(b.clone().addScaledVector(d,-.03),d.clone().add(V3(s*.6,.1,.35*s)).normalize(),.085,.02,false);
    });
    lods.push({start,count:S.pos.length/3-start});
  }
  return S.geometry(lods,.5);
}

/* ---------- スギ ----------
   長さ約45cmの小枝。軸と、左右・上下に出る細い枝のどれも、鎌形の短い針葉（約1.8cm）が5列の螺旋で覆い、ひも状になる。
   枝はいったん垂れてから先が上を向く。下の枝はさらに分かれ、数本の先に雄花の房が付く。
   UVは cedarLeafMap（100-materials.js）：左から針葉2色（v=0 が基部）、ひも状の枝の面、右端が軸と雄花の色 */
const CEDAR_STEM_UV=[.88,.2], CEDAR_CONE_UV=[.88,.7];
function cedarSprigGeo(fine=false){
  const S=triSoup(),lods=[],R=rng(523);
  const mainAt=t=>V3(.035*Math.sin(5*t),t*.98,.05*Math.sin(3*t)-.15*t*t+.07*t**4), ropes=[{at:mainAt,len:1}];
  // o から向き d へ伸び、垂れてから先が起きる枝
  const rope=(o,d,len,droop,fine)=>ropes.push({at:s=>o.clone().addScaledVector(d,s*len).add(V3(0,s*s*len*.24,(-.42*s*(1-.55*s)*droop+.05*s*s)*len)),len,fine});
  const SIDES=12;
  for(let k=0;k<SIDES;k++){
    const t=.05+k*.071,sd=k%2?1:-1,len=(.40-.25*t)*(.82+.34*R()),a=.72+.26*R(),lift=[.42,-.12,-.38][k%3]+.2*(R()-.5);
    rope(mainAt(t),V3(sd*Math.sin(a),Math.cos(a),lift).normalize(),len,.8+.5*R());
    const from=ropes.at(-1);
    if(k<8) for(const [at,turn] of [[.34,1],[.58,-1]]){
      const b=a-turn*(.62+.2*R());
      rope(from.at(at),V3(sd*Math.sin(b),Math.cos(b),lift*.5+.3*(R()-.5)).normalize(),len*(.42-.16*at),.6,true);
    }
  }
  const frame=(q,t)=>{
    const o=q.at(t),d=q.at(Math.min(1,t+.05)).sub(q.at(Math.max(0,t-.05))).normalize();
    const x=V3().crossVectors(d,V3(0,0,1)).normalize(),z=V3().crossVectors(x,d);
    return {o,d,out:az=>x.clone().multiplyScalar(Math.cos(az)).addScaledVector(z,Math.sin(az))};
  };
  const flowering=k=>[1,7,13].includes(k);   // 雄花の付く枝
  if(fine) return fineSprigs.cedar({ropes,frame,cones:flowering});
  // 鎌形の針葉。外へ出てから先が枝の向きへ曲がる。simple は三角形1枚
  const needle=(q,t,az,l,w,simple)=>{
    const {o,d,out}=frame(q,t),e=out(az),side=V3().crossVectors(e,d).multiplyScalar(w),u=.125*Math.floor(2*R());
    const tip=o.clone().addScaledVector(e,l*.60).addScaledVector(d,l*.82),m=o.clone().addScaledVector(e,l*.42).addScaledVector(d,l*.34);
    const p=(c,k)=>c.clone().addScaledVector(side,k),U=(x,v)=>[u+.02+.085*x,v];
    if(simple){ S.tri(p(o,-1),p(o,1),tip,U(0,.1),U(1,.1),U(.5,.95)); return; }
    S.tri(o,p(m,1),p(m,-1),U(.5,.02),U(1,.45),U(0,.45));S.tri(p(m,-1),p(m,1),tip,U(0,.45),U(1,.45),U(.5,.98));
  };
  // 針葉をまとめた帯。片側の縁を先へずらし、のこぎりの歯のような輪郭にする
  const strip=(q,t0,t1,w,turn)=>{
    const a=q.at(t0),b=q.at(t1),{o,out}=frame(q,t0+.42*(t1-t0)),{o:o2}=frame(q,t0+.62*(t1-t0)),e=out(turn).multiplyScalar(w);
    const l=o.sub(e),r=o2.add(e);
    S.tri(a,r,l,[.5,0],[.74,.62],[.26,.42]);S.tri(l,r,b,[.26,.42],[.74,.62],[.5,1]);
  };
  // 雄花：枝先の葉のわきに集まる小さな楕円
  const cones=(q,L)=>{
    for(let i=0;i<(L?1:6);i++){
      const t=L?.80:.70+.045*i,{o,d,out}=frame(q,t),e=out(i*2.4),c=o.clone().addScaledVector(e,L?0:.012),r=L?.017:.0085,h=L?.12:.030;
      const n=V3().addVectors(d,e.clone().multiplyScalar(L?0:.5)).normalize(),x=V3().crossVectors(n,e).normalize(),z=V3().crossVectors(x,n),tip=c.clone().addScaledVector(n,h);
      const ring=k=>c.clone().addScaledVector(n,h*.45).addScaledVector(x,r*Math.cos(k*2.094)).addScaledVector(z,r*Math.sin(k*2.094));
      for(let k=0;k<3;k++){ S.tri(c,ring(k+1),ring(k),...Array(3).fill(CEDAR_CONE_UV)); S.tri(ring(k),ring(k+1),tip,...Array(3).fill(CEDAR_CONE_UV)); }
    }
  };
  for(let L=0;L<LOD_COUNT;L++){
    const start=S.pos.length/3;
    ropes.forEach((q,k)=>{
      if(L===0){
        const n=Math.round(8+q.len*120);
        for(let i=0;i<n;i++){ const t=(i+.5)/n; needle(q,t,i*2.5133+.25*Math.sin(i*1.7),.046*(1-.35*t**3)*(.85+.3*R()),.0044); }
        for(let i=0;i<2;i++) addStem(S,q.at(i/2),q.at((i+1)/2),.0048*(k?1:1.6),3,CEDAR_STEM_UV);
      }else if(L===1){
        const n=Math.round(3+q.len*24);
        for(let i=0;i<n;i++){ const t=(i+.5)/n; needle(q,t,i*2.5133,.048*(1-.3*t**3),.0088,true); }
        strip(q,0,1,.011,.4+k); if(!q.fine) strip(q,0,1,.011,1.97+k);
      }else if(L===2){   // 幅の広い帯は笹の葉に見えるので、細いひもと、先へ向く針葉の束にする
        strip(q,0,1.03,q.fine?.017:.021,.5+k);
        if(!q.fine) for(let i=0;i<2;i++) needle(q,.30+.34*i,.9+k+3.1*i,.15,.012,true);
      }
      else if(L===3){ if(!q.fine){ const {o,out}=frame(q,.35),e=out(.6+k).multiplyScalar(.034); S.tri(q.at(0).sub(e),o.add(e),q.at(1.08),[.3,0],[.7,.3],[.5,1]); } }
      else if([0,3,4].includes(k) || q===ropes[7]) strip(q,k?-.1:0,k?1.5:1,.075,.4*k);
      if(L<2 && flowering(k)) cones(q,L);
    });
    lods.push({start,count:S.pos.length/3-start});
  }
  return S.geometry(lods,.13);
}

/* ---------- モミジ ----------
   イロハモミジの葉。葉柄の付く点から7つの裂片が掌状に開き、切れ込みは葉の3分の2まで入る。裂片は中ほどで広く、先は長くとがり、縁に歯が並ぶ。
   MAPLE は裂片の［角度（度）、長さ］。葉身の長さが1。UVは momiji-leaf.jpg（tools/make-momiji-leaf.py）に並ぶ4枚のうちの1枚 */
const MAPLE=[[-116,.40],[-73,.73],[-35,.92],[0,1],[35,.92],[73,.73],[116,.40]], MAPLE_STEM_UV=[.03,.965];
const mapleUV=(x,y,k)=>[(k%2+.012+.976*(.5+x/1.7))/2,(1-(k>>1)+.012+.976*(y+.28)/1.4)/2];
// 葉1枚の輪郭の三角形 [x,y,z]×3 を、細かさごとに作る
function mapleLeaf(seed){
  const R=rng(seed), turn=a=>[Math.sin(a),Math.cos(a)];
  const lobes=MAPLE.map(([a,l],i)=>{ const j=i>0 && i<6; return {a:(a+(j ? 7*(R()-.5) : 0))*Math.PI/180,l:l*(.94+.12*R())}; });
  // 裂片の軸に沿って t、横へ s の点
  const on=(q,t,s,z=0)=>{ const [x,y]=turn(q.a); return [x*t+y*s,y*t-x*s,z]; };
  const sinus=lobes.slice(1).map((q,i)=>{ const p=lobes[i], [x,y]=turn((p.a+q.a)/2), r=.36*Math.min(p.l,q.l)+.03; return [x*r,y*r,.012]; });
  const fine=[], plain=[], face=(list,a,b,c)=>{ const n=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]); list.push(n>0 ? [a,b,c] : [a,c,b]); };
  lobes.forEach((q,i)=>{
    const small=q.l<.5, n=small ? 1 : 4, w=.150*Math.sqrt(q.l), foot=.34*q.l, o=[0,0,0], tip=on(q,q.l,0,-.02);
    const half=t=>w*Math.sin(Math.PI*Math.min(1,.30+.70*t))**.9*(1-.25*t);   // t：切れ込みから先まで 0〜1
    for(const s of [-1,1]){
      const root=s<0 ? sinus[i-1] : sinus[i], mid=Array.from({length:n+1},(_,k)=>on(q,foot+(q.l-foot)*.90*k/n,0,-.014));
      face(fine,o,mid[0],root ?? on(q,foot*.7,s*w*.5));
      let edge=root ?? on(q,foot*.7,s*w*.5);
      for(let k=0;k<n;k++){
        const t=(k+.62)/n, b=foot+(q.l-foot)*.90*t, tooth=on(q,b+.040*q.l,s*(half(t)+(small ? 0 : .016)),.004), notch=on(q,b+.050*q.l,s*Math.max(.010,half(t)-.012),.010);
        face(fine,mid[k],edge,tooth); face(fine,mid[k],tooth,mid[k+1]);
        if(!small){ face(fine,tooth,notch,mid[k+1]); edge=notch; } else edge=tooth;
      }
      face(fine,mid[n],edge,tip);
    }
    if(!small) for(const s of [-1,1]) face(plain,o,on(q,.50*q.l,s*w*1.12,.008),on(q,1.0*q.l,0,-.02));
  });
  plain.push([on(lobes[0],lobes[0].l,0),on(lobes[6],lobes[6].l,0),[0,.12,0]]);
  // 遠目：先が5つある星を、向かい合う2つの三角形で表す
  const p=(d,l)=>{ const [x,y]=turn(d*Math.PI/180); return [x*l,y*l,0]; };
  const star=[[p(0,1.10),p(-128,.44),p(128,.44)],[p(-60,.92),p(180,.12),p(60,.92)]].map((t,k)=>{ const q=t.map(([x,y])=>[x,y,.012*k]); const [a,b,c]=q; return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])>0 ? q : [a,c,b]; });
  return [fine,plain,star];
}
/* 葉の付いた小枝（約20cm）。葉も枝も2つずつ向かい合って付き、枝先は2つに分かれる。葉柄は葉身の半分ほどで、
   葉は小枝の面に平たく並んで、先が下がる（重なり合って棚のような層になる） */
function mapleSprigGeo(fine = false){
  const R=rng(311), LEAVES=Array.from({length:6},(_,i)=>mapleLeaf(700+i*13)), stems=[], units=[], info=new Map();
  const leaf=(o,a,petiole,size)=>{
    const d=V3(Math.sin(a),Math.cos(a),.10+.25*(R()-.5)), base=o.clone().addScaledVector(d,petiole);
    const m=new THREE.Matrix4().makeRotationY((R()-.5)*.8).premultiply(new THREE.Matrix4().makeRotationX(-.28-.45*R())).scale(V3(size,size,size))
      .premultiply(new THREE.Matrix4().makeRotationZ(-a+(R()-.5)*.5)).setPosition(base);
    units.push(m); info.set(m,{foot:o,leaf:LEAVES[units.length%LEAVES.length],tile:Math.floor(4*R())});
  };
  // nodes：節の位置（0〜1）。どの節にも葉が向かい合って付く
  const shoot=(o,a,length,nodes,size)=>{
    const d=V3(Math.sin(a),Math.cos(a),-.06), at=t=>o.clone().addScaledVector(d,t*length).add(V3(0,0,-.16*length*t*t));
    stems.push([o.clone(),at(1),.013]);
    for(const t of nodes) for(const s of [-1,1]) leaf(at(t),a+s*(t===1 ? .42 : .98-.2*t)+(R()-.5)*.25,.38+.22*R(),size*(.86+.24*R())*(t===1 ? .92 : 1));
    return at;
  };
  const main=shoot(V3(),0,2.5,[.34,.68,1],1);
  for(const s of [-1,1]){
    shoot(main(.34),s*.72,1.75,[.62,1],.94);
    shoot(main(.68),s*.62,1.15,[1],.88);
  }
  if(fine) return fineSprigs.maple({stems,units,info});
  return sprigGeo(stems,units,(S,L,m)=>{
    const f=info.get(m) ?? {leaf:LEAVES[0],tile:0};
    const at=([x,y,z])=>V3(x,y,z-.15*(x*x+y*y)).applyMatrix4(m);
    for(const t of f.leaf[Math.min(L,2)]) S.tri(...t.map(at),...t.map(([x,y])=>mapleUV(x,y,f.tile)));
    if(L<2) addStem(S,f.foot,V3().setFromMatrixPosition(m),.0085,L?0:3,MAPLE_STEM_UV);
  },1,MAPLE_STEM_UV,[2,5]);
}

const SPRIGS = {
  // ケヤキ：葉は長さ約6cm。2列に並んだ細かな小枝が平たく広がる
  'ケヤキ': fine => leafSprigGeo({ main: [4.6, 13], sides: [[.14, 1, 2.6, 7], [.3, -1, 2.5, 7], [.48, 1, 1.9, 5], [.62, -1, 1.5, 4]], wk: .64, petiole: .07, droop: .1, seed: 11, merge: [3, 7], toothed: TOOTHED,
    shape: { half: .208, peak: .42, teeth: 10, notch: .022, point: .28 } }, fine),
  // サクラ：葉は長さ約9cmで幅広。短い枝に集まり、やや垂れる
  'サクラ': fine => leafSprigGeo({ main: [3, 9], sides: [[.18, 1, 1.5, 4], [.42, -1, 1.4, 4]], wk: .74, petiole: .2, droop: .18, seed: 23, toothed: CHERRY_LEAVES,
    shape: { half: .245, peak: .54, teeth: 22, notch: .009, point: .26 } }, fine),
  'マツ': pineShootGeo,
  'スギ': cedarSprigGeo,
  'モミジ': mapleSprigGeo,
};
const sprigCache = {};
function speciesLeafGeo(p = P){
  const bloom = p.species === 'サクラ' && p.blossom;
  return sprigCache[bloom ? 'blossom' : p.species] ??= bloom ? cherryBlossoms() : SPRIGS[p.species]();
}
// 1段分だけを取り出したジオメトリ（簡易表示と書き出しに使う）
function sprigLod(geo, level){
  const { start, count } = geo.userData.lods[level], g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv']) { const a = geo.attributes[k]; g.setAttribute(k, new THREE.BufferAttribute(a.array.slice(start * a.itemSize, (start + count) * a.itemSize), a.itemSize)); }
  return g;
}
