// 成長後の節点を整形する。親子関係、枝の径、葉を付ける節は変えない。
function saveLeafRest(T){
  T.leafRest={};
  for(const name of ['px','py','pz','dx','dy','dz']) T.leafRest[name]=T[name].slice();
}
function sculptTree(T,p){
  const {heightScale:h=1,widthScale:w=1,crownDepth:d=1,branchDrop:drop=0}=p;
  if(h===1 && w===1 && d===1 && drop===0) return;
  const {px,py,pz,par,cont,n,rad}=T;
  const top=py.reduce((a,b)=>Math.max(a,b),0);
  if(top<=0) return;
  saveLeafRest(T);
  const rest=T.leafRest;
  const lock=Math.min(top*0.13,Math.max(0.25,1.65*rad[0]));
  const span=top-lock;
  const stem=new Uint8Array(n), anchor=new Int32Array(n);
  for(let i=0;i>=0;i=cont[i]) stem[i]=1;
  // 樹冠の厚みは高さの中間域で変え、頂点と根張りは固定する。
  for(let i=1;i<n;i++){
    const q=par[i];
    anchor[i]=stem[i]?i:anchor[q];
    const t=Math.max(0,(py[i]-lock)/span);
    const influence=THREE.MathUtils.smoothstep(t,0,0.22);
    const a=anchor[i], reach=Math.hypot(px[i]-rest.px[a],pz[i]-rest.pz[a]);
    const offset=drop*reach*0.27*influence*(1-t*t);
    const y=span*t*(1+1.8*(1-d)*t*(1-t));
    // 枝先を地面や樹頂へ押し込まないよう、上下の余白で変位を制限。
    const room=offset>0 ? y : span-y;
    const sag=room>1e-8 ? room*Math.tanh(offset/room) : 0;
    if(t>0 && (h!==1 || d!==1 || drop!==0))
      py[i]=lock+(y-sag)*(top*h-lock)/span;
    // スギの低い横枝にも幅を反映。幹の根元では変位をゼロにする。
    const horizontal=THREE.MathUtils.smoothstep(reach,0,Math.max(0.15,lock));
    const scale=1+(w-1)*Math.max(horizontal,influence);
    px[i]*=scale; pz[i]*=scale;
    const x=px[i]-px[q],dy=py[i]-py[q],z=pz[i]-pz[q],len=Math.hypot(x,dy,z)||1;
    T.dx[i]=x/len; T.dy[i]=dy/len; T.dz[i]=z/len;
  }
}
