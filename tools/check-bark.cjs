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
const baseColor=Uint8Array.of(48,30,24,255), orm=Uint8Array.of(88,190,255,255);
const maps=bark.adaptMaps({baseColor,orm},1);
assert.deepEqual([...maps.N],[128,128,255,255]);
assert.deepEqual([...maps.O],[88,190,128,255]);
assert.deepEqual([...bark.adaptMaps({baseColor,orm,roughness:baseColor,height:orm},1).O],[88,48,88,255]);
assert.throws(()=>bark.adaptMaps({baseColor},2),RangeError);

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

// 断面の継ぎ目で高さを閉じ、軸方向の隣の段は別の板にする。
for(const columns of [3,8,11]){
  let lo=Infinity,hi=-Infinity,delta=0;
  for(let i=0;i<256;i++){
    const u=i/256, v=i/51, h=bark.pinePlateHeight(u,v,columns);
    assert.ok(Number.isFinite(h));
    assert.ok(Math.abs(h-bark.pinePlateHeight(u+1,v,columns))<1e-6);
    lo=Math.min(lo,h); hi=Math.max(hi,h);
    delta+=Math.abs(h-bark.pinePlateHeight(u,v+1,columns));
  }
  assert.ok(hi-lo>.45 && delta>10);
}
console.log('マツの板状起伏の周方向と軸方向 OK');
const THREE=require('three');
const profile=new Function('THREE',junction+'\nreturn pinePlateProfile')(THREE);
const mesh=fs.readFileSync(__dirname+'/../src/js/050-branch-mesh.js','utf8');
const ages=new Function('THREE',mesh+'\nreturn barkRingAges')(THREE);
const actual=ages([0,1,2,3,4],[0,1,3,4,5],new Map([[3,1]]),[40,8],40);
assert.deepEqual([...actual],[40,32,16,8,8]);
// 色と共有する大小の板は、負のUVや上下の継ぎ目でも同じ位置になる。
for(const [large,broad] of [[true,true],[true,false],[false,false]]){
  let lo=Infinity,hi=-Infinity;
  for(let i=0;i<256;i++){
    const u=i/59-2,v=i/71-1,h=bark.pineScale(u,v,large,broad);
    assert.ok(Math.abs(h-bark.pineScale(u+1,v,large,broad))<1e-6);
    assert.ok(Math.abs(h-bark.pineScale(u,v-1,large,broad))<1e-6);
    lo=Math.min(lo,h);hi=Math.max(hi,h);
  }
  assert.ok(hi-lo>.65);
}
console.log('マツの大小の板のUV周期と段差 OK');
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
