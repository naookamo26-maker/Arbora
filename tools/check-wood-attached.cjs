// 出来上がった木部の面で、宙に浮いた枝と、付け根や曲がりで細りすぎた枝がないことを確認する。
// 使い方：node tools/check-wood-attached.cjs [樹種,シード,樹齢[,幹の太さ] ...]
const assert=require('node:assert/strict'), fs=require('node:fs'), THREE=require('three');
const dir=__dirname+'/../src/js/';
const code=fs.readdirSync(dir).filter(n=>/^0[1-8]/.test(n)).sort().map(n=>fs.readFileSync(dir+n,'utf8')).join('\n');
const app=new Function('THREE','watch',code+`
const join=trunkJunctions;
trunkJunctions=function(pos,nor,idx,trunk,limbs,channels){
  const stats=join(pos,nor,idx,trunk,limbs,channels);
  watch(limbs.filter(g=>!g.root),pos);
  return stats;
};
return {P,speciesDefaults,derive,generate,windRigOf,buildBranches};`)(THREE,(limbs,pos)=>measure(limbs,pos));

// 一体の面に入る枝：断面の輪ごとに、周りの長さから求めた太さを樹形の太さと比べる
let slim=[], mouths=[];
function measure(limbs,pos){
  // 幹や親枝に開けたつなぎ口の太さ。枝よりずっと細いと、付け根が糸のようにくびれる
  for(const g of limbs) if(g.rs[g.first]>=.08) mouths.push({ratio:g.mouth,r:g.rs[g.first],at:g.pts[g.first].toArray().map(v=>+v.toFixed(2))});
  for(const g of limbs){
    if(!g.at || g.rs[g.first]<.012) continue;
    let worst=1, where=0;
    for(let i=g.first+1;i<g.last;i++){
      if(g.pts[i].distanceTo(g.pts[g.first])<g.rs[g.first]) continue;   // 親の面へ溶け込む所
      let area=new THREE.Vector3();
      const at=j=>new THREE.Vector3().fromArray(pos,3*g.at(i,j));
      const c=at(0).multiplyScalar(0); for(let j=0;j<g.seg;j++) c.addScaledVector(at(j),1/g.seg);
      for(let j=0;j<g.seg;j++) area.add(at(j).sub(c).cross(at(j+1).sub(c)));
      const r=Math.sqrt(area.length()/(g.seg*Math.sin(2*Math.PI/g.seg)))/g.rs[i];
      if(r<worst){ worst=r; where=i; }
    }
    slim.push({ratio:worst,r:g.rs[g.first],at:g.pts[where].toArray().map(v=>+v.toFixed(2))});
  }
}

// 木部を連結した部分に分け、面どうしが交わるか2mm以内にあればつながっているとみなす
function floating(geometry){
  const q=geometry.attributes.position.array, ix=geometry.index.array, n=q.length/3, faces=ix.length/3;
  const same=new Map(), weld=new Int32Array(n);
  for(let i=0;i<n;i++){
    const k=Math.round(q[3*i]*1e5)+','+Math.round(q[3*i+1]*1e5)+','+Math.round(q[3*i+2]*1e5), v=same.get(k);
    if(v===undefined) same.set(k,weld[i]=i); else weld[i]=v;
  }
  const up=Int32Array.from({length:n},(_,i)=>i);
  const find=a=>{ while(up[a]!==a) a=up[a]=up[up[a]]; return a; };
  for(let i=0;i<ix.length;i+=3){ const a=find(weld[ix[i]]); up[find(weld[ix[i+1]])]=a; up[find(weld[ix[i+2]])]=a; }
  const part=new Int32Array(faces), parts=[], index=new Map();
  for(let f=0;f<faces;f++){
    const root=find(weld[ix[3*f]]);
    if(!index.has(root)){ index.set(root,parts.length); parts.push([]); }
    parts[part[f]=index.get(root)].push(f);
  }
  const main=parts.reduce((b,p,i)=>p.length>parts[b].length?i:b,0);
  const C=.1, grid=new Map(), cell=v=>Math.floor(v/C)+4096, key=(x,y,z)=>(x*8192+y)*8192+z;
  for(let f=0;f<faces;f++){
    const v=[0,1,2].map(j=>3*ix[3*f+j]);
    const lo=[0,1,2].map(k=>cell(Math.min(q[v[0]+k],q[v[1]+k],q[v[2]+k])-.002)), hi=[0,1,2].map(k=>cell(Math.max(q[v[0]+k],q[v[1]+k],q[v[2]+k])+.002));
    for(let x=lo[0];x<=hi[0];x++) for(let y=lo[1];y<=hi[1];y++) for(let z=lo[2];z<=hi[2];z++){
      const k=key(x,y,z), g=grid.get(k); if(g) g.push(f); else grid.set(k,[f]);
    }
  }
  const joined=Int32Array.from(parts.keys()), top=a=>{ while(joined[a]!==a) a=joined[a]=joined[joined[a]]; return a; };
  const tri=new THREE.Triangle(), p=new THREE.Vector3(), e=new THREE.Vector3(), hit=new THREE.Vector3(), ray=new THREE.Ray();
  parts.forEach((list,own)=>{
    if(own===main) return;
    const seen=new Set();
    for(const f of list) for(let j=0;j<3;j++){
      const a=ix[3*f+j], b=ix[3*f+(j+1)%3], s=Math.min(weld[a],weld[b])*n+Math.max(weld[a],weld[b]);
      if(seen.has(s)) continue;
      seen.add(s);
      p.fromArray(q,3*a); e.fromArray(q,3*b).sub(p); const L=e.length(); if(L<1e-7) continue;
      ray.origin.copy(p); ray.direction.copy(e).divideScalar(L);
      const cells=new Set(), m=Math.ceil(L/(C*.2));
      for(let t=0;t<=m;t++) cells.add(key(cell(p.x+e.x*t/m),cell(p.y+e.y*t/m),cell(p.z+e.z*t/m)));
      for(const k of cells) for(const o of grid.get(k)||[]){
        if(part[o]===own || top(part[o])===top(own)) continue;
        tri.a.fromArray(q,3*ix[3*o]); tri.b.fromArray(q,3*ix[3*o+1]); tri.c.fromArray(q,3*ix[3*o+2]);
        if((ray.intersectTriangle(tri.a,tri.b,tri.c,false,hit) && hit.distanceTo(p)<=L) || tri.closestPointToPoint(p,hit).distanceTo(p)<.002)
          joined[top(part[o])]=top(own);
      }
    }
  });
  const lost=new Map();
  parts.forEach((list,i)=>{ if(top(i)!==top(main)){ const k=top(i); lost.set(k,[...(lost.get(k)||[]),...list]); } });
  // 太い幹の中にすっかり埋まった小枝は外から見えないので、浮きに数えない（真上へ見て、表と裏の面の数を比べる）
  const buried=v=>{
    const x=q[3*v]+1.1e-5, y=q[3*v+1], z=q[3*v+2]+1.7e-5; let wind=0;
    for(const f of parts[main]){
      const a=3*ix[3*f], b=3*ix[3*f+1], c=3*ix[3*f+2];
      const ux=q[b]-q[a], uz=q[b+2]-q[a+2], vx=q[c]-q[a], vz=q[c+2]-q[a+2], D=ux*vz-uz*vx; if(Math.abs(D)<1e-14) continue;
      const s=((x-q[a])*vz-(z-q[a+2])*vx)/D, t=(ux*(z-q[a+2])-uz*(x-q[a]))/D; if(s<0 || t<0 || s+t>1) continue;
      if(q[a+1]+s*(q[b+1]-q[a+1])+t*(q[c+1]-q[a+1])>y) wind+=D<0 ? 1 : -1;
    }
    return wind!==0;
  };
  return [...lost.values()].filter(list=>!list.slice(0,40).every(f=>buried(ix[3*f]))).map(list=>{
    const box=new THREE.Box3(); for(const f of list) for(let j=0;j<3;j++) box.expandByPoint(p.fromArray(q,3*ix[3*f+j]));
    return {size:+box.getSize(e).length().toFixed(2),at:box.getCenter(hit).toArray().map(v=>+v.toFixed(2))};
  }).sort((a,b)=>b.size-a.size);
}

const list=process.argv.slice(2).length ? process.argv.slice(2) :
  ['サクラ,7784,100','サクラ,17,70','サクラ,5,35','サクラ,7,20','サクラ,17,20','サクラ,1423,99','マツ,17,60','マツ,7,20','スギ,7,20','モミジ,12,50','モミジ,7,20','モミジ,7,100','ケヤキ,12,60',
   'ケヤキ,5,20','ケヤキ,7,20','ケヤキ,12,20','ケヤキ,60,20','ケヤキ,7079,35','ケヤキ,7,35,0.6','ケヤキ,17,35,0.6',
   // 幹の太さ・曲がり・節を動かした設定。枝の付け根が場所を取り合いやすい
   'サクラ,7784,50,1.52,.09,1.44','サクラ,7784,80,1.8,.09,1.44'];
let failed=0;
for(const item of list){
  const [species,seed,age,thick,bend=.5,knobby]=item.split(',');
  const p=app.derive({...app.P,...app.speciesDefaults(species),species,seed:+seed,age:+age,breakage:true,...(thick ? {trunkThick:+thick,trunkBend:+bend,...(knobby ? {knobby:+knobby} : {})} : {})});
  const tree=app.generate(p); tree.rig=app.windRigOf(tree);
  slim=[]; mouths=[];
  const lost=floating(app.buildBranches(tree,p,{barkStages:true}));
  const thin=slim.filter(s=>s.ratio<.7).sort((a,b)=>a.ratio-b.ratio);
  const tight=mouths.filter(m=>!(m.ratio>=.6));
  console.log(species,seed,age,thick ? '太さ'+thick : '','細いつなぎ口',tight.length+'/'+mouths.length,'浮いた枝',lost.length,'細りすぎ',thin.length+'/'+slim.length,'最小',Math.min(1,...slim.map(s=>s.ratio)).toFixed(2));
  if(lost.length || thin.length || tight.length){ failed++; console.log(JSON.stringify({tight:tight.slice(0,5),lost:lost.slice(0,5),thin:thin.slice(0,5)})); }
}
assert.equal(failed,0,'枝が宙に浮いているか、付け根が細りすぎています');
