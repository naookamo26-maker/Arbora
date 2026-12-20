// npm ci 後に node tools/check-wood.cjs。描画なしで実際の生成コードを検査する。
const fs = require('node:fs');
const assert = require('node:assert/strict');
const read = name => fs.readFileSync(__dirname + '/../src/js/' + name, 'utf8');
const code = fs.readdirSync(__dirname + '/../src/js').sort()
  .filter(name => /^0([1-5]|85-wind)/.test(name)).map(read).join('\n');
const bark = read('086-bark-pattern.js');
const {rootSurface,growRoots,BARK2,BARK2_OF,P,SPECIES,speciesDefaults,derive,generate,windRigOf,buildBranches} =
  new Function('THREE',code+'\n'+bark+'\nreturn {rootSurface,growRoots,BARK2,BARK2_OF,P,SPECIES,speciesDefaults,derive,generate,windRigOf,buildBranches}')(require('three'));
const woodRenderUV=new Function('THREE',read('085-bark-joint.js')+'\nreturn woodRenderUV')(require('three'));
const cases=Object.keys(SPECIES).map(species=>({species,age:25}));
cases.push(...[12,17,42].map(seed=>({species:'ケヤキ',age:36,seed,rootExpose:0.54})),
  {species:'ケヤキ',age:25,seed:12,growthRelief:0},
  {species:'ケヤキ',age:28,seed:17,growthRelief:1.6,rootSurface:'rock'});
cases.push(...Object.keys(SPECIES).map(species=>({species,age:species==='マツ'?60:36,breakage:true})));
cases.push({species:'サクラ',age:50},{species:'マツ',age:60});
cases.push(...[12,17].map(seed=>({species:'マツ',age:60,seed,breakage:true})));
for(const species of ['サクラ','マツ']) for(const knobby of [0,6])
  cases.push({species,age:60,seed:7,knobby,breakage:true});
cases.push({species:'サクラ',age:50,breakage:true});
cases.push({species:"マツ",age:60,seed:4990,breakage:true,
  trunkCurveRest:[[0,0,0],[0,2,0],[0,5,0],[0,10,0]],
  trunkCurve:[[0,0,0],[5,0.1,-3],[0,5,0],[0,10,0]]});
// --uv-matrix は全樹種の標準樹齢で標準シードと共通の2シードを比較する。
const matrix=process.argv.includes('--uv-matrix');
const samples=matrix ? Object.keys(SPECIES).flatMap(species=>
  [speciesDefaults(species).seed,17,42].map(seed=>({species,seed,breakage:true}))) : cases;
const forks=process.argv.includes('--forks');
if(forks) samples.splice(0,samples.length,...Object.keys(SPECIES).map(species=>({
  species,age:speciesDefaults(species).age,breakage:true
})));
if(process.argv.includes('--profile')){
  const line=[[0,0,0],[0,2,0],[0,5,0],[0,10,0]];
  samples.splice(0,samples.length,...Object.keys(SPECIES).map(species=>({
    species,age:25,trunkCurveRest:line,trunkCurve:line,
    trunkProfile:[[0,0],[60,90],[-30,-90],[0,0]]
  })));
}
if(process.argv.includes('--roots')){
  samples.splice(0,samples.length,...Object.keys(SPECIES).map(species=>({
    species,age:25,rootEdits:[{seed:speciesDefaults(species).seed,slot:0,angle:-16,length:150,lift:65,thickness:120,bend:-10,burial:2.7}]
  })));
}
// 若木にはまだ主枝・成長隆起がないため、成木の条件とは分けて確認する。
const young=process.argv.includes('--young');
if(young) samples.splice(0,samples.length,...Object.keys(SPECIES).flatMap(species=>
  [1,5,10].map(age=>({species,age}))));
for (const options of samples) {
  const {species}=options;
  const p=derive({...P,...speciesDefaults(species),breakage:false,...options});
  const tree=generate(p);
  if(young){
    tree.rig=windRigOf(tree);
    const g=buildBranches(tree,p);
    assert.ok(g.attributes.position.array.every(Number.isFinite));
    assert.ok(g.attributes.normal.array.every(Number.isFinite));
    assert.ok(g.index.array.every(i=>i<g.attributes.position.count));
    console.log(species,p.age,g.index.count/3);
    continue;
  }
  if(options.breakage){
    if(options.seed==null) assert.ok(tree.broken.size>0,species);
    for(const [i,event] of tree.broken){
      assert.ok(event.year<=p.age);
      assert.equal(tree.kids[i].length,0);
    }
  }else assert.equal(tree.broken.size,0);
  tree.rig=windRigOf(tree);
  const g=buildBranches(tree,p), count=g.attributes.position.count;
  if(species==='サクラ' || species==='マツ'){
    for(const a of tree.scars){
      assert.ok(a.node>=0 && a.node<tree.n && a.year<=p.age && a.life>=4);
    }
    if(!p.knobby) assert.equal(g.userData.scarCount,undefined);
    if(p.breakage && options.seed==null && p.age>=50){
      const snags=[...tree.broken].filter(([,w])=>w.snag);
      assert.ok(snags.length>0 && snags.length<=2);
      assert.equal(g.userData.snagViews.length,snags.length);
      for(const [j] of snags){
        const i=tree.par[j];
        const length=Math.hypot(...[tree.px,tree.py,tree.pz].map(coord=>coord[j]-coord[i]));
        assert.ok(length>tree.rad[i] && length<3*tree.rad[i]);
      }
      assert.ok(g.userData.scarCount>0 && g.userData.scarCount<=12);
      console.log(species,'落枝痕',g.userData.scarCount);
    }
  }
  assert.equal(!!tree.growth,species==='ケヤキ' && p.growthRelief>0);
  assert.equal(g.index.count%3,0);
  assert.ok(g.index.array.every(i=>i<count));
  assert.equal(new Set(g.index.array).size,count);
  for (const a of Object.values(g.attributes)) {
    assert.equal(a.count,count);
    assert.ok(a.array.every(Number.isFinite));
  }
  if(forks || (species==='マツ' && p.knobby>0)){
    const weights=g.attributes.skinWeight;
    for(let i=0;i<count;i++){
      const total=weights.getX(i)+weights.getY(i)+weights.getZ(i)+weights.getW(i);
      assert.ok(Math.abs(total-1)<1e-5,'樹皮の風揺れウェイト');
    }
  }
  if(p.rootSurface==='ground' && p.age>=45 && !options.rootEdits && tree.mainRoots?.length>=4){
    const range=values=>Math.max(...values)-Math.min(...values);
    const main=tree.mainRoots, S=rootSurface(p);
    assert.ok(range(main.map(r=>r.flare.width))>.2,'主根の横幅');
    assert.ok(range(main.map(r=>r.flare.height))>1,'根から幹へ続く稜の高さ');
    const visible=main.map(r=>Math.max(...r.pts.map((v,i)=>
      S.f(v.x,v.y,v.z)+.8*r.rs[i]>0 ? Math.hypot(v.x,v.z) : 0)));
    assert.ok(range(visible)>tree.rad[0]*.5,'主根が土へ入る位置');
  }
  if(options.rootEdits){
    const other=generate(p);
    other.rig=windRigOf(other);
    buildBranches(other,{...p,rootEdits:[{...p.rootEdits[0],seed:9999}]});
    const first=tree.mainRoots[0], ref=other.mainRoots[0];
    assert.equal(first.pts.length,ref.pts.length);
    assert.ok(first.pts.some((v,i)=>v.distanceTo(ref.pts[i])>.01));
    for(let i=1;i<tree.mainRoots.length;i++)
      assert.deepEqual(tree.mainRoots[i].pts,other.mainRoots[i].pts);
  }
  const {roots,branches}=g.userData.junctions;
  if(p.rootSurface==="ground" && p.age>=45) assert.equal(g.userData.junctions.extruded,tree.mainRoots.length);
  assert.ok(roots>0 && branches>0);
  assert.equal(roots,tree.rootInfo.n);
  if(forks){
    const {extrudedBranches,bifurcations}=g.userData.junctions;
    const target=species==='サクラ'||species==='マツ';
    assert.equal(extrudedBranches>0,target);
    assert.equal(bifurcations>0,target);
    assert.ok(bifurcations<=extrudedBranches && extrudedBranches<=branches);
    console.log(species,'押し出した主枝',extrudedBranches,'うち二股',bifurcations);
  }
  checkCore(g);
  const keyaki=species==='ケヤキ' && options.age===36 && options.seed===12;
  if(keyaki ||
     (species==='サクラ' && p.seed===7784 && options.age===50 && options.breakage)){
    checkForkArea(tree);
    checkFirstFork(g,tree);
  }
  if(forks || matrix || (options.seed==null && (options.age===25 || options.age>=50))) checkWoodUV(g,p,tree);
  console.log(species, '根', roots, '主枝', branches);
}

function checkCore(g){
  const index=g.index.array.subarray(g.userData.junctions.start);
  const vertices=g.attributes.position, n=vertices.count;
  const edges=new Map(), parent=new Map();
  function find(v){
    if(!parent.has(v)) parent.set(v,v);
    while(parent.get(v)!==v){parent.set(v,parent.get(parent.get(v))); v=parent.get(v);}
    return v;
  }
  function edge(a,b){
    const key=Math.min(a,b)*n+Math.max(a,b);
    const sign=a<b?1:-1;
    if(edges.has(key)){
      assert.equal(edges.get(key),-sign,'辺の重複または面の向きの不一致');
      edges.set(key,0);
    }else edges.set(key,sign);
    parent.set(find(a),find(b));
  }
  const THREE=require('three'), A=new THREE.Vector3(), B=A.clone(), C=A.clone();
  let flat=0;
  for(let i=0;i<index.length;i+=3){
    const a=index[i],b=index[i+1],c=index[i+2];
    edge(a,b); edge(b,c); edge(c,a);
    A.fromBufferAttribute(vertices,a);
    B.fromBufferAttribute(vertices,b);
    C.fromBufferAttribute(vertices,c);
    if(B.sub(A).cross(C.sub(A)).lengthSq()===0) flat++;
  }
  assert.equal(new Set([...parent.keys()].map(find)).size,1);
  for(const balance of edges.values()) assert.equal(balance,0,'開いた辺');
  assert.equal(parent.size-edges.size+index.length/3,2);
  assert.equal(flat,0,'面積ゼロの三角形');
}

// ケヤキとサクラの主幹の分岐を検査。細枝と根元は含めない。
function checkForkArea(tree){
  let forks=0;
  for(let node=0;node>=0 && tree.py[node]<4.5;node=tree.cont[node]){
    if(tree.kids[node].length<2) continue;
    const area=tree.kids[node].reduce((sum,j)=>sum+tree.rad[j]**2,0);
    assert.ok(area/tree.rad[node]**2<1.4,'主枝の断面積が過大');
    forks++;
  }
  assert.ok(forks>=2);
}

// 元の検査範囲に加え、傾いた主幹に沿った同じ幅の領域も検査する。
function trunkRegion(tree,low,high,radius){
  const nodes=[];
  for(let i=0;i>=0;i=tree.cont[i]) nodes.push(i);
  return point=>{
    if(point.y<=low || point.y>=high) return false;
    if(Math.hypot(point.x,point.z)<radius) return true;
    return nodes.some((i,k)=>{
      if(!k) return false;
      const q=nodes[k-1], t=(point.y-tree.py[q])/(tree.py[i]-tree.py[q]);
      if(!(t>=0 && t<=1)) return false;
      const at=a=>a[q]+t*(a[i]-a[q]);
      return Math.hypot(point.x-at(tree.px),point.z-at(tree.pz))<radius;
    });
  };
}

function checkFirstFork(g,tree){
  const inside=trunkRegion(tree,3.35,4.95,.9);
  const THREE=require('three');
  const v=g.attributes.position, indices=g.index.array;
  const A=new THREE.Vector3(), B=A.clone(), C=A.clone(), center=A.clone();
  const edges=new Map();
  let sharp=0, reversed=0, faces=0;

  for(let i=g.userData.junctions.start;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2];
    A.fromBufferAttribute(v,a);B.fromBufferAttribute(v,b);C.fromBufferAttribute(v,c);
    center.copy(A).add(B).add(C).divideScalar(3);
    if(!inside(center)) continue;
    faces++;
    const n=B.sub(A).cross(C.sub(A)).normalize().clone();
    for(const [x,y] of [[a,b],[b,c],[c,a]]){
      const other=edges.get(y*v.count+x);
      if(!other) edges.set(x*v.count+y,n);
      else {
        const dot=n.dot(other);
        if(dot<=0) sharp++;
        if(dot<=Math.cos(5*Math.PI/6)) reversed++;
      }
    }
  }
  console.log({faces,sharp,reversed});
  assert.ok(faces>1000 && sharp<=5 && reversed===0,'分岐の折れ込み');
}

// 描画用の切れ目を元の番号へ戻すと、FBXに渡す全三角形が一致すること。
function checkWoodUV(g,p,tree){
  const original=g.index.array.slice(), count=g.attributes.position.count;
  woodRenderUV(g);
  const {start,seamSources}=g.userData.junctions;
  const {uv,position}=g.attributes;
  assert.ok(seamSources.length && uv.array.every(Number.isFinite));
  assert.equal(position.count,count+seamSources.length);
  const ix=g.index.array;
  for(let i=0;i<ix.length;i++){
    const v=ix[i];
    assert.equal(original[i],v<count?v:seamSources[v-count]);
  }
  for(let i=start;i<ix.length;i+=3){
    const a=ix[i],b=ix[i+1],c=ix[i+2];
    const x=uv.getX(b)-uv.getX(a),y=uv.getY(b)-uv.getY(a);
    const z=uv.getX(c)-uv.getX(a),w=uv.getY(c)-uv.getY(a);
    assert.ok(x*w-y*z>0,'接合部のUVが退化または反転');
  }
  checkDensity(position,uv,ix,start,p);
  if(p.species==='サクラ' && p.seed===7784 && p.age===50 && p.breakage) checkBaseUV(position,uv,ix,start,p);
  if(p.species==='サクラ' && p.age===50 && p.seed===7784 && p.breakage)
    checkCherryStretch(position,uv,ix,start,tree);
}

// 7784 の最初の股。三角形上のUV変換の特異値比が3を超える面積を測る。
function checkCherryStretch(pos,uv,ix,start,tree){
  const V=require('three').Vector3,A=new V(),B=new V(),C=new V(),N=new V();
  const inside=trunkRegion(tree,1.65,3.12,1.1);
  let area=0, stretched=0;
  for(let i=start;i<ix.length;i+=3){
    const a=ix[i],b=ix[i+1],c=ix[i+2];
    A.fromBufferAttribute(pos,a);
    if(!inside(A)) continue;
    B.fromBufferAttribute(pos,b).sub(A); C.fromBufferAttribute(pos,c).sub(A);
    const size=N.crossVectors(B,C).length();
    const x=uv.getX(b)-uv.getX(a),y=uv.getY(b)-uv.getY(a);
    const z=uv.getX(c)-uv.getX(a),w=uv.getY(c)-uv.getY(a);
    const trace=(x*x+y*y)*C.lengthSq()+(z*z+w*w)*B.lengthSq()-2*(x*z+y*w)*B.dot(C);
    if(trace>(3+1/3)*size*Math.abs(x*w-y*z)) stretched+=size;
    area+=size;
  }
  console.log('サクラ7784 分岐のUV伸長面積率',stretched/area);
  assert.ok(stretched/area<0.02);
}

// 地上の一体メッシュ。UV面積と実面積の比の平方根を線密度とする。
function checkDensity(pos,uv,ix,start,p){
  const V=require('three').Vector3,A=new V(),B=new V(),C=new V();
  const tile=BARK2.tile(BARK2_OF[p.species]);
  let area=0,good=0,stretched=0;
  for(let i=start;i<ix.length;i+=3){
    const a=ix[i],b=ix[i+1],c=ix[i+2];
    A.fromBufferAttribute(pos,a);
    if(A.y<=0.4) continue;
    B.fromBufferAttribute(pos,b).sub(A); C.fromBufferAttribute(pos,c).sub(A);
    const size=new V().crossVectors(B,C).length();
    const x=uv.getX(b)-uv.getX(a),y=uv.getY(b)-uv.getY(a);
    const z=uv.getX(c)-uv.getX(a),w=uv.getY(c)-uv.getY(a);
    const det=Math.abs(x*w-y*z);
    const density=tile*Math.sqrt(det/size);
    const trace=(x*x+y*y)*C.lengthSq()+(z*z+w*w)*B.lengthSq()-2*(x*z+y*w)*B.dot(C);
    if(trace>(3+1/3)*size*det) stretched+=size;
    if(density>=0.8 && density<=1.25) good+=size;
    area+=size;
  }
  console.log(p.species,p.seed,'基準密度内の面積率',good/area);
  if(forks){
    console.log(p.species,'UV伸長面積率',stretched/area);
    assert.ok(good/area>.90,p.species+' 基準テクセル密度内の面積率が90%以下');
    assert.ok(stretched/area<.03,p.species+' UV伸長比3超の面積率が3%以上');
  }
  if(matrix) assert.ok(good/area>0.80,p.species+' '+p.seed);
  if(p.species==='サクラ' && p.age===50 && p.seed===7784 && p.breakage)
    assert.ok(good/area>0.90);
}

// 横へ分かれた側根の上面が親根の外へ出た後、土へ戻ることを確認。
for(const species of ['サクラ','マツ']){
  const p=derive({...P,...speciesDefaults(species),species});
  const t={rad:[species==='マツ' ? .465 : .339]};
  const roots=growRoots(t,p), S=rootSurface(p);
  const visible=roots.filter(r=>r.surfaceFork && r.pts.some((v,i)=>
    S.f(v.x,v.y,v.z)+.8*r.rs[i]>0 && v.distanceTo(r.pts[0])>2*r.rs[0]));
  assert.ok(visible.length>=2,species+'の地表の側根');
  for(const r of visible) assert.ok(S.f(...r.pts.at(-1).toArray())+r.rs.at(-1)<0);
}

// 地際の密度、下幹の上向きV、三角形の粗密を実面積で確認。
function checkBaseUV(pos,uv,ix,start,p){
  const tile=BARK2.tile(BARK2_OF[p.species]);
  const V=require('three').Vector3,A=new V(),B=new V(),C=new V(),N=new V();
  let total=0,good=0,trunk=0,down=0;
  const stem=[],roots=[];
  for(let i=start;i<ix.length;i+=3){
    const a=ix[i],b=ix[i+1],c=ix[i+2];
    A.fromBufferAttribute(pos,a);
    if(A.y<0 || A.y>1.6 || Math.hypot(A.x,A.z)>1.35) continue;
    B.fromBufferAttribute(pos,b).sub(A);C.fromBufferAttribute(pos,c).sub(A);
    const area=N.crossVectors(B,C).length();
    const x=uv.getX(b)-uv.getX(a),z=uv.getX(c)-uv.getX(a);
    if(A.y>.4){
      stem.push(area);trunk+=area;
      if(x*C.y-z*B.y<0)down+=area;
    }else{
      const det=x*(uv.getY(c)-uv.getY(a))-z*(uv.getY(b)-uv.getY(a));
      const density=tile*Math.sqrt(det/area);
      total+=area;
      if(density>=.8 && density<=1.25)good+=area;
      if(Math.hypot(A.x,A.z)>.55)roots.push(area);
    }
  }
  const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
  const ratio=median(stem)/median(roots);
  console.log('サクラ地際の面積中央値比・基準密度内面積率・下幹の下向きV面積率',ratio,good/total,down/trunk);
  assert.ok(ratio>.65 && ratio<1.5,'下幹と根のメッシュ粗密');
  assert.ok(good/total>.9,'地際のテクセル密度');
  assert.ok(down/trunk<.01,'下幹のUV上方向');
}
