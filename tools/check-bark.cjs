const fs=require('node:fs'), assert=require('node:assert/strict');
const src=fs.readFileSync(__dirname+'/../src/js/086-bark-pattern.js','utf8');
const bark=new Function(src.slice(src.indexOf('function BARK2_FACTORY'),src.indexOf('const BARK2 ='))+'return BARK2_FACTORY()')();
for(const name of ['keyaki','sakura','matsu','sugi']){
  for(const R of [128,256]){
    const mesh=bark.meshHeight(name,R);
    assert.equal(mesh.length,R*R);
    assert.ok(mesh.every(Number.isFinite));
    assert.ok(mesh.some(h=>Math.abs(h-mesh[0])>1e-3));
  }
  console.log(name,'geometry height OK');
}
assert.equal(bark.tile('matsu'),.86);
let previous=null;
for(const age of [25,35,50]){
  const key=bark.materialName('sakura',age);
  assert.ok(bark.has(key));
  assert.equal(bark.tile(key),.4);
  const field=bark.meshHeight(key,128);
  assert.ok(field.every(Number.isFinite));
  if(previous) assert.notDeepEqual(previous,field);
  previous=field;
}

// 樹皮の高さは樹種ごとに異なり、UVの一周で同じ値に戻る。
const junction=fs.readFileSync(__dirname+'/../src/js/052-junction.js','utf8');
const sampler=new Function('THREE','BARK2',junction+'\nreturn barkHeightSampler')(require('three'),bark);
const rms=['sakura','keyaki','sugi','matsu'].map(name=>{
  const sample=sampler(name);
  let squares=0;
  for(let i=0;i<128;i++) for(let j=0;j<128;j++){
    const x=(i+.5)/128,y=(j+.5)/128,h=sample(x,y);
    assert.equal(sample(x+1,y-1),h);
    squares+=h*h;
  }
  return Math.sqrt(squares/(128*128));
});
assert.ok(rms[0]>0 && rms.every((r,i)=>!i || r>rms[i-1]));

// 差し替えた高さの画像：明るい所が高く、画像の位置のまま、元の高さと同じ振れ幅になる。外すと元に戻る
for(const name of ['sakura','keyaki','sugi','matsu','momiji']){
  const R=bark.formSize, gray=new Float32Array(R*R).map((_,i)=>i%R<R/2 && i<R*R/4 ? 230 : 20);   // 左上の1/8だけが高い
  const form=bark.formFrom(gray,name), sample=sampler(name,form), plain=sampler(name);
  assert.equal(bark.formPixels(form).length,R*R);
  assert.ok(sample(.25,-.125)>.0005 && sample(.75,-.125)<0 && sample(.25,-.6)<0,name);
  const spread=read=>{ let n=0; for(let i=0;i<R;i++) for(let j=0;j<R;j++) n+=read((i+.5)/R,(j+.5)/R)**2; return Math.sqrt(n)/R; };
  const [a,b]=[spread(sample),spread(plain)];
  assert.ok(Math.abs(a/b-1)<.1,name+' '+a+' '+b);
  assert.throws(()=>bark.formFrom(new Float32Array(R*R).fill(90),name));
  const again=sampler(name);
  assert.equal(again(.3,.3),plain(.3,.3));
}
console.log('差し替えた高さの位置・振れ幅・復元 OK');

const THREE=require('three');
const profile=new Function('THREE',junction+'\nreturn pinePlateProfile')(THREE);
const mesh=fs.readFileSync(__dirname+'/../src/js/050-branch-mesh.js','utf8');
const ages=new Function('THREE',mesh+'\nreturn barkRingAges')(THREE);
const actual=ages([0,1,2,3,4],[0,1,3,4,5],new Map([[3,1]]),[40,8],40);
assert.deepEqual([...actual],[40,32,16,8,8]);
for(const key of ['mature','length','depth']){
  assert.ok(profile(45,.26)[key]>profile(8,.26)[key]);
  assert.ok(profile(45,.26)[key]>profile(45,.12)[key]);
  assert.ok(profile(undefined,.26)[key]>profile(undefined,.12)[key]);
}
console.log('マツの枝齢補間・太さによる板の長さと深さ OK');

// 薄い三角形が反転する変位は減衰し、面全体の平行移動はそのまま通す。
const guard=new Function('THREE',junction+'\nreturn guardBarkFaces')(THREE);
const points=[0,0,0,1,0,0,.5,.01,0], normals=[0,0,1,0,0,1,0,-1,0];
const moves=new Map([[2,.02]]);
guard(points,normals,[0,1,2],[0],moves);
assert.ok(.01-moves.get(2)>=.0035);
const flat=new Map([[0,.02],[1,.02],[2,.02]]);
guard(points,[0,0,1,0,0,1,0,0,1],[0,1,2],[0],flat);
assert.deepEqual([...flat.values()],[.02,.02,.02]);
console.log('マツの変位時の投影面積と平行移動 OK');

const cherry=new Function('THREE',junction+'\nreturn cherryRelief')(THREE);
assert.ok(cherry(35,.21,false)>cherry(8,.21,false));
assert.ok(cherry(35,.21,false)>cherry(35,.09,false));
assert.ok(cherry(35,.21,false)>cherry(null,.21,true));
