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
 assert.equal(off.index.count,0,'zero density');low.dispose();off.dispose();
 assert.deepEqual(a.index.array,b.index.array);assert.equal(before,Buffer.from(source.attributes.position.array.buffer).toString('base64'));
 for(const i of a.index.array)assert.ok(i<a.attributes.position.count);
 // 厚い苔と薄い苔の2つの組。薄い苔は厚い苔より広がり、樹皮と同じUVを使う
 const [thick,thin]=a.groups;assert.deepEqual(a.groups.map(g=>g.materialIndex),[0,1]);
 assert.equal(thick.start,0);assert.equal(thin.start,thick.count);assert.equal(thin.start+thin.count,a.index.count);
 const top=g=>{let y=0;for(let i=g.start;i<g.start+g.count;i++)y=Math.max(y,a.attributes.position.getY(a.index.array[i]));return y};
 assert.ok(top(thin)>top(thick),'薄い苔が厚い苔の外側まで続く');
 for(let i=thin.start;i<thin.start+thin.count;i++){const v=a.index.array[i];assert.ok(a.attributes.uv.getX(v)>=-1e-6&&a.attributes.uv.getX(v)<=1+1e-6);}
 // 表面から浮いた塊にしない（毛先まで含めて2cm以内）
 let far=0;for(let i=0;i<a.attributes.position.count;i++){const p=a.attributes.position,y=p.getY(i);far=Math.max(far,Math.hypot(p.getX(i),p.getZ(i))-(.50-.13*y/3))}
 assert.ok(far<.02,'苔の厚み '+far);
 a.computeBoundingBox();assert.ok(a.boundingBox.max.y<=3.1);
 console.log('Opaque moss geometry deterministic, young tree excluded, source and skinning valid:',a.index.count/3,'triangles');
 a.dispose();b.dispose();young.dispose();source.dispose();
})().catch(e=>{console.error(e);process.exitCode=1});