// 根の骨組み（055 の growRoots）。画面の地面に左右されず、糸のように細くならず、横や上へ折れないことを、全樹種×6シード×3幹径で確かめる。
const fs=require('node:fs'), THREE=require('three'), assert=require('node:assert/strict'), dir=__dirname+'/../src/js/';
const code=fs.readdirSync(dir).sort().filter(f=>/^0[1-5]/.test(f)).map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const {SPECIES,P,derive,speciesDefaults,growRoots}=new Function('THREE',code+'\nreturn {SPECIES,P,derive,speciesDefaults,growRoots}')(THREE);
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a)), away=v=>Math.hypot(v.x,v.z);
for(const species of Object.keys(SPECIES)){
  let thin=Infinity, reach=[], forks=0;
  for(const seed of [speciesDefaults(species).seed,3,12,17,42,60]) for(const R of [.07,.22,.45]){
    const p=derive({...P,...speciesDefaults(species),species,seed}), name=species+seed+' 幹の半径'+R;
    const t={rad:[R]}, roots=growRoots(t,p), byId=new Map(roots.map(r=>[r.id,r]));
    assert.deepEqual(growRoots({rad:[R]},{...p,groundRelief:0}),growRoots({rad:[R]},{...p,groundRelief:1}),name+' 地面の起伏で根が変わる');
    assert.equal(t.mainRoots.length,SPECIES[species].rootN);
    const spans=[];
    for(const r of roots){
      const parent=byId.get(r.parent);
      if(r.forkRow!=null){
        assert.ok(r.pts[0].distanceTo(parent.pts[r.forkRow])<1e-9,name+' 分岐点が親から離れた');
        assert.ok(r.rs[0]>.5*parent.rs[r.forkRow],name+' 分かれた根が親に比べて細い');
        forks++;
      }
      let last=0;
      for(let i=1;i<r.pts.length;i++){
        const a=r.pts[i-1], b=r.pts[i];
        assert.ok([b.x,b.y,b.z].every(Number.isFinite) && r.rs[i]>0);
        assert.ok(b.y<a.y+1e-9,name+' 根が上へ戻る');
        assert.ok(r.rs[i]<=1.07*r.rs[i-1],name+' 根の途中が急に太る');
        if(!r.y0 || away(b)<2*R) continue;
        // 根元の高さより上に背が出ている主根の、いちばん細い所
        if(b.y+r.rs[i]>0){ thin=Math.min(thin,r.rs[i]/R); last=away(b)/R; }
        const turn=Math.abs(wrap(Math.atan2(b.z-a.z,b.x-a.x)-Math.atan2(r.pts[9].z,r.pts[9].x)));
        if(away(b)<4*R) assert.ok(turn<.75,`${name} 主根が裾のすぐ先で横へ折れる ${turn.toFixed(2)}`);
      }
      assert.ok(r.pts.at(-1).y+r.rs.at(-1)<0,name+' 根の先が根元の高さより上に残る');
      if(r.y0) spans.push(last);
    }
    if(R>.3){ assert.ok(Math.max(...spans)-Math.min(...spans)>.5,name+' 主根の長さがそろいすぎる'); reach.push(Math.max(...spans)); }
  }
  // 地面に沿わせていたときは、ケヤキが 0.09、スギが 0.11 まで細くなっていた
  console.log(species,'背が出ている主根の最小の太さ',thin.toFixed(2),'R、届く距離',Math.min(...reach).toFixed(1)+'〜'+Math.max(...reach).toFixed(1),'R、分岐',forks);
  assert.ok(thin>.12,species+' 見える所の主根が細すぎる');
  assert.ok(forks>100);
}
console.log('根の形 OK');
