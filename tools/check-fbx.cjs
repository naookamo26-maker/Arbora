const fs=require('node:fs'), THREE=require('three'), assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/../src/js/171-fbx.js','utf8').split('// 静止時の木だけ')[0];
const treeFBX=new Function('THREE',source+'\nreturn treeFBX')(THREE);
(async()=>{
 const wood=new THREE.Mesh(new THREE.BoxGeometry(1,2,1));wood.geometry.clearGroups();   // 材質1つの形
 const leaves=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial(),2);
 for(let i=0;i<2;i++){
   leaves.setMatrixAt(i,new THREE.Matrix4().makeTranslation(i,2,0));
   leaves.setColorAt(i,new THREE.Color(0x238321));
 }
 // 埋め込みテクスチャ（中身は1x1のPNG。書き出し側はバイト列をそのまま入れる）
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
 // 同じ中身の画像は共有されるので、番号を足して別の画像にする
 const image=k=>Buffer.concat([png,Buffer.from([k])]);
 const maps={BaseColor:image(1),Normal:image(2),Roughness:image(3),AO:image(4)};
 const b=await treeFBX(wood,leaves,{barkColor:'#765443',leafColor:'#238321',
   textures:{Bark:maps,Leaves:{BaseColor:image(5)}}});
 const data=Buffer.from(await b.arrayBuffer());
 assert.equal(data.readUInt32LE(23),7400);
 // Maya（FBX SDK）が求める構造: 最上位ノードの並び、終端レコード、FileId とフッターの対応。
 const top=[], empty=[];
 const walk=(o,end,path)=>{
   while(o<end){
     const next=data.readUInt32LE(o), count=data.readUInt32LE(o+4), size=data.readUInt32LE(o+8);
     if(!next) return o+13;
     const name=data.toString('latin1',o+13,o+13+data[o+12]), body=o+13+data[o+12]+size;
     if(!path) top.push(name);
     if(body<next) assert.equal(walk(body,next,path+'/'+name),next,name+' の終端');
     else if(!count) empty.push(path+'/'+name);
     o=next;
   }
   return o;
 };
 const footer=walk(27,data.length,'');
 assert.deepEqual(top,['FBXHeaderExtension','FileId','CreationTime','Creator','GlobalSettings',
   'Documents','References','Definitions','Objects','Connections','Takes']);
 assert.deepEqual(empty,[],'値も子も無いノードには終端レコードが要る');
 assert.ok(data.includes(Buffer.from('1970-01-01 10:00:00:000')));
 assert.equal(data.subarray(footer,footer+16).toString('hex'),'fabcab09d0c8d466b176fb831cf7267e');
 assert.equal(data.length-footer,16+(16-footer%16+4)+4+120+16);
 const count=(text)=>data.toString('latin1').split(text).length-1;
 assert.equal(count('LayerElementColor'),0);
 assert.equal(count('Arbora_Bark_Normal.png'),5,'Video と Texture のファイル名');
 assert.equal(data.toString('latin1').split(png.toString('latin1')).length-1,5,'PNG の埋め込み');
 // 色の画像があるときは材質の色を白にする（掛け合わせるソフトで二重に暗くしない）
 let value=data.indexOf('DiffuseColor')+12; while(!(data[value]===0x44 && data[value+9]===0x44 && data[value+18]===0x44)) value++;
 assert.deepEqual([1,10,19].map(k=>data.readDoubleLE(value+k)),[1,1,1],'画像のある材質の色');
 for(const slot of ['DiffuseColor','NormalMap','ShininessExponent','AmbientOcclusion']) assert.ok(count(slot)>=2,slot);
 if(process.argv[2])fs.writeFileSync(process.argv[2],data);
 console.log(data.length);
 // 花の濃淡：小枝ごとに画像の段を選び、頂点カラーは書かない
 {
   const {FBXLoader}=await import('three/addons/loaders/FBXLoader.js');
   const bloom={isInstancedMesh:true,count:3,geometry:leaves.geometry.toNonIndexed(),getMatrixAt:(i,m)=>m.makeTranslation(i,2,0),
     tones:Uint8Array.of(0,2,1),toneColors:[0,1,2].map(()=>new THREE.Color(1,1,1))};
   const toned=await (await treeFBX(wood,bloom,{barkColor:'#765443',leafColor:'#238321',bloom:true})).arrayBuffer();
   const mesh=new FBXLoader().parse(toned,'').getObjectByName('Blossoms'), uv=mesh.geometry.attributes.uv;
   assert.equal(uv.count,18);assert.equal(mesh.geometry.attributes.color,undefined);
   [0,2,1].forEach((row,k)=>{for(let i=6*k;i<6*k+6;i++) assert.ok(uv.getY(i)>=row/3-1e-6 && uv.getY(i)<=(row+1)/3+1e-6,'花の濃淡のUV');});
   assert.notEqual([].concat(mesh.material)[0].color.getHexString(),'ffffff','画像のない材質の色');
   console.log('花の濃淡 OK');
 }
 const moss=new THREE.Mesh(new THREE.BoxGeometry(.1,.2,.1));moss.geometry.clearGroups();
 const mossFBX=Buffer.from(await (await treeFBX(wood,null,{
   moss,barkColor:'#765443',leafColor:'#238321',textures:{Bark:maps,Leaves:{BaseColor:png},MossEdge:{BaseColor:image(6),Normal:image(7)}}
 })).arrayBuffer());
 assert.ok(mossFBX.includes(Buffer.from('Moss\0\x01Model')));
 assert.ok(mossFBX.includes(Buffer.from('Arbora_Moss_BaseColor.png')));
 assert.ok(!mossFBX.includes(Buffer.from('Arbora_Leaves_BaseColor.png')));
 assert.equal(mossFBX.toString('latin1').split(png.toString('latin1')).length-1,6);
 console.log('Moss FBX with no canopy OK');
 // 樹皮と苔の段階：1つの形に2つのマテリアルを面ごとに割り当てる
 for(const g of [wood.geometry,moss.geometry]){g.addGroup(0,12,0);g.addGroup(12,24,1);}
 const two=Buffer.from(await (await treeFBX(wood,null,{moss,barkColor:'#765443',leafColor:'#238321',
   textures:{Bark:maps,BarkMature:maps,MossEdge:{BaseColor:image(6),cutout:true},MossFull:{BaseColor:image(6)}}})).arrayBuffer());
 const text=two.toString('latin1'), found=[];
 for(const name of ['Bark','BarkMature','MossEdge','MossFull'])assert.equal(text.split(name+'\0\x01Material').length-1,1,name);
 assert.equal(text.split('ByPolygon').length-1-(text.split('ByPolygonVertex').length-1),2);
 const {inflateSync}=require('node:zlib');
 for(let o=two.indexOf('Materials');o>=0;o=two.indexOf('Materials',o+1)){
   const p=o+9;assert.equal(two.toString('latin1',p,p+1),'i');
   const n=two.readUInt32LE(p+1),packed=two.readUInt32LE(p+5),size=two.readUInt32LE(p+9),raw=two.subarray(p+13,p+13+size),d=packed?inflateSync(raw):raw;
   found.push(Array.from({length:n},(_,i)=>d.readInt32LE(4*i)).join(''));
 }
 assert.deepEqual(found,['000011111111','000011111111']);
 // Material の数の宣言と、形ごとに2つずつのつながり
 assert.equal(text.split('BarkMature_').length>1,true);
 // 同じ画像は1枚だけ埋め込み、材質ごとの Texture から共有する。切り抜くのは苔の縁だけ
 const times=word=>text.split(word).length-1;
 assert.equal(times('\0\x01Video')-times('\0\x01Texture')/2,5,'画像の共有');assert.equal(times(png.toString('latin1')),5);
 for(const name of ['MossEdge','MossFull'])assert.ok(text.includes(name+'_BaseColor\0\x01Texture'),name);
 assert.ok(text.includes('Arbora_Moss_BaseColor.png')&&!text.includes('Arbora_MossFull_BaseColor.png'));
 assert.equal(times('TransparentColor'),1);
 console.log('Two materials per mesh OK');
 // LOD：段ごとに全部の部品を1つのメッシュにまとめ、LodGroup の下に並べる
 {
   const {FBXLoader}=await import('three/addons/loaders/FBXLoader.js');
   const card=new THREE.Mesh(new THREE.PlaneGeometry(2,2)), names=['Bark','BarkMature'];
   const tones={isInstancedMesh:true,count:2,geometry:leaves.geometry.toNonIndexed(),getMatrixAt:(i,m)=>m.makeTranslation(i,2,0),tones:Uint8Array.of(1,0),toneColors:[0,1].map(()=>new THREE.Color(1,1,1))};
   const lods=[{screen:.5,parts:[{source:wood,mats:names},{source:tones,mats:['Blossoms']}]},{screen:0,parts:[{source:card,mats:['Impostor']}]}];
   const write=async x=>await (await treeFBX(null,null,{lods,bloom:true,barkColor:'#765443',...x})).arrayBuffer();
   const file=await write({}), painted=Buffer.from(await write({textures:{Bark:{BaseColor:png}}})), text=painted.toString('latin1');
   for(const word of ['LodGroup','Thresholds|Level0'])assert.ok(text.includes(word),word);
   assert.ok(!text.includes('Thresholds|Level1'));
   const scene=new FBXLoader().parse(file,''), near=scene.getObjectByName('Arbora_LOD0'), far=scene.getObjectByName('Arbora_LOD1');
   assert.equal(near.geometry.attributes.position.count,(12+4)*3);assert.equal(far.geometry.attributes.position.count,6);
   assert.deepEqual([].concat(near.material).map(m=>m.name).sort(),['Bark','BarkMature','Blossoms']);assert.equal(far.material.name,'Impostor');
   assert.equal(text.split('BarkMature\0\x01Material').length-1,1);
   // 葉のカード：色の画像の A で切り抜くことを、材質につなぐ
   assert.ok(!text.includes('TransparentColor'),'切り抜かない材質');
   const cut=Buffer.from(await (await treeFBX(null,null,{lods:[{screen:0,parts:[{source:leaves,mats:['Leaves']}]}],barkColor:'#765443',leafColor:'#238321',textures:{Leaves:{cutout:true,BaseColor:png,Normal:png}}})).arrayBuffer()).toString('latin1');
   assert.ok(cut.includes('TransparentColor')&&cut.includes('Alpha_Black'),'切り抜き');
   if(process.argv[3])fs.writeFileSync(process.argv[3],painted);
   console.log('LOD OK');
 }
})();
