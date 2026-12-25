const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
(async()=>{
 const THREE=await import('three');
 const build=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/js/125-moss-geometry.js'),'utf8')+'\nbuildOpaqueMoss',{THREE,performance});
 const source=new THREE.CylinderGeometry(.37,.50,3,72,120,true);source.translate(0,1.5,0);
 const count=source.attributes.position.count,weights=new Float32Array(count*4),indices=new Uint16Array(count*4);
 for(let i=0;i<count;i++){const t=source.attributes.position.getY(i)/3;weights[4*i]=1-t;weights[4*i+1]=t;indices[4*i+1]=1;}
 source.setAttribute('skinWeight',new THREE.BufferAttribute(weights,4));source.setAttribute('skinIndex',new THREE.BufferAttribute(indices,4));
 for(const k of ['aA','aB'])source.setAttribute(k,new THREE.Float32BufferAttribute(new Float32Array(count*3),3));
 const before=Buffer.from(source.attributes.position.array.buffer).toString('base64');
 const hh=new Uint8ClampedArray(1024*1024*4);for(let y=0;y<1024;y++)for(let x=0;x<1024;x++){const i=(y*1024+x)*4,v=Math.round(122+67*Math.sin(2*Math.PI*x/128)+32*Math.cos(2*Math.PI*y/160));hh[i]=hh[i+1]=hh[i+2]=v;hh[i+3]=255;}
 const a=build(source,hh,60,7),b=build(source,hh,60,7),young=build(source,hh,15,7);
 assert.ok(a.index.count>0);assert.equal(a.index.count,b.index.count);assert.equal(young.index.count,0);
 for(const [k,v] of Object.entries(a.attributes)){assert.deepEqual(v.array,b.attributes[k].array);assert.ok(v.array.every(Number.isFinite),k);}
 const sw=a.attributes.skinWeight;for(let i=0;i<sw.count;i++)assert.ok(Math.abs(sw.getX(i)+sw.getY(i)+sw.getZ(i)+sw.getW(i)-1)<1e-5);
 const low=build(source,hh,60,7,1.25,{height:.7,density:.68});
 const off=build(source,hh,60,7,4,{height:1.8,density:0});
 assert.ok(low.index.count>0&&low.index.count<a.index.count,'density and height restrict moss');
 low.computeBoundingBox();assert.ok(low.boundingBox.max.y<=.707,'maximum height');
 assert.equal(off.index.count,0,'zero density');
 // 枯れ枝（aUV2 の x=9）、空洞の内側（z=1）には付けない
 for(const v of [[9,1,0],[0,0,1]]){const g=source.clone();g.setAttribute('aUV2',new THREE.Float32BufferAttribute(Array.from({length:count*3},(_,i)=>v[i%3]),3));assert.equal(build(g,hh,60,7).index.count,0,'苔を付けない部分 '+v);}low.dispose();off.dispose();
 assert.deepEqual(a.index.array,b.index.array);assert.equal(before,Buffer.from(source.attributes.position.array.buffer).toString('base64'));
 for(const i of a.index.array)assert.ok(i<a.attributes.position.count);
 // 濃さの4段階と毛。段階は面を1回ずつ覆い、薄い苔ほど上まで届き、UVは樹皮と同じ範囲に収まる
 let next=0;assert.deepEqual(a.groups.map(g=>g.materialIndex),[0,1,2,3,4]);
 for(const g of a.groups){assert.equal(g.start,next);next+=g.count;}assert.equal(next,a.index.count);
 const top=g=>{let y=0;for(let i=g.start;i<g.start+g.count;i++)y=Math.max(y,a.attributes.position.getY(a.index.array[i]));return y};
 assert.ok(top(a.groups[0])>top(a.groups[3]),'薄い苔が濃い苔の外側まで続く');
 for(const v of a.index.array)assert.ok(a.attributes.uv.getX(v)>=-1e-6&&a.attributes.uv.getX(v)<=1+1e-6);
 // 隣り合う段階の境目は同じ位置を共有し、段差や隙間を作らない
 const spots=g=>new Set(Array.from(a.index.array.subarray(g.start,g.start+g.count),v=>[0,1,2].map(k=>a.attributes.position.array[3*v+k].toFixed(6)).join()));
 for(let k=1;k<4;k++){const l=spots(a.groups[k-1]);let same=0;for(const p of spots(a.groups[k]))same+=l.has(p);assert.ok(same>50,'段階の境目 '+same);}
 // 表面から浮いた塊にしない（毛先まで含めて2cm以内）
 let far=0;for(let i=0;i<a.attributes.position.count;i++){const p=a.attributes.position,y=p.getY(i);far=Math.max(far,Math.hypot(p.getX(i),p.getZ(i))-(.50-.13*y/3))}
 assert.ok(far<.02,'苔の厚み '+far);
 // 毛は樹皮の割れの底から先に生え、高い板には少ない。色は場所ごとに変わる
 {const blades=a.groups[4],shell=a.groups[0].count+a.groups[1].count+a.groups[2].count+a.groups[3].count,mid=y=>y>.9&&y<1.8;let deep=0,high=0;
  const P=a.attributes.position;
  for(let i=blades.start;i<blades.start+blades.count;i+=3){const v=a.index.array[i],y=P.getY(v);if(!mid(y))continue;
   const u=(Math.atan2(P.getX(v),P.getZ(v))/(2*Math.PI)+1)%1,w=((-y/3)%1+1)%1,h=hh[(Math.floor(w*1024)*1024+Math.floor(u*1024)%1024)*4];if(h<90)deep++;if(h>155)high++}
  assert.ok(deep>2*high,`割れの底 ${deep}・板の上 ${high}`);
  // 色むらは毛の色見本の横の位置で付ける。頂点の色は FBX に入らないので使わない
  const g=new Set();for(let i=blades.start;i<blades.start+blades.count;i+=3)g.add(a.attributes.uv.getX(a.index.array[i]).toFixed(1));
  assert.ok(shell>0&&g.size>=4&&!a.attributes.color,'色むら '+g.size);}
 a.computeBoundingBox();assert.ok(a.boundingBox.max.y<=3.1);
 console.log('Opaque moss geometry deterministic, young tree excluded, source and skinning valid:',a.index.count/3,'triangles');
 a.dispose();b.dispose();young.dispose();source.dispose();
})().catch(e=>{console.error(e);process.exitCode=1});