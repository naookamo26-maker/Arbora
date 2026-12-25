const fs=require('node:fs'), assert=require('node:assert/strict'), THREE=require('three');
const dir=require('node:path').join(__dirname,'../src/js/');
const code=fs.readdirSync(dir).filter(f=>/^0[1-6]|^110-/.test(f)).sort().map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const {speciesLeafGeo,sprigLod,SPECIES,P,speciesDefaults,derive,generate,leafMatrices,mainLimbs,limbBlank}=new Function('THREE',code+'\nreturn {speciesLeafGeo,sprigLod,SPECIES,P,speciesDefaults,derive,generate,leafMatrices,mainLimbs,limbBlank}')(THREE);
const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
const areaOf=(p,uv,part)=>{let s=0;for(let i=0;i<p.count;i+=3){if(part&&!part(uv.getX(i)))continue;a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1).sub(a);c.fromBufferAttribute(p,i+2).sub(a);s+=b.cross(c).length()/2;}return s;};
for(const [species,blossom] of [['サクラ',true],['サクラ',false],['ケヤキ',false],['マツ',false],['スギ',false],['モミジ',false]]){
  const geom=speciesLeafGeo({species,blossom}),{lods}=geom.userData,name=species+(blossom?'（花）':'');
  assert.equal(lods.length,5);
  const tris=[],areas=[];
  lods.forEach((l,L)=>{
    const g=sprigLod(geom,L),p=g.attributes.position,n=g.attributes.normal,uv=g.attributes.uv;
    assert.equal(p.count,l.count);assert.equal(p.count,n.count);assert.equal(p.count,uv.count);
    assert.ok(p.array.every(Number.isFinite));assert.ok(uv.array.every(x=>Number.isFinite(x)&&x>=0&&x<=1),name+' UV');
    for(let i=0;i<n.count;i++)assert.ok(Math.abs(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))-1)<1e-5);
    for(let i=0;i<p.count;i+=3){a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1).sub(a);c.fromBufferAttribute(p,i+2).sub(a);assert.ok(b.cross(c).lengthSq()>1e-13,name+' degenerate triangle');}
    tris.push(p.count/3);areas.push(areaOf(p,uv));
  });
  // 段が進むほど軽く、面積（樹冠の濃さ）は変わらない
  for(let L=1;L<5;L++){assert.ok(tris[L]<tris[L-1]*.8,name+' の段 '+L);assert.ok(areas[L]>areas[1]*.65&&areas[L]<areas[1]*1.35,name+' の面積 '+areas);}
  console.log(name,'三角形',tris.join('/'),'面積',areas.map(x=>x.toFixed(2)).join('/'));
}
// 実寸：花は直径3.5〜4.8cm。花弁1枚の中心から先までは花の半径
{
  const g=sprigLod(speciesLeafGeo({species:'サクラ',blossom:true}),0),p=g.attributes.position,uv=g.attributes.uv;
  let max=0,petals=0;const petal=x=>x>1/3&&x<2/3;
  // 花弁1枚は三角形12枚が続く。根元（画像の下端）から一番遠い頂点までを測る
  for(let i=0;i<p.count;){
    if(!petal(uv.getX(i))){i+=3;continue;}
    const ids=Array.from({length:36},(_,k)=>i+k);
    assert.ok(ids.every(k=>petal(uv.getX(k))),'花弁1枚の三角形は12枚');
    a.fromBufferAttribute(p,ids.reduce((m,k)=>uv.getY(k)<uv.getY(m)?k:m));
    for(const k of ids)max=Math.max(max,a.distanceTo(b.fromBufferAttribute(p,k)));
    petals++;i+=36;
  }
  assert.equal(petals%5,0);
  assert.ok(max*.1*2>.035&&max*.1*2<.048,'花の直径 '+max*.2);
  console.log('花の最大直径',(max*20).toFixed(1)+'cm');
}
// 実寸：葉身・針葉の長さ
for(const [k,lo,hi] of [['ケヤキ',.03,.07],['サクラ',.06,.11],['マツ',.07,.12],['モミジ',.045,.075]]) assert.ok(SPECIES[k].leafSize>=lo&&SPECIES[k].leafSize<=hi,k+'の葉の実寸');
const jpg=fs.readFileSync(require('node:path').join(__dirname,'../assets/surface/cherry-blossom.jpg'));
assert.equal(jpg.readUInt16BE(0),0xffd8);
let dimensions;
for(let i=2;i+8<jpg.length;){
  assert.equal(jpg[i],0xff);
  const marker=jpg[i+1], size=jpg.readUInt16BE(i+2);
  if(marker===0xc0 || marker===0xc2){
    dimensions=[jpg.readUInt16BE(i+7),jpg.readUInt16BE(i+5),jpg[i+9]];
    break;
  }
  if(marker===0xda || size<2)break;
  i+=2+size;
}
assert.deepEqual(dimensions,[768,256,3],'expected a 768x256 opaque RGB atlas');
console.log('花のアトラス 768x256、アルファなし OK');
// 枝先：枝は最後の節の先へ細く伸びる（050）。その端まで花の小枝が届き、裸の枝先が針のように出ない。枝を曲げた木も調べる
Object.assign(P,{species:'サクラ'},speciesDefaults('サクラ'),{seed:7784,age:50});
const bare=()=>{
  const p=derive(P),t=generate(p),cell=.5,cells=new Map(),key=(x,y,z)=>[x,y,z].map(v=>Math.floor(v/cell)).join();
  // 花の小枝は、付け根から先まで座標の 2.5（110 の cherryBlossoms）
  for(const {elements:e} of leafMatrices(t,p)) for(let k=0;k<=5;k++){
    const at=[12,13,14].map(i=>e[i]+e[i-8]*k/2), id=key(...at);
    if(!cells.has(id)) cells.set(id,[]); cells.get(id).push(at);
  }
  let far=0;
  for(let i=1;i<t.n;i++){
    if(t.kids[i].length || t.broken?.has(i) || t.deadWood?.has(i)) continue;
    const q=t.par[i], from=[t.px[q],t.py[q],t.pz[q]], node=[t.px[i],t.py[i],t.pz[i]], l=Math.hypot(...node.map((v,k)=>v-from[k]));
    const end=node.map((v,k)=>v+(v-from[k])/l*p.seg*.35);
    let d=Infinity;
    for(let x=-1;x<2;x++) for(let y=-1;y<2;y++) for(let z=-1;z<2;z++) for(const at of cells.get(key(end[0]+x*cell,end[1]+y*cell,end[2]+z*cell))||[]) d=Math.min(d,Math.hypot(...at.map((v,k)=>v-end[k])));
    far=Math.max(far,d);
  }
  return [far,t];
};
const [still,tree]=bare(), limb=mainLimbs(tree.shapeBase).sort((x,y)=>y.length-x.length)[0], edit=limbBlank(P.seed,limb.id);
edit.points.forEach((q,k)=>{ q.move=[0,-.25*(k+1),.2*(k+1)]; });
P.limbEdits=[edit];
const [bent]=bare();
console.log('枝先から花の小枝まで',(still*100).toFixed(1)+'cm、曲げた木',(bent*100).toFixed(1)+'cm');
assert.ok(still<.15 && bent<.15,'枝先が花の外へ出ている');
