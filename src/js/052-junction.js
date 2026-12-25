// 分岐の押し出しと辺の細分化で同じ属性補間を使う。
function woodMidpoint(a,b,pos,nor,channels,t=.5){
  for(let j=0;j<3;j++) pos.push(pos[3*a+j]*(1-t)+pos[3*b+j]*t);
  nor.push(0,0,0);
  for(const [attr,size] of channels){
    if(size===4) continue;
    for(let j=0;j<size;j++) attr.push(attr[size*a+j]*(1-t)+attr[size*b+j]*t);
  }
  const bones=channels.at(-2)[0], weights=channels.at(-1)[0], mix=new Map();
  for(const u of [a,b]) for(let j=0;j<4;j++){
    const bone=bones[4*u+j], w=weights[4*u+j];
    if(w) mix.set(bone,(mix.get(bone)||0)+w*(u===a?1-t:t));
  }
  const pairs=[...mix].sort((a,b)=>b[1]-a[1]).slice(0,4);
  const total=pairs.reduce((acc,p)=>acc+p[1],0)||1;
  for(const [bone,w] of pairs){bones.push(bone); weights.push(w/total);}
  for(let j=mix.size;j<4;j++){bones.push(0); weights.push(0);}
}

// 幹・主枝・根は共通の頂点番号で面を組む。細枝はこの範囲の外に残す。
function trunkJunctions(pos, nor, idx, trunk, children, channels){
  const point = i => new THREE.Vector3().fromArray(pos,3*i);
  const stats = {start:idx.length, roots:0, branches:0, extrudedBranches:0, bifurcations:0};
  const uv=channels[2][0], charts=stats.charts=new Map();
  const roots = new Map();
  const grids = [trunk];
  const nearest = (grid, v) => {
    let row=grid.first, best=Infinity;
    for(let i=row;i<=grid.last;i++){
      const d=grid.pts[i].distanceToSquared(v);
      if(d<best){ best=d; row=i; }
    }
    return row;
  };

  // 樹形から縦のUV切れ目を選ぶ。太枝は親との股、細い枝は下面を優先。
  // 同じ列を平行移動フレームに沿って追い、途中で切れ目を飛ばさない。
  function hiddenColumn(g,parent){
    // 裾のある幹は、根へ流れる樹皮を切らないよう、主根の間の一番広い谷に切れ目を置く。
    if(g.collar){
      const gap=j=>Math.min(...g.collar.sectors.map(s=>{ const d=Math.abs(j-s.col)%g.seg; return Math.min(d,g.seg-d); }));
      return Array.from({length:g.seg},(_,j)=>j).reduce((a,j)=>gap(j)>gap(a) ? j : a,0);
    }
    if(!parent || g.root || g.first>=g.last) return 0;
    const score=new Float64Array(g.seg), radial=new THREE.Vector3();
    const reach=Math.max(g.radius*6,0.3);
    let along=0;
    for(let i=g.first;i<=g.last;i++){
      if(i>g.first) along+=g.pts[i].distanceTo(g.pts[i-1]);
      if(along>reach) break;
      const center=g.pts[i], row=nearest(parent,center);
      const inside=parent.pts[row].clone().sub(center).normalize();
      const near=1-along/reach;
      const thick=THREE.MathUtils.smoothstep(g.radius,0.04,0.14);
      for(let j=0;j<g.seg;j++){
        radial.fromArray(pos,3*g.at(i,j)).sub(center).normalize();
        score[j]+=near*(radial.dot(inside)*(0.5+thick)-radial.y*(1-0.8*thick));
      }
    }
    let best=0;
    for(let j=1;j<g.seg;j++) if(score[j]>score[best]) best=j;
    return best;
  }
  // 周方向は剰余で閉じる。先端の半径ゼロの断面は頂点一つにまとめる。
  function prepare(g, first, parent){
    g.first=first;
    g.last=g.pts.length-2;
    // 根の縦の切れ目は土に向く側に置く。
    const seam=g.root?Math.floor(g.seg/2):0;
    g.at=(i,j)=>g.ring && i===0 ? g.ring[(j+g.seg)%g.seg]
      : g.base+i*(g.seg+1)+(j+g.seg+seam)%g.seg;
    g.cut=hiddenColumn(g,parent);
    const column=(i,j)=>g.at(i,j+g.cut);
    g.faces=[];
    const repeats=g.wrap??0;
    g.tile=trunk.tile;
    // 板根の扁平な断面も実際の周長を使い、細い根に一枚分を詰め込まない。
    g.width=[];
    for(let i=g.ring ? 1 : first;i<=g.last;i++){
      let length=0;
      for(let j=0;j<g.seg;j++){
        const v=column(i,j);
        uv[2*v]=length/g.tile;
        length+=point(v).distanceTo(point(column(i,j+1)));
      }
      const width=length/g.tile;
      // 周長を整数タイルに引き伸ばさず、中央を固定して先細りのせん断を左右に分ける。
      const offset=.5*(repeats-width);
      for(let j=0;j<g.seg;j++) uv[2*column(i,j)]+=offset;
      g.width[i]=offset+width;
    }
    g.wrap=g.width[g.ring?1:first];
    for(let j=0;j<g.seg;j++) g.faces.push([g.at(g.last,j),g.at(g.last,j+1),g.at(g.last+1,0)]);
    g.cuts=new Set();
  }
  prepare(trunk,0);
  // 根元の最下段は半径がゼロになる場合がある。
  if(trunk.last>0 && trunk.buried) trunk.first=1;
  const bottom=trunk.base+trunk.seg;
  trunk.pts[0].toArray(pos,3*bottom);
  new THREE.Vector3(0,-1,0).toArray(nor,3*bottom);
  for(let j=0;j<trunk.seg;j++)
    trunk.faces.push([bottom,trunk.at(trunk.first,j+1),trunk.at(trunk.first,j)]);

  // スギは細い横枝が幹に多数付く。大きな肩を作ると幹が節ごとにふくらむので、開口も張り出しも小さくする。
  const slim=trunk.barkName==='sugi';
  // 切り口の周の長さを円に直した半径
  const mouth=rim=>rim.reduce((l,v,i)=>l+point(v).distanceTo(point(rim[(i+1)%rim.length])),0)/(2*Math.PI);
  // 分岐の出口に近い格子を探す。既存の切り口と重なるときは幅を縮める。
  function opening(g, center, radius, anchor, limb, surface){
    const row=nearest(g,anchor), n=g.seg;
    let best=Infinity, col=0;
    for(let j=0;j<n;j++){
      const d=point(g.at(row,j)).distanceToSquared(center);
      if(d<best){best=d; col=j;}
    }
    const w=Math.min(Math.floor(n/3),Math.max(1,Math.round(n*radius/(Math.PI*Math.max(1e-6,g.rs[row])))));
    // 根の上縁と枝の下縁を幹の縦方向に伸ばし、反対側の股を残す。
    const lower=limb && g===trunk && !slim ? 1.25 : .75;
    const upper=surface ? 2.05 : .9;
    let lo=row, hi=row;
    while(lo>g.first && g.pts[lo].distanceTo(g.pts[row])<radius*lower) lo--;
    while(hi<g.last && g.pts[hi].distanceTo(g.pts[row])<radius*upper) hi++;
    // 近い高さの主枝が競合するときは開口の上下をずらし、横幅を優先する。
    const bottom=lo, top=hi;
    const offsets=limb ? [0,1,-1,2,-2] : [0];
    // 同じ側に太い主枝が続くときは、先の切り口を越えて出口側へ移す。
    // 分岐点を含む条件だけでは、幅が一セルまで潰れることがある。
    const large=limb && radius>=0.5*g.rs[row];
    const end=large ? nearest(g,center) : row;
    if(large) for(let shift=3;shift<=Math.abs(end-row)+1;shift++)
      offsets.push(Math.sign(end-row)*shift);
    const ringOf=(lo,hi,left,right)=>{
      const rim=[];
      for(let j=left;j<right;j++) rim.push(g.at(lo,j));
      for(let i=lo;i<hi;i++) rim.push(g.at(i,right));
      for(let j=right;j>left;j--) rim.push(g.at(hi,j));
      for(let i=hi;i>lo;i--) rim.push(g.at(i,left));
      return rim;
    };
    const roomy=limb && radius>=.08;
    search: for(let width=w;width>=1;width--) for(const offset of offsets){
      lo=bottom+offset; hi=top+offset;
      if(lo<g.first || hi>g.last) continue;
      if(lo>row || hi<row){
        if(!large || lo>Math.max(row,end) || hi<Math.min(row,end)) continue;
        if(g.pts[row+offset].distanceTo(g.pts[row])>radius*1.65) continue;
      }
      const left=col-Math.floor(width/2), right=left+width;
      const cells=[];
      for(let i=lo;i<hi;i++) for(let j=left;j<right;j++) cells.push(g.at(i,j));
      if(!cells.length || cells.some(v=>g.cuts.has(v))) continue;
      const rim=ringOf(lo,hi,left,right);
      if(roomy && mouth(rim)<.75*radius) break search;
      cells.forEach(v=>g.cuts.add(v));
      return rim;
    }
    // 隣の枝に場所を取られて切り口が枝よりずっと細くなると、付け根が糸のようにくびれる。
    // 近くへずらしてでも、枝の太さに見合う空きを選ぶ。
    if(roomy){
      let spot=null;
      best=Infinity;
      const tall=Math.max(1,top-bottom), stepRow=Math.max(1,Math.round(tall/6)), reach=2*tall;
      for(const high of [tall,Math.ceil(.75*tall),Math.ceil(.55*tall)]) for(let width=w;width>=Math.max(1,Math.ceil(.55*w));width--)
        for(let from=Math.max(g.first,bottom-reach);from+high<=Math.min(g.last,top+reach);from+=stepRow) for(let turn=-Math.ceil(n/5);turn<=Math.ceil(n/5);turn++){
          const left=col-Math.floor(width/2)+turn, right=left+width, to=from+high;
          let open=true;
          for(let i=from;open && i<to;i++) for(let j=left;j<right;j++) if(g.cuts.has(g.at(i,j))){ open=false; break; }
          if(!open) continue;
          const away=point(g.at(Math.round((from+to)/2),Math.round((left+right)/2))).distanceTo(center)/radius;
          if(away>=best) continue;
          const size=mouth(ringOf(from,to,left,right))/radius, score=away+2.5*Math.max(0,1.05-size);
          if(size>=.6 && score<best){ best=score; spot=[from,to,left,right]; }
        }
      if(spot){
        const [from,to,left,right]=spot;
        for(let i=from;i<to;i++) for(let j=left;j<right;j++) g.cuts.add(g.at(i,j));
        return ringOf(from,to,left,right);
      }
    }
    // 密集部では最も近い既存の三角形を開口に置き換える。
    // 混み合う分岐でも遠い先端へ接続しない。近傍の空きセルを優先する。
    let cell=null;
    best=Infinity;
    for(let i=g.first;i<g.last;i++) for(let j=0;j<n;j++){
      const v=g.at(i,j);
      if(g.cuts.has(v)) continue;
      const score=point(v).distanceToSquared(center)+g.pts[i].distanceToSquared(anchor);
      if(score<best){best=score; cell=[i,j];}
    }
    if(cell){
      const [i,j]=cell;
      g.cuts.add(g.at(i,j));
      return [g.at(i,j),g.at(i,j+1),g.at(i+1,j+1),g.at(i+1,j)];
    }
    let face=-1;
    best=Infinity;
    for(let i=0;i<g.faces.length;i++){
      const f=g.faces[i];
      const d=point(f[0]).add(point(f[1])).add(point(f[2])).multiplyScalar(1/3).distanceToSquared(center);
      if(d<best){best=d; face=i;}
    }
    return g.faces.splice(face,1)[0];
  }

  // 断面間の対応を距離で決め、両輪の辺を一度ずつ逆向きに共有する。
  const blend=new Set();
  // 太い主枝は幹の区画を一周そのまま押し出し、枝側で分割数を減らす。
  // 枝に近い太さの二股では幹の続きにも反対側の肩を作る。
  function formFork(g,child,row){
    const {axis,origin,R}=child.fork, r=Math.min(child.radius,R);
    const dir=child.pts[child.first].clone().sub(origin);
    dir.addScaledVector(axis,-dir.dot(axis));
    if(dir.length()<.25*R) return false;
    dir.normalize();
    const split=THREE.MathUtils.smoothstep(r/R,.62,.9);
    if(split>.5) stats.bifurcations++;
    const radial=new THREE.Vector3();
    for(const step of [-1,1]){
      let distance=0;
      for(let i=row+(step>0?1:0);i>=g.first && i<=g.last;i+=step){
        if(i!==row) distance+=g.pts[i].distanceTo(g.pts[i-step]);
        const t=distance/r;
        if(t>4.5) break;
        const gain=step<0 ? 1-THREE.MathUtils.smoothstep(t,.4,4.5)
          : 1-THREE.MathUtils.smoothstep(t,0,1.7);
        if(!gain) break;
        for(let j=0;j<g.seg;j++){
          const v=g.at(i,j);
          radial.fromArray(pos,3*v).sub(g.pts[i]).normalize();
          const dot=radial.dot(dir);
          const load=(slim ? .3 : 1)*.22*Math.max(0,dot)**4+.14*split*Math.max(0,-dot)**3;
          if(load>0){
            point(v).addScaledVector(radial,r*gain*load).toArray(pos,3*v);
            blend.add(v);
          }
        }
      }
    }
    stats.extrudedBranches++;
    return true;
  }

  function stitch(g, rim, child, extrude=false){
    rim.forEach(i=>blend.add(i));
    for(let j=0;j<child.seg;j++) blend.add(child.at(child.first,j));
    const m=rim.length, n=child.seg, ring=j=>child.at(child.first,j);
    let offset=0, cost=Infinity;
    for(let s=0;s<m;s++){
      let sum=0;
      for(let j=0;j<n;j++) sum+=point(ring(j)).distanceToSquared(point(rim[(s+Math.round(j*m/n))%m]));
      if(sum<cost){cost=sum; offset=s;}
    }
    const base=i=>rim[(offset+i)%m];
    const neck=[];
    if(extrude){ child.neck=neck; child.fork.rim=rim; }
    if(extrude){
      const {axis}=child.fork, center=child.pts[child.first];
      const tangent=center.clone().sub(child.origin).normalize();
      const down=tangent.clone().multiplyScalar(axis.dot(tangent)).sub(axis).normalize();
      for(let i=0;i<m;i++){
        const u=i*n/m, j=Math.floor(u), a=base(i), b=ring(Math.round(u));
        const target=point(ring(j)).lerp(point(ring(j+1)),u-j);
        const underside=Math.max(0,target.clone().sub(center).normalize().dot(down));
        const v=pos.length/3;
        woodMidpoint(a,b,pos,nor,channels);
        // 股の上側を残し、下側の稜を枝の下面へ曲げる。
        const reach=Math.min(child.rs[child.first],point(a).distanceTo(target));
        point(a).lerp(target,.5).addScaledVector(down,.17*reach*underside).toArray(pos,3*v);
        neck.push(v);
        blend.add(v);
      }
    }
    const edge=i=>extrude ? neck[i%m] : base(i);
    // 親の切り口を子の円筒の一段手前に展開。周回の最後だけ U を折り返す。
    const top=uv[2*ring(0)+1];
    let span=0;
    for(let i=0;i<m;i++) span+=point(edge(i)).distanceTo(point(ring(Math.round(i*n/m))));
    const bottom=top-Math.max(0.001,span/m)/child.tile;
    // 結合面の三角形の順序は保持し、子の切れ目に対応する辺でUVだけを折り返す。
    const cut=child.cut, rimCut=Math.floor(cut*m/n);
    const left=uv[2*ring(cut)], spanU=child.wrap-left;
    let before=cut>0;
    const U=i=>left+spanU*((i-rimCut)/m+Number(before));
    const V=j=>(j===cut && before) || (j===n && !cut) ? child.wrap : uv[2*ring(j)];
    if(extrude){
      const low=bottom-(top-bottom);
      for(let i=0;i<m;i++){
        const a=base(i),b=base(i+1),c=edge(i),d=edge(i+1);
        const l=left+spanU*((i-rimCut+m)%m)/m, r=l+spanU/m;
        g.faces.push(Object.assign([a,b,c],{chart:[l,low,r,low,l,bottom]}),
          Object.assign([b,d,c],{chart:[r,low,r,bottom,l,bottom]}));
      }
    }
    for(let i=0,j=0;i<m || j<n;){
      if(j===cut && i===rimCut) before=false;
      if((i+1)*n <= (j+1)*m){
        g.faces.push(Object.assign([edge(i),edge(i+1),ring(j)],{chart:[U(i),bottom,U(i+1),bottom,V(j),top]}));
        i++;
      }else{
        g.faces.push(Object.assign([edge(i),ring(j+1),ring(j)],{chart:[U(i),bottom,V(j+1),top,V(j),top]}));
        j++;
      }
    }
  }

  // 先に幹の帯を割り当て、主枝・地下根が同じ区画を使わないようにする。
  stats.extruded=0;
  if(trunk.collar){
    const {top,bottom,sectors}=trunk.collar;
    for(let i=bottom-1;i<=trunk.last && trunk.rise[i]<6*trunk.rs[0];i++)
      for(let j=0;j<trunk.seg;j++) blend.add(trunk.at(i,j));
    for(const {col} of sectors)
      for(let i=bottom;i<top;i++) for(let j=col-2;j<col+2;j++) trunk.cuts.add(trunk.at(i,j));
  }
  // 根の生成順は親が先。側根は生えた親根の断面へつなぐ。
  for(const child of children){
    if(child.ring){
      prepare(child,0,trunk);
      for(const v of child.ring) blend.add(v);
      for(let j=0;j<child.seg;j++) blend.add(child.at(1,j));
      grids.push(child);
      roots.set(child.id,child);
      stats.roots++;
      stats.extruded++;
      continue;
    }
    const parent=child.parentLimb || roots.get(child.parent) || trunk;
    const last=child.pts.length-2;
    const baseRow=nearest(parent,child.origin);
    const R=parent.rs[baseRow];
    let k=0;
    for(;k<last;k++){
      if(!child.root && child.pts[k].distanceTo(child.origin) > R*2.2+child.radius) break;
      const row=nearest(parent,child.pts[k]);
      const clearance=parent.rs[row]*(child.surface?1.7:1.06)+child.rs[k]*(child.root || child.parentLimb ? 0.74 : 1.02);
      if(child.pts[k].distanceTo(parent.pts[row])>clearance) break;
    }
    if(!child.root && parent===trunk){
      const axis=parent.pts[Math.min(baseRow+1,parent.last)].clone()
        .sub(parent.pts[Math.max(0,baseRow-1)]).normalize();
      child.fork={origin:child.origin,axis,R};
    }
    prepare(child,k,parent);
    const exit=child.pts[k];
    const anchor=child.root ? exit : child.origin.clone().lerp(exit,0.40);
    const rim=opening(parent,exit,child.rs[k],anchor,!child.root,child.surface);
    child.mouth=mouth(rim)/child.rs[k];   // 切り口と枝の太さの比。検査で使う
    const extrude=child.growFork && child.fork && rim.length>=8 && formFork(parent,child,baseRow);
    const firstFace=parent.faces.length;
    stitch(parent,rim,child,extrude);
    for(let i=firstFace;i<parent.faces.length;i++) parent.faces[i].reverseUV=!!(child.root || child.reverseUV);
    grids.push(child);
    if(child.root){roots.set(child.id,child); stats.roots++;}
    else stats.branches++;
  }
  // 根のVは地中から幹へ。両軸を180度回し、接線空間の左右を反転させない。
  const rotateUV=chart=>chart.map(x=>-x);
  for(const g of grids){
    const begin=idx.length;
    const {first,last,at,seg}=g;
    for(let i=first;i<last;i++) for(let j=0;j<seg;j++){
      const a=at(i,j), b=at(i,j+1), c=at(i+1,j), d=at(i+1,j+1);
      if(g.cuts.has(a)) continue;
      if(g.ring && i===0){
        // 幹のUVは保ち、主根側の同じ頂点に押し出し方向のUVを割り当てる。
        const u=uv[2*c], right=j+1===seg?g.width[1]:uv[2*d];
        const top=uv[2*c+1], low=top-g.pts[0].distanceTo(g.pts[1])/g.tile;
        charts.set(idx.length,[u,low,right,low,u,top]);
        charts.set(idx.length+3,[right,low,right,top,u,top]);
      }else if((j+1)%seg===g.cut){
        const u=uv[2*a],v=uv[2*a+1],w=uv[2*c+1];
        const right=g.width?.[i]??g.wrap, next=g.width?.[i+1]??g.wrap;
        charts.set(idx.length,[u,v,right,v,uv[2*c],w]);
        charts.set(idx.length+3,[right,v,next,w,uv[2*c],w]);
      }
      idx.push(a,b,c,b,d,c);
    }

    const endGrid=idx.length;
    for(const face of g.faces){
      // 端面は円盤状に展開する。
      const [a,b,c]=face;
      if(face.chart) charts.set(idx.length,face.reverseUV?rotateUV(face.chart):face.chart);
      else{
        const r=Math.max(0.001,g.rs[a===bottom?first:last])/g.tile;
        const angle=v=>2*Math.PI*((v-g.base)%(seg+1))/seg;
        const disk=v=>[r*Math.cos(angle(v)),r*Math.sin(angle(v))];
        charts.set(idx.length,a===bottom?[0,0,...disk(b),...disk(c)]:[...disk(a),...disk(b),0,0]);
      }
      idx.push(a,b,c);
    }
    if(g.root || g.reverseUV){
      for(let i=begin;i<endGrid;i+=3) if(charts.has(i)) charts.set(i,rotateUV(charts.get(i)));
      for(let i=g.ring?1:first;i<=last;i++) for(let j=0;j<seg;j++){
        const k=2*at(i,j);
        uv[k]=-uv[k]; uv[k+1]=-uv[k+1];
      }
    }
  }
  refineWood(pos,nor,idx,stats.start,blend,channels,trunk.collar,grids,charts);
  // 短辺縮約や平滑化後に潰れ・反転が残るUVを、実寸の三角形へ展開し直す。
  const A=new THREE.Vector3(),B=A.clone(),C=A.clone(),N=A.clone(),U=A.clone(),V=A.clone();
  for(let i=stats.start;i<idx.length;i+=3){
    const f=charts.get(i),a=idx[i],b=idx[i+1],c=idx[i+2];
    const u=Math.fround(f?f[0]:uv[2*a]),v=Math.fround(f?f[1]:uv[2*a+1]);
    const x=Math.fround(f?f[2]:uv[2*b])-u,y=Math.fround(f?f[3]:uv[2*b+1])-v;
    const z=Math.fround(f?f[4]:uv[2*c])-u,w=Math.fround(f?f[5]:uv[2*c+1])-v;
    A.fromArray(pos,3*a);
    B.fromArray(pos,3*b).sub(A); C.fromArray(pos,3*c).sub(A);
    // 縦にも、辺の実寸の何倍も引き伸ばされた面は展開し直す
    const tall=Math.max(Math.abs(y),Math.abs(w),Math.abs(y-w)), size=Math.max(B.length(),C.length(),B.distanceTo(C))/trunk.tile;
    if(x*w>y*z && Math.max(Math.abs(x),Math.abs(z),Math.abs(x-z))<=0.6 && tall<=3*size+.25) continue;
    // 修復面もVを鉛直上向きの接平面投影へ。水平面では元のUVの流れを使う。
    N.crossVectors(B,C).normalize();
    U.set(N.z,0,-N.x);
    if(U.lengthSq()<.04){
      U.copy(B).multiplyScalar(w).addScaledVector(C,-y);
      if(U.lengthSq()<1e-18) U.copy(B);
    }
    U.normalize().divideScalar(trunk.tile);
    V.crossVectors(N,U);
    charts.set(i,[u,v,u+B.dot(U),v+B.dot(V),u+C.dot(U),v+C.dot(V)]);
  }
  if(trunk.peel?.result) stats.peel=trunk.peel.result;
  return stats;
}
function compactWood(idx, channels){
  const map=new Int32Array(channels[0][0].length/3);
  for(const i of idx) map[i]=1;
  let count=0;
  for(let i=0;i<map.length;i++){
    if(!map[i]) continue;
    map[i]=count;
    if(i!==count) for(const [data,size] of channels){
      for(let j=0;j<size;j++) data[count*size+j]=data[i*size+j];
    }
    count++;
  }
  for(const [data,size] of channels) data.length=count*size;
  for(let i=0;i<idx.length;i++) idx[i]=map[idx[i]];
}

// 枝軸から見た幹の先端側が股、反対側が枝襟。太さが近い二股では襟を弱める。
function branchCollar(g,pos){
  const {axis,origin,R,rim}=g.fork, center=g.pts[g.first];
  const along=center.clone().sub(origin).normalize();
  const up=axis.clone().addScaledVector(along,-axis.dot(along));
  const field=new Map(), smooth=THREE.MathUtils.smoothstep;
  if(up.length()<.18) return field;
  up.normalize();
  const side=along.clone().cross(up);
  const r=Math.min(R,g.radius,g.rs[g.first]);
  if(!(r>0)) return field;
  let reach=0;
  for(let i=g.first;i<=g.last;i++){
    const p=g.pts[i];
    reach=Math.max(reach,Math.hypot(p.x-origin.x,p.z-origin.z));
  }
  const support=(.16+.13*smooth(reach/r,5,18))*(1-.58*smooth(g.radius/R,.58,.95));
  // サクラの太い主枝は張り出しを荷重の目安にし、枝襟を側面へ回す。
  // 鋭角の股や同径に近い二股では、幹と枝の間を広げない。
  const round=(g.cherryCollar||0)*smooth(r,.035,.105)*
    smooth(Math.sqrt(Math.max(0,1-axis.dot(along)**2)),.35,.8)*(1-.75*smooth(g.radius/R,.58,.92));
  const weight=round*(.52+.48*smooth(reach/r,4,19));
  function section(v,collar,ridge){
    const radial=new THREE.Vector3().fromArray(pos,3*v).sub(center);
    radial.addScaledVector(along,-radial.dot(along));
    const len=radial.length();
    if(len<.12*r) return;
    radial.divideScalar(len);
    const y=radial.dot(up), across=radial.dot(side);
    // 肩は下面から側面へ回り込み、股の中央は埋めずに両脇へ筋を立てる。
    const lower=collar*support*(1-smooth(y,-.9,.38));
    const lip=ridge*.135*smooth(y,.02,.66)*Math.exp(-(((Math.abs(across)-.62)/.3)**2));
    // 首の中央を頂点に、幹側と枝側の両方へ丸く減衰。既に厚い下面は控え、
    // 肩の左右を支える。股の奥と半径の大きい切り口には張り出さない。
    const shoulder=weight*collar*(.06+.105*across*across)*
      (1-smooth(y,.02,.68))*(1-smooth(len/r,1.18,1.85));
    const delta=radial.multiplyScalar(lower+shoulder)
      .addScaledVector(side,Math.sign(across)*lip*(1-.32*weight));
    field.set(v,delta.multiplyScalar(r*smooth(len/r,.12,.64)));
  }
  for(const v of rim) section(v,.34,1);
  for(const v of g.neck) section(v,1,.92);
  for(let j=0;j<g.seg;j++) section(g.at(g.first,j),.46,.15);
  return field;
}

// 子根が親の側面を抜ける位置から幹側へ、二股の背を連続させる。
// 分岐の向きに沿う短い範囲だけに作用させ、土に潜った先端は持ち上げない。
function supportRootForks(grids,pos,blend,soil){
  const smooth=THREE.MathUtils.smoothstep,R=grids[0].rs[0];
  const forks=[];
  for(const g of grids) if(g.surfaceFork){
    const a=g.origin,b=g.pts[g.first],x=b.x-a.x,z=b.z-a.z,len=Math.hypot(x,z);
    if(len<.01) continue;
    const r=Math.min(g.radius,.38*R);
    const weight=smooth(r,.025,.10)*smooth(soil.f(b.x,b.y,b.z)/r,-1.1,-.15);
    if(weight) forks.push({a,dx:x/len,dz:z/len,len,r,weight});
  }
  if(!forks.length) return;
  for(const v of blend){
    const x=pos[3*v],y=pos[3*v+1],z=pos[3*v+2];
    if(y>2*R || y< -R) continue;
    const d=soil.f(x,y,z);
    let lift=0;
    for(const f of forks){
      const u=x-f.a.x,w=z-f.a.z,r=f.r;
      const along=u*f.dx+w*f.dz, side=(u*f.dz-w*f.dx)/r;
      if(Math.abs(side)>1.6 || along< -2*r || along>f.len+2*r) continue;
      const reach=smooth(along,-2*r,.4*f.len)*(1-smooth(along,f.len,f.len+2*r));
      const back=smooth(d/r,-.85,.15)*(1-smooth(d/r,1.5,3));
      lift=Math.max(lift,.49*r*f.weight*reach*back*(1-smooth(Math.abs(side),.1,1.6)));
    }
    pos[3*v+1]+=lift;
  }
}

// G1で根の発生年を保持するまでは、根の成熟度を半径で近似する。
function pinePlateProfile(age,r){
  const smooth=THREE.MathUtils.smoothstep;
  const thick=smooth(r,.075,.32);
  const old=Number.isFinite(age) ? smooth(age,3,38) : thick;
  const mature=old*(.35+.65*thick);
  return {mature,length:.36+.44*mature,depth:Math.min(.105,.22*r)*(.18+.82*mature)};
}

// 桜の若枝と細枝には板の段差をほとんど出さない。根齢はG1まで径で近似。
function cherryRelief(age,r,root){
  const smooth=THREE.MathUtils.smoothstep;
  const thick=smooth(r,.06,.21);
  if(root) return .25+.35*thick;
  return .18+1.37*thick*smooth(age??0,5,33);
}

// 主根の軸に沿って、土に沈むほど低くなる丸い背を作る。
// 親子を別々に膨らませず、接合面全体で同じ位置には同じ変形を使う。
function liftPineRoots(trunk,soil,pos,idx,start,blend,grids){
  const R=trunk.rs[0], smooth=THREE.MathUtils.smoothstep;
  // 急傾斜では幹と根の隙間が狭いため、従来の抑制域を維持する。
  if(trunk.pineMaturity<=.05) return;
  const tracks=[];
  for(const g of grids) if(g.ring){
    const axis=[];
    for(let i=1;i<=g.last;i++){
      const {x,y,z}=g.pts[i], r=g.rs[i];
      const visible=smooth(soil.f(x,y,z)/Math.max(.001,r),-1.05,-.24);
      const rise=visible*smooth(r/R,.085,.32)*Math.min(.55*R,.97*r);
      axis.push({x,z,r,rise});
    }
    if(axis.length) axis.unshift({...axis[0],x:0,z:0});
    for(let i=1;i<axis.length;i++){
      const a=axis[i-1], b=axis[i];
      if(!a.rise && !b.rise) continue;
      const dx=b.x-a.x,dz=b.z-a.z;
      tracks.push({a,b,dx,dz,len2:dx*dx+dz*dz || 1});
    }
  }
  const seen=new Uint8Array(pos.length/3);
  for(let i=start;i<idx.length;i++){
    const v=idx[i];
    if(seen[v]) continue;
    seen[v]=1;
    const x=pos[3*v],z=pos[3*v+2], d=Math.hypot(x,z)/R;
    const h=soil.f(x,pos[3*v+1],z)/R;
    if(d<=1.48 || h<=0 || h>=2.6) continue;
    let crest=0;
    for(const {a,b,dx,dz,len2} of tracks){
      const u=x-a.x,w=z-a.z,t=Math.max(0,Math.min(1,(u*dx+w*dz)/len2));
      const width=.35*R+1.32*(a.r+t*(b.r-a.r));
      const q=((u-t*dx)**2+(w-t*dz)**2)/(width*width);
      if(q<1) crest=Math.max(crest,(a.rise+t*(b.rise-a.rise))*(1-q)**2);
    }
    if(!crest) continue;
    // 地表から上の断面を伸ばし、接地線と土中は維持。幹の共有輪には触れない。
    const section=1.05*h/(h+.36)*(1-smooth(h,.55,2.6));
    pos[3*v+1]+=crest*section*trunk.pineMaturity*smooth(trunk.pineMaturity,.05,.15)*smooth(d,1.48,2.72);
    blend.add(v);
  }
}

// 接合部の辺を分割する。隣の面も同じ中点を参照して亀裂を防ぐ。
function refineWood(pos,nor,idx,start,blend,channels,collar,grids,charts){
  const strength=grids[0].barkStrength;
  // 接合部をならす間は背の高低差を別に保持し、分割された辺にも補間する。
  const profile=new Map();
  for(const g of grids) if(g.profile?.length){
    for(let i=1;i<=g.last;i++) if(g.profile[i]){
      for(let j=0;j<g.seg;j++) profile.set(g.at(i,j),g.profile[i]);
    }
  }
  const collars=new Map();
  for(const g of grids) if(g.neck){
    for(const [v,d] of branchCollar(g,pos)){
      if(!collars.has(v)||collars.get(v).lengthSq()<d.lengthSq()) collars.set(v,d);
    }
  }
  const forkUV=[];
  for(const g of grids) if(g.neck) for(const v of g.neck) forkUV[v]=1;
  for(const g of grids){
    for(let i=g.ring?1:g.first;i<=g.last;i++){
      const w=g.root ? THREE.MathUtils.smoothstep(g.rs[i],.015,.05)*THREE.MathUtils.smoothstep(g.pts[i].y+g.rs[i],-.18,0)
        : THREE.MathUtils.smoothstep(g.rs[i],0.04,0.10);
      if(w) for(let j=0;j<g.seg;j++) forkUV[g.at(i,j)]=w;
    }
  }

  // 平滑化の範囲とは独立に、太さと地面からの高さで樹皮の変位を決める。
  const mask=new Map(), smooth=THREE.MathUtils.smoothstep;
  // 断面では変位の上限と平滑化の重みだけを記録。高さは確定UVで読む。
  // 細分化しても共有頂点の変位は一つ。股の押し出し輪ではゼロに戻す。
  const trunk=grids[0], R=trunk.rs[0];
  // 細分割用のmaskは変えず、変位係数だけを共有辺で補間する。
  const cherry=strength && trunk.cherryHeight ? new Map() : null;
  const plates=strength && trunk.barkName==='matsu' ? new Map() : null;
  // 枝齢と半径から大小の板の寄与を補間する。板の輪郭自体は細分化後に評価。
  const scales=plates ? new Map() : null;
  // 最初の主枝の股では、向かい合う面を同時に押し出さない。
  let forkHeight=Infinity;
  if(plates) for(const g of grids){
    if(!g.root && g.origin && !g.parentLimb && g.radius>=.25*R) forkHeight=Math.min(forkHeight,g.origin.y);
  }
  if(strength) for(const g of grids){
    let along=0;
    function plateRow(i){
      const r=g.rs[i], profile=pinePlateProfile(g.barkAges?.[i],r);
      if(i>0) along+=g.pts[i].distanceTo(g.pts[i-1]);
      // 枝の股の周りだけ弱め、上の幹・主枝・根にも割れのくぼみを続ける。
      const zone=g===trunk ? 1-.45*smooth(g.pts[i].y,Math.min(3*R,forkHeight-2*R),Math.min(9*R,forkHeight))*(1-smooth(g.pts[i].y,forkHeight+2*R,forkHeight+4*R))
        : g.root ? .95*smooth(along,.08,.42) : .85*smooth(along,2.5*g.radius,5*g.radius);
      const depth=profile.depth*zone*smooth(r,.05,.15)*(g===trunk ? 1 : 1.5);
      if(!depth) return;
      for(let j=0;j<g.seg;j++){
        const v=g.at(i,j), w=mask.get(v);
        if(!w) continue;
        plates.set(v,w*depth);
        if(!g.root){
          const amount=w*depth*smooth(pos[3*v+1],.10,.42);
          if(amount) scales.set(v,[amount*(1-profile.mature),amount*profile.mature]);
        }
      }
    }
    // 共有輪は幹側の重みを保ち、露出した太い根にも樹種ごとの樹皮を続ける。
    if(g.root){
      for(let i=g.ring?1:g.first;i<=g.last;i++){
        const w=smooth(g.rs[i],.032,.115);
        if(!w) continue;
        for(let j=0;j<g.seg;j++){
          const v=g.at(i,j), h=g.ground.f(pos[3*v],pos[3*v+1],pos[3*v+2]);
          if(h>0){
            mask.set(v,w*smooth(h,0,.075));
            if(cherry) cherry.set(v,cherryRelief(null,g.rs[i],true));
          }
        }
        if(plates) plateRow(i);
      }
      continue;
    }
    if(g.neck) for(const v of g.neck){
      mask.set(v,smooth(g.rs[g.first],.06,.19));
      if(cherry) cherry.set(v,.24);
    }
    for(let i=g.first;i<=g.last;i++){
      const weight=smooth(g.rs[i],0.06,0.19);
      if(!weight) continue;
      const gain=cherry && cherryRelief(g.barkAges?.[i],g.rs[i],false);
      const exit=cherry && g!==trunk ? smooth(g.pts[i].distanceTo(g.pts[g.first]),0,2*g.radius) : 1;
      for(let j=0;j<g.seg;j++){
        const v=g.at(i,j);
        if(pos[3*v+1]>0)
          mask.set(v,weight*smooth(pos[3*v+1],0,plates ? .16 : .32));   // 松の割れは土の際まで続く
        if(cherry && mask.has(v)){
          const zone=exit*smooth(pos[3*v+1],.22,.75);
          cherry.set(v,gain*(.38+.62*zone));
        }
      }
      if(plates) plateRow(i);
    }
  }
  const peel=trunk.peel ? cherryPeelField(trunk,grids) : null;
  let count=pos.length/3;
  const mid=new Map();
  const key=(a,b)=>Math.min(a,b)*count+Math.max(a,b);
  function split(a,b){
    const id=key(a,b);
    if(mid.has(id)) return;
    const v=pos.length/3;
    mid.set(id,v);
    if(peel && peel.knots.has(a) && peel.knots.has(b)){
      const q=peel.knots.get(b);
      peel.knots.set(v,peel.knots.get(a).map((x,j)=>(x+q[j])*.5));
    }
    if(profile.has(a)||profile.has(b)) profile.set(v,((profile.get(a)||0)+(profile.get(b)||0))*.5);
    forkUV[v]=((forkUV[a]||0)+(forkUV[b]||0))*0.5;
    if(strength && (mask.has(a)||mask.has(b))) mask.set(v,((mask.get(a)||0)+(mask.get(b)||0))*0.5);
    if(cherry && (cherry.has(a)||cherry.has(b)))
      cherry.set(v,((cherry.get(a)||0)+(cherry.get(b)||0))*.5);
    if(scales && (scales.has(a)||scales.has(b))){
      const x=scales.get(a),y=scales.get(b);
      scales.set(v,[((x?.[0]||0)+(y?.[0]||0))*.5,((x?.[1]||0)+(y?.[1]||0))*.5]);
    }
    if(plates && (plates.has(a)||plates.has(b))) plates.set(v,((plates.get(a)||0)+(plates.get(b)||0))*.5);
    woodMidpoint(a,b,pos,nor,channels);
  }
  const end=idx.length;
  for(let i=start;i<end;i+=3){
    const a=idx[i], b=idx[i+1], c=idx[i+2];
    if(!blend.has(a)&&!blend.has(b)&&!blend.has(c)) continue;
    split(a,b); split(b,c); split(c,a);
  }
  function triangulate(end,active){
    const n=active ? active.length : (end-start)/3;
    for(let f=0;f<n;f++){
      const i=active ? active[f] : start+3*f;
      let a=idx[i],b=idx[i+1],c=idx[i+2];
      let x=mid.get(key(a,b)),y=mid.get(key(b,c)),z=mid.get(key(c,a));
      if(!x&&!y&&!z) continue;
      let chart=charts.get(i);
      while(!x || (!y&&z)) {
        if(chart) chart=chart.slice(2).concat(chart.slice(0,2));
        [a,b,c]=[b,c,a]; [x,y,z]=[y,z,x];
      }
      if(chart){
        const A=chart.slice(0,2),B=chart.slice(2,4),C=chart.slice(4);
        const half=(p,q)=>[(p[0]+q[0])/2,(p[1]+q[1])/2];
        const X=half(A,B),Y=half(B,C),Z=half(C,A),k=idx.length;
        charts.set(i,A.concat(X,z?Z:C));
        charts.set(k,X.concat(B,y?Y:C));
        if(z){
          charts.set(k+3,Y.concat(C,Z));
          charts.set(k+6,X.concat(Y,Z));
        }else if(y) charts.set(k+3,X.concat(Y,C));
      }
      idx[i]=a; idx[i+1]=x; idx[i+2]=z||c;
      if(z) idx.push(x,b,y,y,c,z,x,y,z);
      else if(y) idx.push(x,b,y,x,y,c);
      else idx.push(x,b,c);
    }
    if(active){
      for(let i=end;i<idx.length;i+=3) active.push(i);
    }else for(const v of mid.values()) blend.add(v);
  }
  triangulate(end);
  const formed=pos.slice(), belongs=limbVertices(grids,mid,count);   // ならす前の形と頂点の持ち主。細った枝を戻すのに使う（053-fill-necks.js）
  const zero=new THREE.Vector3();
  for(const [edge,v] of mid){
    const a=Math.floor(edge/count), b=edge%count;
    if(collars.has(a)||collars.has(b))
      collars.set(v,new THREE.Vector3().addVectors(collars.get(a)||zero,collars.get(b)||zero).multiplyScalar(.5));
  }
  // 外側の一周も含めて滑らかにし、細分割の境界に筋が残るのを防ぐ。
  const outer=new Set();
  for(let i=start;i<idx.length;i+=3){
    if(!blend.has(idx[i])&&!blend.has(idx[i+1])&&!blend.has(idx[i+2])) continue;
    for(let j=i;j<i+3;j++) if(!blend.has(idx[j])) outer.add(idx[j]);
  }
  for(const v of outer) blend.add(v);
  const adj=new Map();
  for(const v of blend) adj.set(v,[]);
  for(let i=start;i<idx.length;i+=3){
    for(let j=0;j<3;j++) adj.get(idx[i+j])?.push(idx[i+(j+1)%3]);
  }
  // 枝軸に直交する断面で親幹の先端側を判別。傾いた幹でも股の入り角を残す。
  const upper=new Float32Array(pos.length/3), offset=new THREE.Vector3();
  const exits=[];
  for(const g of grids){
    if(!g.fork || g.radius<grids[0].rs[0]*.12) continue;
    const center=g.pts[g.first], {axis,origin}=g.fork;
    const along=center.clone().sub(origin).normalize();
    const up=axis.clone().addScaledVector(along,-axis.dot(along));
    if(up.length()<.15) continue;
    exits.push({center,up:up.normalize(),r:g.radius});
  }
  for(const v of adj.keys()){
    for(const {center,up,r} of exits){
      offset.fromArray(pos,3*v).sub(center);
      const d=offset.lengthSq()/(r*r);
      if(d>=9) continue;
      const w=smooth(offset.dot(up)/r,-.12,.55)*(1-smooth(d,2.25,9));
      upper[v]=Math.max(upper[v],w);
    }
  }
  const tmp=new Float64Array(pos.length);
  // 隣接点を1本の配列に並べておく。何十回も読むので、Map をたどるより速い。adj を変えたら rings を空に戻す。
  let rings=null;
  function packRings(){
    const vertices=[], offsets=[0], links=[];
    for(const [v,around] of adj){
      if(!around.length) continue;
      vertices.push(v);
      for(const u of around) links.push(3*u);
      offsets.push(links.length);
    }
    return {vertices:Int32Array.from(vertices), offsets:Int32Array.from(offsets), links:Int32Array.from(links)};
  }
  function relax(data,weight,mask=null){
    rings??=packRings();
    const {vertices,offsets,links}=rings, src=Float64Array.from(data);
    for(let k=0;k<vertices.length;k++){
      const v=vertices[k], from=offsets[k], to=offsets[k+1];
      let x=0, y=0, z=0;
      for(let q=from;q<to;q++){ const u=links[q]; x+=src[u]; y+=src[u+1]; z+=src[u+2]; }
      const w=mask ? weight*mask[v] : outer.has(v)?weight*0.25:weight;
      const keep=1-.83*upper[v], i=3*v, count=to-from;
      tmp[i]=src[i]+(x/count-src[i])*w*keep;
      tmp[i+1]=src[i+1]+(y/count-src[i+1])*w*keep;
      tmp[i+2]=src[i+2]+(z/count-src[i+2])*w*keep;
    }
    for(const v of vertices) for(let j=3*v;j<3*v+3;j++) data[j]=tmp[j];
  }
  // 細分化した幹の下部は稜の形状を保ち、地際と枝の接合部は十分にならす。
  const relief=new Map();
  const point=v=>new THREE.Vector3().fromArray(pos,3*v);
  if(collar){
    const R=grids[0].rs[0];
    for(const v of adj.keys()){
      const h=pos[3*v+1]/R;
      if(h>.35 && h<4 && Math.hypot(pos[3*v],pos[3*v+2])<4*R)
        relief.set(v, [point(v),.66*smooth(h,.35,1.2)*(1-smooth(h,1.8,4))]);
    }
  }
  for(let pass=0;pass<11;pass++) relax(pos,0.47);
  // 根の上面は幹に近いほど高く引き上げる。地際と地中は固定。
  // 共有頂点に一度だけ適用し、根と幹の境界で変位を切らない。
  if(!collar && grids.some(g=>g.surface)){
    const R=grids[0].rs[0];
    const seen=new Set();
    for(let i=start;i<idx.length;i++){
      const id=idx[i];
      if(seen.has(id)) continue;
      seen.add(id);
      const y=pos[3*id+1]/R;
      if(y<=0 || y>=3.5) continue;
      const d=Math.hypot(pos[3*id],pos[3*id+2])/R;
      if(d>=2.9) continue;
      const lift=smooth(y,0,.95)*(1-smooth(y,1,3.5))*(1-smooth(d,1.05,2.9));
      pos[3*id+1]+=.57*R*lift;
      blend.add(id);
    }
  }
  restoreCollars(grids,pos,mid,count,blend);
  const forks=supportForks(grids,pos,idx,start,blend,upper);
  // 隆起が元の接合範囲を越えた部分にも隣接情報を追加する。
  const added=new Map();
  for(const v of blend) if(!adj.has(v)) added.set(v,[]);
  if(added.size){
    for(let i=start;i<idx.length;i+=3){
      for(let j=0;j<3;j++) added.get(idx[i+j])?.push(idx[i+(j+1)%3]);
    }
    for(const [v,ring] of added){adj.set(v,ring);outer.add(v);}
    rings=null;
  }
  // 補正した付け根を親側の面へなじませる。
  for(let pass=0;pass<7;pass++) relax(pos,0.36);
  for(const [v,[target,w]] of relief) point(v).lerp(target,w).toArray(pos,3*v);
  // 股だけに限定して曲率の急変をならす。枝先や根張りには作用させない。
  if(forks.length){
    const local=new Float32Array(pos.length/3);
    for(const v of adj.keys()){
      for(const {origin:q,r} of forks){
        const dy=pos[3*v+1]-q.y;
        if(Math.abs(dy)>4.5*r) continue;
        const dist=Math.hypot(pos[3*v]-q.x,dy,pos[3*v+2]-q.z);
        local[v]=Math.max(local[v],(added.has(v) ? 0.16 : 1)*(1-THREE.MathUtils.smoothstep(dist,2.2*r,4.5*r)));
      }
    }
    for(let pass=0;pass<10;pass++) relax(pos,0.42,local);
  }
  if(grids[0].barkName==='matsu') fairRingSpacing(grids,pos,mid,count,blend);
  // 主枝の股に残った鋭い折れの周辺だけを Loop 細分割する。
  // 面をまたいで同じ辺の中点を共有し、周囲の粗い面も同時に分ける。
  function roundCreases(){
    const region=new Set(), seen=new Uint8Array(pos.length/3);
    for(let i=start;i<idx.length;i++){
      const v=idx[i];
      if(seen[v]) continue;
      seen[v]=1;
      for(const {origin:q,r} of forks){
        const y=pos[3*v+1]-q.y;
        if(Math.abs(y)<6*r && Math.hypot(pos[3*v]-q.x,y,pos[3*v+2]-q.z)<6*r){
          region.add(v);break;
        }
      }
    }
    const edges=new Map(), rings=new Map(), sharp=new Set();
    const point=v=>new THREE.Vector3().fromArray(pos,3*v);
    count=pos.length/3;
    mid.clear();
    for(let i=start;i<idx.length;i+=3){
      const a=idx[i],b=idx[i+1],c=idx[i+2];
      if(!region.has(a)&&!region.has(b)&&!region.has(c)) continue;
      const A=point(a), n=point(b).sub(A).cross(point(c).sub(A)).normalize();
      for(const [x,y,z] of [[a,b,c],[b,c,a],[c,a,b]]){
        if(!rings.has(x)) rings.set(x,[]);
        rings.get(x).push(y);
        const k=key(x,y), other=edges.get(k);
        if(!other) edges.set(k,{x,y,z,n});
        else {
          other.t=z;
          if(other.n.dot(n)<0.6*(1-Math.max(upper[x],upper[y])) && region.has(x)&&region.has(y)){
            sharp.add(x); sharp.add(y);
          }
        }
      }
    }
    if(!sharp.size) return;
    for(const v of [...sharp]) for(const u of rings.get(v)) if(region.has(u)) sharp.add(u);
    const shifted=new Map();
    for(const v of sharp){
      const ring=rings.get(v), m=ring.length;
      const beta=m===3 ? 3/16 : 3/(8*m);
      const next=point(v).multiplyScalar(1-m*beta);
      for(const u of ring) next.addScaledVector(point(u),beta);
      shifted.set(v,next);
    }
    for(const [k,{x,y,z,t}] of edges){
      if(!sharp.has(x)&&!sharp.has(y)) continue;
      split(x,y);
      if(t!==undefined){
        point(x).add(point(y)).multiplyScalar(3/8).addScaledVector(point(z),1/8)
          .addScaledVector(point(t),1/8).toArray(pos,3*mid.get(k));
      }
    }
    for(const [v,p] of shifted){p.toArray(pos,3*v);blend.add(v);}
    triangulate(idx.length);
  }
  for(const g of grids) if(g!==grids[0] && !g.root && g.radius>grids[0].rs[0]*.12) forks.push({origin:g.pts[g.first],r:1.3*g.radius});
  // 変位だけを周囲へなじませ、接合部全体の平滑化で枝襟が消えるのを防ぐ。
  for(let pass=0;pass<3 && collars.size;pass++){
    const next=new Map();
    for(const [v,around] of adj){
      if(!around.length) continue;
      const delta=new THREE.Vector3();
      for(const u of around) if(collars.has(u)) delta.add(collars.get(u));
      delta.multiplyScalar(.48/around.length).addScaledVector(collars.get(v)||zero,.52);
      if(delta.lengthSq()>1e-14) next.set(v,delta);
    }
    collars.clear();
    for(const [v,d] of next) collars.set(v,d);
  }
  for(const [v,d] of collars) point(v).add(d).toArray(pos,3*v);
  unfoldForks(pos,idx,start,blend,forks,upper);
  if(trunk.barkName==='matsu' || trunk.cherryShoulder) filletForks(pos,idx,start,blend,forks,upper);
  fillNecks(grids,pos,idx,start,blend,formed,belongs);   // ならしで細った枝の付け根を戻す（053-fill-necks.js）
  if(forks.length){ roundCreases(); cleanForkEdges(pos,idx,start,blend,forks,charts); }
  const soil=grids.find(g=>g.ring)?.ground;
  // 接地線を固定し、幹の共有輪と地下には影響させない。
  for(const [v,w] of profile){
    const y=soil.f(pos[3*v],pos[3*v+1],pos[3*v+2]);
    if(y<=0) continue;
    const R=grids[0].rs[0];
    pos[3*v+1]+=w*y/(1+y/(1.25*R));
    blend.add(v);
  }
  profile.clear();
  if(soil && !soil.rock) supportRootForks(grids,pos,blend,soil);
  if(soil && !soil.rock && collar && trunk.pineMaturity) liftPineRoots(trunk,soil,pos,idx,start,blend,grids);
  if(collar && (trunk.flute || (trunk.barkName==='matsu' && trunk.pineSupport))){
    const flutes=fluteTrunk(trunk,grids,pos,adj.keys());
    // 稜の曲線は残し、頂点ごとのむらだけを軽くならす。
    if(flutes){
      const local=new Float32Array(pos.length/3);
      for(const [v,w] of flutes) if(!outer.has(v)) local[v]=w;
      for(let pass=0;pass<2;pass++) relax(pos,.3,local);
    }
  }
  if(trunk.slim){ slimStem(grids,pos,idx,start,blend); easeFolds(pos,idx,start,blend,grids); }
  // 形が確定してから、接続面と元の面の両方から法線を作り直す。
  for(const v of blend) nor.fill(0,3*v,3*v+3);
  const A=new THREE.Vector3(),B=A.clone(),C=A.clone();
  for(let i=start;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2];
    if(!blend.has(a)&&!blend.has(b)&&!blend.has(c)) continue;
    A.fromArray(pos,3*a);B.fromArray(pos,3*b);C.fromArray(pos,3*c);
    B.sub(A).cross(C.sub(A)).normalize();
    for(let j=i;j<i+3;j++){
      const v=idx[j];
      if(blend.has(v)){nor[3*v]+=B.x; nor[3*v+1]+=B.y; nor[3*v+2]+=B.z;}
    }
  }
  const normalize=()=>{for(const v of blend) A.fromArray(nor,3*v).normalize().toArray(nor,3*v);};
  normalize();
  // 稜を横切って法線を平均しすぎると、主根の間の谷が消える。
  const normalMask=relief.size ? new Float32Array(pos.length/3) : null;
  if(normalMask) for(const v of adj.keys())
    normalMask[v]=(outer.has(v)?.25:1)*(1-(relief.get(v)?.[1]??0));
  for(let pass=0;pass<5;pass++){relax(nor,0.55,normalMask);normalize();}
  fairForkSurface(forks,pos,nor,idx,start,upper);
  relaxWoodUV(pos,idx,start,channels[2][0],charts,forkUV,grids[0].tile,
    soil && !soil.rock && collar && (trunk.pineMaturity>.05 || trunk.flute>.05) ? soil : null,trunk.flute ? .3 : 1.5,collar ? rootFlareCuts(trunk,grids,pos) : null,trunk.barkName==='sakura' || !!collar);
  // 裾の法線と周辺の平均法線との差だけを強調。樹皮の再計算後にも反映する。
  const accent=new Map();
  if(relief.size){
    const broad=nor.slice();
    for(let pass=0;pass<9;pass++) relax(broad,.6);
    for(const [v,[,w]] of relief){
      const delta=pointNormal(v).sub(A.fromArray(broad,3*v).normalize());
      accent.set(v,delta.multiplyScalar(1.35*w*(1-upper[v])).clampLength(0,.105));
    }
  }
  function pointNormal(v){return new THREE.Vector3().fromArray(nor,3*v);}
  function shadeCollar(){
    for(const [v,delta] of accent) A.fromArray(nor,3*v).add(delta).normalize().toArray(nor,3*v);
  }
  if(!strength) return shadeCollar();
  // マスクに触れる全ての面を保持し、辺を共有する両面を同時に分割する。
  const active=[];
  for(let i=start;i<idx.length;i+=3){
    if(mask.has(idx[i])||mask.has(idx[i+1])||mask.has(idx[i+2])) active.push(i);
  }
  if(!active.length) return shadeCollar();
  // 松は上の幹・主枝・根の割れに、桜は幹と主枝の起伏にも頂点を配る。
  const limit=pos.length/3+(plates || cherry ? 56000 : 42000);
  // 松は縦の割れをまたぐ辺だけを細かく分け、板の面の三角形は増やさない。
  const ridged=plates && (trunk.pineMaturity||0)>.3 ? barkHeightSampler(trunk.barkName) : null;
  function crossesFissure(a,b,span){
    if(span<.026) return false;
    const uv=channels[2][0], u0=uv[2*a],v0=uv[2*a+1],u1=uv[2*b],v1=uv[2*b+1];
    if(Math.hypot(u1-u0,v1-v0)>2.5*span/grids[0].tile) return false;   // UVの継ぎ目をまたぐ辺
    const h0=ridged(u0,v0), h1=ridged(u1,v1);
    return [.25,.5,.75].some(t=>Math.abs(ridged(u0+(u1-u0)*t,v0+(v1-v0)*t)-h0-(h1-h0)*t)>.0028);
  }
  for(let pass=0;pass<7;pass++){
    count=pos.length/3;
    mid.clear();
    function refine(a,b){
      const w=((mask.get(a)||0)+(mask.get(b)||0))*0.5;
      if(w<0.08) return;
      // 松の下幹だけを極端に細分化せず、上部まで徐々に間隔を広げる。
      // サクラは地際の幹と露出した根に共通の目標辺長を使う。
      // 変位の重みが地面付近で弱まっても、急に粗い面には戻さない。
      const height=(pos[3*a+1]+pos[3*b+1])*.5;
      const step=grids[0].barkName==='sakura'
        ? .036+.035*(1-w)*smooth(height,.1,.65)+.05*smooth(height,1.5,6.5)
        : grids[0].barkName==='matsu'
        ? .054+.036*(1-w)+.035*smooth(pos[3*a+1]+pos[3*b+1],2,18)
        : 0.018+0.058*(1-w)+0.075*smooth(pos[3*a+1]+pos[3*b+1],4,13);
      const span=A.fromArray(pos,3*a).distanceTo(B.fromArray(pos,3*b));
      if(span<=(ridged && w>.3 && crossesFissure(a,b,span) ? .5 : 1)*step) return;
      split(a,b);
      const v=mid.get(key(a,b));

      if(accent.has(a)||accent.has(b)){
        const delta=new THREE.Vector3();
        if(accent.has(a)) delta.add(accent.get(a));
        if(accent.has(b)) delta.add(accent.get(b));
        accent.set(v,delta.multiplyScalar(.5));
      }
      A.fromArray(nor,3*a).add(B.fromArray(nor,3*b)).normalize().toArray(nor,3*v);
    }
    for(const i of active){
      if(pos.length/3>=limit) break;
      const a=idx[i],b=idx[i+1],c=idx[i+2];
      // 最長辺から割り、縦長の三角形に横縞が出るのを抑える。
      A.fromArray(pos,3*a);B.fromArray(pos,3*b);C.fromArray(pos,3*c);
      const x=A.distanceToSquared(B),y=B.distanceToSquared(C),z=C.distanceToSquared(A);
      if(x>=y&&x>=z) refine(a,b);
      else if(y>=z) refine(b,c);
      else refine(c,a);
    }
    if(!mid.size) break;
    triangulate(idx.length,active);
  }
  // UVの継ぎ目は片側の高さだけで共有頂点を変位させる。
  const sample=barkHeightSampler(trunk.cherryHeight || trunk.barkName), uv=channels[2][0], local=new Map();
  const legacySample=cherry ? barkHeightSampler('sakuraLegacy') : null, legacyLocal=cherry ? new Map() : null;

  for(const [i,chart] of charts) for(let j=0;j<3;j++){
    const v=idx[i+j];
    if(mask.has(v)){local.set(v,sample(chart[2*j],chart[2*j+1]));if(legacyLocal) legacyLocal.set(v,legacySample(chart[2*j],chart[2*j+1]));}
  }
  // 股や細分化で辺の短い箇所では変位だけを局所的に抑える。
  const limitAt=new Float32Array(pos.length/3).fill(Infinity);
  for(const i of active) for(let j=0;j<3;j++){
    const a=idx[i+j], b=idx[i+(j+1)%3];
    const span=A.fromArray(pos,3*a).distanceTo(B.fromArray(pos,3*b));
    limitAt[a]=Math.min(limitAt[a],span);
    limitAt[b]=Math.min(limitAt[b],span);
  }
  // 短い辺が一つおきに並ぶ谷では、頂点ごとの上限の差が横じわになる。松の深い割れと桜の起伏では上限を周囲とならす。
  if(plates || cherry) for(let pass=0;pass<4;pass++){
    const sum=new Float32Array(limitAt.length), links=new Uint16Array(limitAt.length);
    for(const i of active) for(let j=0;j<3;j++){
      const a=idx[i+j], b=idx[i+(j+1)%3];
      sum[a]+=limitAt[b]; links[a]++;
    }
    for(let v=0;v<sum.length;v++) if(links[v]) limitAt[v]=.35*limitAt[v]+.65*sum[v]/links[v];
  }
  // 高さ自体を短辺で切ると板の中に穴が開く。隣接点との高低差を制限する。
  if(plates){
    // 一つの高さ場に深さを与える。独立した断面模様・旧板・微細変位を足さない。
    // 太く古い下幹だけ振幅を増やし、根と股の両側は短辺で制限する。
    for(const [v,w] of mask){
      const h=local.get(v)??sample(uv[2*v],uv[2*v+1]);
      const depth=(plates.get(v)||0)*(trunk.pineMaturity||0);
      const broad=scales.get(v);
      const room=broad ? smooth(broad[1],.012,.065) : 0;
      const gain=w*(.72+.28*(trunk.pineMaturity||0))+depth*22;
      const cap=Math.min(.015+.021*room,(.45+.75*room)*limitAt[v]);
      plates.set(v,THREE.MathUtils.clamp(strength*h*gain,-cap,cap));
    }
    for(let pass=0;pass<3;pass++) for(const i of active) for(let j=0;j<3;j++){
      const a=idx[i+j], b=idx[i+(j+1)%3];
      const ha=plates.get(a)||0, hb=plates.get(b)||0;
      if(ha===hb) continue;
      const limit=(scales.has(a)&&scales.has(b) ? .95 : .55)*A.fromArray(pos,3*a).distanceTo(B.fromArray(pos,3*b));
      // それぞれをゼロ方向にだけ寄せ、マスク外には広げない。
      if(ha>hb+limit){
        if(ha>0) plates.set(a,Math.max(0,hb+limit));
        if(hb<0) plates.set(b,Math.min(0,ha-limit));
      }else if(hb>ha+limit){
        if(hb>0) plates.set(b,Math.max(0,ha+limit));
        if(ha<0) plates.set(a,Math.min(0,hb-limit));
      }
    }
    // 高さ制限で残る一頂点だけの尖りを、短い辺ほど強く隣に合わせる。
    // 元の幹の座標やUVはならさず、変位の確定後に実面から法線を再計算する。
    const stencil=new Map();
    for(const [v,weights] of scales){
      const amount=smooth(weights[1],.018,.052);
      if(amount) stencil.set(v,{amount,sum:0,weight:0});
    }
    if(stencil.size){
      for(const i of active) for(let j=0;j<3;j++){
        const a=idx[i+j], s=stencil.get(a);
        if(!s) continue;
        const b=idx[i+(j+1)%3];
        const length=A.fromArray(pos,3*a).distanceTo(B.fromArray(pos,3*b));
        const w=1/Math.max(.018,length);
        s.sum+=w*(plates.get(b)||0);
        s.weight+=w;
      }
      for(const [v,s] of stencil) if(s.weight)
        plates.set(v,THREE.MathUtils.lerp(plates.get(v),s.sum/s.weight,.26*s.amount));
    }
  }
  // 股や谷では隣り合う面の向きが急に変わる。そこへ起伏を足すと面が折れるので、曲がりの強い所と周りでは弱める
  const calm=new Map();
  if(plates || cherry){
    const [bent,even]=cherry ? [.72,.95] : [.2,.7];   // マツの厚い板は、向かい合う面がぶつかる深い股だけで弱める
    for(const i of active) for(let j=0;j<3;j++){
      const x=idx[i+j], y=idx[i+(j+1)%3];
      const flat=smooth(nor[3*x]*nor[3*y]+nor[3*x+1]*nor[3*y+1]+nor[3*x+2]*nor[3*y+2],bent,even);
      for(const v of [x,y]) if(flat<(calm.get(v)??1)) calm.set(v,flat);
    }
    for(let pass=0;pass<4;pass++) for(const i of active) for(let j=0;j<3;j++){
      const x=idx[i+j], y=idx[i+(j+1)%3], a=calm.get(x)??1, b=calm.get(y)??1;
      if(a+.2<b) calm.set(y,a+.2); else if(b+.2<a) calm.set(x,b+.2);
    }
  }
  // 画像の割れより大きい筋とこぶ（053-cherry-relief.js）。辺の短い所と地際では弱める
  function gnarl(v,w){
    const x=pos[3*v], y=pos[3*v+1], z=pos[3*v+2], room=1.1*limitAt[v]*(1-.9*smooth(limitAt[v],.025,.045));   // 周りの面が粗い細枝では、つぶれて見えるので抑える
    const upright=1-smooth(Math.abs(nor[3*v+1]),.35,.8);
    return (calm.get(v)??1)*THREE.MathUtils.clamp(strength*w*smooth(y,.02,.4)*cherryGnarl(x,y,z,upright),-room,room);
  }
  // 起伏は先に全頂点で求め、周りと2回平均する。面が粗い所で山と谷が頂点ごとに入れ替わるのを防ぐ
  const lumps=new Map();
  if(cherry){
    for(const [v,w] of mask) lumps.set(v,gnarl(v,w));
    for(let pass=0;pass<2;pass++){
      const sum=new Map();
      for(const i of active) for(let j=0;j<3;j++){
        const x=idx[i+j], y=idx[i+(j+1)%3];
        for(const [v,u] of [[x,y],[y,x]]){ let t=sum.get(v); if(!t) sum.set(v,t=[0,0]); t[0]+=lumps.get(u)||0; t[1]++; }
      }
      for(const [v,h] of lumps){ const t=sum.get(v); if(t) lumps.set(v,.5*h+.5*t[0]/t[1]); }
    }
    for(const [v,w] of mask){
      const h=local.get(v)??sample(uv[2*v],uv[2*v+1]);
      const cap=Math.min(.007,.23*limitAt[v]);
      cherry.set(v,THREE.MathUtils.clamp(strength*w*h*(cherry.get(v)??0),-cap,cap)+lumps.get(v));
    }
  }
  if(plates) for(const [v,k] of calm) if(plates.has(v)) plates.set(v,k*plates.get(v));
  const displacements=plates || cherry;
  if(displacements) guardBarkFaces(pos,nor,idx,active,displacements);
  // 地際の既存接合面を維持し、18〜65cmの高さで共通Heightに移す。
  // ここでの補間は生成時の頂点位置だけで、材質のサンプル数は変わらない。
  if(cherry) for(const [v,w] of mask){
    const old=THREE.MathUtils.clamp(strength*w*(legacyLocal.get(v)??legacySample(uv[2*v],uv[2*v+1])),-.32*limitAt[v],.32*limitAt[v])+lumps.get(v);
    const blend=THREE.MathUtils.smoothstep(pos[3*v+1],.18,.65);
    cherry.set(v,THREE.MathUtils.lerp(old,cherry.get(v),blend));
  }
  // 筋とこぶの落差が辺の長さに対して急だと面が折れるので、低い側に合わせて傾きを抑える
  if(cherry) for(let pass=0;pass<3;pass++) for(const i of active) for(let j=0;j<3;j++){
    const x=idx[i+j], y=idx[i+(j+1)%3], hx=cherry.get(x)||0, hy=cherry.get(y)||0;
    const most=.35*A.fromArray(pos,3*x).distanceTo(B.fromArray(pos,3*y));
    if(Math.abs(hx-hy)<=most) continue;
    const v=Math.abs(hx)>Math.abs(hy) ? x : y;
    if(cherry.has(v)) cherry.set(v,v===x ? hy+Math.sign(hx-hy)*most : hx+Math.sign(hy-hx)*most);
  }
  for(const [v,w] of mask){
    A.fromArray(pos,3*v); B.fromArray(nor,3*v);
    const height=displacements ? displacements.get(v) : THREE.MathUtils.clamp(
      strength*w*(local.get(v)??sample(uv[2*v],uv[2*v+1])),-.32*limitAt[v],.32*limitAt[v]);
    A.addScaledVector(B,height).toArray(pos,3*v);
    nor.fill(0,3*v,3*v+3);
  }
  // 樹皮を変位した後に細長い面が折り返す場合だけ、共有辺の両端をならす。
  if(trunk.barkName==='sakura') relaxBarkFolds(pos,idx,active,mask);
  // 枝の間の細い股では、向かい合う面の樹皮どうしがぶつかる。幹の樹皮の段はそのまま残す。
  if(trunk.slim && forks.length) easeFolds(pos,idx,start,new Set(),grids);
  for(const i of active){
    const a=idx[i],b=idx[i+1],c=idx[i+2];
    A.fromArray(pos,3*a); B.fromArray(pos,3*b); C.fromArray(pos,3*c);
    B.sub(A).cross(C.sub(A));
    for(let j=i;j<i+3;j++){
      const v=idx[j];
      if(mask.has(v)) A.fromArray(nor,3*v).add(B).toArray(nor,3*v);
    }
  }
  for(const v of mask.keys()) A.fromArray(nor,3*v).normalize().toArray(nor,3*v);
  shadeCollar();
  if(peel) trunk.peel.result=formCherryPeels(peel,pos,nor,idx,start,channels,charts,trunk.peel.tint);
}
// 細い面では短辺だけで安全な変位を決められない。元の面への投影面積を
// 確認し、危険な面の共有頂点だけ減衰。隣の面も変わるので再確認する。
function guardBarkFaces(pos,nor,idx,active,heights){
  const a=new THREE.Vector3(),b=a.clone(),c=a.clone(),n=a.clone(),dir=a.clone();
  function move(p,v){
    p.addScaledVector(dir.fromArray(nor,3*v),heights.get(v)||0);
  }
  for(let pass=0;;pass++){
    let changed=false;
    for(const i of active){
      const x=idx[i],y=idx[i+1],z=idx[i+2];
      if(!heights.get(x)&&!heights.get(y)&&!heights.get(z)) continue;
      a.fromArray(pos,3*x); b.fromArray(pos,3*y); c.fromArray(pos,3*z);
      n.crossVectors(b.sub(a),c.sub(a));
      const area=n.lengthSq();
      b.fromArray(pos,3*y); c.fromArray(pos,3*z);
      move(a,x); move(b,y); move(c,z);
      if(area>0 && b.sub(a).cross(c.sub(a)).dot(n)>=.35*area) continue;
      for(const v of [x,y,z]) if(heights.has(v))
        heights.set(v,pass<2 ? .45*heights.get(v) : 0);
      changed=true;
    }
    // 3巡目以降は違反ごとに少なくとも1頂点を固定する。
    if(!changed) break;
  }
}
function relaxBarkFolds(pos,idx,active,mask){
  const count=pos.length/3, a=new THREE.Vector3(),b=a.clone(),c=a.clone();
  const edges=new Map(), region=new Set();
  for(const i of active){
    a.fromArray(pos,3*idx[i]);
    const normal=b.fromArray(pos,3*idx[i+1]).sub(a)
      .cross(c.fromArray(pos,3*idx[i+2]).sub(a)).normalize().clone();
    for(let j=0;j<3;j++){
      const x=idx[i+j],y=idx[i+(j+1)%3],other=edges.get(y*count+x);
      if(!other) edges.set(x*count+y,normal);
      else if(normal.dot(other)<-.75){region.add(x);region.add(y);}
    }
  }
  if(!region.size) return;
  // 折れた辺だけを動かすと細い三角形が残るため、隣接する二周まで含める。
  for(let pass=0;pass<2;pass++){
    const extra=new Set();
    for(const i of active) for(let j=0;j<3;j++){
      if(region.has(idx[i+j])) extra.add(idx[i+(j+1)%3]);
    }
    for(const v of extra) region.add(v);
  }
  const links=new Map();
  for(const v of region) if(mask.has(v)) links.set(v,[]);
  for(const i of active) for(let j=0;j<3;j++) links.get(idx[i+j])?.push(idx[i+(j+1)%3]);
  // 面の粗い細枝では、ならしで断面ごとつぶれないよう、動く量を2cmまでにする。面の細かい幹と太枝では制限しない
  const free=new Map([...links].map(([v,ring])=>[v,ring.reduce((l,u)=>l+a.fromArray(pos,3*v).distanceTo(b.fromArray(pos,3*u)),0)/ring.length>.05 ? .02 : 9]));
  const targets=new Map(), origin=new Map([...links.keys()].map(v=>[v,new THREE.Vector3().fromArray(pos,3*v)]));
  for(let pass=0;pass<14;pass++){
    for(const [v,ring] of links){
      a.set(0,0,0);
      for(const u of ring) a.add(b.fromArray(pos,3*u));
      targets.set(v,b.fromArray(pos,3*v).lerp(a.divideScalar(ring.length),.72).sub(origin.get(v)).clampLength(0,free.get(v)).add(origin.get(v)).clone());
    }
    for(const [v,target] of targets) target.toArray(pos,3*v);
  }
}

// 細分割と平滑化で縮んだ枝の輪を、骨格の太さと実測面積から補正する。
// 幹との境界は固定し、中点には両端の変位を補間して段差を作らない。
function restoreCollars(grids,pos,mid,count,blend){
  const delta=new Map(), point=i=>new THREE.Vector3().fromArray(pos,3*i);
  for(const g of grids){
    if(g.root || !g.origin || g.first>=g.last) continue;
    const r=g.rs[g.first];
    if(r<0.012) continue;
    let length=0;
    for(let row=g.first;row<=g.last;row++){
      if(row>g.first) length+=g.pts[row].distanceTo(g.pts[row-1]);
      const fall=1-THREE.MathUtils.smoothstep(length,0,3.8*r);
      if(!fall) break;
      const center=new THREE.Vector3(), area=new THREE.Vector3();
      for(let j=0;j<g.seg;j++){
        const v=point(g.at(row,j));
        center.add(v);
        area.add(v.cross(point(g.at(row,j+1))));
      }
      center.divideScalar(g.seg);
      const measured=Math.sqrt(area.length()/(g.seg*Math.sin(2*Math.PI/g.seg)));
      const desired=Math.max(g.rs[row],g.rs[Math.min(g.last,row+1)])*(1+0.055*fall);
      const gain=THREE.MathUtils.clamp(desired/Math.max(measured,1e-6)-1,0,0.48)*fall;
      // 枝下には襟を残し、上側の股は広げない。
      const axis=g.fork?.axis;
      if(!gain && !axis) continue;
      for(let j=0;j<g.seg;j++){
        const v=g.at(row,j);
        const radial=point(v).sub(center);
        const below=axis?THREE.MathUtils.smoothstep(-radial.dot(axis)/r,0,.8):0;
        delta.set(v,radial.multiplyScalar(gain+.14*below*fall).clampLength(0,0.35*r));
      }
    }
  }
  for(const [key,v] of mid){
    const a=delta.get(Math.floor(key/count)), b=delta.get(key%count);
    if(!a&&!b) continue;
    const d=new THREE.Vector3();
    if(a) d.add(a);
    if(b) d.add(b);
    delta.set(v,d.multiplyScalar(0.5));
  }
  for(const [v,d] of delta){
    point(v).add(d).toArray(pos,3*v);
    blend.add(v);
  }
}
// 主枝の下側へ続く幹の支持面をつくる。幹軸に直交する断面で、
// 分岐の数半径手前から枝の外縁まで、半径の下限を連続的に増やす。
function supportForks(grids,pos,idx,start,blend,upper){
  const trunk=grids[0], smooth=THREE.MathUtils.smoothstep;
  const forks=[];
  for(const g of grids){
    if(g===trunk || g.root || g.parentLimb || g.radius<trunk.rs[0]*0.26) continue;
    const {origin,axis,R}=g.fork;
    const exit=g.pts[g.first].clone().sub(origin);
    const h=exit.dot(axis), side=exit.addScaledVector(axis,-h), d=side.length();
    if(h<=-0.2*R || d<0.25*R) continue;
    const r=Math.min(g.radius,R);
    const dir=side.normalize();
    let far=g.first;
    while(far<g.last && g.pts[far].distanceTo(origin)<5*r) far++;
    const spread=g.pts[far].clone().sub(origin);
    spread.addScaledVector(axis,-axis.dot(spread));
    if(spread.length()>r && spread.dot(dir)>0) dir.lerp(spread.normalize(),.55).normalize();
    forks.push({origin,axis,R,r,h,d,dir});
  }
  const seen=new Uint8Array(pos.length/3);
  const v=new THREE.Vector3(), radial=v.clone(), move=v.clone();
  for(let i=start;i<idx.length;i++){
    const id=idx[i];
    if(seen[id]) continue;
    seen[id]=1;
    v.fromArray(pos,3*id);
    let best=0;
    for(const {origin,axis,R,r,h,d,dir} of forks){
      radial.subVectors(v,origin);
      const y=radial.dot(axis);
      if(y< -4*r || y>h+r) continue;
      radial.addScaledVector(axis,-y);
      const distance=radial.length();
      if(distance<0.45*R || distance>d+2*r) continue;
      radial.divideScalar(distance);
      const alignment=dir.dot(radial);
      if(alignment<=0) continue;
      const offset=Math.max(0,1-alignment)*R*R/(r*r);
      const width=Math.exp(-offset*1.65);
      const rise=smooth(y,-4*r,h+.65*r);
      const envelope=R*0.97+(d+0.92*r-R*0.97)*rise;
      const depth=envelope-distance;
      if(depth<=0) continue;
      // 隆起の両端で変位の勾配をゼロに近づける。
      const lift=(trunk.slim ? 0 : trunk.barkName==='sakura' ? .28 : .53)*r*Math.tanh(depth/(.53*r))*smooth(depth,0,.18*r);
      const delta=lift*(1-upper[id])*width*(1-smooth(y,h-r*.7,h+.5*r))*smooth(y,-4*r,-r);
      if(delta>best){best=delta;move.copy(radial);}
    }
    if(best>0){ v.addScaledVector(move,best).toArray(pos,3*id); blend.add(id); }
  }
  return forks;
}

// 細い枝が何本も同じ所から出る股では、付け根を太さへ戻すときに隣の枝の面とぶつかり、面が折れ込む。
// 折れた辺の周りの頂点だけを、隣の平均へ寄せて開く。折れていない面には触れない。
// ならすのは幹から主枝が出る股の周りだけで、付け根から離れた枝の断面は動かさない。細い枝は断面の角どうしが
// もともと急なので、折れと取り違えると、ならすたびに細って途中で切れる。
function easeFolds(pos,idx,start,blend,grids){
  const trunk=grids[0], links=new Map(), edges=[], n=pos.length/3, open=new Map();
  const zones=[], fixed=new Set();
  for(const g of grids){
    if(g===trunk || g.root || !g.origin) continue;
    if(!g.parentLimb) zones.push([g.pts[g.first],2.5*g.radius+2*g.fork.R]);
    for(let i=g.first;i<=g.last;i++) if(g.pts[i].distanceTo(g.pts[g.first])>(g.parentLimb ? 5 : 6)*g.radius)
      for(let j=0;j<g.seg;j++) fixed.add(g.at(i,j));
  }
  const near=v=>!fixed.has(v) && zones.some(([c,r])=>Math.hypot(pos[3*v]-c.x,pos[3*v+1]-c.y,pos[3*v+2]-c.z)<r);
  for(let i=start;i<idx.length;i+=3){
    const t=[idx[i],idx[i+1],idx[i+2]];
    if(!t.some(near)) continue;
    for(let j=0;j<3;j++){
      const a=t[j], b=t[(j+1)%3], c=t[(j+2)%3];
      let l=links.get(a); if(!l) links.set(a,l=[]);
      l.push(b);
      const key=Math.min(a,b)*n+Math.max(a,b), other=open.get(key);
      if(other===undefined) open.set(key,c); else edges.push([a,b,c,other]);
    }
  }
  const A=new THREE.Vector3(), B=A.clone(), C=A.clone(), N=A.clone();
  const face=(a,b,c,out)=>{ A.fromArray(pos,3*a); B.fromArray(pos,3*b).sub(A); C.fromArray(pos,3*c).sub(A); return out.crossVectors(B,C); };
  const M=A.clone();
  for(let pass=0;pass<40;pass++){
    const soft=new Map();
    for(const [a,b,c,d] of edges){
      face(a,b,c,N); face(b,a,d,M);
      if(N.dot(M)>.12*N.length()*M.length()) continue;
      for(const v of [a,b,c,d]){
        soft.set(v,.6);
        if(pass>4) for(const u of links.get(v)||[]) if(!soft.has(u)) soft.set(u,.3);
      }
    }
    if(!soft.size) break;
    const next=[];
    for(const [v,w] of soft){
      const ring=links.get(v);
      if(!ring || !near(v)) continue;
      const m=[0,0,0];
      for(const u of ring) for(let k=0;k<3;k++) m[k]+=pos[3*u+k]/ring.length;
      next.push(v,...m.map((x,k)=>pos[3*v+k]+(x-pos[3*v+k])*w));
    }
    for(let i=0;i<next.length;i+=4){ for(let k=0;k<3;k++) pos[3*next[i]+k]=next[i+1+k]; blend.add(next[i]); }
  }
}

// 根張りの上から最初の分かれ目まで、幹の太さを全身の釣り合いで整える。枝の付け根・枝襟・荷重の稜は
// 別々に幹を太らせるので、重なると中腹が根元より太い、こぶのある幹に見える。方位ごとに外形を高さで測り、
// 根元の太さを超え、しかも上の枝へ開いていく弧からもはみ出す分だけを、軸へ向けて引っ込める。
function slimStem(grids,pos,idx,start,blend){
  const trunk=grids[0], R=trunk.rs[0], smooth=THREE.MathUtils.smoothstep;
  const limbs=grids.filter(g=>g!==trunk && !g.root && !g.parentLimb && g.origin && g.radius>=.26*R).map(g=>g.origin.y);
  if(!limbs.length) return;
  const fork=Math.min(...limbs), low=2.4*R, high=fork+1.7*R;
  const axis=trunk.pts.filter(q=>q.y>=0 && q.y<=fork+1e-6);
  if(axis.length<2 || fork<low+2*R) return;
  const center=y=>{
    let i=1;
    while(i<axis.length-1 && axis[i].y<y) i++;
    const a=axis[i-1], b=axis[i], t=THREE.MathUtils.clamp((y-a.y)/Math.max(1e-6,b.y-a.y),0,1);
    return [a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t];
  };
  const step=.22*R, rows=Math.ceil((high-low)/step)+1, cols=32, near=2.7*R;
  let grid=new Float64Array(rows*cols);
  const seen=new Set(), list=[];
  for(let i=start;i<idx.length;i++){
    const v=idx[i];
    if(seen.has(v)) continue;
    seen.add(v);
    const y=pos[3*v+1];
    if(y<low-step || y>high+step) continue;
    const [cx,cz]=center(y), x=pos[3*v]-cx, z=pos[3*v+2]-cz, d=Math.hypot(x,z);
    if(d>near || d<1e-6) continue;
    const row=(y-low)/step, col=(Math.atan2(z,x)/(2*Math.PI)+1)*cols;
    list.push([v,row,col,d,x/d,z/d]);
    const a=Math.round(row), b=Math.round(col)%cols;
    if(a>=0 && a<rows) grid[a*cols+b]=Math.max(grid[a*cols+b],d);
  }
  const at=(a,b)=>THREE.MathUtils.clamp(a,0,rows-1)*cols+(b+cols)%cols;
  // 頂点の無い升は周りの値で埋める。
  for(let pass=0;pass<12 && grid.includes(0);pass++) grid=grid.map((r,k)=>{
    if(r) return r;
    const a=Math.floor(k/cols), b=k%cols;
    let sum=0, n=0;
    for(const [u,w] of [[1,0],[-1,0],[0,1],[0,-1]]){ const q=grid[at(a+u,b+w)]; if(q){sum+=q;n++;} }
    return n ? sum/n : 0;
  });
  const blur=(field,passes)=>{
    for(let pass=0;pass<passes;pass++) field=field.map((_,k)=>{
      const a=Math.floor(k/cols), b=k%cols;
      let sum=0;
      for(let u=-1;u<=1;u++) for(let w=-1;w<=1;w++) sum+=field[at(a+u,b+w)]*(2-Math.abs(u))*(2-Math.abs(w));
      return sum/16;
    });
    return field;
  };
  grid=blur(grid,2);
  let base=0;
  for(let a=0;a<4;a++) for(let b=0;b<cols;b++) base+=grid[a*cols+b]/(4*cols);
  let scale=new Float64Array(rows*cols).fill(1), rim=new Float64Array(rows*cols);
  for(let b=0;b<cols;b++){
    // 下側の凸包：根元から枝の出口まで、内へ反った弧だけが残る。
    const hull=[];
    for(let a=0;a<rows;a++){
      const r=grid[a*cols+b];
      while(hull.length>1){
        const [p,q]=hull.slice(-2);
        if((q[1]-p[1])*(a-p[0])>=(r-p[1])*(q[0]-p[0])) hull.pop(); else break;
      }
      hull.push([a,r]);
    }
    for(let a=0,k=1;a<rows;a++){
      while(k<hull.length-1 && hull[k][0]<a) k++;
      const [p,q]=[hull[k-1],hull[k]], arc=p[1]+(q[1]-p[1])*(a-p[0])/(q[0]-p[0]);
      const r=grid[a*cols+b], stem=(.5*base+.5*Math.min(grid[b],base))*Math.exp(-.016*a*step/R);
      scale[a*cols+b]=Math.min(1,Math.max(arc,stem)/r);
      rim[a*cols+b]=Math.min(r,Math.max(arc,stem));
    }
  }
  // 方位ごとの弧だけでは、何本もの枝へ同時に開く老木で、分かれ目の1m下から全周が太っていく。
  // 高さごとの平均の太さが、下の一番細い所を分かれ目の際まで超えないように、全周を同じ割合で詰める。
  let waist=Infinity;
  for(let a=0;a<rows;a++){
    let sum=0;
    for(let b=0;b<cols;b++) sum+=rim[a*cols+b]**2/cols;
    const mean=Math.sqrt(sum);
    waist=Math.min(waist,mean);
    const tight=Math.min(1,waist*(1.015+.1*smooth(low+a*step,fork-.5*R,fork+.8*R))/mean);
    for(let b=0;b<cols;b++){ scale[a*cols+b]*=tight; rim[a*cols+b]*=tight; }
  }
  scale=blur(scale,2); rim=blur(rim,2);
  for(const [v,row,col,d,x,z] of list){
    const a=Math.floor(row), b=Math.floor(col), t=row-a, u=col-b;
    const read=f=>(f[at(a,b)]*(1-u)+f[at(a,b+1)]*u)*(1-t)+(f[at(a+1,b)]*(1-u)+f[at(a+1,b+1)]*u)*t;
    // 付け根の輪が幹の面から小さく突き出る所は、升の平均には出ない。外形より外の分を直に引っ込める。
    const target=d*read(scale), over=Math.max(0,target-1.015*read(rim));
    const shift=(target-.85*over-d)*(1-smooth(d,1.9*R,near))*smooth(row,-1,3)*(1-smooth(row,rows-4,rows-1));
    if(Math.abs(shift)<1e-5) continue;
    pos[3*v]+=x*shift; pos[3*v+2]+=z*shift;
    blend.add(v);
  }
}

// 接ぎ目をまたいで、面の大きさによらず同じ実寸範囲から法線を推定する。
// 対向する枝の裏面を混ぜないように、法線の向きと接平面からの距離で重み付けする。
function fairForkSurface(forks,pos,nor,idx,start,upper){
  if(!forks.length) return;
  const step=Math.max(...forks.map(f=>f.r))*1.65;
  const cellKey=(x,y,z)=>x+16384*y+268435456*z;
  const cells=new Map(), points=[], radii=[], amounts=[];
  const seen=new Uint8Array(pos.length/3);
  for(let i=start;i<idx.length;i++){
    const v=idx[i];
    if(seen[v]) continue;
    seen[v]=1;
    const x=pos[3*v], y=pos[3*v+1], z=pos[3*v+2];
    let amount=0, radius=0;
    for(const f of forks){
      const q=f.origin;
      if(Math.abs(y-q.y)>7*f.r) continue;
      const d=Math.hypot(x-q.x,y-q.y,z-q.z)/f.r;
      if(d>7) continue;
      radius=Math.max(radius,f.r*(1-THREE.MathUtils.smoothstep(d,5,7)));
      amount=Math.max(amount,1-THREE.MathUtils.smoothstep(d,3.2,5.4));
    }
    if(!radius) continue;
    const a=Math.floor(x/step), b=Math.floor(y/step), c=Math.floor(z/step);
    const key=cellKey(a,b,c);
    let cell=cells.get(key);
    if(!cell) cells.set(key,cell={a,b,c,members:[],from:0,to:0});
    cell.members.push(points.length);
    points.push(v); radii.push(radius); amounts.push(amount);
  }
  // 格子ごとに位置と法線（6個ずつ）を続けて並べ、近傍を順に読む。書き込み先とは別の写しなので処理順に依存しない。
  const data=new Float64Array(6*points.length), member=new Int32Array(points.length);
  let n=0;
  for(const cell of cells.values()){
    cell.from=n;
    for(const k of cell.members){
      const v=points[k];
      for(let j=0;j<3;j++){ data[6*n+j]=pos[3*v+j]; data[6*n+3+j]=nor[3*v+j]; }
      member[n++]=k;
    }
    cell.to=n;
  }
  const mean=new THREE.Vector3(), normal=new THREE.Vector3();
  for(const cell of cells.values()){
    const around=[];
    for(let x=cell.a-1;x<=cell.a+1;x++) for(let y=cell.b-1;y<=cell.b+1;y++) for(let z=cell.c-1;z<=cell.c+1;z++){
      const other=cells.get(cellKey(x,y,z));
      if(other) around.push(other);
    }
    for(let i=cell.from;i<cell.to;i++){
      const k=member[i], v=points[k], amount=amounts[k];
      if(!amount) continue;
      const mix=0.98*amount*(1-(upper[v]||0));
      if(!mix){ normal.fromArray(nor,3*v).normalize().toArray(nor,3*v); continue; }
      const px=data[6*i], py=data[6*i+1], pz=data[6*i+2], nx=data[6*i+3], ny=data[6*i+4], nz=data[6*i+5];
      const cutoff=radii[k]*1.64, reach=cutoff*cutoff;
      let mx=0, my=0, mz=0, sum=0;
      for(const other of around){
        // 格子の箱ごと範囲の外なら、中の点を調べない（丸め誤差のぶん少し広く取る）。
        const gx=Math.max(other.a*step-px,px-(other.a+1)*step,0);
        const gy=Math.max(other.b*step-py,py-(other.b+1)*step,0);
        const gz=Math.max(other.c*step-pz,pz-(other.c+1)*step,0);
        if(gx*gx+gy*gy+gz*gz>reach*1.000001) continue;
        for(let q=6*other.from;q<6*other.to;q+=6){
          const x=data[q]-px, y=data[q+1]-py, z=data[q+2]-pz;
          const d=(x*x+y*y+z*z)/reach;
          if(d>=1) continue;
          const ox=data[q+3], oy=data[q+4], oz=data[q+5];
          const cos=ox*nx+oy*ny+oz*nz;
          if(cos<0.15) continue;
          const h=nx*x+ny*y+nz*z, s=1-d, w=s*s*s*cos*Math.exp(-18*h*h/reach);
          mx+=ox*w; my+=oy*w; mz+=oz*w;
          sum+=w;
        }
      }
      if(!(sum>0)) continue;
      mean.set(mx,my,mz).normalize();
      normal.set(nx,ny,nz).lerp(mean,mix).normalize().toArray(nor,3*v);
    }
  }
}

// 分岐の急な折れを隣接面の向きから検出し、局所的に頂点を再配置する。
// 各頂点の隣接点は閉じた面の巻き順から一度ずつ集める。
// 主枝の付け根の下側は、幹から枝の下面へ一続きの浅い弧でつなぐ。
// 押し出しと枝襟の後に残る丸いあごと、その下のくぼみを、枝の太さの範囲でならす。股の上側は動かさない。
function filletForks(pos,idx,start,blend,forks,upper){
  const zones=[], smooth=THREE.MathUtils.smoothstep;
  for(const {origin,axis,R,r,h,dir} of forks) if(axis)
    zones.push({r,c:origin.clone().addScaledVector(axis,h-.9*r).addScaledVector(dir,1.05*R)});
  if(!zones.length) return;
  const slot=new Int32Array(pos.length/3).fill(-1), list=[], weight=[], rings=[];
  for(let i=start;i<idx.length;i++){
    const v=idx[i];
    if(slot[v]!==-1) continue;
    slot[v]=-2;
    let w=0;
    for(const {c,r} of zones){
      const d=Math.hypot(pos[3*v]-c.x,pos[3*v+1]-c.y,pos[3*v+2]-c.z);
      if(d<2.5*r) w=Math.max(w,1-smooth(d,.9*r,2.5*r));
    }
    w*=1-upper[v];
    if(w>.004){ slot[v]=list.length; list.push(v); weight.push(w); rings.push([]); }
  }
  for(let i=start;i<idx.length;i+=3) for(let j=0;j<3;j++){
    const k=slot[idx[i+j]];
    if(k>=0) rings[k].push(idx[i+(j+1)%3]);
  }
  const next=new Float64Array(3*list.length);
  for(let pass=0;pass<45;pass++){
    for(let k=0;k<list.length;k++){
      const v=list[k], ring=rings[k];
      let x=0,y=0,z=0;
      for(const u of ring){ x+=pos[3*u]; y+=pos[3*u+1]; z+=pos[3*u+2]; }
      const w=.5*weight[k], m=ring.length;
      next[3*k]=pos[3*v]+(x/m-pos[3*v])*w;
      next[3*k+1]=pos[3*v+1]+(y/m-pos[3*v+1])*w;
      next[3*k+2]=pos[3*v+2]+(z/m-pos[3*v+2])*w;
    }
    for(let k=0;k<list.length;k++) for(let j=0;j<3;j++) pos[3*list[k]+j]=next[3*k+j];
  }
  for(const v of list) blend.add(v);
}

function unfoldForks(pos,idx,start,blend,forks,upper){
  if(!forks.length) return;
  const nearby=new Set(), seen=new Uint8Array(pos.length/3);
  for(let i=start;i<idx.length;i++){
    const v=idx[i];
    if(seen[v]) continue;
    seen[v]=1;
    for(const {origin:q,r} of forks){
      const y=pos[3*v+1]-q.y;
      if(Math.abs(y)<6*r && Math.hypot(pos[3*v]-q.x,y,pos[3*v+2]-q.z)<6*r){
        nearby.add(v);break;
      }
    }
  }
  const links=new Map(), faces=[];
  for(const v of nearby) links.set(v,[]);
  for(let i=start;i<idx.length;i+=3){
    const a=idx[i], b=idx[i+1], c=idx[i+2];
    if(!nearby.has(a)&&!nearby.has(b)&&!nearby.has(c)) continue;
    links.get(a)?.push(b);links.get(b)?.push(c);links.get(c)?.push(a);
    faces.push({a,b,c,n:new THREE.Vector3()});
  }
  const edges=new Map(), hinges=[], count=pos.length/3;
  for(const {a,b,c,n} of faces){
    for(const [x,y] of [[a,b],[b,c],[c,a]]){
      const opposite=edges.get(y*count+x);
      if(opposite) hinges.push({x,y,n,opposite});
      else edges.set(x*count+y,n);
    }
  }
  const A=new THREE.Vector3(), B=A.clone(), C=A.clone();
  for(let pass=0;pass<12;pass++){
    for(const {a,b,c,n} of faces){
      A.fromArray(pos,3*a); B.fromArray(pos,3*b); C.fromArray(pos,3*c);
      n.crossVectors(B.sub(A),C.sub(A)).normalize();
    }
    const weights=new Map();
    function mark(v,w){
      if(links.has(v) && w>(weights.get(v)||0)) weights.set(v,w);
    }
    for(const {x,y,n,opposite} of hinges){
      const dot=n.dot(opposite);
      if(dot>0.97) continue;
      // 谷折れは浅い段階から緩め、凸側の枝の襟は残す。
      A.fromArray(pos,3*y).sub(B.fromArray(pos,3*x));
      const top=Math.max(upper[x],upper[y]);
      const valley=C.crossVectors(n,opposite).dot(A)<0;
      const limit=(valley ? .97 : .62)*(1-.8*top);
      if(dot>=limit) continue;
      const w=THREE.MathUtils.smoothstep(limit-dot,0,valley ? 0.42 : 0.8);
      mark(x,w);mark(y,w);
    }
    if(!weights.size) break;
    for(const [v,w] of [...weights]) for(const u of links.get(v)) mark(u,w*0.52);
    const targets=[];
    for(const [v,w] of weights){
      const ring=links.get(v);
      A.set(0,0,0);
      for(const u of ring) A.add(B.fromArray(pos,3*u));
      targets.push([v,C.fromArray(pos,3*v).lerp(A.divideScalar(ring.length),0.55*w).clone()]);
    }
    for(const [v,p] of targets){ p.toArray(pos,3*v); blend.add(v); }
  }
}

// 折り返しが残る極小三角形は、両端の共通隣接点が対頂点の2個だけのときに限り
// 短辺を縮約する。離れた表面を近さだけで結合しない。
function cleanForkEdges(pos,idx,start,blend,forks,charts){
  const size=pos.length/3, scale=new Float32Array(size);
  const faces=[];
  for(const v of blend){
    for(const {origin:q,r} of forks){
      const dy=pos[3*v+1]-q.y;
      if(Math.abs(dy)<5*r && Math.hypot(pos[3*v]-q.x,dy,pos[3*v+2]-q.z)<5*r)
        scale[v]=Math.max(scale[v],r);
    }
  }
  const A=new THREE.Vector3(),B=A.clone(),C=A.clone();
  for(let i=start;i<idx.length;i+=3){
    if(scale[idx[i]] || scale[idx[i+1]] || scale[idx[i+2]]) faces.push(i);
  }
  // 面 f の j 番目の辺を 3f+j とし、始点ごとに連結リストでつなぐ。open は、逆向きの辺より先に現れた辺の印。
  const count=faces.length, first=new Int32Array(size), next=new Int32Array(3*count), end=new Int32Array(3*count);
  const apex=new Int32Array(3*count), open=new Uint8Array(3*count), normals=new Float64Array(3*count), tri=[0,0,0];
  const ringOf=v=>{
    const ring=new Set();
    for(let e=first[v];e>=0;e=next[e]) ring.add(end[e]);
    return ring;
  };
  for(let pass=0;pass<18;pass++){
    const candidates=[];
    first.fill(-1);
    for(let f=0;f<count;f++){
      const i=faces[f], a=idx[i], b=idx[i+1], c=idx[i+2];
      if(a===b||b===c||c===a) continue;
      A.fromArray(pos,3*a);B.fromArray(pos,3*b);C.fromArray(pos,3*c);
      const {x:nx,y:ny,z:nz}=B.sub(A).cross(C.sub(A)).normalize();
      normals[3*f]=nx; normals[3*f+1]=ny; normals[3*f+2]=nz;
      tri[0]=a; tri[1]=b; tri[2]=c;
      for(let j=0;j<3;j++){
        const x=tri[j], y=tri[(j+1)%3], z=tri[(j+2)%3], e=3*f+j;
        let twin=first[y];
        while(twin>=0 && !(open[twin] && end[twin]===x)) twin=next[twin];
        end[e]=y; apex[e]=z; open[e]=twin<0 ? 1 : 0;
        next[e]=first[x]; first[x]=e;
        if(twin<0) continue;
        const g=twin-twin%3;
        if(nx*normals[g]+ny*normals[g+1]+nz*normals[g+2]>=0.05) continue;
        const w=apex[twin];
        for(const [u,v] of [[x,y],[x,z],[y,z],[x,w],[y,w]]){
          const length=A.fromArray(pos,3*u).distanceTo(B.fromArray(pos,3*v));
          if(length<0.32*Math.min(scale[u],scale[v])) candidates.push({u,v,length});
        }
      }
    }
    const blocked=new Set(), merged=new Map();
    for(const {u,v} of candidates.sort((a,b)=>a.length-b.length)){
      if(blocked.has(u)||blocked.has(v)) continue;
      const left=ringOf(u), right=ringOf(v);
      let common=0;
      for(const j of left) if(right.has(j)) common++;
      if(common!==2 || left.size+right.size<7) continue;
      merged.set(v,u);
      for(const j of left) blocked.add(j);
      for(const j of right) blocked.add(j);
      A.fromArray(pos,3*u).lerp(B.fromArray(pos,3*v),0.5).toArray(pos,3*u);
    }
    if(!merged.size) break;
    for(const i of faces) for(let j=i;j<i+3;j++) idx[j]=merged.get(idx[j])??idx[j];
  }
  let out=start;
  for(let i=start;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2];
    const chart=charts.get(i);
    if(chart) charts.delete(i);
    if(a!==b&&b!==c&&a!==c){
      if(chart) charts.set(out,chart);
      idx[out++]=a;idx[out++]=b;idx[out++]=c;
    }
  }
  idx.length=out;
}

// CanvasTexture の上下反転に合わせてUVから高さを読む。
const barkHeightCache=new Map();
function barkHeightSampler(name){
  const R=128;
  if(!barkHeightCache.has(name)){
    // 樹種ごとの高さ分布を中心化し、標準偏差をメートル単位で指定する。
    const height=BARK2.meshHeight(name,R);
    const mean=height.reduce((sum,h)=>sum+h,0)/height.length;
    const sigma=Math.sqrt(height.reduce((sum,h)=>sum+(h-mean)**2,0)/height.length);
    // 皮目中心の低振幅な若木を成木と同じ大きさまで正規化しない。
    const amplitude={matsu:.0056,sakuraLegacy:.002,sakuraYoung:.00045,sakuraMid:.00125,sakura:.002,keyaki:.0023,sugi:.0054,momiji:.0016}[name];
    const scale=amplitude/Math.max(1e-6,sigma);
    barkHeightCache.set(name,height.map(h=>THREE.MathUtils.clamp((h-mean)*scale,-3*amplitude,3*amplitude)));
  }
  const height=barkHeightCache.get(name);
  function read(u,v){
    const x=u*R-0.5,y=-v*R-0.5,i=Math.floor(x),j=Math.floor(y);
    const a=i&127,b=(i+1)&127,c=(j&127)*R,d=((j+1)&127)*R;
    return (height[c+a]*(1-x+i)+height[c+b]*(x-i))*(1-y+j)
      +(height[d+a]*(1-x+i)+height[d+b]*(x-i))*(y-j);
  }
  return read;
}

// 接合部の平滑化で断面が密集すると輪状にくびれる。
// 周方向の稜を残し、同じ母線上の頂点だけを軸方向に再配分する。
function fairRingSpacing(grids,pos,mid,count,blend){
  for(const g of grids){
    const trunk=g===grids[0];
    if(trunk ? !g.collar : !g.neck) continue;
    const first=trunk ? g.collar.top : g.first, radius=g.rs[first];
    let last=first, length=0;
    while(last<g.last && length<(trunk?6:2.6)*radius){
      length+=g.pts[last].distanceTo(g.pts[last+1]);
      last++;
    }
    const midpoint=(a,b)=>mid.get(Math.min(a,b)*count+Math.max(a,b));
    for(let j=0;j<g.seg;j++){
      const line=[], between=[];
      for(let i=first;i<=last;i++){
        const a=g.at(i,j), b=g.at(i,j+1);
        if(g.cuts.has(a)||g.cuts.has(g.at(i,j-1))) break;
        line.push(a);
        between.push(midpoint(a,b));
        if(i===last) break;
        const c=g.at(i+1,j);
        line.push(midpoint(a,c));
        between.push(midpoint(b,c));
      }
      smoothLine(line);
      smoothLine(between);
    }
    function smoothLine(line){
      const path=line.filter(v=>v!==undefined);
      if(path.length<5) return;
      const values=path.map(v=>new THREE.Vector3().fromArray(pos,3*v));
      const next=values.map(p=>p.clone());
      const passes=trunk?80:32;
      for(let step=0;step<passes;step++){
        for(let i=1;i<path.length-1;i++){
          const w=THREE.MathUtils.smoothstep(Math.min(i,path.length-1-i),0,5);
          next[i].addVectors(values[i-1],values[i+1]).multiplyScalar(.5).lerp(values[i],1-.82*w);
        }
        for(let i=1;i<path.length-1;i++) values[i].copy(next[i]);
      }
      for(let i=1;i<path.length-1;i++){
        values[i].toArray(pos,3*path[i]);
        blend.add(path[i]);
      }
    }
  }
}

// サクラの老幹の片側が起きた外皮。根・枝と共有しない幹の列だけをたどる。
// 断面の角度は平行移動フレームで補間し、UVの縫い目をまたいでも連続させる。
function cherryPeelField(g,grids){
  const {seed,age}=g.peel, random=rng(seed*163+731), smooth=THREE.MathUtils.smoothstep;
  if(random()<.09) return null;
  const knots=new Map(), count=5+Math.floor(random()*3), phase=random()*Math.PI*2;
  const tracks=Array.from({length:count},(_,k)=>({
    angle:phase+(k+.36*(random()-.5))*Math.PI*2/count,
    begin:.38+.36*random(), end:1.13+.85*random(),
    wave:random()*6.28, drift:(random()-.5)*.52, width:.65+.65*random(),
    lift:.65+.35*random(), side:random()<.5?-1:1
  }));
  const forks=grids.filter(a=>!a.root && a.origin && !a.parentLimb);
  for(let i=g.first;i<=g.last;i++){
    const y=g.pts[i].y,r=g.rs[i];
    if(y<.17 || y>2.25 || r<.12) continue;
    for(let j=0;j<g.seg;j++){
      const v=g.at(i,j), a=j*2*Math.PI/g.seg;
      knots.set(v,[Math.cos(a),Math.sin(a),r,g.barkAges[i]]);
    }
  }
  return {knots,tracks,forks,amount:smooth(age,26,52)*Math.min(1,g.barkStrength)};
}

// 一枚の面の全ての等値線を同時に処理。切断点は元の辺で共有し、
// 既存の面を置換するため裏に元の樹皮や空隙は残らない。
function formCherryPeels(field,pos,nor,idx,start,channels,charts,tint){
  const smooth=THREE.MathUtils.smoothstep, mix=THREE.MathUtils.lerp;
  const samples=new Map(), heights=new Map(), point=new THREE.Vector3();
  const levels=[-.032,-.008,0,.004,.019,.032];
  const end=idx.length, size=pos.length/3, cuts=new Map(), changed=new Set();
  function profile(v,d,w){
    const rise=smooth(d,-.107,0), inner=smooth(d,0,.004)*(1-smooth(d,.019,.032));
    // 外皮の幅約10cmに対し、薄い端面と内皮は数mm〜数cm。
    heights.set(v,w*(.019*rise*(.64+.36*smooth(d,-.018,0))*(1-smooth(d,0,.004))-.004*inner));
    tint[v]=w*inner;
  }
  for(const [v,[x,z,r,age]] of field.knots){
    point.fromArray(pos,3*v);
    const y=point.y,angle=Math.atan2(z,x);
    let best=Infinity, id, delta;
    field.tracks.forEach((t,k)=>{
      const a=angle-t.angle-t.drift*y-.067*Math.sin(5*y+t.wave)-.026*Math.sin(17*y+3*t.wave);
      const dist=Math.atan2(Math.sin(a),Math.cos(a))*r;
      if(Math.abs(dist)<best){best=Math.abs(dist);delta=dist*t.side;id=k;}
    });
    const t=field.tracks[id], f=t.wave+11*y;
    let w=field.amount*smooth(age,18,40)*smooth(r,.135,.25)*
      smooth(y,t.begin,t.begin+.19)*(1-smooth(y,t.end-.23,t.end))*
      t.lift*(.72+.28*Math.sin(f+.7*Math.sin(3*f)));
    if(w) for(const b of field.forks)
      w*=smooth(point.distanceTo(b.origin),b.radius*1.35,b.radius*1.8+.06);
    const width=t.width*(1+.37*Math.sin(f)+.18*Math.sin(3.7*f));
    let d=(delta+.005*Math.sin(51*y+t.wave)+.003*Math.sin(83*y+f))/width;
    // 端点のすぐ近くで切って針状の面を作らない。
    for(const l of levels) if(Math.abs(d-l)<.00165) d=l;
    samples.set(v,{id,d,w});
    if(w && d>-.107 && d<.032) profile(v,d,w);
  }
  const key=(a,b)=>Math.min(a,b)*size+Math.max(a,b);
  function insert(a,b,l){
    const p=samples.get(a),q=samples.get(b), t=(l-p.d)/(q.d-p.d);
    const v=pos.length/3;
    woodMidpoint(a,b,pos,nor,channels,t);
    point.fromArray(nor,3*a).lerp(new THREE.Vector3().fromArray(nor,3*b),t).normalize().toArray(nor,3*v);
    profile(v,l,mix(p.w,q.w,t));
    return {v,t,l};
  }
  for(let i=start;i<end;i+=3) for(let j=0;j<3;j++){
    const a=idx[i+j], b=idx[i+(j+1)%3], p=samples.get(a),q=samples.get(b);
    if(!p || !q || p.id!==q.id || !(p.w||q.w) || p.d>=q.d) continue;
    const list=levels.filter(l=>l>p.d && l<q.d);
    if(list.length) cuts.set(key(a,b),{a,b,list:list.map(l=>insert(a,b,l))});
  }
  // 各辺の切断点を元の面のUVで評価。UVの継ぎ目でも形状の頂点番号は共通。
  const active=[];
  for(let i=start;i<end;i+=3){
    if(!samples.has(idx[i])&&!samples.has(idx[i+1])&&!samples.has(idx[i+2])) continue;
    const ids=idx.slice(i,i+3), chart=charts.get(i);
    const chain=[], sides=new Map(), coords=new Map(), lines=new Map();
    for(let j=0;j<3;j++){
      const a=ids[j],b=ids[(j+1)%3], edge=cuts.get(key(a,b));
      chain.push(a); sides.set(a,(1<<j)|(1<<((j+2)%3)));
      if(chart) coords.set(a,chart.slice(2*j,2*j+2));
      if(!edge) continue;
      for(const c of edge.a===a ? edge.list : edge.list.slice().reverse()){
        chain.push(c.v); sides.set(c.v,1<<j);
        if(chart){
          const t=edge.a===a?c.t:1-c.t;
          coords.set(c.v,[0,1].map(k=>mix(chart[2*j+k],chart[2*((j+1)%3)+k],t)));
        }
        if(!lines.has(c.l)) lines.set(c.l,[]);
        lines.get(c.l).push(c.v);
      }
    }
    if(!lines.size){
      if(ids.some(v=>heights.has(v))) active.push(i);
      continue;
    }
    let dest=i;
    function face(a,b,c){
      if(dest===i){idx[i]=a;idx[i+1]=b;idx[i+2]=c;}
      else idx.push(a,b,c);
      if(chart) charts.set(dest,[...coords.get(a),...coords.get(b),...coords.get(c)]);
      active.push(dest);
      dest=idx.length;
    }
    // 凸な三角形を等値線で帯状に分ける。境界では反対側の頂点へ扇状に接続。
    const polys=[chain];
    for(const [l,ends] of lines){
      if(ends.length===1){
        const other=ids.find((a,j)=>cuts.get(key(ids[(j+1)%3],ids[(j+2)%3]))?.list.some(c=>c.l===l));
        ends.push(other);
      }
      const k=polys.findIndex(p=>p.includes(ends[0])&&p.includes(ends[1]));
      if(k<0) continue;
      const p=polys[k],a=p.indexOf(ends[0]),b=p.indexOf(ends[1]),lo=Math.min(a,b),hi=Math.max(a,b);
      if(hi-lo<2 || hi-lo===p.length-1) continue;
      polys.splice(k,1,p.slice(lo,hi+1),p.slice(hi).concat(p.slice(0,lo+1)));
    }
    for(const p of polys){
      while(p.length>3){
        let corner=0,area=-1;
        for(let j=0;j<p.length;j++){
          // 残りが元の同一辺上だけになる耳を除く。
          let common=7;
          for(let k=0;k<p.length;k++) if(k!==(j+1)%p.length) common&=sides.get(p[k]);
          if(common) continue;
          const a=new THREE.Vector3().fromArray(pos,3*p[j]), b=new THREE.Vector3().fromArray(pos,3*p[(j+1)%p.length]);
          const s=b.sub(a).cross(point.fromArray(pos,3*p[(j+2)%p.length]).sub(a)).lengthSq();
          if(s>area){corner=j;area=s;}
        }
        face(p[corner],p[(corner+1)%p.length],p[(corner+2)%p.length]);
        p.splice((corner+1)%p.length,1);
      }
      face(...p);
    }
  }
  guardBarkFaces(pos,nor,idx,active,heights);
  for(const [v,h] of heights){
    if(!h && v<size) continue;
    for(let j=0;j<3;j++) pos[3*v+j]+=nor[3*v+j]*h;
    changed.add(v);
  }
  const a=new THREE.Vector3(),b=a.clone(),c=a.clone();
  for(const v of changed) nor.fill(0,3*v,3*v+3);
  for(const i of active){
    a.fromArray(pos,3*idx[i]); b.fromArray(pos,3*idx[i+1]); c.fromArray(pos,3*idx[i+2]);
    b.sub(a).cross(c.sub(a));
    // 広い幹面に薄い縁の法線が吸収されないよう面積の平方根で重み付け。
    b.multiplyScalar(1/Math.sqrt(b.length()||1));
    for(let j=0;j<3;j++) if(changed.has(idx[i+j]))
      a.fromArray(nor,3*idx[i+j]).add(b).toArray(nor,3*idx[i+j]);
  }
  for(const v of changed) a.fromArray(nor,3*v).normalize().toArray(nor,3*v);
  return {added:(idx.length-end)/3,vertices:pos.length/3-size};
}
