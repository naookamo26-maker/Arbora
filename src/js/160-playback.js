$('regen').onclick = () => { P.seed = 1 + Math.floor(Math.random() * 9998); applyTreeChange(); };
$('regen').disabled = false;
// 再生中の木を切り替えたら、予約済みのフレームから新しい樹齢を上書きしない。
let playback = null;
function stopGrowth(restoreAge=true){
  if(!playback) return;
  if(restoreAge){ P.age=playback.end; ageCtl.update(); }
  playback=null;
  $('play').textContent='成長を再生';
}
$('play').disabled=false;
$('play').onclick=()=>{
  if(playback){ stopGrowth(); schedule(false); return; }
  const run=playback={end:P.age};
  $('play').textContent='停止';
  let y=1;
  const step=async()=>{
    if(playback!==run) return;
    P.age=y++;
    ageCtl.update();
    // 途中で作れない年があっても、ボタンが「停止」のまま固まらないように元へ戻す
    try {
      if(await rebuild()===null || playback!==run) return;   // 別の操作で生成が置き換わった
    } catch (e) {
      if(e===BUILD_CANCELLED) return;
      console.error(e); $('msg').textContent='成長の再生を続けられませんでした：'+e.message; stopGrowth(); schedule(false); return;
    }
    if(y>run.end) stopGrowth();
    else setTimeout(()=>requestAnimationFrame(step),60);
  };
  step();
};
