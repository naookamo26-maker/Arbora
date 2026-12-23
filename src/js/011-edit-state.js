/* 手描きは樹種ごとに保持。従来の編集画面と derive の入力は P のままにする。 */
const treeProject = (() => {
  const empty = () => ({
    rootEdits:[], trunkProfile:null, trunkPins:[], trunkLocal:null, trunkCurve:null, trunkCurveRest:null, trunkCurveMode:'bend', useTrunkCurve:true,
    limbEdits:[], clumpEdits:[], woodSculpt:null
  });
  const layers = new Map(Object.keys(SPECIES).map(k => [k,empty()]));
  for (const key of Object.keys(empty())) Object.defineProperty(P,key,{
    enumerable:true,
    get(){ return layers.get(P.species)[key]; },
    set(value){ layers.get(P.species)[key]=value; }
  });

  // 保存データの形式。値を増減・変更したら上げる。古い形式のファイルは読み込まない
  const VERSION=3;
  // 造形に関わる操作だけを保存。環境、カメラ、生成された頂点は含めない。
  const limits = {
    seed:[1,9999], age:[1,150], density:[.5,1.6], heightScale:[.65,1.5],
    widthScale:[.55,1.65], crownDepth:[.6,1.4], branchDrop:[-1,1],
    trunkThick:[.3,3], trunkBend:[0,3], trunkLean:[0,40], trunkLeanDir:[0,360], knobby:[0,6], barkRelief:[0,2], rootThick:[.2,3],
    rootExpose:[0,3], groundRelief:[0,1], leafAmount:[0,2.5], leafSize:[.02,.6],
    mossHeight:[.2,4], mossDensity:[0,150]
  };
  const flags = ['breakage','blossom','roots','leaves','mossEnabled'];
  const keys = ['species',...Object.keys(limits),...flags];
  // null は「自動（シードにまかせる）」
  const autoKeys=['trunkLean','trunkLeanDir'];
  const values=()=>Object.fromEntries(keys.map(k=>[k,P[k]]));
  function save(){
    return JSON.stringify({
      format:'Arbora', version:VERSION, units:'m', axes:'XYZ-Y-up', origin:'root',
      base:values(),
      edits:{roots:P.rootEdits,
        trunk:{rootLocked:true, enabled:P.useTrunkCurve, mode:P.trunkCurveMode,
          profile:P.trunkProfile, pins:P.trunkPins, local:P.trunkLocal, rest:P.trunkCurveRest, points:P.trunkCurve},
        limbs:P.limbEdits, crown:P.clumpEdits, sculpt:P.woodSculpt
      }
    },null,2);
  }
  function check(ok){ if(!ok) throw new Error('樹形データの形式または値が不正です'); }
  const range=(x,min,max)=>Number.isFinite(x) && min<=x && x<=max;
  function curve(a){
    if(a===null) return null;
    check(Array.isArray(a) && a.length>=2 && a.length<=10);
    for(const p of a) check(Array.isArray(p) && p.length===3 && p.every(v=>range(v,-1000,1000)));
    check(a[0].every(v=>v===0));
    return a;
  }
  // 主枝のパスと樹冠の塊（042）。知らない項目は捨て、使う値だけを作り直す
  function triple(a,most){
    check(Array.isArray(a) && a.length===3 && a.every(v=>range(v,-most,most)));
    return a.slice();
  }
  function limbList(list){
    check(Array.isArray(list) && list.length<=256);
    const seen=new Set();
    return list.map(({seed,id,bend,length,thick,cut})=>{
      check(Number.isInteger(seed) && range(seed,1,9999) && Number.isInteger(id) && id>=0);
      check(!seen.has(seed+'-'+id)); seen.add(seed+'-'+id);
      check(Array.isArray(bend) && bend.length===LIMB_AT.length && range(length,.4,1.8) && range(thick,.4,2.5) && (cut===null || range(cut,0,1)));
      return {seed,id,bend:bend.map(v=>triple(v,3)),length,thick,cut};
    });
  }
  function clumpList(list){
    check(Array.isArray(list) && list.length<=64);
    const seen=new Set();
    return list.map(({seed,grain,clumps})=>{
      check(Number.isInteger(seed) && range(seed,1,9999) && !seen.has(seed)); seen.add(seed);
      check(Number.isInteger(grain) && range(grain,0,CLUMP_STEPS.length-1) && Array.isArray(clumps) && clumps.length<=64);
      return {seed,grain,clumps:clumps.map(({c,move,size,leaf,off,copy})=>{
        check(range(size,.4,2) && range(leaf,0,2) && (off===undefined || off===true));
        check(copy===undefined || (Number.isInteger(copy) && clumps[copy] && clumps[copy].copy===undefined));
        return {c:triple(c,5),move:triple(move,5),size,leaf,...(off?{off}:{}),...(copy===undefined?{}:{copy})};
      })};
    });
  }
  function restore(text){
    const d=JSON.parse(text), base=d?.base, t=d?.edits?.trunk;
    check(d?.format==='Arbora' && d.version===VERSION && d.units==='m' && d.axes==='XYZ-Y-up' && d.origin==='root');
    check(base && layers.has(base.species) && t?.rootLocked===true);
    const edit={rootEdits:d.edits.roots,trunkProfile:t.profile,trunkPins:t.pins,trunkLocal:t.local,trunkCurve:t.points,trunkCurveRest:t.rest,trunkCurveMode:t.mode,
      useTrunkCurve:t.enabled,limbEdits:limbList(d.edits.limbs),clumpEdits:clumpList(d.edits.crown),woodSculpt:d.edits.sculpt??null};
    for(const [k,bounds] of Object.entries(limits)) check((base[k]===null && autoKeys.includes(k)) || range(base[k],...bounds));
    check(Number.isInteger(base.seed) && Number.isInteger(base.age));
    for(const k of flags) check(typeof base[k]==='boolean');
    check(typeof edit.useTrunkCurve==='boolean');
    check(['bend','guide'].includes(edit.trunkCurveMode));
    const points=curve(edit.trunkCurve), rest=curve(edit.trunkCurveRest);
    check(points?.length===rest?.length);
    const roots=edit.rootEdits;
    check(Array.isArray(roots) && roots.length<=256);
    const seen=new Set();
    edit.rootEdits=roots.map(({seed,slot,angle,length,lift,thickness,bend,burial})=>{
      check(Number.isInteger(seed) && range(seed,1,9999) && Number.isInteger(slot) && range(slot,0,15));
      check(range(angle,-30,30) && range(length,70,170) && range(lift,-100,100) &&
        range(thickness,70,140) && range(bend,-25,25));
      const key=seed+'-'+slot;
      check(!seen.has(key)); seen.add(key);
      check(burial===undefined || range(burial,1.5,7));
      return {seed,slot,angle,length,lift,thickness,bend,...(burial===undefined?{}:{burial})};
    });
    const profile=edit.trunkProfile;
    if(profile!==null) check(Array.isArray(profile) && profile.length===points?.length &&
      profile.every((q,i)=>Array.isArray(q) && q.length===2 && range(q[0],-30,60) &&
        range(q[1],-90,90) && (i || (!q[0] && !q[1]))));
    const pins=edit.trunkPins;
    check(Array.isArray(pins) && pins.length<=9 && new Set(pins).size===pins.length &&
      pins.every(i=>Number.isInteger(i) && i>0 && i<points?.length));
    if(edit.trunkLocal!==null) check(curve(edit.trunkLocal).length===points?.length);
    const sculpt=edit.woodSculpt;
    if(sculpt!==null){
      const {seed,age,strokes}=sculpt;
      check(Number.isInteger(seed) && range(seed,...limits.seed) && Number.isInteger(age) && range(age,...limits.age));
      check(Array.isArray(strokes) && strokes.length<=256 && strokes.every(validSculpt));
    }
    // 全項目の検証が終わるまで編集中の木に触れない。
    layers.set(base.species,edit);
    Object.assign(P,speciesDefaults(base.species),Object.fromEntries(keys.map(k=>[k,base[k]])));
  }
  // 戻す・やり直すと自動保存（145-history.js）用：全樹種の編集と、樹形の値をまとめた文字列
  function snapshot(){
    return JSON.stringify({base:values(),layers:Object.fromEntries(layers)});
  }
  function load(text){
    const d=JSON.parse(text);
    for(const [k,v] of Object.entries(d.layers)) layers.set(k,v);
    // 保存していない値（根の本数・葉と樹皮の色など）は樹種の標準で決まる。前の樹種の値を残さない
    Object.assign(P,speciesDefaults(d.base.species),d.base);
  }
  return {save,restore,snapshot,load,clear(){ layers.set(P.species,empty()); }};
})();
