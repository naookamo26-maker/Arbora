// FBX 7.4 binary, Y-up, centimetres. 静止メッシュをブラウザ内で生成する。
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
    typeof x==='number'?blob(['I',u32(x)]):x;
  async function array(a){
    const compressed=typeof CompressionStream!=='undefined';
    let data=blob([a]);
    if(compressed) data=await new Response(data.stream().pipeThrough(new CompressionStream('deflate'))).blob();
    return blob([a instanceof Int32Array?'i':'d',u32(a.length),u32(+compressed),u32(data.size),data]);
  }
  // 子ノードを追加し終えた位置をヘッダーへ記入する。
  const begin=(name,...values)=>{
    const header=new Uint32Array(3), data=blob(values.map(prop));
    header[1]=values.length; header[2]=data.size;
    put(header); put(new Uint8Array([name.length])); put(bytes(name)); put(data);
    const start=offset;
    return ()=>{if(offset!==start) put(new Uint8Array(13));header[0]=offset;};
  };
  const node=(...args)=>begin(...args)();
  const label=(s,type)=>s+'\0\x01'+type;
  const property=(name,type,...values)=>node('P',name,type,type==='int'?'Integer':'','',...values);
  let close=begin('FBXHeaderExtension');
  node('FBXHeaderVersion',1003);node('FBXVersion',7400);node('Creator','Arbora');close();
  close=begin('GlobalSettings');node('Version',1000);
  let props=begin('Properties70');
  for(const [key,value] of Object.entries({UpAxis:1,UpAxisSign:1,FrontAxis:2,FrontAxisSign:1,CoordAxis:0,CoordAxisSign:1}))
    property(key,'int',value);
  property('UnitScaleFactor','Number',double(1));props();close();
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
    node('Version',232);node('Properties70');node('Culling','CullingOff');done();
    links.push([model,0],[geom,model],[material,model]);
  }
  function material(name,hex){
    const key=++serial,c=new THREE.Color(hex);
    const done=begin('Material',id(key),label(name,'Material'),'');
    node('Version',102);node('ShadingModel','phong');
    const p=begin('Properties70');
    property('DiffuseColor','Color',double(c.r),double(c.g),double(c.b));
    property('Shininess','Number',double(2));p();done();
    return key;
  }
  const bark=material('Bark',options.barkColor);
  await mesh('Wood',wood,1,bark);
  if(canopy?.count){
    const title=options.bloom?'Blossoms':'Leaves';
    const green=material(title,options.bloom?'#ffe0ea':options.leafColor);
    progress('葉・花');
    await mesh(title,canopy,canopy.count,green);

  }
  objects();
  close=begin('Connections');
  for(const [child,parent] of links) node('C','OO',id(child),id(parent));
  close();put(new Uint8Array(13));
  put(new Uint8Array([250,188,171,9,208,200,212,102,177,118,251,131,28,247,38,126]));
  put(new Uint8Array(16-offset%16+4));put(u32(7400));put(new Uint8Array(120));
  put(new Uint8Array([248,90,140,106,222,245,217,126,236,233,12,227,117,143,41,11]));
  if(offset>=2**32) throw new Error('FBXのサイズ上限を超えました');
  return blob(parts);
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
      progress('幹・枝・根');
      const data=await treeFBX(trunk,leaves,{
        barkColor:P.barkColor,leafColor:P.leafColor,bloom:P.species==='サクラ' && P.blossom
      },progress);
      const a=document.createElement('a'),url=URL.createObjectURL(data);
      a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      message.textContent=name+' のダウンロードを開始しました（静止メッシュ）';
    }catch(e){
      message.textContent='FBXの書き出しに失敗しました。'+e.message;
    }finally{button.disabled=false;}
  };
}
