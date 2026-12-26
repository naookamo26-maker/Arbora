// LOD の木部（089-simplify.js）と設定（132-lod-settings.js）を確かめる。面の数が目標どおりで、壊れた面・裏返った樹皮・新しい穴がなく、輪郭が大きく変わらないこと。
// 使い方：node tools/check-lod.cjs [樹種,シード,樹齢 ...]
const assert=require('node:assert/strict'), fs=require('node:fs'), THREE=require('three');
const dir=__dirname+'/../src/js/';
const code=fs.readdirSync(dir).filter(n=>/^0[1-8]/.test(n)).sort().map(n=>fs.readFileSync(dir+n,'utf8')).join('\n');
const app=new Function('THREE',code+';return {P,speciesDefaults,derive,generate,windRigOf,woodMaterialGeometry,simplifyWood};')(THREE);
const list=process.argv[2]==='settings' ? [] : process.argv.length>2 ? process.argv.slice(2) : ['サクラ,7784,30','スギ,7,30','ケヤキ,12,50','マツ,7,60','モミジ,12,50'];
for(const item of list){
  const [species,seed,age]=item.split(','), p=app.derive({...app.P,...app.speciesDefaults(species),species,seed:+seed,age:+age}), tree=app.generate(p);
  tree.rig=app.windRigOf(tree);
  const g=app.woodMaterialGeometry(tree,p), J=g.userData.junctions, pos=g.attributes.position.array, uv=g.attributes.uv.array;
  const points=J.controlPoints??g.attributes.position.count, seams=J.seamSources??new Uint32Array(0), at=v=>v<points?v:seams[v-points];
  const index=Uint32Array.from(g.index.array);
  const before=index.slice(), goals=[80000,16000,4000], levels=app.simplifyWood({index,position:pos,normal:g.attributes.normal.array,uv,seams,points},goals,8000);
  assert.deepEqual(index,before,'元の面を書き換えない');
  // 1本の辺を使う面は、元の形で2枚までの所では、減らした後も2枚まで
  const shape=ix=>{
    const box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity], edges=new Map(); let area=0, turned=0;
    for(let i=0;i<ix.length;i+=3){
      const v=[0,1,2].map(k=>at(ix[i+k])), [a,b,c]=v.map(q=>[pos[3*q],pos[3*q+1],pos[3*q+2]]);
      assert.ok(new Set(v).size===3,'つぶれた面');
      const e=b.map((x,k)=>x-a[k]), f=c.map((x,k)=>x-a[k]); area+=Math.hypot(e[1]*f[2]-e[2]*f[1],e[2]*f[0]-e[0]*f[2],e[0]*f[1]-e[1]*f[0])/2;
      const [A,B,C]=[0,1,2].map(k=>[uv[2*ix[i+k]],uv[2*ix[i+k]+1]]); if((B[0]-A[0])*(C[1]-A[1])-(B[1]-A[1])*(C[0]-A[0])<-1e-9) turned++;
      for(const q of [a,b,c]) q.forEach((x,k)=>{ box[k]=Math.min(box[k],x); box[k+3]=Math.max(box[k+3],x); });
      for(let k=0;k<3;k++){ const x=v[k],y=v[(k+1)%3],key=Math.min(x,y)*points+Math.max(x,y); edges.set(key,(edges.get(key)||0)+1); }
    }
    const uses=[...edges.values()]; return {box,area,turned,open:uses.filter(n=>n===1).length,crowded:uses.filter(n=>n>2).length};
  };
  const full=shape(index);
  levels.forEach((l,i)=>{
    const s=shape(l.index), faces=l.index.length/3, height=full.box[4]-full.box[1];
    assert.equal(l.face.length,faces);assert.ok(l.face.every(f=>f<index.length/3));assert.equal(l.normal.length,pos.length);assert.ok(l.normal.every(Number.isFinite));
    // つながった枝も枝先から切るので、枝の多い木でも目標に収まる
    assert.ok(faces<=goals[i]*1.02 && (faces>goals[i]*.9 || faces===index.length/3),`${species} 段${i+1}の面 ${faces}`);
    assert.ok(s.crowded<=full.crowded,'重なった辺 '+s.crowded);
    assert.ok(s.open<=full.open,'開いた辺が増えた');
    assert.ok(s.turned<=full.turned,'樹皮の絵の裏返り '+s.turned);
    assert.ok(Math.abs(s.box[4]-full.box[4])<height*[.02,.06,.15][i],'高さの変わり '+(s.box[4]-full.box[4]).toFixed(2)+' / '+height.toFixed(1)+' m');
    console.log(species,seed,age,`段${i+1}`,'面',faces,'面積の比',(s.area/full.area).toFixed(2));
  });
}
// 設定：どの順で変えても、遠い段ほど軽く、遠くから使う。残した値から同じ設定に戻り、壊れた値は使わない
{
  const box={}, storage={getItem:k=>box[k]??null,setItem:(k,v)=>{box[k]=v;}}, now=f=>{f();return 0;};
  const make=(species='スギ')=>new Function('THREE','localStorage','setTimeout','clearTimeout','window','let tree={py:[0,10]},leaves=null;const P={leaves:true,species:"'+species+'"};'+fs.readFileSync(dir+'132-lod-settings.js','utf8')+';return lodSettings;')(THREE,storage,now,()=>{},{});
  const s=make(), ordered=()=>{
    const list=s.steps(), from=list.map(x=>x.from), tris=s.value.steps.map((_,i)=>s.trisOf(i)??Infinity);
    assert.ok(from.every((d,i)=>!i||d>from[i-1]),'距離の順 '+from);assert.ok(tris.every((n,i)=>!i||n<tris[i-1]),'面の順 '+tris);
    assert.ok(list.every((x,i)=>i===list.length-1?x.screen===0:x.screen>0&&(!i||x.screen<list[i-1].screen)),'切り替える大きさの順');
  };
  assert.ok(s.standard);ordered();s.setLeaf('look');
  assert.deepEqual(s.steps().slice(1,4).map(x=>[x.wood,x.canopy]),[[80000,200000],[16000,60000],[4000,16000]],'ポリゴンの葉での標準の配分');s.reset();
  // 描き方ごとの標準の面。描き方を変えると、手で決めた面は標準に戻る
  const c=make('ケヤキ'), tris=leaf=>{c.setLeaf(leaf);const list=c.steps();assert.ok(list.every((x,i)=>!i||x.from>list[i-1].from));return c.value.steps.map((_,i)=>c.trisOf(i)??Infinity);};
  c.setTris(1,99999);
  const [balance,clear,few,look]=['balance','clear','few','look'].map(tris);
  for(const list of [balance,clear,few,look])assert.ok(list.every((n,i)=>!i||n<list[i-1]),'面の順 '+list);
  balance.forEach((n,i)=>assert.ok(few[i]<n&&n<clear[i]&&clear[i]<=look[i],'描き方の順 '+[few[i],n,clear[i],look[i]]));
  c.setLeaf('few');assert.ok(c.style());for(const n of ['モミジ','スギ','マツ'])assert.ok(make(n).style(),n);assert.deepEqual(make('ケヤキ').value,c.value);c.setLeaf('look');assert.equal(c.style(),null,'見た目重視はポリゴン');c.reset();
  s.setTris(0,50000);ordered();s.setTris(2,300000);ordered();assert.equal(s.value.steps[2].tris,300000);s.setTris(0,null);ordered();
  s.setFrom(1,79);ordered();assert.equal(s.starts()[1],79);s.setFrom(3,5);ordered();assert.equal(s.starts()[3],5);
  for(const n of [6,1,3]){s.setCount(n);ordered();assert.equal(s.value.steps.length,n);}
  s.value.cardGrid=32;s.value.cardSize=1024;s.done();
  assert.deepEqual(make().value,s.value,'残した設定');
  s.reset();assert.ok(s.standard);
  for(const bad of ['','{','{"steps":[]}','{"steps":[{"tris":null,"from":null},{"tris":null,"from":null}],"cardFrom":null}']){box['arbora.lod.v2']=bad;assert.ok(make().standard,'壊れた値 '+bad);}
  box['arbora.lod.v2']=JSON.stringify({...s.value,cardGrid:7,cardSize:9999});assert.ok(make().standard,'選べないインポスターの値');
  console.log('LODの設定 OK');
}
