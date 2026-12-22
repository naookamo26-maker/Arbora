// 接合・細分割後の共有頂点で処理し、根と幹の境に別の面を足さない。
// サクラとケヤキの落枝痕。枝が消えてから両側の巻き込みが進み、縦の浅い窪みが残る。
// x, y は傷の半径を基準にした幹の周方向・軸方向。裾は幹に沿って長く逃がす。
function cherryScar(x,y,roll,phase){
  const u=(x+.09*y*Math.sin(phase)+.05*y*y)/(1-.19*roll);
  const t=Math.hypot(u,y);
  if(t>=1.6) return 0;
  const smooth=THREE.MathUtils.smoothstep;
  const rim=.86-.18*roll+.045*y;
  const lip=Math.exp(-(((t-rim)/.26)**2));
  const shoulder=(1-smooth(t,.58,1.58))*(1+.13*y);
  const seam=1-smooth(t,.06,rim-.08);
  return (.065*shoulder+.30*lip*(1+.12*u*Math.cos(phase))-.18*seam)*
    (1-smooth(t,1.22,1.6));
}

function weatherWood(g,T,p,age){
  const {position:pos,normal}=g.attributes;
  const R=T.rad[0], smooth=THREE.MathUtils.smoothstep;
  const amount=age*Math.sqrt(Math.min(4,p.knobby)/2);
  if(!amount || R<0.07) return;
  const point=new THREE.Vector3(), delta=point.clone();
  const cherry=p.species==='サクラ' || p.species==='ケヤキ';
  const scars=[];
  for(const a of T.scars){
    const i=a.node,r=T.rad[i];
    if(r<0.24*R || T.py[i]<1.15*R) continue;
    const axis=new THREE.Vector3(T.dx[i],T.dy[i],T.dz[i]).normalize();
    const outward=new THREE.Vector3(a.x,a.y,a.z);
    outward.addScaledVector(axis,-axis.dot(outward));
    if(outward.lengthSq()<0.06) continue;
    outward.normalize();
    const strength=smooth(a.life,3,23);
    const size=r*(0.29+0.40*strength);
    const center=new THREE.Vector3(T.px[i],T.py[i],T.pz[i]).addScaledVector(outward,r*1.03);
    const roll=cherry ? smooth(p.age-a.year,1,20+12*strength) : 0;
    const scale=cherry ? smooth(size,.023,.08)*(.28+.72*strength)*(.18+.82*roll)*(p.species==='サクラ' ? 1.55 : 1) : 0;
    scars.push({roll,scale,center,axis,outward,side:axis.clone().cross(outward),size,
      healing:smooth(p.age-a.year,1,36),year:a.year,weight:size*(1+strength)});
  }
  scars.sort((a,b)=>b.weight-a.weight);
  scars.length=Math.min(12,scars.length);
  const centers=new Map();
  const changed=new Set();
  for(let i=0;i<pos.count;i++){
    point.fromBufferAttribute(pos,i);
    let moved=false, strongest=0, direction;
    for(const a of scars){
      const d=a.size;
      if(Math.abs(point.y-a.center.y)>2.4*d) continue;
      delta.subVectors(point,a.center);
      const depth=Math.abs(delta.dot(a.outward))/d;
      if(depth>=1) continue;
      const face=normal.getX(i)*a.outward.x+normal.getY(i)*a.outward.y+normal.getZ(i)*a.outward.z;
      const mask=(1-smooth(depth,0.54,1))*smooth(face,0,0.5);
      const x=delta.dot(a.side)/d, y=delta.dot(a.axis)/(1.37*d);
      if(cherry){
        if(!a.scale || !mask || Math.abs(x)>1.8 || Math.abs(y)>1.6) continue;
        const t=Math.hypot(x,y);
        if(mask>.35 && t<.85 && t<(centers.get(a)?.distance??1))
          centers.set(a,{distance:t,center:point.clone(),outward:a.outward,size:d,year:a.year});
        // 近接した傷の変位を足し合わせない。凹みも縁も元の面から測る。
        const rise=amount*d*mask*a.scale*cherryScar(x,y,a.roll,a.year);
        if(Math.abs(rise)>Math.abs(strongest)){strongest=rise;direction=a.outward;}
        continue;
      }
      const t=Math.hypot(x+0.11*Math.sin(4*y+a.year),y);
      if(t>=1.65) continue;
      const lip=Math.exp(-((t-0.84)**2)/0.095);
      const inner=1-smooth(t,0.12,0.78-0.30*a.healing);
      if(mask>0.35 && t<0.85 && t<(centers.get(a)?.distance??1))
        centers.set(a,{distance:t,center:point.clone(),outward:a.outward,size:d});
      point.addScaledVector(a.outward,amount*d*mask*(0.23*lip-0.13*inner*(1-a.healing)));
      moved=true;
    }
    if(direction){point.addScaledVector(direction,strongest);moved=true;}
    if(!moved) continue;
    pos.setXYZ(i,point.x,point.y,point.z);
    changed.add(i);
  }
  g.userData.scarViews=scars.filter(a=>centers.has(a)).map(a=>centers.get(a));
  g.userData.scarCount=g.userData.scarViews.length;
  if(changed.size){
    const original=normal.array.slice();
    g.computeVertexNormals();
    for(let i=0;i<pos.count;i++) if(!changed.has(i))
      normal.setXYZ(i,original[3*i],original[3*i+1],original[3*i+2]);
  }
}

// [枝軸方向の位置、半径]。単位は剪定時の枝半径。最後の二段が露出した木口。
function pruningProfile(w){
  const roll=THREE.MathUtils.smoothstep(w.elapsed,0,9);
  const lip=.04+.26*roll, opening=.93*w.opening;
  return [[0,1],[lip*.58,1+.09*roll],[lip,.97-.28*w.close],
    [lip*.78,opening+.025],[.02,opening],[.02,0]];
}

// 傷の周囲は共有頂点を残したまま巻き込み、奥に木部の残る袋状の空洞にする。
function veteranSurface(g,T){
  const {position,normal,aUV2}=g.attributes;
  const smooth=THREE.MathUtils.smoothstep;
  const views=g.userData.woundViews=[];
  const changed=new Set(), v=new THREE.Vector3(), d=v.clone();
  for(const w of T.wounds){
    if(w.pruned){
      const point=i=>new THREE.Vector3(T.px[i],T.py[i],T.pz[i]);
      const center=point(w.tip), outward=center.clone().sub(point(w.node)).normalize();
      views.push({id:w.id,year:w.year,pruned:true,center,outward,size:T.rad[w.tip],depth:0});
      continue;
    }
    const {size:r,elapsed,close,decay,opening,dry}=w;
    // Worker へ渡した Vector3 はプレーンオブジェクトになる。
    const center=v.clone().copy(w.center), axis=v.clone().copy(w.axis), out=v.clone().copy(w.out);
    const side=axis.clone().cross(out);
    const grown=smooth(elapsed,0,7);
    const aperture=.76*opening;
    const view={id:w.id,year:w.year,pruned:false,center,outward:out,size:r,depth:0};
    let nearest=Infinity;
    for(let i=0;i<position.count;i++){
      if(Math.abs(position.getY(i)-center.y)>2.5*r) continue;
      v.fromBufferAttribute(position,i);
      d.subVectors(v,center);
      const z=d.dot(out)/r;
      if(Math.abs(z)>1) continue;
      const x=d.dot(side)/r, y=d.dot(axis)/(r*(1.37+.28*decay));
      if(Math.abs(x)>1.65 || Math.abs(y)>1.65) continue;
      const t=Math.hypot(x+.095*grown*Math.sin(4*y+w.id),y)*
        (1+(.035+.07*decay)*Math.sin(x*6+y*3+w.id));
      if(t>1.55) continue;
      const facing=d.fromBufferAttribute(normal,i).dot(out);
      const mask=(1-smooth(Math.abs(z),.55,1))*smooth(facing,.05,.55);
      if(mask<=0) continue;
      const rim=.91-.29*close+.17*decay;
      const lip=Math.exp(-((t-rim)**2)/(.035+.065*grown));
      const inner=(1-smooth(t,.27*aperture,aperture+.055))*smooth(opening,.04,.18);
      const roll=(.055+.17*grown)*lip*(1+.13*Math.sin(6*y+w.id))*(1-.55*close*(1-decay));
      // 腐朽が進んでも傷の半径の半分程度に抑え、狭い開口で深い壁を作らない。
      const depth=dry?0:inner*Math.min(.12*(1-close)+.5*decay,.68*opening);
      v.addScaledVector(out,r*mask*(roll-depth));
      position.setXYZ(i,v.x,v.y,v.z);
      changed.add(i);
      // 木口と腐朽面にそれぞれ局所UVを与える。第3成分は面の種類。
      if(mask>.5 && t<aperture+.55 && !dry && opening>.10){
        if(decay>.18) aUV2.setXYZ(i,(x+.095*grown*Math.sin(4*y+w.id))/aperture,y/aperture,1);
      }
      if(mask>.5) nearest=Math.min(nearest,t);
      view.depth=Math.max(view.depth,r*mask*depth);
    }
    if(nearest<.85) views.push(view);
  }
  if(!changed.size) return;
  const saved=normal.array.slice();
  g.computeVertexNormals();
  for(let i=0;i<position.count;i++) if(!changed.has(i))
    normal.setXYZ(i,saved[i*3],saved[i*3+1],saved[i*3+2]);
}
