/* 手で編集した形は樹種ごとに保持。編集画面と derive の入力は P のままにする。編集は1本の木（シード）のもので、別のシードには引き継がない（145） */
const treeProject = (() => {
  const empty = () => ({
    rootEdits:[], trunkProfile:null, trunkPins:[], trunkLocal:null, trunkCurve:null, trunkCurveRest:null, trunkCurveMode:'bend', useTrunkCurve:true,
    limbEdits:[], branchAdds:[], branchCuts:[], crownEdits:[], woodSculpt:null,
    grown:null   // 保存したときの骨組みの控えの番号（041-grown-tree）
  });
  const layers = new Map(Object.keys(SPECIES).map(k => [k,empty()]));
  for (const key of Object.keys(empty())) Object.defineProperty(P,key,{
    enumerable:true,
    get(){ return layers.get(P.species)[key]; },
    set(value){ layers.get(P.species)[key]=value; }
  });
  // 幹と枝の凹凸の形に使う高さの画像（086 の formFrom）。null は樹種の標準。木ではなく樹皮のものなので、樹種ごとに持ち、シードを替えても残す
  const forms=Object.fromEntries(Object.keys(SPECIES).map(k=>[k,null]));
  Object.defineProperty(P,'barkForm',{enumerable:true,get(){ return forms[P.species]; },set(value){ forms[P.species]=value; }});

  // 保存データの形式。値を増減・変更したら上げる。古い形式のファイルは読み込まない
  const VERSION=9;
  // 造形に関わる操作だけを保存。環境、カメラ、生成された頂点は含めない。
  const limits = {
    seed:[1,9999], age:[1,150], density:[.5,1.6], heightScale:[.65,1.5],
    widthScale:[.55,1.65], crownDepth:[.6,1.4], branchDrop:[-1,1],
    trunkThick:[.3,3], trunkBend:[0,3], trunkLean:[0,40], trunkLeanDir:[0,360], knobby:[0,6], barkRelief:[0,2], rootThick:[.2,3],
    rootExpose:[0,3], groundRelief:[0,1], leafAmount:[0,2.5], leafSize:[.02,.6],
    mossHeight:[.2,4], mossDensity:[0,150], autumn:[0,1]
  };
  const flags = ['breakage','blossom','roots','leaves','mossEnabled'];
  const keys = ['species',...Object.keys(limits),...flags];
  // null は「自動（シードにまかせる）」
  const autoKeys=['trunkLean','trunkLeanDir'];
  // 色づきは、紅葉する樹種の木だけが持つ
  const keysOf=species=>keys.filter(k=>k!=='autumn' || SPECIES[species].autumn!==undefined);
  const values=()=>Object.fromEntries(keysOf(P.species).map(k=>[k,P[k]]));
  // grown：いまの木の骨組みの控え。あとで成長の計算が変わっても、同じ枝ぶりで開けるように入れる
  function save(grown=grownFor(P)){
    return JSON.stringify({
      format:'Arbora', version:VERSION, units:'m', axes:'XYZ-Y-up', origin:'root',
      base:values(), barkForm:P.barkForm,
      edits:{roots:P.rootEdits,
        trunk:{rootLocked:true, enabled:P.useTrunkCurve, mode:P.trunkCurveMode,
          profile:P.trunkProfile, pins:P.trunkPins, local:P.trunkLocal, rest:P.trunkCurveRest, points:P.trunkCurve},
        limbs:P.limbEdits, adds:P.branchAdds, cuts:P.branchCuts, crown:P.crownEdits, sculpt:P.woodSculpt
      },
      ...(grown ? {skeleton:grownText(grown)} : {})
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
  // 主枝のパスと樹冠の形（042）。知らない項目は捨て、使う値だけを作り直す
  function triple(a,most){
    check(Array.isArray(a) && a.length===3 && a.every(v=>range(v,-most,most)));
    return a.slice();
  }
  // 骨格の中の場所（042 の cutAddress）
  const address=c=>Array.isArray(c) && c.length>=3 && c.length<=64 && Number.isInteger(c[0]) && c[0]>=0 && range(c[1],0,1) && c.slice(2).every(v=>Number.isInteger(v) && range(v,0,1e5));
  function limbList(list){
    check(Array.isArray(list) && list.length<=256);
    const seen=new Set();
    return list.map(({seed,id,seat,turn,hold,points,length,thick,foot=1,leaf=1,twig=1})=>{
      check(Number.isInteger(seed) && range(seed,1,9999) && Number.isInteger(id) && id>=0);
      check(!seen.has(seed+'-'+id)); seen.add(seed+'-'+id);
      check((seat===null || address(seat)) && range(turn,-180,180) && typeof hold==='boolean' && range(length,.4,1.8) && range(thick,.4,2.5) && range(foot,...POINT_THICK) && range(leaf,0,2) && range(twig,0,1));
      check(Array.isArray(points) && points.length>0 && points.length<=LIMB_POINTS && points.at(-1)?.at===1);
      check(points.every((q,k)=>typeof q?.pin==='boolean' && range(q.thick,...POINT_THICK) && range(q.sharp,0,1) && Number.isFinite(q.at) && q.at>=(k ? points[k-1].at : 0)+LIMB_GAP-1e-3));
      return {seed,id,seat:seat && seat.slice(),turn,hold,points:points.map(({at,move,thick,sharp,pin})=>({at,move:triple(move,3),thick,sharp,pin})),length,thick,foot,leaf,twig};
    });
  }
  function addList(list){
    check(Array.isArray(list) && list.length<=256);
    const seen=new Set();
    return list.map(({seed,no,from,yaw,on})=>{
      check(Number.isInteger(seed) && range(seed,1,9999) && Number.isInteger(no) && range(no,1,ADD_MAX) && !seen.has(seed+'-'+no)); seen.add(seed+'-'+no);
      check(address(from) && address(on) && range(yaw,-180,180));
      return {seed,no,from:from.slice(),yaw,on:on.slice()};
    });
  }
  function cutList(list){
    check(Array.isArray(list) && list.length<=256);
    const seen=new Set();
    return list.map(({seed,cuts,saw})=>{
      check(typeof saw==='boolean');
      check(Number.isInteger(seed) && range(seed,1,9999) && !seen.has(seed)); seen.add(seed);
      check(Array.isArray(cuts) && cuts.length>0 && cuts.length<=CUT_MAX);
      const places=new Set();
      return {seed,saw,cuts:cuts.map(c=>{
        check(address(c) && c[2]<=CUT_YEARS);
        const place=cutPlace(c); check(!places.has(place)); places.add(place);
        return c.slice();
      })};
    });
  }
  function crownList(list){
    check(Array.isArray(list) && list.length<=256);
    const seen=new Set(), row=(a,n,[min,max])=>{ check(Array.isArray(a) && a.length===n && a.every(v=>range(v,min,max))); return a.slice(); };
    return list.map(({seed,key,rise,swell,leaf})=>{
      check(Number.isInteger(seed) && range(seed,1,9999) && Number.isInteger(key) && key>=0 && range(leaf,0,2));
      check(!seen.has(seed+'-'+key)); seen.add(seed+'-'+key);
      check(Array.isArray(swell) && swell.length===RINGS);
      return {seed,key,rise:row(rise,RINGS+2,RISE),swell:swell.map(r=>row(r,SIDES,SWELL)),leaf};
    });
  }
  function restore(text){
    const d=JSON.parse(text), base=d?.base, t=d?.edits?.trunk;
    check(d?.format==='Arbora' && d.version===VERSION && d.units==='m' && d.axes==='XYZ-Y-up' && d.origin==='root');
    check(base && layers.has(base.species) && t?.rootLocked===true);
    const edit={rootEdits:d.edits.roots,trunkProfile:t.profile,trunkPins:t.pins,trunkLocal:t.local,trunkCurve:t.points,trunkCurveRest:t.rest,trunkCurveMode:t.mode,
      useTrunkCurve:t.enabled,limbEdits:limbList(d.edits.limbs),branchAdds:addList(d.edits.adds),branchCuts:cutList(d.edits.cuts),crownEdits:crownList(d.edits.crown),woodSculpt:d.edits.sculpt??null,grown:null};
    for(const [k,bounds] of Object.entries(limits)) if(keysOf(base.species).includes(k)) check((base[k]===null && autoKeys.includes(k)) || range(base[k],...bounds));
    check(Number.isInteger(base.seed) && Number.isInteger(base.age));
    for(const k of flags) check(typeof base[k]==='boolean');
    check(typeof edit.useTrunkCurve==='boolean');
    check(['bend','guide'].includes(edit.trunkCurveMode));
    const points=curve(edit.trunkCurve), rest=curve(edit.trunkCurveRest);
    check(points?.length===rest?.length);
    const roots=edit.rootEdits;
    check(Array.isArray(roots) && roots.length<=256);
    const seen=new Set();
    edit.rootEdits=roots.map(({seed,slot,angle,length,lift,thickness,bend,dive})=>{
      check(Number.isInteger(seed) && range(seed,1,9999) && Number.isInteger(slot) && range(slot,0,15));
      check(range(angle,-30,30) && range(length,70,170) && range(lift,-100,100) &&
        range(thickness,70,140) && range(bend,-25,25) && range(dive,-15,30));
      const key=seed+'-'+slot;
      check(!seen.has(key)); seen.add(key);
      return {seed,slot,angle,length,lift,thickness,bend,dive};
    });
    const profile=edit.trunkProfile;
    if(profile!==null) check(Array.isArray(profile) && profile.length===points?.length &&
      profile.every((q,i)=>Array.isArray(q) && q.length===3 && range(q[0],100*POINT_THICK[0]-100,100*POINT_THICK[1]-100) &&
        range(q[1],-90,90) && range(q[2],0,100) && (i || (!q[1] && !q[2]))));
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
    const form=d.barkForm;
    check(form===null || (typeof form==='string' && /^[A-Za-z0-9+/]+=*$/.test(form) && BARK2.formPixels(form).length===BARK2.formSize**2));
    const grown=d.skeleton ? grownFromText(d.skeleton) : null;
    // 全項目の検証が終わるまで編集中の木に触れない。
    layers.set(base.species,edit);
    Object.assign(P,speciesDefaults(base.species),Object.fromEntries(keysOf(base.species).map(k=>[k,base[k]])));
    P.barkForm=form;
    if(grown) P.grown=keepGrown(grown,grownKey(P));
  }
  // 戻す・やり直すと自動保存（145-history.js）用：全樹種の編集と、樹形の値をまとめた文字列
  function snapshot(){
    return JSON.stringify({base:values(),layers:Object.fromEntries(layers),forms});
  }
  function load(text){
    const d=JSON.parse(text);
    for(const [k,v] of Object.entries(d.layers)) layers.set(k,v);
    Object.assign(forms,d.forms);
    // 保存していない値（根の本数・葉と樹皮の色など）は樹種の標準で決まる。前の樹種の値を残さない
    Object.assign(P,speciesDefaults(d.base.species),d.base);
  }
  // 編集で形が変わっているか。パスを開いただけ（作った時の形のまま）は数えない
  const edited=()=>[P.limbEdits,P.branchAdds,P.branchCuts,P.crownEdits,P.rootEdits,P.trunkPins].some(a=>a.length) || !!P.trunkProfile || !!P.woodSculpt ||
    P.trunkCurveMode!=='bend' || JSON.stringify(P.trunkCurve)!==JSON.stringify(P.trunkCurveRest);
  // いまの木だけの値の文字列：造形の編集と、手で決めた幹の傾き・向き（自動ならシードが決める）。別のシードには引き継がない（145・165）
  const lean=from=>Object.fromEntries(autoKeys.map(k=>[k,from[k] ?? null]));
  const edits=()=>JSON.stringify({...(edited() ? layers.get(P.species) : {...empty(),grown:P.grown}),...lean(P)}), putEdits=text=>{ Object.assign(P,JSON.parse(text)); };
  return {save,restore,snapshot,load,edits,edited,putEdits,NO_EDITS:JSON.stringify({...empty(),...lean({})}),clear(){ layers.set(P.species,empty()); }};
})();
