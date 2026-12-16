// その年に残った枝の次数と枝齢から、古い枝の垂れと新梢の立ち上がりを分ける。
// 履歴は変更しない。節間を積み直してから長さ・太さ・接合部を求める。
function shapeHabit(T,p){
  const pine=p.species==='マツ';
  if((!pine && p.species!=='サクラ') || p.crown || (p.trunkCurve && p.useTrunkCurve)) return;
  const {px,py,pz,dx,dy,dz,par,order,young}=T;
  const smooth=THREE.MathUtils.smoothstep, n=px.length;
  const source=Array.from({length:n},(_,i)=>new THREE.Vector3(px[i],py[i],pz[i]));
  const age=smooth(p.age,5,pine?42:32), open=age*(0.55+0.75*p.open);
  const phase=rng(p.seed*131+73)()*2*Math.PI;
  const run=new Float32Array(n);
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
    if(pine){
      // 幹は個体固有の向きに緩く偏り、数年分の伸長で向きを戻す。
      if(level===0){
        const sway=age*p.trunkBend*(0.18+0.37*Math.sin(h*0.64+phase)+0.12*Math.sin(h*1.21-phase));
        edge.x+=Math.cos(phase)*sway;
        edge.z+=Math.sin(phase)*sway;
        scale=1-0.16*age;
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
        scale=1-age*(level===1?0.19:0.27);
      }
    }else if(!level){
      // 低い幹は株ごとに異なる向きへ傾く。
      const lean=age*p.trunkBend*smooth(h,0,1.8)*0.18;
      const twist=phase+0.78*h;
      edge.x+=Math.cos(twist)*lean*1.45;
      edge.z+=Math.sin(twist)*lean*1.45;
    }else{
      // 太い腕から上へ返す若枝。短枝の節間は詰め、樹冠の上端ほど伸びを抑える。
      const exposed=smooth(h,0.34*p.H,0.86*p.H);
      const load=old*open*(0.12+0.22*p.bend);
      const arm=smooth(run[i],0.6,3.5)*(1-smooth(run[i],5,9));
      const weight=level===1 ? 0.36*arm*smooth(py[q],1.6,4) : 0;
      edge.y-=load*(0.52+0.48*exposed+weight);
      edge.y+=(1-old)*(0.12+0.24*p.upright);
      scale=1-age*((level===1?0.12:0.21)+0.12*exposed);
    }
    edge.normalize();
    dx[i]=edge.x; dy[i]=edge.y; dz[i]=edge.z;
    px[i]=px[q]+edge.x*length*scale;
    py[i]=py[q]+edge.y*length*scale;
    pz[i]=pz[q]+edge.z*length*scale;
  }
}
