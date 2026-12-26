/* ---------- 造形：木の上でつかんで形を直す ----------
   「幹と枝」「樹冠」「根」のページ（140）を開いている間、木の上に線と点を出す。描くのは 156-limb-marks、ここは選ぶ・動かす・切ると、設定欄の中身。
   幹と枝では、道具（#tools）を切り替える。全体調整（bend）：155 の線。詳細調整（move）：枝を押して選び、点をつかむ。剪定（cut）：押した所か、引いた線で切る。
   詳細調整と全体調整では、選んだ線の上を押すと点が増え、点のそばの「消す」（Delete キーでも）で減る。マウスでは、押したまま引くと、足した点をそのまま動かせる。
   選んだ点（マウスでは、指している点）を引いたときに動く範囲を、線に重ねた橙の帯で見せる。帯の太さと明るさが、動く量の割合。
   枝は、幹、主枝、その先の枝の順に、選んだ枝のまわりだけを出す。何もない所を短く押すと、選択を外す。
   主根は 156-root-editor が受け持ち、ここでは開く・閉じるだけを決める。形の計算は 042。
   ドラッグ中は、編集前の骨格（shapeBase）に編集を掛け直した枝と、同じだけ動かした葉を簡易表示で見せる。
   離すと本番の生成が始まる。 */
const modeler=(()=>{
  const DOOM=0xff3b2f, SEAT=0x3fa9ff;   // 木に重ねる色：落ちる枝、付け根を移せる所
  const reachOf=e=>e.pointerType==='touch' ? {grip:27,line:30} : {grip:17,line:14};   // つまみと線をつかめる距離（画素）
  let open_=false, page='branch', tool='move', live=null, drag=null, stroke=null, tap=null, hover=null;
  const POINT_TAP=18;   // 指で押して点を選ぶ距離（画素）。これより離れた線の上なら、点を足す
  const pull={back:50,front:50,carry:true};   // 点を引いたときに動く範囲（042 の limbPull）。全体調整の分は TC.pull
  let limb=null, point=0, growing=false, loop=null, shell=0, sprout=null;   // point：選んでいる操作点（-1 は付け根）、growing：枝を足す所を待っている、sprout：その候補、shell：直している樹冠
  const look={saw:false};
  /* ---------- 今の骨格 ---------- */
  // 生成の途中でも、骨格ができた時点で新しい木を編集できるようにする（130 の rebuild から呼ぶ）
  function grown(tree,{matrices,count,wood,top,radius,pack,base}){
    stopDrag(false);
    live={ raw:tree.shapeBase, get B(){ return seated(this.raw,P); }, tree, pack, top, radius, base, trunkMatrices:matrices.slice(0,wood*16), roots:matrices.slice(wood*16,count*16), Q:shapeMove(tree.shapeBase,P) };
    if(open_) sync(); else UI.outline();
  }
  const now=()=>live && (shapeMove(live.B,P) || live.B);
  // 幹（trunkLimb）も、枝と同じように選んで曲げられる
  const limbs=()=>{
    if(!live) return [];
    const {B}=live, stem=trunkLimb(B), list=stem ? [stem,...mainLimbs(B)] : mainLimbs(B).slice();
    // 編集のある枝は、選べる本数から外れても直せるように残す
    for(const e of limbEditsOf(P)) if(!list.some(l=>l.id===e.id)){
      const i=B.key.indexOf(e.id); if(i<1) continue;
      let q=B.par[i], parent=null;
      for(;q>0 && parent===null;q=B.par[q]) parent=list.find(l=>!l.trunk && l.nodes.indexOf(q)>0)?.id ?? null;
      list.push({...limbPath(B,i),parent});
    }
    return list;
  };
  const limbNow=()=>limbs().find(l=>l.id===limb);
  // 枝の名前と、付け根側・先側のつながり。主枝は付け根の低い順、その先は付け根に近い順に番号を付ける
  function names(){
    const all=limbs(), out=new Map(), cut=live && cutView().gone;
    const add=(l,name,up)=>{
      out.set(l.id,{id:l.id,name,up,kids:[],edited:!!limbEdit(l.id),gone:!!cut?.[l.nodes[1]]});
      if(!l.trunk) all.filter(x=>x.parent===l.id && !out.has(x.id)).sort((a,b)=>l.nodes.indexOf(a.nodes[0])-l.nodes.indexOf(b.nodes[0]))
        .forEach((x,k)=>{ out.get(l.id).kids.push(x.id); add(x,name.replace('主枝','枝')+'-'+(k+1),l.id); });
    };
    const stem=all.find(l=>l.trunk); if(stem) add(stem,'幹',null);
    all.filter(l=>!l.trunk && l.parent===null).forEach((l,k)=>{ out.get(0)?.kids.push(l.id); add(l,'主枝 '+(k+1),0); });
    return out;
  }
  // いま木の上に出す枝。選んだ枝と、付け根側の枝、並びの枝、その先の枝
  function limbsShown(){
    const all=limbs(), me=limbNow();
    if(!me || me.trunk) return all.filter(l=>l.parent===null);
    const line=new Set([limb]);
    for(let l=me;l && l.parent!==null;l=all.find(x=>x.id===l.parent)) line.add(l.parent);
    return all.filter(l=>l.trunk || line.has(l.id) || l.parent===limb || l.parent===me.parent);
  }
  // まだ編集していない枝の操作点。枝の長さと曲がりで決める
  const starts=new WeakMap();
  function startSpots(id){
    const B=live?.B; if(!B) return undefined;
    if(!starts.has(B)) starts.set(B,new Map());
    const known=starts.get(B);
    if(!known.has(id)){ const l=limbs().find(x=>x.id===id); known.set(id,l && curveSpots(l.nodes.map(i=>[B.px[i],B.py[i],B.pz[i]]),l.at,l.length,limbRoot(B,l))); }
    return known.get(id);
  }
  const limbOf=id=>structuredClone(limbEdit(id) || limbBlank(P.seed,id,startSpots(id)));
  const limbEdit=id=>P.limbEdits.find(e=>e.seed===P.seed && e.id===id);
  const plain=e=>JSON.stringify(e)===JSON.stringify(limbBlank(e.seed,e.id,startSpots(e.id)));
  // 編集は毎回新しい配列に入れ替える（履歴は文字列なので、途中の値が混ざらないように）
  function putLimb(e){
    const rest=P.limbEdits.filter(x=>!(x.seed===P.seed && x.id===e.id));
    P.limbEdits=plain(e) ? rest : [...rest,e];
  }
  const shells=()=>live ? crownNow(live.B,P).shells : [];
  const crownEdit=key=>P.crownEdits.find(e=>e.seed===P.seed && e.key===key);
  const crownOf=key=>structuredClone(crownEdit(key) || crownBlank(P.seed,key));
  function putCrown(e){
    const rest=P.crownEdits.filter(x=>!(x.seed===P.seed && x.key===e.key));
    P.crownEdits=crownPlain(e) ? rest : [...rest,e];
  }
  const shellOn=()=>{ if(loop) shell=loop.key; const list=shells(); return list.find(s=>s.key===shell) || list[0]; };
  // 樹冠の一覧。葉が離れてまとまっている枝は、1つずつ別の樹冠になる
  function crowns(){
    const list=shells(), all=list.length>1 ? names() : null; let k=0;
    return list.map(s=>({key:s.key,name:!s.key ? '本体の樹冠' : all.has(s.key) ? all.get(s.key).name+' の葉' : '離れた枝の葉'+(list.length>2 ? ' '+(++k) : ''),edited:!!crownEdit(s.key)}));
  }
  const tell=text=>{ $('msg').textContent=text; };   // 木を作り直さない操作の返事。作り直すときは commit に渡す
  function commit(text){ editHistory.say(text || ''); schedule(false); sync(); }

  /* ---------- 木に重ねる表示 ---------- */
  const group=new THREE.Group(); group.visible=false; scene.add(group);
  const cage=makeCrownView(); group.add(cage.mesh);
  // 落ちる枝と、付け根を移せる所は、枝の太さの管で覆って見せる
  const tubeMat=new THREE.MeshBasicMaterial({transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
  const tubeGeo=new THREE.CylinderGeometry(1,1,1,8,1,true).translate(0,.5,0), color=new THREE.Color();
  let tubes=null;
  let handles=[], paths=[], woods=[], grips=[];   // grips：画面での位置の付いた、つかめるもの
  let plus=null, drop=null, knob=null, chosenAt=0;   // plus：マウスで指している、点を足せる所、drop：「消す」を出す点、knob：押している「消す」、chosenAt：枝を選んだ時刻
  // woods：{ a, b, r, color }
  function drawTubes(){
    if(woods.length && (!tubes || tubes.instanceMatrix.count<woods.length)){
      if(tubes){ group.remove(tubes); tubes.dispose(); }
      tubes=new THREE.InstancedMesh(tubeGeo,tubeMat,Math.ceil(woods.length*1.3)+8);
      tubes.setColorAt(0,color); tubes.frustumCulled=false; tubes.renderOrder=997; group.add(tubes);
    }
    if(!tubes) return;
    const thin=.0008*camera.position.distanceTo(controls.target); let k=0;
    for(const {a,b,r,color:c} of woods){
      const d=b.map((x,i)=>x-a[i]); if(d[0]**2+d[1]**2+d[2]**2<1e-10) continue;
      segmentMatrix(tubes.instanceMatrix.array,k,...a,...d,Math.max(1.12*r,thin)); tubes.setColorAt(k++,color.set(c));
    }
    tubes.count=k; tubes.visible=k>0; tubes.instanceMatrix.needsUpdate=tubes.instanceColor.needsUpdate=true;
  }
  const behind=(p,a)=>(a[0]-p.face[0])*(camera.position.x-a[0])+(a[2]-p.face[1])*(camera.position.z-a[2])<0;
  const spot=(M,i)=>[M.px[i],M.py[i],M.pz[i]];
  /* 点 k を引いたときに、節ごとに動く量の割合（0〜1）。点を少しだけ動かした形を、引くときと同じ計算（shapeMove）で作って比べる。
     引いている間は、つかんだときの割合のまま見せる */
  let sway=null, aimed=null;   // aimed：マウスで指している点
  function swayOf(k){
    if(drag && sway) return sway.of;
    const l=limbNow(), e=limbOf(limb);
    const id=JSON.stringify([limb,k,pull,P.limbEdits,P.branchAdds]); if(sway?.B===live.B && sway.id===id) return sway.of;
    const {B}=live, of=new Float32Array(B.n);
    if(k<0){   // 付け根を移すと、枝ごと動く。固定した点から先は動かない
      if(!l.trunk && !e.hold){
        const first=e.points.find(q=>q.pin)?.at ?? Infinity; l.nodes.forEach((i,j)=>{ if(j) of[i]=Math.max(0,1-l.at[j]/first); });
        const mine=new Set(l.nodes); for(let i=1;i<B.n;i++) if(!mine.has(i)) of[i]=of[B.par[i]];
      }
    } else if(!e.points[k].pin){
      const way=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0).multiplyScalar(.02).toArray(), part=limbPull(e.points,k,pull), rest=P.limbEdits.filter(x=>!(x.seed===P.seed && x.id===limb));
      const shape=x=>shapeMove(B,{...P,crownEdits:[],branchCuts:[],limbEdits:[...rest,x]}) || B, a=shape(e), b=shape({...e,points:e.points.map((q,j)=>({...q,move:q.move.map((v,c)=>v+way[c]*part[j])}))});
      let most=1e-9; for(let i=0;i<B.n;i++) of[i]=Math.hypot(b.px[i]-a.px[i],b.py[i]-a.py[i],b.pz[i]-a.pz[i]);
      for(const i of l.nodes) most=Math.max(most,of[i]);
      for(let i=0;i<B.n;i++) of[i]=Math.min(1,of[i]/most);
    }
    sway={B:live.B,id,of}; return of;
  }
  // 枝の、割合 t の位置
  function along(l,M,t){
    let k=1;
    while(k<l.at.length-1 && l.at[k]<t) k++;
    const u=THREE.MathUtils.clamp((t-l.at[k-1])/((l.at[k]-l.at[k-1])||1),0,1), a=spot(M,l.nodes[k-1]), b=spot(M,l.nodes[k]);
    return a.map((x,c)=>x+(b[c]-x)*u);
  }
  // 輪と縦の線の id は「形の番号/ring か side/順番」
  const same=(id,l)=>!!l && id===[l.key,l.kind,l.at].join('/');
  let gizmo=null, halos=[];   // halos：{ pts, pull（点ごとの動く割合）, faint }
  function redraw(M=cutView()){
    handles=[]; paths=[]; woods=[]; halos=[]; gizmo=drop=null;
    if(M && page==='branch' && tool!=='bend' && !lining && !growthShow.running) limbMarksOf(M);
    if(M && drag?.seats){   // 引いている間、付けられる所を見せる
      const {B,M:S,ok}=drag.seats;
      for(let i=1;i<B.n;i++) if(ok[i]) woods.push({a:spot(S,B.par[i]),b:spot(S,i),r:.6*S.rad[i],color:SEAT});
    }
    if(M && growing){
      handles=[]; gizmo=null;
      if(sprout){ const a=spot(M,live.B.par[sprout.i]), b=spot(M,sprout.i); handles.push({kind:'spot',at:a.map((x,c)=>x+(b[c]-x)*sprout.u)}); }
    }
    if(M && page==='branch' && tool==='cut') cutMarks(M);
    if(M && page==='crown') crownMarks();
    if(M && (page==='root' || page==='branch' && tool==='bend')) ({paths,handles,drop=null,halos=[]}=(page==='root' ? rootEditor : TC).marks);
    if(plus) handles.push({kind:'plus',at:plus.at});
    cage.mesh.visible=page==='crown' && !!M;
    drawTubes(); paint(); invalidate();
  }
  /* ---------- 動く範囲の両端のつまみ ----------
     選んだ枝か、全体調整の線の上で、範囲の端の位置につまみを出す。隣の点より近くへ引くと 0%、先端まで引くと「先はすべて一緒に動かす」になる */
  let ranging=null;   // 引いているつまみ { id, side, span, x, y（線の上の点と、押した所のずれ） }
  function spanNow(M){
    if(tool==='bend') return TC.span;
    if(tool!=='move' || limb===null || growing || drag || point<0) return null;
    const l=limbNow(), {points}=limbOf(limb), q=points[point]; if(!q || q.pin || M.gone?.[l.nodes[1]]) return null;
    const near=points[point-1], next=points[point+1];
    return { pull, pts:l.nodes.map(i=>spot(M,i)), at:l.at, here:q.at, back:near && !near.pin ? near.at : null, front:next && !next.pin ? next.at : null,
      low:points.findLast((p,j)=>j<point && p.pin)?.at ?? 0, high:points.find((p,j)=>j>point && p.pin)?.at ?? 1 };
  }
  function onSpan(s,t){ let k=1; while(k<s.at.length-1 && s.at[k]<t) k++; const u=THREE.MathUtils.clamp((t-s.at[k-1])/((s.at[k]-s.at[k-1]) || 1),0,1); return s.pts[k-1].map((v,c)=>v+(s.pts[k][c]-v)*u); }
  function rangeEnds(M){
    const s=spanNow(M); if(!s) return [];
    const {clamp}=THREE.MathUtils, end=(side,t)=>({side,at:onSpan(s,t),along:[onSpan(s,Math.max(0,t-.02)),onSpan(s,Math.min(1,t+.02))],hold:ranging?.side===side,
      text:side==='back' ? s.pull.back ? '付け根側 '+s.pull.back+'%' : '隣の点は動かさない' : s.pull.carry ? '先はすべて一緒' : s.pull.front ? '先側 '+s.pull.front+'%' : '隣の点は動かさない'});
    return [...s.back===null ? [] : [end('back',clamp(s.here-s.pull.back/100,s.low,s.back))],...s.front===null ? [] : [end('front',s.pull.carry ? s.high : clamp(s.here+s.pull.front/100,s.front,s.high))]];
  }
  function setRange(e){
    const {side,span:s,x,y}=ranging, r=canvas.getBoundingClientRect(), px=e.clientX-x, py=e.clientY-y; let near=Infinity, t=s.here;
    for(let k=1,a=screen(s.pts[0],r);k<s.pts.length;k++){
      const b=screen(s.pts[k],r);
      if(a && b && (side==='back' ? s.at[k-1]<s.here : s.at[k]>s.here)){
        const dx=b[0]-a[0], dy=b[1]-a[1], u=THREE.MathUtils.clamp(((px-a[0])*dx+(py-a[1])*dy)/((dx*dx+dy*dy) || 1),0,1), d=Math.hypot(a[0]+dx*u-px,a[1]+dy*u-py);
        if(d<near){ near=d; t=s.at[k-1]+(s.at[k]-s.at[k-1])*u; }
      }
      a=b;
    }
    const wide=Math.round(100*Math.abs(t-s.here));
    if(side==='back') s.pull.back=t>=s.back ? 0 : wide;
    else { s.pull.carry=t>=s.high-.015; if(!s.pull.carry) s.pull.front=t<=s.front ? 0 : wide; }
    redraw(); panel();
  }
  function limbMarksOf(M){
    const B=live.B, cutting=tool==='cut';
    if(limb!==null && !growing && !M.gone?.[limbNow().nodes[1]]){
      const of=swayOf(aimed ?? point);
      for(const l of limbs()){ const end=l.nodes.findIndex((i,k)=>k && M.gone?.[i]), own=end<0 ? l.nodes : l.nodes.slice(0,end); if(own.length>1) halos.push({pts:own.map(i=>spot(M,i)),pull:own.map(i=>of[i]),faint:l.id!==limb}); }
    }
    for(const l of limbsShown()){
      const on=l.id===limb && !cutting, near=limb===null || !limb && l.parent===null || l.id===limb || l.parent===limb;
      // 切った先は出さない
      const cut=l.nodes.findIndex((i,k)=>k && M.gone?.[i]), end=cut<0 ? l.nodes.length : cut;
      if(end<2) continue;
      paths.push({id:l.id,pts:l.nodes.slice(0,end).map(i=>spot(M,i)),look:on ? 'on' : hover===l.id ? 'hot' : near ? 'near' : 'far'});
      if(!on) continue;
      const e=limbOf(limb);
      if(seatFree(B,limb)) handles.push({kind:'seat',k:-1,at:spot(M,l.nodes[0]),on:point===-1,pin:e.hold});
      else if(l.trunk) handles.push({kind:'base',k:-1,at:spot(M,0),on:point===-1});   // 根元。動かせないが、太さは変えられる
      e.points.forEach((q,k)=>{ if(q.at<=l.at[end-1]+1e-6) handles.push({kind:'limb',k,at:along(l,M,q.at),on:k===point,pin:q.pin,sharp:q.sharp}); });
      const h=handles.find(h=>h.on); if(!h) continue;
      if(!drag && !growing && point>=0 && point<e.points.length-1) drop=h.at;
      const q=e.points[point], t=q?.at ?? 0, a=along(l,M,Math.max(0,t-.03)), b=along(l,M,Math.min(l.at[end-1],t+.03)), thick=q ? q.thick : e.foot;
      const k=Math.max(1,l.at.findIndex(x=>x>=t-1e-6)), hold=drag && (drag.h.kind==='thick' || drag.h.kind==='sharp' ? drag.h.kind : 'limb');
      gizmo={key:limb+':'+point,at:h.at,along:new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).normalize(),radius:M.rad[l.nodes[t ? k : 0]]/thick,thick,sharp:q && q.at<1 ? q.sharp : null,hold};
    }
  }
  // 画面で左右の端に見える所（樹冠の輪の上の割合）
  const edgeOf=side=>{ const v=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0); return ((Math.atan2(side*v.z,side*v.x)/(2*Math.PI)+1)%1)*SIDES; };
  function crownMarks(){
    const list=shells(), main=shellOn();
    cage.set(list.map(s=>({shell:s,edit:crownEdit(s.key),color:list.length>1 && s===main ? 0xe4f2b4 : 0xc5de78})));
    for(const s of list){
      const e=crownEdit(s.key), put=(kind,at,pts)=>{ const id=[s.key,kind,at].join('/'); paths.push({id,pts,face:s.center,look:same(id,loop) ? 'picked' : hover===id ? 'hot' : s===main ? kind : 'side'}); };
      for(let m=0;m<SIDES;m++) put('side',m,Array.from({length:25},(_,i)=>shellPoint(s,e,i/24*(RINGS+1),m)));
      for(let j=0;j<RINGS;j++) put('ring',j,Array.from({length:49},(_,i)=>shellPoint(s,e,j+1,i/48*SIDES)));
      if(s!==main) continue;
      for(const end of [0,RINGS+1]) handles.push({kind:'pole',shell:s,end,at:shellPoint(s,e,end,0)});
      const ends=[-1,1].map(edgeOf);
      for(let j=0;j<RINGS;j++) for(const u of ends) handles.push({kind:'rim',shell:s,j,on:loop?.kind==='ring' && loop.at===j,at:shellPoint(s,e,j+1,u)});
      if(!loop) continue;
      const add=(j,m)=>{ const at=shellPoint(s,e,j+1,m); if(!ends.some(u=>round_(u,m)<.45)) handles.push({kind:'knot',shell:s,j,m,at,back:behind({face:s.center},at)}); };
      if(loop.kind==='ring') for(let m=0;m<SIDES;m++) add(loop.at,m); else for(let j=0;j<RINGS;j++) add(j,loop.at);
    }
  }
  // 視点が動いたときも、線とつまみを描き直す
  function paint(){
    if(!open_) return;
    const o=canvas.getBoundingClientRect();
    grips=limbMarks.draw({paths,handles,halos,ends:open_ && page==='branch' && live && !growthShow.running ? rangeEnds(cutView()) : [],spot:ranging ? null : gizmo,drop:ranging ? null : drop,line:stroke?.pts.map(([x,y])=>[x-o.left,y-o.top])},behind);
  }
  controls.addEventListener('change',()=>{ if(!open_) return; if(page==='crown' && !drag) redraw(); else paint(); });
  new ResizeObserver(()=>{ if(open_) redraw(); }).observe(canvas);

  /* ---------- 選ぶ ---------- */
  const v=new THREE.Vector3(), ray=new THREE.Raycaster(), ndc=new THREE.Vector2(), hit=new THREE.Vector3();
  function screen(at,r){ v.set(at[0],at[1],at[2]).project(camera); return v.z>1 ? null : [(v.x+1)/2*r.width+r.left,(1-v.y)/2*r.height+r.top]; }
  function aim(e){
    const r=canvas.getBoundingClientRect();
    ndc.set((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2);
    ray.setFromCamera(ndc,camera);
  }
  const local=e=>{ const r=canvas.getBoundingClientRect(); return [e.clientX-r.left,e.clientY-r.top]; };
  function handleAt(e){
    const [x,y]=local(e); let best=null, near=reachOf(e).grip;
    for(const h of grips){
      if(h.kind==='doom' || h.kind==='spot' || h.kind==='plus') continue;
      const d=Math.hypot(h.xy.x-x,h.xy.y-y)*(h.back || h.kind==='cut' ? 1.6 : 1);
      if(d<near){ near=d; best=h; }
    }
    return best;
  }
  // いちばん近い線と、その線の上の点。樹冠は手前の線だけを選べる
  function lineAt(e){
    const r=canvas.getBoundingClientRect(); let best=null, near=reachOf(e).line;
    for(const p of paths){
      for(let i=1,a=screen(p.pts[0],r);i<p.pts.length;i++){
        const b=screen(p.pts[i],r);
        if(a && b && !(p.face && behind(p,p.pts[i]))){
          const dx=b[0]-a[0], dy=b[1]-a[1], u=THREE.MathUtils.clamp(((e.clientX-a[0])*dx+(e.clientY-a[1])*dy)/((dx*dx+dy*dy)||1),0,1);
          const d=Math.hypot(a[0]+dx*u-e.clientX,a[1]+dy*u-e.clientY);
          if(d<near){ near=d; best={id:p.id,i,u,d,at:p.pts[i-1].map((x,c)=>x+(p.pts[i][c]-x)*u)}; }
        }
        a=b;
      }
    }
    return best;
  }
  const readLoop=id=>{ const [key,kind,at]=id.split('/'); return {key:+key,kind,at:+at}; };
  // 枝か、樹冠の線を選ぶ。t は枝の上で押した割合で、いちばん近い点を選ぶ
  function choose(id,t=.5){
    if(id!==limb) chosenAt=performance.now();
    if(page==='crown') loop=id ? readLoop(id) : null;
    else { if(id!==null && limb!==id) point=nearPoint(id,t); limb=id; }
    hover=aimed=null; sync();
  }
  const nearPoint=(id,t)=>{ const at=limbOf(id).points.map(q=>Math.abs(q.at-t)); return at.indexOf(Math.min(...at)); };
  function chooseAt(e){
    const h=lineAt(e);
    if(page==='crown') return h ? choose(h.id) : loop && !beside(e) ? choose(null) : 0;
    if(!h){ if(limb!==null && !beside(e)) choose(null); return; }
    const t=lineShare(h);
    // 選んである枝の線を押したら、そこに点を足す。枝を選んだ直後の続けた押し（ダブルタップ）では足さない
    if(h.id===limb && performance.now()-chosenAt>450 && !isGone(limb) && addPointAt(t)) return pointAdded();
    choose(h.id,t);
  }
  const KNOBS=['drop','range'], onKnob=e=>!!live && page==='branch' && KNOBS.includes(handleAt(e)?.kind);
  const lineShare=h=>{ const {at}=limbs().find(l=>l.id===h.id); return at[h.i-1]+(at[h.i]-at[h.i-1])*h.u; };   // 線の上の点の、枝の上での割合
  // マウスで指している所に、点を足せるか
  function plusAt(e){
    if(e.pointerType==='touch' || e.buttons || growing || page!=='branch' || handleAt(e)) return null;
    const h=lineAt(e); if(!h) return null;
    return tool==='bend' ? TC.canAdd(h.at) && h : tool==='move' && h.id===limb && !isGone(limb) && spotFree(lineShare(h)) && h;
  }
  // つまみのすぐそばを押したか。つかみ損ねただけのときに、選択を外さないため
  const beside=e=>{ const [x,y]=local(e); return grips.some(h=>Math.hypot(h.xy.x-x,h.xy.y-y)<(h.on ? 60 : 40)); };

  /* ---------- 切る ----------
     枝の1節ずつを画面へ写し、押した所にいちばん近い節か、引いた線と交わる節を選ぶ。奥の枝も切れる。
     選んだ所から先を赤く見せ、「切る」を押すと切る（#confirm）。
     切れるのは太い枝だけ（042 の cutLeast）。線に重なった細い枝は残し、太い枝に付いた小枝は一緒に落ちる */
  let picked=null;    // 選んでいる切り口（042 の cutPlace）
  let lining=false;   // 「線で切る」を押した後、次に引く線を待っている
  const cutsHere=()=>branchCutsOf(P);
  function putCuts(cuts){ P.branchCuts=[...P.branchCuts.filter(e=>e.seed!==P.seed),...(cuts.length ? [{seed:P.seed,saw:look.saw,cuts}] : [])]; }
  // 足した所を加えた並び。同じ節では根元に近い方を残す
  function withCuts(list){
    const all=new Map(cutsHere().map(c=>[cutPlace(c),c]));
    for(const {i,u} of list){ const c=cutAddress(live.B,i,u), old=all.get(cutPlace(c)); if(!old || c[1]<old[1]) all.set(cutPlace(c),c); }
    return [...all.values()];
  }
  // 節ごとの画面の位置（x・y・奥行き）
  let flat=null;
  function project(M,{n}=live.B){
    const r=canvas.getBoundingClientRect(), key=[...camera.matrixWorld.elements,...camera.projectionMatrix.elements,r.left,r.top,r.width,r.height].join();
    if(flat?.M===M && flat.key===key) return flat;
    camera.updateMatrixWorld();
    const m=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).elements, at=new Float32Array(n*3);
    for(let i=0;i<n;i++){
      const x=M.px[i], y=M.py[i], z=M.pz[i], w=m[3]*x+m[7]*y+m[11]*z+m[15];
      at[3*i]=((m[0]*x+m[4]*y+m[8]*z+m[12])/w+1)/2*r.width+r.left;
      at[3*i+1]=(1-(m[1]*x+m[5]*y+m[9]*z+m[13])/w)/2*r.height+r.top;
      at[3*i+2]=w;
    }
    return flat={M,key,at,size:r.height/2*camera.projectionMatrix.elements[5]};   // size/奥行き：1m の画面での長さ
  }
  // 画面の上の割合 u を、枝の上の割合に直す（遠近のぶん）
  const depthMix=(u,a,b)=>u*a/((1-u)*b+u*a);
  // 根元近くの幹は切らない（木がなくなる）
  const rooted=(M,i,u)=>{ const q=live.B.par[i]; return M.rad[i]>.5*M.rad[0] && M.py[q]+(M.py[i]-M.py[q])*u<Math.max(.6,.06*live.top); };
  function woodAt(e,least=cutLeast(live.B)){
    const M=cutView(), {B}=live, {at,size}=project(M); let best=null, near=e.pointerType==='touch' ? 16 : 7, front=Infinity;
    for(let i=1;i<B.n;i++){
      const q=B.par[i], a=3*q, b=3*i;
      if(M.gone?.[i] || B.rad[i]<least || at[a+2]<.05 || at[b+2]<.05) continue;
      const dx=at[b]-at[a], dy=at[b+1]-at[a+1], u=THREE.MathUtils.clamp(((e.clientX-at[a])*dx+(e.clientY-at[a+1])*dy)/((dx*dx+dy*dy)||1),0,1);
      const w=at[a+2]+(at[b+2]-at[a+2])*u, d=Math.hypot(at[a]+dx*u-e.clientX,at[a+1]+dy*u-e.clientY)-M.rad[i]*size/w;
      // 枝の上なら手前の枝、枝の上でなければいちばん近い枝
      if(d<=0 ? w<front : front===Infinity && d<near){ if(d<=0) front=w; else near=d; best={i,u:depthMix(u,at[a+2],at[b+2])}; }
    }
    return best && !rooted(M,best.i,best.u) ? best : null;
  }
  function woodAcross(pts){
    const M=cutView(), {B}=live, {at}=project(M), least=cutLeast(B), found=[], off=new Uint8Array(B.n);
    const box=[Math.min(...pts.map(p=>p[0])),Math.max(...pts.map(p=>p[0])),Math.min(...pts.map(p=>p[1])),Math.max(...pts.map(p=>p[1]))];
    for(let i=1;i<B.n;i++){
      const q=B.par[i], a=3*q, b=3*i;
      if(off[q] || M.gone?.[i]){ off[i]=1; continue; }   // 根元側で切った先
      if(B.rad[i]<least) continue;
      const x0=at[a], y0=at[a+1], x1=at[b], y1=at[b+1];
      if(at[a+2]<.05 || at[b+2]<.05 || Math.max(x0,x1)<box[0] || Math.min(x0,x1)>box[1] || Math.max(y0,y1)<box[2] || Math.min(y0,y1)>box[3]) continue;
      let u=2;
      for(let k=1;k<pts.length;k++){
        const [ax,ay]=pts[k-1], bx=pts[k][0]-ax, by=pts[k][1]-ay, D=(x1-x0)*by-(y1-y0)*bx;
        if(!D) continue;
        const s=((ax-x0)*by-(ay-y0)*bx)/D, t=((ax-x0)*(y1-y0)-(ay-y0)*(x1-x0))/D;
        if(s>=0 && s<=1 && t>=0 && t<=1) u=Math.min(u,s);
      }
      if(u>1) continue;
      u=depthMix(u,at[a+2],at[b+2]);
      if(!rooted(M,i,u)){ found.push(look.saw ? {i,u} : snapAt(M,i,u)); off[i]=1; }
    }
    return found;
  }
  // 線の所でそろって折れると刈り込んだように見えるので、枝ごとに少しずつ根元側へずらす。枝分かれの付け根は越えない
  function snapAt(M,i,u){
    const {B}=live;
    let back=rng(P.seed*1009+i)()*Math.min(.9,14*M.rad[i]);
    for(;;){
      const q=B.par[i], length=Math.hypot(M.px[i]-M.px[q],M.py[i]-M.py[q],M.pz[i]-M.pz[q]);
      if(back<=u*length || !q || B.cont[B.par[q]]!==q || rooted(M,q,.5)) return {i,u:THREE.MathUtils.clamp(u-back/(length||1),Math.min(u,.2),1)};
      back-=u*length; i=q; u=1;
    }
  }
  // 今の骨格は、線を引いている間は変わらないので使い回す
  let seen=null;
  function cutView(){
    const id=[P.limbEdits,P.branchAdds,P.branchCuts,P.crownEdits];
    if(seen?.B!==live.B || seen.id.some((x,k)=>x!==id[k])) seen={B:live.B,id,M:now()};
    return seen.M;
  }
  // 切ると落ちる枝を赤く見せる。doomed は「切る」を待っている所、falling は指す所か、引いている線に重なった所
  let falling=[], doomed=[];
  // 切る所 list から先の節に印を付ける
  function fallOf(list){
    const {B}=live, off=new Uint8Array(B.n); for(const s of list) off[s.i]=1;
    for(let i=1;i<B.n;i++) if(off[B.par[i]]) off[i]=1;
    return off;
  }
  function cutMarks(M){
    const {B}=live, spots=(doomed.length ? doomed : falling).slice(0,CUT_MAX);
    if(spots.length){
      const from=new Map(spots.map(s=>[s.i,s.u])), off=fallOf(spots), least=spots.length>40 ? .006 : .003;
      for(let i=1;i<B.n && woods.length<6000;i++){
        const q=B.par[i];
        if(M.gone?.[i] || !off[i] || M.rad[i]<least) continue;
        const a=spot(M,q), b=spot(M,i), u=off[q] ? 0 : from.get(i);
        woods.push({a:a.map((x,c)=>x+(b[c]-x)*u),b,r:M.rad[i],color:DOOM});
        if(!off[q] && doomed.length) handles.push({kind:'doom',at:woods.at(-1).a});
      }
      if(handles.length>12) handles=handles.filter(h=>h.kind!=='doom');
    }
    // 切った所の点。太い枝から順に見せる
    if(!stroke && !doomed.length && !lining) for(const m of cutsHere().map(c=>({c,i:cutSpot(B,c).i})).filter(m=>m.i>0 && B.rad[m.i]>.012 && !M.gone?.[B.par[m.i]]).sort((a,b)=>B.rad[b.i]-B.rad[a.i]).slice(0,60))
      handles.push({kind:'cut',cut:m.c,at:M.gone?.[m.i] ? spot(M,B.par[m.i]) : spot(M,m.i),on:cutPlace(m.c)===picked});
  }
  // 節 i がどの枝にあるか
  function limbAt(i){
    const owner=new Map(limbs().flatMap(l=>l.nodes.slice(1).map(k=>[k,l.id])));
    let q=i; while(q>0 && !owner.has(q)) q=live.B.par[q];
    return {id:owner.get(q) ?? null,own:q===i};
  }
  const cutName=(i,all=names())=>{ const {id,own}=limbAt(i), name=all.get(id)?.name ?? '幹'; return own ? name : name+'の小枝'; };
  // 切った後の、おおよそのポリゴン数。残る節と葉の割合から見積もる（130 が渡す、制作用モデルの内訳を使う）
  let weigh=null;
  function weights(w){ weigh=w; if(open_ && tool==='cut') panel(); }
  function weighAfter(list){
    const {B,pack,tree}=live, M=cutView(), off=fallOf(list); let wood=0, woodLeft=0, leaf=0, leafLeft=0;
    for(let i=1;i<B.n;i++) if(!M.gone?.[i]){ wood++; if(!off[i]) woodLeft++; }
    if(pack && P.leaves) for(let j=0;j<pack.count;j++){
      let i=pack.node[j]; while(i>=(tree.liveNodeCount ?? tree.n)) i=tree.par[i];
      const raw=tree.home ? tree.home[i] : i, h=B.to ? B.to[raw] : raw;
      if(h===undefined || h>=B.n || M.gone?.[h]) continue;
      leaf++; if(!off[h]) leafLeft++;
    }
    return weigh.all+weigh.wood*(woodLeft/(wood||1)-1)+weigh.canopy*(leaf ? leafLeft/leaf-1 : 0);   // 苔はほとんどが幹に付くので、減らさない
  }
  const about=n=>'約 '+(+n.toPrecision(3)).toLocaleString('ja-JP');
  function doom(list){
    falling=[]; doomed=list; picked=null;
    if(list.length===1){ const {id}=limbAt(list[0].i); if(id!==null && id!==limb){ limb=id; point=nearPoint(id,.5); } }
    sync();
  }
  function confirmBox(){
    const box=$('confirm'), on=open_ && tool==='cut' && doomed.length>0 && !!live;
    box.hidden=!on; if(!on) return;
    const go=K.button(null,'切る',()=>cutNow(doomed),{icon:'cut',cls:'danger'});
    box.replaceChildren(K.el('p',{},K.el('b',{textContent:doomed.length>1 ? doomed.length+'か所' : cutName(doomed[0].i)}),'を切ります',K.el('span',{className:'sub',innerHTML:'<br>赤い部分がなくなります'})),
      K.el('span',{className:'row'},K.button(null,'やめる',()=>doom([]),{cls:'soft'}),go));
  }
  function cutNow(list){
    const cuts=withCuts(list); doomed=[]; falling=[];
    if(cuts.length>CUT_MAX){ sync(); K.tell('切った所が多すぎて、これ以上は覚えられません'); return; }
    const text=list.length>1 ? list.length+'か所で切りました' : cutName(list[0].i)+'を切りました';
    putCuts(cuts); if(limb && isGone(limb)) limb=limbNow().parent ?? 0;
    preview(); commit(text);
  }
  const isGone=id=>{ const l=limbs().find(l=>l.id===id); return !!l && !!cutView().gone?.[l.nodes[1]]; };
  // 選んだ枝を落としている切り口のうち、いちばん根元に近いものを戻す
  function restoreLimb(){
    const up=new Map(cutsHere().map(c=>[cutSpot(live.B,c).i,c])); let first=null;
    for(let i=limbNow().nodes[1];i>0;i=live.B.par[i]) if(up.has(i)) first=up.get(i);
    if(first) uncut([first]);
  }
  function uncut(list){ const off=new Set(list.map(cutPlace)); if(off.has(picked)) picked=null; putCuts(cutsHere().filter(c=>!off.has(cutPlace(c)))); preview(); commit('切った枝を戻しました'); }
  function cutDown(e){
    if(stroke){ stroke=null; falling=[]; redraw(); return; }   // 2本目の指が触れたら、線をやめて視点を動かす
    if(e.button!==0){ tap=null; return; }
    if(lining) stroke={id:e.pointerId,pts:[[e.clientX,e.clientY]],moved:false};
    else tap=tap ? null : press_(e);
  }
  function cutMove(e){
    if(!stroke){
      if(e.pointerType==='touch' || e.buttons || doomed.length) return;
      const h=lining ? null : handleAt(e), at=h || lining ? null : woodAt(e);
      canvas.style.cursor=lining ? 'crosshair' : h || at ? 'pointer' : '';
      if(at?.i!==falling[0]?.i || at?.u!==falling[0]?.u){ falling=at ? [at] : []; redraw(); }
      return;
    }
    if(e.pointerId!==stroke.id) return;
    const [x,y]=stroke.pts.at(-1);
    if(Math.hypot(e.clientX-x,e.clientY-y)<(stroke.moved ? 4 : 6)) return;
    stroke.moved=true;
    stroke.pts.push([e.clientX,e.clientY]);
    if(!frame_) frame_=requestAnimationFrame(()=>{ frame_=0; if(stroke){ falling=woodAcross(stroke.pts); redraw(); } });
  }
  function lineUp(e){
    if(e.pointerId!==stroke.id) return;
    const s=stroke; stroke=null; falling=[];
    if(e.type!=='pointerup' || !s.moved){ redraw(); return; }
    s.pts.push([e.clientX,e.clientY]);
    const list=woodAcross(s.pts);
    if(!list.length){ redraw(); return tell('線に重なる太い枝がありませんでした。もう一度引いてください'); }
    lining=false; canvas.style.cursor=''; doom(list);
  }
  function cutTap(e){
    const h=handleAt(e);
    if(h && !doomed.length){ picked=cutPlace(h.cut); return sync(); }
    const at=woodAt(e);
    if(!at && woodAt(e,.003)) tell('細い枝は切れません。太い枝を押してください');
    doom(at ? [at] : []);
  }

  /* ---------- 枝を足す ----------
     押した所に、この木の側枝を写して付ける（044-limb-add）。付けた枝は、ほかの主枝と同じ操作で直す */
  const addsHere=()=>branchAddsOf(P), addedNow=()=>{ const l=limb===null ? null : limbNow(); return l?.top ? addsHere().find(e=>e.no===l.added) : null; };
  // 足した枝を除く。その枝に掛けた編集と、その枝に付けた枝も一緒に除く
  function dropAdded(no){
    const off=new Set([no]), of=key=>Math.floor(key/ADD_STEP), mine=e=>e.seed===P.seed;
    for(const e of addsHere()) if(off.has(of(e.on[0]))) off.add(e.no);
    P.branchAdds=P.branchAdds.filter(e=>!(mine(e) && off.has(e.no)));
    P.limbEdits=P.limbEdits.filter(e=>!(mine(e) && off.has(of(e.id))));
    P.limbEdits=P.limbEdits.map(e=>mine(e) && e.seat && off.has(of(e.seat[0])) ? {...e,seat:null} : e).filter(e=>!plain(e));
    putCuts(cutsHere().filter(c=>!off.has(of(c[0]))));
  }
  function growAt(on,no,pick){
    const offers=branchOffers(now(),on,size.value);
    if(!offers.length) return tell('ここには枝を足せません。もう少し太い所を押してください');
    P.branchAdds=[...P.branchAdds,{seed:P.seed,no,...offers[pick(offers)%offers.length],on}];
    const l=limbs().find(l=>l.top && l.added===no);
    limb=l.id; point=nearPoint(limb,.5);
    preview();
    return true;
  }
  function addBranchAt(e){
    const at=woodAt(e,.01); sprout=null;
    if(!at){ redraw(); return tell('幹か枝の上を押してください'); }
    const used=new Set(addsHere().map(e=>e.no)); let no=1;
    while(used.has(no)) no++;
    growing=false;
    if(no>ADD_MAX){ sync(); return tell('足せる枝は、1本の木に '+ADD_MAX+' 本までです'); }
    if(growAt(cutAddress(live.B,at.i,at.u),no,()=>0)) commit('枝を足しました'); else sync();
  }
  // 選んでいる足した枝を、別の枝ぶりに替える。next が偽なら、今の大きさの最初の候補にする
  function swapAdded(next){
    const e=addedNow(); if(!e) return;
    dropAdded(e.no);
    if(growAt(e.on,e.no,list=>next ? list.findIndex(o=>o.yaw===e.yaw && JSON.stringify(o.from)===JSON.stringify(e.from))+1 : 0)) commit('枝ぶりを替えました');
    else { P.branchAdds=[...P.branchAdds,e]; sync(); }
  }
  /* ---------- つかんで動かす ---------- */
  const press_=e=>({id:e.pointerId,x:e.clientX,y:e.clientY,since:performance.now()});
  canvas.addEventListener('pointerdown',e=>{
    if(!open_ || page==='root' || !live || growthShow.running) return;
    if(tool==='cut') return cutDown(e);
    if(e.button===0 && !drag && !tap && onKnob(e)){
      const h=handleAt(e); e.stopImmediatePropagation(); e.preventDefault(); aimed=null;
      if(h.kind==='drop'){ knob=press_(e); return; }
      const o=canvas.getBoundingClientRect(); ranging={id:e.pointerId,side:h.side,span:spanNow(cutView()),x:e.clientX-o.left-h.foot.x,y:e.clientY-o.top-h.foot.y};
      controls.enabled=false; canvas.setPointerCapture(e.pointerId); canvas.style.cursor='grabbing'; redraw(); return;
    }
    if(tool==='bend'){   // 点をつかむのは 155 が先に受け取っている
      const at=plusAt({clientX:e.clientX,clientY:e.clientY,pointerType:e.pointerType,buttons:0});
      if(e.button===0 && at){ e.stopImmediatePropagation(); e.preventDefault(); plus=null; TC.add(at.at,e); } else tap=tap || e.button!==0 ? null : press_(e);
      return;
    }
    if(drag){ e.stopImmediatePropagation(); return; }
    if(e.button!==0){ tap=null; return; }
    let h=growing ? null : handleAt(e); const before=P.limbEdits;
    if(!h){   // マウスでは、線の上を押すと点を足し、そのまま引いて動かせる
      const at=plusAt({clientX:e.clientX,clientY:e.clientY,pointerType:e.pointerType,buttons:0});
      if(at && addPointAt(lineShare(at))){ plus=null; h={kind:'limb',k:point,at:at.at,xy:{x:local(e)[0],y:local(e)[1]},fresh:true}; }
    }
    if(h?.kind==='rim') h={...h,kind:'loop',side:true,id:[h.shell.key,'ring',h.j].join('/')};
    if(!h && page==='crown'){
      // 線もつかめる。指では、視点を回しにくくならないように、選んである線だけ
      const l=lineAt(e);
      if(l && (e.pointerType!=='touch' || same(l.id,loop))) h={kind:'loop',id:l.id,at:l.at};
    }
    if(!h){ tap=tap ? null : press_(e); return; }   // 2本目の指が触れたら選択ではない
    e.stopImmediatePropagation(); e.preventDefault(); tap=null;
    const onLimb=page==='branch';
    if(h.k!==undefined) point=h.k;
    aimed=null;
    if(h.kind==='loop') loop=readLoop(h.id);
    if(h.kind==='pole' && loop?.key!==h.shell.key) loop={key:h.shell.key,kind:'ring',at:h.end ? RINGS-1 : 0};
    const at=new THREE.Vector3(...(h.at ?? gizmo.at)), plane=new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()),at);
    aim(e);
    if(!ray.ray.intersectPlane(plane,hit)) return;
    // 根元と固定した点は動かせないが、押して選ぶことはできる
    const stuck=h.kind==='base' ? '根元は動かせません。太さは変えられます' : h.kind==='seat' && limbOf(limb).hold || h.kind==='limb' && limbOf(limb).points[h.k].pin ? '固定した点です。「固定」を外すと動かせます' : '';
    drag={h,plane,stuck,...press_(e),start:hit.clone(),moved:false,limbs:before,crown:P.crownEdits,
      edit:onLimb ? limbOf(limb) : crownOf(shellOn().key), shell:onLimb ? null : shellOn(), held:h.kind==='seat' && heldSpots(), seats:h.kind==='seat' && !stuck && seatsNow()};
    controls.enabled=false; canvas.setPointerCapture(e.pointerId); canvas.style.cursor='grabbing';
    panel(); redraw();
  },true);
  let frame_=0;
  canvas.addEventListener('pointermove',e=>{
    if(!open_ || page==='root' || !live) return;
    if(tool==='cut') return cutMove(e);
    if(ranging){ if(e.pointerId===ranging.id) setRange(e); return; }
    if(!drag){
      if(tap && Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>6) tap.far=true;
      const add=TC.dragging || knob ? null : plusAt(e) || null;
      if(add || plus){ const left=!add; plus=add; if(add) hover=null; canvas.style.cursor=left ? '' : 'copy'; redraw(); if(add) return; }
      if(tool==='bend'){ if(onKnob(e)) canvas.style.cursor=handleAt(e).kind==='range' ? 'grab' : 'pointer'; return; }
      if(e.pointerType==='touch' || e.buttons) return;
      if(growing){ sprout=woodAt(e,.01); canvas.style.cursor=sprout ? 'pointer' : ''; redraw(); return; }
      const h=handleAt(e), over=h && (h.kind==='limb' || h.kind==='seat') && !h.on ? h.k : null; if(over!==aimed){ aimed=over; redraw(); }
      const next=h ? null : lineAt(e)?.id ?? null;
      canvas.style.cursor=h || (next!==null && page==='crown') ? 'grab' : next!==null ? 'pointer' : '';
      if(next!==hover){ hover=next; redraw(); }
      return;
    }
    if(e.pointerId!==drag.id) return;
    if(!drag.moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4) return;
    if(drag.stuck){ if(!drag.moved) tell(drag.stuck); drag.moved=true; return; }
    aim(e);
    if(!ray.ray.intersectPlane(drag.plane,hit)) return;
    drag.moved=true; drag.to=hit.clone(); drag.at=[e.clientX,e.clientY];
    // 計算は1コマに1回だけ
    if(!frame_) frame_=requestAnimationFrame(()=>{ frame_=0; if(drag?.to) move(); });
  },true);
  canvas.addEventListener('pointerleave',()=>{ if(open_ && !drag && (hover!==null || falling.length || sprout || plus || aimed!==null)){ hover=plus=aimed=null; falling=[]; sprout=null; redraw(); } });
  const fix=(x,[min,max])=>+THREE.MathUtils.clamp(x,min,max).toFixed(4);
  const soft=d=>d===0 ? 1 : ease.value && d===1 ? .45 : ease.value && d===2 ? .1 : 0;
  // 交点の半径に倍率を掛ける。near(j,m) は、つかんだ線や点からの離れ具合による効き（0〜1）
  function swell(e,ratio,near){ e.swell=e.swell.map((r,j)=>r.map((x,m)=>fix(x*ratio**near(j,m),SWELL))); return e; }
  const round_=(a,b)=>{ const d=Math.abs(a-b)%SIDES; return Math.min(d,SIDES-d); };
  const nearLoop=l=>(j,m)=>soft(l.kind==='ring' ? Math.abs(j-l.at) : round_(m,l.at));
  // 輪の高さを変える。隣の輪を追い越さない
  function lift(e,add){
    const y=e.rise.map((r,j)=>RING_T[j]+r+add(j)), gap=.02;
    const mid=y.map((_,j)=>j).sort((a,b)=>add(b)-add(a) || a-b);
    // 大きく動かした輪を優先し、ほかの輪を押しのける
    for(const at of [mid.reduce((a,b)=>Math.abs(add(b))>Math.abs(add(a)) ? b : a)]){
      for(let j=at+1;j<y.length;j++) y[j]=Math.max(y[j],y[j-1]+gap);
      for(let j=at-1;j>=0;j--) y[j]=Math.min(y[j],y[j+1]-gap);
    }
    e.rise=y.map((v,j)=>fix(v-RING_T[j],RISE)); return e;
  }
  function move(){
    const {h,start,to}=drag, d=to.clone().sub(start); let facing=false;
    if(h.kind==='limb'){
      const l=limbNow(); if(!l) return;
      const step=d.toArray(), part=limbPull(drag.edit.points,h.k,pull);
      putLimb({...drag.edit,points:drag.edit.points.map((q,k)=>({...q,move:q.move.map((x,c)=>fix(x+step[c]*part[k]/l.length,[-3,3]))}))});
    } else if(h.kind==='thick' || h.kind==='sharp'){
      // つまみの向きに引いた長さを、輪の大きさか、角ばりのつまみの位置に直す
      const out=(drag.at[0]-drag.x)*h.way.x+(drag.at[1]-drag.y)*h.way.y, e=structuredClone(drag.edit), q=e.points[point];
      if(h.kind==='sharp') q.sharp=fix(q.sharp+out/limbMarks.TRACK,[0,1]);
      else { const from=q ? q.thick : e.foot, to=+THREE.MathUtils.clamp(from+out/h.base/(limbMarks.ring(1)-limbMarks.ring(0)),...POINT_THICK).toFixed(2); if(q) q.thick=to; else e.foot=to; }
      putLimb(e);
    } else if(h.kind==='seat'){
      const seat=seatAt(drag.at);
      if(!seat) return;
      putLimb({...drag.edit,seat}); holdSpots(drag.held);
    } else {
      const s=drag.shell, e=structuredClone(drag.edit), look_=drag.plane.normal;
      const flat=u=>u.clone().addScaledVector(look_,-u.dot(look_)), up=flat(new THREE.Vector3(0,1,0));
      if(h.kind==='pole'){
        const dy=d.dot(up)/Math.max(.1,up.lengthSq())/s.height;
        // 端を動かすと、反対の端へ向かって弱くなりながら、輪も付いてくる
        putCrown(lift(e,j=>dy*(h.end ? RING_T[j] : 1-RING_T[j])**2));
      } else {
        // つかんだ所の外向きの動きを半径に、残りの縦の動きを輪の高さにする
        const out=new THREE.Vector3(h.at[0]-s.center[0],0,h.at[2]-s.center[1]), r=out.length()||1, side=flat(out.divideScalar(r)), l2=side.lengthSq();
        const ring=h.kind==='loop' && loop.kind==='ring';
        const far=l2>.08 ? d.dot(side)/l2 : 0, rest=d.clone().addScaledVector(side,-far);
        const near=h.kind==='knot' ? (j,m)=>soft(Math.abs(j-h.j))*soft(round_(m,h.m)) : nearLoop(loop);
        // 正面を向いた点は、外向きと奥行きの区別がつかないので動かさない
        facing=l2<=.08 && !ring;
        swell(e,Math.max(.05,(r+far)/r),near);
        const dy=ring && !h.side && up.lengthSq()>.05 ? rest.dot(up)/up.lengthSq()/s.height : 0;
        putCrown(ring ? lift(e,j=>dy*soft(Math.abs(j-1-loop.at))) : e);
      }
    }
    preview(); panel();
    if(facing) $('msg').textContent='ここは正面を向いています。視点を回して、横から引いてください';
  }
  // 選んでいる枝の付け根を付けられる所。引いている間は、つかんだときの形で選ぶ
  function seatsNow(){
    const B=live.B, M=now(), ok=seatSpots(B,limbNow().start);
    for(let i=1;i<B.n;i++) if(M.gone?.[i]) ok[i]=0;
    return {B,M,ok,at:spot(M,limbNow().nodes[0])};
  }
  // 画面で押している所にいちばん近い、付けられる所。重なって見える枝では、今の付け根に近い方を選ぶ
  function seatAt([x,y]){
    const s=drag.seats, {at}=project(s.M,s.B); let near=Infinity, best=null;
    for(let i=1;i<s.B.n;i++){
      const a=3*s.B.par[i], b=3*i;
      if(!s.ok[i] || at[a+2]<.05 || at[b+2]<.05) continue;
      const dx=at[b]-at[a], dy=at[b+1]-at[a+1], u=THREE.MathUtils.clamp(((x-at[a])*dx+(y-at[a+1])*dy)/((dx*dx+dy*dy)||1),0,1), here=spot(s.M,i);
      const gap=Math.hypot(at[a]+dx*u-x,at[a+1]+dy*u-y)+4*Math.hypot(...here.map((v,c)=>v-s.at[c]));
      if(gap<near){ near=gap; best={i,u:depthMix(u,at[a+2],at[b+2]),here}; }
    }
    if(!best) return null;
    s.at=best.here;
    return cutAddress(s.B,best.i,best.u);
  }
  // 点の今の位置。付け根・向き・長さを変えたあと、固定した点とその先を holdSpots で元の位置へ戻す。手前の点は、付け根に近いほど付け根と一緒に動く
  function heldSpots(){ const l=limbNow(), M=now(), {points}=limbOf(limb); return points.some(q=>q.pin) ? points.map(q=>along(l,M,q.at)) : null; }
  function holdSpots(held){
    if(!held) return;
    const first=limbOf(limb).points.find(q=>q.pin).at, start=heldSpots();
    const goal=held.map((to,k)=>{ const w=Math.min(1,limbOf(limb).points[k].at/first); return start[k].map((x,c)=>x+(to[c]-x)*w); });
    for(let pass=0;pass<2;pass++){
      const e=limbOf(limb), l=limbNow(), M=now();
      goal.forEach((to,k)=>{ const at=along(l,M,e.points[k].at); e.points[k].move=e.points[k].move.map((x,c)=>fix(x+(to[c]-at[c])/l.length,[-3,3])); });
      putLimb(e);
    }
  }
  const spotFree=t=>!!limbPointAdd(limbOf(limb).points,t);
  // 割合 t の所に点を足して選ぶ。足せたら真
  function addPointAt(t){
    const e=limbOf(limb), points=limbPointAdd(e.points,t,e.foot,limbRoot(live.B,limbNow()));
    if(!points){ tell(e.points.length>=LIMB_POINTS ? '点は1本の枝に '+LIMB_POINTS+' 個までです' : '点の間が狭いので、ここには足せません'); return false; }
    point=points.findIndex(q=>q.at===+t.toFixed(4)); putLimb({...e,points}); return true;
  }
  // 点を足しただけなら、まだ動かしていない枝の形は変わらないので、木を作り直さない
  function pointAdded(){
    const e=limbOf(limb);
    if([e.foot,...e.points.map(q=>q.thick)].some(x=>x!==1) || e.points.some(q=>q.move.some(Boolean))) return commit('点を足しました');
    editHistory.record(); sync(); tell('点を足しました');
  }
  // 選んでいる点と、その次の点の真ん中に点を足す
  function addPoint(){
    const at=[0,...limbOf(limb).points.map(q=>q.at)], k=Math.min(point+1,at.length-2);
    if(addPointAt((at[k]+at[k+1])/2)) pointAdded();
  }
  function dropPoint(){
    const e=limbOf(limb), points=limbPointDrop(e.points,point,limbRoot(live.B,limbNow())); if(!points) return;
    point=Math.min(point,points.length-1); putLimb({...e,points}); preview(); commit('点を消しました');
  }

  // 指で全体調整の線を押したとき
  function bendTap(e){ const h=lineAt(e); if(h) TC.add(h.at); }
  function stopDrag(keep){
    plus=knob=null; ranging=null;
    stroke=null; falling=[];
    const d=drag; drag=null; cancelAnimationFrame(frame_); frame_=0;
    controls.enabled=true; canvas.style.cursor='';
    if(d && canvas.hasPointerCapture(d.id)) canvas.releasePointerCapture(d.id);
    if(!d || (keep && (d.to || d.h.fresh))) return d;
    P.limbEdits=d.limbs; P.crownEdits=d.crown;
    if(d.to) treePreview.end(false);
    return d;
  }
  // 選んでいる点を消す（「消す」のつまみと Delete キー）
  const removeSpot=()=>tool==='bend' ? TC.drop() : dropPoint();
  function finish(e){
    if(stroke) return lineUp(e);
    if(ranging && e.pointerId===ranging.id){ ranging=null; controls.enabled=true; canvas.style.cursor=''; if(canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId); redraw(); return; }
    if(knob && e.pointerId===knob.id){ const k=knob; knob=null; if(e.type==='pointerup' && drop && Math.hypot(e.clientX-k.x,e.clientY-k.y)<16) removeSpot(); return; }
    if(tap && e.pointerId===tap.id){
      const t=tap; tap=null;
      // 長く押した後や視点を回した後は、選択を変えない
      if(open_ && e.type==='pointerup' && !t.far && Math.hypot(e.clientX-t.x,e.clientY-t.y)<6 && performance.now()-t.since<450) tool==='cut' ? cutTap(e) : tool==='bend' ? bendTap(e) : growing ? addBranchAt(e) : chooseAt(e);
    }
    if(!drag || e.pointerId!==drag.id) return;
    const up=e.type==='pointerup';
    if(up && drag.to) move();
    const d=stopDrag(up);
    if(d.to && up) return commit();
    if(up && d.h.fresh) return pointAdded();
    // つまみを動かさずに離したとき、押した所により近い別の枝があれば、その枝を選ぶ
    if(up && !d.moved && page==='branch'){
      const l=lineAt(e), [x,y]=local(e), off=Math.hypot(d.h.xy.x-x,d.h.xy.y-y);
      if(l && l.id!==limb && off>9 && l.d<off) return chooseAt(e);
      // 指では点を広めにつかめるので、点と点の間を押したときは、点を足したいものとみなす
      if(l && d.h.kind==='limb' && l.id===limb && e.pointerType==='touch' && off>POINT_TAP && l.d<off) return chooseAt(e);
    }
    sync();
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type,finish,true);

  /* ---------- 動かしている間の簡易表示 ---------- */
  function preview(){
    const {tree,pack,roots}=live, M=now(), C=live.Q || live.raw, B=M.B || M, spotOf=(S,i)=>S.B?.to ? S.B.to[i] : i, m=new Float32Array(B.n*16+roots.length); let k=0;
    for(let i=1;i<B.n;i++){
      if(M.gone?.[i]) continue;
      const q=B.par[i], dx=M.px[i]-M.px[q], dy=M.py[i]-M.py[q], dz=M.pz[i]-M.pz[q];
      if(dx*dx+dy*dy+dz*dz>1e-10) segmentMatrix(m,k++,M.px[q],M.py[q],M.pz[q],dx,dy,dz,Math.max(M.rad[i],.003));
    }
    m.set(roots,k*16);
    // 葉は、付いている節と同じだけ動かす。なくなった枝の葉は大きさを0にする
    let leaves=null;
    if(P.leaves && pack && !leavesVeiled()){
      leaves=pack.m.slice();
      for(let j=0;j<pack.count;j++){
        let i=pack.node[j];
        while(i>=(tree.liveNodeCount ?? tree.n)) i=tree.par[i];   // 古木の表現で足した小枝は、元の枝に合わせる
        const raw=tree.home ? tree.home[i] : i, h=spotOf(M,raw), c=spotOf(C,raw), o=j*16;
        if(h===undefined || h>=B.n || M.gone?.[h] || (j*.618034)%1>=(M.gain?.[h] ?? 1)/((C.gain?.[c] ?? 1) || 1)) leaves.fill(0,o,o+12);
        else { leaves[o+12]+=M.px[h]-C.px[c]; leaves[o+13]+=M.py[h]-C.py[c]; leaves[o+14]+=M.pz[h]-C.pz[c]; }
      }
    }
    treePreview.live({matrices:m.subarray(0,k*16+roots.length),count:k+roots.length/16,top:live.top,radius:live.radius,leaves,base:live.base});
    redraw(M);
  }

  /* ---------- 道具 ---------- */
  const TOOLS={bend:['全体調整','shape','木全体を曲げる線を出す'],move:['詳細調整','move','点をつかんで、幹や枝を1本ずつ直す'],cut:['剪定','cut','枝を切る']}, toolBtn={};
  for(const [id,[text,icon,title]] of Object.entries(TOOLS)) toolBtn[id]=K.button($('tools'),text,()=>use(id),{icon,title,cls:id==='cut' ? 'cutter' : ''});
  const lineBtn=K.button($('tools'),'線で切る',()=>{ lining=!lining; doomed=[]; falling=[]; sync(); if(lining) tell('木の上に線を引くと、重なった太い枝をまとめて切ります'); },{icon:'line',title:'引いた線に重なる枝をまとめて切る',cls:'cutter'});
  function use(id){
    stopDrag(false);
    tool=id; hover=aimed=null; tap=null; lining=growing=false; doomed=[]; sprout=null;
    if(id==='bend') limb=null;
    sync();
  }

  /* ---------- 設定欄 ---------- */
  const state={length:1,thick:1,turn:0,bloom:1,twig:1,spotThick:1,spotSharp:0,bendThick:1,bendSharp:0,years:0,wide:1,high:0,leaf:1,...Object.fromEntries(Array.from({length:RINGS},(_,j)=>['ring'+j,1]))};
  const ease={value:true}, ctls=[], rate={min:0,max:1,step:.01,unit:100,normal:1};
  let sliding=false;   // スライダーを動かしている間は、設定欄を書き直さない（つまみの値が、離す前に確定してしまうため）
  // スライダーは、動かしている間も形を見せる。離したときに1手として残す
  function live_(parent,key,label,write,{min,max,step,unit,normal,cls}){
    let from=null;
    const put=x=>{ from??=[P.limbEdits,P.crownEdits]; [P.limbEdits,P.crownEdits]=from; write(x); };
    const c=K.slider(parent,state,key,{min,max,step,unit,label,cls,def:()=>normal,
      onDrag:x=>{ sliding=x!==null; if(x===null){ if(from) treePreview.end(false); from=null; return; } if(live){ put(x); preview(); } },
      onChange:x=>{ sliding=false; put(x); from=null; commit(); }});
    ctls.push(c); return c;
  }
  const small=(parent,text,icon,fn)=>K.button(parent,text,fn,{icon,cls:'soft'});
  // 同じ中身のときは作り直さない（押したボタンが消えて、キーボードの位置が外れないように）
  const made=new WeakMap(), refill=(box,key,build)=>{ key=JSON.stringify(key); if(made.get(box)!==key){ made.set(box,key); box.replaceChildren(...build()); } };

  // 詳細調整
  const tip=K.el('p'), tipBox=K.el('div',{className:'set'},tip);
  const goneBox=K.el('div',{className:'set'},K.el('p',{textContent:'この枝は、切ってなくなっています。'})); K.button(goneBox,'切った枝を戻す',restoreLimb,{icon:'undo'});
  const stepRow=K.el('div',{className:'row'}), stepBox=K.el('div',{className:'set phone'},stepRow);   // スマホには左の一覧がないので、となりの枝へ移るボタンを置く
  const beside_=d=>{ const all=names(), kids=all.get(all.get(limb).up)?.kids ?? [limb]; choose(kids[(kids.indexOf(limb)+d+kids.length)%kids.length]); };
  small(stepRow,'前の枝','',()=>beside_(-1)); const upBtn=small(stepRow,'付け根側','undo',()=>choose(names().get(limb).up)); small(stepRow,'次の枝','',()=>beside_(1));
  const limbBox=K.el('div');
  branchUI.append(tipBox,goneBox,stepBox,limbBox);
  const spots=K.group(limbBox,'操作点'), dotRow=K.el('div',{className:'dots',role:'group'}), spotBtns=K.el('div',{className:'two'});
  dotRow.setAttribute('aria-label','操作点'); spots.append(dotRow,spotBtns,K.el('p',{className:'sub',textContent:'木の上で、選んだ線を押すと点が増えます。点のそばの「消す」で減らせます。'}));
  const addBtn=small(spotBtns,'点を足す','plus',addPoint), dropBtn=small(spotBtns,'点を消す','minus',dropPoint);
  const pinCtl=K.toggle(spots,{get value(){ const e=limb===null || !live ? null : limbOf(limb); return !!e && (point<0 ? e.hold : e.points[point]?.pin); },set value(on){ const e=limbOf(limb); if(point<0) e.hold=on; else e.points[point].pin=on; putLimb(e); }},'value',
    {label:'この点を固定',onChange:()=>{ editHistory.record(); sync(); }}); ctls.push(pinCtl);
  // 動く範囲の設定欄。詳細調整と全体調整で同じ形にする。0% は、隣の点を動かさない
  function pullBox(parent,state){
    const box=K.group(parent,'点を引いたときに動く範囲'), side=(key,label)=>K.slider(box,state,key,{min:0,max:100,step:1,label,def:()=>50,onDrag:x=>{ if(x!==null){ state[key]=x; redraw(); } },onChange:()=>redraw()});
    box.append(K.el('p',{className:'sub',textContent:'橙の帯が太い所ほど、点と一緒に大きく動きます。帯の端の丸いつまみを引くと、範囲が変わります。'}));
    const back=side('back','付け根側（%）'), carry=K.toggle(box,state,'carry',{label:'先はすべて一緒に動かす',onChange:()=>{ redraw(); panel(); }}), front=side('front','先側（%）');
    ctls.push(back,carry,front,{update(){ front.show(!state.carry); }});
  }
  pullBox(limbBox,pull);
  const here=K.group(limbBox,'この点'), onSpot=f=>{ const e=limbOf(limb); f(e,e.points[point]); putLimb(e); }, spotWide={...rate,min:POINT_THICK[0],max:POINT_THICK[1],cls:'thick'};
  live_(here,'spotThick','太さ',x=>onSpot((e,q)=>{ if(q) q.thick=x; else e.foot=x; }),spotWide);
  const sharpCtl=live_(here,'spotSharp','角ばり',x=>onSpot((e,q)=>{ q.sharp=x; }),{...rate,normal:0,cls:'sharp'});
  const whole=K.group(limbBox,'枝全体'), eachLimb=f=>{ const held=heldSpots(); putLimb(f(limbOf(limb))); holdSpots(held); };
  live_(whole,'length','長さ',x=>eachLimb(e=>({...e,length:x})),{...rate,min:.4,max:1.8});
  // 幹の太さは「幹の形」、木全体の葉の量は「木全体」で変える
  const limbOnly=[live_(whole,'thick','太さ',x=>eachLimb(e=>({...e,thick:x})),{...rate,min:.4,max:2.5}),
    live_(whole,'bloom','葉の量',x=>eachLimb(e=>({...e,leaf:x})),{...rate,max:2}),live_(whole,'twig','小枝の量',x=>eachLimb(e=>({...e,twig:x})),rate)];
  const turnCtl=live_(whole,'turn','付け根の向き（°）',x=>eachLimb(e=>({...e,turn:x})),{min:-180,max:180,step:5,normal:0});
  // 足した枝
  const size={value:ADD_SIZE['ふつう']}, ownBox=K.group(limbBox,'足した枝'); limbBox.prepend(ownBox);
  ctls.push(K.choice(ownBox,size,'value',{label:'大きさ',options:ADD_SIZE,onChange:()=>swapAdded(false)}));
  const ownBtns=K.el('div',{className:'two'}); ownBox.append(ownBtns);
  small(ownBtns,'別の枝ぶり','dice',()=>swapAdded(true)); small(ownBtns,'枝を消す','x',()=>{ const e=addedNow(); if(!e) return; limb=limbNow().parent ?? 0; point=0; dropAdded(e.no); preview(); commit('足した枝を消しました'); });
  const lastBox=K.group(branchUI);
  const growBtn=K.button(lastBox,'枝を足す',()=>{ growing=!growing; sprout=null; sync(); if(growing) tell('枝を足したい所を、幹か枝の上で押してください'); },{icon:'plus'});
  const limbReset=K.button(lastBox,'元の形に戻す',()=>{ P.limbEdits=P.limbEdits.filter(e=>!(e.seed===P.seed && e.id===limb)); point=nearPoint(limb,.5); commit('枝を元の形に戻しました'); },{icon:'back'});

  // 全体調整（線と点は 155）
  const bendBox=K.group(branchUI);
  bendBox.append(K.el('p',{className:'sub',textContent:'木の真ん中の線の点を引くと、枝葉ごと木全体が曲がります。点を押すと、その点の太さと角ばりを変えられます。線を押すと点が増え、点のそばの「消す」で減ります。'}));
  const bendSpot=K.el('div',{className:'set'},K.el('h3',{textContent:'この点'}));
  const bendSlider=(key,name,label,opt)=>{
    let before;   // 動かす前の値。元の値で離したときに戻す
    const c=K.slider(bendSpot,state,key,{...opt,label,def:()=>opt.normal,
      onDrag:x=>{ sliding=x!==null; if(x===null){ if(before!==undefined){ P.trunkProfile=before; treePreview.end(false); } before=undefined; return; } if(before===undefined) before=P.trunkProfile; TC.setSpot(name,x*100); if(P.trunkCurveMode!=='guide') treePreview.request({useTrunkCurve:true}); },
      onChange:x=>{ sliding=false; before=undefined; TC.setSpot(name,x*100); TC.regrow(); }});
    ctls.push(c); return c;
  };
  bendSlider('bendThick','thick','太さ',spotWide); const bendSharp=bendSlider('bendSharp','sharp','角ばり',{...rate,normal:0,cls:'sharp'});
  bendBox.append(bendSpot); pullBox(bendBox,TC.pull); bendBox.append($('tcpanel'));
  TC.onDraw=rootEditor.onDraw=()=>{ if(open_){ redraw(); panel(); } };
  branchUI.append(trunkUI);

  // 剪定
  const cutBox=K.el('div'); branchUI.append(cutBox);
  const cutTip=K.el('p'); K.group(cutBox).append(cutTip);
  const weighBox=K.group(cutBox,'ポリゴン数'), weighTable=K.el('table'); weighBox.append(weighTable);
  const sawBox=K.group(cutBox,'切り口');
  ctls.push(K.choice(sawBox,look,'saw',{options:{'自然に折る':false,'のこぎり':true},onChange:()=>{ if(cutsHere().length){ putCuts(cutsHere()); commit(); } }}));
  const cutList=K.group(cutBox,'切った枝'), cutRows=K.el('div',{className:'stack'}); cutList.append(cutRows);
  const cutYears=K.slider(cutList,state,'years',{min:0,max:CUT_YEARS,step:1,label:'すべての切り口の年数',def:()=>0,onChange:y=>{ putCuts(cutsHere().map(c=>c.with(2,y))); commit(); }}); ctls.push(cutYears);
  K.button(cutList,'切った枝をすべて戻す',()=>uncut(cutsHere()),{icon:'undo'});
  function cutRow({c,name}){
    const row=K.el('div',{className:'cutrow'+(cutPlace(c)===picked ? ' on' : '')},K.el('span',{textContent:name}),K.button(null,'戻す',()=>uncut([c]),{icon:'undo',cls:'soft'}));
    if(SPROUT[P.species]){
      const out=K.el('output',{textContent:c[2]+' 年'}), range=K.el('input',{type:'range',min:0,max:CUT_YEARS,step:1,value:c[2]}), fill=()=>range.style.setProperty('--v',100*range.value/CUT_YEARS+'%'); fill();
      range.oninput=()=>{ out.textContent=range.value+' 年'; fill(); };
      range.onchange=()=>{ putCuts(cutsHere().map(x=>cutPlace(x)===cutPlace(c) ? x.with(2,+range.value) : x)); commit(); };
      row.append(K.el('label',{},'切ってから',range,out));
    }
    return row;
  }
  function cutPanel(){
    const {B}=live, cuts=cutsHere(), all=names();
    cutTip.textContent=doomed.length ? '赤い部分がなくなります。画面の下の「切る」で確定します。' : lining ? '木の上に線を引いてください。線と重なった太い枝を、まとめて切ります。' : '切りたい所で、枝を押します。まとめて切るときは「線で切る」を押します。';
    weighBox.hidden=!weigh?.all;
    if(weigh?.all) refill(weighTable,[weigh,doomed],()=>[['いま',weigh.all.toLocaleString('ja-JP')],...doomed.length ? [['切った後',about(weighAfter(doomed))]] : []].map(([a,b])=>K.el('tr',{},K.el('td',{textContent:a}),K.el('td',{textContent:b}))));
    look.saw=P.branchCuts.find(e=>e.seed===P.seed)?.saw ?? look.saw;
    cutList.hidden=!cuts.length;
    const rows=cuts.map(c=>({c,i:cutSpot(B,c).i})).sort((a,b)=>(B.rad[b.i] ?? 0)-(B.rad[a.i] ?? 0)).slice(0,40).map(({c,i})=>({c,name:i>0 ? cutName(i,all) : 'この樹齢にはない枝'}));
    refill(cutRows,[rows,picked,P.species],()=>[...rows.map(cutRow),...cuts.length>40 ? [K.el('p',{className:'sub',textContent:'ほか '+(cuts.length-40)+'か所'})] : []]);
    if(picked) cutRows.querySelector('.on')?.scrollIntoView({block:'nearest'});
    state.years=Math.max(0,...cuts.map(c=>c[2]));
    cutYears.show(!!SPROUT[P.species] && cuts.length>1);
  }

  // 樹冠
  const RING_NAME=['下端','下','中ほど','上','上端'], crownPick=K.el('div',{className:'chips phone'}), crownBox=K.group(crownEditUI), crownTip=K.el('p',{className:'sub'}); crownBox.append(crownPick,crownTip);
  const inLoop=(j,m)=>loop.kind==='ring' ? j===loop.at : m===loop.at, average=a=>a.reduce((s,x)=>s+x,0)/a.length;
  const meanSwell=e=>average(e.swell.flatMap((r,j)=>r.filter((_,m)=>inLoop(j,m)))), swellOf={...rate,min:SWELL[0],max:SWELL[1]};
  for(let j=RINGS-1;j>=0;j--) live_(crownBox,'ring'+j,RING_NAME[j]+'の幅',x=>{ const e=crownOf(shellOn().key); putCrown(swell(e,x/average(e.swell[j]),nearLoop({kind:'ring',at:j}))); },swellOf);
  K.toggle(crownBox,ease,'value',{label:'隣の線も少し付いてくる'});
  const loopBox=K.group(crownEditUI,'選んだ線'), loopName=loopBox.firstChild;
  const wideCtl=live_(loopBox,'wide','張り出し',x=>{ const e=crownOf(loop.key); putCrown(swell(e,x/meanSwell(e),nearLoop(loop))); },swellOf);
  const highCtl=live_(loopBox,'high','高さ',x=>{ const e=crownOf(loop.key), add=x-e.rise[loop.at+1]; putCrown(lift(e,j=>add*soft(Math.abs(j-1-loop.at)))); },{...rate,min:-.4,max:.4,normal:0});
  const loopReset=K.button(loopBox,'この線を元に戻す',()=>{
    const e=crownOf(loop.key); e.swell=e.swell.map((r,j)=>r.map((x,m)=>inLoop(j,m) ? 1 : x));
    putCrown(loop.kind==='ring' ? lift(e,j=>j-1===loop.at ? -e.rise[j] : 0) : e); commit();
  },{icon:'back'});
  const crownLast=K.group(crownEditUI);
  const leafCtl=live_(crownLast,'leaf','葉の量',x=>{ const s=shellOn(); if(s) putCrown({...crownOf(s.key),leaf:x}); },{...rate,max:2});
  const crownReset=K.button(crownLast,'樹冠の形を元に戻す',()=>{ P.crownEdits=P.crownEdits.filter(e=>e.seed!==P.seed); commit('樹冠の形を元に戻しました'); },{icon:'back'});
  function pickShell(key){ shell=key; loop=null; sync(); }
  function crownPanel(){
    const list=shells(), s=shellOn(), e=crownEdit(s.key) || crownBlank(P.seed,s.key);
    crownTip.textContent='木を囲む線の丸を左右へ引くと、その高さの幅が変わります。線を押すと、ほかの向きの点も出ます。'+(list.length>1 ? '離れた枝の葉は、その線を押しても選べます。' : '');
    crownPick.hidden=list.length<2;
    refill(crownPick,[crowns(),s.key],()=>crowns().map(c=>{ const b=K.button(null,c.name,()=>pickShell(c.key),{cls:''}); b.setAttribute('aria-pressed',String(c.key===s.key)); return b; }));
    e.swell.forEach((r,j)=>{ state['ring'+j]=average(r); }); state.leaf=e.leaf;
    leafCtl.name(P.species==='サクラ' && P.blossom ? '花の量' : '葉の量');
    loopBox.hidden=!loop;
    if(loop){
      const ring=loop.kind==='ring'; loopName.textContent=ring ? '選んだ線：'+RING_NAME[loop.at] : '選んだ線：縦の線';
      state.wide=meanSwell(e); state.high=e.rise[loop.at+1] ?? 0; wideCtl.show(!ring); highCtl.show(ring);
      loopReset.show(e.swell.some((r,j)=>r.some((x,m)=>inLoop(j,m) && x!==1)) || ring && e.rise[loop.at+1]!==0);
    }
    crownReset.show(P.crownEdits.some(e=>e.seed===P.seed));
  }

  function branchPanel(){
    const all=names(), l=limb===null ? null : limbNow(), gone=!!l && isGone(limb), moving=tool==='move', on=moving && !!l && !gone;
    tipBox.hidden=!moving || !!l && !growing; goneBox.hidden=!moving || !gone; stepBox.hidden=!on || !!l.trunk || growing; limbBox.hidden=!on || growing;
    bendBox.hidden=tool!=='bend'; cutBox.hidden=tool!=='cut'; lastBox.hidden=!moving; trunkUI.hidden=!(tool==='bend' || on && l.trunk && !growing);
    tip.textContent=!live ? '木を作っています…' : growing ? '枝を足したい所を、幹か枝の上で押してください。この木の枝ぶりに合わせた枝が付きます。' : '木の上で、幹か枝を押して選びます。何もない所を短く押すと、選択が外れます。';
    growBtn.lastChild.textContent=growing ? '枝を足すのをやめる' : '枝を足す'; growBtn.disabled=!live;
    limbReset.show(on && !!limbEdit(limb) && !growing);
    if(tool==='cut' && live) cutPanel();
    if(tool==='bend'){ const s=TC.spot(); bendSpot.hidden=!s; if(s){ state.bendThick=s.thick/100; state.bendSharp=(s.sharp ?? 0)/100; bendSharp.show(s.sharp!==null); } }
    if(!on) return;
    const e=limbOf(limb), seat=l.trunk || seatFree(live.B,limb); point=THREE.MathUtils.clamp(point,seat ? -1 : 0,e.points.length-1);
    const q=e.points[point], last=e.points.length-1, free=l.trunk ? '根元' : '付け根';
    upBtn.lastChild.textContent=all.get(all.get(limb).up)?.name ?? '幹';
    refill(dotRow,[limb,point,seat,e.hold,e.points.map(q=>q.pin)],()=>[...seat ? [-1] : [],...e.points.keys()].map(k=>{
      const b=K.el('button',{type:'button',className:k<0 ? e.hold ? 'pin' : 'seat' : e.points[k].pin ? 'pin' : '',onclick:()=>{ point=k; sync(); dotRow.querySelector('[aria-pressed=true]')?.focus(); }},K.el('i'));
      b.setAttribute('aria-pressed',String(k===point)); b.title=k<0 ? free : k===last ? '先の点' : '点 '+(k+1); b.setAttribute('aria-label',b.title); return b;
    }));
    addBtn.disabled=e.points.length>=LIMB_POINTS; dropBtn.disabled=point<0 || point===last; pinCtl.show(!(point<0 && l.trunk));
    here.firstChild.textContent=point<0 ? free : 'この点'; state.spotThick=q ? q.thick : e.foot; state.spotSharp=q?.sharp ?? 0; sharpCtl.show(!!q && point!==last);
    whole.firstChild.textContent=l.trunk ? '幹全体' : '枝全体';
    state.length=e.length; state.thick=e.thick; state.turn=e.turn; state.bloom=e.leaf; state.twig=e.twig;
    for(const c of limbOnly) c.show(!l.trunk); limbOnly[1].name(P.species==='サクラ' && P.blossom ? '花の量' : '葉の量');
    turnCtl.show(!l.trunk && seat && !e.hold); ownBox.hidden=!addedNow();
  }
  function panel(){
    if(!open_ || sliding) return;
    if(page==='branch') branchPanel(); else if(page==='crown' && live) crownPanel();
    for(const c of ctls) c.update();
  }

  /* ---------- 開く・閉じる ---------- */
  // 「線で切る」を押してから線を引き終えるまでは、左ドラッグと1本指を線に使い、視点は右ドラッグと2本指で動かす
  const LEFT=controls.mouseButtons.LEFT, RIGHT=controls.mouseButtons.RIGHT, ONE=controls.touches.ONE;
  function steer(){
    const on=open_ && lining;
    controls.mouseButtons.LEFT=on ? null : LEFT; controls.mouseButtons.RIGHT=on ? THREE.MOUSE.ROTATE : RIGHT; controls.touches.ONE=on ? null : ONE;
  }
  function bar(){
    $('tools').hidden=!open_ || page!=='branch';
    for(const id of Object.keys(TOOLS)) toolBtn[id].setAttribute('aria-pressed',String(tool===id));
    lineBtn.hidden=tool!=='cut'; lineBtn.setAttribute('aria-pressed',String(lining));
    confirmBox();
  }
  function sync(){
    if(!open_) return;
    if(live){   // 樹齢などを変えて、選んでいた枝や線がなくなった
      if(limb!==null && !limbNow()) limb=null;
      if(loop && !shells().some(s=>s.key===loop.key)) loop=null;
      if(picked && !cutsHere().some(c=>cutPlace(c)===picked)) picked=null;
    }
    steer(); bar();
    if(page==='branch' && tool==='bend' && live) TC.open(); else TC.close();
    if(page==='root') rootEditor.open(live); else rootEditor.close();
    group.visible=page!=='root';
    redraw(live && cutView()); panel();
    if(page==='branch') UI.title(tool==='cut' ? '剪定' : tool==='bend' ? '全体調整' : growing ? '枝を足す' : limb===null ? '枝を選ぶ' : live ? names().get(limb)?.name ?? '枝' : '枝');
    if(page==='crown') UI.title(live && shells().length>1 ? crowns().find(c=>c.key===shellOn().key).name : '樹冠');
    UI.outline();
  }
  // part：枝の番号（0 が幹）。省くと、選択を外す。樹冠では、直す樹冠の番号
  function open(next,part){
    stopGrowth(); stopDrag(false);
    open_=true; hover=null; tap=null; doomed=[]; lining=growing=false;
    if(next!==page || part!==undefined && tool==='bend') tool='move';
    page=next; if(page==='crown' && part!==undefined){ shell=part; loop=null; }
    if(page==='branch'){ if(part!==undefined && part!==limb && live && limbs().some(l=>l.id===part)) point=nearPoint(part,.5); limb=part ?? null; }
    sync();
  }
  function resume(){ open_=true; sync(); }
  function close(){
    stopDrag(false);
    open_=false; hover=null; tap=null; sprout=null; doomed=[]; lining=growing=false; group.visible=false; canvas.style.cursor='';
    TC.close(); rootEditor.close(); steer(); bar(); limbMarks.clear();
  }
  // 樹種・樹齢・シードが変わるとき。選択を外し、新しい骨格ができるまで表示を消す
  function reset(){
    stopDrag(false); canvas.style.cursor='';
    limb=null; loop=null; shell=0; live=null; hover=null; growing=lining=false; sprout=null; doomed=[]; picked=null;
    TC.close();
    if(open_) sync(); else { rootEditor.close(); UI.outline(); }
  }
  // 戻す・やり直すのあと
  function synced(){ doomed=[]; TC.synced(); if(open_) sync(); else UI.outline(); }
  function leave(){ if(open_) UI.go('tree'); }
  addEventListener('keydown',e=>{
    if(!open_ || drag || e.target.closest?.('input:not([type=range]):not([type=checkbox]),select,textarea,dialog,[role=alertdialog]')) return;
    if((e.key==='Delete' || e.key==='Backspace') && drop && page==='branch' && !e.target.closest?.('button')){ e.preventDefault(); return removeSpot(); }
    if(e.key==='Enter' && doomed.length && e.target===document.body) return cutNow(doomed);
    if(e.key!=='Escape') return;
    if(doomed.length) doom([]); else if(lining || growing){ lining=growing=false; sprout=null; sync(); }
    else if(tool!=='move') use('move'); else if(page==='crown' ? loop : limb!==null) choose(null);
  });
  return { grown, open, bendTap, onKnob, POINT_TAP, resume, close, use, reset, synced, leave, weights,
    // 試作版や検査から、見せたい枝・線を選んだ状態にする
    select(id){ choose(id); },
    get names(){ return names(); }, get chosen(){ return tool==='bend' ? 0 : limb; }, get crowns(){ return live ? crowns() : []; }, get crown(){ return live ? shellOn()?.key : 0; }, get limbs(){ return limbs(); }, get shown(){ return limbsShown(); }, get shells(){ return shells(); }, get handles(){ return handles; }, get grips(){ return grips; }, get paths(){ return paths; },
    get base(){ return live?.B; }, get dragging(){ return !!drag || !!stroke || TC.dragging || rootEditor.dragging; } };
})();
