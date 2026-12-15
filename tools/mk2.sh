#!/bin/bash
# headless Chrome で描画を確認する。
# 使い方（リポジトリの直下で）: SRC=<html> bash tools/mk2.sh 名前 "JS" [幅 高さ]
#   前提: python3 tools/build.py 済み、npm ci 済み、
#         python3 -m http.server 8766 --directory dist を動かしておく（落ちやすいので毎回 curl で確認）。
#   SRC の既定は dist/index.html。結果は dist/名前.png、コンソールの STAT 行に樹高・節点・三角形数。
#   JS に | と & は使えない（sed の区切りと置換記号になるため）。
cd "$(dirname "$0")/.."
n=$1; js=$2; W=${3:-900}; H=${4:-900}
ln -sfn ../node_modules dist/node_modules
sed -e 's|https://cdn.jsdelivr.net/npm/three@0.170.0/|/node_modules/three/|g' -e 's|https://cdn.jsdelivr.net/npm/lil-gui@0.20.0/|/node_modules/lil-gui/|g' -e '/fonts.googleapis/d' \
  -e "s|^schedule(true);\$|$js; document.querySelector('.info').style.display='none'; gui.hide(); schedule(true); setTimeout(()=>console.log('STAT '+[...document.querySelectorAll('#stats dt')].map((d,i)=>d.textContent+':'+document.querySelectorAll('#stats dd')[i].textContent).join(' ')),15000);|" \
  ${SRC:-dist/index.html} > dist/$n.html
timeout 480 google-chrome --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --window-size=$W,$H --virtual-time-budget=25000 --enable-logging=stderr --v=0 --screenshot=$PWD/dist/$n.png http://localhost:8766/$n.html 2>&1 | grep -E "STAT|Uncaught|Error" | sed 's/.*CONSOLE[^"]*"//' | head -5
