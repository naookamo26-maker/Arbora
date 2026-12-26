/* ---------- 画面の骨組みと設定欄 ----------
   上の帯、左の一覧（スマホは下のタブ）、木の上の表示の帯、木の下の細い帯（樹齢と視点）、右の設定欄（スマホは下の引き出し）を作る。
   設定欄はページに分かれ、一覧かタブで選ぶ：木全体（tree）、幹と枝（branch）、樹冠（crown）、根（root）、材質（mat、142）、光と背景（scene）、LOD設定（lod、136）。
   幹と枝・樹冠・根のページを開いている間は、木の上に点や線を出して直せる（157-modeler.js） */
// 作り直してもカメラはそのまま（視点を合わせるのは起動直後と「全体」ボタンだけ）
const re=()=>schedule(false);
const K=UIKit;
const isMobile=()=>matchMedia('(max-width:820px)').matches;
const MATERIALS={bark:'樹皮',moss:'苔',leaf:'葉'};
const materialName=k=>k==='leaf' && P.species==='サクラ' && P.blossom ? '花' : MATERIALS[k];
const UI=(()=>{
  const SHAPES=['branch','crown','root'], pages={}, inspector=$('inspector');
  let current='tree', material='bark', ready=false;
  function page(id,title){
    const box=K.el('section',{className:'page'});
    $('pages').append(box);
    pages[id]={box,title};
    return box;
  }
  const shaping=()=>SHAPES.includes(current);
  // ページを開く。part：幹と枝なら枝の番号（0 が幹、省くと何も選ばない）、樹冠ならその番号、材質なら bark・moss・leaf。slot：材質の中の場所（省くと全部を並べる）
  function go(id,part,slot){
    current=id;
    for(const [k,p] of Object.entries(pages)) p.box.classList.toggle('on',k===id);
    title(id==='mat' ? materialName(material=part ?? material) : pages[id].title);
    if(shaping()) pages[id].box.prepend(partPick);
    $('pages').scrollTop=0;
    if(ready){ materialPage.show(id==='mat' ? material : null,slot); shaping() ? modeler.open(id,part) : modeler.close(); }
    sheet(true); outline();
  }
  const title=text=>{ $('modetitle').textContent=text; };

  /* ---------- 左の一覧とタブ ---------- */
  const partPick=K.el('div',{className:'pick phone'}), matPick=K.el('div',{className:'pick phone'});
  // 押したボタンを作り直しても、キーボードの位置が外れないようにする
  function fill(box,list){
    const at=box.contains(document.activeElement) ? document.activeElement.dataset.at : null;
    box.replaceChildren(...list);
    if(at) [...box.querySelectorAll('button')].find(b=>b.dataset.at===at)?.focus();
  }
  function entry(at,text,pic,now,fn,{count,cls=''}={}){
    const b=K.el('button',{type:'button',className:cls,onclick:fn,innerHTML:pic ? K.icon(pic) : ''});
    b.dataset.at=at; b.append(K.el('span',{textContent:text}));
    if(count) b.append(K.el('em',{textContent:count}));
    if(now!==null) b.setAttribute('aria-current',String(now));
    return b;
  }
  /* 一覧はツリーにする。開閉は、三角を押したときだけ変える（枝を選んでも、勝手に開いたり閉じたりしない）。
     選んだものが閉じた中にあるときは、見えている親の行に、その名前を出す */
  const closed=new Set(), opened=new Set();   // 枝は閉じた状態、それ以外は開いた状態から始める
  const isOpen=n=>n.shut ? opened.has(n.at) : !closed.has(n.at);
  function turn(n){ const set=n.shut ? opened : closed; if(!set.delete(n.at)) set.add(n.at); outline(); }
  // n：{ at, text, pic, on, go, kids, shut, count, edited, gone }
  function branchOf(n,deep,rows){
    const kids=n.kids ?? [], open=kids.length>0 && isOpen(n), within=x=>(x.kids ?? []).reduce((hit,k)=>hit ?? (k.on ? k : within(k)),null), hidden=kids.length && !open ? within(n) : null;
    const row=K.el('div',{className:'node'}), line=entry(n.at,n.text,n.pic,!!n.on,n.go,{count:hidden ? hidden.text : n.count,cls:(n.edited ? 'edited' : '')+(n.gone ? ' gone' : '')+(hidden ? ' inside' : '')});
    row.style.setProperty('--deep',Math.min(deep,5));
    if(kids.length){
      const t=K.el('button',{type:'button',className:'turn',onclick:()=>turn(n),innerHTML:K.icon('next'),title:open ? 'たたむ' : '開く'});
      t.dataset.at='turn-'+n.at; t.setAttribute('aria-expanded',String(open)); t.setAttribute('aria-label',n.text+'の中を'+t.title); row.append(t);
      line.onkeydown=e=>{ if(e.key===(open ? 'ArrowLeft' : 'ArrowRight')){ e.preventDefault(); turn(n); } };
    }
    row.append(line); rows.push(row);
    if(open) for(const k of kids) branchOf(k,deep+1,rows);
  }
  let shownAt='';
  function outline(){
    if(!ready) return;
    const head=text=>K.el('h3',{textContent:text}), to=(...a)=>()=>go(...a), names=modeler.names, chosen=current==='branch' ? modeler.chosen : null;
    const limb=id=>{ const n=names.get(id); return {at:id ? 'limb'+id : 'trunk',text:n.name,pic:id ? null : 'trunk',on:chosen===id,go:to('branch',id),kids:n.kids.map(limb),shut:!!id,count:id && n.kids.length || '',edited:n.edited,gone:n.gone}; };
    const mains=names.get(0)?.kids ?? [], crowns=modeler.crowns, crown=current==='crown' ? modeler.crown : null;
    const list=[], put=n=>branchOf(n,0,list);
    put({at:'tree',text:'木全体',pic:'tree',on:current==='tree',go:to('tree')});
    list.push(head('形を直す'));
    put(names.has(0) ? limb(0) : {at:'trunk',text:'幹',pic:'trunk',on:chosen===0,go:to('branch',0)});
    put(crowns.length>1 ? {at:'crown',text:'樹冠',pic:'crown',go:to('crown'),kids:crowns.map(c=>({at:'crown'+c.key,text:c.name,on:crown===c.key,go:to('crown',c.key),edited:c.edited}))}
      : {at:'crown',text:'樹冠',pic:'crown',on:current==='crown',go:to('crown'),edited:crowns[0]?.edited});
    put({at:'root',text:'根',pic:'root',on:current==='root',go:to('root')});
    list.push(head('材質'));
    for(const k of Object.keys(MATERIALS)){
      const mine=current==='mat' && material===k, places=materialPage.places(k), slot=mine ? materialPage.slot : null;
      put({at:k,text:materialName(k),pic:k==='leaf' ? 'leaf' : 'mat',on:mine && !(slot && places.length>1),go:to('mat',k),
        kids:places.length>1 ? places.map(p=>({at:'mat-'+p.slot,text:p.name,count:p.share,on:slot===p.slot,go:to('mat',k,p.slot)})) : []});
    }
    list.push(head('シーン'));
    put({at:'scene',text:'光と背景',pic:'sun',on:current==='scene',go:to('scene')}); put({at:'lod',text:'LOD設定',pic:'lod',on:current==='lod',go:to('lod')});
    const box=$('outline'), top=box.scrollTop; fill(box,list); box.scrollTop=top;
    // 選んだものが変わったときだけ、見える所へ送る
    const now=box.querySelector('[aria-current=true],.inside'); if(now && shownAt!==now.dataset.at){ shownAt=now.dataset.at; now.scrollIntoView({block:'nearest'}); }
    fill($('tabs'),[['tree','木全体','tree'],['shape','造形','shape'],['mat','材質','mat'],['scene','光と背景','sun'],['lod','LOD設定','lod']].map(([k,text,pic])=>
      entry(k,text,pic,k==='shape' ? shaping() : current===k,()=>{ if(k!=='shape') go(k); else if(!shaping()) go('branch'); else sheet(true); })));
    const pick=(box,list)=>fill(box,list.map(([k,text,on,fn])=>{ const b=entry(k,text,null,null,fn); b.setAttribute('aria-pressed',String(on)); return b; }));
    pick(partPick,[['trunk','幹',chosen===0,to('branch',0)],['limb','枝',!!chosen,()=>{ if(!chosen && mains[0]) go('branch',mains[0]); }],['crown','樹冠',current==='crown',to('crown')],['root','根',current==='root',to('root')]]);
    pick(matPick,Object.keys(MATERIALS).map(k=>[k,materialName(k),material===k,to('mat',k)]));
  }

  /* ---------- スマホの引き出し ---------- */
  const fold=$('sheetbtn'); fold.innerHTML=K.icon('down');
  function sheet(open){
    if(inspector.classList.contains('closed')===!open) return;
    const whole=ready && tree && treeInView(), back=camera.position.clone().sub(controls.target);
    inspector.classList.toggle('closed',!open);
    fold.setAttribute('aria-expanded',String(open));
    fold.title=open ? '設定をたたむ' : '設定を開く'; fold.setAttribute('aria-label',fold.title);
    // 木を置ける広さが変わるので、全体を見ていたときは収め直す
    if(whole && isMobile()) requestAnimationFrame(()=>{ resize(); frameTree(tree,back.toArray()); });
  }
  fold.onclick=()=>sheet(inspector.classList.contains('closed'));
  return {page,go,title,outline,matPick,get current(){ return current; },get shaping(){ return shaping(); },
    start(){ ready=true; go('tree'); }};
})();

/* ---------- 上の帯 ---------- */
const measures=K.el('small',{id:'treeMetrics'});
{
  const bar=$('topbar'), line=()=>K.el('hr'), put=(id,text,pic,title,cls='')=>{
    const b=K.button(bar,'',null,{icon:pic,title,cls}); b.id=id;
    if(text){ b.classList.remove('icon'); b.append(K.el('span',{className:'t',textContent:text})); }
    return b;
  };
  const kind=K.el('b'), age=K.el('span'), who=K.el('button',{type:'button',id:'who',title:'木全体の設定',onclick:()=>UI.go('tree')},K.el('span',{},kind,age),measures,K.el('small',{id:'modelNow'}));
  bar.append(K.el('span',{className:'logo',innerHTML:K.icon('logo')+'<span>Arbora</span>'}),who,K.el('span',{className:'gap'}));
  K.watch(()=>{ kind.textContent=P.species; age.textContent=P.age+'年'; });
  put('undo','','undo','戻す（Ctrl+Z）'); put('redo','','redo','やり直す（Ctrl+Shift+Z）'); put('log','','log','編集の履歴','pc');
  bar.append(line()); put('cands','候補','cands','シード違いの木を見比べる'); bar.append(line());
  put('open','開く','open','保存した木を開く','pc'); put('save','保存','save','木をファイルに保存','pc'); put('fbx','書き出し','out','モデルをFBXで書き出す','main pc');
  put('helpbtn','','help','使い方','pc');
  put('menu','','menu','メニュー','phone').onclick=()=>K.sheet('メニュー',close=>K.el('div',{className:'log'},...['open','save','fbx','log','helpbtn'].map(id=>{
    const from=$(id); return K.button(null,from.textContent || from.title,()=>{ close(); from.click(); },{icon:{fbx:'out',helpbtn:'help'}[id] ?? id,cls:''});
  })));
}

/* ---------- 木の上の、表示の帯 ---------- */
const lodBar=K.el('div',{className:'seg'});
{
  const bar=$('display'), now=K.el('output',{id:'lodnow',hidden:true});
  bar.append(lodBar,now,K.el('hr'));
  // 見えなくするだけで、木も保存も書き出しも変わらない
  const leaf=K.button(bar,'葉を表示',()=>{
    if(P.leaves){ veilLeaves(!leavesVeiled()); return; }
    P.leaves=true; veilLeaves(false); syncOptions(); setLeavesShown(); K.refreshAll();
  },{icon:'leaf',title:'葉を表示',cls:''});
  leaf.lastChild.className='long';
  K.watch(()=>leaf.setAttribute('aria-pressed',String(P.leaves && !leavesVeiled())));
  K.button(bar,'高品質',null,{icon:'star',title:'いま見えているモデルを、高品質の静止画で描く',cls:''}).id='stillopen';
}

/* ---------- 樹齢 ---------- */
// 骨格か葉の配置が変わる値は、ドラッグ中に簡易表示で追従する（132-tree-preview.js）。節・樹皮・根は対象外
const SKELETON_KEYS=new Set(['density','heightScale','widthScale','trunkThick','trunkBend','trunkLean','trunkLeanDir','crownDepth','branchDrop','leafAmount','leafSize']);
const AGE_MAX=150, playButtons=[];
let addYears, showYear;   // 成長の再生（160）の間、育っている途中の年を見せる。null で今の樹齢へ戻す
{
  const bars=[], drag=treePreview.drag('age');
  const place=a=>'calc(var(--knob) / 2 + (100% - var(--knob)) * '+(a-1)/(AGE_MAX-1)+')';
  function bar(parent,small){   // small：設定欄の中（スマホ）。目盛りの数字も出す
    const play=K.button(parent,'',()=>growthShow.toggle(),{icon:'play',title:'成長を再生',cls:'play'}), num=K.el('b'), now=K.el('span',{className:'now'},num,K.el('small',{textContent:' 年'}));
    const range=K.el('input',{type:'range',min:1,max:AGE_MAX,step:1}), scale=K.el('div',{className:'scale'},range,...(small ? [1,30,60,90,120,AGE_MAX] : []).map(a=>{ const s=K.el('span',{textContent:a}); s.style.left=place(a); return s; }));
    range.setAttribute('aria-label','樹齢（年）'); playButtons.push(play);
    if(small) parent.append(K.el('div',{className:'row'},now,play)); else parent.append(play,now);
    parent.append(scale);
    const show=a=>{ range.value=a; num.textContent=a; range.style.setProperty('--v',100*(a-1)/(AGE_MAX-1)+'%'); };
    range.oninput=()=>{ showYear(+range.value); drag(+range.value); };
    range.onchange=()=>{ const next=+range.value, changed=next!==P.age; P.age=next; if(changed) applyTreeChange(); drag(null,changed); showYear(null); };
    bars.push(show); show(P.age);
  }
  showYear=a=>bars.forEach(show=>show(a ?? P.age));
  bar($('years'));
  addYears=box=>bar(box,true);
  K.watch(()=>showYear(null));
}

function refresh(){
  syncOptions();
  K.refreshAll();
}
function applyTreeChange(frame=false){   // frame：できあがったら木の全体を写す
  stopGrowth();
  modeler.reset(); refresh(); schedule(frame);
}
// 標準値は樹種ごとの初期値（010-params.js の speciesDefaults）
const def=key=>()=>speciesDefaults(P.species)[key];
const slider=(page,key,min,max,label,{onChange=re,step=0.01,unit=100}={})=>
  K.slider(page,P,key,{min,max,step,label,unit,onChange,onDrag:SKELETON_KEYS.has(key) ? treePreview.drag(key) : null,def:def(key)});
const press=(label,pic,fn,title)=>K.button(null,label,fn,{icon:pic,title,cls:'soft'});

/* ---------- 木全体 ---------- */
const treeUI=UI.page('tree','木全体');
{
  const box=K.el('div',{className:'species',role:'group'}), files={'モミジ':'momiji','サクラ':'sakura','ケヤキ':'keyaki','マツ':'matsu','スギ':'sugi'};
  box.setAttribute('aria-label','樹種');
  const list=Object.keys(SPECIES).map(name=>{
    const b=K.el('button',{type:'button',onclick:()=>{ if(P.species===name) return; P.species=name; Object.assign(P,speciesDefaults(name)); editHistory.speciesChanged(); }},
      K.el('img',{src:surfaceURL('species-'+files[name]+'.jpg'),alt:''}),name);
    box.append(b); return [b,name];
  });
  K.watch(()=>{ for(const [b,name] of list) b.setAttribute('aria-pressed',String(name===P.species)); });
  K.group(treeUI).append(box);
}
{ const box=K.group(treeUI); box.classList.add('phone'); addYears(box); }
{
  const box=K.group(treeUI), seed=K.el('input',{type:'text',inputMode:'numeric',className:'seed',id:'seed'});
  seed.onchange=()=>{ const v=Math.round(+seed.value.normalize('NFKC')); if(v>=1 && v<=9999) editHistory.changeSeed(v); seed.value=P.seed; };
  K.watch(()=>{ seed.value=P.seed; });
  const other=press('別のシード','dice',()=>editHistory.changeSeed(1+Math.floor(Math.random()*9998)),'シードを変えて、別の枝ぶりにする'); other.id='regen';
  box.append(K.el('div',{className:'row'},K.el('label',{htmlFor:'seed',textContent:'シード'}),seed),
    K.el('div',{className:'two'},other,press('候補','cands',()=>candidates.show(),'シード違いの木を見比べる')),
    K.el('div',{id:'seedhist',className:'chips',hidden:true}));
}
const foliage=K.group(treeUI,'葉'), bloomNow=()=>P.species==='サクラ' && P.blossom;
K.watch(()=>{ foliage.firstChild.textContent=bloomNow() ? '花' : '葉'; });
const blossomCtl=K.toggle(foliage,P,'blossom',{label:'満開にする',onChange:()=>{ syncOptions(); K.refreshAll(); re(); }});
// 色を塗り直すだけで、木は作り直さない（113-autumn.js）
const autumnCtl=K.slider(foliage,P,'autumn',{min:0,max:1,unit:100,label:'葉の色づき',cls:'autumn',def:def('autumn'),onChange:()=>{ editHistory.record(); paintAutumn(); }});
const amountCtl=slider(foliage,'leafAmount',0,2.5,'葉の量');
const sizeCtl=slider(foliage,'leafSize',.02,.6,'葉の大きさ（cm）',{step:.005});
// 付けない木は、書き出しにも葉が入らない。作ってある葉は隠す・出すだけで、木は作り直さない（130-rebuild.js の setLeavesShown）
K.toggle(foliage,P,'leaves',{label:'葉・花を付ける',onChange:()=>{ syncOptions(); K.refreshAll(); setLeavesShown(); }});
const sizeUI=K.group(treeUI,'大きさ');
slider(sizeUI,'heightScale',.65,1.5,'樹高');
slider(sizeUI,'widthScale',.55,1.65,'樹冠の幅');
const growUI=K.section(treeUI,'生成の詳しい設定');
slider(growUI,'density',.5,1.6,'枝の密度');
K.toggle(growUI,P,'breakage',{label:'成長中の枝折れ',onChange:re});
const dataUI=K.section(treeUI,'編集データ');
dataUI.append(K.el('p',{className:'sub',textContent:'造形の編集は、いまの木だけのものです。シードを変えると外れ、「戻す」で編集した木に戻ります。別の環境へ持っていくときは、「保存」でファイルに残してください。'}));
const clearDrawing=K.button(dataUI,'造形の編集をすべて消す',async()=>{
  if(!await K.ask('この木の幹・枝・切った所・樹冠・根の編集を、すべて消しますか？',{ok:'消す',danger:true})) return;
  const grown=P.grown; treeProject.clear(); P.grown=grown;   // 枝ぶりは今のまま、編集だけを消す
  applyTreeChange();
});
const regrowTree=K.button(dataUI,'今の版の枝ぶりで育て直す',()=>{ P.grown=null; applyTreeChange(); });
if(!isMobile()) K.button(dataUI,'最初からやり直す（自動保存を消す）',()=>editHistory.reset());

/* ---------- 幹と枝（操作の中身は 157） ---------- */
const branchUI=UI.page('branch','幹と枝');
const trunkUI=K.el('div',{className:'set',hidden:true},K.el('h3',{textContent:'幹の形'}));   // 幹を選んでいる間だけ、157 が見せる
slider(trunkUI,'trunkThick',.3,3,'幹の太さ');
// 自動の間は、出来上がった木で測った値を見せる。動かすと固定し、シードを変えると自動に戻る（039-trunk-lean.js）
const leanSlider=(key,max,label,part)=>K.slider(trunkUI,P,key,{min:0,max,step:1,label,onChange:re,onDrag:treePreview.drag(key),auto:()=>tree?.lean?.[part]??0});
const leanCtls=[leanSlider('trunkLean',40,'傾き','deg'),leanSlider('trunkLeanDir',360,'傾く向き','dir')];
const bendCtl=slider(trunkUI,'trunkBend',0,3,'曲がり');
slider(trunkUI,'knobby',0,6,'節・うねり（枝も）');
slider(trunkUI,'barkRelief',0,2,'樹皮の凹凸');
const tcCtl=K.toggle($('tcmore').lastElementChild,P,'useTrunkCurve',{label:'曲げた形を使う',onChange:()=>{ tcShow(); re(); }});
const tcModeCtl=K.select($('tcmore').lastElementChild,P,'trunkCurveMode',{label:'曲げ方',options:{'枝葉を保って曲げる':'bend','線に沿って育て直す':'guide'},
  onChange:()=>{ tcShow(); TC.redraw(); re(); }});

/* ---------- 樹冠（線の操作は 157） ---------- */
const crownUI=UI.page('crown','樹冠'), crownEditUI=K.el('div');
crownUI.append(crownEditUI);
{
  const box=K.group(crownUI,'枝ぶり');
  slider(box,'crownDepth',.6,1.4,'樹冠の厚み');
  slider(box,'branchDrop',-1,1,'枝先（上げる ↔ 垂らす）');
}

/* ---------- 根（点の操作は 156） ---------- */
const rootsUI=UI.page('root','根');
const rootBasics=K.group(rootsUI);
const rootCtls=[slider(rootBasics,'rootThick',.2,3,'根張り'),slider(rootBasics,'rootExpose',0,3,'根の露出')];
K.toggle(rootBasics,P,'roots',{label:'根を表示',onChange:()=>{ modeler.reset(); syncOptions(); re(); }});
const rootEditUI=K.group(rootsUI,'主根');

/* ---------- 材質（中身は 142-material-page.js） ---------- */
const matUI=UI.page('mat','材質');

/* ---------- 光と背景 ---------- */
const sceneUI=UI.page('scene','光と背景');
{
  const light=K.group(sceneUI,'光'), LIGHT=.85;   // 光の強さは、標準を 100 として見せる
  const power={get value(){ return P.envLight/LIGHT*100; },set value(x){ P.envLight=x*LIGHT/100; }};
  K.slider(light,power,'value',{min:0,max:235,step:1,label:'光の強さ',def:()=>100,onDrag:x=>{ if(x!==null){ power.value=x; backdrop.apply(); } },onChange:()=>backdrop.apply()});
  K.slider(light,backdrop,'turn',{min:-180,max:180,step:5,label:'光の向き',def:()=>0,onDrag:x=>{ if(x!==null){ backdrop.turn=x; backdrop.apply(); } },onChange:()=>backdrop.apply()});
  K.toggle(light,P,'shadows',{label:'影',onChange:applyShading});
}
const backUI=K.group(sceneUI,'背景');
K.choice(backUI,P,'backdrop',{options:{'スタジオ':'studio','空と地面':'sky'},onChange:()=>{ syncBackdrop(); backdrop.apply(); }});   // 092-backdrop.js
const skyCtls=[K.toggle(backUI,P,'hdriBg',{label:'空を表示',onChange:()=>setHDRI(P.hdri)}),
  K.select(backUI,P,'hdri',{label:'環境光',options:Object.keys(HDRIS),onChange:setHDRI}),
  // 地面の起伏は見るためだけのもの（091-ground.js）。木と根は作り直さない
  slider(backUI,'groundRelief',0,1,'地面の起伏（見た目だけ）',{onChange:()=>{ syncGround(P); shadowDirty=true; editHistory.record(); }})];
function syncBackdrop(){ for(const c of skyCtls) c.show(P.backdrop==='sky'); }
syncBackdrop();
K.toggle(backUI,P,'person',{label:'人型（1.7 m）',onChange:v=>{ person.visible=v; shadowDirty=true; }});
const windUI=K.group(sceneUI,'風');
K.toggle(windUI,P,'windOn',{label:'風揺れ',onChange:v=>{ U.uWind.value=v ? P.wind : 0; shadowDirty=true; }});
K.slider(windUI,P,'wind',{min:0,max:2,unit:100,label:'強さ',def:()=>.5,onChange:v=>{ U.uWind.value=P.windOn ? v : 0; shadowDirty=true; }});
K.slider(windUI,P,'windDir',{min:0,max:360,step:1,label:'風向き',def:()=>30,onChange:setDir});
// 満開のサクラのときだけ出す。木は作り直さない（175-petals.js）
const petalCtl=K.toggle(windUI,P,'petals',{label:'花びらを舞わせる',onChange:()=>petals.sync()});

/* ---------- LOD設定（中身は 136-lod-view.js） ---------- */
lodView.mount(UI.page('lod','LOD設定'),lodBar);

function tcShow(){
  clearDrawing.show(treeProject.edited());
  regrowTree.show(!!grownFor(P) && grownFor(P).by!==GROWN_BY);
  const active=!!P.trunkCurve && P.useTrunkCurve;
  tcCtl.show(!!P.trunkCurve);
  tcModeCtl.show(active);
  const guided=active && P.trunkCurveMode==='guide';
  bendCtl.show(!guided);
  // 道しるべの線は、幹の向きを自分で決める
  for(const c of leanCtls) c.show(!guided);
}
function syncOptions(){
  const cherry=P.species==='サクラ', bloom=cherry && P.blossom;
  const conifer=SPECIES[P.species].kind==='conifer';
  blossomCtl.show(cherry);
  autumnCtl.show(SPECIES[P.species].autumn!==undefined && P.leaves);
  petalCtl.show(bloom && P.leaves);
  amountCtl.name(bloom ? '花の量' : '葉の量').show(P.leaves);
  sizeCtl.name(conifer ? '小枝の長さ（cm）' : P.species==='マツ' ? '針葉の長さ（cm）' : '葉の大きさ（cm）').show(P.leaves && !bloom);
  for(const c of rootCtls) c.show(P.roots);
  tcShow(); UI.outline();
}

/* ---------- ファイル ---------- */
const projectFile=K.el('input',{type:'file',accept:'.json,application/json'});
projectFile.onchange=async()=>{
  const file=projectFile.files[0];
  projectFile.value='';
  if(!file) return;
  if(file.size>8*1024*1024) return K.tell('8 MB以下の樹形JSONを選んでください。');
  try {
    treeProject.restore(await file.text());
  } catch {
    return K.tell('樹形を読み込めませんでした。JSONの内容とバージョンを確認してください。');
  }
  applyTreeChange();
  $('msg').textContent=file.name+' を開きました';
};
// いまの木の骨組みの控え。値を変えて作り直している間は null
const grownNow=()=>grownFor(P) || (tree?.grown?.key===grownKey(P) ? tree.grown : null);
$('open').onclick=()=>projectFile.click();
// Artifact の中ではふつうのダウンロードが止められるので、用意されている保存の仕組みを使う。保存したら true
async function saveFile(name,blob){
  const downloads=await window.claude?.use?.('downloads').catch(()=>null) ?? null;
  if(downloads){
    try { await downloads.save({filename:name,data:blob}); return true; }
    catch(e){ if(e?.code!=='declined') K.tell('保存できませんでした。'+(e?.message ?? '')); return false; }
  }
  const a=K.el('a',{href:URL.createObjectURL(blob),download:name});
  document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  return true;
}
$('save').onclick=async()=>{
  const name='Arbora-'+P.species+'-'+P.seed+'.json';
  if(await saveFile(name,new Blob([treeProject.save(grownNow() || generate(derive(P)).grown)],{type:'application/json'}))) $('msg').textContent=name+' を保存しました';
};

/* ---------- 視点 ---------- */
const treeTop=()=>{ let t=0; if(tree) for(const y of tree.py) t=Math.max(t,y); return t; };
// 木の全体をその向きから見る。造形で手元に寄っているときは、寄ったまま向きだけを変える
function viewFrom(axis){
  if(!tree) return;
  if(!UI.shaping) { frameTree(tree,axis); return; }
  const distance=camera.position.distanceTo(controls.target);
  camera.position.set(...axis).setLength(distance).add(controls.target);
  controls.update();
}
const views={
  fit:()=>{ if(tree) frameTree(); },
  front:()=>viewFrom([0,0,1]),
  side:()=>viewFrom([1,0,0]),
  top:()=>viewFrom([0,1,.00001]),
  up:()=>{
    if(!tree) return;
    const top=treeTop(), r=Math.max(1.2,(tree.width||4)*.16);
    controls.target.set(0,top*.62,0);
    camera.position.set(r*.8,1.6,r*.6);
    controls.update();
  },
};
for(const b of $('views').querySelectorAll('button')) b.onclick=()=>views[b.dataset.view]();

/* ---------- 使い方と、木の上の知らせ ---------- */
$('helpbtn').onclick=()=>$('help').showModal();
$('cancelbuild').onclick=()=>cancelBuild();
$('autosavehelp').textContent=isMobile() ? 'スマホでは自動保存しないので、開き直すと最初からです。' : '作業は自動で保存され、開き直すと続きから始まります。';
// 知らせ（#msg）は、読み終える頃に消す。「…」で終わる途中経過は、次の知らせまで残す
{
  const msg=$('msg'); let timer=0;
  new MutationObserver(()=>{
    clearTimeout(timer); msg.classList.remove('old');
    const text=msg.textContent; if(!text || text.endsWith('…')) return;
    timer=setTimeout(()=>msg.classList.add('old'),4000+60*text.length);
  }).observe(msg,{childList:true,characterData:true,subtree:true});
}

syncOptions();
