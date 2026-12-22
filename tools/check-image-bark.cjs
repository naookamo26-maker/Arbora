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
const load=()=>new Function('THREE',code+'\nreturn {P,derive,generate,buildBranches,woodRenderUV,woodMaterialGeometry,windRigOf,speciesDefaults}')(require('three'));
const sha=a=>crypto.createHash('sha256').update(Buffer.from(a.buffer,a.byteOffset,a.byteLength)).digest('hex');
const share={};
for(const [sp,seed,age] of [['サクラ',7784,50],['サクラ',17,25],['マツ',7,60],['マツ',7,15]]){
 const A=load(),B=load();
 const gen=(Z,actual)=>{Object.assign(Z.P,Z.speciesDefaults(sp),{species:sp,seed,age});const Q=Z.derive(Z.P),T=Z.generate(Q);T.rig=Z.windRigOf(T);return actual?Z.woodMaterialGeometry(T,Q):Z.woodRenderUV(Z.buildBranches(T,Q));};
 const a=gen(A,false),b=gen(B,true);
 assert.ok(!b.userData.barkAtlas && !b.userData.barkScore);
 // 樹皮を若木・老木の2つに分けるため面の順番は変わるが、面の中身・数・向きは変わらない
 const faces=g=>{const x=g.index.array,out=new Array(x.length/3);for(let i=0;i<out.length;i++)out[i]=x[3*i]+','+x[3*i+1]+','+x[3*i+2];return out.sort();};
 assert.deepEqual(faces(a),faces(b));
 // 2つの組で全部の面をちょうど1回ずつ覆う
 let end=0;for(const g of b.groups){assert.equal(g.start,end);assert.ok(g.count>0&&g.count%3===0&&[0,1].includes(g.materialIndex));end+=g.count;}
 assert.equal(end,b.index.count);assert.ok(!b.userData.barkGrade);
 const old=(b.groups.find(g=>g.materialIndex===0)?.count??0)/b.index.count;share[sp+age]=old;
 assert.deepEqual(Object.keys(a.attributes),Object.keys(b.attributes));
 for(const k of Object.keys(a.attributes)){const raw=a.attributes[k].array, expected=(sp==='サクラ' && k==='uv')?Float32Array.from(raw,x=>x*.5):raw;assert.equal(sha(expected),sha(b.attributes[k].array),sp+' '+seed+' '+age+' '+k);}
 console.log(sp,seed,age,b.attributes.position.count,b.index.count/3,'raw geometry unchanged; cherry display UV .5x');
}
// 若い木は老木より古い樹皮が少なく、老木にも若い枝が残る
assert.ok(share['サクラ25']<share['サクラ50']&&share['マツ15']<share['マツ60'],JSON.stringify(share));
assert.ok(share['サクラ50']>.2&&share['サクラ50']<.95&&share['マツ60']<.98,JSON.stringify(share));
console.log('old bark share',JSON.stringify(share));
console.log('Image bark assets and repeating wood geometry OK');
