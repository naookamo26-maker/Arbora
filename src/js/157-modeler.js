/* ---------- 造形：画面でつかんで形を直す ----------
   「造形」モードの本体。幹・枝（パス）、切る、樹冠（全体を包む形）、根の4つの道具を切り替える。
   押して選び、丸い点や線をドラッグして動かす。それ以外の所のドラッグは視点の回転のまま。「切る」で線を引けるのは、「線で切る」を押した次の1回だけ。
   幹のパスは 155、主根は 156 が受け持ち、ここでは開く・閉じるだけを決める。主枝と樹冠の計算は 042。
   ドラッグ中は、編集前の骨格（shapeBase）に編集を掛け直した枝と、同じだけ動かした葉を簡易表示で見せる。
   離すと本番の生成が始まる。 */
const modeler=(()=>{
  const LABEL={branch:'幹・枝',cut:'切る',crown:'樹冠',root:'根'};
  const TOUCH=matchMedia('(any-pointer:coarse)').matches, NEAR=TOUCH ? 26 : 18;
  const HINT={
    trunk:'点をドラッグすると、枝葉ごと木全体が曲がります。点を押すと、その点の太さと角ばりを変えられます。',
    limbs:'幹か主枝を押して選び、点をドラッグして曲げます。主枝の青い点を引くと、付け根を青い線の所へ移せます。ほかの枝にも付けられます。',
    twigs:'主枝を押すと、そこから出る枝が表示されます。枝を押して選び、点をドラッグします。青い点を引くと、付け根を青い線の所へ移せます。',
    grow:'枝を足したい所を、幹か枝の上で押してください。この木の枝ぶりに合わせた枝が付きます。',
    add:'選んでいる枝の上の、点を足したい所を押してください。',
    cut:'太い枝を押すと、その場所で切ります。細い枝は切れません。まとめて切るときは「線で切る」を押します。切り口の点を押すと、年数を変えたり、枝を戻したりできます。',
    line:TOUCH ? '木の上に指で線を引いてください。線に重なった太い枝を、まとめて切ります。引き終えると、1本指で視点を回せるように戻ります。' :
      '木の上にドラッグで線を引いてください。線に重なった太い枝を、まとめて切ります。引き終えると、左ドラッグで視点を回せるように戻ります。',
    crown:'線を押して選び、外へ引くとふくらみ、内へ引くとへこみます。横の線は上下にも動きます。上下の端の点で、高さを変えます。',
    root:'主根の先の点を引くと、向きと長さが変わります。黄色い点を引くと、盛り上がりと曲がりが変わります。'
  };
  const COLOR={idle:0xe9f4ff,dim:0x9db4c4,hover:0xffe08a,on:0xff9a2e,cut:0xff5a5a,seat:0x3fa9ff,pin:0xbe88ff,shell:0x5cb8ff,back:0x5f8fae};
  let open_=false, tool='branch', live=null, drag=null, stroke=null, tap=null, hover=null, limb=null, point=0, adding=false, growing=false, loop=null;   // point：選んでいる操作点（-1 は付け根）、adding・growing：点・枝を足す所を待っている
  let sprout=null;   // 枝を足す所の候補
  // stage：見せる枝の段階。幹だけ → 主枝 → 選んだ主枝から出る枝
  const look={stage:'trunk',bare:false,saw:false};

  /* ---------- 今の骨格 ---------- */
  // 生成の途中でも、骨格ができた時点で新しい木を編集できるようにする（130 の rebuild から呼ぶ）
  function grown(tree,{matrices,count,wood,top,radius,pack,base}){
    stopDrag(false);
    live={ raw:tree.shapeBase, get B(){ return seated(this.raw,P); }, tree, pack, top, radius, base, trunkMatrices:matrices.slice(0,wood*16), roots:matrices.slice(wood*16,count*16), Q:shapeMove(tree.shapeBase,P) };
    if(open_) sync();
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
  // 今の段階で見せる枝
  function limbsShown(){
    if(look.stage==='trunk') return [];
    const all=limbs();
    if(look.stage==='limbs' || !limb) return all.filter(l=>l.parent===null);
    const line=new Set([limb]);   // 選んだ枝と、その根元側の枝
    for(let l=limbNow();l && l.parent!==null;l=all.find(x=>x.id===l.parent)) line.add(l.parent);
    return all.filter(l=>line.has(l.id) || l.parent===limb || l.parent===(limbNow()?.parent ?? limb));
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
  // 枝を選んだときは、太さや曲がりの変化が見やすい真ん中の点から始める
  const midPoint=id=>{ const at=limbOf(id).points.map(q=>Math.abs(q.at-.5)); return at.indexOf(Math.min(...at)); };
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
  const shellOn=()=>shells().find(s=>s.key===loop?.key) || shells()[0];
  const tell=text=>{ $('msg').textContent=text; };   // 木を作り直さない操作の返事。作り直すときは commit に渡す
  function commit(text){ editHistory.say(text || ''); schedule(false); sync(); }

  /* ---------- 画面の中の表示 ---------- */
  const group=new THREE.Group(); group.visible=false; scene.add(group);
  const tubeMat=new THREE.MeshBasicMaterial({transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
  const tubeGeo=new THREE.CylinderGeometry(1,1,1,8,1,true).translate(0,.5,0);
  let tubes=null;
  const cage=makeCrownView(); group.add(cage.mesh);
  const dots=new THREE.Points(new THREE.BufferGeometry(),new THREE.PointsMaterial({
    size:18,map:TC.dot,alphaTest:.5,sizeAttenuation:false,vertexColors:true,depthTest:false,transparent:true,toneMapped:false}));
  dots.renderOrder=999; dots.frustumCulled=false; group.add(dots);
  let handles=[], paths=[];
  const color=new THREE.Color();
  // paths：{ id, pts:[[x,y,z]…], color, wide（太さの倍率）, face（形の中心。裏側へ回った所を細く暗くする）, r（枝の太さ。落ちる枝を覆って見せる） }
  function drawPaths(){
    let count=0;
    for(const p of paths) count+=p.pts.length-1;
    if(!tubes || tubes.instanceMatrix.count<count){
      if(tubes){ group.remove(tubes); tubes.dispose(); }
      tubes=new THREE.InstancedMesh(tubeGeo,tubeMat,Math.ceil(count*1.3)+8);
      tubes.setColorAt(0,color); tubes.frustumCulled=false; tubes.renderOrder=997; group.add(tubes);
    }
    let k=0;
    // 枝の太さではなく、画面で見やすい太さの線にする
    const thin=.0016*camera.position.distanceTo(controls.target);
    for(const p of paths) for(let i=1;i<p.pts.length;i++){
      const a=p.pts[i-1], b=p.pts[i], d=[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
      if(d[0]**2+d[1]**2+d[2]**2<1e-10) continue;
      const back=p.face && behind(p,a);
      segmentMatrix(tubes.instanceMatrix.array,k,...a,...d,Math.max(1.12*(p.r||0),thin*(p.wide||1)*(back ? .5 : 1)));
      tubes.setColorAt(k++,color.set(back && p.color===COLOR.shell ? COLOR.back : p.color));
    }
    tubes.count=k; tubes.visible=k>0;
    tubes.instanceMatrix.needsUpdate=tubes.instanceColor.needsUpdate=true;
  }
  const behind=(p,a)=>(a[0]-p.face[0])*(camera.position.x-a[0])+(a[2]-p.face[1])*(camera.position.z-a[2])<0;
  function drawDots(){
    const g=dots.geometry; g.dispose();
    g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(handles.flatMap(h=>h.at)),3));
    g.setAttribute('color',new THREE.BufferAttribute(new Float32Array(handles.flatMap(h=>color.set(h.color).toArray())),3));
    dots.visible=handles.length>0;
  }
  const spot=(M,i)=>[M.px[i],M.py[i],M.pz[i]];
  // 枝の、割合 t の位置
  function along(l,M,t){
    let k=1;
    while(k<l.at.length-1 && l.at[k]<t) k++;
    const u=THREE.MathUtils.clamp((t-l.at[k-1])/((l.at[k]-l.at[k-1])||1),0,1), a=spot(M,l.nodes[k-1]), b=spot(M,l.nodes[k]);
    return a.map((x,c)=>x+(b[c]-x)*u);
  }
  // 輪と縦の線の id は「形の番号/ring か side/順番」
  const same=(id,l)=>!!l && id===[l.key,l.kind,l.at].join('/');
  function redraw(M=now()){
    handles=[]; paths=[];
    if(M && tool==='branch'){
      const B=live.B;
      if(look.stage!=='trunk' && !limbsShown().some(l=>l.trunk)){
        const pts=[];
        for(let i=0,s=0;i>=0 && s<=B.axisLength;i=B.cont[i]){
          const c=B.cont[i];
          pts.push(spot(M,i));
          if(c>=0) s+=Math.hypot(B.px[c]-B.px[i],B.py[c]-B.py[i],B.pz[c]-B.pz[i]);
        }
        paths.push({id:null,pts,color:COLOR.dim,wide:.8});
      }
      for(const l of limbsShown()){
        const on=l.id===limb, faint=look.stage==='twigs' && !!limb && !on && l.parent!==limb;
        // 切った先は出さない
        const cut=l.nodes.findIndex((i,k)=>k && M.gone?.[i]), end=cut<0 ? l.nodes.length : cut, all=l.nodes.slice(0,end).map(i=>spot(M,i));
        if(end>1) paths.push({id:l.id,pts:all,wide:on ? 1.9 : faint ? .8 : 1,color:on ? COLOR.on : hover===l.id ? COLOR.hover : faint ? COLOR.dim : COLOR.idle});
        if(on){
          const e=limbOf(limb), paint=(k,pin,free)=>k===point ? 0xffffff : pin ? COLOR.pin : free;
          if(seatFree(B,limb)) handles.push({kind:'seat',k:-1,at:spot(M,l.nodes[0]),color:paint(-1,e.hold,COLOR.seat)});
          else if(l.trunk) handles.push({kind:'base',k:-1,at:spot(M,0),color:paint(-1,true,COLOR.seat)});   // 根元。動かせないが、太さは変えられる
          e.points.forEach((q,k)=>q.at<=l.at[end-1]+1e-6 && handles.push({kind:'limb',k,at:along(l,M,q.at),color:paint(k,q.pin,COLOR.on)}));
        }
      }
    }
    if(M && drag?.seats){   // 引いている間、付けられる所を見せる
      const {B,M:S,ok}=drag.seats;
      for(let i=1;i<B.n;i++) if(ok[i]) paths.push({id:null,pts:[spot(S,B.par[i]),spot(S,i)],color:COLOR.seat,r:.6*S.rad[i],wide:.9});
    }
    if(M && growing && sprout){
      const a=spot(M,live.B.par[sprout.i]), b=spot(M,sprout.i);
      handles=[{kind:'spot',at:a.map((x,c)=>x+(b[c]-x)*sprout.u),color:COLOR.seat}];
    }
    if(M && tool==='cut') cutMarks(M);
    if(M && tool==='crown'){
      const list=shells();
      cage.set(list.map(s=>({shell:s,edit:crownEdit(s.key),color:list.length>1 && s===shellOn() ? 0x8fd0ff : COLOR.shell})));
      for(const s of list){
        const e=crownEdit(s.key), put=(kind,at,pts)=>{
          const id=[s.key,kind,at].join('/'), on=same(id,loop);
          paths.push({id,pts,face:s.center,wide:on ? 1.9 : 1,color:on ? COLOR.on : hover===id ? COLOR.hover : COLOR.shell});
        };
        for(let j=0;j<RINGS;j++) put('ring',j,Array.from({length:49},(_,i)=>shellPoint(s,e,j+1,i/48*SIDES)));
        for(let m=0;m<SIDES;m++) put('side',m,Array.from({length:25},(_,i)=>shellPoint(s,e,i/24*(RINGS+1),m)));
        for(const end of [0,RINGS+1]) handles.push({kind:'pole',shell:s,end,at:shellPoint(s,e,end,0),color:COLOR.idle});
        if(loop?.key===s.key){
          const add=(j,m)=>handles.push({kind:'knot',shell:s,j,m,at:shellPoint(s,e,j+1,m),color:COLOR.on});
          if(loop.kind==='ring') for(let m=0;m<SIDES;m++) add(loop.at,m); else for(let j=0;j<RINGS;j++) add(j,loop.at);
        }
      }
    }
    cage.mesh.visible=tool==='crown' && !!M;
    $('editbars').classList.toggle('faint',!!drag);   // 引いている間は、枝が隠れないように薄くする
    drawPaths(); drawDots(); invalidate();
  }
  // 視点が動いたら、樹冠の線の裏表と、枝の線の太さを付け直す
  controls.addEventListener('change',()=>{ if(open_ && (tool==='crown' || tool==='branch') && !drag && paths.length) drawPaths(); });

  /* ---------- 選ぶ ---------- */
  const v=new THREE.Vector3(), ray=new THREE.Raycaster(), ndc=new THREE.Vector2(), hit=new THREE.Vector3();
  function screen(at,r){ v.set(at[0],at[1],at[2]).project(camera); return v.z>1 ? null : [(v.x+1)/2*r.width+r.left,(1-v.y)/2*r.height+r.top]; }
  function aim(e){
    const r=canvas.getBoundingClientRect();
    ndc.set((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2);
    ray.setFromCamera(ndc,camera);
  }
  function handleAt(e){
    const r=canvas.getBoundingClientRect(); let best=null, near=NEAR;
    for(const h of handles){
      const s=screen(h.at,r); if(!s) continue;
      const d=Math.hypot(s[0]-e.clientX,s[1]-e.clientY)*(h.kind==='knot' && behind({face:h.shell.center},h.at) || h.kind==='cut' ? 1.6 : 1);
      if(d<near){ near=d; best=h; }
    }
    return best;
  }
  // いちばん近い線と、その線の上の点。樹冠は手前の線だけを選べる
  function lineAt(e){
    const r=canvas.getBoundingClientRect(); let best=null, near=TOUCH ? 20 : 11;
    for(const p of paths){
      if(p.id===null) continue;
      for(let i=1,a=screen(p.pts[0],r);i<p.pts.length;i++){
        const b=screen(p.pts[i],r);
        if(a && b && !(p.face && behind(p,p.pts[i]))){
          const dx=b[0]-a[0], dy=b[1]-a[1], u=THREE.MathUtils.clamp(((e.clientX-a[0])*dx+(e.clientY-a[1])*dy)/((dx*dx+dy*dy)||1),0,1);
          const d=Math.hypot(a[0]+dx*u-e.clientX,a[1]+dy*u-e.clientY);
          if(d<near){ near=d; best={id:p.id,i,u,at:p.pts[i-1].map((x,c)=>x+(p.pts[i][c]-x)*u)}; }
        }
        a=b;
      }
    }
    return best;
  }
  const readLoop=id=>{ const [key,kind,at]=id.split('/'); return {key:+key,kind,at:+at}; };
  function choose(id){
    if(tool==='branch'){ if(id===null || id===undefined) return; if(limb!==id) point=midPoint(id); limb=id; }
    else loop=id ? readLoop(id) : null;
    hover=null; sync();
  }

  /* ---------- 切る ----------
     枝の1節ずつを画面へ写し、押した所にいちばん近い節か、引いた線と交わる節を切る。奥の枝も切れる。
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
    const M=cutView(), {B}=live, {at,size}=project(M); let best=null, near=TOUCH ? 16 : 7, front=Infinity;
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
  // 切ると落ちる枝を赤く見せる
  let falling=[];
  function cutMarks(M){
    const {B}=live, spots=falling.slice(0,CUT_MAX);
    if(spots.length){
      const from=new Map(spots.map(s=>[s.i,s.u])), off=new Uint8Array(B.n), least=spots.length>40 ? .006 : .003;
      for(let i=1;i<B.n && paths.length<6000;i++){
        const q=B.par[i], u=from.get(i);
        if(M.gone?.[i] || (!off[q] && u===undefined)) continue;
        off[i]=1;
        if(M.rad[i]<least) continue;
        const a=spot(M,q), b=spot(M,i);
        paths.push({id:null,pts:[off[q] ? a : a.map((x,c)=>x+(b[c]-x)*u),b],color:COLOR.cut,r:M.rad[i],wide:.5});
      }
    }
    if(stroke?.pts.length>1){
      const d=camera.getWorldDirection(new THREE.Vector3()), plane=new THREE.Plane().setFromNormalAndCoplanarPoint(d,controls.target);
      const line=stroke.pts.map(([clientX,clientY])=>{ aim({clientX,clientY}); return ray.ray.intersectPlane(plane,hit)?.toArray(); }).filter(Boolean);
      if(line.length>1) paths.push({id:null,pts:line,color:0xffffff,wide:1.2});
    }
    // 切った所の点。太い枝から順に見せる
    if(!stroke) for(const m of cutsHere().map(c=>({c,i:cutSpot(B,c).i})).filter(m=>m.i>0 && B.rad[m.i]>.012 && !M.gone?.[B.par[m.i]]).sort((a,b)=>B.rad[b.i]-B.rad[a.i]).slice(0,60)){
      const q=B.par[m.i];
      handles.push({kind:'cut',cut:m.c,at:M.gone?.[m.i] ? spot(M,q) : spot(M,m.i),color:cutPlace(m.c)===picked ? COLOR.on : COLOR.cut});
    }
  }
  function cutNow(list){
    falling=[];
    if(!list.length){ redraw(); return; }
    const cuts=withCuts(list);
    if(cuts.length>CUT_MAX){ redraw(); K.tell('切った所が多すぎて、これ以上は覚えられません'); return; }
    putCuts(cuts); preview();
    commit(list.length>1 ? list.length+' か所で切りました。↶ で戻せます' : '枝を切りました。↶ で戻せます');
  }
  function cutDown(e){
    if(stroke){ stroke=null; falling=[]; redraw(); return; }   // 2本目の指が触れたら、線をやめて視点を動かす
    if(e.button!==0){ tap=null; return; }
    if(lining) stroke={id:e.pointerId,pts:[[e.clientX,e.clientY]],moved:false};
    else tap=tap ? null : {id:e.pointerId,x:e.clientX,y:e.clientY};
  }
  function cutMove(e){
    if(!stroke){
      if(e.pointerType==='touch' || e.buttons){ if(falling.length){ falling=[]; redraw(); } return; }
      const h=lining ? null : handleAt(e), at=h || lining ? null : woodAt(e);
      canvas.style.cursor=lining ? 'crosshair' : h || at ? 'pointer' : '';
      if(at?.i!==falling[0]?.i || at?.u!==falling[0]?.u){ falling=at ? [at] : []; redraw(cutView()); }
      return;
    }
    if(e.pointerId!==stroke.id) return;
    const [x,y]=stroke.pts.at(-1);
    if(Math.hypot(e.clientX-x,e.clientY-y)<(stroke.moved ? 4 : 6)) return;
    stroke.moved=true;
    stroke.pts.push([e.clientX,e.clientY]);
    if(!frame_) frame_=requestAnimationFrame(()=>{ frame_=0; if(stroke){ falling=woodAcross(stroke.pts); redraw(cutView()); } });
  }
  function lineUp(e){
    if(e.pointerId!==stroke.id) return;
    const s=stroke; stroke=null; falling=[];
    if(e.type!=='pointerup' || !s.moved){ redraw(); return; }
    s.pts.push([e.clientX,e.clientY]);
    lining=false; canvas.style.cursor='';
    const list=woodAcross(s.pts);
    cutNow(list); sync();
    if(!list.length) tell('線に重なった太い枝がありません');
  }
  function cutTap(e){
    const h=handleAt(e);
    if(h){ picked=cutPlace(h.cut); sync(); return; }
    const at=woodAt(e);
    picked=at ? cutPlace(cutAddress(live.B,at.i,at.u)) : null;
    if(at) cutNow([at]); else { falling=[]; sync(); }
    if(!at && woodAt(e,.003)) tell('細い枝は切れません。太い枝を押してください');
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
    limb=l.id; point=midPoint(limb); look.stage=l.parent===null ? 'limbs' : 'twigs';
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
    if(growAt(cutAddress(live.B,at.i,at.u),no,()=>0)) commit('枝を足しました。↶ で戻せます'); else sync();
  }
  // 選んでいる足した枝を、別の枝ぶりに替える。next が偽なら、今の大きさの最初の候補にする
  function swapAdded(next){
    const e=addedNow(); if(!e) return;
    dropAdded(e.no);
    if(growAt(e.on,e.no,list=>next ? list.findIndex(o=>o.yaw===e.yaw && JSON.stringify(o.from)===JSON.stringify(e.from))+1 : 0)) commit('枝ぶりを替えました');
    else { P.branchAdds=[...P.branchAdds,e]; sync(); }
  }

  /* ---------- つかんで動かす ---------- */
  canvas.addEventListener('pointerdown',e=>{
    if(!open_ || tool==='root' || !live || growthShow.running) return;
    if(tool==='cut') return cutDown(e);
    if(drag){ e.stopImmediatePropagation(); return; }
    if(e.button!==0){ tap=null; return; }
    let h=growing ? null : handleAt(e);
    if(!h && tool==='crown'){
      // 線もつかめる。指では、視点を回しにくくならないように、選んである線だけ
      const l=lineAt(e);
      if(l && (!TOUCH || same(l.id,loop))) h={kind:'loop',id:l.id,at:l.at};
    }
    if(!h){ tap=tap ? null : {id:e.pointerId,x:e.clientX,y:e.clientY}; return; }   // 2本目の指が触れたら選択ではない
    e.stopImmediatePropagation(); e.preventDefault(); tap=null;
    if(h.k!==undefined){
      point=h.k; adding=false; const e=limbOf(limb);
      if(h.kind==='base'){ tell('根元は動かせません。太さを変えられます'); sync(); return; }
      if(h.kind==='seat' ? e.hold : e.points[h.k].pin){ tell('固定した点です。「固定を外す」を押すと動かせます'); sync(); return; }
    }
    if(h.kind==='loop') loop=readLoop(h.id);
    if(h.kind==='pole' && loop?.key!==h.shell.key) loop={key:h.shell.key,kind:'ring',at:h.end ? RINGS-1 : 0};
    const at=new THREE.Vector3(...h.at), plane=new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()),at);
    aim(e);
    if(!ray.ray.intersectPlane(plane,hit)) return;
    drag={h,plane,id:e.pointerId,x:e.clientX,y:e.clientY,start:hit.clone(),moved:false,limbs:P.limbEdits,crown:P.crownEdits,
      edit:h.k!==undefined ? limbOf(limb) : crownOf(shellOn().key), shell:h.k!==undefined ? null : shellOn(), held:h.kind==='seat' && heldSpots(), seats:h.kind==='seat' && seatsNow()};
    controls.enabled=false; canvas.setPointerCapture(e.pointerId); canvas.style.cursor='grabbing';
    sync();
  },true);
  let frame_=0;
  canvas.addEventListener('pointermove',e=>{
    if(!open_ || tool==='root' || !live) return;
    if(tool==='cut') return cutMove(e);
    if(!drag){
      if(e.pointerType==='touch' || e.buttons) return;
      if(growing){ sprout=woodAt(e,.01); canvas.style.cursor=sprout ? 'pointer' : ''; redraw(cutView()); return; }
      const h=handleAt(e), next=h ? null : lineAt(e)?.id ?? null;
      canvas.style.cursor=h || (next!==null && tool==='crown') ? 'grab' : next!==null ? 'pointer' : '';
      if(next!==hover){ hover=next; redraw(); }
      return;
    }
    if(e.pointerId!==drag.id) return;
    if(!drag.moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4) return;
    aim(e);
    if(!ray.ray.intersectPlane(drag.plane,hit)) return;
    drag.moved=true; drag.to=hit.clone(); drag.at=[e.clientX,e.clientY];
    // 計算は1コマに1回だけ
    if(!frame_) frame_=requestAnimationFrame(()=>{ frame_=0; if(drag?.to) move(); });
  },true);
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
      const step=d.toArray(), pull=limbPull(drag.edit.points,h.k,reach.value/100,carry.value);
      putLimb({...drag.edit,points:drag.edit.points.map((q,k)=>({...q,move:q.move.map((x,c)=>fix(x+step[c]*pull[k]/l.length,[-3,3]))}))});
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
        const dy=ring && up.lengthSq()>.05 ? rest.dot(up)/up.lengthSq()/s.height : 0;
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
  // 「点を足す」を押したあと、選んでいる枝の上を押した所に点を足す
  function addPoint(e){
    const hitAt=lineAt(e);
    if(hitAt?.id!==limb) return tell('選んでいる枝の上を押してください');
    const l=limbNow(), at=l.at[hitAt.i-1]+(l.at[hitAt.i]-l.at[hitAt.i-1])*hitAt.u, edit=limbOf(limb), points=limbPointAdd(edit.points,at,edit.foot,limbRoot(live.B,l));
    if(!points) return tell(edit.points.length>=LIMB_POINTS ? '点は1本の枝に '+LIMB_POINTS+' 個までです' : 'ほかの点から少し離れた所を押してください');
    adding=false; point=points.findIndex(q=>q.at===+at.toFixed(4));
    putLimb({...edit,points}); commit('点を足しました（'+points.length+' 個）');
  }

  function stopDrag(keep){
    stroke=null; falling=[];
    const d=drag; drag=null; cancelAnimationFrame(frame_); frame_=0;
    controls.enabled=true; canvas.style.cursor='';
    if(d && canvas.hasPointerCapture(d.id)) canvas.releasePointerCapture(d.id);
    if(!d || (d.moved && keep)) return d;
    P.limbEdits=d.limbs; P.crownEdits=d.crown;
    if(d.moved) treePreview.end(false);
    return d;
  }
  function finish(e){
    if(stroke) return lineUp(e);
    if(tap && e.pointerId===tap.id){
      const t=tap; tap=null;
      if(open_ && e.type==='pointerup' && Math.hypot(e.clientX-t.x,e.clientY-t.y)<5) tool==='cut' ? cutTap(e) : growing ? addBranchAt(e) : adding ? addPoint(e) : choose(lineAt(e)?.id ?? null);
    }
    if(!drag || e.pointerId!==drag.id) return;
    if(e.type==='pointerup' && drag.to) move();
    const d=stopDrag(e.type==='pointerup');
    if(d.moved && e.type==='pointerup') commit(); else sync();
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

  /* ---------- パネル ---------- */
  const tabs=K.el('div',{className:'tools',role:'group'}); tabs.setAttribute('aria-label','道具');
  const tab={};
  for(const id of Object.keys(LABEL)){
    tab[id]=K.el('button',{type:'button',textContent:LABEL[id],onclick:()=>use(id)});
    tabs.append(tab[id]);
  }
  const hint=K.el('p',{className:'hint'}), pane={};
  pane.branch=K.el('div',{className:'tool'}); pane.crown=K.el('div',{className:'tool'}); pane.cut=K.el('div',{className:'tool'}); pane.root=rootEditUI;
  shapeUI.append(tabs,hint,pane.branch,pane.cut,pane.crown,pane.root);
  const state={length:100,thick:100,wide:100,high:0,leaf:100,years:0,turn:0,bloom:100,twig:100}, carry={value:true}, reach={value:50}, ease={value:true};
  // スライダーは、動かしている間も形を見せる。離したときに1手として残す
  function live_(parent,key,label,min,max,write,step=5,normal=100){
    let from=null;
    const put=x=>{ from??=[P.limbEdits,P.crownEdits]; [P.limbEdits,P.crownEdits]=from; write(x); };
    return K.slider(parent,state,key,{min,max,step,label,def:()=>normal,
      onDrag:x=>{ if(x===null){ if(from) treePreview.end(false); from=null; return; } if(live){ put(x); preview(); } },
      onChange:x=>{ put(x); from=null; commit(); }});
  }
  const ctls=[];
  // 幹・枝
  const STAGES={trunk:'全体',limbs:'幹と主枝',twigs:'その先の枝'}, stageTabs=K.el('div',{className:'tools small',role:'group'}), stageTab={};
  stageTabs.setAttribute('aria-label','表示する枝');
  for(const id of Object.keys(STAGES)){
    stageTab[id]=K.el('button',{type:'button',textContent:STAGES[id],onclick:()=>stage(id)});
    stageTabs.append(stageTab[id]);
  }
  function stage(id){
    if(drag) stopDrag(false);
    look.stage=id;
    if(id==='trunk') limb=null;
    // 主枝の段階に戻ったら、選んでいた枝の元の主枝を選ぶ
    if(id==='limbs') for(let l=limbNow();l && l.parent!==null;) l=limbs().find(x=>x.id===(limb=l.parent));
    hover=null; sync();
  }
  const branchName=K.el('p',{className:'target'}); pane.branch.append(stageTabs);
  ctls.push(K.toggle(pane.branch,look,'bare',{label:'葉を隠して編集',onChange:()=>veil()}));
  pane.branch.append(branchName,$('tcpanel'));
  const limbBox=K.el('div'); pane.branch.append(limbBox);
  const eachLimb=f=>{ const held=heldSpots(); putLimb(f(limbOf(limb))); holdSpots(held); };
  ctls.push(live_(limbBox,'length','長さ（%）',40,180,x=>eachLimb(e=>({...e,length:x/100}))),
    live_(limbBox,'thick','太さ（%）',40,250,x=>eachLimb(e=>({...e,thick:x/100}))));
  const thickCtl=ctls.at(-1);   // 幹全体の太さは「幹」のページで変える
  const turnCtl=live_(limbBox,'turn','付け根の向き（°）',-180,180,x=>eachLimb(e=>({...e,turn:x})),5,0); ctls.push(turnCtl);
  // 選んだ枝とその先だけの花・葉と小枝。木全体の量は「葉の量」（leafAmount）で変える
  const thinCtls=[live_(limbBox,'bloom','花・葉の量（%）',0,200,x=>eachLimb(e=>({...e,leaf:x/100}))),live_(limbBox,'twig','小枝の量（%）',0,100,x=>eachLimb(e=>({...e,twig:x/100})))];
  ctls.push(...thinCtls);
  // 0% にすると、選んだ1点だけが動く。先側も止めるが、下の切り替えで先側だけ動かすように戻せる
  K.slider(limbBox,reach,'value',{min:0,max:100,step:5,label:'一緒に動く範囲（%）',def:()=>50,onChange:x=>{ if(!x) carry.value=false; carryCtl.update(); }});
  const carryCtl=K.toggle(limbBox,carry,'value',{label:'点より先も一緒に動かす'});
  const limbReset=K.button(limbBox,'選んだ枝を元の形に戻す',()=>{ P.limbEdits=P.limbEdits.filter(e=>!(e.seed===P.seed && e.id===limb)); commit(); });
  // 足した枝
  const size={value:ADD_SIZE['ふつう']};
  const sizeCtl=K.select(limbBox,size,'value',{label:'足す枝の大きさ',options:ADD_SIZE,onChange:()=>swapAdded(false)}); ctls.push(sizeCtl);
  $('brnew').onclick=()=>{ growing=!growing; adding=false; sprout=null; if(growing && look.stage==='trunk') look.stage='limbs'; sync(); };
  $('brswap').onclick=()=>swapAdded(true);
  $('brdel').onclick=()=>{ const e=addedNow(); if(!e) return; limb=limbNow().parent; dropAdded(e.no); if(limb===null) look.stage='limbs'; preview(); commit('足した枝を消しました'); };
  // 操作点。スマホではパネルを閉じて使うので、木の画面の上に置く
  $('ptadd').onclick=()=>{ adding=!adding; growing=false; sync(); };
  $('ptdel').onclick=()=>{ const e=limbOf(limb), points=limbPointDrop(e.points,point,limbRoot(live.B,limbNow())); if(!points) return; point=Math.min(point,points.length-1); putLimb({...e,points}); preview(); commit('点を消しました（'+points.length+' 個）'); };
  $('ptpin').onclick=()=>{ const e=limbOf(limb); if(point<0) e.hold=!e.hold; else e.points[point].pin=!e.points[point].pin; putLimb(e); editHistory.record(); sync(); };
  function limbButtons(){
    const l=open_ && tool==='branch' && limb!==null && live ? limbNow() : null, e=l && limbOf(limb);
    const own=l && addedNow();
    $('branchbar').hidden=!(open_ && tool==='branch' && live) || adding;
    $('brnew').textContent=growing ? '幹か枝の上を押してください（やめる）' : '枝を足す'; $('brnew').setAttribute('aria-pressed',String(growing));
    $('brswap').hidden=$('brdel').hidden=!own || growing;
    sizeCtl.show(!!own);
    $('limbbar').hidden=!l || growing;
    if(!l){ adding=false; return; }
    point=Math.min(point,e.points.length-1);
    $('ptadd').textContent=adding ? '枝の上を押してください（やめる）' : '点を足す'; $('ptadd').setAttribute('aria-pressed',String(adding));
    $('ptdel').hidden=adding; $('ptpin').hidden=adding || (point<0 && l.trunk);
    $('ptadd').disabled=e.points.length>=LIMB_POINTS;
    $('ptdel').disabled=point<0 || point===e.points.length-1;
    $('ptpin').textContent=(point<0 ? e.hold : e.points[point].pin) ? '固定を外す' : '固定する';
    turnCtl.show(seatFree(live.B,limb) && !e.hold);
  }
  // 選んだ点の太さと角ばり。幹のパスの点でも、枝の点でも同じスライダーを使う
  function spotNow(){
    if(!open_ || tool!=='branch' || !live || adding || growing) return null;
    if(look.stage==='trunk') return TC.spot();
    if(limb===null || !limbNow()) return null;
    if(point<0) return {thick:Math.round(limbOf(limb).foot*100),sharp:null};
    const q=limbOf(limb).points[point];
    return q ? {thick:Math.round(q.thick*100),sharp:q.at===1 ? null : Math.round(q.sharp*100)} : null;
  }
  function spotBar(){
    const s=spotNow();
    $('pointbar').hidden=!s;
    if(!s) return;
    $('ptthick').value=s.thick; $('ptthickout').textContent=s.thick+'%';
    $('ptsharprow').hidden=s.sharp===null;
    if(s.sharp!==null){ $('ptsharp').value=s.sharp; $('ptsharpout').textContent=s.sharp+'%'; }
  }
  [$('ptthick').min,$('ptthick').max]=POINT_THICK.map(x=>x*100);
  for(const id of ['ptthick','ptsharp']){
    $(id).oninput=()=>{
      if(!spotNow()) return;
      const key=id.slice(2), value=+$(id).value;
      if(look.stage==='trunk'){ TC.setSpot(key,value); treePreview.request({useTrunkCurve:true}); }
      else { const e=limbOf(limb); if(point<0) e.foot=value/100; else e.points[point][key]=value/100; putLimb(e); preview(); }
      spotBar();
    };
    $(id).onchange=()=>{ if(!spotNow()) return; if(look.stage==='trunk') TC.regrow(); else commit(); };
  }
  TC.onPick=spotBar;
  // 切る
  ctls.push(K.toggle(pane.cut,look,'bare',{label:'葉を隠して編集',onChange:()=>veil()}));
  const cutCount=K.el('p',{className:'target'}); pane.cut.append(cutCount);
  ctls.push(K.select(pane.cut,look,'saw',{label:'切り口',options:{'自然に折れたように':false,'のこぎりで切ったように':true},onChange:()=>{ if(cutsHere().length){ putCuts(cutsHere()); commit(); } }}));
  // スマホではパネルを閉じて使うので、木の画面の上に置く
  $('cutline').onclick=()=>{ lining=!lining; falling=[]; sync(); };
  const cutYears=K.slider(pane.cut,state,'years',{min:0,max:CUT_YEARS,step:1,label:'すべての年数',def:()=>0,onChange:y=>{ putCuts(cutsHere().map(c=>c.with(2,y))); commit(); }}); ctls.push(cutYears);
  $('cutyears').max=CUT_YEARS;
  $('cutyears').oninput=()=>{ $('cutyearsout').textContent=$('cutyears').value+' 年'; };
  $('cutyears').onchange=()=>{ putCuts(cutsHere().map(c=>cutPlace(c)===picked ? c.with(2,+$('cutyears').value) : c)); commit(); };
  $('cutundo').onclick=()=>{ putCuts(cutsHere().filter(c=>cutPlace(c)!==picked)); picked=null; preview(); commit('切った枝を戻しました'); };
  const cutReset=K.button(pane.cut,'切った枝をすべて戻す',()=>{ putCuts([]); preview(); commit(); });
  // 樹冠
  const crownName=K.el('p',{className:'target'}); pane.crown.append(crownName);
  const loopBox=K.el('div'); pane.crown.append(loopBox);
  const inLoop=(j,m)=>loop.kind==='ring' ? j===loop.at : m===loop.at;
  const meanSwell=e=>{ const a=e.swell.flatMap((r,j)=>r.filter((_,m)=>inLoop(j,m))); return a.reduce((s,x)=>s+x,0)/a.length; };
  ctls.push(live_(loopBox,'wide','張り出し（%）',SWELL[0]*100,SWELL[1]*100,x=>{ const e=crownOf(loop.key); putCrown(swell(e,x/100/meanSwell(e),nearLoop(loop))); }));
  const highCtl=live_(loopBox,'high','高さ（%）',-40,40,x=>{ const e=crownOf(loop.key), add=x/100-e.rise[loop.at+1]; putCrown(lift(e,j=>add*soft(Math.abs(j-1-loop.at)))); },1,0); ctls.push(highCtl);
  const loopReset=K.button(loopBox,'この線を元に戻す',()=>{
    const e=crownOf(loop.key); e.swell=e.swell.map((r,j)=>r.map((x,m)=>inLoop(j,m) ? 1 : x));
    putCrown(loop.kind==='ring' ? lift(e,j=>j-1===loop.at ? -e.rise[j] : 0) : e); commit();
  });
  K.toggle(pane.crown,ease,'value',{label:'隣の線も少し付いてくる'});
  const leafCtl=live_(pane.crown,'leaf','葉の量（%）',0,200,x=>{ const s=shellOn(); if(s) putCrown({...crownOf(s.key),leaf:x/100}); }); ctls.push(leafCtl);
  const allReset=K.button(pane.crown,'樹冠の形をすべて戻す',()=>{ P.crownEdits=P.crownEdits.filter(e=>e.seed!==P.seed); commit(); });
  addEventListener('keydown',e=>{
    if(!open_ || drag || e.key!=='Escape' || e.target.closest?.('input,select,textarea,[role=alertdialog]')) return;
    if(growing){ growing=false; sprout=null; sync(); }
    else if(tool==='crown') choose(null); else if(tool==='branch' && limb!==null){ limb=limbNow()?.parent ?? null; sync(); }
  });
  function panel(){
    for(const id of Object.keys(LABEL)){ tab[id].setAttribute('aria-pressed',String(tool===id)); pane[id].hidden=tool!==id; }
    for(const id of Object.keys(STAGES)) stageTab[id].setAttribute('aria-pressed',String(look.stage===id));
    hint.textContent=tool==='root' && !P.roots ? '根を表示していません。「根」のページで表示すると、主根を直せます。' : tool==='cut' && lining ? HINT.line : growing ? HINT.grow : adding ? HINT.add : HINT[tool==='branch' ? look.stage : tool];
    const l=limb===null ? null : limbNow(), e=l && limbEdit(l.id);
    branchName.textContent=!live ? '木を作っています…' : l ? '選択中：'+(l.trunk ? '幹' : l.parent===null ? '主枝' : '枝')+'（高さ '+live.B.py[l.nodes[0]].toFixed(1)+' m・長さ '+(l.length*(e?.length??1)).toFixed(1)+' m）' :
      look.stage==='trunk' ? '木全体の曲がり' : look.stage==='limbs' ? '幹か主枝を選んでください' : '枝を選んでください';
    limbBox.hidden=!l; $('tcpanel').hidden=look.stage!=='trunk';
    if(l){
      state.length=Math.round((e?.length??1)*100); state.turn=e?.turn??0; state.thick=Math.round((e?.thick??1)*100);
      state.bloom=Math.round((e?.leaf??1)*100); state.twig=Math.round((e?.twig??1)*100);
      limbReset.show(!!e); for(const c of [thickCtl,...thinCtls]) c.show(!l.trunk);
    }
    const s=shellOn(), many=shells().length, c=s && (crownEdit(s.key) || crownBlank(P.seed,s.key));
    crownName.textContent=!live ? '木を作っています…' : (many>1 ? (s.key ? '離れた枝の葉' : '本体の樹冠')+'：' : '')+
      (!loop ? '線を選んでください' : loop.kind==='ring' ? '横の線（下から '+(loop.at+1)+' 本目）' : '縦の線');
    loopBox.hidden=!loop;
    if(c){
      if(loop){
        state.wide=Math.round(meanSwell(c)*100); state.high=Math.round(c.rise[loop.at+1]*100);
        highCtl.show(loop.kind==='ring');
        loopReset.show(c.swell.some((r,j)=>r.some((x,m)=>inLoop(j,m) && x!==1)) || (loop.kind==='ring' && c.rise[loop.at+1]!==0));
      }
      state.leaf=Math.round(c.leaf*100);
      leafCtl.name((P.species==='サクラ' && P.blossom ? '花の量' : '葉の量')+'（%）');
    }
    look.saw=P.branchCuts.find(e=>e.seed===P.seed)?.saw ?? look.saw;
    cutCount.textContent=!live ? '木を作っています…' : cutsHere().length ? '切った所：'+cutsHere().length+' か所' : 'まだ切っていません';
    const years=cutsHere().map(c=>c[2]);
    state.years=Math.max(0,...years);
    cutYears.show(!!SPROUT[P.species] && years.length>0);
    cutReset.show(cutsHere().length>0);
    allReset.show(P.crownEdits.some(e=>e.seed===P.seed));
    for(const c of ctls) c.update();
  }

  /* ---------- 開く・閉じる ---------- */
  // 幹・枝を直す間、葉を隠す（表示だけ。130 の leavesVeiled）
  function veil(){ const on=open_ && (tool==='branch' || tool==='cut') && look.bare; if(on!==leavesVeiled()) veilLeaves(on); }
  // 「線で切る」を押してから線を引き終えるまでは、左ドラッグと1本指を線に使い、視点は右ドラッグと2本指で動かす
  const LEFT=controls.mouseButtons.LEFT, RIGHT=controls.mouseButtons.RIGHT, ONE=controls.touches.ONE;
  function steer(){
    const on=open_ && tool==='cut' && lining;
    controls.mouseButtons.LEFT=on ? null : LEFT; controls.mouseButtons.RIGHT=on ? THREE.MOUSE.ROTATE : RIGHT; controls.touches.ONE=on ? null : ONE;
  }
  function cutButtons(){ const b=$('cutline'); b.hidden=!(open_ && tool==='cut'); b.textContent=lining ? '線を引いてください（やめる）' : '線で切る';
    const cut=picked!==null && !b.hidden && !lining && cutsHere().find(c=>cutPlace(c)===picked);
    if(!cut) picked=null;
    $('cutbar').hidden=!cut;
    if(cut){ $('cutyears').value=cut[2]; $('cutyearsout').textContent=cut[2]+' 年'; $('cutbar').firstElementChild.hidden=!SPROUT[P.species]; }
  }
  function sync(){
    if(!open_) return;
    if(limb!==null && live && !limbNow()) limb=null;   // 樹齢などを変えて、選んでいた枝がなくなった
    if(loop && live && !shells().some(s=>s.key===loop.key)) loop=null;
    if(limb!==null && live && cutView().gone?.[limbNow().nodes[1]]) limb=null;   // 枝ごと切った
    steer(); cutButtons(); limbButtons();
    if(tool==='branch' && look.stage==='trunk' && live) TC.open(); else TC.close();
    spotBar();
    if(tool==='root') rootEditor.open(live); else rootEditor.close();
    group.visible=tool!=='root';
    veil(); redraw(); panel();
  }
  function use(id){
    stopDrag(false);
    tool=id; hover=null; tap=null; lining=false; adding=growing=false;
    sync();
  }
  function open(){
    stopGrowth();
    open_=true; use(tool);
  }
  function close(){
    stopDrag(false);
    open_=false; hover=null; tap=null; lining=growing=false; group.visible=false; canvas.style.cursor='';
    TC.close(); rootEditor.close(); veil(); steer(); cutButtons(); limbButtons(); spotBar();
  }
  // 樹種・樹齢・シードが変わるとき。選択を外し、新しい骨格ができるまで表示を消す
  function reset(){
    stopDrag(false); canvas.style.cursor='';
    limb=null; loop=null; live=null; hover=null; growing=false; sprout=null;
    TC.close();
    if(open_) sync(); else rootEditor.close();
  }
  // 戻す・やり直すのあと
  function synced(){ TC.synced(); sync(); }
  function leave(){ if(open_) UI.setMode('generate'); }
  panel();
  return { grown, open, close, use, stage, reset, synced, leave,
    // 試作版や検査から、見せたい枝・線を選んだ状態にする
    select(id){ choose(id); },
    get limbs(){ return limbs(); }, get shown(){ return limbsShown(); }, get shells(){ return shells(); }, get handles(){ return handles; }, get paths(){ return paths; },
    get base(){ return live?.B; }, get dragging(){ return !!drag || !!stroke || TC.dragging || rootEditor.dragging; } };
})();
