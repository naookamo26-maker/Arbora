/* ---------- 地面の表示 ----------
   緩い傾斜と短い起伏。見るためだけのもので、木と根の形には関わらない（ゲームに置く先の地形は、この画面とは違うため）。
   幹の根元と遠景は高さ0のまま。単位は m */
function groundHeight(p){
  const k=p.groundRelief??0, a=p.seed*.73, smooth=THREE.MathUtils.smoothstep;
  if(!k) return null;
  return (x,z)=>{
    const r=Math.hypot(x,z);
    const u=x*Math.cos(a)+z*Math.sin(a), v=z*Math.cos(a)-x*Math.sin(a);
    return k*smooth(r,.18,1.5)*(1-smooth(r,5,8))*
      (.16*Math.sin(.84*u)+.067*Math.sin(2.8*v+a)*Math.cos(1.7*u)+.025*Math.sin(4*u+2*v));
  };
}
function surfaceGeometry(height){
  // 起伏が消える8mまでは10cm刻み。外側は同じ境界頂点から四角い帯を広げる。
  // 10cm幅の面を一度に1500mまで引き伸ばさず、斜めからのUV補間を安定させる。
  const n=height?160:16, stride=n+1;
  const g=new THREE.PlaneGeometry(16,16,n,n);
  const pos=Array.from(g.attributes.position.array), idx=Array.from(g.index.array);
  for(let i=0;i<pos.length;i+=3){
    const x=pos[i], z=-pos[i+1];
    pos[i+1]=height?.(x,z)??0;
    pos[i+2]=z;
  }
  let rim=[];
  for(let i=0;i<n;i++) rim.push(i);
  for(let i=0;i<n;i++) rim.push(n+i*stride);
  for(let i=0;i<n;i++) rim.push(n*stride+n-i);
  for(let i=0;i<n;i++) rim.push((n-i)*stride);
  const inner=rim;
  for(let step=1;step<=18;step++){
    const scale=(1500/8)**(step/18);
    const next=inner.map(v=>{
      const id=pos.length/3;
      pos.push(pos[3*v]*scale,0,pos[3*v+2]*scale);
      return id;
    });
    for(let i=0;i<rim.length;i++){
      const j=(i+1)%rim.length;
      idx.push(rim[i],rim[j],next[i],next[i],rim[j],next[j]);
    }
    rim=next;
  }
  const uv=[];
  for(let i=0;i<pos.length;i+=3) uv.push(pos[i]/4,-pos[i+2]/4);
  g.setIndex(idx);
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  return g;
}
// 起伏に合わせて、地面と人を置き直す（130 の rebuild と、画面の「地面の起伏」から呼ぶ）
function syncGround(p){
  const height=groundHeight(p), key=height ? p.seed+','+p.groundRelief : 'flat';
  if(ground.userData.surface!==key){
    ground.userData.surface=key;
    const g=surfaceGeometry(height);
    ground.geometry.dispose();
    ground.geometry=g;
  }
  person.position.y=height?.(person.position.x,person.position.z)??0;
}
