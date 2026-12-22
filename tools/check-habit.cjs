const THREE=require('three'), fs=require('node:fs'), assert=require('node:assert/strict');
const dir=__dirname+'/../src/js/';
const read=f=>fs.readFileSync(dir+f,'utf8');
const src=fs.readdirSync(dir).sort().filter(f=>/^0[1-6]/.test(f)).map(read).join('\n');
const shapes=read('110-leaf-shapes.js').split('const LEAFTEX')[0];
const {supportLongBranches,spreadCherryArms,roundGrowthTurns,newTree,shortenPineSnags,simBroadleaf,viewAt,generate,derive,P,leafMatrices,speciesDefaults,pineShootGeo,speciesLeafGeo,SPECIES}=new Function('THREE',src+'\nconst MAT={custom:{}};\n'+shapes+'\nreturn {supportLongBranches,spreadCherryArms,roundGrowthTurns,newTree,shortenPineSnags,simBroadleaf,viewAt,generate,derive,P,leafMatrices,speciesDefaults,pineShootGeo,speciesLeafGeo,SPECIES}')(require('three'));
// 二葉の基部を共有し、先端は分かれる。
const needles=pineShootGeo().attributes.position;
for(let i=0;i<660;i+=6){
  assert.equal(needles.getY(i),needles.getY(i+3));
  assert.ok(Math.hypot(needles.getX(i+2)-needles.getX(i+5),needles.getZ(i+2)-needles.getZ(i+5))>0);
}
for(const species of ['サクラ','マツ']){
  const defaults=speciesDefaults(species);
  for(const seed of (species==="マツ" ? [defaults.seed,12,17,4990,4555,1629,9299] : [defaults.seed,12,17])){
    const p=derive({...P,...defaults,species,seed,blossom:false}),t=generate(p);
    const top=Math.max(...t.py), width=Math.max(...t.px)-Math.min(...t.px);
    assert.equal(Math.min(...t.py),0);
    if(species==='サクラ'){
      assert.ok(width>top);
      const forks=t.py.filter((_,i)=>t.order[i]===1 && t.order[t.par[i]]===0);
      assert.ok(forks.length>=2 && Math.min(...forks)<3.5);
    }
    if(species==='マツ'){
      if([4555,1629,9299].includes(seed)){
        const tips=t.py.filter((_,i)=>t.young[i]<=2).sort((a,b)=>a-b);
        assert.ok(top>11 && tips[Math.floor(tips.length*0.9)]>8);
        assert.ok(tips[Math.floor(tips.length*0.5)]>4.5);
      }
      assert.ok(width/top<1.55, "標準3個体の横枝が伸びすぎている");
      assert.ok(t.rad[0]*2>0.90 && t.rad[0]*2<0.96);
      assert.ok(Math.min(...t.rad)<0.006);
      const length=new Float64Array(t.n);
      for(let i=t.n-1;i>0;i--){
        const q=t.par[i];
        const run=length[i]+Math.hypot(t.px[i]-t.px[q],t.py[i]-t.py[q],t.pz[i]-t.pz[q]);
        length[q]=Math.max(length[q],run);
        if(t.order[i] && run>1.2) assert.ok(run/(2*t.rad[i])<85,'長い横枝の支持径 '+seed);
      }
      for(let i=1;i<t.n;i++) assert.ok(t.rad[i]<=t.rad[t.par[i]]);
    }else{
      const bloom={...p,blossom:true};
      const geo=speciesLeafGeo(bloom);
      assert.ok(!geo.attributes.color && geo.attributes.uv.count===geo.attributes.position.count && geo.attributes.normal.array.every(Number.isFinite));
      const flowers=leafMatrices(t,bloom);
      console.log('満開の花房',seed,flowers.length);
      // 花の量は三角形数ではなく花弁の面積（m²）で見る。作り直す前の標準個体は 840 m²（実寸の4倍の花 12,563 房）。
      const {start,count}=geo.userData.lods[3],p3=geo.attributes.position,[a,b,c]=[0,1,2].map(()=>new THREE.Vector3());
      let area=0;for(let i=start;i<start+count;i+=3){a.fromBufferAttribute(p3,i);b.fromBufferAttribute(p3,i+1).sub(a);c.fromBufferAttribute(p3,i+2).sub(a);area+=b.cross(c).length()/2;}
      const total=flowers.reduce((s,m)=>s+area*Math.hypot(m.elements[4],m.elements[5],m.elements[6])**2,0);
      console.log('花弁の面積',total.toFixed(0),'m²');
      if(seed===defaults.seed) assert.ok(total>840,'満開時の花房密度');
      // 満開時は花のない細い枝を残さない：半径2cm未満の枝先のうち、花の小枝が30cm以内にないもの
      const cells=new Map(),cell=(x,y,z)=>[x,y,z].map(v=>Math.floor(v/.3)).join();
      for(const {elements:e} of flowers){const k=cell(e[12],e[13],e[14]);if(!cells.has(k))cells.set(k,[]);cells.get(k).push(e);}
      let tips=0,bare=0;
      for(let i=1;i<t.n;i++) if(!t.kids[i].length && t.rad[i]<.02){
        tips++;let hit=false;
        for(let x=-1;x<2;x++)for(let y=-1;y<2;y++)for(let z=-1;z<2;z++)
          hit||=(cells.get(cell(t.px[i]+x*.3,t.py[i]+y*.3,t.pz[i]+z*.3))||[]).some(e=>Math.hypot(e[12]-t.px[i],e[13]-t.py[i],e[14]-t.pz[i])<.3);
        if(!hit)bare++;
      }
      console.log('花のない枝先',(100*bare/tips).toFixed(1)+'%');
      assert.ok(bare/tips<.03,'花のない枝先 '+seed);
      // 小枝の塊（049）：花が塊に集まり、大小の差があり、節を詰めたあとも親が必ず前に来る
      const {weight,id}=t.masses, counts=new Map();
      assert.ok(weight.length===t.n && id.length===t.n && t.par.every((q,i)=>q<i) && t.kids.every((a,i)=>a.every(c=>t.par[c]===i)));
      for(const m of flowers) counts.set(id[m.node],(counts.get(id[m.node])||0)+1);
      const sizes=[...counts.values()].sort((a,b)=>b-a), dense=flowers.filter(m=>weight[m.node]>.5).length/flowers.length;
      console.log('花の塊',sizes.length,'塊の中の花',(100*dense).toFixed(0)+'%');
      assert.ok(dense>.8 && sizes.length>=20 && sizes[0]>6*sizes[sizes.length>>1],'花の塊 '+seed);
      assert.ok(flowers.length>0 && flowers.length*count/3<1450000);
      assert.ok(flowers.every(m=>m.elements.every(Number.isFinite)));
      assert.notEqual(geo,speciesLeafGeo(p));
    }
    const leaves=leafMatrices(t,p);
    assert.ok(leaves.length>0);
    if(species==="マツ"){
      // 標準個体は下枝を維持し、樹冠の中上部にも葉群を残す。
      if(seed===defaults.seed){
        const bands=[0,0,0];
        for(const m of leaves){
          const height=m.elements[13]/top;
          bands[height<0.4?0:height<0.7?1:2]++;
        }
        assert.ok(bands.every(count=>count>leaves.length*0.08),bands.join(','));
      }
      assert.ok(leaves.length*speciesLeafGeo(p).userData.lods[3].count/3<=1400000);
      assert.ok(leaves.every(m=>Math.abs(m.elements[1])<1e-7));
    }
    for(const m of leaves){
      const i=m.node, q=t.par[i];
      if(species==='マツ'){
        assert.ok(t.young[i]<=p.leafYears && !t.broken.has(i));
        assert.ok(m.elements[5]>0, '針葉の房は上を向く');
      }
      // 房の基部は、短縮後の節間から外れない。
      for(const [axis,k] of [[t.px,12],[t.py,13],[t.pz,14]]){
        const v=m.elements[k];
        assert.ok(v>=Math.min(axis[i],axis[q])-1e-7 && v<=Math.max(axis[i],axis[q])+1e-7);
      }
    }
    console.log(species,seed,'樹高',top.toFixed(1),'幅',width.toFixed(1));
  }
}
// 途中の樹齢を表示しても、芯を引き継いだ区間と成長結果は再現される。
{
  const species='マツ', p=derive({...P,...speciesDefaults(species),species,seed:7});
  const young=simBroadleaf(p.sim,26);
  assert.equal(young.pineStem,undefined);
  const grown=viewAt(simBroadleaf(p.sim,60,young),60);
  const direct=viewAt(simBroadleaf(p.sim,60),60);
  assert.ok(grown.pineStem.some(Boolean));
  assert.deepEqual(grown.pineStem,direct.pineStem);
  assert.deepEqual(grown.px,direct.px);
  for(let i=1;i<grown.px.length;i++) if(grown.pineStem[i]){
    const q=grown.par[i];
    assert.ok(!grown.order[q] || grown.pineStem[q]);
  }
}
// 枯れた一本枝だけを短縮。隣の新梢と折れ跡は番号を振り直しても残る。
{
  const t=newTree();
  t.add(0,0,0,-1,0,1,0);
  t.add(0,2,0,0,0,1,0);
  for(const z of [0,1,2]){
    const start=t.px.length;
    t.add(0.3,2,z,1,1,0,0);
    t.add(3,2,z,start,1,0,0);
  }
  t.order=[0,0,1,1,1,1,1,1];
  t.young=[30,28,20,18,6,1,15,12];
  t.broken=new Map([[7,{year:29,load:4}]]);
  const out=shortenPineSnags(t,{leafYears:2});
  assert.deepEqual(out.px,[0,0,0.3,0.3,3,0.3,3]);
  assert.deepEqual(out.broken.get(6),t.broken.get(7));
  assert.equal(t.px.length,8);
}

// サクラ7784で最も太い側枝を追う。節番号を固定せず、基部から4mまでを比較。
{
  const p=derive({...P,...speciesDefaults('サクラ'),species:'サクラ',seed:7784});
  const t=generate(p);
  let start=-1;
  for(let i=1;i<t.n;i++){
    if(t.cont[t.par[i]]!==i && (start<0 || t.rad[i]>t.rad[start])) start=i;
  }
  const radii=[t.rad[start]];
  let distance=0;
  for(let i=t.cont[start];i>=0 && radii.length<5;i=t.cont[i]){
    const q=t.par[i];
    const step=Math.hypot(t.px[i]-t.px[q],t.py[i]-t.py[q],t.pz[i]-t.pz[q]);
    while(radii.length<=distance+step && radii.length<5){
      const u=(radii.length-distance)/step;
      radii.push(t.rad[q]*(1-u)+t.rad[i]*u);
    }
    distance+=step;
  }
  console.log('サクラ7784 主枝半径 mm（1mごと）',radii.map(r=>Math.round(r*1000)));
  assert.equal(radii.length,5);
  for(let i=1;i<5;i++)assert.ok(radii[i]<.99*radii[i-1]);
  assert.ok(radii[4]>.55*radii[0]);
}

// 屈曲した成長軸に付いた側枝。分岐の位置だけを追従させ、枝の相対形状を保つ。
function testGrowthTurn(pine){
  const t={n:5,px:[0,0,.6,-1,-2],py:[0,1,1.8,1,1],pz:[0,0,0,0,0],
    par:[-1,0,1,1,3],cont:[1,2,-1,4,-1],rad:[.3,.2,.15,.09,.05],
    dx:[],dy:[],dz:[]};
  roundGrowthTurns(t,pine);
  assert.deepEqual([t.px[0],t.py[0],t.px[2],t.py[2]],[0,0,.6,1.8]);
  for(const i of [3,4]){
    assert.ok(Math.abs(t.px[i]-t.px[1]+i-2)<1e-6);
    assert.equal(t.py[i],t.py[1]);
  }
  return t.px[1];
}
const pineTurn=testGrowthTurn(true);
assert.ok(pineTurn>0 && testGrowthTurn(false)>pineTurn);

// 同じ方角の主枝は高さが近い時だけ開き、枝長と側枝の相対位置を保つ。
function testCherryArms(height){
  const t={n:5,px:[0,0,5,5,6],py:[0,2,3,height,4],pz:[0,0,0,0,0],
    par:[-1,0,1,1,2],cont:[1,-1,-1,-1,-1],rad:[.4,.3,.2,.2,.04],
    kids:[[1],[2,3],[4],[],[]],dx:[0,0,1,1,1],dz:[0,0,0,0,0]};
  spreadCherryArms(t,50);
  for(const i of [2,3]) assert.ok(Math.abs(Math.hypot(t.px[i],t.pz[i])-5)<1e-6);
  assert.equal(t.px[4]-t.px[2],1);
  assert.equal(t.pz[4],t.pz[2]);
  return Math.abs(t.pz[2]-t.pz[3]);
}
assert.ok(testCherryArms(3)>0);
assert.equal(testCherryArms(10),0);

// 垂直な幹と水平な細枝。長い直線には折れを入れ、両端は保つ。
for(const pine of [false,true]){
  const t={n:21,px:[],py:[],pz:[],dx:[],dy:[],dz:[],par:[],cont:[],rad:[]};
  for(let i=0;i<t.n;i++){
    t.px.push(i<10?0:(i-9)*.25);
    t.py.push(i<10?i*.35:1.4);
    t.pz.push(0);
    t.par.push(i===10?4:i-1);
    t.cont.push(i===9||i===20?-1:i+1);
    t.rad.push(i<10?.2:.012);
  }
  roundGrowthTurns(t,pine,{seed:17,trunkBend:1});
  assert.ok(Math.max(...t.px.slice(0,10).map((x,i)=>Math.hypot(x,t.pz[i])))>.14);
  assert.ok(t.py.some((y,i)=>i>10 && Math.hypot(y-t.py[10],t.pz[i]-t.pz[10])>.055));
  assert.ok(Math.abs(t.px[20]-t.px[10]-2.5)<1e-6);
  assert.equal(t.py[20],t.py[10]);
  assert.ok(Math.min(...t.py.slice(11,20))<t.py[20]-.15);
  assert.ok(t.py[19]<t.py[20]);
  assert.equal(t.pz[20],t.pz[10]);
}

// 同じ長さでも細すぎる横枝だけを短縮し、支える基部を太らせる。
for(const radius of [.006,.09]){
  const px=Array.from({length:13},(_,i)=>i*.25);
  const t={px,cont:px.map((_,i)=>i && i<12?i+1:-1),py:px.map(()=>1),pz:px.map(()=>0),par:px.map((_,i)=>i-1),
    rad:px.map((_,i)=>i?radius:.2),order:px.map((_,i)=>i?1:0)};
  supportLongBranches(t,1);
  if(radius<.01){
    assert.ok(t.px[12]<2.7 && t.rad[1]>.025);
    assert.ok(t.px[12]/(2*t.rad[1])<39);
  }else{
    assert.equal(t.px[12],3);
    assert.equal(t.rad[1],radius);
  }
  assert.equal(t.rad[12],radius);
  assert.equal(t.px[12]-t.px[11],.25);
}

// 同じ長さと元の半径で、主枝・中枝だけを補強。三次枝は短縮のみ。
{
  const radii=[];
  for(const depth of [1,2,3]){
    const px=Array.from({length:depth+40},(_,i)=>Math.max(0,i-depth+1)*.25);
    const t={px,py:px.map(()=>1),pz:px.map(()=>0),par:px.map((_,i)=>i-1),
      cont:px.map((_,i)=>i<depth || i===px.length-1?-1:i+1),
      rad:px.map((_,i)=>i<depth ? .3 : .012),order:px.map((_,i)=>i?1:0)};
    supportLongBranches(t,1);
    radii.push(t.rad[depth]);
    assert.equal(t.rad.at(-1),.012);
  }
  assert.ok(radii[0]>1.3*radii[1] && radii[1]>.012);
  assert.equal(radii[2],.012);
}

// サクラの太い節間は両端を固定したまま中腹を反らす。細枝には重ねない。
function cherryBow(radius,species){
  const py=Array.from({length:11},(_,i)=>i*.08);
  const zero=()=>py.map(()=>0);
  const t={n:py.length,py,px:zero(),pz:zero(),dx:[],dy:[],dz:[],
    par:py.map((_,i)=>i-1),cont:py.map((_,i)=>i===10?-1:i+1),rad:py.map(()=>radius)};
  roundGrowthTurns(t,species==='マツ',{species,seed:17,trunkBend:1});
  assert.equal(t.px[10],0);
  assert.equal(t.pz[10],0);
  return Math.hypot(t.px[2]-.4*t.px[5],t.pz[2]-.4*t.pz[5]);
}
assert.ok(cherryBow(.2,'サクラ')>.01);
assert.ok(cherryBow(.02,'サクラ')<1e-6);
assert.ok(cherryBow(.2,'マツ')<1e-6);
