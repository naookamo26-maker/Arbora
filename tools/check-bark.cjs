const fs=require('node:fs'), assert=require('node:assert/strict');
const src=fs.readFileSync(__dirname+'/../src/js/086-bark-pattern.js','utf8');
const bark=new Function(src.slice(src.indexOf('function BARK2_FACTORY'),src.indexOf('const BARK2 ='))+'return BARK2_FACTORY()')();
for(const name of ['keyaki','sakura','matsu','sugi']){
  const R=process.argv[2]?512:128;
  const {C,N,O,height}=bark.build(name,R);
  // CanvasTexture は上が +V。高さが上へ増すほど接線空間の法線Yは負。
  for(let y=1;y<R-1;y++) for(let x=1;x<R-1;x++){
    const i=y*R+x;
    const dh=height[i-R]-height[i+R];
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
