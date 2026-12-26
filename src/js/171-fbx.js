// FBX 7.4 binary, Y-up, centimetres. 静止メッシュをブラウザ内で生成する。
// Maya などが使う Autodesk FBX SDK は、Blender の書き出しより厳しく構造を確かめる。
// FileId・CreationTime・フッターの組み合わせ（SDK が照合する固定値）、ヘッダーの SceneInfo、
// Documents・References・Definitions・Takes、空ノードの終端レコードを省かないこと。
// wood・canopy・options.moss は、それぞれ1つのメッシュにする。LOD をまとめて書き出すときは、代わりに
// options.lods = [{parts:[{source, mats:[材質の名前]}], screen}] を渡す。段ごとに全部の部品を1つのメッシュ（Arbora_LOD0…）にし、
// LodGroup の下に並べる（Unity は名前の末尾で、Unreal Engine は LodGroup と1段1メッシュの決まりで、段を見分ける）。
// options.textures = {Bark:{BaseColor,Normal,Roughness,AO}, Leaves:{…}} の PNG（Uint8Array）は
// （cutout:true があれば、BaseColor の A で切り抜く）一般的な PBR の1枚ずつの構成で Video の Content に埋め込み、Texture をマテリアルのプロパティへつなぐ。
const FBX_BARKS=['Bark','BarkMature','BarkSmooth','BarkYoung'], FBX_MOSS=['MossEdge','MossFull','MossBlades'];
// 木部の面の材質。並びは 133 の LOD_WOOD_MATS と同じ
const FBX_WOODS=[...FBX_BARKS,'MossFull','CutWood','DeadBark'];
async function treeFBX(wood,canopy,options,progress=()=>{}){
  const encoder=new TextEncoder(), bytes=s=>encoder.encode(s);
  const u32=n=>new Uint8Array(new Uint32Array([n]).buffer);
  const blob=parts=>new Blob(parts);
  const parts=['Kaydara FBX Binary  \0\x1a\0',u32(7400)];
  let offset=27;
  const put=b=>{parts.push(b);offset+=b.size??b.byteLength;};
  const double=x=>blob(['D',new Float64Array([x])]);
  const id=x=>blob(['L',u32(x),u32(0)]);
  const prop=x=>typeof x==='string'?blob(['S',u32(bytes(x).length),x]):
    typeof x==='number'?blob(['I',u32(x)]):
    typeof x==='boolean'?blob(['C',x?'Y':'\0']):
    x instanceof Uint8Array?blob(['R',u32(x.length),x]):x;
  async function array(a){
    const compressed=typeof CompressionStream!=='undefined';
    let data=blob([a]);
    if(compressed) data=await new Response(data.stream().pipeThrough(new CompressionStream('deflate'))).blob();
    return blob([a instanceof Int32Array?'i':'d',u32(a.length),u32(+compressed),u32(data.size),data]);
  }
  // 子ノードを追加し終えた位置をヘッダーへ記入する。
  // 子を持つノードと、値も子も持たないノードは13バイトの終端レコードで閉じる。
  const begin=(name,...values)=>{
    const header=new Uint32Array(3), data=blob(values.map(prop));
    header[1]=values.length; header[2]=data.size;
    put(header); put(new Uint8Array([name.length])); put(bytes(name)); put(data);
    const start=offset;
    return ()=>{if(offset!==start || !values.length) put(new Uint8Array(13));header[0]=offset;};
  };
  const node=(...args)=>begin(...args)();
  const label=(s,type)=>s+'\0\x01'+type;
  const types={int:['int','Integer'],double:['double','Number'],color:['ColorRGB','Color'],
    enum:['enum',''],bool:['bool',''],vector:['Vector3D','Vector'],url:['KString','XRefUrl'],string:['KString',''],object:['object',''],compound:['Compound','']};
  const property=(name,type,...values)=>node('P',name,...types[type],'',...values);
  const fields=o=>{for(const [k,v] of Object.entries(o)) node(k,v);};
  const now=new Date(), app='Arbora';
  // SDK はこの3つ（FileId・CreationTime・フッター先頭の16バイト）の対応を確かめる。
  const FILE_ID=new Uint8Array([40,179,42,235,182,36,204,194,191,200,176,42,169,43,252,241]);
  const TIME_ID='1970-01-01 10:00:00:000';
  const FOOT_ID=new Uint8Array([250,188,171,9,208,200,212,102,177,118,251,131,28,247,38,126]);

  let close=begin('FBXHeaderExtension');
  node('FBXHeaderVersion',1003);node('FBXVersion',7400);node('EncryptionType',0);
  let group=begin('CreationTimeStamp');
  fields({Version:1000,Year:now.getFullYear(),Month:now.getMonth()+1,Day:now.getDate(),
    Hour:now.getHours(),Minute:now.getMinutes(),Second:now.getSeconds(),Millisecond:now.getMilliseconds()});
  group();
  node('Creator',app);
  group=begin('SceneInfo',label('GlobalInfo','SceneInfo'),'UserData');
  node('Type','UserData');node('Version',100);
  let meta=begin('MetaData');node('Version',100);
  for(const key of ['Title','Subject','Author','Keywords','Revision','Comment']) node(key,'');
  meta();
  let props=begin('Properties70');
  property('DocumentUrl','string','/Arbora.fbx');property('SrcDocumentUrl','string','/Arbora.fbx');
  for(const prefix of ['Original','LastSaved']){
    property(prefix,'compound');
    property(prefix+'|ApplicationVendor','string',app);
    property(prefix+'|ApplicationName','string',app);
    property(prefix+'|ApplicationVersion','string','1');
  }
  props();group();close();
  node('FileId',FILE_ID);node('CreationTime',TIME_ID);node('Creator',app);

  close=begin('GlobalSettings');node('Version',1000);
  props=begin('Properties70');
  for(const [key,value] of Object.entries({UpAxis:1,UpAxisSign:1,FrontAxis:2,FrontAxisSign:1,
    CoordAxis:0,CoordAxisSign:1,OriginalUpAxis:1,OriginalUpAxisSign:1}))
    property(key,'int',value);
  property('UnitScaleFactor','double',double(1));
  property('OriginalUnitScaleFactor','double',double(1));
  props();close();

  close=begin('Documents');node('Count',1);
  group=begin('Document',id(1),'Scene','Scene');
  props=begin('Properties70');property('SourceObject','object');property('ActiveAnimStackName','string','');props();
  node('RootNode',id(0));group();close();
  node('References');

  // PBR の各マップをつなぐ FBX のプロパティ。粗さは Blender などと同じく ShininessExponent に置く。
  // FBX の標準マテリアルに AO の欄は無いので、同名のプロパティを足してつなぐ。
  const SLOTS={BaseColor:'DiffuseColor',Normal:'NormalMap',Roughness:'ShininessExponent',AO:'AmbientOcclusion'};
  // 材質は、樹皮の4段階、苔の縁・濃い所・毛、葉・花、インポスター。使う分だけ作る。
  const slots=g=>g.groups?.length ? [...new Set(g.groups.map(x=>x.materialIndex))].sort() : [0];
  const foliage=options.bloom?'Blossoms':'Leaves', textures=options.textures||{}, moss=options.moss;
  const models=options.lods ? options.lods.map(({parts},i)=>({name:'Arbora_LOD'+i,parts})) : [
    {name:'Wood',parts:[{source:wood,mats:FBX_WOODS}]},
    canopy?.count && {name:foliage,parts:[{source:canopy,mats:[foliage]}]},
    moss?.geometry?.index?.count && {name:'Moss',parts:[{source:moss,mats:FBX_MOSS}]}].filter(Boolean);
  const used=[...new Set(models.flatMap(m=>m.parts.flatMap(p=>slots(p.source.geometry).map(i=>p.mats[i]))))];
  const imagesOf=name=>textures[name===foliage ? 'Leaves' : name]||{};
  const colorOf=name=>FBX_BARKS.includes(name) ? options.barkColor : name==='Leaves' ? options.leafColor : name==='Blossoms' ? '#ffe0ea' : '#ffffff';
  const sets=models.length, grouped=options.lods ? 1 : 0;
  // 中身が同じ画像は1枚だけ埋め込み、材質の間で共有する（苔の縁と濃い所、枯れ枝と老木の樹皮）
  const pictures=[], same=(a,b)=>a.length===b.length && a.every((x,i)=>x===b[i]);
  const pictureOf=(name,slot,png)=>{
    let p=pictures.find(p=>p.slot===slot && (p.png===png || same(p.png,png)));
    if(!p) pictures.push(p={slot,png,name:(name==='MossEdge' || name==='MossFull' ? 'Moss' : name)+'_'+slot,id:0});
    return p;
  };
  const maps=used.reduce((n,name)=>n+Object.entries(imagesOf(name)).filter(([k,png])=>png && SLOTS[k] && pictureOf(name,k,png)).length,0);
  close=begin('Definitions');node('Version',100);
  const mats=used.length;
  node('Count',1+sets*2+grouped*2+mats+maps+pictures.length);
  for(const [type,count] of [['GlobalSettings',1],['NodeAttribute',grouped],['Model',sets+grouped],['Geometry',sets],['Material',mats],
    ['Texture',maps],['Video',pictures.length]].filter(([,count])=>count)){
    group=begin('ObjectType',type);node('Count',count);group();
  }
  close();

  const objects=begin('Objects'), links=[];
  let serial=100;
  // 部品（木部・葉・苔・板）を1つのメッシュにまとめて書く
  async function mesh(name,parts,parent){
    const list=parts.map(({source,mats})=>{
      const g=source.geometry, seams=g.userData.junctions?.seamSources, count=source.isInstancedMesh?source.count:1;
      const stride=seams ? g.userData.junctions.controlPoints : g.attributes.position.count, indices=g.index?.array;
      return {source,g,seams,count,stride,indices,corners:indices?.length??stride,mats};
    });
    const sum=f=>list.reduce((n,x)=>n+f(x),0), total=sum(x=>x.stride*x.count), corners=sum(x=>x.corners*x.count);
    const materials=[...new Set(list.flatMap(x=>slots(x.g).map(i=>x.mats[i])))];
    const geom=++serial, model=++serial;
    const end=begin('Geometry',id(geom),label(name,'Geometry'),'Mesh');
    node('GeometryVersion',124);
    const m=new THREE.Matrix4(),nm=new THREE.Matrix3(),v=new THREE.Vector3();
    async function vectors(key,attribute,isNormal){
      const data=new Float64Array(total*3); let at=0;
      for(const {source,g,count,stride} of list){
        m.identity();nm.identity();
        for(let k=0;k<count;k++){
          if(source.isInstancedMesh) source.getMatrixAt(k,m);
          if(isNormal) nm.getNormalMatrix(m);
          for(let j=0;j<stride;j++,at+=3){
            v.fromBufferAttribute(g.attributes[attribute],j);
            if(isNormal) v.applyNormalMatrix(nm);
            else v.applyMatrix4(m).multiplyScalar(100);
            // 端数の桁を落とすと、見た目を変えずに圧縮が効く（位置は約0.04mm、法線は約0.06度の刻み）
            const q=isNormal?1024:256;
            v.set(Math.round(v.x*q)/q,Math.round(v.y*q)/q,Math.round(v.z*q)/q).toArray(data,at);
          }
        }
      }
      node(key,await array(data));
    }
    await vectors('Vertices','position',false);
    const faces=new Int32Array(corners), coordAt=new Int32Array(corners), own=new Int32Array(corners/3), coords=[];
    let f=0, first=0, pool=0;
    for(const {source,g,seams,count,stride,indices,corners:n,mats} of list){
      // UVはどの小枝も同じなので、1つ分だけを書いて番号で参照する。
      // 葉と花の色：画像を色の数だけ縦に並べ、小枝ごとに使う段を選ぶ（頂点カラーは使わない）
      const uv=g.attributes.uv, tones=source.tones, rows=tones?source.toneColors.length:1;
      const slot=new Int32Array(n/3).fill(materials.indexOf(mats[0]));
      for(const {start,count:c,materialIndex} of g.groups??[]) slot.fill(materials.indexOf(mats[materialIndex]),start/3,(start+c)/3);
      for(let k=0;k<count;k++){
        own.set(slot,f/3);
        const shift=pool+(tones?tones[k]*uv.count:0);
        for(let j=0;j<n;j++,f++){
          const w=indices?indices[j]:j, ix=first+k*stride+(seams && w>=stride?seams[w-stride]:w);
          faces[f]=j%3===2 ? ~ix : ix; coordAt[f]=shift+w;
        }
      }
      for(let r=0;r<rows;r++) for(let i=0;i<uv.array.length;i++) coords.push(i%2 ? (uv.array[i]+r)/rows : uv.array[i]);
      first+=stride*count; pool+=uv.count*rows;
    }
    node('PolygonVertexIndex',await array(faces));
    const layers=[], indexed=list.length>1 || list[0].seams || list[0].count>1;
    function layer(kind,title=''){
      const type='LayerElement'+kind;
      layers.push(type);
      const finish=begin(type,0);
      node('Version',101);node('Name',title);
      node('MappingInformationType',kind==='Material'?materials.length>1?'ByPolygon':'AllSame':kind==='UV' && indexed?'ByPolygonVertex':'ByVertice');
      node('ReferenceInformationType',kind==='Material'||(kind==='UV' && indexed)?'IndexToDirect':'Direct');
      return finish;
    }
    let finish=layer('Normal');await vectors('Normals','normal',true);finish();
    finish=layer('UV','UVMap');
    node('UV',await array(Float64Array.from(coords)));
    if(indexed) node('UVIndex',await array(coordAt));
    finish();
    finish=layer('Material');
    node('Materials',await array(materials.length>1?own:new Int32Array(1)));finish();
    finish=begin('Layer',0);node('Version',100);
    for(const type of layers){
      const done=begin('LayerElement');node('Type',type);node('TypedIndex',0);done();
    }
    finish();end();
    const done=begin('Model',id(model),label(name,'Model'),'Mesh');
    node('Version',232);
    props=begin('Properties70');property('DefaultAttributeIndex','int',0);property('InheritType','enum',1);props();
    node('Shading',true);node('Culling','CullingOff');done();
    links.push([model,parent],[geom,model],...materials.map(m=>[material(m),model]));
  }
  const ties=[];
  const made=new Map();
  function material(name){
    if(made.has(name)) return made.get(name);
    // 色は BaseColor の画像に入っている。材質の色を画像に掛けるソフトで二重に暗くならないよう、画像があるときは白にする
    const key=++serial,c=new THREE.Color(imagesOf(name).BaseColor ? '#ffffff' : colorOf(name));
    made.set(name,key);
    const done=begin('Material',id(key),label(name,'Material'),'');
    node('Version',102);node('ShadingModel','phong');
    node('MultiLayer',0);
    const p=begin('Properties70');
    property('DiffuseColor','color',double(c.r),double(c.g),double(c.b));
    property('NormalMap','vector',double(0),double(0),double(0));
    property('Shininess','double',double(2));
    property('ShininessExponent','double',double(2));
    property('AmbientOcclusion','double',double(1));p();done();
    for(const [map,png] of Object.entries(imagesOf(name))) if(png && SLOTS[map]) texture(name+'_'+map,pictureOf(name,map,png),key,SLOTS[map],map==='BaseColor' && imagesOf(name).cutout);
    return key;
  }
  // 埋め込み画像（Video）と、それをマテリアルに貼る Texture。Maya は FBX と同じ場所の .fbm フォルダへ取り出す。
  function texture(name,picture,parent,slot,cutout){
    const file='Arbora_'+picture.name+'.png', key=++serial;
    let done, p;
    if(!picture.id){
      picture.id=++serial;
      done=begin('Video',id(picture.id),label(picture.name,'Video'),'Clip');
      node('Type','Clip');
      p=begin('Properties70');property('Path','url',file);p();
      node('UseMipMap',0);node('Filename',file);node('RelativeFilename',file);node('Content',picture.png);done();
    }
    done=begin('Texture',id(key),label(name,'Texture'),'');
    node('Type','TextureVideoClip');node('Version',202);node('TextureName',label(name,'Texture'));
    p=begin('Properties70');property('UseMaterial','bool',1);p();
    node('Media',label(picture.name,'Video'));node('FileName',file);node('RelativeFilename',file);
    node('ModelUVTranslation',double(0),double(0));node('ModelUVScaling',double(1),double(1));
    node('Texture_Alpha_Source',cutout?'Alpha_Black':'None');node('Cropping',0,0,0,0);done();
    links.push([picture.id,key]);ties.push([key,parent,slot]);
    if(cutout) ties.push([key,parent,'TransparentColor']);   // Blender は、これで A を不透明度につなぐ
  }
  let root=0;
  if(grouped){
    // 段を替える目安：木の高さが、画面の高さの何%より小さくなったら次の段にするか
    const attribute=++serial; root=++serial;
    let done=begin('NodeAttribute',id(attribute),label('Arbora','NodeAttribute'),'LodGroup');
    let p=begin('Properties70');
    property('ThresholdsUsedAsPercentage','bool',1);
    property('Thresholds','compound');property('DisplayLevels','compound');
    options.lods.forEach(({screen},i)=>{ if(screen) property('Thresholds|Level'+i,'double',double(Math.min(100,screen*100))); property('DisplayLevels|Level'+i,'enum',0); });
    p();node('TypeFlags','LodGroup');done();
    done=begin('Model',id(root),label('Arbora','Model'),'LodGroup');
    node('Version',232);
    p=begin('Properties70');property('DefaultAttributeIndex','int',0);property('InheritType','enum',1);p();
    node('Shading',true);node('Culling','CullingOff');done();
    links.push([root,0],[attribute,root]);
  }
  for(const {name,parts} of models){ progress(name==='Wood'?'幹・枝・根':name==='Moss'?'苔':grouped?name.replace('Arbora_',''):'葉・花'); await mesh(name,parts,root); }
  objects();
  close=begin('Connections');
  for(const [child,parent] of links) node('C','OO',id(child),id(parent));
  for(const [child,parent,slot] of ties) node('C','OP',id(child),id(parent),slot);
  close();
  close=begin('Takes');node('Current','');close();
  put(new Uint8Array(13));
  // フッター: 固定の16バイト、16バイト境界までの詰め物と4バイトの0（FBX SDK の出力と同じ並び）。
  put(FOOT_ID);
  put(new Uint8Array(16-offset%16+4));put(u32(7400));put(new Uint8Array(120));
  put(new Uint8Array([248,90,140,106,222,245,217,126,236,233,12,227,117,143,41,11]));
  if(offset>=2**32) throw new Error('FBXのサイズ上限を超えました');
  return blob(parts);
}

// 画面の樹皮・葉のマテリアルから、FBXに埋め込む PBR のマップ（BaseColor・Normal・Roughness・AO）を作る。
// BaseColor は画面と同じ色になるよう色味を掛ける。Normal は OpenGL 形式（緑が上）。
// Roughness と AO は three.js と同じく、それぞれのマップの G と R チャンネルを白黒にする。
async function fbxTextures(mat,tint,rows){
  if(!mat.map) return null;
  await Promise.all([mat.map,mat.normalMap,mat.roughnessMap,mat.aoMap].filter(Boolean).map(t=>t.userData.ready));
  if(!mat.map?.image?.width)return null;
  const pixels=t=>{
    const img=t.image, w=img.width, h=img.height, c=document.createElement('canvas');
    c.width=w;c.height=h;
    const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(img,0,0);
    return g.getImageData(0,0,w,h);
  };
  const png=async data=>{
    const c=document.createElement('canvas');c.width=data.width;c.height=data.height;
    c.getContext('2d').putImageData(data,0,0);
    const b=await new Promise(ok=>c.toBlob(ok,'image/png'));
    return new Uint8Array(await b.arrayBuffer());
  };
  const linear=c=>c<0.04045?c/12.92:((c+0.055)/1.055)**2.4;
  const srgb=c=>c<0.0031308?c*12.92:1.055*c**(1/2.4)-0.055;
  const toLinear=new Float32Array(256).map((_,i)=>linear(i/255));
  let color=pixels(mat.map);
  // 濃淡の段を並べるときは、どの画像も同じ並びに繰り返す。縦が 3072 を超える分は縮める（葉の画像768を、縮めずに4段並べられる大きさ）
  const stack=data=>{
    if(!rows) return data;
    const k=Math.min(1,3072/(data.height*rows.length)), c=document.createElement('canvas'), one=document.createElement('canvas');
    one.width=data.width;one.height=data.height;one.getContext('2d').putImageData(data,0,0);
    c.width=Math.round(data.width*k);c.height=Math.round(data.height*k)*rows.length;
    const g=c.getContext('2d',{willReadFrequently:true});
    for(let r=0;r<rows.length;r++) g.drawImage(one,0,r*c.height/rows.length,c.width,c.height/rows.length);
    return g.getImageData(0,0,c.width,c.height);
  };
  if(rows){
    // 濃淡の段を下から順に並べる（UV の v は画像の下端が 0）
    const all=stack(color), w=all.width, h=all.height/rows.length, data=all.data.slice(0,4*w*h);
    // 紅葉は、葉1枚の中の色の移り変わり（113 の leafTint）も焼き込む
    const strength=mat===leafMat && mat.roughnessMap ? leafTintStrength() : 0, mark=strength>0 ? stack(pixels(mat.roughnessMap)).data : null;
    rows.forEach((c,r)=>{
      const part=Uint8ClampedArray.from(data), at=4*w*h*(rows.length-1-r);
      const tone=[c.r,c.g,c.b];
      for(let i=0;i<part.length;i+=4){
        const one=tone.map((m,j)=>toLinear[data[i+j]]*m), v=mark ? leafTint(one,tone,[mark[i]/255,mark[i+1]/255,mark[i+2]/255],strength) : one;
        for(let j=0;j<3;j++) part[i+j]=255*srgb(Math.min(1,v[j]));
      }
      all.data.set(part,at);
    });
    color=all;
  }
  const d=color.data, k=[tint.r,tint.g,tint.b];
  for(let i=0;i<d.length;i+=4){
    for(let c=0;c<3;c++) d[i+c]=255*srgb(Math.min(1,toLinear[d[i+c]]*k[c]));
    if(!MOSS_MATS.includes(mat)) d[i+3]=255;   // 苔の A は抜き模様
  }
  const gray=(t,channel,scale=1)=>{
    const r=stack(pixels(t)), e=r.data;
    for(let i=0;i<e.length;i+=4){const v=Math.min(255,e[i+channel]*scale);e[i]=e[i+1]=e[i+2]=v;e[i+3]=255;}
    return png(r);
  };
  const out={BaseColor:await png(color)};
  if(mat.normalMap?.image?.width) out.Normal=await png(stack(pixels(mat.normalMap)));
  if(mat.roughnessMap?.image?.width) out.Roughness=await gray(mat.roughnessMap,1,mat.roughness);
  if(mat.aoMap?.image?.width) out.AO=await gray(mat.aoMap,0);
  return out;
}

// 苔の画像。縁の材質だけ、色の画像の A で切り抜く
const mossFiles=async mat=>{ const files=await fbxTextures(mat,mat.color); return files && {...files,cutout:mat.alphaTest>0}; };

// 静止時の木だけを書き出す。地面・人型・風のリグは含めない。
{
  const button=$('fbx');
  // 書き出す前に、細かさを選んで三角形の数を確かめる
  const PRESETS={
    'アップ：花びら・葉の形まで':{lods:false,level:1,amount:1,far:false},
    '近景：手前に置く木':{lods:false,level:2,amount:1,far:false},
    '標準：全身が見える木':{lods:false,level:3,amount:1,far:false},
    '遠景：並木や林の奥':{lods:false,level:4,amount:1,far:true},
    'ゲーム用：LODとインポスターをまとめて':{lods:true,level:3,amount:1,far:false}};
  const choice={preset:'標準：全身が見える木',...PRESETS['標準：全身が見える木'],depth:1};
  let tooMany=false;
  async function choose(){
    const body=K.el('div',{className:'body'}), counts=K.el('p',{className:'sub'}), steps=K.el('table',{className:'lodsteps'}), bloom=P.species==='サクラ' && P.blossom;
    const n=x=>Math.round(x).toLocaleString('ja-JP');
    let turn=0;
    const count=async()=>{
      const mine=++turn, stale=()=>mine!==turn || !body.isConnected, ready=on=>{ const b=body.closest('.askbox')?.querySelector('button.main'); if(b) b.disabled=!on; };
      amountCtl.show(P.leaves && !choice.lods); farCtl.show(!choice.lods); levelCtl.show(P.leaves && !choice.lods).name(bloom?'花の形':'葉の形');
      depthCtl.show(!choice.far && P.roots); steps.hidden=true;
      ready(false);
      try{
        if(choice.lods){
          counts.textContent='LODモデルを作っています…';
          const lods=await exportLods(choice,t=>{ if(!stale()) counts.textContent=t+'…'; }); if(stale()) return;
          tooMany=lods[0].triangles>EXPORT_MAX;
          steps.replaceChildren(K.el('tr',{},...['LOD','ポリゴン数','使い始める距離'].map(textContent=>K.el('th',{textContent}))),...lods.map(l=>
            K.el('tr',{},K.el('td',{textContent:l.name}),K.el('td',{textContent:n(l.triangles)}),K.el('td',{textContent:(l.from<10?+l.from.toFixed(1):Math.round(l.from))+' m'}))));
          steps.hidden=false;
          counts.textContent=tooMany?'LOD0が多すぎて書き出せません。'+n(EXPORT_MAX)+'以下になるよう、ポリゴン数を減らしてください。':
            'LODの数、ポリゴン数、距離は「LOD設定」で変えられます。'+(lodSettings.value.card?'FBX と、インポスターの画像・シェーダー・使い方を、1つの ZIP に入れて保存します。インポスターは、エンジンの側で材質を1つ作る必要があります。':'FBX を ZIP に入れて保存します。');
        }else{
          if(choice.far) counts.textContent='LODモデルを作っています…';
          const c=(await exportParts(choice)).counts; if(stale()) return;
          const all=c.wood+c.canopy+c.moss;
          tooMany=all>EXPORT_MAX;
          counts.textContent='ポリゴン '+n(all)+'（幹・枝・根 '+n(c.wood)+'、葉・花 '+n(c.canopy)+(c.moss?'、苔 '+n(c.moss):'')+'）'+
            (tooMany?'。多すぎて書き出せません。'+n(EXPORT_MAX)+'以下になるよう、形を粗くするか量を減らしてください'
              :all>2e6?'。数が多いため、書き出しに時間がかかり、ファイルも大きくなります':'');
        }
        ready(!tooMany);
      }catch(e){ if(!stale()) counts.textContent='計算できませんでした。'+e.message; }
    };
    // 用途を選ぶと下の項目がまとめて決まる。下を変えたら用途は「自分で選ぶ」になる（LOD の数・ポリゴン数・距離は、「LOD設定」で決めてある値を使う）
    const own='自分で選ぶ', detail=()=>{
      if(!choice.lods) choice.preset=Object.keys(PRESETS).find(k=>Object.entries(PRESETS[k]).every(([f,v])=>choice[f]===v))||own;
      uses.paint(); count();
    };
    const uses=K.el('div',{className:'style',role:'group'}), useButtons=[...Object.keys(PRESETS),own].map(k=>{
      const [name,note]=k.split('：'), b=K.el('button',{type:'button',onclick:()=>{ choice.preset=k; Object.assign(choice,PRESETS[k]??{lods:false}); for(const c of [levelCtl,amountCtl,farCtl]) c.update(); uses.paint(); count(); }},name,note && K.el('small',{textContent:note}));
      uses.append(b); return [b,k];
    });
    uses.paint=()=>{ for(const [b,k] of useButtons) b.setAttribute('aria-pressed',String(k===choice.preset)); };
    uses.setAttribute('aria-label','用途'); uses.paint(); body.append(uses);
    const levelCtl=K.select(body,choice,'level',{label:'葉の形',options:exportShapes(bloom),onChange:detail});
    const amountCtl=K.select(body,choice,'amount',{label:bloom?'花の量':'葉の量',options:EXPORT_AMOUNTS,onChange:detail});
    const farCtl=K.select(body,choice,'far',{label:'幹と枝',options:EXPORT_WOODS,onChange:detail});
    const depthCtl=K.select(body,choice,'depth',{label:'地中の根',options:ROOT_DEPTHS,onChange:count});
    body.append(steps,counts);
    const answer=K.ask('FBXで書き出す',{ok:'書き出す',body});
    count();
    const ok=await answer; turn++;
    return ok && !tooMany;
  }
  button.onclick=async()=>{
    if(!trunk || $('busy').classList.contains('on')) return;
    const message=$('msg'), suffix=['_petal','_close','_near','','_far'];
    const progress=part=>{message.textContent=part+'を書き出し中…';};
    if(P.textures && bark2Name() && !barkMat.map){
      message.textContent='樹皮の材質を準備中です。表示後に再度書き出してください。';
      return;
    }
    if(!await choose() || !trunk || $('busy').classList.contains('on')) return;
    button.disabled=true;
    try{
      const name='Arbora_'+P.seed+(choice.lods?'_LOD':suffix[choice.level]+(choice.amount<1?'_'+Math.round(choice.amount*100):''))+'.fbx';
      const lods=choice.lods ? await exportLods(choice,t=>{message.textContent=t+'…';}) : null, parts=lods ? null : await exportParts(choice);
      progress('テクスチャ');
      const bloom=P.species==='サクラ' && P.blossom, white=new THREE.Color(0xffffff), leafTint=leafLook().drawn ? white : new THREE.Color(P.leafColor), textures={};   // 描いた針葉の画像には、葉の色がもう入っている
      const pieces=lods ? lods.flatMap(l=>l.parts) : [{source:parts.wood,mats:FBX_WOODS},{source:parts.moss,mats:FBX_MOSS},{source:parts.canopy,mats:['Leaves']}].filter(p=>p.source);
      for(const {source,mats} of pieces) for(const m of new Set(source.geometry.groups.length ? source.geometry.groups.map(g=>mats[g.materialIndex]) : [mats[0]])){
        const key=m==='Blossoms' ? 'Leaves' : m;
        if(key in textures) continue;
        const bark=FBX_BARKS.indexOf(m), moss=FBX_MOSS.indexOf(m);
        textures[key]=bark>=0 ? await fbxTextures(BARK_MATS[bark],barkTint()) : moss>=0 ? await mossFiles(MOSS_MATS[moss]) : m==='CutWood' ? await fbxTextures(cutMat,cutMat.color) : m==='DeadBark' ? await fbxTextures(deadMat,barkTint()) : m==='Impostor' ? null : source.cards ? {...await leafCards.files(leafTint,source.toneColors),cutout:true}
          : await fbxTextures(leafMat,source.toneColors ? white : leafTint,source.toneColors);
      }
      let data=await treeFBX(parts?.wood,parts?.canopy,{
        barkColor:P.barkColor,leafColor:'#'+leafTone().getHexString(),bloom,textures,moss:parts?.moss,lods
      },progress);
      // Artifact の中では用意されている保存の仕組みを使う。FBX は受け付けないので、ZIP に入れる
      const downloads=await window.claude?.use?.('downloads')??null, zip=lods || downloads, file=zip ? name.replace(/fbx$/,'zip') : name;
      if(zip){ progress('ZIP'); data=await makeZip({[name]:data,...lods && lodSettings.value.card && await impostorFiles(await impostor.get(true))}); }
      if(downloads) await downloads.save({filename:file,data});
      else{
        const a=document.createElement('a'),url=URL.createObjectURL(data);
        a.href=url;a.download=file;document.body.appendChild(a);a.click();a.remove();
        setTimeout(()=>URL.revokeObjectURL(url),60000);
      }
      message.textContent=file+(downloads?' を保存しました':' のダウンロードを開始しました')+'（静止メッシュ'+
        (textures.Bark||textures.Leaves?'・テクスチャ埋め込み':'')+'）';
    }catch(e){
      message.textContent=e?.code==='declined' ? '保存を取り消しました。' : 'FBXの書き出しに失敗しました。'+e.message;
    }finally{button.disabled=false;}
  };
}
