// Single repeating image materials must not alter the raw shape or repeating UV.
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'), crypto=require('crypto');
const root=path.join(__dirname,'..'), dir=path.join(root,'src/js');
function dims(data){
 if(data.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return [data.readUInt32BE(16),data.readUInt32BE(20)];
 assert.equal(data.readUInt16BE(0),0xffd8);
 for(let i=2;i<data.length;){
  assert.equal(data[i],255);while(data[i]===255)i++;
  const m=data[i++];if(m===0xd9||m===0xda)break;
  if(m===0xd8||m===1||(m>=0xd0&&m<=0xd7))continue;
  const n=data.readUInt16BE(i);if([0xc0,0xc1,0xc2,0xc3].includes(m))return [data.readUInt16BE(i+5),data.readUInt16BE(i+3)];i+=n;
 }
 throw Error('Missing JPEG dimensions');
}
for(const n of ['pine-color.jpg','pine-normal.jpg','pine-ao.jpg','pine-roughness.jpg','sakura-basecolor.jpg','sakura-normal.png','sakura-orm.png']) assert.deepEqual(dims(fs.readFileSync(path.join(root,'assets/bark',n))),[1024,1024],n);
const code=fs.readdirSync(dir).filter(n=>/^0[1-8]/.test(n)).sort().map(n=>fs.readFileSync(path.join(dir,n),'utf8')).join('\n');
const load=()=>new Function('THREE',code+'\nreturn {P,derive,generate,buildBranches,woodRenderUV,markBareWood,woodMaterialGeometry,windRigOf,speciesDefaults}')(require('three'));
const sha=a=>crypto.createHash('sha256').update(Buffer.from(a.buffer,a.byteOffset,a.byteLength)).digest('hex');
const share={};
for(const [sp,seed,age] of [['サクラ',7784,50],['サクラ',17,25],['マツ',7,60],['マツ',7,15]]){
 const A=load(),B=load();
 const gen=(Z,actual,knots=true)=>{Object.assign(Z.P,Z.speciesDefaults(sp),{species:sp,seed,age});const Q=Z.derive(Z.P),T=Z.generate(Q);if(!knots)T.knots=[];T.rig=Z.windRigOf(T);return actual?Z.woodMaterialGeometry(T,Q):Z.woodRenderUV(Z.markBareWood(Z.buildBranches(T,Q),sp==='サクラ' ? .5 : 1));};
 const a=gen(A,false),b=gen(B,true);
 // 樹皮を古さの4段階に分けるため面の順番は変わるが、面の中身・数・向きは変わらない
 const faces=g=>{const x=g.index.array,out=new Array(x.length/3);for(let i=0;i<out.length;i++)out[i]=x[3*i]+','+x[3*i+1]+','+x[3*i+2];return out.sort();};
 assert.deepEqual(faces(a),faces(b));
 // 段階ごとの組で全部の面をちょうど1回ずつ覆う
 let end=0;for(const g of b.groups){assert.equal(g.start,end);assert.ok(g.count>0&&g.count%3===0&&[0,1,2,3,5,6].includes(g.materialIndex));end+=g.count;}
 // 隣り合う面の段階は、太い枝の付け根でも急に飛ばない（老木の樹皮と一番若い樹皮がじかに接しない）
 const near=new Map(),stage=new Int8Array(b.index.count/3);for(const g of b.groups)stage.fill(g.materialIndex,g.start/3,(g.start+g.count)/3);
 const J=b.userData.junctions,real=v=>J?.seamSources&&v>=J.controlPoints?J.seamSources[v-J.controlPoints]:v;let jumps=0,edges=0;
 for(let i=0;i<b.index.count;i+=3)for(let k=0;k<3;k++){const u=real(b.index.array[i+k]),v=real(b.index.array[i+(k+1)%3]),key=Math.min(u,v)*0x4000000+Math.max(u,v),s=stage[i/3];if(s>3)continue;if(near.has(key)){edges++;if(Math.abs(near.get(key)-s)===3)jumps++;}else near.set(key,s);}
 assert.ok(jumps/edges<.0002,'樹皮の段階の飛び '+jumps+'/'+edges);
 assert.equal(end,b.index.count);assert.ok(!b.userData.barkGrade);
 // 段階の割合は面の数で比べる。節の周りだけ面を細かく分けるので、節を除いた木で数える
 const plain=gen(load(),true,false),old=(plain.groups.find(g=>g.materialIndex===0)?.count??0)/plain.index.count;share[sp+age]=old;
 assert.deepEqual(Object.keys(a.attributes),Object.keys(b.attributes));
 for(const k of Object.keys(a.attributes)){const raw=a.attributes[k].array, expected=(sp==='サクラ' && k==='uv')?Float32Array.from(raw,x=>x*.5):raw;assert.equal(sha(expected),sha(b.attributes[k].array),sp+' '+seed+' '+age+' '+k);}
 console.log(sp,seed,age,b.attributes.position.count,b.index.count/3,'raw geometry unchanged; cherry display UV .5x');
}
// 若い木は老木より古い樹皮が少なく、老木にも若い枝が残る
assert.ok(share['サクラ25']<share['サクラ50']&&share['マツ15']<share['マツ60'],JSON.stringify(share));
assert.ok(share['サクラ50']>.2&&share['サクラ50']<.95&&share['マツ60']<.98,JSON.stringify(share));
console.log('old bark share',JSON.stringify(share));
console.log('Image bark assets and repeating wood geometry OK');
