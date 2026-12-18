$('regen').onclick = () => { P.seed = 1 + Math.floor(Math.random() * 9998); applyTreeChange(); };
$('regen').disabled = false;
// 再生中の木を切り替えたら、予約済みのフレームから新しい樹齢を上書きしない。
let playback = null;
function stopGrowth(restoreAge=true){
  if(!playback) return;
  if(restoreAge){ P.age=playback.end; ageCtl.updateDisplay(); }
  playback=null;
  $('play').textContent='成長を再生';
}
$('play').disabled=false;
$('play').onclick=()=>{
  if(playback){ stopGrowth(); rebuild(); return; }
  const run=playback={end:P.age};
  $('play').textContent='停止';
  let y=1;
  const step=()=>{
    if(playback!==run) return;
    P.age=y++;
    ageCtl.updateDisplay();
    // 途中で作れない年があっても、ボタンが「停止」のまま固まらないように元へ戻す
    try { rebuild(); } catch (e) { console.error(e); $('msg').textContent='成長の再生を続けられませんでした：'+e.message; stopGrowth(); rebuild(); return; }
    if(y>run.end) stopGrowth();
    else setTimeout(()=>requestAnimationFrame(step),60);
  };
  step();
};
{ const info = document.querySelector('.info'), fb = $('fold');
  const setFold = f => { info.classList.toggle('folded', f); fb.setAttribute('aria-expanded', String(!f)); fb.textContent = f ? '▼' : '▲'; fb.title = f ? '開く' : '畳む'; };
  let f0 = innerWidth < 600; try { const v = localStorage.getItem('tree-info-folded'); if (v !== null) f0 = v === '1'; } catch {}
  setFold(f0);
  fb.onclick = () => { const f = !info.classList.contains('folded'); setFold(f); try { localStorage.setItem('tree-info-folded', f ? '1' : '0'); } catch {} }; }

