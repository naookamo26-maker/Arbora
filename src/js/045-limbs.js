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
function balanceLimbArea(rad,kids,target=1.18,strict=0){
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
    const amount=(0.84*(1-strict)*smooth(original[i]/R,0.18,0.42)+strict*smooth(original[i]/R,0.04,0.16))*smooth(R,0.05,0.15);
    for(const child of kids[i]) rad[child]*=1-(1-factor)*amount;
  }
}

// 分岐のたびに断面積が少しずつ増えると、何度か分かれた先の枝の合計が幹の2倍近くになり、根元より中腹が重く見える。
// 分かれた枝の断面積の合計を親の limit 倍までに抑え、減らした割合を先へ引き継ぐ。細い枝では元の太さへ戻す
function trimLimbArea({n,kids,rad},limit=1.03){
  const original=rad.slice(), smooth=THREE.MathUtils.smoothstep;
  for(let i=0;i<n;i++){
    if(!kids[i].length) continue;
    const inherited=rad[i]/Math.max(original[i],1e-8);
    let area=0;
    for(const c of kids[i]) area+=(original[c]*inherited)**2;
    const factor=inherited*Math.min(1,Math.sqrt(limit*rad[i]*rad[i]/area));
    for(const c of kids[i]) rad[c]=Math.min(rad[i],original[c]*(1-(1-factor)*smooth(original[c],.008,.03)));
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

// 連続軸を不等間隔の節で区切る。枝の太さによらず長い直線には折れを入れ、
// 付け根と先端は固定する。側枝への移動の伝播は roundGrowthTurns で行う。
function angularGrowthOffsets({n,par,cont,rad},p,V,shift){
  for(let start=0;start<n;start++){
    if(start && cont[par[start]]===start) continue;
    if(cont[start]<0 || cont[cont[start]]<0) continue;
    const trunk=start===0;
    if(trunk && (p.tc || p.sim?.tc)) continue;
    const strength=trunk ? .235*Math.min(1.35,swayOf(p)) : .19;
    const arched=trunk ? Math.min(1.35,leanOf(p)) : 0;   // 傾いた側への張り出し
    if(!strength && !arched) continue;
    const nodes=[start], distance=[0];
    for(let i=cont[start];i>=0;i=cont[i]){
      nodes.push(i);
      distance.push(distance.at(-1)+V(i).distanceTo(V(par[i])));
    }
    const last=nodes.length-1;
    if(distance[last]<.65) continue;
    const random=rng(p.seed*997+start*31+79);
    const phase=random()*2*Math.PI;
    const knots=[0];
    for(let a=0;a<last;){
      const span=(trunk ? 1.05 : .48+Math.min(.45,rad[start]*3))*(.75+.65*random());
      let b=a+1;
      while(b<last && distance[b]-distance[a]<span) b++;
      if(distance[last]-distance[b]<.4*span) b=last;
      if(!a && b===last) b=Math.floor(last/2);
      knots.push(b);
      a=b;
    }
    // 幹は下部の傾きに沿って張り出し、上部で芯を戻す。
    // 横枝は中ほどを下げて先を反らす。立ち枝や短枝には荷重をかけない。
    const total=distance[last], base=V(start);
    const reach=V(nodes[last]).sub(base);
    const arch=new THREE.Vector3();
    if(trunk){
      arch.copy(V(nodes[Math.ceil(last*.32)])).sub(base);
      arch.y=0;
      if(arch.length()<.05) arch.set(Math.cos(phase),0,Math.sin(phase));
      arch.setLength(Math.min(total*.085,1.15)*arched);
    }else{
      const horizontal=Math.hypot(reach.x,reach.z)/total;
      arch.y=-Math.min(.105*total,.85,.33*Math.max(0,base.y))*(p.species==="マツ" ? .35*THREE.MathUtils.smoothstep(base.y,4,7) : 1)
        *THREE.MathUtils.smoothstep(total,1.5,3.5)*THREE.MathUtils.smoothstep(reach.y/total,-.4,0)*THREE.MathUtils.smoothstep(horizontal,.25,.8);
    }
    let from=new THREE.Vector3();
    for(let k=1;k<knots.length;k++){
      const a=knots[k-1], b=knots[k], length=distance[b]-distance[a];
      if(length<1e-6) continue;
      const A=V(nodes[a]), B=V(nodes[b]), end=new THREE.Vector3();
      if(b<last){
        // 軸と直交する面内で交互に向きを変える。短い側の長さで振幅を制限。
        const axis=V(nodes[knots[k+1]]).sub(A).normalize();
        end.set(0,1,0);
        if(Math.abs(axis.y)>.9) end.set(1,0,0);
        end.cross(axis).normalize().applyAxisAngle(axis,phase+(random()-.5)*1.3);
        end.multiplyScalar((k%2?1:-1)*strength*Math.min(length,distance[knots[k+1]]-distance[b]));
        if(trunk && p.species==="マツ") end.y=0;
      }
      // 反りも節の位置だけで評価し、節間の直線を保つ。
      const u=distance[b]/total;
      end.addScaledVector(arch,trunk ? 6.75*u*(1-u)**2 : 6.75*u*u*(1-u));
      // サクラの太い節間は弦に直交する方向へ浅く反らす。節の位置は固定。
      const wood=p.species==='サクラ' ? THREE.MathUtils.smoothstep(rad[nodes[a]],.04,.15) : 0;
      const bow=new THREE.Vector3();
      if(wood && b>a+1){
        const axis=B.clone().add(end).sub(A).sub(from).normalize();
        bow.set(Math.cos(phase),-.65,Math.sin(phase));
        bow.addScaledVector(axis,-bow.dot(axis)).normalize();
        bow.multiplyScalar(wood*length*(.075+.035*Math.sin(phase+k*2.1))*Math.min(1,strength/.19));
      }
      for(let j=a+1;j<=b;j++){
        const t=(distance[j]-distance[a])/length;
        const straight=A.clone().lerp(B,t).sub(V(nodes[j]));
        // 成長時の強い屈曲は残し、緩い弧だけを直線に寄せる。
        straight.clampLength(0,.12*Math.min(distance[j]-distance[a],distance[b]-distance[j]));
        shift[nodes[j]]=from.clone().lerp(end,t).addScaledVector(straight,.9-.55*wood)
          .addScaledVector(bow,4*t*(1-t));
      }
      from=end;
    }
  }
}

// 急な折れだけを和らげてから節間の向きをそろえる。
function roundGrowthTurns(tree,pine,p){
  const {n,px,py,pz,par,dx,dy,dz,cont,rad}=tree;
  const V=i=>new THREE.Vector3(px[i],py[i],pz[i]);
  const smooth=THREE.MathUtils.smoothstep, shift=new Array(n);
  for(let pass=0;pass<2;pass++){
    if(pass){
      if(!p) break;
      shift.fill(null);
      angularGrowthOffsets(tree,p,V,shift);
    }else for(let i=1;i<n;i++){
      const q=par[i], j=cont[i];
      shift[i]=null;
      if(cont[q]!==i || j<0 || rad[i]<=.035) continue;
      const a=V(q).sub(V(i)), b=V(j).sub(V(i));
      const l=a.length(), r=b.length();
      if(Math.min(l,r)<1e-5) continue;
      const turn=1+a.dot(b)/(l*r);
      const w=(pine ? .15 : .22)*smooth(rad[i],.035,.12)*smooth(turn,.10,.36);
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

// サクラの太い軸だけに細りを加える。長枝の支持径と枝先は従来値を優先する。
function refineCherryDiameter({rad,kids,px,py,pz,par},thickness){
  const R=rad[0], smooth=THREE.MathUtils.smoothstep;
  const maturity=smooth(R,.10*thickness,.27*thickness);
  if(!maturity || !(thickness>0)) return;
  const original=rad.slice(), reach=new Float64Array(rad.length), floor=new Float64Array(rad.length);
  // 各節から最遠の枝先まで、曲がりを含めた実長を親へ渡す。
  for(let i=rad.length-1;i>0;i--){
    const q=par[i], r=original[i];
    const run=reach[i]+Math.hypot(px[i]-px[q],py[i]-py[q],pz[i]-pz[q]);
    reach[q]=Math.max(reach[q],run);
    const stout=smooth(r/thickness,.065,.135)*(1-smooth(run*thickness/(2*r),29,40));
    // 保護した子より親が細くならないように、必要な太さも根元へ戻す。
    floor[i]=Math.max(floor[i],r*(1-.29*maturity*stout),Math.min(r,run*thickness/80));
    floor[q]=Math.max(floor[q],floor[i]);
  }
  // 根元は動かさず、寸胴な幹だけ胸高に向けて絞る。
  const taper=.12*maturity*(1-smooth(reach[0]*thickness/(2*R),26,42));
  for(let i=0;i<rad.length;i++){
    if(!kids[i].length) continue;
    const share=rad[i]/original[i];
    let area=0, available=0;
    for(const j of kids[i]){
      const r=original[j], inherit=1-(1-share)*Math.sqrt(r/original[i]);
      const trunk=1-taper*smooth(py[j],0,1.3)*smooth(r/R,.66,.98);
      rad[j]=Math.max(floor[j],Math.min(rad[i],r*inherit,r*trunk));
      area+=rad[j]**2;
      available+=rad[j]**2-floor[j]**2;
    }
    if(kids[i].length<2 || available<=0) continue;
    // 余裕のある断面積だけを配分。保護径を割る場合は目標比を超えてよい。
    const excess=area-1.08*rad[i]**2;
    if(excess<=0) continue;
    const fraction=Math.min(1,excess/available)*smooth(original[i]/R,.26,.5);
    for(const j of kids[i]){
      const spare=rad[j]**2-floor[j]**2;
      if(spare>0) rad[j]=Math.sqrt(rad[j]**2-fraction*spare);
    }
  }
  // 連続する二股で支持径が優先された分は親へ戻し、面積比の悪化を防ぐ。
  for(let i=rad.length-1;i>0;i--){
    if(!kids[i].length) continue;
    let area=0, largest=0;
    for(const j of kids[i]){
      area+=rad[j]**2;
      // 子の支持径を戻すときも、元の細りの一部を親側に残す。
      const span=Math.hypot(px[i]-px[j],py[i]-py[j],pz[i]-pz[j]);
      const taperGain=Math.min(original[i]/original[j],1+.018*span);
      largest=Math.max(largest,rad[j]*taperGain);
    }
    const need=kids[i].length>1 ? Math.sqrt(area/1.10) : 0;
    rad[i]=Math.min(original[i],Math.max(rad[i],largest,need));
  }
}

// 桜の主枝と中枝の先細り。付け根では張りを残し、分かれるたびに細くなって、先の半分は細くしなやかにする。
// 太さが一節で落ちる所は手前から絞り、段差をなくす。長い枝の支持に要る太さは割らない。
function taperCherryLimbs({rad,cont,px,py,pz,par,broken},age,thickness){
  const smooth=THREE.MathUtils.smoothstep, mature=smooth(age,12,40), n=rad.length;
  if(!mature || !(thickness>0)) return;
  const step=i=>Math.hypot(px[i]-px[par[i]],py[i]-py[par[i]],pz[i]-pz[par[i]]);
  const reach=new Float64Array(n), floor=new Float64Array(n);
  for(let i=n-1;i>0;i--){
    const q=par[i], run=reach[i]+step(i);
    reach[q]=Math.max(reach[q],run);
    floor[i]=Math.max(floor[i],Math.min(rad[i],Math.max(run*thickness/72,broken?.has(i)?rad[i]:0)));
    floor[q]=Math.max(floor[q],floor[i]);
  }
  for(let start=1;start<n;start++){
    if(cont[par[start]]===start) continue;
    const base=rad[start], w=mature*smooth(base/thickness,.03,.075);
    if(!w) continue;
    const nodes=[], dist=[];
    for(let i=start,d=0;i>=0;i=cont[i]){ if(nodes.length) d+=step(i); nodes.push(i); dist.push(d); }
    const length=dist.at(-1), end=rad[nodes.at(-1)];
    if(length<1) continue;
    nodes.forEach((i,k)=>{
      const u=dist[k]/length, slim=end+(base-end)*(1-u)**1.75;
      rad[i]=Math.max(floor[i],rad[i]-.75*w*Math.max(0,rad[i]-slim));
    });
    // 先端側から見て、太さの増え方を1mあたり直径の約3割までに抑える
    for(let k=nodes.length-2;k>=0;k--){
      const i=nodes[k], j=nodes[k+1], most=rad[j]*(1+.34*(dist[k+1]-dist[k]))+.035*thickness*(dist[k+1]-dist[k]);
      if(rad[i]>most) rad[i]=Math.max(floor[i],rad[i]+(most-rad[i])*w*smooth(k,0,2));
    }
    // 分かれ目のない長い区間でも、先へ向かって1mあたり1割ずつ細くする
    for(let k=1;k<nodes.length;k++){
      const i=nodes[k], most=rad[nodes[k-1]]*Math.exp(-.1*(dist[k]-dist[k-1]));
      if(rad[i]>most) rad[i]=Math.max(Math.min(rad[i],floor[i]),rad[i]+(most-rad[i])*w);
    }
    // 支持に要る太さで削れずに残った円柱は、付け根の太さを超えない範囲で手前側を太らせて勾配を付ける
    for(let k=nodes.length-2;k>0;k--){
      const i=nodes[k], least=Math.min(base,rad[nodes[k+1]]*Math.exp(.07*w*(dist[k+1]-dist[k])));
      if(rad[i]<least && rad[nodes[k+1]]>.03*thickness) rad[i]=least;
    }
  }
  for(let i=1;i<n;i++) rad[i]=Math.min(rad[i],rad[par[i]]);
  // 二股の手前が枝の合計より細いと、分かれ目だけがふくれて付け根がくびれて見える。
  // 断面積の合計が親の1.15倍に収まるよう手前を太らせ、足りない分だけ枝の側を根元から先まで同じ割合で細くする。
  const area=new Float64Array(n), before=Float64Array.from(rad);
  for(let i=n-1;i>0;i--){
    const q=par[i], w=mature*smooth(rad[i]/thickness,.035,.08);
    if(area[i]) rad[i]=Math.max(rad[i],Math.min(1.16*before[i],Math.sqrt(area[i]/1.15)));
    if(w && cont[q]===i) rad[q]=Math.max(rad[q],rad[i]);
    area[q]+=w*rad[i]*rad[i];
  }
  const slim=new Float64Array(n).fill(1);
  for(let i=1;i<n;i++){
    const q=par[i], over=area[q] ? Math.min(1,Math.sqrt(1.15*rad[q]*rad[q]/Math.max(1e-9,area[q]))) : 1;
    slim[i]=slim[q]*(1-(1-Math.max(.88,over))*mature*smooth(rad[i]/thickness,.035,.08));
  }
  for(let i=1;i<n;i++) rad[i]=Math.min(rad[par[i]],Math.max(Math.min(rad[i],.92*floor[i]),rad[i]*Math.max(.82,slim[i])));
  // 太い枝を分けた後、すぐ次の分かれ目が来る短い区間は、元の断面積から分けた枝の分だけを引いた太さを保つ。
  for(let i=1;i<n;i++){
    const q=par[i], w=mature*smooth(rad[i]/thickness,.06,.14);
    if(cont[q]!==i || !w || !(area[q]>rad[i]*rad[i]*1.15)) continue;
    const nodes=[i];
    let j=i, d=step(i);
    for(;cont[j]>=0 && !(area[j]>rad[cont[j]]**2*1.15) && d<9*rad[q];j=cont[j]){ d+=step(cont[j]); nodes.push(cont[j]); }
    const near=1-smooth(d,4*rad[q],9*rad[q]), sides=Math.max(0,area[q]-rad[i]*rad[i]);
    const keep=Math.min(1.3*rad[i],Math.sqrt(Math.max(0,1.12*rad[q]*rad[q]-sides)));
    for(const k of nodes) if(keep>rad[k]) rad[k]+=(keep-rad[k])*w*near;
  }
  // 最初の分かれ目だけが根元より太く見えないよう、手前の幹を少し太らせ、分かれた直後の主枝を少し絞る。
  let fork=0;
  while(cont[fork]>=0 && rad[cont[fork]]>.9*rad[0]) fork=cont[fork];
  const R=rad[fork];
  if(fork && cont[fork]>=0) for(let start=1;start<n;start++){
    if(par[start]!==fork || start===cont[fork]) continue;
    for(let i=start,d=step(i);i>=0 && d<26*R;d+=cont[i]>=0?step(cont[i]):0,i=cont[i])
      rad[i]*=1-.09*mature*(1-smooth(d,4*R,26*R));
  }
  // 若い幹は寸胴なので、根元へ向けて緩く太らせる。老木は根張りがあるので控えめにする
  const young=.17*smooth(age,6,15)*(1-.7*smooth(age,25,50)), rise=Math.max(.5,py[fork]-py[0]);
  for(let i=fork,k=0;;i=par[i]){ rad[i]*=1+.08*mature+young*Math.min(1,(py[fork]-py[i])/rise); if(!i||k++>99) break; }
  // 枝を分ける手前の区間は、分けた後の枝の断面積の合計より一回り太く保つ。分かれ目より付け根が細く見えるのを防ぐ。
  const load=new Float64Array(n), held=Float64Array.from(rad);
  for(let i=n-1;i>0;i--){
    const q=par[i], c=cont[i], w=mature*smooth(rad[i]/thickness,.06,.14);
    if(w && c>=0){
      const side=load[i]-rad[c]*rad[c];
      const want=side>.1*rad[c]*rad[c] ? 1.05*Math.sqrt(load[i]) : rad[c]*Math.exp(.05*step(c));
      rad[i]+=w*Math.max(0,Math.min(1.15*held[i],want)-rad[i]);
    }
    load[q]+=rad[i]*rad[i];
  }
  for(let i=1;i<n;i++) rad[i]=Math.min(rad[i],rad[par[i]]);
}

// 枝分かれのすぐ先から出る太めの枝。股の面に重なって付け根の襟ができず、管を差したように見えるので、一つ先の節へ移す。
function freePineCrotches({n,px,py,pz,par,cont,rad,kids}){
  const V=i=>new THREE.Vector3(px[i],py[i],pz[i]), shift=[];
  for(let s=1;s<n;s++){
    const q=par[s], o=par[q], next=cont[q];
    if(rad[s]>=.05 && o>=0 && cont[o]!==q && next>=0 && next!==s && next<s && rad[q]>.08 &&
      V(q).distanceTo(V(o))<1.1*(rad[o]+rad[q])+rad[s]){
      kids[q].splice(kids[q].indexOf(s),1);
      kids[next].push(s);
      par[s]=next;
      shift[s]=V(next).sub(V(q));
    }
  }
  if(!shift.length) return;
  for(let i=1;i<n;i++){
    const up=shift[par[i]];
    if(up) shift[i]=shift[i] ? shift[i].add(up) : up;
  }
  shift.forEach((v,i)=>{ px[i]+=v.x; py[i]+=v.y; pz[i]+=v.z; });
}

// 太い主枝が幹の曲がりの内側に残るとき、実際の幹の折れ線に対して出口を広げる。
// 枝元は共有したまま、必要な変位を数節に分け、側枝にも引き継ぐ。
function clearPineForks({n,px,py,pz,par,dx,dy,dz,cont,rad,kids}){
  const V=i=>new THREE.Vector3(px[i],py[i],pz[i]);
  const trunk=[], shift=[];
  for(let i=0;cont[i]>=0;i=cont[i]){
    const j=cont[i];
    trunk.push({i,j,line:new THREE.Line3(V(i),V(j))});
  }
  for(const {i:q,j} of trunk) for(const s of kids[q]){
    const R=rad[q], span=R+rad[s];
    if(s===j || rad[s]<Math.max(.05,.35*R)) continue;
    const origin=V(q), axis=V(j).sub(origin).normalize();
    const path=[];
    let length=0, need=0, dir;
    for(let i=s;i>=0 && length<4*span;i=cont[i]){
      const pos=V(i);
      length+=pos.distanceTo(V(par[i]));
      path.push([i,length]);
      if(length<1.2*span || length>3*span) continue;
      let closest=Infinity, normal, radius;
      for(const part of trunk){
        const u=part.line.closestPointToPointParameter(pos,true);
        const delta=pos.clone().sub(part.line.at(u,new THREE.Vector3()));
        if(delta.length()>=closest) continue;
        closest=delta.length();
        normal=delta;
        radius=THREE.MathUtils.lerp(rad[part.i],rad[part.j],u);
      }
      const deficit=1.32*(radius+rad[i])-closest;
      if(deficit>need && closest>1e-5 && pos.clone().sub(origin).dot(axis)>0){
        need=deficit;
        dir=normal.normalize();
      }
    }
    if(!dir || need<.04*span) continue;
    for(const [i,d] of path){
      const rise=Math.sin(Math.min(1,d/(1.6*span))*Math.PI/2);
      shift[i]=dir.clone().multiplyScalar(Math.min(need,.6*span)*rise);
    }
  }
  for(let i=1;i<n;i++){
    const move=shift[i]??=shift[par[i]];
    if(!move) continue;
    px[i]+=move.x; py[i]+=move.y; pz[i]+=move.z;
    const d=V(i).sub(V(par[i])).normalize();
    dx[i]=d.x; dy[i]=d.y; dz[i]=d.z;
  }
}

// 別々の主枝が交差したときは、細い方を付け根の周りで回す。
// 幹・太い枝から順に確定し、側枝と葉の向きも同じ回転に従わせる。
function steerPineLimbs({n,px,py,pz,dx,dy,dz,par,cont,kids,rad}){
  const V=i=>new THREE.Vector3(px[i],py[i],pz[i]);
  const fixed=[], arms=[], moves=[];
  function segments(s){
    const list=[];
    for(let i=s;i>=0 && rad[i]>=.035;i=cont[i]){
      const a=V(par[i]), b=V(i);
      if(a.distanceToSquared(b)>1e-10) list.push({a,b,r:rad[i]});
    }
    return list;
  }
  for(let q=0;q>=0;q=cont[q]){
    for(const s of kids[q]) if(s!==cont[q] && rad[s]>=.055) arms.push(s);
  }
  const near=new THREE.Vector3(), hit=near.clone(), ray=new THREE.Ray();
  function gap(a,b){
    ray.origin.copy(a.a);
    ray.direction.subVectors(a.b,a.a).normalize();
    const d=ray.distanceSqToSegment(b.a,b.b,hit,near);
    if(hit.distanceToSquared(a.a)<=a.a.distanceToSquared(a.b)) return Math.sqrt(Math.max(0,d));
    new THREE.Line3(b.a,b.b).closestPointToPoint(a.b,true,near);
    return near.distanceTo(a.b);
  }
  const trunk=segments(cont[0]);
  for(const s of arms.sort((a,b)=>rad[b]-rad[a])){
    const origin=V(par[s]), list=segments(s);
    if(!list.length) continue;
    const turn=(v,q)=>v.sub(origin).applyQuaternion(q).add(origin);
    const span=rad[par[s]]+rad[s];
    function clearance(rot){
      let min=1;
      for(const seg of list){
        const distance=seg.a.distanceTo(origin);
        if(distance<1.35*span) continue;
        // 枝元から離れるにつれて、主枝の表面間に細い方の枝径を約2本分空ける。
        const open=THREE.MathUtils.smoothstep(distance/span,1.35,3.5);
        const a={a:turn(seg.a.clone(),rot),b:turn(seg.b.clone(),rot)};
        const len=a.a.distanceTo(a.b);
        for(const group of [fixed,trunk]) for(const b of group){
          const r=seg.r+b.r + (group===trunk ? 1 : 4)*open*Math.min(seg.r,b.r);
          if(a.a.distanceTo(b.a)>len+b.a.distanceTo(b.b)+min*r) continue;
          min=Math.min(min,gap(a,b)/r);
        }
      }
      return min;
    }
    let best=new THREE.Quaternion(), score=clearance(best);
    if(score<.90 && fixed.length){
      const forward=list[list.length-1].b.clone().sub(origin).normalize();
      const side=new THREE.Vector3().crossVectors(forward,Math.abs(forward.y)<.95?new THREE.Vector3(0,1,0):new THREE.Vector3(1,0,0)).normalize();
      for(let angle=3;angle<=30 && score<1;angle+=3){
        for(let k=0;k<12;k++){
          const axis=side.clone().applyAxisAngle(forward,k*Math.PI/6);
          const rot=new THREE.Quaternion().setFromAxisAngle(axis,angle*Math.PI/180);
          const d=clearance(rot);
          if(d>score+.001){ best=rot; score=d; }
        }
      }
      if(best.w!==1){
        moves[s]={origin,rot:best};
        for(const seg of list){turn(seg.a,best);turn(seg.b,best);}
      }
    }
    fixed.push(...list);
  }
  for(let i=1;i<n;i++){
    const move=moves[i]??=moves[par[i]];
    if(!move) continue;
    const p=V(i).sub(move.origin).applyQuaternion(move.rot).add(move.origin);
    const d=new THREE.Vector3(dx[i],dy[i],dz[i]).applyQuaternion(move.rot);
    px[i]=p.x;py[i]=p.y;pz[i]=p.z;
    dx[i]=d.x;dy[i]=d.y;dz[i]=d.z;
  }
}

// 横枝が輪のように巻いて幹の側へ戻るのを防ぐ。枝の出だしの向きを基準に、逆向きへ戻る節だけを横へ逃がす。
// 太めの側枝が親の枝の来た方へ引き返して輪に見える所は、側枝ごと向きを変えて親の進む側へ開く。
// うねりと上下の起伏、節の長さは残す。
function uncurlPineLimbs({n,px,py,pz,par,dx,dy,dz,cont,rad}){
  const ox=Float64Array.from(px),oy=Float64Array.from(py),oz=Float64Array.from(pz);
  const step=new THREE.Vector3(), along=new THREE.Vector3(), lead=new Array(n), turns=new Array(n), dir=new THREE.Vector3();
  for(let i=1;i<n;i++) if(cont[par[i]]!==i){
    const q=par[i], path=[q];
    let length=0;
    for(let j=i,k=q;j>=0;k=j,j=cont[j]){ length+=Math.hypot(ox[j]-ox[k],oy[j]-oy[k],oz[j]-oz[k]); path.push(j); }
    if(length<.8) continue;
    // 出だしの3割（最大1.2m）までの弦を、枝の進む向きとする
    let run=0,k=1;
    for(;k<path.length-1 && run<Math.min(1.2,.3*length);k++) run+=Math.hypot(ox[path[k]]-ox[path[k-1]],oy[path[k]]-oy[path[k-1]],oz[path[k]]-oz[path[k-1]]);
    const e=path[k], ref=new THREE.Vector3(ox[e]-ox[q],.6*(oy[e]-oy[q]),oz[e]-oz[q]);
    if(ref.lengthSq()<1e-8) continue;
    ref.normalize();
    for(let m=2;m<path.length;m++) lead[path[m]]=ref;
    const g=par[q];
    if(g<0 || rad[i]<.025) continue;
    // 親の枝が付け根までに来た向き（約40cmの弦）
    let b=g;
    for(let run=0,k=q;b>0 && cont[par[b]]===b && run<.4;k=b,b=par[b]) run+=Math.hypot(ox[k]-ox[b],oy[k]-oy[b],oz[k]-oz[b]);
    dir.set(ox[q]-ox[b],oy[q]-oy[b],oz[q]-oz[b]);
    if(dir.lengthSq()<1e-8) continue;
    dir.normalize();
    const back=ref.dot(dir);
    if(back<-.12 && dir.y<.75){
      const goal=ref.clone().addScaledVector(dir,.2-back).normalize();
      turns[i]=new THREE.Quaternion().setFromUnitVectors(ref,goal);
    }
  }
  for(let i=1;i<n;i++){
    const q=par[i], ref=lead[i];
    step.set(ox[i]-ox[q],oy[i]-oy[q],oz[i]-oz[q]);
    const len=step.length();
    // 回転は先の枝すべてに引き継ぐ
    const own=turns[i], turn=own ? (turns[q]?.clone().multiply(own) ?? own) : turns[q];
    turns[i]=turn;
    if(ref && len>1e-7){
      const d=step.dot(ref)/len, low=.22;
      if(d<low){
        // 進む成分を low 以上に持ち上げ、残りの向きは保つ。真後ろを向いた節は基準の向きへ寄る
        step.divideScalar(len).addScaledVector(along.copy(ref),low+.45*(low-d)-d).normalize();
        dx[i]=step.x;dy[i]=step.y;dz[i]=step.z;
        step.multiplyScalar(len);
      }
    }
    if(turn){
      step.applyQuaternion(turn);
      dir.set(dx[i],dy[i],dz[i]).applyQuaternion(turn);
      dx[i]=dir.x;dy[i]=dir.y;dz[i]=dir.z;
    }
    px[i]=px[q]+step.x;py[i]=py[q]+step.y;pz[i]=pz[q]+step.z;
  }
}

// 枝から側枝へ移りながら少しずつ巻いて、全体で輪になる所をほどく。根元側へ約2.5m戻った点からの向きを
// 基準に、そこへ引き返す節だけを横へ逃がす。分岐をまたいで見るので、1本ごとの向きでは拾えない輪も直る。
function openPineLoops({n,px,py,pz,par,dx,dy,dz,rad}){
  const ox=Float64Array.from(px),oy=Float64Array.from(py),oz=Float64Array.from(pz);
  const step=new THREE.Vector3(), ref=new THREE.Vector3();
  for(let i=1;i<n;i++){
    const q=par[i];
    step.set(ox[i]-ox[q],oy[i]-oy[q],oz[i]-oz[q]);
    const len=step.length();
    if(len>1e-7 && rad[i]<.16){
      let b=q, run=0;
      while(b>0 && run<2.5){ const g=par[b]; run+=Math.hypot(px[b]-px[g],py[b]-py[g],pz[b]-pz[g]); b=g; }
      ref.set(px[q]-px[b],py[q]-py[b],pz[q]-pz[b]);
      if(run>.8 && ref.lengthSq()>1e-6){
        ref.normalize();
        const d=step.dot(ref)/len, low=.12;
        if(d<low){
          step.divideScalar(len).addScaledVector(ref,low+.35*(low-d)-d).normalize();
          dx[i]=step.x;dy[i]=step.y;dz[i]=step.z;
          step.multiplyScalar(len);
        }
      }
    }
    px[i]=px[q]+step.x;py[i]=py[q]+step.y;pz[i]=pz[q]+step.z;
  }
}

// クロマツらしい枝ぶり。幹を1本通し、幹から出た枝は、付け根で少し立ち上がったあと横へ伸びて段になり、
// 小枝の先だけが上を向く。急に立つ所・垂れる所を寝かせ、幹の側へ引き返して取っ手のような輪になる所を外へ開く。
// 横のうねりは残す。樹頂に近い枝は立ち上がりを残す。
function levelPineLimbs({n,px,py,pz,par,dx,dy,dz,cont,rad},age,seed){
  // 若木は上向きの枝を多く残し、60年でいちばん寝る。老木は折れや枯れで残った枝の向きを尊重して弱める
  const smooth=THREE.MathUtils.smoothstep, amount=smooth(age,8,55)**.8*(1-.45*smooth(age,70,110));
  if(!amount) return;
  const ox=Float64Array.from(px),oy=Float64Array.from(py),oz=Float64Array.from(pz);
  const reach=new Float64Array(n), anchor=new Int32Array(n).fill(-1), run=new Float64Array(n), lead=new Array(n), limb=new Float64Array(n), way=new Array(n);
  let top=0;
  for(let i=n-1;i>0;i--){
    const q=par[i];
    reach[q]=Math.max(reach[q],reach[i]+Math.hypot(ox[i]-ox[q],oy[i]-oy[q],oz[i]-oz[q]));
    top=Math.max(top,oy[i]);
  }
  // 幹は、いちばん高く真上に近い先までの1本とする。二股に割れた木のもう一方は、斜めに登る副の幹（2）とし、
  // 真上に並び立たないように傾ける。どちらから出る枝も横へ寝かせる
  const trunk=new Uint8Array(n), peak=Int32Array.from({length:n},(_,i)=>i);
  const score=i=>oy[i]-.15*Math.hypot(ox[i],oz[i]);
  for(let i=n-1;i>0;i--) if(score(peak[i])>score(peak[par[i]])) peak[par[i]]=peak[i];
  const mark=(from,kind)=>{ for(let i=peak[from];i>0 && !trunk[i];i=par[i]) trunk[i]=kind; };
  mark(0,1);
  for(let i=1;i<n;i++) if(!trunk[i] && trunk[par[i]]===1 && rad[i]>.18) mark(i,2);
  const step=new THREE.Vector3(), out=new THREE.Vector3();
  for(let i=1;i<n;i++){
    const q=par[i];
    step.set(ox[i]-ox[q],oy[i]-oy[q],oz[i]-oz[q]);
    const len=step.length();
    const core=trunk[i]>0;
    if(trunk[i]===2){
      run[i]=(trunk[q]===2 ? run[q] : 0)+len;
      const h=Math.hypot(step.x,step.z), rise=.72*Math.tanh(step.y/(.72*len)), e=step.y/len;
      if(e>.3 && h>1e-7){
        const y=e+(rise-e)*amount*smooth(run[i],.3,1.6), k=Math.sqrt(1-y*y)*len/h;
        step.set(step.x*k,y*len,step.z*k);
        dx[i]=step.x/len;dy[i]=y;dz[i]=step.z/len;
      }
    }
    if(!core){
      anchor[i]=anchor[q]<0 ? q : anchor[q];
      run[i]=(anchor[q]<0 ? 0 : run[q])+len;
      limb[i]=anchor[q]>=0 && cont[q]===i ? limb[q] : rad[i];
      if(anchor[q]<0){
        // 枝の向きは、付け根から約1.2m先までの水平の弦
        let e=i, l=len;
        while(cont[e]>=0 && l<1.2){ const c=cont[e]; l+=Math.hypot(ox[c]-ox[e],oy[c]-oy[e],oz[c]-oz[e]); e=c; }
        lead[i]=new THREE.Vector3(ox[e]-ox[q],0,oz[e]-oz[q]);
        if(lead[i].lengthSq()<1e-6) lead[i].set(dx[i],0,dz[i]);
        lead[i].normalize();
        // 枝ごとの寝かせ具合と傾き。そろうと作り物に見えるので、枝ごとに変える。
        // 樹頂近くまで届いている枝は寝かせず、木の高さと輪郭を保つ
        const pick=rng(seed*53+i*17+9);
        way[i]={flat:(.55+.45*pick())*(1-.85*smooth(oy[peak[i]]/top,.80,.97)), tilt:-.06+.34*pick()};
      }else{ lead[i]=lead[q]; way[i]=way[q]; }
    }
    if(!core && len>1e-7){
      const a=anchor[i], w=amount*way[i].flat*(1-.85*smooth(oy[a]/top,.42,.8)), thick=smooth(limb[i],.08,.2)*(1-smooth(run[i],3,8));   // 太い主枝は、数m先まで斜めに登る
      out.set(px[q]-px[a],0,pz[q]-pz[a]).addScaledVector(lead[i],.5).normalize();
      const tip=1-smooth(reach[i],.3,1.4), root=1-smooth(run[i],.25,1);
      // 低い所から出る枝は、途中まで登ってから寝る。下枝が重ならず、葉が上に集まる
      const climb=smooth(1-oy[a]/top,.5,.75)*smooth(run[i],.3,1.3)*(1-smooth(run[i],1.5,4.5));
      const e=step.y/len, up=.30+way[i].tilt+.55*root*(1-thick)+.3*tip+.7*thick+.6*climb, down=.22;
      const flat=Math.max(.5*climb,e>0 ? up*Math.tanh(e/up) : down*Math.tanh(e/down));
      const rise=e+(flat+.6*way[i].tilt+.22*tip-e)*w;
      step.y=0;
      const h=step.length()/len;
      // ほぼ真上・真下を向いた節は横の向きが定まらないので、枝の進む向きへ倒す
      step.divideScalar(len).addScaledVector(out,w*Math.max(0,.35-h));
      const back=step.dot(out), low=(.30+.35*root)*step.length();
      if(rad[i]>.008 && back<low) step.addScaledVector(out,w*(low-back));
      step.setLength(Math.sqrt(Math.max(.02,1-rise*rise)));
      step.y=rise; step.normalize();
      dx[i]=step.x;dy[i]=step.y;dz[i]=step.z;
      // 寝かせた分だけ樹冠が横へ広がりすぎないよう、節を少し詰める
      step.multiplyScalar(len*Math.pow(THREE.MathUtils.clamp(h/Math.sqrt(1-step.y*step.y+1e-9),.6,1),.8));
    }
    px[i]=px[q]+step.x;py[i]=py[q]+step.y;pz[i]=pz[q]+step.z;
  }
}

// 幹の姿勢。低い所で芯が失われた木は、幹が横へ折れて枝が左右に離れて見えるので、寝た区間を起こす。
// 老木は上への伸びが止まって樹冠が平らになる。細く長く抜け出した梢を縮めて、離れた葉のまとまりを寄せる。
function posePineTrunk({n,px,py,pz,par,dx,dy,dz},age){
  const smooth=THREE.MathUtils.smoothstep, rise=smooth(age,8,20), settle=.34*smooth(age,68,95);
  if(!rise) return;
  const X=Float64Array.from(px),Y=Float64Array.from(py),Z=Float64Array.from(pz);
  const peak=Int32Array.from({length:n},(_,i)=>i), score=i=>Y[i]-.15*Math.hypot(X[i],Z[i]), trunk=new Uint8Array(n);
  let top=0;
  for(let i=n-1;i>0;i--){ if(score(peak[i])>score(peak[par[i]])) peak[par[i]]=peak[i]; top=Math.max(top,Y[i]); }
  for(let i=peak[0];i>0;i=par[i]) trunk[i]=1;
  const LEAN=.62;   // 幹の傾きの下限（高さ÷長さ。鉛直から約52度）
  for(let i=1;i<n;i++){
    const q=par[i];
    let x=X[i]-X[q],y=Y[i]-Y[q],z=Z[i]-Z[q];
    const l=Math.hypot(x,y,z);
    if(l>1e-6){
      if(trunk[i]){
        const u=y/l, w=rise*(1-smooth(Y[i]/top,.5,.75));
        if(u<LEAN && w>0){
          const v=u+(LEAN+.12*(u-LEAN)-u)*w, h=Math.hypot(x,z)||1, k=Math.sqrt(1-v*v)*l/h;
          x*=k; z*=k; y=v*l;
        }
      }
      const s=1-settle*smooth(Y[i]/top,.55,.8);
      if(s<1){ x*=s; y*=s; z*=s; }
      const m=Math.hypot(x,y,z); dx[i]=x/m; dy[i]=y/m; dz[i]=z/m;
    }
    px[i]=px[q]+x; py[i]=py[q]+y; pz[i]=pz[q]+z;
  }
}

// 折れて終わる松の幹や太い枝。同じ太さのまま平らに切れて見えないよう、折れ口へ向けて脇の枝の太さまで細らせ、枝のない先を短くする。
function taperPineStubs({par,cont,kids,px,py,pz,rad,broken}){
  for(const [tip,w] of broken||[]){
    if(w.snag || rad[tip]<.03) continue;
    const step=i=>Math.hypot(px[i]-px[par[i]],py[i]-py[par[i]],pz[i]-pz[par[i]]);
    const end=.3*rad[tip]+.008;
    let below=-1, d=0;
    for(let i=tip;par[i]>=0 && d<6;below=i,i=par[i]){
      if(below>=0 && cont[i]!==below) break;
      let least=below>=0 ? rad[below] : 0;
      for(const j of kids[i]) if(j!==below) least=Math.max(least,Math.min(rad[i],rad[j]*1.12));
      rad[i]=Math.min(rad[i],Math.max(least,end+.045*d));
      d+=step(i);
    }
    const bare=[tip]; let q=par[tip], long=step(tip);
    while(par[q]>=0 && kids[q].length===1){ bare.push(q); long+=step(q); q=par[q]; }
    const s=Math.min(1,(3*rad[bare.at(-1)]+.1)/long), [x,y,z]=[px[q],py[q],pz[q]];
    for(const i of bare){ px[i]=x+(px[i]-x)*s; py[i]=y+(py[i]-y)*s; pz[i]=z+(pz[i]-z)*s; }
  }
}

// 幹から出た枝の張り出しを、実物のクロマツの一本立ちに合わせて縮める。樹冠の幅は樹高の0.6〜1.1倍ほどで、
// 長い枝は下の1〜2本だけ、上の枝ほど短い。葉の付く先端は少ししか縮めないので、縮めた分だけ葉が詰まる。
// 個体ごとに広がり方を変え、ときどき横に大きく張る木も残す。
function shortenPineLimbs({n,px,py,pz,par,cont,rad,dx,dy,dz},age,seed){
  const smooth=THREE.MathUtils.smoothstep, amount=smooth(age,6,14);
  if(!amount) return;
  const X=Float64Array.from(px),Y=Float64Array.from(py),Z=Float64Array.from(pz);
  const tip=new Float64Array(n), peak=Int32Array.from({length:n},(_,i)=>i), score=i=>Y[i]-.15*Math.hypot(X[i],Z[i]);
  let top=0;
  for(let i=n-1;i>0;i--){
    const q=par[i];
    tip[q]=Math.max(tip[q],tip[i]+Math.hypot(X[i]-X[q],Y[i]-Y[q],Z[i]-Z[q]));
    if(score(peak[i])>score(peak[q])) peak[q]=peak[i];
    top=Math.max(top,Y[i]);
  }
  const trunk=new Uint8Array(n), base=new Int32Array(n).fill(-1), span=new Float64Array(n);
  trunk[0]=1;
  for(let i=peak[0];i>0;i=par[i]) trunk[i]=1;
  for(let i=1;i<n;i++) if(!trunk[i]){
    const q=par[i], b=base[i]=trunk[q] ? i : base[q], a=par[b];
    span[b]=Math.max(span[b],Math.hypot(X[i]-X[a],Z[i]-Z[a]));
  }
  const pick=rng(seed*97+31), wide=pick(), spread=(.88+.27*pick())*(wide<.12 ? 1.35 : 1);
  // 太い幹が低く残った木は、その太さに見合う高さとみなして枝を長く残す
  const room=Math.max(top,Math.min(1.2*top,22*rad[0]*smooth(age,55,85)))*spread*(.33+.09*smooth(age,20,60)+.07*smooth(age,60,110)+.09*smooth(age,90,150));
  const roots=[];
  for(let i=1;i<n;i++) if(base[i]===i) roots.push(i);
  roots.sort((a,b)=>span[b]-span[a]);
  const old=Float64Array.from(rad), keep=new Float64Array(n).fill(1), run=new Float64Array(n), END=.9;
  // 付け根は縮めない。太い枝が、出どころの幹や枝に埋まったまま並ぶのを防ぐ
  const free=b=>2.2*(rad[par[b]]+rad[b]), bare=new Float64Array(n);
  roots.forEach((b,k)=>{
    const vary=rng(seed*61+b*19+3)();
    const goal=room*(1-.62*smooth(Y[par[b]]/top,.22,.92))*(k<2 ? 1+.12*vary : .62+.34*vary);
    if(span[b]>goal) {
      const fixed=Math.min(.5*goal,.6*free(b));
      keep[b]=THREE.MathUtils.clamp((goal-.75*END-fixed)/Math.max(.1,span[b]-END-fixed),.3,1);
    }
  });
  for(let i=1;i<n;i++){
    const q=par[i], b=base[i];
    let x=X[i]-X[q],y=Y[i]-Y[q],z=Z[i]-Z[q];
    if(b>=0){
      const on=i!==b && cont[q]===i;
      run[i]=(on ? run[q] : 0)+Math.hypot(x,y,z);
      bare[i]=on ? bare[q] : 2.2*(old[q]+old[i]);
    }
    if(b>=0 && keep[b]<1){
      const s=1-(1-keep[b])*amount*(.4+.6*smooth(tip[i],.4,1.3))*smooth(run[i],.5*bare[i],1.3*bare[i]);
      const rise=Math.pow(s,.42);   // 高さは横ほど縮めず、下の枝に重ねない
      x*=s; z*=s; y*=rise;
      rad[i]*=1-(1-Math.pow(s,.75))*smooth(rad[i],.008,.03);
      const l=Math.hypot(x,y,z);
      if(l>1e-6){ dx[i]=x/l; dy[i]=y/l; dz[i]=z/l; }
    }
    px[i]=px[q]+x; py[i]=py[q]+y; pz[i]=pz[q]+z;
  }
  for(let i=1;i<n;i++) rad[i]=Math.min(rad[i],rad[par[i]]);
}

// 写した枝を木に足す。at は付く節、root は元の枝の付け根、nodes はその枝の節（親が先）、turn は水平の回転、size は倍率。
function graftPineTwigs(tree,add){
  if(!add.length) return;
  const {px,py,pz,par,dx,dy,dz,kids,order,young}=tree;
  const rad=Array.from(tree.rad), tips=Array.from(tree.tips), cont=Array.from(tree.cont);
  for(const {at,root,nodes,turn,size} of add){
    const a=par[root], c=Math.cos(turn), s=Math.sin(turn), map=new Map([[a,at]]), cap=.42*rad[at];
    for(const i of nodes){
      const k=px.length, q=map.get(par[i]), x=(px[i]-px[a])*size, z=(pz[i]-pz[a])*size;
      map.set(i,k);
      px.push(px[at]+x*c-z*s); py.push(py[at]+(py[i]-py[a])*size); pz.push(pz[at]+x*s+z*c);
      dx.push(dx[i]*c-dz[i]*s); dy.push(dy[i]); dz.push(dx[i]*s+dz[i]*c);
      par.push(q); kids[q].push(k); kids.push([]);
      rad.push(Math.min(cap,rad[i]*(1-(1-Math.pow(size,.8))*THREE.MathUtils.smoothstep(rad[i],.006,.02))));
      order.push(order[i]); young.push(young[i]); tips.push(tips[i]); cont.push(-1);
    }
    for(const i of nodes) if(cont[i]>=0) cont[map.get(i)]=map.get(cont[i]);
  }
  tree.n=px.length;
  tree.rad=Float32Array.from(rad); tree.tips=Int32Array.from(tips); tree.cont=Int32Array.from(cont);
}

// 枝先だけに葉が集まり、葉のまとまりが島のように離れるのを防ぐ。
// 枝の外寄りで、いちばん近い葉から離れた裸の区間に、同じ木の小枝の塊を写して足す。幹に近い側は枝を見せる。
function joinPineIslands(tree,p){
  const {age,seed}=p, leafy=leafSpan(tree,p);
  const {px,py,pz,par,rad,broken}=tree, n=tree.n;
  const smooth=THREE.MathUtils.smoothstep, amount=smooth(age,28,50);
  if(!amount) return;
  const dist=(i,j)=>Math.hypot(px[i]-px[j],py[i]-py[j],pz[i]-pz[j]);
  const reach=new Float64Array(n), run=new Float64Array(n), count=new Int32Array(n).fill(1), dead=new Uint8Array(n);
  let top=0;
  for(let i=n-1;i>0;i--){
    const q=par[i];
    reach[q]=Math.max(reach[q],reach[i]+dist(i,q)); count[q]+=count[i];
    if(broken?.has(i)) dead[i]=1;
    dead[q]|=dead[i]; top=Math.max(top,py[i]);
  }
  for(let i=1;i<n;i++) run[i]=rad[i]>.09 ? 0 : run[par[i]]+dist(i,par[i]);
  const cell=.8, grid=new Map(), key=(x,y,z)=>`${Math.floor(x/cell)},${Math.floor(y/cell)},${Math.floor(z/cell)}`;
  const put=(x,y,z)=>{ const k=key(x,y,z); if(!grid.has(k)) grid.set(k,[]); grid.get(k).push([x,y,z]); };
  for(let i=1;i<n;i++) if(leafy.has(i)) put(px[i],py[i],pz[i]);
  const clear=(x,y,z,r)=>{
    let near=0;
    for(let a=-1;a<2;a++) for(let b=-1;b<2;b++) for(let c=-1;c<2;c++)
      for(const o of grid.get(key(x+a*cell,y+b*cell,z+c*cell))||[]) if(Math.hypot(o[0]-x,o[1]-y,o[2]-z)<r && ++near>2) return false;
    return true;
  };
  const clumps=[];
  for(let i=1;i<n;i++){
    const l=reach[i]+dist(i,par[i]);
    if(!dead[i] && l>.6 && l<1.15 && reach[par[i]]>1.15 && count[i]>=8 && count[i]<=70 && rad[i]<.025) clumps.push(i);
  }
  if(clumps.length<3) return;
  // 塊ごとの向きと節。枝数の多い塊を優先して写す
  clumps.sort((a,b)=>count[b]-count[a] || a-b);
  clumps.length=Math.ceil(clumps.length*.5);
  const slot=new Map(clumps.map(b=>[b,{root:b,nodes:[],x:0,z:0}])), owner=new Int32Array(n).fill(-1);
  for(let i=1;i<n;i++){
    const o=owner[i]=slot.has(i) ? i : owner[par[i]];
    if(o<0) continue;
    const e=slot.get(o), a=par[o];
    e.nodes.push(i); e.x+=px[i]-px[a]; e.z+=pz[i]-pz[a];
  }
  // 裸の枝が目立つ梢から順に足す
  const add=[], MOST=140, hosts=Array.from({length:n-1},(_,k)=>k+1).sort((a,b)=>py[b]-py[a] || a-b);
  let side=1;
  for(const i of hosts){
    if(add.length>=MOST) break;
    if(dead[i] || rad[i]>.07 || rad[i]<.006 || reach[i]<.45 || py[i]<.3*top) continue;
    if(run[i]<.25*(1-smooth(py[i]/top,.5,.7))*(run[i]+reach[i])) continue;
    const pick=rng(seed*53+i*17+11);
    if(pick()>.35+.65*amount || !clear(px[i],py[i],pz[i],.36+.18*pick())) continue;
    const q=par[i], ahead=Math.atan2(pz[i]-pz[q],px[i]-px[q]), e=slot.get(clumps[Math.floor(pick()*clumps.length)]);
    side=-side;
    const size=(.85+.45*pick())*amount, turn=ahead+side*(.75+.5*pick());
    add.push({at:i,root:e.root,nodes:e.nodes,turn:turn-Math.atan2(e.z,e.x),size});
    for(const d of [0,.2,.4,.6,.8]) put(px[i]+Math.cos(turn)*d*size,py[i],pz[i]+Math.sin(turn)*d*size);
  }
  graftPineTwigs(tree,add);
}

// 幹が長く裸になった所へ、同じ木のほかの枝を写して小さな枝を足し、段の間を詰める。
// 成長シミュレーションは変えないので、もとの枝ぶりは残る。間が広いほど大きく育て、樹齢の途中で急に現れないようにする。
function fillPineGaps(tree,age,seed){
  const {px,py,pz,par,broken}=tree, n=tree.n;
  const smooth=THREE.MathUtils.smoothstep, amount=smooth(age,14,30);
  if(!amount) return;
  const peak=Int32Array.from({length:n},(_,i)=>i), score=i=>py[i]-.15*Math.hypot(px[i],pz[i]);
  let top=0;
  for(let i=n-1;i>0;i--){ top=Math.max(top,py[i]); if(score(peak[i])>score(peak[par[i]])) peak[par[i]]=peak[i]; }
  const trunk=[];
  for(let i=peak[0];i>=0;i=par[i]) trunk.unshift(i);
  const on=new Uint8Array(n), base=new Int32Array(n).fill(-1);
  for(const i of trunk) on[i]=1;
  const limbs=new Map();
  for(let i=1;i<n;i++) if(!on[i]){
    const q=par[i], b=base[i]=on[q] ? i : base[q], a=par[b];
    let e=limbs.get(b);
    if(!e) limbs.set(b,e={b,y:py[a],span:0,nodes:[],x:0,z:0,whole:true});
    e.nodes.push(i); e.span=Math.max(e.span,Math.hypot(px[i]-px[a],pz[i]-pz[a]));
    e.x+=px[i]-px[a]; e.z+=pz[i]-pz[a];
    if(broken?.has(i)) e.whole=false;
  }
  const seen=[...limbs.values()].filter(e=>e.span>.055*top).sort((a,b)=>a.y-b.y);
  const donors=seen.filter(e=>e.whole && e.span<.42*top && e.nodes.length>12 && e.nodes.length<420);
  if(!donors.length || seen.length<2) return;
  const add=[], step=.075*top;
  // 老木の樹冠の上半分と、太さのわりに低い木は、枝の間を詰めて長めの枝を挿す。小さな葉の塊が離れて浮いて見えるのを防ぐ
  const old=.85*smooth(age,38,58)+.15*smooth(age,70,95), stout=old*smooth(25*tree.rad[0]/top,1.05,1.4);
  const close=y=>Math.max(stout,old*smooth(y/top,.5,.68));
  const marks=[...seen.map(e=>({y:e.y,a:Math.atan2(e.z,e.x)})),{y:.93*top,a:0,end:true}];
  for(let k=1;k<marks.length;k++){
    const lo=marks[k-1], hi=marks[k], gap=hi.y-Math.max(lo.y,.3*top);
    const near=close(hi.y), pitch=step*(1-.35*near), rows=gap/pitch;
    const m=Math.floor(rows)-1+(rows%1>.5 ? 1 : 0), grown=amount*smooth(gap,(.09-.03*near)*top,(.17-.06*near)*top);
    if(m<1 || grown<.05) continue;
    let last=lo.a;
    for(let j=1;j<=m;j++){
      const id=Math.round((hi.y-gap+gap*j/(m+1))/step), pick=rng(seed*43+id*29+7);
      const y=hi.y-gap+gap*(j+.5*(pick()-.5))/(m+1);
      let at=-1;
      for(const i of trunk) if(i && (at<0 || Math.abs(py[i]-y)<Math.abs(py[at]-y))) at=i;
      if(at<0 || add.some(e=>e.at===at)) continue;
      const like=donors.slice().sort((a,b)=>Math.abs(a.y-y)-Math.abs(b.y-y)).slice(0,5);
      const donor=like[Math.floor(pick()*like.length)];
      const turn=last+2.4+.7*(pick()-.5);
      last=turn;
      const goal=top*(.28-.15*smooth(y/top,.35,.92))*(.75+.5*pick())*(1+.35*close(y)*(1-1.6*smooth(y/top,.72,.92)));
      add.push({at,root:donor.b,nodes:donor.nodes,turn:turn-Math.atan2(donor.z,donor.x),size:Math.min(1.4+.3*close(y),goal/donor.span)*(.35+.65*grown)});
    }
  }
  graftPineTwigs(tree,add);
}

// 松の枝棚。枝先の小枝のまとまり（広がり約1m以内）を、付け根の高さを底にして平たく広げる。
// 高さは4〜9割に詰め、横へ少し広げ、底より下へ垂れた小枝は底の近くへ戻す。樹頂の房は丸みを残す。
const PINE_PADS={ reach:1.15, thick:[.45,.45], tilt:[.02,.20], widen:.18, top:.65, under:.35, wood:[.03,.06] };
// モミジ：小枝が水平に広がり、薄い層が段々に重なる。縁は葉の重みで少し下がる
const MAPLE_PADS={ reach:1.5, thick:[.18,.2], tilt:[-.22,.16], widen:.06, top:0, under:.4, wood:[.025,.05] };
// モミジ：枝先の高さを何段かの棚へ寄せ、段の間に枝と向こう側の見えるすき間を空ける。棚の高さは方角と幹からの距離でゆるやかにずれるので、
// 木を一周する輪にはならない。高さの順は入れ替えず、太い枝と幹の近くは動かさない
function tierCrown({n,px,py,pz,par,dx,dy,dz,rad},amount,forkH,seed){
  if(!amount) return;
  const smooth=THREE.MathUtils.smoothstep, move=new Float64Array(n);
  let top=0;
  for(let i=1;i<n;i++) top=Math.max(top,py[i]);
  const step=.42+.115*(top-forkH);   // 段の間隔（m）
  for(let i=1;i<n;i++){
    const r=Math.hypot(px[i],pz[i]), a=Math.atan2(pz[i],px[i]);
    const w=amount*smooth(r,.2,.8)*smooth(py[i],.5*forkH,forkH)*(1-smooth(rad[i],.010,.026));
    if(!w) continue;
    const phase=py[i]/step+.22*Math.sin(a+seed)+.13*Math.sin(3*a-1.7*seed)+.13*Math.sin(2.4*r+a+.6*seed);
    move[i]=-w*step/(2*Math.PI)*Math.sin(2*Math.PI*phase);
  }
  for(let i=1;i<n;i++) py[i]+=move[i];
  for(let i=1;i<n;i++){
    const q=par[i], x=px[i]-px[q],y=py[i]-py[q],z=pz[i]-pz[q],l=Math.hypot(x,y,z);
    if(l>1e-6){ dx[i]=x/l; dy[i]=y/l; dz[i]=z/l; }
  }
}
// モミジの枝張りを、樹齢ごとの実測（国総研の回帰式。50年で樹高とほぼ同じ）へ近づける。
// 枝の節間の横の長さだけを同じ割合で詰めるので、枝ぶりは変わらず、主枝は少し起きる。幹は動かさない
function drawInCrown({n,px,py,pz,par,dx,dy,dz,order},keep){
  if(keep>=1) return;
  const X=Float64Array.from(px), Z=Float64Array.from(pz);
  for(let i=1;i<n;i++){
    const q=par[i], k=order[i] ? keep : 1;
    px[i]=px[q]+(X[i]-X[q])*k; pz[i]=pz[q]+(Z[i]-Z[q])*k;
    const l=Math.hypot(dx[i]*k,dy[i],dz[i]*k);
    if(l>1e-6){ dx[i]*=k/l; dy[i]/=l; dz[i]*=k/l; }
  }
}
// amount：平たくする強さ（0〜1）。Q：reach 棚にまとめる枝の長さ（m）、thick 厚みと、その棚ごとの差、tilt 縁の上がり（負なら下がる）と差、
// widen 横への広げ方、top 樹頂で弱める割合、under 付け根より下の枝の残し方、wood 弱め始める枝の半径と、動かさない半径
function layPads({n,px,py,pz,par,dx,dy,dz,rad},amount,seed,Q){
  const smooth=THREE.MathUtils.smoothstep;
  if(!amount) return;
  const reach=new Float64Array(n), base=new Int32Array(n).fill(-1);
  let top=0;
  for(let i=n-1;i>0;i--){
    reach[par[i]]=Math.max(reach[par[i]],reach[i]+Math.hypot(px[i]-px[par[i]],py[i]-py[par[i]],pz[i]-pz[par[i]]));
    top=Math.max(top,py[i]);
  }
  const X=Float64Array.from(px),Y=Float64Array.from(py),Z=Float64Array.from(pz);
  for(let i=1;i<n;i++){
    const q=par[i];
    base[i]=reach[q]<=Q.reach ? base[q] : reach[i]<=Q.reach ? q : -1;
    const b=base[i];
    if(b<0){ px[i]=px[q]+X[i]-X[q]; py[i]=py[q]+Y[i]-Y[q]; pz[i]=pz[q]+Z[i]-Z[q]; continue; }
    const w=amount*(1-Q.top*smooth(Y[i]/top,.86,.98))*(1-smooth(rad[i],...Q.wood));
    // 棚ごとに厚みと傾きを変え、中央は厚く、縁は薄く、縁の先は少し反り上げる
    const pick=rng(seed*71+b*13+5), thick=Q.thick[0]+Q.thick[1]*pick(), tilt=Q.tilt[0]+Q.tilt[1]*pick();
    const y=Y[i]-Y[b], out=Math.hypot(X[i]-X[b],Z[i]-Z[b]), rim=smooth(out,.25,1);
    const flat=y>0 ? thick*(1.1-.35*rim) : Q.under;
    px[i]=px[b]+(X[i]-X[b])*(1+Q.widen*w);
    pz[i]=pz[b]+(Z[i]-Z[b])*(1+Q.widen*w);
    py[i]=py[b]+y*(1+(flat-1)*w)+tilt*out*rim*w;
  }
  for(let i=1;i<n;i++) if(base[i]>=0){
    const q=par[i], x=px[i]-px[q],y=py[i]-py[q],z=pz[i]-pz[q],l=Math.hypot(x,y,z);
    if(l>1e-6){ dx[i]=x/l; dy[i]=y/l; dz[i]=z/l; }
  }
}

// 太い枝や幹が1つの節だけで急に折れると、同じ太さの管を継いだように見える。
// 曲がりの半径が枝の半径の約11倍（最大0.9m。幹や太い主枝は6倍）より小さい所を、前後の節と一緒に少しずつ寄せて丸める。
// 折れの向きと枝の行き先は残し、側枝は付け根と同じだけ動かす。付け根・先端・細い枝は変えない。
// thin・thick：丸め始める半径と、丸めが最大になる半径。fine：細めの枝の、節が詰まった所の曲がりも丸める
function easeThickTurns(tree,guided,thin=.03,thick=.075,fine=true){
  const {n,px,py,pz,par,dx,dy,dz,cont,rad,broken}=tree;
  const smooth=THREE.MathUtils.smoothstep;
  const moved=new Float64Array(3*n);
  let any=false;
  for(let start=0;start<n;start++){
    if(start ? cont[par[start]]===start : guided) continue;
    const nodes=start ? [par[start],start] : [start];
    for(let i=cont[start];i>=0;i=cont[i]) nodes.push(i);
    const last=nodes.length-1;
    if(last<3 || rad[start]<(fine ? .02 : thin)) continue;
    const X=nodes.map(i=>[px[i],py[i],pz[i]]);
    const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
    // 地際の向きは根張りの断面と合わせてあるので、最初の節間は動かさない。
    const first=start ? 1 : 2;
    // 先に隣どうしの節で太い折れを丸め、次に、枝だけ、節が詰まった所の急な曲がりを丸める
    for(let pass=0;pass<(fine ? 72 : 24);pass++){
      const wide=pass>=24;
      const next=X.map(q=>q.slice()), arc=[0];
      for(let k=1;k<=last;k++) arc.push(arc[k-1]+dist(X[k-1],X[k]));
      let change=0;
      for(let k=first;k<last;k++){
        const i=nodes[k], w=wide ? smooth(rad[i],.02,.055)*(1-smooth(rad[i],.12,.2)) : smooth(rad[i],thin,thick);
        if(!w || broken?.has(i)) continue;
        // 節が詰まった所では隣どうしの角度が小さくても急に曲がるので、枝の直径ほど離れた節と比べる
        const span=wide ? 2*rad[i] : 0;
        let p=k-1, q=k+1;
        while(p>0 && arc[k]-arc[p]<span) p--;
        while(q<last && arc[q]-arc[k]<span) q++;
        const a=X[p],b=X[k],c=X[q], l=dist(a,b), r=dist(b,c);
        if(Math.min(l,r)<1e-5) continue;
        let dot=0;
        for(let j=0;j<3;j++) dot+=(b[j]-a[j])*(c[j]-b[j]);
        const angle=Math.acos(Math.max(-1,Math.min(1,dot/(l*r))));
        const bend=wide ? Math.min(.9,11*rad[i]) : 6*rad[i];   // 許す曲がりの半径
        const limit=Math.max(wide ? .13 : .22,Math.min(wide ? .5 : .6,(l+r)/2/bend));
        if(angle<=limit) continue;
        const pull=.5*w*(1-limit/angle), t=l/(l+r);
        for(let j=0;j<3;j++) next[k][j]=b[j]+(a[j]+(c[j]-a[j])*t-b[j])*pull;
        change=Math.max(change,dist(next[k],b));
      }
      for(let k=first;k<last;k++) X[k]=next[k];
      if(change<1e-4){ if(wide || !fine) break; pass=23; }
    }
    nodes.forEach((i,k)=>{
      if(k<first) return;
      moved[3*i]=X[k][0]-px[i]; moved[3*i+1]=X[k][1]-py[i]; moved[3*i+2]=X[k][2]-pz[i];
      any ||= !!(moved[3*i]||moved[3*i+1]||moved[3*i+2]);
    });
  }
  if(!any) return;
  // 側枝の鎖は、付け根の節が動いた分だけ平行に移す。続きの節は自分の動きだけを使う。
  const carry=new Float64Array(3*n);
  for(let i=1;i<n;i++){
    const q=par[i], chain=cont[q]===i;
    for(let j=0;j<3;j++) carry[3*i+j]=carry[3*q+j]+(chain ? 0 : moved[3*q+j]);
  }
  for(let i=1;i<n;i++){
    px[i]+=carry[3*i]+moved[3*i]; py[i]+=carry[3*i+1]+moved[3*i+1]; pz[i]+=carry[3*i+2]+moved[3*i+2];
  }
  for(let i=1;i<n;i++){
    const q=par[i], x=px[i]-px[q], y=py[i]-py[q], z=pz[i]-pz[q], l=Math.hypot(x,y,z);
    if(l<1e-6 || !(carry[3*i]||carry[3*i+1]||carry[3*i+2]||moved[3*i]||moved[3*i+1]||moved[3*i+2]||moved[3*q]||moved[3*q+1]||moved[3*q+2])) continue;
    dx[i]=x/l; dy[i]=y/l; dz[i]=z/l;
  }
}
