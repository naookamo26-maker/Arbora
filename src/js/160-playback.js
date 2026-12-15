$('regen').onclick = () => { P.seed = 1 + Math.floor(Math.random() * 9998); resetCrown(); resetTrunkCurve(); gui.controllersRecursive().forEach(c => c.updateDisplay()); schedule(false); };
$('regen').disabled = false;
// 成長を再生：1年目から今の樹齢まで、1年ずつ育つ様子を見せる（シミュレーションは1回だけ）
{ const btn = $('play'); let playing = false;
  btn.disabled = false;
  btn.onclick = () => {
    if (playing) { playing = false; return; }
    playing = true; btn.textContent = '停止';
    const end = P.age; let y = 1;
    const step = () => {
      if (!playing || y > end) { playing = false; btn.textContent = '成長を再生'; P.age = end; ageCtl.updateDisplay(); rebuild(); return; }
      P.age = y; ageCtl.updateDisplay(); rebuild();
      y++; setTimeout(() => requestAnimationFrame(step), 60);
    };
    step();
  };
}
{ const info = document.querySelector('.info'), fb = $('fold');
  const setFold = f => { info.classList.toggle('folded', f); fb.setAttribute('aria-expanded', String(!f)); fb.textContent = f ? '▼' : '▲'; fb.title = f ? '開く' : '畳む'; };
  let f0 = innerWidth < 600; try { const v = localStorage.getItem('tree-info-folded'); if (v !== null) f0 = v === '1'; } catch {}
  setFold(f0);
  fb.onclick = () => { const f = !info.classList.contains('folded'); setFold(f); try { localStorage.setItem('tree-info-folded', f ? '1' : '0'); } catch {} }; }

