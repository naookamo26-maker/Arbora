// ケヤキの主枝の展開。年ごとの成長履歴を保持し、その年の枝先の分布から
// 骨格の姿勢を求める。手描きの輪郭・幹は指定された形を優先する。
function spreadZelkova(T,p){
  const smooth=THREE.MathUtils.smoothstep;
  const maturity=smooth(p.age,8,38);
  if(!maturity || p.sim?.tc) return;
  const {n,par,kids,px,py,pz,dx,dy,dz,tips}=T;
  const pos=Array.from({length:n},(_,i)=>new THREE.Vector3(px[i],py[i],pz[i]));
  const centers=pos.map((v,i)=>kids[i].length ? new THREE.Vector3() : v.clone());
  // 子孫の枝先を同じ重みで集計し、枝が支える樹冠の中心を求める。
  for(let i=n-1;i>0;i--){
    centers[par[i]].add(centers[i]);
    centers[i].divideScalar(tips[i]);
  }
  // 枝先のうち幹の軸に近い側の1割を境に、中央の空きの大きさを測る。
  const slopes=[];
  for(let i=1;i<n;i++) if(!kids[i].length)
    slopes.push(Math.hypot(px[i],pz[i])/Math.max(1,py[i]-p.sim.forkH));
  slopes.sort((a,b)=>a-b);
  const gap=smooth(slopes[Math.floor(slopes.length*0.1)] ?? 0,0.30,0.58);
  const opening=maturity*(0.45+0.75*p.open);
  const tilt=Array.from({length:n},()=>new THREE.Vector3());
  const edge=new THREE.Vector3(), axis=new THREE.Vector3();
  for(let i=1;i<n;i++){
    const q=par[i];
    edge.subVectors(pos[i],pos[q]);
    const len=edge.length();
    const height=(pos[i].y+pos[q].y)*0.5-p.sim.forkH;
    if(!len || height<=0.6){
      px[i]=px[q]+edge.x; py[i]=py[q]+edge.y; pz[i]=pz[q]+edge.z;
      continue;
    }
    // 内側の主枝ほど早く空間を確保し、横に伸びた部分からは再び上を向く。
    // 樹冠上部の枝群は幹からの仰角に応じて上空の空間を使う。
    // 個々の枝先が急に向きを変えないよう、親から続く傾きに混ぜる。
    const center=centers[i];
    const slope=Math.hypot(center.x,center.z)/Math.max(1,center.y-p.sim.forkH);
    const inner=1-smooth(slope,0.22+0.19*gap,0.80+0.1*gap);
    const arm=centers[i].sub(pos[q]);
    const reach=Math.hypot(arm.x,arm.z);
    const load=smooth(reach,0,4)*smooth(tips[i],2,80);
    const spread=opening*smooth(height,0.6,1.5)*load*(0.48+0.18*p.bend)*(1-smooth(height,1,6));
    axis.set(arm.x,0,arm.z).normalize().multiplyScalar(spread*(1-inner));
    const pull=maturity*inner*smooth(height,1,4)*(0.26+0.35*gap);
    const r=Math.max(1.5,Math.hypot(pos[i].x,pos[i].z));
    axis.x-=pull*pos[i].x/r;
    axis.z-=pull*pos[i].z/r;
    tilt[i].copy(tilt[q]).lerp(axis,
      1-Math.exp(-len/1.15));
    const lift=maturity*0.16*(1-smooth(tips[i],1,22))*smooth(height,0.6,3);
    edge.divideScalar(len).add(tilt[i]);
    edge.y+=lift;
    edge.normalize();
    dx[i]=edge.x; dy[i]=edge.y; dz[i]=edge.z;
    px[i]=px[q]+len*dx[i]; py[i]=py[q]+len*dy[i]; pz[i]=pz[q]+len*dz[i];
  }
}

// ケヤキの細枝に緩い曲がりを付ける。シミュレーションの枝はほぼ直線で、交差すると針金のように見える。
// 場所だけで決まるなめらかな流れに沿ってずらすので、隣り合う枝はそろって曲がり、交差が増えず、年ごとに跳ねない。
// 太い枝は動かさず、親の動いた分は先の枝へそのまま渡す。
function curveTwigs(T,p){
  const {n,px,py,pz,par,dx,dy,dz,rad}=T, smooth=THREE.MathUtils.smoothstep;
  const s=p.seed*1.7, amount=smooth(p.age,4,14);
  if(!amount) return;
  const wave=(x,y,z,k)=>.125*Math.sin(2.3*x+1.4*y+s+k)*Math.cos(1.9*z-1.1*y+2.1*k)+.05*Math.sin(4.3*z+3.1*x-2.6*y+s*2.3+4*k);
  const flow=i=>[wave(px[i],py[i],pz[i],0),.6*wave(pz[i],px[i],py[i],2.4),wave(py[i],pz[i],px[i],5.1)];
  const field=Array.from({length:n},(_,i)=>flow(i)), move=new Float64Array(3*n);
  for(let i=1;i<n;i++){
    const q=par[i], w=amount*(1-smooth(rad[i],.018,.06));
    for(let k=0;k<3;k++) move[3*i+k]=move[3*q+k]+w*(field[i][k]-field[q][k]);
  }
  for(let i=1;i<n;i++){ px[i]+=move[3*i]; py[i]+=move[3*i+1]; pz[i]+=move[3*i+2]; }
  for(let i=1;i<n;i++){
    const q=par[i], x=px[i]-px[q], y=py[i]-py[q], z=pz[i]-pz[q], l=Math.hypot(x,y,z);
    if(l>1e-6){ dx[i]=x/l; dy[i]=y/l; dz[i]=z/l; }
  }
}

// ケヤキの枝を、付け根から先まで伸びやかな弧にする。続きの枝が年ごとに入れ替わるため、古い木ほど枝が
// 1〜2mごとに左右へ折れて扇形が崩れる。1本の枝に沿って前後4.5mまでの平均へ寄せ、付け根・先端・枝の行き先は残す。
// 側枝は付け根と同じだけ動かす。guided：幹のカーブを指定した木では幹を動かさない。
function combLimbs(T,amount,guided){
  if(!amount) return;
  const {n,px,py,pz,par,dx,dy,dz,cont,rad}=T, smooth=THREE.MathUtils.smoothstep, axes=[px,py,pz];
  const moved=new Float64Array(3*n);
  for(let start=1;start<n;start++){
    if(cont[par[start]]===start && par[start]>0) continue;
    const trunk=par[start]===0 && cont[0]===start;
    if(trunk && guided) continue;
    const nodes=[par[start]];
    for(let i=start;i>=0;i=cont[i]) nodes.push(i);
    const last=nodes.length-1;
    if(last<3 || rad[start]<.012) continue;
    const X=nodes.map(i=>axes.map(a=>a[i])), arc=[0];
    for(let k=1;k<=last;k++) arc.push(arc[k-1]+Math.hypot(...X[k].map((v,j)=>v-X[k-1][j])));
    for(let k=1;k<last;k++){
      const i=nodes[k];
      // 下幹は根張りと合わせてあるので動かさず、分かれ目の上から効かせる。
      const w=amount*smooth(rad[i],.008,.025)*(trunk ? smooth(py[i],4.5,8) : 1);
      if(!w) continue;
      // 端に近い所ほど窓を狭め、付け根と先端の位置を保つ。
      const reach=Math.min(4.5,arc[k],arc[last]-arc[k]);
      if(reach<.2) continue;
      let sum=0, c=[0,0,0];
      for(let j=0;j<=last;j++){
        const d=Math.abs(arc[j]-arc[k])/reach;
        if(d>=1) continue;
        const g=(1-d*d)**2*((arc[Math.min(last,j+1)]-arc[Math.max(0,j-1)])/2);
        sum+=g; for(let a=0;a<3;a++) c[a]+=g*X[j][a];
      }
      for(let a=0;a<3;a++) moved[3*i+a]=w*(c[a]/sum-X[k][a]);
    }
  }
  const carry=new Float64Array(3*n);
  for(let i=1;i<n;i++){
    const q=par[i], chain=cont[q]===i;
    for(let j=0;j<3;j++) carry[3*i+j]=carry[3*q+j]+(chain ? 0 : moved[3*q+j]);
  }
  for(let i=1;i<n;i++) for(let j=0;j<3;j++) axes[j][i]+=carry[3*i+j]+moved[3*i+j];
  for(let i=1;i<n;i++){
    const q=par[i], x=px[i]-px[q], y=py[i]-py[q], z=pz[i]-pz[q], l=Math.hypot(x,y,z);
    if(l>1e-6){ dx[i]=x/l; dy[i]=y/l; dz[i]=z/l; }
  }
}

// 桜らしい枝ぶりへ整える。主枝は盃形に開いて外へ流れ、老木では外周の枝先が自重で緩く下がる。
// 長さと太さは変えず、節ごとの向きだけを幹の分かれ目から見た外向きへ寄せる。
// 判定に使う値は位置と太さの連続な関数だけにして、年をまたいでも枝が跳ねないようにする。
function poiseCherry(T,p){
  const smooth=THREE.MathUtils.smoothstep, clamp=THREE.MathUtils.clamp;
  const mature=smooth(p.age,8,38), old=smooth(p.age,42,95);
  if(!mature) return;
  const {n,par,kids,cont,px,py,pz,dx,dy,dz,rad}=T;
  // 分かれ目は、幹の軸がこの樹種の分岐の高さを通る点とする。
  const level=p.sim.forkH*.85;
  let top=0;
  while(cont[top]>=0 && py[cont[top]]<level) top=cont[top];
  const next=cont[top]>=0 ? cont[top] : top;
  const t=next===top ? 0 : clamp((level-py[top])/Math.max(1e-6,py[next]-py[top]),0,1);
  const fx=px[top]+(px[next]-px[top])*t, fz=pz[top]+(pz[next]-pz[top])*t, fy=Math.min(level,py[next]);
  // 樹冠の広さと高さは、枝先の二乗平均で測る。1本の長い枝には引きずられない。
  let wide=0, tall=0, count=0;
  for(let i=1;i<n;i++) if(!kids[i].length){ wide+=(px[i]-fx)**2+(pz[i]-fz)**2; tall+=Math.max(0,py[i]-fy)**2; count++; }
  if(count<12) return;
  wide=Math.max(1,1.35*Math.sqrt(wide/count)); tall=Math.max(1,1.35*Math.sqrt(tall/count));
  const X=px.slice(), Y=py.slice(), Z=pz.slice();
  const hx=new Float64Array(n), hy=new Float64Array(n), hz=new Float64Array(n);
  const e=new THREE.Vector3(), heading=new THREE.Vector3();
  // 枝ごとの癖。付け根の位置だけから決めるので、年をまたいでも急には変わらない
  const habit=new Float64Array(n), along=new Float64Array(n);
  const wave=(x,y,z)=>Math.sin(9.1*x+4.3*y)*Math.sin(8.3*z-5.1*y+1.7)+.5*Math.sin(5.7*(x-z)+3.9*y+.6);
  for(let i=1;i<n;i++){
    const q=par[i];
    e.set(X[i]-X[q],Y[i]-Y[q],Z[i]-Z[q]);
    const len=e.length(), own=cont[q]===i;
    habit[i]=own && q ? habit[q] : clamp(wave(X[q],Y[q],Z[q]),-1,1);
    along[i]=(own ? along[q] : 0)+len;
    if(len<1e-6){ px[i]=px[q]; py[i]=py[q]; pz[i]=pz[q]; hx[i]=hx[q]; hy[i]=hy[q]; hz[i]=hz[q]; continue; }
    e.divideScalar(len);
    const weight=mature*smooth((Y[i]+Y[q])*.5-fy,.2,1.4);
    if(weight){
      const thin=1-smooth(rad[i],.045,.16);
      let ox=px[q]-fx, oz=pz[q]-fz;
      const reach=Math.hypot(ox,oz), side=smooth(reach,.6,2.6);
      ox/=reach||1; oz/=reach||1;
      const edge=reach/wide, high=(py[q]-fy)/tall;
      // 樹冠の内側へ戻る向きを外へ返す
      const inward=Math.max(0,-(e.x*ox+e.z*oz));
      const back=weight*side*inward*(.55+.75*thin);
      e.x+=ox*back; e.z+=oz*back;
      // 立ち過ぎた主枝を外へ開く
      const steep=weight*side*smooth(e.y,.55,.95)*(.1+.2*smooth(high,.35,1))*(.6+.8*p.open);
      e.x+=ox*steep; e.z+=oz*steep;
      // 外周ほど枝先が緩く下がる。若木と樹冠の内側では上を向いたまま
      const sag=weight*old*thin*smooth(edge,.45,1.15)*(.3+.3*smooth(len+rad[i]*20,0,.6))*(1+.75*habit[i]);
      e.y-=sag*smooth(e.y,-.6,.1);
      // 老木の垂れ枝は1本ずつ向きを変え、先へ向かって緩く波打たせる。同じ向きの直線が平行に並ぶのを防ぐ
      const sway=weight*old*(1-smooth(rad[i],.02,.08))*smooth(edge,.35,.8);
      if(sway){
        const swing=sway*(.3*habit[i]+.2*Math.sin(2.1*along[i]+5*habit[i])), lift=sway*.17*Math.sin(2.7*along[i]+9*habit[i]);
        e.x-=oz*swing; e.z+=ox*swing; e.y+=lift;
      }
      e.normalize();
      // 真下へ垂れる細い枝はしだれ桜に見えるので、斜め下までに留める
      const hang=thin*mature*smooth(-e.y,.4,.9);
      if(hang){ e.x+=ox*hang*.9; e.z+=oz*hang*.9; e.y+=hang*.55; e.normalize(); }
      // 腕より太い枝は下へ垂らさない。垂れるのは先の細い枝だけにする
      const firm=weight*smooth(rad[i],.04,.13);
      if(firm && e.y<-.12){ e.y+=(-.12-e.y)*firm; e.normalize(); }
      // 節ごとの向きが枝全体の流れから大きく外れたときだけ戻す
      if(cont[q]===i && hx[q]*hx[q]+hy[q]*hy[q]+hz[q]*hz[q]>1e-6){
        heading.set(hx[q],hy[q],hz[q]).normalize();
        // 太い枝は曲がりを緩く保ち、輪のように巻き戻らないようにする
        const stout=smooth(rad[i],.03,.08), off=1-smooth(e.dot(heading),.3+.25*stout,.9+.09*stout);
        if(off) e.lerp(heading,.7*weight*off).normalize();
      }
    }
    const keep=cont[q]===i ? Math.exp(-len/1.2) : 0;
    hx[i]=hx[q]*keep+e.x*(1-keep); hy[i]=hy[q]*keep+e.y*(1-keep); hz[i]=hz[q]*keep+e.z*(1-keep);
    dx[i]=e.x; dy[i]=e.y; dz[i]=e.z;
    px[i]=px[q]+len*e.x; py[i]=py[q]+len*e.y; pz[i]=pz[q]+len*e.z;
  }
}

// ケヤキの老木で、周りの枝先からぽつんと飛び出した長い枝を、樹冠の輪郭の近くまで縮める。続きの枝が途中で落ち、
// 1本だけ伸び残ると、葉の少ない枝が扇形から突き出して見える。分かれ目から見た方角ごとに、枝先の届く距離の目安を求め、
// それを大きく超える分だけを滑らかに詰める。細枝は形を変えず、付け根と一緒に動かす。
// keep：縮めたあとも各区間に残す、元の長さの割合。0より大きいと、節が重なったり枝が折り返したりしない
function gatherCrown(T,amount,forkH,keep=0){
  if(!amount) return;
  const {n,px,py,pz,par,dx,dy,dz,kids,rad}=T, smooth=THREE.MathUtils.smoothstep;
  let fork=0;
  while(T.cont[fork]>=0 && py[fork]<forkH*.9) fork=T.cont[fork];
  const ox=px[fork], oy=py[fork], oz=pz[fork], rows=9, cols=24;
  const sum=new Float64Array(rows*cols), count=new Float64Array(rows*cols);
  const locate=i=>{
    const x=px[i]-ox, y=py[i]-oy, z=pz[i]-oz, r=Math.hypot(x,y,z);
    return [r,(Math.asin(r ? y/r : 1)/Math.PI+.5)*rows,(Math.atan2(z,x)/(2*Math.PI)+1)*cols,x,y,z];
  };
  // 枝先を、角度で約30度の範囲に薄く広げて集計する。疎らな方角でも、隣の茂みの距離が目安になる。
  for(let i=1;i<n;i++){
    if(kids[i].length) continue;
    const [r,row,col]=locate(i);
    for(let a=0;a<rows;a++) for(let k=0;k<cols;k++){
      const lat=(a+.5-row)*Math.PI/rows, turn=(k+.5-col)*2*Math.PI/cols;
      const lon=Math.atan2(Math.sin(turn),Math.cos(turn))*Math.cos(((a+.5)/rows-.5)*Math.PI);
      const w=Math.exp(-(lat*lat+lon*lon)/.28);
      sum[a*cols+k]+=w*r**4; count[a*cols+k]+=w;
    }
  }
  const reach=sum.map((v,k)=>count[k]>1e-9 ? 1.12*(v/count[k])**.25 : Infinity);
  const at=(row,col)=>{
    const a=Math.floor(row-.5), b=Math.floor(col-.5), t=row-.5-a, u=col-.5-b;
    const get=(i,j)=>reach[Math.min(rows-1,Math.max(0,i))*cols+(j%cols+cols)%cols];
    return (get(a,b)*(1-u)+get(a,b+1)*u)*(1-t)+(get(a+1,b)*(1-u)+get(a+1,b+1)*u)*t;
  };
  // 周り2mほどの枝先の混み具合。1本だけ伸びた枝は、先が輪郭に届いていなくても、葉が少なく突き出して見える
  const cell=2, near=new Map(), key=(x,y,z)=>((x+512)*1024+y+512)*1024+z+512, spot=i=>[px[i],py[i],pz[i]].map(v=>Math.floor(v/cell));
  for(let i=1;i<n;i++) if(!kids[i].length){ const k=key(...spot(i)); near.set(k,(near.get(k)||0)+1); }
  const crowd=new Float64Array(n), tips=new Float64Array(n), all=[];
  for(let i=1;i<n;i++) if(!kids[i].length){
    const [x,y,z]=spot(i); let c=0;
    for(let a=-1;a<2;a++) for(let b=-1;b<2;b++) for(let d=-1;d<2;d++) c+=near.get(key(x+a,y+b,z+d))||0;
    crowd[i]=c; tips[i]=1; all.push(c);
  }
  const usual=all.sort((a,b)=>a-b)[all.length>>1]||1;
  for(let i=n-1;i>0;i--){ crowd[par[i]]+=crowd[i]; tips[par[i]]+=tips[i]; }
  const move=new Float64Array(3*n);
  for(let i=1;i<n;i++){
    const q=par[i], own=smooth(rad[i],.008,.02);
    const lone=1-smooth(crowd[i]/tips[i]/usual,.2,.75);
    const [r,row,col,x,y,z]=locate(i), limit=at(row,col)*(1-.3*lone), s=r/limit;
    const k=own && s>.85 ? amount*((.85+.22*(1-Math.exp(-(s-.85)/.22)))/s-1) : 0;
    const pull=[x*k,y*k,z*k];
    for(let j=0;j<3;j++) move[3*i+j]=move[3*q+j]+own*(pull[j]-move[3*q+j]);
  }
  const want=move.slice();
  if(keep) for(let i=1;i<n;i++){
    const q=par[i], o=[px[i]-px[q],py[i]-py[q],pz[i]-pz[q]], l=Math.hypot(...o); if(l<1e-6) continue;
    // 親を直した分も受け継ぐよう、区間の差分で比べる
    const d=o.map((v,j)=>v+want[3*i+j]-want[3*q+j]), along=(d[0]*o[0]+d[1]*o[1]+d[2]*o[2])/l, add=Math.max(0,keep*l-along)/l;
    for(let j=0;j<3;j++) move[3*i+j]=move[3*q+j]+d[j]-o[j]+o[j]*add;
  }
  for(let i=1;i<n;i++){ px[i]+=move[3*i]; py[i]+=move[3*i+1]; pz[i]+=move[3*i+2]; }
  for(let i=1;i<n;i++){
    const q=par[i], x=px[i]-px[q], y=py[i]-py[q], z=pz[i]-pz[q], l=Math.hypot(x,y,z);
    if(l>1e-6){ dx[i]=x/l; dy[i]=y/l; dz[i]=z/l; }
  }
}

// 桜の太さと枝張りを、国総研の街路樹・公園樹の回帰式（樹齢x年：胸高幹周 3.78x+16cm、枝張り .206x+3.2m）へ近づける。
// 式は決定係数が低く、並木も含むので、開けた場所の木として少し大きめに残す。100年の値は式の範囲外なので、老木の実測例も合わせて見た。
// 幹はそのままに、枝の横の長さだけを区間ごとに縮める。太さは幹と太い枝ほど大きく変え、小枝は変えない。
const cherrySpread=age=>1-.17*THREE.MathUtils.smoothstep(age,8,20)*(1-1.35*THREE.MathUtils.smoothstep(age,50,90));
function fitCherry(T,p){
  const smooth=THREE.MathUtils.smoothstep, {n,par,cont,px,py,pz,dx,dy,dz,rad}=T, age=p.age;
  const spread=cherrySpread(age);
  const girth=1-.2*smooth(age,12,28)*(1-smooth(age,34,78))+.13*smooth(age,70,105);
  const lift=1+.12*smooth(age,50,85);   // このあとかぎ形の枝をならすと樹冠が低くなる分
  const trunk=new Uint8Array(n), level=p.sim.forkH*.85;
  for(let i=0;i>=0;i=cont[i]){ trunk[i]=1; if(py[i]>=level) break; }
  const X=px.slice(), Y=py.slice(), Z=pz.slice(), R=rad[0];
  // 主枝どうしの高さの差を縮める。日なたの桜は主枝の先の高さが揃い、樹冠が丸くなる。1本だけ倍の高さに立つと傾いて見える
  const cut=p.sim.forkH*1.05, limb=new Int32Array(n).fill(-1), high=new Float64Array(n), size=new Float64Array(n), tips=new Float64Array(n);
  let base=0;
  while(cont[base]>=0 && py[cont[base]]<level) base=cont[base];
  for(let i=1;i<n;i++) limb[i]=limb[par[i]]>=0 ? limb[par[i]] : Y[i]>=cut ? i : -1;
  for(let i=1;i<n;i++) if(!T.kids[i].length && limb[i]>=0){
    size[limb[i]]+=Math.max(.3,Y[i]-Y[base]); tips[limb[i]]++;
  }
  let sum=0, all=0;
  for(let i=1;i<n;i++) if(tips[i]){ high[i]=size[i]/tips[i]; const w=rad[i]**2; sum+=w*high[i]; all+=w; }
  const even=.75*smooth(age,15,40)+.2*smooth(age,45,75), pace=new Float64Array(n).fill(1);
  for(let i=1;i<n;i++) if(tips[i]) pace[i]=1+(THREE.MathUtils.clamp(sum/all/high[i],.55,1.4)-1)*even*smooth(rad[i]/R,.12,.35);
  for(let i=1;i<n;i++) if(limb[i]>=0) pace[i]=pace[limb[i]];
  for(let i=1;i<n;i++){
    const q=par[i], k=limb[i]>=0 ? pace[i]*lift : 1, f=trunk[i] ? 1 : spread, x=(X[i]-X[q])*f, y=(Y[i]-Y[q])*k, z=(Z[i]-Z[q])*f, l=Math.hypot(x,y,z);
    px[i]=px[q]+x; py[i]=py[q]+y; pz[i]=pz[q]+z;
    if(l>1e-6){ dx[i]=x/l; dy[i]=y/l; dz[i]=z/l; }
  }
  for(let i=0;i<n;i++) rad[i]*=1+(girth-1)*smooth(rad[i]/R,.04,.4);
}

// 桜の樹冠の偏りを直す。1方向へだけ横に長く伸びた大枝を、付け根からの向きを保ったまま縮め、短い側は少し伸ばす。
// 枝先のある向きごとの届く距離の中央値と、調査データの枝張りを目安にする。地面近くまで垂れた枝先は、頭の高さほどへ持ち上げる。
function balanceCherry(T,p){
  const smooth=THREE.MathUtils.smoothstep, amount=smooth(p.age,15,40);
  if(!amount) return;
  const {n,px,py,pz,par,cont,dx,dy,dz,kids}=T, bins=36, level=p.sim.forkH*.9;
  const trunk=new Uint8Array(n); let fork=0;
  for(let i=0;i>=0;i=cont[i]){ trunk[i]=1; fork=i; if(py[i]>=level) break; }
  const ox=px[fork], oz=pz[fork], sum=new Float64Array(bins), count=new Float64Array(bins);
  const turn=(x,z)=>(Math.atan2(z,x)/(2*Math.PI)+1)*bins;
  for(let i=1;i<n;i++) if(!kids[i].length){
    const x=px[i]-ox, z=pz[i]-oz, r=Math.hypot(x,z), a=turn(x,z);
    for(let k=0;k<bins;k++){
      const d=((k+.5-a)%bins+1.5*bins)%bins-bins/2, w=Math.exp(-d*d/6);   // 幅は約17度
      sum[k]+=w*r**8; count[k]+=w;
    }
  }
  const reach=Array.from(sum,(v,k)=>count[k]>2 ? (v/count[k])**.125 : 0), some=reach.filter(v=>v).sort((a,b)=>a-b);
  if(some.length<4) return;
  const usual=some[some.length>>1], real=(.2058*p.age+3.17)/2;   // real：実測の枝張り（半分）
  const far=THREE.MathUtils.clamp(1.08*usual,1.05*real,1.25*real), near=.85*Math.max(usual,real);
  const scale=reach.map(v=>!v ? 1 : v>far ? (far+.2*(v-far))/v : v<near ? Math.min(1.18,near/v) : 1);
  const X=px.slice(), Y=py.slice(), Z=pz.slice();
  for(let i=1;i<n;i++){
    if(trunk[i]) continue;
    const x=X[i]-ox, z=Z[i]-oz, r=Math.hypot(x,z), a=turn(x,z)-.5, k=Math.floor(a), t=a-k;
    const f=scale[(k+bins)%bins]*(1-t)+scale[(k+1)%bins]*t, w=1+(f-1)*amount*smooth(r,.4,2.5);
    px[i]=ox+x*w; pz[i]=oz+z*w;
    if(Y[i]<3.2) py[i]=Y[i]+amount*smooth(r,1,2.5)*(3.2-1.3*(1-Math.exp((Y[i]-3.2)/1.3))-Y[i]);
  }
  for(let i=1;i<n;i++){
    const q=par[i], x=px[i]-px[q], y=py[i]-py[q], z=pz[i]-pz[q], l=Math.hypot(x,y,z);
    if(l>1e-6){ dx[i]=x/l; dy[i]=y/l; dz[i]=z/l; }
  }
}

// 桜の樹冠の空きを埋める。大枝が外へ開くと、中央が空いて樹冠が左右の傘に割れて見えるため、
// 丸い傘形の面の上で枝先のない所を探し、下の大枝から上へ伸びる枝を、同じ木の側枝を写して足す。
function fillCherryCrown(T,p){
  const smooth=THREE.MathUtils.smoothstep, amount=smooth(p.age,24,42);
  if(!amount) return;
  const {n,px,py,pz,par,cont,kids,dx,dy,dz,broken}=T, level=p.sim.forkH*.9;
  const low=new Uint8Array(n); let fork=0;
  for(let i=0;i>=0;i=cont[i]){ low[i]=1; fork=i; if(py[i]>=level) break; }
  const ends=[], count=new Int32Array(n).fill(1), whole=new Uint8Array(n).fill(1), far=Int32Array.from({length:n},(_,i)=>i), reach=new Float64Array(n);
  for(let i=n-1;i>0;i--){
    const q=par[i], l=reach[i]+Math.hypot(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]);
    if(!kids[i].length) ends.push(i);
    if(broken?.has(i)) whole[i]=0;
    count[q]+=count[i]; whole[q]&=whole[i];
    if(l>reach[q]){ reach[q]=l; far[q]=far[i]; }
  }
  if(ends.length<30) return;
  const part=(list,u)=>list.sort((x,y)=>x-y)[Math.floor(u*(list.length-1))];
  const cx=ends.reduce((v,i)=>v+px[i],0)/ends.length, cz=ends.reduce((v,i)=>v+pz[i],0)/ends.length;
  const top=part(ends.map(i=>py[i]),.95), wide=part(ends.map(i=>Math.hypot(px[i]-cx,pz[i]-cz)),.9), base=py[fork];
  // 側枝の写し元：折れ口のない、ほどよい大きさの枝
  const donors=[];
  for(let i=1;i<n;i++){
    const q=par[i], span=Math.hypot(px[far[i]]-px[q],py[far[i]]-py[q],pz[far[i]]-pz[q]);
    if(cont[q]!==i && whole[i] && count[i]>=25 && count[i]<=600 && span>.8*reach[i]) donors.push({root:i,span});
  }
  if(!donors.length) return;
  const pick=rng(p.seed*53+19), inner=rng(p.seed*61+23), late=smooth(p.age,36,44), goals=[[0,0,1]], turn=pick()*6.283;
  // 半径、本数、高さ（傘の面に対する比）。36年を過ぎた木では中ほどの高さにも置き、分かれた大枝の間に丸い穴が開かないようにする
  for(const [r,m,h] of [[.36,6,1],[.66,10,1],[.2,4,.68],[.45,7,.62]]) for(let k=0;k<m;k++) goals.push([r*wide,turn+r*9+k*2*Math.PI/m,h]);
  const usual=ends.length*.24**2, spots=ends.map(i=>[px[i],py[i],pz[i]]), used=[], add=[];
  for(const [r,a,h] of goals){
    const x=cx+r*Math.cos(a), z=cz+r*Math.sin(a), y=base+1.16*h*(top-base)*Math.sqrt(1-.85*(r/wide)**2);
    let near=0;
    for(const v of spots) if((h<1 ? Math.abs(v[1]-y)<.24*(top-base) : v[1]>base+.6*(y-base)) && Math.hypot(v[0]-x,v[2]-z)<.24*wide) near++;
    const draw=h<1 ? inner : pick, empty=(h<1 ? late : 1)*(1-smooth(near/usual,.2,.7)), u=[draw(),draw(),draw()];
    if(empty<.15) continue;
    let at=-1, best=1e9;
    for(let i=1;i<n;i++){
      if(low[i] || T.rad[i]<.04 || broken?.has(i) || cont[i]<0) continue;
      const ex=x-px[i], ey=y-py[i], ez=z-pz[i], l=Math.hypot(ex,ey,ez);
      if(l<.18*wide || l>.8*wide || ey<(h<1 ? .1 : .35)*l || used.some(j=>Math.hypot(px[i]-px[j],py[i]-py[j],pz[i]-pz[j])<.7)) continue;
      // 親の枝の向きから30〜70度開く所を選ぶ
      const c=(ex*dx[i]+ey*dy[i]+ez*dz[i])/l, score=l+wide*(1.2*Math.max(0,c-.85)+.5*Math.max(0,.3-c));
      if(score<best){ best=score; at=i; }
    }
    if(at<0) continue;
    const to=[x-px[at],y-py[at],z-pz[at]], l=Math.hypot(...to)*(.92+.2*u[0]);
    // 長さが合い、小枝の多い枝を選ぶ
    const fit=d=>Math.abs(Math.log(d.span/l))+.5*Math.max(0,Math.log(220/count[d.root]));
    const like=donors.slice().sort((d,e)=>fit(d)-fit(e)).slice(0,5), donor=like[Math.floor(u[1]*like.length)];
    used.push(at);
    add.push({at,to,root:donor.root,size:THREE.MathUtils.clamp(l/donor.span,.6,1.7)*(.45+.55*amount)*(.75+.25*empty)});
    for(let k=0;k<usual;k++) spots.push([x,y,z]);
  }
  // 側枝を失って1本の棒のように伸びる大枝には、外側の6割に約1.2mおきで側枝を足す
  const leaf=new Int32Array(n);
  for(const i of ends) leaf[i]=1;
  for(let i=n-1;i>0;i--) leaf[par[i]]+=leaf[i];
  for(let start=1;start<n;start++){
    if(cont[par[start]]===start || low[start] || T.rad[start]<.035 || !whole[start] || reach[start]<2.5 || leaf[start]>6*reach[start]) continue;
    let run=0, gap=0, side=pick()<.5 ? 1 : -1;
    for(let i=start;cont[i]>=0;i=cont[i]){
      const q=par[i], step=Math.hypot(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]); run+=step; gap+=step;
      if(kids[i].some(k=>k!==cont[i] && leaf[k]>4) || used.includes(i)) gap=0;
      const rest=reach[i];
      if(gap<1.2 || run<.4*(run+rest) || rest<.4) continue;
      // 枝の向きから左右交互に開き、少し上へ向ける
      const flat=Math.hypot(dx[i],dz[i])||1, l=THREE.MathUtils.clamp(.45*rest+.6,1,2.2)*(.85+.3*pick());
      const v=[dx[i]*.7-side*dz[i]/flat*.7,dy[i]*.4+.35,dz[i]*.7+side*dx[i]/flat*.7], m=Math.hypot(...v), to=v.map(c=>c/m*l);
      const fit=d=>Math.abs(Math.log(d.span/l))+.3*Math.max(0,Math.log(count[d.root]/80));
      const like=donors.slice().sort((d,e)=>fit(d)-fit(e)).slice(0,6), donor=like[Math.floor(pick()*like.length)];
      add.push({at:i,to,root:donor.root,size:THREE.MathUtils.clamp(l/donor.span,.5,1.4)*(.45+.55*amount)});
      side=-side; gap=0;
    }
  }
  if(!add.length) return;
  const rad=Array.from(T.rad), next=Array.from(cont), fill=[];
  for(const [m,{at,to,root,size}] of add.entries()){
    const a=par[root], e=far[root], v=[px[e]-px[a],py[e]-py[a],pz[e]-pz[a]], map=new Map([[a,at]]);
    // 方位を合わせてから、水平な軸のまわりに起こす。小枝の上下は保たれる
    const yaw=Math.atan2(to[2],to[0]), own=Math.atan2(v[2],v[0]), lift=Math.atan2(to[1],Math.hypot(to[0],to[2]))-Math.atan2(v[1],Math.hypot(v[0],v[2]));
    const c0=Math.cos(own), s0=Math.sin(own), c1=Math.cos(lift), s1=Math.sin(lift), c2=Math.cos(yaw), s2=Math.sin(yaw);
    const spin=(x,y,z)=>{ const f=x*c0+z*s0, g=z*c0-x*s0, h=f*c1-y*s1; return [h*c2-g*s2,f*s1+y*c1,h*s2+g*c2]; };
    const thick=Math.min(size**.9,.6*rad[at]/rad[root]);
    for(let i=root;i<n;i++){
      if(!map.has(par[i])) continue;
      if(i!==root && par[i]===a) continue;
      const k=px.length, q=map.get(par[i]), [x,y,z]=spin((px[i]-px[a])*size,(py[i]-py[a])*size,(pz[i]-pz[a])*size), d=spin(dx[i],dy[i],dz[i]);
      map.set(i,k); fill[k]=m+1;
      px.push(px[at]+x); py.push(py[at]+y); pz.push(pz[at]+z); dx.push(d[0]); dy.push(d[1]); dz.push(d[2]);
      par.push(q); kids[q].push(k); kids.push([]); next.push(-1);
      rad.push(rad[i]*(1+(thick-1)*smooth(rad[i],.006,.02)));
      T.order.push(T.order[i]); T.young.push(T.young[i]); T.light?.push(T.light[i]);
    }
    for(const [i,k] of map) if(i!==a && next[i]>=0) next[k]=map.get(next[i]);
  }
  T.n=px.length;
  T.fill=Uint16Array.from({length:T.n},(_,i)=>fill[i]||0);   // 足した枝の番号。小枝の塊（049）が使う
  T.rad=T.rad.constructor.from(rad); T.cont=cont.constructor.from(next); T.tips=new Int32Array(T.n);
  for(let i=T.n-1;i>=0;i--){ if(!kids[i].length) T.tips[i]=1; if(i) T.tips[par[i]]+=T.tips[i]; }
}

// 桜の老木の大枝を、先へ向けてなだらかに細らせる。先に残る枝の長さに見合う太さを超えた分を削る。
// 小枝の落ちた老木では、葉の多かった頃の太さのまま先近くまで続き、そこから急に細い枝へ変わって見えるため。
function taperCherry(T,amount){
  if(!amount) return;
  const {n,px,py,pz,par,rad,broken}=T, reach=new Float64Array(n);
  for(let i=n-1;i>0;i--){
    const q=par[i];
    // 折れて終わる枝は、折れる前に続いていた分を長さに足す（先の細りは fadeStubs が受け持つ）
    if(broken?.has(i)) reach[i]=Math.max(reach[i],6*rad[i]);
    reach[q]=Math.max(reach[q],reach[i]+Math.hypot(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]));
  }
  for(let i=1;i<n;i++){
    const cap=.008+.022*reach[i]**1.1;
    if(rad[i]>cap) rad[i]+=(cap-rad[i])*.8*amount;
  }
}

// 桜の老木の側枝を、親の枝の周りへ散らす。重さと光で枝がどれも同じ側へ出て同じ向きに垂れ、櫛の歯のように平行に並ぶため。
// 側枝ごとに、親の枝を軸に回し、開く角度も少し変える。先に付く枝は、付いている枝と一緒に回る。
// 向きは節の番号（src）で決めるので、樹齢が進んでも同じ枝は同じ側に残る。回して今より垂れる側へは回さない。
function fanTwigs(T,amount,seed){
  if(!amount) return;
  const {n,px,py,pz,par,dx,dy,dz,cont,rad,src}=T, smooth=THREE.MathUtils.smoothstep;
  const X=px.slice(), Y=py.slice(), Z=pz.slice(), turn=new Array(n).fill(null), far=Int32Array.from({length:n},(_,i)=>i);
  for(let i=n-1;i>0;i--) if(cont[par[i]]===i) far[par[i]]=far[i];
  const v=new THREE.Vector3(), axis=new THREE.Vector3(), side=new THREE.Vector3(), out=new THREE.Vector3(), q0=new THREE.Quaternion();
  for(let i=1;i<n;i++){
    const q=par[i], own=cont[q]===i;
    turn[i]=turn[q];
    const w=own || !q ? 0 : amount*(1-smooth(rad[i],.06,.12));
    if(w){
      const r=rng(seed*29+(src?.[i]??i)*37+11); r();
      const roll=w*(.45+.75*r())*(r()<.5 ? -1 : 1), open=w*.6*(r()-.4);
      const o=par[q]>=0 ? par[q] : q;
      axis.set(px[q]-px[o],py[q]-py[o],pz[q]-pz[o]);
      side.set(X[far[i]]-X[q],Y[far[i]]-Y[q],Z[far[i]]-Z[q]);
      if(turn[q]) side.applyQuaternion(turn[q]);
      if(axis.lengthSq()>1e-8 && side.lengthSq()>1e-6){
        axis.normalize(); side.normalize();
        const drop=a=>out.copy(side).applyAxisAngle(axis,a).y;
        const a=drop(roll)<Math.min(side.y,-.2) ? -roll : roll;
        q0.setFromAxisAngle(axis,drop(a)<Math.min(side.y,-.2) ? 0 : a);
        side.applyQuaternion(q0);
        out.crossVectors(axis,side);
        if(out.lengthSq()>1e-4) q0.premultiply(new THREE.Quaternion().setFromAxisAngle(out.normalize(),open));
        turn[i]=turn[q] ? q0.clone().multiply(turn[q]) : q0.clone();
      }
    }
    v.set(X[i]-X[q],Y[i]-Y[q],Z[i]-Z[q]);
    if(turn[i]) v.applyQuaternion(turn[i]);
    px[i]=px[q]+v.x; py[i]=py[q]+v.y; pz[i]=pz[q]+v.z;
    const l=v.length();
    if(l>1e-6){ dx[i]=v.x/l; dy[i]=v.y/l; dz[i]=v.z/l; }
  }
}

// 太い枝が途中で折れ返り、かぎ形や輪になった所を、付け根と先端を結ぶ一つの弧へ寄せる。実物の主枝はほぼまっすぐ立ち上がる。
// 直線距離に対する道のりが長い枝ほど強く効かせ、もともと素直な枝は動かさない。側枝は付け根と同じだけ動かす。
// from〜to：道のり÷直線距離がこの範囲で効き始める。amount：寄せる強さ。free：この長さ（親の太さとの比）より先を寄せきる
function unhookLimbs(T,amount=1,from=1.03,to=1.16,free=20){
  const {n,px,py,pz,par,dx,dy,dz,cont,rad}=T, smooth=THREE.MathUtils.smoothstep, axes=[px,py,pz];
  const moved=new Float64Array(3*n);
  for(let start=1;start<n;start++){
    if(cont[par[start]]===start || rad[start]<.015) continue;
    const nodes=[par[start]];
    for(let i=start;i>=0 && rad[i]>.006;i=cont[i]) nodes.push(i);
    const last=nodes.length-1;
    if(last<3) continue;
    const X=nodes.map(i=>axes.map(a=>a[i])), arc=[0];
    for(let k=1;k<=last;k++) arc.push(arc[k-1]+Math.hypot(...X[k].map((v,j)=>v-X[k-1][j])));
    const chord=Math.hypot(...X[last].map((v,j)=>v-X[0][j])), w=amount*smooth(arc[last]/Math.max(.1,chord),from,to)*smooth(rad[start],.015,.03);
    if(!w) continue;
    // 両端を通る二次曲線のうち、元の節に最も近いもの
    let den=0; const bow=[0,0,0];
    const base=k=>{ const u=arc[k]/arc[last]; return X[0].map((v,j)=>v+(X[last][j]-v)*u); };
    for(let k=1;k<last;k++){
      const u=arc[k]/arc[last], q=u*(1-u), b=base(k);
      den+=q*q; for(let j=0;j<3;j++) bow[j]+=q*(X[k][j]-b[j]);
    }
    const size=Math.hypot(...bow)/den, cap=Math.min(1,.9*chord/Math.max(1e-6,size));
    for(let k=1;k<last;k++){
      // 付け根では、親の太さに応じた長さだけ元の向きを残し、股の形を保つ
      const u=arc[k]/arc[last], b=base(k), own=w*smooth(arc[k]/rad[nodes[0]],free/4,free);
      for(let j=0;j<3;j++) moved[3*nodes[k]+j]=own*(b[j]+u*(1-u)*bow[j]/den*cap-X[k][j]);
    }
  }
  const carry=new Float64Array(3*n);
  for(let i=1;i<n;i++){
    const q=par[i], chain=cont[q]===i;
    for(let j=0;j<3;j++) carry[3*i+j]=carry[3*q+j]+(chain ? 0 : moved[3*q+j]);
  }
  for(let i=1;i<n;i++) for(let j=0;j<3;j++) axes[j][i]+=carry[3*i+j]+moved[3*i+j];
  for(let i=1;i<n;i++){
    const q=par[i], x=px[i]-px[q], y=py[i]-py[q], z=pz[i]-pz[q], l=Math.hypot(x,y,z);
    if(l>1e-6){ dx[i]=x/l; dy[i]=y/l; dz[i]=z/l; }
  }
}

// ケヤキの樹冠が、枝の少ない方角で割れたり、茂みの間に穴があいたりするのを防ぐ。分かれ目から見た枝先の多さを、
// まず方角、次に仰角で均すように、枝先ほど大きく回す。どの枝も同じ滑らかな写像で動くので、枝の並びとつながりは変わらない。
function fanCrown(T,p){
  const smooth=THREE.MathUtils.smoothstep, lerp=THREE.MathUtils.lerp, amount=.75*smooth(p.age,14,30), forkH=p.sim?.forkH||0;
  if(!amount || p.sim?.tc) return;
  const {n,px,py,pz,par,dx,dy,dz,kids}=T;
  let fork=0;
  while(T.cont[fork]>=0 && py[fork]<forkH*.9) fork=T.cont[fork];
  const ox=px[fork], oy=py[fork], oz=pz[fork], ends=[];
  for(let i=1;i<n;i++) if(!kids[i].length && py[i]>oy) ends.push(i);
  if(ends.length<40) return;
  const far=ends.reduce((a,i)=>a+Math.hypot(px[i]-ox,pz[i]-oz),0)/ends.length;
  const polar=i=>{ const x=px[i]-ox, y=py[i]-oy, z=pz[i]-oz, h=Math.hypot(x,z); return [h,y,(Math.atan2(z,x)/(2*Math.PI)+1)%1,Math.atan2(y,h)]; };
  const weigh=(h,y)=>amount*smooth(Math.hypot(h,y),.35*far,1.9*far)*smooth(y,-.5,1);

  // 方角：積み上げた割合と方角の差が、均すために回す角度になる
  const bins=72, step=2*Math.PI/bins, raw=new Float64Array(bins), turn=new Float64Array(bins+1);
  for(const i of ends){ const [h,,b]=polar(i); raw[Math.floor(b*bins)%bins]+=h; }
  const share=raw.map((_,k)=>{ let v=0; for(let j=-12;j<=12;j++) v+=raw[(k+j+bins)%bins]*Math.exp(-((j*step/.3)**2)/2); return v; });
  const total=share.reduce((a,b)=>a+b,0);
  for(let k=0;k<bins;k++) turn[k+1]=turn[k]+2*Math.PI*share[k]/total-step;
  const mean=turn.slice(0,bins).reduce((a,b)=>a+b,0)/bins;
  for(let i=1;i<n;i++){
    const [h,y,b]=polar(i), w=weigh(h,y);
    if(!w || h<1e-6) continue;
    const at=b*bins, k=Math.min(bins-1,Math.floor(at)), a=lerp(turn[k],turn[k+1],at-k)-mean;
    const by=w*.7*Math.tanh(a/.7), c=Math.cos(by), q=Math.sin(by), x=px[i]-ox, z=pz[i]-oz;
    px[i]=ox+x*c-z*q; pz[i]=oz+x*q+z*c;
  }

  // 仰角：方角ごとの枝先の分布を、木全体の分布へ寄せる
  const cols=24, rows=36, tall=Math.PI/2/rows, local=Array.from({length:cols},()=>new Float64Array(rows+1)), all=new Float64Array(rows+1);
  for(const i of ends){
    const [,,b,a]=polar(i);
    const from=Math.max(0,Math.floor(a/tall)-10), to=Math.min(rows,from+21), v=[];
    for(let r=from;r<to;r++) all[r+1]+=v[r]=Math.exp(-((((r+.5)*tall-a)/.1)**2)/2);
    for(let c=Math.ceil(b*cols)-5;c<b*cols+5;c++){
      const k=Math.exp(-(((c-b*cols)*2*Math.PI/cols/.32)**2)/2), into=local[(c+cols)%cols];
      for(let r=from;r<to;r++) into[r+1]+=k*v[r];
    }
  }
  for(const f of [all,...local]){
    for(let r=0;r<rows;r++) f[r+1]+=f[r]+1e-6;
    for(let r=0;r<=rows;r++) f[r]/=f[rows];
  }
  const shift=local.map(f=>f.map((v,r)=>{
    let q=0; while(q<rows-1 && all[q+1]<v) q++;
    return (q+THREE.MathUtils.clamp((v-all[q])/(all[q+1]-all[q]),0,1)-r)*tall;
  }));
  for(let i=1;i<n;i++){
    const [h,y,b,a]=polar(i), w=weigh(h,y);
    if(!w || h<1e-6 || a<=0) continue;
    const u=b*cols, c=Math.floor(u), v=Math.min(rows-1e-6,a/tall), r=Math.floor(v);
    const get=k=>lerp(shift[k%cols][r],shift[k%cols][r+1],v-r), by=lerp(get(c),get(c+1),u-c);
    const to=Math.min(Math.PI/2-.01,a+w*.4*Math.tanh(by/.4)), l=Math.hypot(h,y), k=l*Math.cos(to)/h;
    px[i]=ox+(px[i]-ox)*k; pz[i]=oz+(pz[i]-oz)*k; py[i]=oy+l*Math.sin(to);
  }
  for(let i=1;i<n;i++){
    const q=par[i], x=px[i]-px[q], y=py[i]-py[q], z=pz[i]-pz[q], l=Math.hypot(x,y,z);
    if(l>1e-6){ dx[i]=x/l; dy[i]=y/l; dz[i]=z/l; }
  }
}

// 葉が一か所に詰まった塊を、周りの疎らな所へほぐす。老木では、大枝の先だけに小枝が集まり、樹冠から離れた塊や、
// 梢に立つ塔のように見える。枝先の混み具合の坂を下る向きへ、空間全体を滑らかに少しずつ押し広げる。
// 外と下へは押さないので、輪郭は広がらず、枝も垂れない。
function loosenCrown(T,amount,forkH){
  if(!amount) return;
  const {n,px,py,pz,par,dx,dy,dz,kids}=T, smooth=THREE.MathUtils.smoothstep, cell=1.2, pad=4;
  let fork=0;
  while(T.cont[fork]>=0 && py[fork]<forkH*.9) fork=T.cont[fork];
  const ox=px[fork], oy=py[fork], oz=pz[fork], ends=[];
  for(let i=1;i<n;i++) if(!kids[i].length && py[i]>oy) ends.push(i);
  if(ends.length<200) return;
  const far=ends.reduce((a,i)=>a+Math.hypot(px[i]-ox,pz[i]-oz),0)/ends.length;
  const axes=[px,py,pz], g=[0,0,0];
  for(let pass=0;pass<8;pass++){
    const low=[], size=[];
    for(const a of axes){
      let min=Infinity, max=-Infinity;
      for(const i of ends){ min=Math.min(min,a[i]); max=Math.max(max,a[i]); }
      low.push(min-pad*cell); size.push(Math.ceil((max-min)/cell)+2*pad+1);
    }
    const [nx,ny,nz]=size, up=nx, deep=nx*ny;
    let field=new Float32Array(nx*ny*nz);
    // 格子の8隅へ分けて書き込む（add）か、値 v と勾配 g を読む
    const at=(x,y,z,add)=>{
      const u=(x-low[0])/cell, v=(y-low[1])/cell, w=(z-low[2])/cell, a=Math.floor(u), b=Math.floor(v), c=Math.floor(w);
      g[0]=g[1]=g[2]=0;
      if(a<1 || b<1 || c<1 || a>nx-3 || b>ny-3 || c>nz-3) return 0;
      let value=0;
      for(let e=0;e<8;e++){
        const k=a+(e&1)+up*(b+(e>>1&1))+deep*(c+(e>>2)), f=(e&1 ? u-a : 1-u+a)*(e&2 ? v-b : 1-v+b)*(e&4 ? w-c : 1-w+c);
        if(add){ field[k]+=f; continue; }
        value+=f*field[k];
        g[0]+=f*(field[k+1]-field[k-1]); g[1]+=f*(field[k+up]-field[k-up]); g[2]+=f*(field[k+deep]-field[k-deep]);
      }
      return value;
    };
    for(const i of ends) at(px[i],py[i],pz[i],true);
    for(let turn=0;turn<2;turn++) for(const step of [1,up,deep]){
      const next=new Float32Array(field.length);
      for(let k=step;k<field.length-step;k++) next[k]=.25*field[k-step]+.5*field[k]+.25*field[k+step];
      field=next;
    }
    const usual=Float64Array.from(ends,i=>at(px[i],py[i],pz[i])).sort()[ends.length>>1];
    for(let i=1;i<n;i++){
      const x=px[i]-ox, y=py[i]-oy, z=pz[i]-oz, r=Math.hypot(x,y,z), w=amount*smooth(r,.5*far,1.6*far)*smooth(y,-.5,1);
      if(!w) continue;
      const v=at(px[i],py[i],pz[i]), push=-w*.9/cell*smooth(v/usual,.6,1.8)/(v+.5*usual);
      const out=Math.max(0,push*(g[0]*x+g[1]*y+g[2]*z)/(r*r));
      const a=push*g[0]-out*x, b=Math.max(0,push*g[1]-out*y), c=push*g[2]-out*z, l=Math.hypot(a,b,c);
      if(l<1e-9) continue;
      const k=.6*Math.tanh(l/.6)/l;
      px[i]+=a*k; py[i]+=b*k; pz[i]+=c*k;
    }
  }
  for(let i=1;i<n;i++){
    const q=par[i], x=px[i]-px[q], y=py[i]-py[q], z=pz[i]-pz[q], l=Math.hypot(x,y,z);
    if(l>1e-6){ dx[i]=x/l; dy[i]=y/l; dz[i]=z/l; }
  }
}

// 樹冠の輪郭や葉のまとまりに合わせて空間を動かした後、細い枝を房ごとまとめて回し直す。
// 節を1つずつ動かしたままだと、下や横へ出た小枝の先だけが輪郭へ押し戻され、途中でかぎ形に折れて上へ向き直る。
// rest：動かす前の節の位置。太い枝は動かした後の位置に置き、細い枝は元の曲がり方を保って、先の枝の重心が動いた先へ向ける。
function carryTwigs(T,rest){
  const {n,px,py,pz,par,dx,dy,dz,rad}=T, smooth=THREE.MathUtils.smoothstep;
  const V=(a,i)=>new THREE.Vector3(a.px[i],a.py[i],a.pz[i]);
  const from=Array.from({length:n},(_,i)=>V(rest,i)), to=Array.from({length:n},(_,i)=>V(T,i));
  // 節から先の枝の、動かす前と後の重心と、先までの長さ
  const mass=new Float64Array(n), reach=new Float64Array(n), a=from.map(()=>new THREE.Vector3()), b=from.map(()=>new THREE.Vector3());
  for(let i=n-1;i>0;i--){
    const q=par[i], l=from[i].distanceTo(from[q]);
    mass[i]+=l; a[i].addScaledVector(from[i],l); b[i].addScaledVector(to[i],l);
    mass[q]+=mass[i]; a[q].add(a[i]); b[q].add(b[i]);
    reach[q]=Math.max(reach[q],reach[i]+l);
  }
  const turn=Array.from({length:n},()=>new THREE.Quaternion()), size=new Float64Array(n).fill(1);
  const step=new THREE.Vector3(), moved=new THREE.Vector3(), aim=new THREE.Quaternion(), u=new THREE.Vector3(), v=new THREE.Vector3();
  // 若木は主枝も細いので、幹の太さに合わせて基準を下げ、分かれ目の形を動かさない
  const thin=Math.min(.06,.2*rad[0]), stout=Math.min(.14,.45*rad[0]);
  for(let i=1;i<n;i++){
    const q=par[i], base=V(T,q), thick=smooth(rad[i],thin,stout);
    step.subVectors(from[i],from[q]); moved.subVectors(to[i],to[q]);
    const l=step.length();
    if(l<1e-6 || !mass[i]){ px[i]=base.x+moved.x; py[i]=base.y+moved.y; pz[i]=base.z+moved.z; turn[i].copy(turn[q]); size[i]=size[q]; continue; }
    // 太い枝の回り方は、そこから出る細い枝が受け継ぐ
    if(thick>0 && moved.lengthSq()>1e-12){
      aim.setFromUnitVectors(u.copy(step).normalize(),v.copy(moved).normalize());
      turn[i].copy(turn[q]).slerp(aim,thick);
    }else turn[i].copy(turn[q]);
    size[i]=size[q]+(1-size[q])*thick;
    if(thick<1){
      u.copy(a[i]).divideScalar(mass[i]).sub(from[q]); v.copy(b[i]).divideScalar(mass[i]).sub(base);
      const ul=u.length(), vl=v.length();
      if(ul>1e-6 && vl>1e-6){
        // 先の長い枝ほど、重心の動いた先へ向ける。短い枝先は親の回り方に従う
        const w=(1-thick)*(1-Math.exp(-l/.9))*smooth(reach[i]+l,.4,2);
        aim.setFromUnitVectors(u.divideScalar(ul),v.divideScalar(vl));
        turn[i].slerp(aim,w);
        size[i]+=(THREE.MathUtils.clamp(vl/ul,.65,1.35)-size[i])*w;
      }
      step.applyQuaternion(turn[i]).multiplyScalar(size[i]).lerp(moved,thick);
    }else step.copy(moved);
    px[i]=base.x+step.x; py[i]=base.y+step.y; pz[i]=base.z+step.z;
  }
  for(let i=1;i<n;i++){
    const q=par[i], x=px[i]-px[q], y=py[i]-py[q], z=pz[i]-pz[q], l=Math.hypot(x,y,z);
    if(l>1e-6){ dx[i]=x/l; dy[i]=y/l; dz[i]=z/l; }
  }
}
// 細い枝が1節で急に折れないように、折れた分を先の数節へ分けて緩い弧にする。
// 芽が枯れて側枝が続きになった所などに残る角で、節の間が40cmほどあるので、そのままでは針金を折ったように見える。
// 側枝の開きは実物の範囲に収め、親の枝が向きを変えた分だけ付け根から一緒に回す。
// 続きの枝が1節で曲がる角度の上限、側枝の開きの上限、分かれ目から見た樹冠の下の縁の仰角（ラジアン）
const TWIG_BEND=.3, TWIG_FORK=.95, TWIG_LOW=.42;
// low：これより垂れた枝を外へ返す仰角。モミジの枝は水平か下向きに広がるので、返さない
function easeTwigs(T,amount,forkH,low=TWIG_LOW){
  if(!amount) return;
  const {n,px,py,pz,par,dx,dy,dz,cont,rad}=T, smooth=THREE.MathUtils.smoothstep;
  const from=Array.from({length:n},(_,i)=>new THREE.Vector3(px[i],py[i],pz[i])), way=from.map(()=>new THREE.Vector3(0,1,0));
  let fork=0;
  while(cont[fork]>=0 && py[fork]<forkH*.9) fork=cont[fork];
  const ox=px[fork], oy=py[fork], oz=pz[fork];
  const turn=from.map(()=>new THREE.Quaternion()), old=new THREE.Vector3(), axis=new THREE.Vector3(), base=new THREE.Vector3(0,1,0);
  for(let i=1;i<n;i++){
    const q=par[i], step=way[i].subVectors(from[i],from[q]), l=step.length(), w=amount*(1-smooth(rad[i],.03,.06));
    if(l<1e-6){ px[i]=px[q]; py[i]=py[q]; pz[i]=pz[q]; way[i].copy(way[q]); turn[i].copy(turn[q]); continue; }
    step.divideScalar(l); old.copy(step);
    if(w && q>0){
      const next=cont[q]===i, limit=next ? TWIG_BEND : TWIG_FORK;
      if(!next) step.applyQuaternion(turn[q]);
      // 樹冠の下の縁より垂れた枝は、数節かけて緩く外へ返す。垂れたままだと、葉の房が下に離れて見える
      const out=Math.hypot(px[q]-ox,pz[q]-oz), below=low-Math.atan2(py[q]+l*step.y-oy,out);
      if(below>0 && step.y<.5){ step.y+=w*smooth(out,1,3)*Math.min(1,3*below)*(.5-step.y); step.normalize(); }
      const angle=way[q].angleTo(step);
      if(angle>limit){
        axis.crossVectors(way[q],step);
        if(axis.lengthSq()<1e-9) axis.crossVectors(way[q],Math.abs(way[q].y)<.9 ? base : old.set(1,0,0));
        step.copy(way[q]).applyAxisAngle(axis.normalize(),limit+(angle-limit)*(1-w));
      }
    }
    turn[i].setFromUnitVectors(old.subVectors(from[i],from[q]).divideScalar(l),step);
    dx[i]=step.x; dy[i]=step.y; dz[i]=step.z;
    px[i]=px[q]+l*step.x; py[i]=py[q]+l*step.y; pz[i]=pz[q]+l*step.z;
  }
}
// ケヤキの成木の樹冠を、実物の輪郭（分かれ目から扇形に開き、高さの6割で最も広く、上が丸い）へ寄せる。
// 枝張りは、孤立した成木の写真と測定値から樹高の約1倍、老木で1.1倍余りとする。分かれ目から見た向きごとに、
// 枝先の届く距離を輪郭までの距離と比べ、空間全体を滑らかに伸び縮みさせる。枝のつながりと凹凸の一部は残る。
// 分かれ目からの高さの割合と、最大の半径に対する広さ
const ZELKOVA_OUTLINE=[[.05,.34],[.12,.58],[.25,.82],[.4,.96],[.55,1],[.7,.94],[.82,.78],[.92,.53],[1,.02]];
function domeZelkova(T,p){
  const smooth=THREE.MathUtils.smoothstep, amount=.9*smooth(p.age,16,36), forkH=p.sim?.forkH||0;
  if(!amount || p.sim?.tc) return;
  const {n,px,py,pz,par,dx,dy,dz,kids}=T;
  let fork=0;
  while(T.cont[fork]>=0 && py[fork]<forkH*.9) fork=T.cont[fork];
  const ox=px[fork], oy=py[fork], oz=pz[fork], ends=[];
  for(let i=1;i<n;i++) if(!kids[i].length && py[i]>oy) ends.push(i);
  if(ends.length<40) return;
  const top=ends.map(i=>py[i]).sort((a,b)=>a-b)[Math.floor(.985*ends.length)], high=top-oy;
  const spread=(.96+.18*smooth(p.age,40,110))*(1+.35*((p.open??.5)-.5));
  const wide=.5*top*spread;
  const outline=ZELKOVA_OUTLINE.map(([t,w])=>[Math.atan2(t*high,w*wide),Math.hypot(t*high,w*wide)]);
  const edge=a=>{
    if(a<=outline[0][0]) return outline[0][1];
    for(let k=1;k<outline.length;k++) if(a<=outline[k][0]){
      const [a0,r0]=outline[k-1],[a1,r1]=outline[k];
      return r0+(r1-r0)*(a-a0)/(a1-a0);
    }
    return high;
  };
  const rows=12, cols=24, sum=new Float64Array(rows*cols), count=new Float64Array(rows*cols);
  const polar=i=>{ const x=px[i]-ox,y=py[i]-oy,z=pz[i]-oz,h=Math.hypot(x,z); return [Math.hypot(h,y),Math.atan2(y,h),Math.atan2(z,x),x,y,z,h]; };
  for(const i of ends){
    const [r,a,b]=polar(i);
    const far=r**6;
    for(let j=0;j<rows;j++){
      const lat=(j+.5)*Math.PI/2/rows, slope=Math.cos(lat);
      if(Math.abs(lat-a)>.9) continue;
      for(let k=0;k<cols;k++){
        let turn=(k+.5)*2*Math.PI/cols-b;
        if(turn>Math.PI) turn-=2*Math.PI;
        const lon=turn*slope;
        if(Math.abs(lon)>.9) continue;
        const w=Math.exp(-((lat-a)**2+lon*lon)/.07);
        sum[j*cols+k]+=w*far; count[j*cols+k]+=w;
      }
    }
  }
  const scale=sum.map((v,k)=>{
    const a=(Math.floor(k/cols)+.5)*Math.PI/2/rows;
    // 枝先の6乗平均は、輪郭のおよそ9割の所にある
    return count[k]>.05 ? THREE.MathUtils.clamp(.92*edge(a)/(v/count[k])**(1/6),.62,1.45) : 1;
  });
  const at=(a,b)=>{
    const row=a/(Math.PI/2)*rows-.5, col=((b/(2*Math.PI)+1)*cols)-.5, j=Math.floor(row), k=Math.floor(col), t=row-j, u=col-k;
    const get=(q,c)=>scale[Math.min(rows-1,Math.max(0,q))*cols+(c%cols+cols)%cols];
    return (get(j,k)*(1-u)+get(j,k+1)*u)*(1-t)+(get(j+1,k)*(1-u)+get(j+1,k+1)*u)*t;
  };
  const low=.2+.14*smooth(p.age,60,100), X=px.slice(), Y=py.slice(), Z=pz.slice();
  for(let i=1;i<n;i++){
    const [r,a,b,x,y,z,h]=polar(i);
    const w=amount*smooth(r,.8,.45*high)*smooth(y,-.5,1);
    if(!w || h<1e-6) continue;
    // 水平に近い枝は、扇の下の縁まで持ち上げる
    const lift=a+w*.09*Math.log(1+Math.exp((low-a)/.09)), k=1+w*(at(a,b)-1), R=r*k;
    X[i]=ox+x/h*R*Math.cos(lift); Z[i]=oz+z/h*R*Math.cos(lift); Y[i]=oy+R*Math.sin(lift);
  }
  for(let i=1;i<n;i++){ px[i]=X[i]; py[i]=Y[i]; pz[i]=Z[i]; }
  for(let i=1;i<n;i++){
    const q=par[i], x=px[i]-px[q], y=py[i]-py[q], z=pz[i]-pz[q], l=Math.hypot(x,y,z);
    if(l>1e-6){ dx[i]=x/l; dy[i]=y/l; dz[i]=z/l; }
  }
}

// 桜の樹冠で折れて終わる太い枝。同じ太さのまま長く伸びてぶつ切りに見えるので、葉のない区間を短くし、折れ口へ向けて細らせる。
function fadeStubs(T){
  const {par,kids,px,py,pz,rad,broken}=T;
  for(const tip of broken?.keys()||[]){
    if(rad[tip]<.03) continue;
    const nodes=[tip];
    let q=tip, bare=0;
    for(;par[q]>=0;q=par[q]){
      bare+=Math.hypot(px[q]-px[par[q]],py[q]-py[par[q]],pz[q]-pz[par[q]]);
      if(kids[par[q]].length>1) break;
      nodes.push(par[q]);
    }
    const root=par[q];
    if(root<0 || !bare) continue;
    const base=rad[nodes.at(-1)], scale=Math.min(1,(4*base+.12)/bare);
    const [x,y,z]=[px[root],py[root],pz[root]];
    let left=0;
    nodes.forEach(i=>{
      const p=par[i], step=Math.hypot(px[i]-px[p],py[i]-py[p],pz[i]-pz[p]);
      rad[i]*=1-.42*(1-left/bare)**1.5;
      left+=step;
    });
    // 折れ口までの枝も、手前から緩く細らせる。脇の枝より細くはしない
    let below=nodes.at(-1);
    for(let i=root,d=0;par[i]>=0 && T.cont[i]===below && d<4;below=i,i=par[i]){
      let least=rad[below]*1.02;
      for(const j of kids[i]) if(j!==below) least=Math.max(least,rad[j]*1.15);
      rad[i]=Math.max(Math.min(rad[i],least),rad[i]*(1-.42*(1-d/4)));
      d+=Math.hypot(px[i]-px[par[i]],py[i]-py[par[i]],pz[i]-pz[par[i]]);
    }
    for(const i of nodes){ px[i]=x+(px[i]-x)*scale; py[i]=y+(py[i]-y)*scale; pz[i]=z+(pz[i]-z)*scale; }
  }
}
