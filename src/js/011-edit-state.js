/* 手描きは樹種ごとに保持。従来の編集画面と derive の入力は P のままにする。 */
const treeProject = (() => {
  const empty = () => ({
    rootEdits:[], trunkProfile:null, trunkPins:[], trunkLocal:null, trunkCurve:null, trunkCurveRest:null, trunkCurveMode:'bend', useTrunkCurve:true,
    crown:null, useCrown:true
  });
  const layers = new Map(Object.keys(SPECIES).map(k => [k,empty()]));
  for (const key of Object.keys(empty())) Object.defineProperty(P,key,{
    enumerable:true,
    get(){ return layers.get(P.species)[key]; },
    set(value){ layers.get(P.species)[key]=value; }
  });

  // 造形に関わる操作だけを保存。環境、カメラ、生成された頂点は含めない。
  const limits = {
    pruneYear:[0,150], seed:[1,9999], age:[1,150], density:[.5,1.6], heightScale:[.65,1.5],
    widthScale:[.55,1.65], crownDepth:[.6,1.4], branchDrop:[-1,1],
    trunkThick:[.3,3], trunkBend:[0,3], trunkLean:[0,40], trunkLeanDir:[0,360], trunkForm:[0,1], knobby:[0,6], barkRelief:[0,2], rootThick:[.2,3],
    rootExpose:[0,3], groundRelief:[0,1], leafAmount:[0,2.5], leafSize:[.02,.6]
  };
  const mossDefaults={mossEnabled:true,mossHeight:1.8,mossDensity:100};
  Object.assign(limits,{mossHeight:[.2,4],mossDensity:[0,150]});
  // 古木の表現（036-veteran.js）。'age' は樹齢に連動。true / false は以前の「古木」のオン・オフで、当時の見た目のまま開く
  const veteranModes=['age',true,false];
  const flags = ['breakage','blossom','roots','leaves','mossEnabled'];
  const keys = ['species','veteran',...Object.keys(limits),...flags];
  // null は「自動（シードにまかせる）」
  const autoKeys=['trunkLean','trunkLeanDir'];
  // trunkForm のない以前のデータは、傾きの大きさが固定だった頃の形で開く（039-trunk-lean.js）
  const oldTrunk={trunkLean:null,trunkLeanDir:null,trunkForm:0};
  // foliage:2 は leafSize が実寸のデータ。印のない以前のデータは、当時の標準値に対する倍率を保って実寸へ直す
  function realLeafSize(d,base){
    if(d.foliage===2 || !Number.isFinite(base.leafSize) || !(base.species in OLD_LEAF_SIZE)) return;
    base.leafSize=THREE.MathUtils.clamp(base.leafSize*SPECIES[base.species].leafSize/OLD_LEAF_SIZE[base.species],...limits.leafSize);
  }
  function save(){
    return JSON.stringify({
      format:'Arbora', version:1, units:'m', axes:'XYZ-Y-up', origin:'root', foliage:2,
      base:Object.fromEntries(keys.filter(k=>!(k in mossDefaults)||P[k]!==mossDefaults[k]).map(k=>[k,P[k]])),
      edits:{roots:P.rootEdits,
        trunk:{rootLocked:true, enabled:P.useTrunkCurve, mode:P.trunkCurveMode,
          profile:P.trunkProfile, pins:P.trunkPins, local:P.trunkLocal, rest:P.trunkCurveRest, points:P.trunkCurve},
        crown:{enabled:P.useCrown, outline:P.crown}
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
  function outline(c){
    if(c===null) return null;
    const {n,H,L,R,age}=c;
    check(Number.isInteger(n) && range(n,2,4096) && range(H,.01,1000) && range(age,1,150));
    for(const side of [L,R]) check(Array.isArray(side) && side.length===n && side.every(v=>range(v,0,1000)));
    const result={n,H,L,R,age};
    result.top=crownTop(result);
    return result;
  }
  function restore(text){
    const d=JSON.parse(text);
    check(d && typeof d==='object');
    const legacy=!('format' in d || 'version' in d);
    let base, edit;
    if(legacy){
      check('trunkCurve' in d || 'crown' in d);
      const species=d.species??P.species;
      check(layers.has(species));
      base={...P,...mossDefaults,veteran:false,pruneYear:0,groundRelief:0,...(species===P.species?{}:speciesDefaults(species)),...oldTrunk,...d};
      edit={...empty()};
      for(const k of Object.keys(edit)) if(k in d) edit[k]=d[k];
    } else {
      check(d.format==='Arbora' && d.version===1 && d.units==='m' && d.axes==='XYZ-Y-up' && d.origin==='root');
      base=d.base && {...mossDefaults,...oldTrunk,...d.base};
      const t=d.edits?.trunk, c=d.edits?.crown;
      check(t?.rootLocked===true && c);
      edit={rootEdits:d.edits.roots??[],trunkProfile:t.profile??null,trunkPins:t.pins??[],trunkLocal:t.local??null,trunkCurve:t.points,trunkCurveRest:t.rest,trunkCurveMode:t.mode,
        useTrunkCurve:t.enabled,crown:c.outline,useCrown:c.enabled};
    }
    check(base && layers.has(base.species));
    if("leafSize" in d || d.base) realLeafSize(d,base);
    if(!("barkRelief" in base)) base.barkRelief=1;
    if(!("veteran" in base)) base.veteran=false;
    if(!("pruneYear" in base)) base.pruneYear=0;
    if(!("groundRelief" in base)) base.groundRelief=0;
    for(const [k,bounds] of Object.entries(limits)) check((base[k]===null && autoKeys.includes(k)) || range(base[k],...bounds));
    check(Number.isInteger(base.seed) && Number.isInteger(base.age) && Number.isInteger(base.pruneYear) && Number.isInteger(base.trunkForm));
    for(const k of flags) check(typeof base[k]==='boolean');
    check(veteranModes.includes(base.veteran));
    check(typeof edit.useCrown==='boolean' && typeof edit.useTrunkCurve==='boolean');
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
    edit.crown=outline(edit.crown);
    // 全項目の検証が終わるまで編集中の木に触れない。
    layers.set(base.species,edit);
    Object.assign(P,speciesDefaults(base.species),Object.fromEntries(keys.map(k=>[k,base[k]])));
  }
  // 戻す・やり直すと自動保存（145-history.js）用：全樹種の編集と、樹形の値をまとめた文字列
  function snapshot(){
    return JSON.stringify({foliage:2,base:Object.fromEntries(keys.filter(k=>!(k in mossDefaults)||P[k]!==mossDefaults[k]).map(k=>[k,P[k]])),layers:Object.fromEntries(layers)});
  }
  function load(text){
    const d=JSON.parse(text);
    check(d && d.base && layers.has(d.base.species) && d.layers);
    realLeafSize(d,d.base);
    if(!("veteran" in d.base)) d.base.veteran=false;
    if(!("pruneYear" in d.base)) d.base.pruneYear=0;
    if(!("groundRelief" in d.base)) d.base.groundRelief=0;
    for(const [k,v] of Object.entries(d.layers)) if(layers.has(k)) layers.set(k,{...empty(),...v});
    // 保存していない値（根の本数・葉と樹皮の色など）は樹種の標準で決まる。前の樹種の値を残さない
    Object.assign(P,speciesDefaults(d.base.species),mossDefaults,oldTrunk,Object.fromEntries(keys.filter(k=>k in d.base).map(k=>[k,d.base[k]])));
  }
  return {save,restore,snapshot,load,clear(){ layers.set(P.species,empty()); }};
})();
