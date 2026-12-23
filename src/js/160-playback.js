$('regen').onclick = () => editHistory.changeSeed(1 + Math.floor(Math.random() * 9998));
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
  modeler.leave();
  const run=playback={end:P.age};
  clearTimeout(pending); buildRun++; meshBuilder.cancel(); busy(false);   // 作りかけの生成があれば捨てる
  $('play').textContent='停止';
  let y=1;
  const step=async()=>{
    if(playback!==run) return;
    P.age=y++;
    ageCtl.update();
    // 途中で作れない年があっても、ボタンが「停止」のまま固まらないように元へ戻す
    try {
      if(y<=run.end){
        // 途中の年は骨格と葉の配置だけを作って簡易表示で見せる（枝のメッシュ・本番の葉は作らない）。成長の結果は続きから計算する
        const grown=await growTree(derive(P));
        if(playback!==run) return;
        treePreview.show(grown, treePreview.GROWING+'　'+P.age+' 年');
      } else if(await rebuild()===null || playback!==run){   // 最後の年だけ完成した木。別の操作で置き換わったら終わる
        if(playback===run) stopGrowth(false);
        return;
      }
    } catch (e) {
      if(e===BUILD_CANCELLED){ if(playback===run) stopGrowth(false); return; }   // 中止しても「停止」のまま残さない
      console.error(e); $('msg').textContent='成長の再生を続けられませんでした：'+e.message; stopGrowth(); schedule(false); return;
    }
    if(y>run.end){ busy(false); stopGrowth(); }   // rebuild を直接呼んでいるので、状態バーの表示はここで消す
    else setTimeout(()=>requestAnimationFrame(step),60);
  };
  step();
};
