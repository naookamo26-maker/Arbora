#!/bin/bash
# usage: mk.sh name 'JS assignments' [w h]
cd /tmp/treedeps
n=$1; js=$2; W=${3:-900}; H=${4:-900}
sed -e 's|https://cdn.jsdelivr.net/npm/three@0.170.0/|/node_modules/three/|g' -e 's|https://cdn.jsdelivr.net/npm/lil-gui@0.20.0/|/node_modules/lil-gui/|g' -e '/fonts.googleapis/d' \
  -e "s|^schedule(true);\$|$js; document.querySelector('.info').style.display='none'; gui.hide(); schedule(true); setTimeout(()=>console.log('STAT '+[...document.querySelectorAll('#stats dt')].map((d,i)=>d.textContent+':'+document.querySelectorAll('#stats dd')[i].textContent).join(' ')),15000);|" \
  ${SRC:-/home/claude/tree-app/index.html} > $n.html
timeout 480 google-chrome --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --window-size=$W,$H --virtual-time-budget=25000 --enable-logging=stderr --v=0 --screenshot=/tmp/treedeps/$n.png http://localhost:8766/$n.html 2>&1 | grep -E "STAT|Uncaught|Error" | sed 's/.*CONSOLE[^"]*"//' | head -5
