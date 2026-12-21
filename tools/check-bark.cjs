const fs=require('node:fs'), assert=require('node:assert/strict');
const src=fs.readFileSync(__dirname+'/../src/js/086-bark-pattern.js','utf8');
const bark=new Function(src.slice(src.indexOf('function BARK2_FACTORY'),src.indexOf('const BARK2 ='))+'return BARK2_FACTORY()')();
for(const name of ['keyaki','sakura','matsu','sugi']){
  const R=process.argv[2]?512:128;
  const {C,N,O,height,normalHeight}=bark.build(name,R);
  const mesh=bark.meshHeight(name,R);
  if(name==='matsu'){
    assert.equal(bark.tile(name),.86);
    assert.ok(mesh.some((h,i)=>Math.abs(h-height[i])>.1));
    assert.ok(height.every(Number.isFinite));
    // 法線用の残差とメッシュ用の低域を戻すと同じ位置のv6の高さになる。
    assert.ok(height.every((h,i)=>Math.abs(mesh[i]+normalHeight[i]-h)<1e-6));
    // 表示解像度を変えても同じ低域を引く。周期境界の4隅も含む。
    const other=R===128 ? 256 : 128;
    const high=bark.build(name,other),low=bark.meshHeight(name,other);
    assert.ok(high.height.every((h,i)=>Math.abs(low[i]+high.normalHeight[i]-h)<1e-6));
  }else if(name==='sakura'){
    // 旧固定高さに代わり、段階別の形状と法線の和を材質の高さと照合する。
    let roughness=0, previous=null;
    for(const age of [25,35,50]){
      const key=bark.materialName(name,age);
      assert.ok(bark.has(key));
      assert.equal(bark.tile(key),.4);
      const low=bark.meshHeight(key,128);
      if(previous) assert.notDeepEqual(previous,low);
      previous=low;
      const maps=bark.build(key,128);
      assert.ok(maps.height.every(Number.isFinite));
      assert.ok(low.every((h,i)=>Math.abs(h+maps.normalHeight[i]-maps.height[i])<1e-6));
      const high=bark.build(key,256), up=bark.meshHeight(key,256);
      assert.ok(up.every((h,i)=>Math.abs(h+high.normalHeight[i]-high.height[i])<1e-6));
      const sum=maps.O.reduce((s,v,i)=>i%4===1?s+v:s,0);
      assert.ok(sum>roughness);
      roughness=sum;
    }
  }else assert.deepEqual(mesh,height);
  // CanvasTexture は上が +V。高さが上へ増すほど接線空間の法線Yは負。
  for(let y=1;y<R-1;y++) for(let x=1;x<R-1;x++){
    const i=y*R+x;
    const dh=normalHeight[i-R]-normalHeight[i+R];
    assert.ok(dh*(N[4*i+1]-127.5)<=0);
  }
  for(const data of [C,N,O]) assert.equal(data.length,R*R*4);
  let mean=0,contrast=0;
  for(let i=0;i<C.length;i+=4){
    assert.equal(C[i+3],255);
    assert.ok(N[i+2]>=127 && O[i+1]>0);
    mean+=C[i]; contrast+=C[i]**2;
  }
  assert.ok(contrast/R**2-(mean/R**2)**2>10);
  if(name==='sakura'||name==='matsu'){
    // 高低差、法線、粗さ、遮蔽の全てに変化があることを確認。
    for(const [data,ch] of [[O,2],[N,0],[N,1],[O,1],[O,0]]){
      let lo=255,hi=0;
      for(let i=ch;i<data.length;i+=4){lo=Math.min(lo,data[i]);hi=Math.max(hi,data[i]);}
      assert.ok(hi-lo>5,name+' channel '+ch);
    }
  }
  if(process.argv[2]) fs.writeFileSync(process.argv[2]+name+'.rgba',C);
  console.log(name,'OK');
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
