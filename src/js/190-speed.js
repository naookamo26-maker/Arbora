/* 一時的：描き方ごとの描画時間を、この端末で測る。計測が済んだら、このファイルごと消す */
{
  const sel=[...document.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.textContent==='透過処理の軽量化重視'));
  const hint=document.querySelector('.hint.lines'), box=UIKit.el('div',{id:'speed'}), go=UIKit.el('button',{type:'button',textContent:'描画時間を4つの描き方で測る'}), tree_=UIKit.el('button',{type:'button',textContent:'計測用のケヤキを出す'}), out=UIKit.el('p',{className:'hint',textContent:'計測用の一時的な機能です。まず計測用のケヤキを出し、次に測ります。いまの視点のまま4つを順に描いて比べます。測っている間は触らずにお待ちください。'}), grid=UIKit.el('table',{className:'lodset'});
  box.style.cssText='margin:10px 0;padding:10px;border:1px solid currentColor;border-radius:8px'; grid.style.width='100%'; box.append(tree_,go,out,grid); hint.after(box);
  const nap=ms=>new Promise(r=>setTimeout(r,ms)), px=new Uint8Array(4);
  const ready=async name=>{ lodSettings.setLeaf(name); for(let i=0;i<3;i++) await new Promise(requestAnimationFrame); const until=performance.now()+120000; while(performance.now()<until){ await nap(200); if(lodView.ready&&!$('busy').classList.contains('on')&&(lodSettings.style()?leafCards.ready:true)) break; } await nap(500); invalidate(); await nap(700); };
  go.style.marginTop=tree_.style.marginBottom='4px';
  tree_.onclick=()=>{
    if($('busy').classList.contains('on')) return;
    const s=[...document.querySelectorAll('select')].find(e=>[...e.options].some(o=>o.textContent==='ケヤキ'));
    s.selectedIndex=[...s.options].findIndex(o=>o.textContent==='ケヤキ'); s.dispatchEvent(new Event('change',{bubbles:true}));
    P.age=50; editHistory.changeSeed(12); applyTreeChange(); UIKit.refreshAll(); wantFrame=true;
    lodView.state.auto=false; lodView.state.pick=0; UIKit.refreshAll();
    out.textContent='シード12・50年のケヤキを作っています。LOD0 が出たら測れます。前の木には、上の「↶」で戻れます。';
  };
  go.onclick=async()=>{
    if(!leafCardsFit()){ out.textContent='この木ではカードを使えないので、比べられません。「計測用のケヤキを出す」を押してください。'; return; }
    if(!trunk||$('busy').classList.contains('on')){ out.textContent='木ができてから押してください。'; return; }
    if(lodView.state.mode===LOD_OFF){ out.textContent='「表示するLOD」で LOD0 などを選んでから押してください。'; return; }
    go.disabled=true; const before={leaf:lodSettings.value.leaf,steps:lodSettings.value.steps.map(x=>({...x}))}, gl=renderer.getContext(), rows=[]; grid.replaceChildren();
    try{
      for(const [name,s] of Object.entries(LEAF_STYLES)){
        out.textContent='「'+s.label+'」を測っています…'; await ready(name);
        // GPU が描き終わるまで待つため、1画素を読み戻す
        const draw=()=>{ renderer.render(scene,camera); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px); };
        for(let i=0;i<3;i++) draw(); await nap(50);
        const t=[]; const end=performance.now()+1500;
        while(t.length<3||performance.now()<end&&t.length<200){ const n=t[0]<100?4:1, a=performance.now(); for(let i=0;i<n;i++) draw(); t.push((performance.now()-a)/n); if(t.length%5===0) await nap(0); }
        t.sort((a,b)=>a-b); rows.push([s.label,renderer.info.render.triangles,t[t.length>>1]]);
      }
      const size=renderer.getDrawingBufferSize(new THREE.Vector2());
      grid.replaceChildren(UIKit.el('tr',{},...['描き方','三角形','1コマ（ms）'].map(textContent=>UIKit.el('th',{textContent}))),...rows.map(([l,n,ms])=>UIKit.el('tr',{},...[l,n.toLocaleString('ja-JP'),ms.toFixed(1)].map(textContent=>UIKit.el('td',{textContent})))));
      out.textContent='小さいほど軽く描けています。画面 '+size.x+'×'+size.y+' 画素、三角形は地面なども含む数です。影の描き直しは含みません。'+(isMobile()?'スマホの「見た目重視」は、LOD0 では軽い形で映すため、書き出す木より少なくなります。':'');
    }catch(e){ out.textContent='測れませんでした。'+e.message; }
    Object.assign(lodSettings.value,before); lodSettings.done(); go.disabled=false;
  };
}

