// その年に残った枝の次数と枝齢から、古い枝の垂れと新梢の立ち上がりを分ける。
// 履歴は変更しない。節間を積み直してから長さ・太さ・接合部を求める。
function shapeHabit(T,p){
  const pine=p.species==='マツ';
  if((!pine && p.species!=='サクラ') || p.crown || p.sim?.tc) return;
  const {px,py,pz,dx,dy,dz,par,order,young}=T;
  const smooth=THREE.MathUtils.smoothstep, n=px.length;
  const source=Array.from({length:n},(_,i)=>new THREE.Vector3(px[i],py[i],pz[i]));
  const age=smooth(p.age,5,pine?42:32), open=age*(0.55+0.75*p.open);
  const phase=rng(p.seed*131+73)()*2*Math.PI;
  const run=new Float32Array(n);
  // 太い横枝から伸びる側枝は同じ棚を共有。方角と枝齢で棚ごとの張り出しを変える。
  const arm=new Int32Array(n);
  const reach=new Float32Array(n);
  const height=pine ? py.reduce((h,y)=>Math.max(h,y),0) : 0;
  // 元の主軸が早期に失われた個体では、生き残った樹頂への経路を主幹として扱う。
  // 元のシミュレーションの次数は変更しない。
  if(pine && height>0){
    const main=py.reduce((h,y,i)=>order[i] ? h : Math.max(h,y),0);
    if(main<0.46*height){
      const axis=new Uint8Array(n);
      for(let i=py.indexOf(height);i>0;i=par[i]) axis[i]=1;
      const original=order.slice();
      for(let i=1;i<n;i++){
        const q=par[i];
        order[i]=axis[i] ? 0 : order[q]+(axis[q] || original[i]>original[q] ? 1 : 0);
      }
    }
  }
  // 枝先の新梢を数え、太い軸とそれを支える分岐を特定する。
  const shoots=new Uint32Array(n), remaining=new Float32Array(n);
  for(let i=n-1;i>0;i--){
    if(young[i]<=2 && !T.broken?.has(i)) shoots[i]++;
    const q=par[i];
    shoots[q]+=shoots[i];
    if(order[q]===1 && order[i]===1)
      remaining[q]=Math.max(remaining[q],remaining[i]+source[i].distanceTo(source[q]));
  }
  const edge=new THREE.Vector3();
  for(let i=1;i<n;i++){
    const q=par[i], level=order[i];
    edge.subVectors(source[i],source[q]);
    const length=edge.length();
    if(!length) continue;
    run[i]=(order[q]===level ? run[q] : 0)+length;
    edge.divideScalar(length);
    const old=smooth(young[i],1,8);
    const h=source[i].y;
    let scale=1;
    // 主枝ごとに同じ開放方向を共有。枝の実長に対する位置で自重と先端の立ち上がりを分ける。
    if(level){
      arm[i]=order[q] ? arm[q] : i;
      if(arm[i]===i){
        const az=Math.atan2(edge.z,edge.x);
        reach[i]=Math.cos(az-phase)*0.68+0.32*Math.sin(az*3+phase+h);
      }
    }
    const base=arm[i], spread=reach[base];
    const span=run[i]+remaining[i], u=(run[i]-.5*length)/span;
    const bearing=level===1 ? age*smooth(span,1.2,4)*smooth(shoots[base],2,26) : 0;
    if(pine){
      // 幹は個体固有の向きに緩く偏り、数年分の伸長で向きを戻す。
      if(level===0){
        const sway=age*swayOf(p)*(0.37*Math.sin(h*0.64+phase)+0.12*Math.sin(h*1.21-phase));
        const lean=age*leanOf(p), way=leanDir(p,phase);
        edge.x+=Math.cos(phase)*sway+Math.cos(way)*0.18*lean;
        edge.z+=Math.sin(phase)*sway+Math.sin(way)*0.18*lean;
        // 樹冠上部では芯の伸長が鈍り、側方へ流れる。
        const top=age*smooth(h,0.58*p.H,0.92*p.H);
        edge.x+=Math.cos(way+1.2)*top*0.36*leanOf(p);
        edge.z+=Math.sin(way+1.2)*top*0.36*leanOf(p);
        scale=1-0.16*age-0.20*top;
      }else{
        // 下枝は自重で水平に近づき、当年枝は上を向く。
        const low=1-smooth(h,0.33*p.H,0.88*p.H);
        const transition=smooth(run[i],0,level===1?2.3:0.9);
        const strength=open*(level===1?0.64:0.56)*old*transition;
        edge.y+=0.22*old*(1-transition)*age;
        edge.y+=(0.12+0.2*p.upright-low*(0.24+0.24*p.bend)-edge.y)*strength;
        // 老枝の先で、短い側枝ほど葉の棚を作り、新梢だけが上を向く。
        if(level>=2) edge.y*=1-0.38*open*smooth(young[i],1,4);
        edge.y+=0.38*(1-old)*age;
        if(order[q]===level && old){
          edge.lerp(new THREE.Vector3(dx[q],dy[q],dz[q]),0.25*old*age);
        }
        const mature=age*smooth(young[base],4,18);
        if(level===1){
          // 低い棚ほど元から張り出し、先端だけを光に向ける。
          const shelf=bearing*low*smooth(py[q],1.3,4);
          edge.y+=shelf*(.42*smooth(u,.52,.9)-old*(.29+.16*spread)*smooth(u,.04,.4));
        }else{
          const rise=py[q]-py[base];
          edge.y-=mature*old*transition*THREE.MathUtils.clamp(rise*0.14,-0.23,0.32);
        }
        if(!T.pineStem?.[i] && level<=3){
          const mass=smooth(shoots[i],2,32);
          const wood=mature*old*mass;
          // 年輪の古い横枝が荷重で下がり、分岐を経て上へ返す。
          const along=run[i]-length*0.5;
          const sweep=(level===1 ? u*4.2 : along*.96)+phase+base*2.4;
          const flex=wood*smooth(along,0,0.95)*smooth(py[q],1.5,3);
          const turn=flex*(0.23*Math.cos(sweep)+0.09*Math.sin(sweep*1.7));
          const x=edge.x;
          edge.x-=turn*edge.z;
          edge.z+=turn*x;
          edge.y+=flex*(0.22*Math.sin(sweep)+0.055*Math.sin(1.6*sweep));
          if(level>=2){
            // 内側の側枝は付け根から立ち、外へ張り出すほど水平に寝る。
            const origin=par[base];
            const r=Math.hypot(px[q]-px[origin],pz[q]-pz[origin]);
            const inside=1-smooth(r,0.10*height,0.32*height);
            edge.y+=mature*old*inside*(0.12+0.23*mass)*(1-smooth(along,0.4,2.1));
          }
        }
        // 幹から離れた老枝ほど水平伸長を抑える。上向きの芯や末端の新梢は残す。
        const origin=par[base];
        const distance=Math.hypot(source[i].x-source[origin].x,source[i].z-source[origin].z);
        const wide=smooth(distance/Math.max(2,height),0.12,0.57);
        const lateral=1-smooth(edge.y,0.38,0.90);
        const compact=mature*lateral*(0.36+0.64*old)*(0.14+0.40*wide);
        scale=1-age*(level===1?0.19:0.27)+mature*spread*(level===1?0.17:0.055);
        scale*=1-compact;
        // 過去に芯を担った区間では、上向きの成長と節間長を残す。
        if(T.pineStem?.[i]){
          const rise=(source[i].y-source[q].y)/length;
          edge.y+=0.72*Math.max(0,rise-edge.y);
          scale+=0.52*(0.89-scale);
        }
      }
    }else if(!level){
      // 低い幹は株ごとに異なる向きへ傾く。
      const lean=age*leanOf(p)*smooth(h,0,1.8)*.38;
      const twist=leanDir(p,phase)+0.43*h;
      edge.x+=Math.cos(twist)*lean*1.45;
      edge.z+=Math.sin(twist)*lean*1.45;
    }else{
      // 太い腕から上へ返す若枝。短枝の節間は詰め、樹冠の上端ほど伸びを抑える。
      const exposed=smooth(h,0.34*p.H,0.86*p.H);
      const load=old*open*(0.12+0.22*p.bend);
      edge.y-=load*(0.52+0.48*exposed);
      if(bearing){
        // 低い主枝は外へ弧を描き、上の枝は樹冠の芯として高さを保つ。
        const low=1-smooth(source[par[base]].y/p.H,.22,.68);
        const arc=bearing*low*(.7+.3*spread);
        const out=smooth(u,.03,.32)*(1-smooth(u,.48,.86));
        edge.y+=arc*(.48*smooth(u,.52,.94)-.62*old*out*open);
        const turn=arc*.37*Math.sin(phase+base*2.4+u*3.8);
        const x=edge.x;
        edge.x-=turn*edge.z;
        edge.z+=turn*x;
      }
      edge.y+=(1-old)*(0.12+0.24*p.upright);
      scale=1-age*((level===1?0.12:0.21)+0.12*exposed);
    }
    if(pine){
      // 樹頂は横への伸長を抑え、上部の側枝を少し立てて芯の周りに集める。
      const crown=age*smooth(h/Math.max(height,1),0.64,0.93);
      if(level>0 && !T.pineStem?.[i]){
        edge.y+=crown*old*0.22;
        scale*=1-0.37*crown;
      }else if(edge.y>0) scale*=1-0.35*crown;
    }
    edge.normalize();
    dx[i]=edge.x; dy[i]=edge.y; dz[i]=edge.z;
    px[i]=px[q]+edge.x*length*scale;
    py[i]=py[q]+edge.y*length*scale;
    pz[i]=pz[q]+edge.z*length*scale;
  }
  // 芯が立っていても、周囲の側枝だけが水平な一段に潰れることがある。
  // 新梢の中央80%と樹頂を調べ、潰れたときだけ成長時の高低差を戻す。
  if(pine && age && height>0){
    const tips=py.filter((_,i)=>young[i]<=2 && !T.broken.has(i)).sort((a,b)=>a-b);
    if(tips.length<20) return;
    const at=u=>tips[Math.floor(u*tips.length)];
    const top=py.reduce((a,b)=>Math.max(a,b),0);
    const flat=Math.max(1-smooth((at(0.9)-at(0.1))/top,0.22,0.39),
      1-smooth(at(0.5)/top,0.26,0.39),1-smooth(top/height,0.45,0.63));
    const weight=age*flat*0.76;
    if(!weight) return;
    for(let i=1;i<n;i++){
      const q=par[i], y=source[i].y;
      const lift=0.25*height*smooth(y/height,0.4,0.96)*smooth(py[i]/top,0.08,0.38)*(1-smooth(py[i]/top,0.62,1));
      py[i]+=weight*lift;
      edge.set(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]).normalize();
      dx[i]=edge.x; dy[i]=edge.y; dz[i]=edge.z;
    }
  }
}

// 何年も新梢を出していない一本の枯れ込みだけを短くする。
// 成長履歴、分岐を支える軸、折れ口に至る経路は維持する。
function shortenPineSnags(T,p){
  const {px,py,pz,par,kids,young,order,broken}=T;
  const keep=new Uint8Array(px.length).fill(1);
  for(let i=1;i<px.length;i++){
    if(kids[i].length || broken.has(i) || young[i]<=Math.max(5,p.leafYears)) continue;
    let j=i, length=0;
    while(j>0 && order[j]>0 && !T.pineStem?.[j]){
      const q=par[j];
      length+=Math.hypot(px[j]-px[q],py[j]-py[q],pz[j]-pz[q]);
      if(kids[q].length!==1) break;
      j=q;
    }
    if(length>1.4 && j>0 && kids[par[j]].length>1){
      for(let k=i;k!==j;k=par[k]) keep[k]=0;
    }
  }
  const map=new Int32Array(px.length), out=newTree();
  out.broken=new Map(); out.order=[]; out.young=[];
  for(let i=0;i<px.length;i++) if(keep[i]){
    map[i]=out.add(px[i],py[i],pz[i],i?map[par[i]]:-1,T.dx[i],T.dy[i],T.dz[i]);
    out.order.push(order[i]); out.young.push(young[i]); if(T.src) (out.src??=[]).push(T.src[i]);
    if(broken.has(i)) out.broken.set(map[i],broken.get(i));
  }
  out.scars=(T.scars||[]).filter(a=>keep[a.node]).map(a=>({...a,node:map[a.node]}));
  return out;
}

// 下幹が一方向へ傾いた後に芯を立て直す。横枝は付け根と同じだけ移動する。
function bendOldPine(T,p){
  const bend=leanOf(p);
  const amount=THREE.MathUtils.smoothstep(p.age,12,64)*(bend<=1 ? bend : 1+0.25*(bend-1));
  if(!amount || p.crown || p.sim?.tc) return;
  const {px,py,pz,par,order,dx,dy,dz}=T;
  const R=rng(p.seed*731+97), angle=leanDir(p,R()*Math.PI*2);
  const x=Math.cos(angle), z=Math.sin(angle);
  const height=py.reduce((h,y)=>Math.max(h,y),0);
  const span=height*(.44+.12*R()), shift=span*(.18+.1*R());
  if(span<1) return;
  const ox=new Float32Array(T.n), oz=new Float32Array(T.n);
  const arch=u=>u>0 && u<1 ? Math.sin(Math.PI*u)**2 : 0;
  for(let i=1;i<T.n;i++){
    const q=par[i];
    if(order[i]===0){
      const h=py[i];
      const a=span*(.14*arch(h/span)-.08*arch((h-span*.75)/(span*1.23)));
      const b=span*.065*arch((h-shift)/(span*1.18));
      ox[i]=amount*(x*a-z*b);
      oz[i]=amount*(z*a+x*b);
    }else{
      ox[i]=ox[q]; oz[i]=oz[q];
    }
    px[i]+=ox[i]; pz[i]+=oz[i];
    const u=px[i]-px[q],v=py[i]-py[q],w=pz[i]-pz[q];
    const len=Math.hypot(u,v,w)||1;
    dx[i]=u/len; dy[i]=v/len; dz[i]=w/len;
  }
}

// 横枝の曲げ負荷を、支える最長経路とその傾きで近似する。
// 細長さが極端な場合だけ節間を短縮し、残った長さに応じて基部を太らせる。
function supportLongBranches(T,thickness,maxSupport=Infinity){
  const {px,py,pz,par,rad,order,broken}=T,n=par.length;
  const smooth=THREE.MathUtils.smoothstep;
  // 成長時の次数は一本の枝の途中でも変わる。連続軸から外れる分岐だけを数える。
  const level=new Uint8Array(n);
  for(let i=1;i<n;i++){
    const q=par[i];
    level[i]=Math.min(3,level[q]+(T.cont[q]===i ? 0 : 1));
  }
  const reach=new Float64Array(n), factor=new Float64Array(n).fill(1);
  for(let i=n-1;i>0;i--){
    const q=par[i], x=px[i]-px[q], y=py[i]-py[q], z=pz[i]-pz[q];
    const length=Math.hypot(x,y,z), lateral=Math.hypot(x,z)/(length||1);
    if(order[i] && !broken?.has(i)){
      const run=reach[i]+length;
      const excess=smooth(run*thickness/(2*rad[i]),48,95)*smooth(run,.65,1.75);
      factor[i]=1-0.38*excess*(lateral*lateral);
      const load=reach[i]+length*factor[i];
      if(level[i]===1 || level[i]===2){
        // 長い主枝ほど付け根を強く補い、先端に向けて補強を減らす。
        const support=level[i]===1 ? 1+.7*smooth(load,3,10) : 1;
        const floor=thickness*Math.min(maxSupport,support*load/(108-32*lateral));
        rad[i]+=smooth(load,.45,1.05)*Math.max(0,floor-rad[i]);
      }
    }
    reach[q]=Math.max(reach[q],reach[i]+length*factor[i]);
  }
  // 三次以降と幹の芯を引き継いだ細枝は太さを維持し、先を同じ比率で縮める。
  const scale=new Float64Array(n).fill(1);
  for(let i=1;i<n;i++){
    if(level[i]<3 && !(level[i]===0 && order[i])) continue;
    const q=par[i];
    const run=reach[i]+factor[i]*Math.hypot(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]);
    const limit=Math.max(1.18,164*rad[i]/Math.max(.01,thickness));
    scale[i]=Math.min(scale[q],limit/(run||1));
    factor[i]*=scale[i];
  }
  // 元の細さで短縮量を決めた後、分岐直前のくびれを防ぐ。
  for(let i=n-1;i>0;i--) if(par[i]>0) rad[par[i]]=Math.max(rad[par[i]],rad[i]);
  // 子の座標がまだ元の状態であるうちに、短縮分を算出する。
  for(const axis of [px,py,pz]){
    const shift=new Float64Array(n);
    for(let i=1;i<n;i++) shift[i]=shift[par[i]]+(axis[i]-axis[par[i]])*(factor[i]-1);
    for(let i=1;i<n;i++) axis[i]+=shift[i];
  }
  for(let i=1;i<n;i++) rad[i]=Math.min(rad[i],rad[par[i]]);
}
