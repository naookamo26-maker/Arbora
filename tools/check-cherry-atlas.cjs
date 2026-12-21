const fs=require('node:fs'),assert=require('node:assert/strict'),THREE=require('three');
const dir=__dirname+'/../src/js/';
const code=fs.readdirSync(dir).filter(n=>/^0[1-8]/.test(n)).sort().map(n=>fs.readFileSync(dir+n,'utf8')).join('\n');
const {P,speciesDefaults,derive,generate,windRigOf,buildBranches,woodRenderUV,woodDisplayGeometry,BARK2}=new Function('THREE',code+'\nreturn {P,speciesDefaults,derive,generate,windRigOf,buildBranches,woodRenderUV,woodDisplayGeometry,BARK2}')(THREE);
const sakura='\u30b5\u30af\u30e9',{width,height,pad,tiles}=BARK2.atlas;
const solid=(r,g,b)=>{const d=new Uint8ClampedArray(4*4*4);for(let i=0;i<d.length;i+=4)d.set([r,g,b,255],i);return d};
const src=[0,1,2].map(k=>({R:4,C:solid(30+70*k,80,90),N:solid(127,127,255),O:solid(220,90+20*k,128)}));
const pack=BARK2.packCherry(src);
assert.equal(pack.R,width);assert.equal(pack.H,height);
for(const [k,{left,span}] of tiles.entries())for(const x of [left,left+pad,left+span-1])for(const y of [0,pad,height-1]){
 const i=4*(y*width+x);assert.equal(pack.C[i],30+70*k);assert.equal(pack.O[i+1],90+20*k);
}
const cases=[[7784,50,{}],[42,60,{}],[17,25,{}],[42,1,{}],[42,60,{rootExpose:.45,rootEdits:[{seed:42,slot:0,angle:20,length:120,lift:12,thickness:110,bend:14,burial:5}]}]];
const more=[[12,35,{}],[7,15,{}],[7,45,{}],[7,70,{}],[42,45,{}],[17,5,{}],[12,35,{roots:false,barkRelief:0}],[42,45,{rootSurface:'rock'}]];
for(const [seed,age,extra] of process.argv.includes('--extra')?more:cases){
 const p=derive({...P,...speciesDefaults(sakura),species:sakura,seed,age,breakage:true,...extra}),t=generate(p);t.rig=windRigOf(t);
 const g=buildBranches(t,p),raw=g.userData.barkScore;assert.equal(raw.length,g.attributes.position.count);assert.ok(raw.every(Number.isFinite));
 woodRenderUV(g);
 const before=g.attributes.position.array,origI=g.index.array,oldCount=g.attributes.position.count,controls=g.userData.junctions?.controlPoints??oldCount;
 woodDisplayGeometry(g);
 const a=g.userData.barkAtlas,ix=g.index.array,uv=g.attributes.uv.array,rep=a.repeat,position=g.attributes.position.array;
 assert.equal(a.previous,oldCount);assert.ok(ix.length>=origI.length);assert.ok(ix.length-origI.length<180);assert.equal(a.counts.reduce((x,y)=>x+y,0),ix.length/3);
 assert.ok(Object.values(g.attributes).every(v=>v.array.every(Number.isFinite)));assert.ok(rep.every(Number.isFinite));assert.ok(ix.every(i=>i<g.attributes.position.count));
 for(let i=0;i<controls*3;i++)assert.equal(position[i],before[i],'original control position moved');
 let newZero=0;
 for(let i=0;i<ix.length;i+=3){const tri=[ix[i],ix[i+1],ix[i+2]],a0=tri[0],k=uv[2*a0]<.25?0:uv[2*a0]<.5?1:2,{left,span,size}=tiles[k];
  for(const j of tri){const x=uv[2*j]*width,y=uv[2*j+1]*height;assert.ok(x>=left+pad-.001&&x<=left+span-pad+.001&&y>=pad-.001&&y<=height-pad+.001,'atlas guard');}
  for(const j of tri.slice(1))for(let c=0;c<2;c++)assert.ok(Math.abs((uv[2*j+c]-uv[2*a0+c])*(c?height:width)-(rep[2*j+c]-rep[2*a0+c])*size)<.004,'UV texel density not preserved');
  const ar=r=>(r[2*tri[1]]-r[2*a0])*(r[2*tri[2]+1]-r[2*a0+1])-(r[2*tri[1]+1]-r[2*a0+1])*(r[2*tri[2]]-r[2*a0]);
  const d=ar(uv),dr=ar(rep);assert.ok(d*dr>=0,'UV winding');if(d===0&&Math.abs(dr)>1e-10)newZero++;
  if(!a.splits)for(let j=0;j<3;j++)for(let c=0;c<3;c++)assert.equal(position[3*tri[j]+c],before[3*origI[i+j]+c]);
 }
 assert.equal(newZero,0,'new UV degeneracy');
 console.log(seed,age,'vertices',oldCount,'->',g.attributes.position.count,'faces',origI.length/3,'->',ix.length/3,'splits',a.splits,'stages',a.counts);
}
console.log('Cherry atlas: preserved geometry, repeating UV scale and stage guard OK');
