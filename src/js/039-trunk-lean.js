/* ---------- 幹の傾きと曲がりの個体差 ----------
   傾きの大きさ（桜と松）と曲がりの強さ（同）をシードで決める。乱数列は成長と分け、枝ぶりは変えない。
   P.trunkLean（角度°）と P.trunkLeanDir（向き°。0 が +X、90 が +Z）は、数値なら固定、null ならシードにまかせる。片方だけ固定してもよい。
   木全体の値なので、シードを変えても残る。枝や根の番号には結び付けない。
   決まる順番：シードの値 → 固定した値 → 幹のカーブの編集。後の段は前の段の結果に重ね、どの段も単独で外せる。
   画面上で幹をつかんで傾ける操作を作るときも、この2つの値を書き換えるだけでよい。
   P.trunkForm が 0 の木は、傾きの大きさが固定だった頃の保存データ。シードによる差を付けず、当時の形のまま開く。 */
// 出やすさの累積と、その区間の角度（°）
const LEAN_RANGE={
  'サクラ':[[.5,2,10],[.85,10,20],[1,20,32]],
  'マツ':[[1/3,2,10],[2/3,10,22],[1,22,38]]
};
// 傾きを固定していた頃の、2m までの傾きの中央値（°）。もとの傾きの処理をこの比で強弱させる
const LEAN_BASE={'サクラ':31,'マツ':33};
const leanHeight=(species,top)=>Math.min(species==='サクラ' ? 1.5 : 2,top*.3);   // 桜は最初の分かれ目の下で測る
function trunkTilt(p){
  const bend=p.trunkBend??1, range=p.trunkForm===0 ? null : LEAN_RANGE[p.species];
  const R=rng(p.seed*613+29), roll=R(), strength=.55+.8*R();
  let deg=p.trunkLean??null;
  const fixed=deg!==null;
  if(!fixed && range){
    let from=0;
    for(const [until,a,b] of range){
      if(roll<until){ deg=a+(b-a)*(roll-from)/(until-from); break; }
      from=until;
    }
  }
  const base=LEAN_BASE[p.species];
  const dir=p.trunkLeanDir==null ? null : p.trunkLeanDir*Math.PI/180;
  return {deg,fixed,dir,lean:deg===null || !base ? bend : deg/base,sway:bend*(range ? strength : 1)};
}
// 仕上げの関数を単体で呼ぶときは trunkBend だけを渡せる
const leanOf=p=>p.tilt ? p.tilt.lean : p.trunkBend??1;
const swayOf=p=>p.tilt ? p.tilt.sway : p.trunkBend??1;

// 傾く向き。固定していなければ、個体ごとの向き phase
const leanDir=(p,phase)=>p.tilt?.dir ?? phase;

// 根元から見た、高さ h での幹の水平のずれ
function trunkOffset({px,py,pz,cont},h){
  for(let q=0,i=cont[0];i>=0;q=i,i=cont[i]) if(py[i]>=h){
    const u=(h-py[q])/((py[i]-py[q])||1);
    return {x:px[q]+u*(px[i]-px[q])-px[0],z:pz[q]+u*(pz[i]-pz[q])-pz[0]};
  }
  return null;
}
const treeHeight=T=>{ let top=0; for(const y of T.py) top=Math.max(top,y); return top; };
// 出来上がった幹の傾き。画面では、自動のときの値として見せる
function measureLean(T,species){
  const h=leanHeight(species,treeHeight(T)), at=h>0 && trunkOffset(T,h);
  if(!at) return {deg:0,dir:0};
  const turn=Math.atan2(at.z,at.x)*180/Math.PI;
  return {deg:Math.atan2(Math.hypot(at.x,at.z),h)*180/Math.PI,dir:(turn+360)%360};
}

// 幹の下部を決めた角度へ合わせる。上へ行くほど傾きの差を弱めて元の向きへ戻し、枝は付け根と一緒に平行に動かす。
function settleLean(T,p){
  const tilt=p.tilt;
  if(!tilt || (tilt.deg===null && tilt.dir===null) || p.crown || p.tc || p.sim?.tc) return;
  const {n,px,py,pz,par,cont,dx,dy,dz}=T, smooth=THREE.MathUtils.smoothstep;
  const h=leanHeight(p.species,treeHeight(T)), at=h>.3 && trunkOffset(T,h);
  if(!at) return;
  // 自動では若木から少しずつ傾く。固定した角度は若木でも早く効かせる
  const grown=tilt.fixed || tilt.dir!==null ? smooth(p.age,1,10) : smooth(p.age,5,p.species==='マツ' ? 42 : 32);
  // ほぼ直立の幹でも傾く向きが定まるよう、シードで決まる向きを少し混ぜる
  const phase=rng(p.seed*131+73)()*2*Math.PI;
  let x=at.x+.12*h*Math.cos(phase), z=at.z+.12*h*Math.sin(phase);
  if(tilt.dir!==null){ x=Math.cos(tilt.dir); z=Math.sin(tilt.dir); }
  const r=Math.hypot(x,z);
  if(r<1e-6) return;
  const want=tilt.deg===null ? Math.hypot(at.x,at.z) : h*Math.tan(tilt.deg*Math.PI/180);
  const sx=grown*(want*x/r-at.x), sz=grown*(want*z/r-at.z);
  // 地際の向きは保ち、h の高さで 1、その上は fade の距離で傾きの差が消える
  const foot=Math.min(1,h*.6), whole=h-foot/2, fade=1.6*h;
  const reach=y=>{
    if(y<=0) return 0;
    const t=Math.min(1,y/foot), low=foot*(t*t*t-t*t*t*t/2);
    return (low+Math.max(0,Math.min(y,h)-foot)+fade*(1-Math.exp(-Math.max(0,y-h)/fade)))/whole;
  };
  const move=new Float64Array(n), on=new Uint8Array(n);
  let high=0;
  for(let i=0;i>=0;i=cont[i]){ on[i]=1; high=Math.max(high,py[i]); move[i]=reach(high); }
  for(let i=1;i<n;i++){
    const q=par[i];
    if(!on[i]){ move[i]=move[q]; continue; }
    if(move[i]===move[q]) continue;
    const d=new THREE.Vector3(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]), e=d.clone();
    e.x+=sx*(move[i]-move[q]); e.z+=sz*(move[i]-move[q]);
    if(d.lengthSq()<1e-12) continue;
    const turn=new THREE.Quaternion().setFromUnitVectors(d.normalize(),e.normalize());
    const axis=new THREE.Vector3(dx[i],dy[i],dz[i]).applyQuaternion(turn);
    dx[i]=axis.x; dy[i]=axis.y; dz[i]=axis.z;
  }
  for(let i=1;i<n;i++){ px[i]+=sx*move[i]; pz[i]+=sz*move[i]; }
}
