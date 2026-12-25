/* ---------- 根 ----------
   幹の裾（047 の formRootCollar）から太い根（主根）を外へ伸ばす。枝と同じように、進む向き・太さ・枝分かれだけで形を決め、
   地面の高さは使わない。木を置く先の地形はこの画面とは違うので、合わせても意味がない。
   根は緩く下りながら伸び、画面の地面はそれを途中で隠すだけになる。どの深さで切っても、同じ太さと質感の根が見える。

   形を決める値（樹種ごとの値 × スライダー）
     rootExpose：根の浅さ。大きいほど傾きが緩く、遠くまで根元の高さの近くを通る
     rootRise  ：根張りが幹を上る高さ
     rootLift  ：幹から出る所の高さ
     rootDepth ：根が下りる深さ（m）。届いたら横へ伸びる
     rootDown  ：下へ向かう根の本数（主根の本数への比）
   太さ：裾を離れると少し細くなり、その後は太さを保って伸び、先の4割で細くなる。
   分かれた根は、親の半分以上の太さにする。糸のような根は作らない */

// 根の見え方（樹種の値 × スライダー）。桜の根は、若い木では早く深く入り、根元が少し広がるだけになる。
// 浅い根が盛り上がるのは老木なので、幹の太さに応じて少しずつ出す
function rootLook(p, R0){
  const SP = SPECIES[p.species] || {}, old = p.species==='サクラ' ? .62*THREE.MathUtils.smoothstep(R0,.2,.42) : 1;
  const mix = low => low + (1 - low) * old;
  return { expose:(SP.rootExpose ?? 1)*(p.rootExpose ?? 1)*mix(.12), rise:(SP.rootRise ?? 1)*(p.rootRise ?? 1)*mix(.5),
    lift:(SP.rootLift ?? 1)*mix(.25), thick:(p.rootThick ?? 1)*mix(.72) };
}

// 根の骨組みを育てる。戻り値は根ごとの点列 { pts, rs, depth, id, parent, forkRow }。主根は y0・load・flare・handle も持つ
function growRoots(T, p, FL){ return finishRoots(T, p, FL, draftRoots(T, p, FL)); }
// 主根の手直しを掛ける前まで。造形のドラッグ中は、この結果を控えて finishRoots だけをやり直す（088 の rootDraft）
function draftRoots(T, p, FL){
  // 樹齢が若くルートフレアがまだ無い木（FL が null）は、張り出しなしとして根を伸ばす
  FL ??= { pineAge: 0, supports: [] };
  const {smoothstep:smooth, clamp, lerp}=THREE.MathUtils, TAU=2*Math.PI, wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
  const SP=SPECIES[p.species] || {}, R=rng(p.seed*53+11), R0=T.rad[0], look=rootLook(p,R0);
  const N=SP.rootN, mature=smooth(R0,.06,.28), crowd=Math.min(1.25,Math.sqrt(6/Math.max(3,N)));
  // 主根の下り勾配（水平1に対して下がる量）と、下りる深さ
  const slope=.6/(1+10*look.expose), deepest=Math.max(.05,(SP.rootDepth ?? 1)*Math.min(1,.25+R0/.3));
  const roots=[], queue=[], placed=[];

  // 主根：方角はほぼ等間隔に少しずらし、太さは根ごとに変える
  const phase=R()*TAU;
  for(let k=0;k<N;k++){
    const want=phase+(k+(R()-.5)*.4)/N*TAU, m=.6+.6*R();
    let {angle,scale}=T.growth?.root(want) ?? {angle:want,scale:1}, load=0;
    for(const limb of FL.supports)
      load=Math.max(load,Math.max(0,Math.cos(limb.angle-angle))**3*limb.weight*Math.exp(-limb.y/(10*R0)));
    // 松は、主枝を支える側に太い根を張る
    scale*=1+FL.pineAge*(.5*load-.12+.18*Math.sin(2*angle+p.seed));
    const r=R0*(.24+.19*m)*crowd*look.thick*scale;
    queue.push({main:true,angle,load,r,tall:.25+(.55+.4*m)*look.rise+2.1*r/R0,grow:R(),steep:R(),site:R()});
  }
  // 支える枝の荷重と元の太さから、主根の強弱を決める。強い根ほど太く、浅く、長く伸ばす
  [...queue].sort((a,b)=>a.r+.32*R0*a.load-b.r-.32*R0*b.load).forEach((q,i)=>{
    const rank=q.rank=N===1 ? .5 : i/(N-1);
    const tall=q.tall+mature*(1.04*rank+.32*(q.site-.5)-.56)*(q.tall-.25)*.74;
    q.r*=1+mature*(.34*rank-.17);
    q.y0=R0*tall;
    q.load=.78*rank+.22*q.load;
    q.slope=slope*(1+mature*(.5-.95*rank+.6*(q.steep-.5)));
    q.length=R0*(9+4*rank+4*q.grow);
    q.flare={height:clamp(tall*(1.15+rank*.73),1.5,8), width:1+mature*(.53*rank+.23*q.site-.12), weight:1+mature*(.88*rank-.42),
      cover:mature*smooth(1-rank,.3,1)};
  });
  // 下へ向かう根（沈下根・直根）：幹の真下から斜め下へ
  const down=Math.round(N*(SP.rootDown ?? .5));
  for(let k=0;k<down;k++){
    const angle=phase+(k+.5+(R()-.5)*.5)/down*TAU, r=R0*(.24+.12*R())*crowd*look.thick;
    queue.push({angle,r,slope:2+4*R(),depth:deepest*(1.4+1.2*R()),length:deepest*4,
      at:new THREE.Vector3(Math.cos(angle)*R0*.3,.1*R0,Math.sin(angle)*R0*.3),parent:-1,level:0,sinks:true});
  }

  while(queue.length && roots.length<120){
    const q=queue.shift(), id=roots.length, seed=(p.seed*131+id*17)%9973, level=q.level??0;
    const pts=[], rs=[], home=q.angle, start=1.9*R0;
    const deep=q.depth ?? deepest*(.6+.8*R());
    // 裾を離れるまでの太さ、分かれた分だけ細くした割合
    let keep=1, s=0, side=R()<.5 ? -1 : 1, v=q.at?.clone();
    if(q.main){
      // 幹の中の区間。面は 047 の裾が受け持ち、裾を出る所の高さと向きだけがここで決まる
      const out=R0*(.02+.16*look.lift), top=Math.min(q.y0,1.2*R0);
      for(let k=0;k<=9;k++){
        const u=k/9, d=lerp(.05*R0,start,u);
        pts.push(new THREE.Vector3(Math.cos(home)*d,out+(top-out)*(1-u)**2.2-q.slope*d*u,Math.sin(home)*d));
        rs.push(q.r*lerp(1.5,1.12,u));
      }
      v=pts.at(-1).clone();
    }else{ pts.push(v.clone()); rs.push(q.r); }
    let heading=home, pitch=Math.atan(q.main ? 1.6*q.slope : q.slope*.6);
    let nextFork=q.main ? R0*(.7+1.6*R()) : R0*(1.6+2*R());
    for(let step=0;step<200 && s<q.length;step++){
      const r=rs.at(-1), ds=clamp(.7*r,Math.max(.02,.12*R0),.24);
      // 横：初めの向きを軸に、長いうねりと短い折れを重ねる
      const free=smooth(s,0,2.2*R0), bend=vnoise1(seed,s/(3.4*R0)), kink=vnoise1(seed+5,s/(1.25*R0));
      let aim=home+free*(q.sinks ? .9 : .62)*(bend+.42*kink);
      // 近くの根から離れる。親からは、出てすぐの間は離れない
      let ax=0, az=0;
      for(const o of placed){
        if(o.id===q.parent && s<4*q.r) continue;
        const dx=v.x-o.x, dy=v.y-o.y, dz=v.z-o.z, gap=1.7*(r+o.r), d=Math.hypot(dx,dy,dz);
        if(d<gap && d>1e-5){ const w=(gap-d)/gap/d; ax+=dx*w; az+=dz*w; }
      }
      if(ax || az) aim+=1.3*(q.main ? free : 1)*Math.min(1,2*Math.hypot(ax,az))*Math.sin(wrap(Math.atan2(az,ax)-heading));
      // 主根は、裾のすぐ先では初めの向きから大きく外れない
      if(q.main){ const most=.3+.15*s/R0; aim=home+clamp(wrap(aim-home),-most,most); }
      // 縦：決まった勾配で下り、深さの上限に近づくと横へ寝る
      const room=clamp((v.y+deep)/(.6*deep),0,1);
      const dive=Math.max(.02,Math.atan(q.slope*room*(q.main ? 1+.6*Math.exp(-s/(1.2*R0)) : 1))+.15*free*vnoise1(seed+9,s/(1.9*R0)));   // 上へは戻らない
      // 太い根ほど、急には曲がれない
      const limit=ds/(2.4*Math.max(r,.5*q.r));
      heading+=clamp(wrap(aim-heading),-limit,limit); pitch+=clamp(dive-pitch,-limit,limit);
      const flat=Math.cos(pitch);
      v.add(new THREE.Vector3(Math.cos(heading)*flat,-Math.sin(pitch),Math.sin(heading)*flat).multiplyScalar(ds)); s+=ds;
      const t=Math.min(1,s/q.length), settle=q.main ? .62+.5*Math.exp(-s/(2.6*R0)) : .86+.14*Math.exp(-s/(2*R0));
      const knot=1+.1*free*vnoise1(seed+13,s/(1.5*R0));
      const now=q.r*settle*keep*knot*(1-.72*smooth(t,.6,1));
      pts.push(v.clone()); rs.push(Math.min(now,rs.at(-1)*1.06));
      placed.push({x:v.x,y:v.y,z:v.z,r:now,id});
      const left=q.length-s;
      if(level<2 && s>nextFork && left>2.5*R0 && now>(level ? .13 : .1)*R0){
        // 二股：細いほうも親の半分以上の太さで、左右へ交互に開く。親は反対側へ少し振れる
        const rank=.62+.24*R(), open=side*(.5+.4*R()), r1=now*rank;
        const sink=R()<.45*(SP.rootDown ?? .5);
        queue.push({at:v.clone(),angle:heading+open,r:r1,slope:sink ? .9+.8*R() : q.slope*(1+.7*R()),length:left*(.6+.35*R()),
          parent:id,forkRow:pts.length-1,level:level+1,sinks:q.sinks});
        heading-=.25*open; q.angle=heading; side=-side;
        keep*=Math.sqrt(1-.42*rank*rank);
        nextFork=s+R0*(2.2+2.4*R());
      }
    }
    if(pts.length<3) continue;
    roots.push({pts,rs,id,parent:q.main ? -1 : q.parent,forkRow:q.forkRow,depth:level,
      ...(q.main && {y0:q.y0,load:q.load,flare:q.flare,handle:pts.findIndex(v=>Math.hypot(v.x,v.z)>2.1*R0)})});
  }
  return roots;
}
// 主根の手直しと、その向きで決まる太さ
function finishRoots(T, p, FL, roots){
  const R0=T.rad[0], mains=roots.filter(rt=>rt.y0);
  shapeRoots(roots,p,R0);
  // 根の編集後の方向で受け持ちを決める。経路と分岐数は変えない
  if(FL?.load) for(const rt of mains){
    const v=rt.pts[rt.handle], force=FL.load.support(v.x,v.z);
    rt.flare.weight*=1+.21*force;
    rt.flare.width*=1+.14*force;
    for(let i=0;i<rt.rs.length;i++){
      const distance=Math.hypot(rt.pts[i].x,rt.pts[i].z)/R0;
      rt.rs[i]*=1+.32*force*(1-THREE.MathUtils.smoothstep(distance,2,9));
    }
  }
  T.mainRoots=mains;
  T.rootContacts=p.rootEdits?.some(e=>e.seed===p.seed)?rootContacts(T.mainRoots,R0):[];
  return roots;
}

// 主根が幹から出る所（幹の裾の輪）は、隣の主根や幹の傾きで、根の骨組みから少しずれる。
// そのずれを出口の1歩で埋めると根が折れるので、付け根から先へ向かって少しずつ戻す。
// 主根から出た側根も同じように動かし、分岐を保つ。1本の編集で隣の主根の経路が動かないよう、元の根は変えずに写しを返す。
function leadRootExits(roots,sectors,pos,R){
  const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a)), swing=new Map();
  for(const {root,ring} of sectors){
    const mean=k=>ring.reduce((a,v)=>a+pos[3*v+k],0)/ring.length, x=mean(0), z=mean(2), r=Math.hypot(x,z);
    const v=root.pts.find(v=>Math.hypot(v.x,v.z)>=r) ?? root.pts.at(-1);
    swing.set(root.id,{r,a:wrap(Math.atan2(z,x)-Math.atan2(v.z,v.x)),y:mean(1)-v.y});
  }
  return roots.map(root=>{
    const s=swing.get(root.id) ?? swing.get(root.parent);
    if(!s) return root;
    swing.set(root.id,s);
    const pts=root.pts.map(({x,y,z})=>{
      const w=1-THREE.MathUtils.smoothstep(Math.hypot(x,z),s.r,s.r+6.5*R), a=s.a*w, c=Math.cos(a), n=Math.sin(a);
      return new THREE.Vector3(x*c-z*n,y+s.y*w,x*n+z*c);
    });
    const copy={...root,pts}, sector=sectors.find(s=>s.root===root);
    if(sector) sector.root=copy;
    return copy;
  });
}

// 根の面。主根は幹の断面（輪）から押し出し、側根は 052 が親根の面へつなぐ
function appendRoots(T, p, FL, A, sk){
  const roots = FL && FL.roots ? FL.roots : growRoots(T, p, FL), R0 = T.rad[0], smooth=THREE.MathUtils.smoothstep;
  const forks=new Map();
  for(const child of roots) if(child.forkRow!=null) forks.set(child.parent,[...(forks.get(child.parent)??[]),child]);
  const tileL = BARK2.tile(BARK2_OF[p.species]);
  // 太い所の長手方向の稜の強さ
  const relief=Math.min(1.5,p.barkRelief??1)*smooth(p.age,4,38);
  let tris = 0;
  for (const rt of roots) {
    // 幹の内部を通る骨格は描画に使わない。
    const {ring,k:first=0}=FL?.exits?.get(rt)??{};
    const pts=rt.pts.slice(first),rs=rt.rs.slice(first);
    if(ring){
      const center=new THREE.Vector3();
      for(const v of ring) center.add(new THREE.Vector3().fromArray(A.pos,3*v));
      pts.unshift(center.divideScalar(ring.length)); rs.unshift(rs[0]);
    }
    // 先端を閉じる
    const L = pts.length;
    pts.push(pts[L-1].clone().addScaledVector(pts[L-1].clone().sub(pts[L-2]).normalize(),rs[L-1]*1.5)); rs.push(0);
    const r0 = rs[0], seg = ring ? ring.length : Math.min(16, Math.max(6, Math.round(2 * Math.PI * r0 / 0.05)));
    const nU = Math.max(1, Math.round(2 * Math.PI * r0 / tileL));
    const S1=seg+1, base=A.pos.length/3-(ring ? S1 : 0);
    const arc=[0];
    for(let i=1;i<pts.length;i++) arc.push(arc[i-1]+pts[i].distanceTo(pts[i-1]));
    // 分かれる所では、分かれる側へ先に幅を出す
    const splits=(forks.get(rt.id)??[]).map(child=>({at:arc[Math.max(0,child.forkRow-first+(ring?1:0))],
      way:child.pts[Math.min(3,child.pts.length-1)].clone().sub(child.pts[0]).normalize()}));
    const tan=new THREE.Vector3(), N=new THREE.Vector3(0,1,0), B=new THREE.Vector3(), up=new THREE.Vector3(0,1,0);
    const phase=rt.id*2.39996, unit=Math.max(.02,r0);
    for (let i = ring?1:0; i < pts.length; i++) {
      tan.subVectors(pts[Math.min(pts.length-1,i+1)],pts[Math.max(0,i-1)]).normalize();
      // 断面の上（N）は、前の断面から向きを引き継ぎ、横へ這う所では真上へ寄せる
      N.addScaledVector(up,.5*(1-tan.y*tan.y)).addScaledVector(tan,-tan.dot(N));
      if(N.lengthSq()<1e-6) N.set(1,0,0).addScaledVector(tan,-tan.x);
      N.normalize(); B.crossVectors(tan,N);
      const r=rs[i], t=arc[i]/unit, on=smooth(t,0,1.4);
      // 裾の近くの主根は縦に高い。離れると、ゆっくり回る楕円になる
      const tall=rt.y0 ? 1+.22*Math.exp(-arc[i]/(1.6*R0)) : 1;
      const oval=on*.13*Math.cos(.31*t+phase), turn=.7*Math.sin(.23*t+phase);
      const grain=relief*smooth(r,.035,.115)*on;
      for (let j = 0; j <= seg; j++) {
        const th=j/seg*Math.PI*2, c=Math.cos(th), sn=Math.sin(th), a=th+.16*Math.sin(.4*t+phase);
        let wide=1+oval*Math.cos(2*(th-turn))+on*.07*Math.cos(th-1.9*turn)
          +grain*(.05*Math.cos(3*a+phase)+.035*Math.sin(5*a-.25*t-phase));
        for(const {at,way} of splits){
          const d=(arc[i]-at)/Math.max(.02,r), near=on*(1-smooth(Math.abs(d),0,d<0 ? 3.2 : 1.8));
          if(near) wide+=near*(.05+.3*Math.max(0,(N.dot(way)*c+B.dot(way)*sn))**2);
        }
        const rr=r*wide, h=c*tall;
        const px=pts[i].x+(N.x*h+B.x*sn)*rr, py=pts[i].y+(N.y*h+B.y*sn)*rr, pz=pts[i].z+(N.z*h+B.z*sn)*rr;
        const nx=N.x*c/tall+B.x*sn, ny=N.y*c/tall+B.y*sn, nz=N.z*c/tall+B.z*sn, nl=Math.hypot(nx,ny,nz)||1;
        A.pos.push(px, py, pz); A.nor.push(nx/nl,ny/nl,nz/nl);
        A.swa.push(0, 0, 0); A.swb.push(0, 0, 0);
        A.uvs.push(j / seg * nU, arc[i] / tileL);
        A.uv2.push(0,0,0);
        A.skI.push(sk[0], sk[1], 0, 0); A.skW.push(1 - sk[2], sk[2], 0, 0);
      }
      // 根の発生年は未記録。木の年齢と局所径で近似し、共有輪は幹の値を残す。
      if(A.barkGrade){
        // 桜の皮目は枝だけのもの。根は細くても荒れた樹皮なので、枝より細い所まで古く数える。
        const thick=p.species==='サクラ' ? 8*r : r;
        const own=barkMaturity(p.species,p.age*(.6+.4*smooth(thick,.03,.12)),thick);
        const grade=barkCarry(barkMaturity(p.species,p.age,T.rad[0]),own,arc[i],rs[0]);
        for(let j=0;j<=seg;j++) A.barkGrade.push(grade);
      }
    }
    A.joins.push({pts, rs, seg, base, ring, origin:pts[0], radius:r0, root:true,
      id:rt.id, parent:rt.parent, rootFork:rt.forkRow!=null, surface:!!rt.y0});
    tris += (pts.length-1)*seg*2;
  }
  T.rootInfo = { n: roots.length, tris };
}
