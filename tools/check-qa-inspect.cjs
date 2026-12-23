// Regression checks for the supplied QA example and a separately generated v1 baseline.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const [after,before]=process.argv.slice(2);
if(!before)throw Error('Usage: node tools/check-qa-inspect.cjs after/report.json before/report.json');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const png=(file,v)=>fs.readFileSync(path.join(path.dirname(file),v.file));
const actual=read(after),baseline=read(before);
assert.equal(actual.cases.length,4);
const seen=new Set();
for(const c of actual.cases){
  assert.equal(c.status,'ok',c.error);
  const ref=baseline.cases.find(x=>x.id===c.id);
  assert.deepEqual(c.mainRoots,ref.mainRoots);
  assert.deepEqual(c.parameterDiff,[]);
  assert.ok(Object.values(c.delta).every(x=>x===0));
  assert.equal(c.views.length,ref.views.length);
  for(const [i,v] of c.views.entries()){
    const prev=ref.views[i];
    assert.deepEqual(v.pose,prev.pose);
    assert.ok(png(after,v).equals(png(before,prev)),c.id+'/'+v.file);
    for(const p of v.picks??[]){
      assert.equal(p.captureId,v.captureId);
      if(!p.hit){seen.add('sky');continue;}
      assert.ok(p.position.every(Number.isFinite)&&Number.isInteger(p.face)&&p.material.type);
      if(p.source==='sprig')assert.ok(Number.isInteger(p.node)&&Number.isInteger(p.id));
      seen.add(p.part);
    }
  }
  const [full,root,clay]=c.views;
  assert.equal(full.picks[0].hit,false);
  assert.ok(full.diagnostics.cost.draw.triangles>0);
  assert.ok(full.diagnostics.silhouette.pixels>0);
  assert.ok(full.diagnostics.structure.junctions.meshConnectivity.components>0);
  assert.ok(full.diagnostics.materials.wood.rmsUvPerM>0);
  assert.ok(root.diagnostics.roots.withSamples>0);
  if(c.id==='keyaki-12-50'){
    const mixed=root.picks.find(p=>p.x===484&&p.y===483);
    assert.equal(mixed.source,'unknown/mixed');
    assert.equal(mixed.id,undefined);
    for(const [x,y,part,id] of [[650,447,'mainRoot',0],[485,514,'sideRoot',42]]){
      const at=v=>v.picks.find(p=>p.x===x&&p.y===y);
      const p=at(root);
      assert.equal(p.part,part);assert.equal(p.id,id);
      assert.ok(p.contact.complete>0);
      assert.deepEqual(p.position,at(clay).position);
      assert.equal(p.face,at(clay).face);
    }
  }
  console.log(c.id,c.views.length,'matching PNGs');
}
for(const part of ['sky','trunk','branch','mainRoot','sideRoot','ground','moss','leaves','needles','flowers'])
  assert.ok(seen.has(part),'missing '+part);
console.log('Verified parts:',[...seen].join(', '));
