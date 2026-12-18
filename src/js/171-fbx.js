// FBX 7.4 binary, Y-up, centimetres. 静止メッシュをブラウザ内で生成する。
// Maya などが使う Autodesk FBX SDK は、Blender の書き出しより厳しく構造を確かめる。
// FileId・CreationTime・フッターの組み合わせ（SDK が照合する固定値）、ヘッダーの SceneInfo、
// Documents・References・Definitions・Takes、空ノードの終端レコードを省かないこと。
// options.textures = {Bark:{BaseColor,Normal,Roughness,AO}, Leaves:{…}} の PNG（Uint8Array）は
// 一般的な PBR の1枚ずつの構成で Video の Content に埋め込み、Texture をマテリアルのプロパティへつなぐ。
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

  // 葉・花のインスタンスが無ければ、モデル・ジオメトリ・マテリアルは1組だけ。
  const sets=canopy?.count?2:1, textures=options.textures||{};
  const maps=Object.entries(textures).filter(([key,m])=>m && (key==='Bark' || sets>1 && !options.bloom))
    .reduce((n,[,m])=>n+Object.values(m).filter(Boolean).length,0);
  close=begin('Definitions');node('Version',100);node('Count',1+sets*3+maps*2);
  for(const [type,count] of [['GlobalSettings',1],['Model',sets],['Geometry',sets],['Material',sets],
    ['Texture',maps],['Video',maps]].filter(([,count])=>count)){
    group=begin('ObjectType',type);node('Count',count);group();
  }
  close();

  const objects=begin('Objects'), links=[];
  let serial=100;
  async function mesh(name,source,count,material){
    const g=source.geometry,{position,normal,uv,color}=g.attributes;
    const seams=g.userData.junctions?.seamSources;
    const stride=seams ? g.userData.junctions.controlPoints : position.count, total=stride*count;
    const indices=g.index?.array, corners=indices?.length??stride;
    const geom=++serial, model=++serial;
    const end=begin('Geometry',id(geom),label(name,'Geometry'),'Mesh');
    node('GeometryVersion',124);
    const m=new THREE.Matrix4(),nm=new THREE.Matrix3(),v=new THREE.Vector3(),tint=new THREE.Color();
    async function vectors(key,attribute,isNormal){
      const data=new Float64Array(total*3);
      for(let k=0;k<count;k++){
        if(source.isInstancedMesh) source.getMatrixAt(k,m);
        if(isNormal) nm.getNormalMatrix(m);
        for(let j=0;j<stride;j++){
          v.fromBufferAttribute(attribute,j);
          if(isNormal) v.applyNormalMatrix(nm);
          else v.applyMatrix4(m).multiplyScalar(100);
          v.toArray(data,(k*stride+j)*3);
        }
      }
      node(key,await array(data));
    }
    await vectors('Vertices',position,false);
    const faces=new Int32Array(count*corners);
    for(let k=0;k<count;k++) for(let j=0;j<corners;j++){
      const v=indices?indices[j]:j;
      const ix=k*stride+(seams && v>=stride?seams[v-stride]:v);
      faces[k*corners+j]=j%3===2 ? ~ix : ix;
    }
    node('PolygonVertexIndex',await array(faces));
    const layers=[];
    function layer(kind,title=''){
      const type='LayerElement'+kind;
      layers.push(type);
      const finish=begin(type,0);
      node('Version',101);node('Name',title);
      node('MappingInformationType',kind==='Material'?'AllSame':kind==='UV' && seams?'ByPolygonVertex':'ByVertice');
      node('ReferenceInformationType',kind==='Material'||(kind==='UV' && seams)?'IndexToDirect':'Direct');
      return finish;
    }
    let finish=layer('Normal');await vectors('Normals',normal,true);finish();
    if(uv){
      finish=layer('UV','UVMap');
      if(seams){
        node('UV',await array(new Float64Array(uv.array)));
        node('UVIndex',await array(new Int32Array(indices)));
      }else{
        const coords=new Float64Array(total*2);
        for(let k=0;k<count;k++) coords.set(uv.array,k*stride*2);
        node('UV',await array(coords));
      }
      finish();
    }
    finish=layer('Color','Color');
    const colors=new Float64Array(total*4);
    for(let k=0;k<count;k++){
      if(source.instanceColor) source.getColorAt(k,tint);
      else tint.set(options.barkColor);
      for(let j=0;j<stride;j++){
        const b=(k*stride+j)*4;
        colors[b]=tint.r*(color?.getX(j)??1);
        colors[b+1]=tint.g*(color?.getY(j)??1);
        colors[b+2]=tint.b*(color?.getZ(j)??1);
        colors[b+3]=1;
      }
    }
    node('Colors',await array(colors));finish();
    finish=layer('Material');node('Materials',await array(new Int32Array([0])));finish();
    finish=begin('Layer',0);node('Version',100);
    for(const type of layers){
      const done=begin('LayerElement');node('Type',type);node('TypedIndex',0);done();
    }
    finish();end();
    const done=begin('Model',id(model),label(name,'Model'),'Mesh');
    node('Version',232);
    props=begin('Properties70');property('DefaultAttributeIndex','int',0);property('InheritType','enum',1);props();
    node('Shading',true);node('Culling','CullingOff');done();
    links.push([model,0],[geom,model],[material,model]);
  }
  const ties=[];
  function material(name,hex,images){
    const key=++serial,c=new THREE.Color(hex);
    const done=begin('Material',id(key),label(name,'Material'),'');
    node('Version',102);node('ShadingModel','phong');
    node('MultiLayer',0);
    const p=begin('Properties70');
    property('DiffuseColor','color',double(c.r),double(c.g),double(c.b));
    property('NormalMap','vector',double(0),double(0),double(0));
    property('Shininess','double',double(2));
    property('ShininessExponent','double',double(2));
    property('AmbientOcclusion','double',double(1));p();done();
    for(const [map,png] of Object.entries(images||{})) if(png) texture(name+'_'+map,png,key,SLOTS[map]);
    return key;
  }
  // PBR の各マップをつなぐ FBX のプロパティ。粗さは Blender などと同じく ShininessExponent に置く。
  // FBX の標準マテリアルに AO の欄は無いので、同名のプロパティを足してつなぐ。
  const SLOTS={BaseColor:'DiffuseColor',Normal:'NormalMap',Roughness:'ShininessExponent',AO:'AmbientOcclusion'};
  // 埋め込み画像（Video）と、それをマテリアルに貼る Texture。Maya は FBX と同じ場所の .fbm フォルダへ取り出す。
  function texture(name,png,parent,slot){
    const file='Arbora_'+name+'.png', video=++serial, key=++serial;
    let done=begin('Video',id(video),label(name,'Video'),'Clip');
    node('Type','Clip');
    let p=begin('Properties70');property('Path','url',file);p();
    node('UseMipMap',0);node('Filename',file);node('RelativeFilename',file);node('Content',png);done();
    done=begin('Texture',id(key),label(name,'Texture'),'');
    node('Type','TextureVideoClip');node('Version',202);node('TextureName',label(name,'Texture'));
    p=begin('Properties70');property('UseMaterial','bool',1);p();
    node('Media',label(name,'Video'));node('FileName',file);node('RelativeFilename',file);
    node('ModelUVTranslation',double(0),double(0));node('ModelUVScaling',double(1),double(1));
    node('Texture_Alpha_Source','None');node('Cropping',0,0,0,0);done();
    links.push([video,key]);ties.push([key,parent,slot]);
  }
  const bark=material('Bark',options.barkColor,textures.Bark);
  await mesh('Wood',wood,1,bark);
  if(canopy?.count){
    const title=options.bloom?'Blossoms':'Leaves';
    const green=material(title,options.bloom?'#ffe0ea':options.leafColor,options.bloom?null:textures.Leaves);
    progress('葉・花');
    await mesh(title,canopy,canopy.count,green);

  }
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
async function fbxTextures(mat,tint){
  if(!mat.map) return null;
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
  const color=pixels(mat.map), d=color.data, k=[tint.r,tint.g,tint.b];
  for(let i=0;i<d.length;i+=4){
    for(let c=0;c<3;c++) d[i+c]=255*srgb(Math.min(1,toLinear[d[i+c]]*k[c]));
    d[i+3]=255;
  }
  const gray=(t,channel,scale=1)=>{
    const r=pixels(t), e=r.data;
    for(let i=0;i<e.length;i+=4){const v=Math.min(255,e[i+channel]*scale);e[i]=e[i+1]=e[i+2]=v;e[i+3]=255;}
    return png(r);
  };
  const out={BaseColor:await png(color)};
  if(mat.normalMap) out.Normal=await png(pixels(mat.normalMap));
  if(mat.roughnessMap) out.Roughness=await gray(mat.roughnessMap,1,mat.roughness);
  if(mat.aoMap) out.AO=await gray(mat.aoMap,0);
  return out;
}

// デスクトップで静止時の木だけを書き出す。地面・人型・風のリグは含めない。
{
  const button=$('fbx');
  const desktop=matchMedia('(any-pointer: fine)');
  const update=()=>{button.hidden=!desktop.matches;};
  desktop.addEventListener('change',update);
  update();
  button.onclick=async()=>{
    if(!trunk || $('busy').classList.contains('on')) return;
    const message=$('msg'), name='Arbora_'+P.seed+'.fbx';
    const progress=part=>{message.textContent=part+'を書き出し中…';};
    button.disabled=true;
    try{
      progress('テクスチャ');
      const bloom=P.species==='サクラ' && P.blossom;
      const textures={Bark:await fbxTextures(barkMat,barkTint()),
        Leaves:bloom ? null : await fbxTextures(leafMat,new THREE.Color(P.leafColor))};
      progress('幹・枝・根');
      const data=await treeFBX(trunk,leaves,{
        barkColor:P.barkColor,leafColor:P.leafColor,bloom,textures
      },progress);
      const a=document.createElement('a'),url=URL.createObjectURL(data);
      a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      message.textContent=name+' のダウンロードを開始しました（静止メッシュ'+
        (textures.Bark||textures.Leaves?'・テクスチャ埋め込み':'')+'）';
    }catch(e){
      message.textContent='FBXの書き出しに失敗しました。'+e.message;
    }finally{button.disabled=false;}
  };
}
