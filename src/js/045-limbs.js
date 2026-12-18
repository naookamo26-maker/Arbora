// 同じ高さで幹に沿って立つ主枝に、半径に応じたスペースを確保する。
// 骨と葉を作る前に処理し、側枝も親と同じ量だけ動かす。
function spaceMainLimbs({n,px,py,pz,par,dx,dy,dz,cont,rad,kids}){
  const V=i=>new THREE.Vector3(px[i],py[i],pz[i]);
  const limbs=[], shift=new Array(n);
  for(let p=0; p>=0 && cont[p]>=0; p=cont[p]){
    const axis=V(cont[p]).sub(V(p)).normalize();
    for(const s of kids[p]){
      if(s===cont[p] || rad[s]<0.025 || rad[s]<rad[p]*0.38) continue;
      const R=rad[p], origin=V(p);
      let j=s;
      while(cont[j]>=0 && V(j).distanceTo(origin)<7*R) j=cont[j];
      const d=V(j).sub(origin);
      if(d.clone().normalize().dot(axis)<0.72) continue;
      d.addScaledVector(axis,-axis.dot(d));
      if(d.length()<1e-5) continue;
      limbs.push({s,R,origin,axis,dir:d.normalize()});
    }
  }
  // 近くで同じ方向に出る枝どうしを少し開く。
  for(let pass=0;pass<6;pass++) for(const a of limbs) for(const b of limbs){
    if(a.s>=b.s || a.origin.distanceTo(b.origin)>5*Math.max(a.R,b.R)) continue;
    const delta=a.dir.clone().sub(b.dir), len=delta.length();
    if(len>=1) continue;
    if(len<1e-5) delta.crossVectors(a.axis,a.dir);
    delta.normalize().multiplyScalar(0.27*(1-len));
    a.dir.add(delta).normalize(); b.dir.sub(delta).normalize();
  }
  for(const {s,R,origin,axis,dir} of limbs){
    let dist=0;
    for(let i=s;i>=0;i=cont[i]){
      dist+=V(i).distanceTo(V(par[i]));
      const t=dist/R;
      if(t>14) break;
      const side=V(i).sub(origin);
      side.addScaledVector(axis,-side.dot(axis));
      const span=(R+rad[s])*1.25*(1-Math.exp(-t*0.48));
      const weight=1-THREE.MathUtils.smoothstep(t,3,14);
      shift[i]=dir.clone().multiplyScalar(Math.max(side.length(),span)).sub(side).multiplyScalar(weight);
    }
  }
  for(let i=1;i<n;i++){
    if(!shift[i]) shift[i]=shift[par[i]];
    if(shift[i]){
      px[i]+=shift[i].x; py[i]+=shift[i].y; pz[i]+=shift[i].z;
      const d=V(i).sub(V(par[i])).normalize();
      dx[i]=d.x; dy[i]=d.y; dz[i]=d.z;
    }
  }
}

// 樹種別の太さ補正後に、太い分岐で親から子へ渡す断面積を配分する。
// 減径を子孫に引き継ぎ、枝先へ細るにつれて元の小枝径へ滑らかに戻す。
function balanceLimbArea(rad,kids,target=1.18){
  const original=rad.slice(), R=rad[0];
  if(R<0.05) return;
  const smooth=THREE.MathUtils.smoothstep;
  for(let i=0;i<rad.length;i++){
    if(!kids[i].length) continue;
    const inherited=rad[i]/Math.max(original[i],1e-8);
    let area=0;
    for(const child of kids[i]){
      const r=original[child], weight=Math.pow(Math.min(1,r/original[i]),0.55);
      rad[child]=Math.min(rad[i],r*(1-(1-inherited)*weight));
      area+=rad[child]*rad[child];
    }
    if(kids[i].length<2 || area<=0) continue;
    const factor=Math.min(1,Math.sqrt(target*rad[i]*rad[i]/area));
    const amount=0.84*smooth(original[i]/R,0.18,0.42)*smooth(R,0.05,0.15);
    for(const child of kids[i]) rad[child]*=1-(1-factor)*amount;
  }
}

// 枝の断面積だけでは分岐が少ない区間が円柱になる。実際の枝沿い距離で
// 長い軸に勾配を与え、主幹は最初の大きい分岐より下を維持する。
function taperLongLimbs({px,py,pz,par,cont,kids,rad},twig){
  const smooth=THREE.MathUtils.smoothstep;
  for(let start=0;start<rad.length;start++){
    if(start && cont[par[start]]===start)continue;
    let base=start;
    if(!base){
      while(base>=0 && !kids[base].some(k=>k!==cont[base] && rad[k]>.42*rad[base]))base=cont[base];
      if(base<0)continue;
    }
    if(rad[base]<3*twig)continue;
    const nodes=[base],dist=[0];
    let length=0;
    for(let i=cont[base];i>=0;i=cont[i]){
      const q=par[i];
      length+=Math.hypot(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]);
      nodes.push(i);dist.push(length);
    }
    const strength=smooth(length,1.1,3.8)*smooth(rad[base],3*twig,8*twig);
    if(!strength)continue;
    const end=rad[nodes.at(-1)], drop=rad[base]-end;
    for(let j=1;j<nodes.length-1;j++){
      const i=nodes[j],u=dist[j]/length;
      const limit=Math.min(end+drop*(1-u)**1.28,rad[nodes[j-1]]*Math.exp(-.6*(dist[j]-dist[j-1])/length));
      rad[i]-=.86*strength*Math.max(0,rad[i]-limit);
    }
  }
  for(let i=1;i<rad.length;i++)rad[i]=Math.min(rad[i],rad[par[i]]);
}

// 同じ成長軸の急な折れを前後の節に分散。側枝は親の移動を引き継ぎ、
// 分岐角を丸めない。根元と先端を固定し、手描き編集より先に適用する。
function roundGrowthTurns({n,px,py,pz,par,dx,dy,dz,cont,rad},pine){
  const V=i=>new THREE.Vector3(px[i],py[i],pz[i]);
  const smooth=THREE.MathUtils.smoothstep, shift=new Array(n);
  for(let pass=0;pass<2;pass++){
    for(let i=1;i<n;i++){
      const q=par[i], j=cont[i];
      shift[i]=null;
      if(cont[q]!==i || j<0 || rad[i]<=.035) continue;
      const a=V(q).sub(V(i)), b=V(j).sub(V(i));
      const l=a.length(), r=b.length();
      if(Math.min(l,r)<1e-5) continue;
      const turn=1+a.dot(b)/(l*r);
      const w=(pine ? .32 : .55)*smooth(rad[i],.035,.12)*smooth(turn,.008,.22);
      if(!w) continue;
      shift[i]=a.lerp(b,l/(l+r)).multiplyScalar(w)
        .clampLength(0,Math.min(.45*rad[i],.22*l,.22*r));
    }
    const inherited=new Array(n);
    for(let i=1;i<n;i++){
      const q=par[i];
      inherited[i]=cont[q]===i?inherited[q]:shift[q];
      const d=inherited[i];
      if(d) shift[i]=shift[i]?shift[i].add(d):d;
      if(shift[i]){
        px[i]+=shift[i].x; py[i]+=shift[i].y; pz[i]+=shift[i].z;
      }
      if(shift[i]!==shift[q]){
        const axis=V(i).sub(V(q)).normalize();
        dx[i]=axis.x;dy[i]=axis.y;dz[i]=axis.z;
      }
    }
  }
}

// 近い高さで同じ方位に重なるサクラの主枝を開く。成長時の次数は途中で
// 変わるので、太さを決めた後の連続軸をたどって向きを評価する。
function spreadCherryArms({n,px,py,pz,par,dx,dz,cont,rad,kids},age){
  const smooth=THREE.MathUtils.smoothstep, mature=smooth(age,8,38);
  if(!mature) return;
  const arms=[];
  for(let q=0;q>=0;q=cont[q]) for(const start of kids[q]){
    if(start===cont[q] || rad[start]<.2*rad[0]) continue;
    let tip=start;
    while(cont[tip]>=0 && rad[cont[tip]]>.025) tip=cont[tip];
    const x=px[tip]-px[q], z=pz[tip]-pz[q];
    const weight=smooth(Math.hypot(x,z),1,4)*smooth(rad[start]/rad[0],.2,.42);
    if(weight) arms.push({start,angle:Math.atan2(z,x),y:py[tip],weight});
  }
  if(arms.length<2) return;
  const shifts=new Map();
  for(const a of arms){
    let turn=0;
    for(const b of arms){
      if(a===b) continue;
      const delta=a.angle-b.angle, gap=Math.atan2(Math.sin(delta),Math.cos(delta));
      const overlap=(1-smooth(Math.abs(gap),0,1.45))*(1-smooth(Math.abs(a.y-b.y),1,6));
      turn+=(Math.sign(gap)||Math.sign(a.start-b.start))*overlap*b.weight;
    }
    if(!turn) continue;
    let run=0, ox=0, oz=0;
    for(let i=a.start;i>=0;i=cont[i]){
      const q=par[i], x=px[i]-px[q], z=pz[i]-pz[q];
      run+=Math.hypot(x,py[i]-py[q],z);
      const theta=mature*a.weight*.58*Math.tanh(turn)*smooth(run,.45,2.6);
      const c=Math.cos(theta), s=Math.sin(theta), prev=dx[i];
      ox+=(c-1)*x-s*z;
      oz+=s*x+(c-1)*z;
      dx[i]=c*prev-s*dz[i];
      dz[i]=s*prev+c*dz[i];
      shifts.set(i,{ox,oz});
    }
  }
  // 側枝と花房の支持点を親と同じだけ移動し、枝の長さを保つ。
  if(!shifts.size) return;
  for(let i=1;i<n;i++){
    const d=shifts.get(i)||shifts.get(par[i]);
    if(d){ px[i]+=d.ox; pz[i]+=d.oz; shifts.set(i,d); }
  }
}
