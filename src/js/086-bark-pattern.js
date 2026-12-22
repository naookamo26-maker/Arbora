/* ---------- 樹皮形状の高さフィールドと画像マップ整形 ----------
   画面に依存しない処理なので、枝のメッシュを作る Worker（131-mesh-worker.js）でも使う（052 の BARK2.meshHeight、050・055 の BARK2.tile）。
   実物の樹皮の特徴（割れ目の向きと大きさ、剥がれ方、皮目、地衣類など）を樹種ごとに組み立てる。
   1枚は実寸で約 tile m 四方。横（u）が幹の周方向、縦（v）が幹の長さ方向。継ぎ目なく繰り返す。
   表示用の画像素材は別に保持し、この高さフィールドは形状・苔の配置にのみ使う。 */
function BARK2_FACTORY(){
  const fr = x => x - Math.floor(x), cl = x => x < 0 ? 0 : x > 1 ? 1 : x;
  const ss = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;
  function hash(x, y, s){ let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return h >>> 0; }
  const rnd = (x, y, s) => hash(x, y, s) / 4294967296;
  // 周期つきのグラディエントノイズ（-1〜1 くらい）
  const GX = new Float32Array(1024), GY = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { GX[i] = Math.cos(i / 1024 * 6.2831853); GY[i] = Math.sin(i / 1024 * 6.2831853); }
  function pn(x, y, P, Q, s){
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    let X0 = xi % P; if (X0 < 0) X0 += P; let Y0 = yi % Q; if (Y0 < 0) Y0 += Q;
    const X1 = X0 + 1 === P ? 0 : X0 + 1, Y1 = Y0 + 1 === Q ? 0 : Y0 + 1;
    let h = hash(X0, Y0, s) & 1023; const a = GX[h] * fx + GY[h] * fy;
    h = hash(X1, Y0, s) & 1023; const b = GX[h] * (fx - 1) + GY[h] * fy;
    h = hash(X0, Y1, s) & 1023; const c = GX[h] * fx + GY[h] * (fy - 1);
    h = hash(X1, Y1, s) & 1023; const d = GX[h] * (fx - 1) + GY[h] * (fy - 1);
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 1.4;
  }
  // fbm：fx, fy は u, v 方向の基本周波数（整数で継ぎ目なし）
  function fbm(u, v, fx, fy, oct, s, g = 0.5){
    let a = 1, t = 0, n = 0;
    for (let o = 0; o < oct; o++) { t += a * pn(u * fx, v * fy, fx, fy, s + o * 31); n += a; a *= g; fx *= 2; fy *= 2; }
    return t / n;
  }
  // 周期つきのボロノイ：F1, F2（セル単位の距離）とセルの乱数 id
  const W = { f1: 0, f2: 0, id: 0, cx: 0, cy: 0 };
  function wor(u, v, nx, ny, s, jit = 0.9){
    const x = u * nx, y = v * ny, xi = Math.floor(x), yi = Math.floor(y);
    let f1 = 9, f2 = 9, id = 0, cx = 0, cy = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const X = xi + i, Y = yi + j, Xw = ((X % nx) + nx) % nx, Yw = ((Y % ny) + ny) % ny;
      const px = X + 0.5 + (rnd(Xw, Yw, s) - 0.5) * jit, py = Y + 0.5 + (rnd(Xw, Yw, s + 7) - 0.5) * jit;
      const ex = px - x, ey = py - y, d = Math.sqrt(ex * ex + ey * ey);
      if (d < f1) { f2 = f1; f1 = d; id = rnd(Xw, Yw, s + 13); cx = px; cy = py; } else if (d < f2) f2 = d;
    }
    W.f1 = f1; W.f2 = f2; W.id = id; W.cx = cx; W.cy = cy; return W;
  }
  const palette=Object.create(null);
  const hex = h => palette[h] || (palette[h]=[1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255));
  const lerp3 = (o, a, b, t) => { o[0] = mix(a[0], b[0], t); o[1] = mix(a[1], b[1], t); o[2] = mix(a[2], b[2], t); return o; };

  // 樹種ごとの1画素：(u, v) → 高さ h(0〜1)、色 c[3]、ラフネス r
  // 同じUVで色と立体の縁を決める。大板と小板はどちらもタイル境界を閉じる。
  // 画像座標では下が +v。下端ほど厚く、割れ目の手前で片側の縁が浮く。
  function pineScale(u,v,large,broad=large){
    // 太い下幹の辺は約36mm。大板は幅約29cm、縁には約2辺の遷移を残す。
    // 細い層は従来の周期を保つ。色にも同じ大板の境界を使う。
    if(broad){
      const x=u+.034*fbm(u,v,3,2,2,301), y=v+.058*fbm(u,v,3,3,2,317);
      const w=wor(x,y,3,2,321,.88);
      const edge=w.f2-w.f1, across=x*3-w.cx, down=y*2-w.cy;
      const tilt=ss(-.36,.42,down+.42*(w.id-.5)*across);
      const face=ss(0,.44,edge);
      const lip=tilt*(1-ss(.25,.64,edge));
      return face*(.51+.24*w.id+.19*tilt+.29*lip)-.43;
    }
    const nx=large ? 4 : 8, ny=large ? 2 : 4;
    const x=u+.044*fbm(u,v,4,2,2,301), y=v+.078*fbm(u,v,3,4,2,317);
    const w=wor(x,y,nx,ny,large ? 321 : 331,.94);
    const edge=w.f2-w.f1, across=x*nx-w.cx, down=y*ny-w.cy;
    const tilt=cl(.48+down+.62*(w.id-.5)*across);
    const face=ss(.015,.30,edge);
    const lip=ss(.42,.82,tilt)*(1-ss(.18,.5,edge));
    return face*(.44+.28*w.id+.32*tilt+.27*lip)-.43;
  }

  const SP = {
    // ケヤキ：灰色〜灰褐色のなめらかな地肌に、小さく盛り上がった橙褐色の皮目（横に少し長い点）が一面に散る。
    //         ところどころ薄い横じわと、緑がかった灰色の地衣類のくすみ（参考写真に合わせた）
    keyaki: { tile: 0.35, ns: 2.4, f(u, v, o){
      const m = fbm(u, v, 5, 5, 5, 3), fine = fbm(u, v, 60, 60, 3, 5);
      // 皮目：細かいボロノイの点。横に1.6倍ほど長い楕円で、大きさと出方にむらをつける
      const w = wor(u, v, 24, 40, 21, 0.9);
      const dx = (w.cx - u * 24) / 24 * 40 / 2.4, dy = w.cy - v * 40;
      const dens = ss(-0.3, 0.3, fbm(u, v, 4, 6, 3, 77));                       // 皮目の多い所・少ない所
      const size = 0.085 + 0.22 * fr(w.id*7.23);
      const dot = (1 - ss(size * 0.6, size, Math.sqrt(dx * dx + dy * dy))) * (w.id < 0.13 + 0.55 * dens ? 1 : 0);
      const ring = (1 - ss(0.0, 0.04, Math.abs(fbm(u + 0.02 * m, v, 1, 10, 2, 12)))) * ss(0.0, 0.4, fbm(u, v, 3, 2, 2, 14));  // 薄い横じわ
      const moss = ss(0.1, 0.45, fbm(u, v, 6, 6, 4, 31)) * ss(0.2, 0.6, fbm(u, v, 30, 30, 2, 33) + 0.4);
      lerp3(o.c, hex('#6a675f'), hex('#9b988e'), cl(0.5 + 0.7 * m + 0.15 * fine));
      lerp3(o.c, o.c, hex('#76766a'), moss * 0.45);
      lerp3(o.c, o.c, hex('#5a574f'), ring * 0.25);
      lerp3(o.c, o.c, w.id < 0.5 ? hex('#b08a5e') : hex('#9a7550'), dot * 0.64);
      o.h = 0.5 + 0.04 * m + 0.015 * fine + 0.1 * dot - 0.03 * ring + 0.02 * moss;
      // 薄片の剥離。縁の細い影と露出した黄褐色の内皮を対応させる。
      const patch=fbm(u+0.035*m,v,4,3,5,53)+0.08*fine;
      const skin=ss(0.17,0.22,patch), lip=1-ss(0.01,0.045,Math.abs(patch-0.18));
      lerp3(o.c,o.c,hex('#b69870'),skin*0.65);
      lerp3(o.c,o.c,hex('#473c31'),lip*0.28);
      o.h-=0.048*skin+0.035*lip;
      o.r=0.77+0.1*dot-0.09*skin;
    } },
    // 地際の旧変位を保持するための高さ。上幹と材質は cherrySurface を使用。
    sakura: { tile: 0.4, ns: 2.2, f(u, v, o){
      const m = fbm(u, v, 3, 5, 4, 41), fine = fbm(u, v, 50, 50, 2, 6);
      // 皮目：横に長い楕円（長さ 1.5〜5cm、高さ 3〜5mm）。行ごとに少しずらして並べる
      const w = wor(u + 0.008 * fbm(u, v, 6, 40, 2, 3), v, 7, 40, 51, 0.6);
      const L = 1.8 + 5.3 * fr(w.id*6.12);                                               // 横の伸び
      const dx = (w.cx - u * 7) / 7 * 40 / L, dy = w.cy - v * 40;
      const r = Math.hypot(dx,dy*(0.92+0.75*fr(w.id*15.6))) + 0.18 * fbm(u, v, 60, 30, 2, 9);
      const show = w.id < 0.5 + 0.25 * ss(-0.3, 0.3, fbm(u, v, 3, 4, 2, 88)) ? 1 : 0;
      const len = (1 - ss(0.22, 0.3, r)) * show, lrim = (ss(0.16, 0.24, r) - ss(0.24, 0.32, r)) * show;
      const rough = fbm(u, v, 160, 120, 2, 71);                                  // 皮目の中のざらつき
      lerp3(o.c, hex('#87807d'), hex('#c2bcb8'), cl(0.5 + 0.8 * m + 0.1 * fine)); // 銀灰色の地肌
      lerp3(o.c, o.c, hex('#8a7470'), ss(0.0, 0.5, fbm(u, v, 2, 3, 3, 15)) * 0.35); // 少し紫がかる
      lerp3(o.c, o.c, hex('#3a2a20'), lrim * 0.7);
      lerp3(o.c, o.c, rough > 0 ? hex('#7a5638') : hex('#5a3e2a'), len * 0.95);
      o.h = 0.5 + 0.03 * m + len * (0.1 + 0.05 * rough) - lrim * 0.02;
      const band=fbm(u,v+0.012*m,2,72,2,32);
      lerp3(o.c,o.c,hex('#533b32'),0.24+0.19*band);
      // 桜の横長の皮目は中央が窪み、その縁に薄い盛り上がりが残る。
      o.h+=0.023*band+0.012*rough-0.14*len+0.085*lrim;
      o.h+=0.028*fbm(u,v,5,43,3,39);
      o.r=0.43+0.46*len+0.1*band;
    } },

    // マツ：縦長で不ぞろいな厚い板が、幅の不ぞろいな深く暗い割れ目で区切られる。板の表面は薄い層が何枚も重なって
    //       ぎざぎざに剥がれ、表は白っぽい灰色〜灰褐色、剥がれ跡に赤褐色がのぞく（参考写真に合わせた）
    matsu: { tile: 0.86, ns: 5.6, f(u, v, o){
      const wu = u + 0.035 * fbm(u, v, 7, 3, 3, 2), wv = v + 0.1 * fbm(u, v, 3, 5, 3, 5);
      const w = wor(wu, wv, 12, 3, 9, 1.0), e = w.f2 - w.f1, id = w.id;
      const jag = 0.14 * fbm(u, v, 55, 28, 4, 71, 0.6);                          // 板のふちをぎざぎざにする
      // wor は作業領域を再利用するため、小板を求める前に板内の位置を保存。
      const across=wu*12-w.cx, along=wv*3-w.cy;
      const gap = 0.012 + 0.048 * (0.5 + 0.5 * fbm(u, v, 4, 6, 2, 3));              // 割れ目の幅は場所で変わる
      const plate = ss(gap, gap + 0.085, e + jag);
      // 板の中にも小さな割れ（小板に分かれる）
      const w2 = wor(wu + 0.02 * fbm(u, v, 20, 20, 2, 8), wv, 26, 8, 31, 1.0), e2 = w2.f2 - w2.f1;
      const sub2 = ss(0.0, 0.1, e2 + 0.5 * jag), id2 = w2.id;
      const m = fbm(u, v, 14, 10, 4, 7), fine = fbm(u, v, 80, 60, 3, 13, 0.6);
      const lf = (0.5 + 0.5 * fbm(u, v, 12, 8, 4, 19)) * 3 + id2 * 2.5;          // 重なった薄い層の段
      const layer = fr(lf), lvl = Math.floor(lf);
      const edgeL = 1 - ss(0.0, 0.12, layer);
      const red = plate * sub2 * ss(0.1, 0.4, fbm(u, v, 5, 4, 3, 29) + 0.15 * id2) * 0.6;
      const pale = cl(0.5 + 0.8 * m + 0.25 * fine + 0.2 * (id2 - 0.5));
      lerp3(o.c, hex('#463931'), hex('#93867a'), pale);                          // 板の表：灰褐色〜白っぽい灰色
      lerp3(o.c, o.c, hex('#a88d72'), ss(0.1, 0.6, fbm(u, v, 6, 5, 3, 41)) * 0.5);   // ところどころ黄褐色
      lerp3(o.c, o.c, hex('#a3604c'), red);                                      // 剥がれ跡の赤褐色
      lerp3(o.c, o.c, hex('#b2a292'), edgeL * plate * 0.14);                      // 層の縁が白っぽく光る
      lerp3(o.c, o.c, hex('#3a2e27'), (1 - sub2) * plate * 0.38);                 // 小板のすき間
      lerp3(o.c, o.c, hex('#2a201b'), (1 - plate) * 0.9);                        // 割れ目の奥
      lerp3(o.c, o.c, hex('#251b16'), 1 - ss(0.0, gap, e + jag));
      o.h = 0.08 + 0.5 * Math.pow(plate, 0.5) * (0.75 + 0.25 * sub2) + plate * (0.08 * layer + 0.03 * lvl + 0.05 * fine);
      const chips=plate*ss(0.18,0.44,fine+0.18*m);
      lerp3(o.c,o.c,hex('#ad6745'),chips*0.23);
      // 松の樹皮の小板に縦方向の繊維を通す。
      const fibres=fbm(wu,wv,68,13,3,86);
      o.h+=0.035*chips-0.065*(1-sub2)*plate+0.046*plate*fibres;
      // 板ごとに傾きと厚みを変え、片側だけ浮いた縁に欠けと露出面を作る。
      const tilt=along*(id-0.5)+across*(fr(id*17)-0.5);
      const rim=plate*(1-ss(gap+0.05,gap+0.24,e+jag));
      const lift=rim*ss(-0.06,0.25,tilt+0.16*m);
      const loss=rim*ss(0.12,0.42,m+0.32*fine+0.18*(id2-0.5));
      const lip=lift*(1-loss)*sub2;
      o.h+=plate*(0.20*(id-0.5)+0.14*tilt+0.09*(id2-0.5))+0.14*lip-0.23*loss;
      lerp3(o.c,o.c,hex('#b6a18b'),lip*0.37);
      lerp3(o.c,o.c,hex('#74432b'),loss*0.65);
      // 板の重なりは色にだけ薄く焼き込み、微細な高さ・法線に二重加算しない。
      const scales=.68*pineScale(u,v,true)+.32*pineScale(u,v,false);
      lerp3(o.c,o.c,hex('#30251f'),.46*(1-ss(-.32,.06,scales)));
      lerp3(o.c,o.c,hex('#b39e87'),.16*plate*ss(.23,.58,scales));
      o.r=0.97-0.20*plate+0.08*fine+0.06*fibres+0.09*lip-0.08*loss;
    } },
    // スギ：形だけを CEDAR_HEIGHT から作る。画像は tools/make-cedar-bark.py が同じ高さから描く（1枚0.9m）
    sugi: { tile: 0.9 },
  };

  // 断面を一周する独立した板の層。周方向だけを一周で閉じ、軸方向は23段で一周期。
  // 下縁を高くして上へ寝かせる。細かい割れや色、法線のタイルには混ぜない。
  function pinePlateHeight(turn,row,columns){
    const v=row/23;
    const x=turn+.29*fbm(turn,v,columns,12,2,201)/columns;
    const y=v+.38*fbm(turn,v,columns,15,2,207)/23;
    const w=wor(x,y,columns,23,211,.94);
    const across=x*columns-w.cx, along=y*23-w.cy;
    const lift=cl(.5-along+.5*across*(w.id-.5));
    const edge=ss(.01,.26,w.f2-w.f1);
    return edge*(.21+.66*lift+.20*w.id)-.37;
  }

  // 高さから法線（OpenGL 形式）と AO を求める
  function boxBlur(src, R, r, passes=2){
    const a = new Float32Array(src), t = new Float32Array(src.length), w = 2 * r + 1;
    for (let pass = 0; pass < passes; pass++) {
      for (let y = 0; y < R; y++) { const row = y * R; let s = 0; for (let x = -r; x <= r; x++) s += a[row + ((x % R) + R) % R];
        for (let x = 0; x < R; x++) { t[row + x] = s / w; s += a[row + (x + r + 1) % R] - a[row + ((x - r) % R + R) % R]; } }
      for (let x = 0; x < R; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[(((y % R) + R) % R) * R + x];
        for (let y = 0; y < R; y++) { a[y * R + x] = s / w; s += t[((y + r + 1) % R) * R + x] - t[(((y - r) % R + R) % R) * R + x]; } }
    }
    return a;
  }
  // 板の中心・傾き・寸法は周期格子ごとに一度だけ決める。
  function pineCells(nx,ny,seed){
    const cells=[];
    for(let y=0;y<ny;y++) for(let x=0;x<nx;x++){
      const q=rnd(x,y,seed);
      cells.push({q, x:.5+.64*(q-.5), y:.5+.65*(rnd(x,y,seed+11)-.5),
        slope:.32*(rnd(x,y,seed+15)-.5), wide:.54+.34*rnd(x,y,seed+21),
        len:.66+.66*rnd(x,y,seed+24)});
    }
    return {nx,ny,cells};
  }

  // 傾いた板が重なる位置では、手前の板で色と高さの両方を決める。
  function pineFace({nx,ny,cells},u,v,noise,fibre,out){
    const x=u*nx,y=v*ny,ix=Math.floor(x),iy=Math.floor(y);
    let best=-1;
    for(let j=iy-1;j<=iy+1;j++) for(let i=ix-1;i<=ix+1;i++){
      const cell=cells[((j+ny)%ny)*nx+(i+nx)%nx];
      const dy=y-j-cell.y,t=dy/cell.len,dx=x-i-cell.x-cell.slope*dy;
      const curve=cell.wide*(.73+.29*Math.sin(cl(.5+.5*t)*Math.PI));
      const d=Math.sqrt((dx/curve)**2+t*t)+noise;
      const mask=1-ss(.91,1.025,d),flow=ss(-.78,.90,t);
      const h=mask*(.16+.48*flow+.12*cell.q+.030*fibre);
      if(h<=best) continue;
      best=h;
      out.h=h; out.id=cell.q; out.plate=mask; out.flow=flow;
      out.rim=mask*ss(.63,.92,d);
      out.lip=out.rim*ss(.26,.82,flow);
    }
  }

  // 旧高さから割れ・繊維の残差だけを抽出。旧PBR一式の再生成は不要。
  function finishPine(H,C,RO,R){
    const fine=boxBlur(H,R,Math.max(1,Math.round(9*R/1024)),1);
    const mid=boxBlur(H,R,Math.max(1,Math.round(30*R/1024)),1);
    const big=pineCells(8,4,401),small=pineCells(19,10,647);
    const a={},b={},o={c:[0,0,0]};
    for(let y=0,i=0;y<R;y++) for(let x=0;x<R;x++,i++){
      const u=(x+.5)/R,v=(y+.5)/R;
      const wu=u+.043*fbm(u,v,5,3,3,18)+.015*fbm(u,v,19,14,2,21);
      const wv=v+.055*fbm(u,v,3,5,3,32)+.018*fbm(u,v,15,18,2,36);
      const grit=fbm(u,v,74,59,4,135,.60), fibre=fbm(wu,wv,70,15,4,84,.55), macro=fbm(u,v,6,5,4,170);
      const jag=.085*fbm(u,v,47,35,3,166);
      pineFace(big,wu,wv,jag+.035*grit,fibre,a);
      pineFace(small,wu,wv,jag+.035*grit,fibre,b);
      const peel=ss(-.17,.24,macro+.28*(a.id-.5))*.65;
      const under=ss(.10,.36,a.h);
      const line=(1-ss(.035,.12,fr(a.flow*3.6+.14*fibre+.8*a.id)))*a.plate*ss(.25,.66,a.flow);
      o.h=.02+a.h*1.32+.29*b.h*peel+.062*line+.032*fibre+.025*grit;
      const d=H[i]-fine[i],m=H[i]-mid[i];
      H[i]=o.h+.13*d+.045*m;
      if(!C) continue;
      const tone=cl(.29+.56*a.id+.47*macro+.18*grit+.11*fibre);
      lerp3(o.c,hex('#392b22'),hex('#aaa59a'),tone);
      lerp3(o.c,o.c,hex('#a07250'),(1-under)*.48+a.rim*.16);
      lerp3(o.c,o.c,hex('#33251f'),(1-a.plate)*.85);
      lerp3(o.c,o.c,hex('#7b4831'),a.lip*.40);
      lerp3(o.c,o.c,hex('#c5b8a4'),line*.19+a.lip*.30);
      lerp3(o.c,o.c,hex('#56463a'),peel*(1-b.plate)*.40);
      lerp3(o.c,o.c,hex('#a99c8a'),peel*b.plate*b.flow*.22);
      lerp3(o.c,o.c,hex('#4c3022'),(1-ss(.16,.35,a.flow))*a.plate*.55);
      lerp3(o.c,o.c,hex('#b78254'),a.rim*(1-a.flow)*.40);
      lerp3(o.c,o.c,hex('#31251f'),(1-ss(.065,.15,a.h))*.70);
      lerp3(o.c,o.c,hex('#ad9b86'),ss(.02,.39,grit+.16*fibre)*.16);
      o.r=cl(.87+.075*grit+.07*(1-a.plate)-.07*a.lip);
      // 地上高や面の向きは共有UVから復元できないため、周期的な退色だけ焼く。
      const weather=ss(.19,.44,macro+.24*grit)*.14;
      lerp3(o.c,o.c,hex('#919681'),weather);
      RO[i]=.72*o.r+.28*cl(RO[i]);
      for(let c=0;c<3;c++){
        const k=4*i+c;
        C[k]=.85*255*cl(o.c[c])+.15*C[k]+17*d+6*m-3;
      }
    }
  }

  // UVの実寸と細分割の基準は、桜の全段階で共通。
  function speciesName(name){
    return name==='sakuraYoung'||name==='sakuraMid' ? 'sakura' : name;
  }
  // 形状と材質のWorkerで同じ128²の周期格子を再現する。表示解像度や
  // 外部の色・法線・粗さに依存させず、材質の再生成だけでは形を変えない。
  const lowResolution=128;
  function pineLow(full){
    const R=lowResolution;
    let source=full;
    if(!source){
      source=baseHeight('matsu',R);
      finishPine(source,null,null,R);
    }
    // 0.86m タイルで約47mm幅の箱型フィルタを二度通す。
    return boxBlur(source,R,3);
  }
  function resampleLow(low,R){
    const n=lowResolution;
    if(R===n) return low;
    const out=new Float32Array(R*R);
    for(let y=0;y<R;y++){
      const v=(y+.5)*n/R-.5,j=Math.floor(v),fy=v-j;
      const top=(j&(n-1))*n,bottom=((j+1)&(n-1))*n;
      for(let x=0;x<R;x++){
        const u=(x+.5)*n/R-.5,i=Math.floor(u),fx=u-i;
        const l=i&(n-1),r=(i+1)&(n-1);
        out[y*R+x]=mix(mix(low[top+l],low[top+r],fx),mix(low[bottom+l],low[bottom+r],fx),fy);
      }
    }
    return out;
  }
  function cherryStage(name){
    return name==='sakuraYoung' ? 0 : name==='sakuraMid' ? 1 : 2;
  }
  // タイル幅40cmで約34mmの窓を二度通す。細い皮目は主に法線へ残す。
  function cherryLow(stage,full){
    const R=lowResolution;
    return boxBlur(full || baseHeight('sakura',R,cherrySurface(stage)),R,5);
  }
  /* 松の縦の割れ。樹皮の画像（pine-color.jpg）の板の境目をたどった、上下端がつながる7本の線。
     形（052 の barkHeightSampler）と画像の陰（100 の樹皮の読み込み）の両方がこれを読むので、面のくぼみと画像の割れが同じ位置に来る。
     x：画像の上端から等間隔の32点での横位置（1/1000）。depth：同じ点での深さ（0〜9） */
  const PINE_FISSURES=[
    {x:[62,44,50,47,52,55,61,54,52,56,57,56,39,23,-5,-10,9,36,29,63,61,38,9,-11,-10,-21,-14,-7,18,18,22,54],depth:'66677777777873783654955778766766'},
    {x:[153,142,135,130,128,168,194,205,212,213,217,186,164,152,141,138,147,154,152,177,185,181,171,172,169,170,177,166,151,147,149,150],depth:'78789488977598998987998898898878'},
    {x:[313,325,326,358,420,468,477,478,466,469,485,451,393,334,319,325,322,310,318,313,303,317,338,341,328,315,323,332,319,318,311,321],depth:'66837875755587788768777766686666'},
    {x:[467,466,467,454,413,385,354,349,356,365,384,375,395,433,456,456,465,471,477,466,463,473,482,494,502,507,515,514,494,481,469,472],depth:'76878666877785767888899986777676'},
    {x:[794,789,789,762,717,672,659,625,606,591,584,585,583,593,592,595,602,624,631,650,690,698,707,703,716,713,709,716,750,769,778,794],depth:'78979679777777776886776688757776'},
    {x:[672,671,651,659,709,768,800,799,805,791,780,769,768,767,750,740,740,722,709,688,628,600,584,590,618,628,631,623,628,619,641,654],depth:'66769796778888788784588557435676'},
    {x:[939,923,920,923,927,917,916,918,898,892,890,903,908,902,900,903,915,922,933,912,895,885,881,859,838,847,852,866,890,915,928,939],depth:'77676777889988766758898776768797'},
  ];
  // 割れの中心からの距離で決まる深さ（0：板の面、1：一番深い底）。reach は底から板の面までの幅（タイル比）
  function pineFissure(u,v,reach){
    const n=32,row=((-v)%1+1)%1*n,i=Math.floor(row)%n,j=(i+1)%n,t=row-Math.floor(row);
    let floor=0;
    for(const {x,depth} of PINE_FISSURES){
      const turn=x[j]-x[i], step=(turn-1000*Math.round(turn/1000))/1000;
      let d=u-(x[i]/1000+step*t);
      d=Math.abs(d-Math.round(d))/Math.hypot(1,step*n);
      floor=Math.max(floor,(+depth[i]*(1-t)+ +depth[j]*t)/9*Math.exp(-((d/reach)**2)));
    }
    return floor;
  }
  // 割れで区切られた板は中央が緩く膨らみ、割れ際で落ち込む。低周波の高さは板ごとの高低差に使う
  function pineRidges(R){
    const low=resampleLow(pineLow(),R), H=new Float32Array(R*R);
    const mean=low.reduce((sum,h)=>sum+h,0)/low.length, spread=Math.sqrt(low.reduce((sum,h)=>sum+(h-mean)**2,0)/low.length)||1;
    for(let y=0,i=0;y<R;y++) for(let x=0;x<R;x++,i++){
      const u=(x+.5)/R, v=-(y+.5)/R;
      H[i]=.075*(low[i]-mean)/spread-.86*pineFissure(u,v,.026)-.14*pineFissure(u,v,.06);
    }
    return H;
  }
  // 縦に長い帯の重なり。樹皮の画像と同じ高さを粗くした表で、上下左右がつながる
  const CEDAR_HEIGHT = { w: 96, h: 64, data: 'lIycyb2o06N8go1LK3eUmJm2q08vWH1xldLbzZp8SZ6kkpfV+MmIfYa87szTzOSKhpmhs5p2VzonPY+zpDU9kaOXdjqXzMqrqLO2tcCfg12Qra3D18eWR47XyLzF5rmZnJOYy8Cx262Dh4xHK3aUoqKsjFM3YIdnntvdwotfO3J8iZ/a+LmLhImv6M/Xvb+DhqCqvKV9W0AtUJe4qzVOnLSubDdwz9Wtsba6uL+jhlGata+32LyKKY/b0sPG672cnZJxxbe84bWIi4xELXGPqaeJY1c+cI5io+Pfq5JnO2yFkaTU9a+RjI6l5bzYroJueqetw6+FYkIzY6Kzq05bo72+YkNWxdevubS5u7eojFanva+t0axRMZ3l3MfF8MagiXlPt7HF5byLhYk1NVSCrqqHZlpEc49uq+jgp6R3Q2qQoKS64aiYkpKg3rXWoWZTda2vyLKJaT05dKytsnx+pru/ZE5Pna+zwbW6t7uxilWuxKunwaUuOKnx48rC7c+neUw4n6rF7MWQfIk1RDh+sauOeV9Jbop5revhpKh4TmqKsKKQsaeelpiexavRm00vfrKvyrOObjpJj7OXt5mTnqeyXlRWXGO6wJ6vrMW6emezyqisvacxP6n34MzF79Cvgz86bZq99MeObo4+VEWAtayRhGZPT16AtO/npqp5YXWAtoZ9nqekmZqgq6bHk0Eag7avzbOPbEBYnr2dt6qZfo+UXVtiX3DKzoeEp8y4VXa3zpiwxrA4S6P53s3F6NK3j0BMW428/LaLdZJFXk2Iu66TjXFWLjSEu/Trq6x8dX54jW6Gp6ijl5qor6qxjEMsk7mg0LKCWklorMShsa6gdYt/XWFrb4TP1YaCqMyEPYK60Yq0yqc1VJ/24dHD1s++mEVeXnix8J2ShZRWZlGUwLCTmIVkMD2Dv/bhrK+JiIV+fnaXs6mEdpuwtrCciFI/n7+T0rJwOkt0sb6GsbqsjYp9XGdzfIzBxYGLpMRPRo6505C80o8zXJ/p3dS8zdLHnEZqY3KoyJqajZBia1CZxLOSoaJ8MU2FxPzZsLOgnIyKiIOlu6BYPpu3vLieg1dGn8SV1rNnJkd7s6t/vcy2nYZ6XG18ho21o4OUnLhNYZiyzpbH3Hw2Z57W2Neyx9jSpld1ZHGcraChk3BldF2gyruTp7mNPGCNyv/Rs7eyqJGTk4+ywJtDEJC7wsGhflBMnMSK1a1xLkd4rKSFy9u6pYh9XXeHkIymjoeXmKZdcZ6mu57N43U1V5fG1ditrtLZq2x/YWqis6annWxvc2egz8OcrMOdT2mWzdW+tLm9sZSUnJq7xJs3AH29x8qme0tSm8B40Kd8PEtgl6KI1ejArI2HZn6Pk4uniYCQmIdqgJyIjp211ns1MorH2NazlrTYsYKHYWSlvK6up3l5aXGg08uksce0bGua0M69srnEuId5o6TCx5wzAGW8u82reUpWk8GC0JqETVRaiJGL3vDCtI+Sbn6PkoqwlXSGnIFwhoVEYZKq3Ig4LYHH2tW7kpfNr5aQZWCgw7q5sICCb3af1M+juMnGi3Cb0dW+sLLKv4FEm7DIyZcuHkeuZ7GrbUtahsCJyY+MXVtkfm2X6PG3u4+cenqKkY64nXV/ool2g3JAbIWJ3pZCNXrG2tbEn6THrqWccmOXxcTCtX6LcXWg19SmwMrOqXye0dzDsaXKw4M0fZ7JyYcmM0BvJFKdVEheisCRypmPbWV4glqg7/SwwoukhniHj5e+n2FyqI97dmNIfYpoxpFNP3bO2tzOlq/IraqmfHKeyMPDsXWTcnOe2Nmsw8vUwoefz+LMuJ/FtXY2V3bJv3YqQkxPIgxjRE1kjLmawpaPe2qCiFai7PWsyI6rjnqKjKTEpFtmr5KCcFtShJNtpINZQHHV3ePcg5i+rZiafo+zx8G5pmKWa3Wa0MChvsrY05Ch0OjVv5ypl2U6XobMq2QyS1ZYNxVAR2Byf5ujtpyahWeMkl6m2+ScxJeyi3+NirHLqmpmt5SJdGJchph5ooJjP2jY4eXdaHu2q2l+gqq4sq2SklqWbXuex6ehwMvf3Jem0e/dxp2alGJCapPLk1c3Sl1eSTBJVHGChJOpq5yegWWWoIW00syatJ+zeIaRh7jUq3luupeQfnVphpyDj3doRGjZ4928aW2rrl59hrOtpKeHjFmCaIKlsZKvxtHm4Jis1fDby56amGRMdJq0kF07SGJhW09SY3uKjZyuqaCdbnSeqKC+1cefoqi3gZKSgb3bsoVssJGSh4Vyg6GOe2ZpSmzW5NejhXaopVN+hbOppbKXlmhybIevkX64y9ru4pqx1ezT0aOgoGdYf6Gpk2RBSl9da2dXbYCPjqKzqqajgoOjqaTB2tCkmK67i56fjrzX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aT8fPTA1cv7/78ikj4pOec/lxIW/a09YfbK7tbusnaGbo5B2iK+ZpcijvLzGrIZ2wNjDztmu0Or84dSmmYJplrZ7oZSVZEQkKyFMoMe4i51SIVRha2BraGOfxo5VstaNa0IpPDlCY/H/882oj4l5j83rz4ybR1VgiLa+uL+yoaWprpJWfK6RsNGowLq6rIt7ruCywMGry9Dm1su1oIl0pbVunoGbXjQnLzVRpc/Aj5VNM19nbGNscHKXxWhes86MbUcyPkFJWtP/8syukYKCmcTu2pdtIFlijLbAu8G3qqqutJVTfbSTt96+x6t+g5GQoM6hsKisx56o19nIp459pbBhl2WPUQkYM05ZrdrJlIBWRWZwb2dsd4KGoEtprruQcVVAQ0hPVqDd6sG3l4OEn8Xw4JptJGJijrnBvMK5srCzuJVbhbiPsuzQwp9CWZmjoJGKh5WwxKK13+XOqJSLnqdXhVpRRAAHN19stuLRmnJfUW56dG5qf41nUUJqnqOVdl5MSFVcXZrM4re7m4WHo8ft5Z90K2Rpk8HBvce5uLe4vZholLqMtvPTtq9JXqCwr4uDd5G2x7PD2+jPq5qWlY9Oa1QbKwAKP21/ueXWoHZpWnqCe3hqg49dMz9cn6KZeFhGTHF0bqTA4rq5nImPp8Hd7Kh8L1tsjcjDwc+4vb6/wZpznL6NsPjUrqRCXpuztJGDcZS+08LL3erSsp6XlIpTaFMXJg4wQ3SDseXZpnlyZYeHgn5ohZBgKkNeqKqefF1ATImGf66u6Me0nI+arr/M87KHQUxYf8zFxNi4wsPIxZN6nLiJrf/OnX04W46xtZmFcJ3J383S4+vWu6WVoJhWZlAbNkRTV3eHqePcrH55b5aViYJoh5FqMkljsLOlgmA9VpuQh7Wg09m5lY+ktMXG7bmNUUBAfc3Gw+G9xsbOyXh8nLqMt//ClV43W4iwt6SJeazS48/V5erZxrCasa1YYlsbOFVmbHGIp9/YsISAeKOZgH5si5NzPU5fqrimiGJHa6imlLqlocq4i4mps87D5sGSYFtOhsjBxObHzMvVxFtvebyWwv+6nF04YYSsva+Oc63Y5M/W5evbyr6kvMBmWmYZNVxwdlV3p9zPsouKiK2Tb2pvkJl5Pk9ShrmpkGpae6mtl7izlba1h3+qtNbK7c2acHVXe7W0zenR1c/bu11fY7itwumypGg+aHuoxLmaea3c6NDU5+/NusGqv81hRmUYNWR5ekxpqNvPtJOUl6yXa2BykqF8LUdUgriumHFrh5qznbe3m7i5fXKou97W8tegfIJca5ef1evW3dDeomJhUqa6wMWwq4VodHirzMGkj7ni7NHP5vW6qripu9RTQVkSPW+Be0ZiqNTYs5mcopeZblx1kaqBLURcdKmyoGx5ioi2p7qlor/AdXKmxObY8t2LeYdZUYON0erP4svgg2ZrWKe/xsCvsp+CgX601cigi73p7s3H4/q3op2bstBdUEoAN3iKfjtYqMnbrp2hrpKUdmJ8kLCBQEZidaK2pnKJiIG3q7KdtcTFeHGive7Z6OJ9cotbR3eLz93D5sXWbWtyX7DEysGvtaaLi4e93c+Ydrnv78rC3vmnhnF9o8BoUzEAHnqUhkRCnLKnpqKltJWTfWqDjbCGWktohKe7rISYioK+q46ky8bHgW2etu7a2+qGdI5gSXCMwsO95sGHNm53YrHKzb+tramQkZDE5NWacq3y8sfB0vKVfmhglKFlRh8AFH6diUI1gZx8p6Olo5mahHaMlqyNaFhyjKjBs5akkobFrYKt1MPLi3Oeud/Jz+uFdY9fQXWNj6bC37xJL3F7a7PS0LyimK2YlJLH69qYcJrt9bvEy+mHfm1kmJJiRCcLHn2liEE7epp/nZ2nlaKjjIWXoq6VcWJ6k6vIvaernIrNtJKv2MLKiHqdwMKpy9+Ddo5dM3iQfpfC46ggLnB6dbrX07qVg7OlmJTM89yScZDg+sDLyeOBf3t5oJBlSzIYLIOsjT47fJiEgH6srLGqlJWgqrWXemyCm6jKx7WwpY7Uvqi33r2qjIOcxbqkzKx5eo5aLHiSi5O+2nYhP3N4h8jZ0q2JZq6unJPR99eKdonL98jQzuaDgYyQqZRsUzkiNouzlDY4hpiKeVKpw76rnaassL6agG6Jo6rL0cGojpLWw7K+4rmX' };
  function cedarStrips(R){
    const {w,h,data}=CEDAR_HEIGHT, raw=atob(data), H=new Float32Array(R*R);
    const at=(x,y)=>raw.charCodeAt((y+h)%h*w+(x+w)%w)/255;
    for(let y=0,i=0;y<R;y++) for(let x=0;x<R;x++,i++){
      const fx=(x+.5)*w/R-.5, fy=(y+.5)*h/R-.5, a=Math.floor(fx), b=Math.floor(fy), s=fx-a, t=fy-b;
      H[i]=(at(a,b)*(1-s)+at(a+1,b)*s)*(1-t)+(at(a,b+1)*(1-s)+at(a+1,b+1)*s)*t;
    }
    return H;
  }
  function meshHeight(name,R){
    if(name==='sugi') return cedarStrips(R);
    if(name==='sakuraLegacy') return baseHeight('sakura',R);
    if(speciesName(name)==='sakura') return resampleLow(cherryLow(cherryStage(name)),R);
    return name==='matsu' ? pineRidges(R) : baseHeight(name,R);
  }
  function baseHeight(name,R,surface=SP[name]){
    const H=new Float32Array(R*R),o={c:[0,0,0]};
    for(let y=0,i=0;y<R;y++) for(let x=0;x<R;x++,i++){
      surface.f((x+.5)/R,(y+.5)/R,o);
      H[i]=o.h;
    }
    return H;
  }

  // 形状用の共通高さと、アトラスを使わない場合の単一素材は従来の樹齢3段階。
  function materialName(name,age){
    if(name!=='sakura') return name;
    return age<30 ? 'sakuraYoung' : age<43 ? 'sakuraMid' : 'sakura';
  }

  function cherrySkin(u,v,o){
    const m=fbm(u,v,4,5,4,41), fine=fbm(u,v,90,80,3,6);
    const band=fbm(u+.016*m,v,3,57,4,32), sheen=fbm(u,v,2,14,4,89);
    const wu=u+.018*fbm(u,v,5,12,3,25),wv=v+.006*fbm(u,v,12,10,3,27);
    const w=wor(wu,wv,7,18,151,.99), id=w.id,cx=w.cx,cy=w.cy;
    const dx=(wu*7-cx)/(0.20+.80*fr(id*7.31)),dy=(wv*18-cy-.10*Math.sin(3.7*dx+id*7.0))/(.087+.14*fr(id*12.07));
    const shape=Math.pow(Math.abs(dx),1.8)+dy*dy+.10*fbm(u,v,80,52,2,8);
    const show=id<.83+.16*m?1:0;
    const len=(1-ss(.57,1.0,shape))*show, lip=(ss(.46,.72,shape)-ss(.78,1.24,shape))*show;
    const broken=ss(-.12,.14,fbm(u,v,90,34,3,87)+.12*id);
    const tone=cl(.44+.52*m+.12*band+.18*sheen+.06*fine);
    lerp3(o.c,hex('#4c3c32'),hex('#8d8175'),tone);
    lerp3(o.c,o.c,hex('#76513b'),ss(.1,.42,band)*.27);
    lerp3(o.c,o.c,hex('#3a2418'),len*.73);
    lerp3(o.c,o.c,hex('#b87e4d'),lip*(.68+.31*broken));
    lerp3(o.c,o.c,hex('#ab7044'),len*broken*.47);
    o.h=.44+.025*m+.055*band+.012*fine-.10*len+.25*lip;
    o.r=cl(.31+.14*sheen+.05*band+.36*(len+lip));
  }

  // 薄い剥離を残す場所を連続的に選び、剥がれていない面には横長の皮目を残す。
  function cherrySurface(stage){
    if(stage===0) return {tile:SP.sakura.tile,ns:4.3,f:cherrySkin};
    const cells=[];
    for(let j=0;j<3;j++) for(let i=0;i<7;i++){
      const id=rnd(i,j,401);
      cells.push({id,x:.5+.67*(id-.5),y:.5+.75*(rnd(i,j,412)-.5),
        lean:.28*(rnd(i,j,416)-.5),width:.63+.29*rnd(i,j,422),length:.79+.48*rnd(i,j,425)});
    }
    const color=[0,0,0];
    return {tile:SP.sakura.tile,ns:stage===1 ? 4.6 : 5,f(u,v,o){
      cherrySkin(u,v,o);
      const macro=fbm(u,v,5,5,4,170), grit=fbm(u,v,78,66,4,135,.6);
      const amount=(stage===1 ? .46 : .86)*ss(-.37,.12,macro+.10*grit);
      if(!amount) return;
      const wu=u+.025*fbm(u,v,5,3,3,18)+.011*fbm(u,v,21,12,2,21);
      const wv=v+.073*fbm(u,v,3,5,3,32)+.02*fbm(u,v,16,15,2,36);
      const fibre=fbm(wu,wv,72,12,4,84,.55),jag=.07*fbm(u,v,47,35,3,166)+.03*grit;
      const x=wu*7,y=wv*3,ix=Math.floor(x),iy=Math.floor(y);
      let best=-1,id=0,plate=0,flow=0,rim=0;
      for(let j=iy-1;j<=iy+1;j++) for(let i=ix-1;i<=ix+1;i++){
        const c=cells[((j+3)%3)*7+(i+7)%7];
        const dy=y-j-c.y,t=dy/c.length,dx=x-i-c.x-c.lean*dy;
        const width=c.width*(.72+.30*Math.sin(cl(.5+.5*t)*Math.PI));
        const d=Math.sqrt((dx/width)**2+t*t)+jag;
        const mask=1-ss(.92,1.02,d),tilt=ss(-.80,.88,t);
        const h=mask*(.15+.40*tilt+.09*c.id+.04*fibre);
        if(h<=best) continue;
        best=h; id=c.id; plate=mask; flow=tilt; rim=mask*ss(.63,.93,d);
      }
      const lip=rim*ss(.3,.82,flow);
      const line=(1-ss(.03,.13,fr(flow*4.2+.18*fibre+.8*id)))*plate*ss(.20,.65,flow);
      lerp3(color,hex('#41322a'),hex('#958578'),cl(.34+.55*id+.50*macro+.19*grit+.13*fibre));
      lerp3(color,color,hex('#8e5435'),(1-ss(.14,.40,best))*.50+rim*(1-flow)*.39);
      lerp3(color,color,hex('#2c211c'),(1-ss(.02,.15,best))*.64+(1-plate)*.17);
      lerp3(color,color,hex('#b1a296'),line*.17+lip*.29);
      // タイルの繰り返しで苔が枝まで現れないよう、風化は退色に限る。
      lerp3(color,color,hex('#aaa99b'),.22*ss(.27,.55,macro+.18*grit));
      lerp3(o.c,o.c,color,amount);
      o.h=mix(o.h,.025+best*1.38+.092*line+.072*fibre+.038*grit,amount);
      o.r=mix(o.r,cl(.87+.07*grit+.08*(1-plate)-.08*lip),amount);
    }};
  }

  // 反復領域を含めて16pxの余白を確保。UV配置と材質Workerで共有する。
  const atlas={width:2048,height:1024,pad:16,tiles:[
    {name:'sakuraYoung',left:0,span:512,size:320},
    {name:'sakuraMid',left:512,span:512,size:320},
    {name:'sakura',left:1024,span:1024,size:592}
  ]};
  // 段階別の素材から標準PBRを事前合成。高さの生成や木の再生成には依存しない。
  function packCherry(source,{tune=false}={}){
    const {width,height,pad,tiles}=atlas;
    const out={R:width,H:height};
    const means=source.map(({C})=>{
      const sum=[0,0,0];
      for(let i=0;i<C.length;i+=4) for(let c=0;c<3;c++) sum[c]+=C[i+c];
      return sum.map(x=>x/C.length);
    });
    for(const ch of ['C','N','O']){
      const pixels=out[ch]=new Uint8ClampedArray(width*height*4);
      tiles.forEach(({left,span,size},k)=>{
        const block=source[k], data=block[ch], R=block.R;
        const tone=means[k].map((x,c)=>tune && ch==='C' && x ? Math.sqrt(means[2][c]/x) : 1);
        // 2倍解像度の素材を4点平均。上下反転するCanvasTextureの原点は左下。
        const tile=new Uint8ClampedArray(size*size*4);
        for(let y=0;y<size;y++) for(let x=0;x<size;x++){
          const at=(x,t)=>Math.floor((x+t)*R/size);
          const a=at(x,.25), b=at(x,.75), l=at(y,.25)*R, h=at(y,.75)*R;
          for(let c=0;c<3;c++) tile[(y*size+x)*4+c]=tone[c]*.25*
            (data[(l+a)*4+c]+data[(l+b)*4+c]+data[(h+a)*4+c]+data[(h+b)*4+c]);
          // Keep young bark satin rather than wet-looking, and soften the stage boundary.
          if(tune && ch==='O' && k<2) tile[(y*size+x)*4+1]=Math.min(255,tile[(y*size+x)*4+1]+(k===0 ? 23 : 9));
          tile[(y*size+x)*4+3]=255;
        }
        const dst=new Uint32Array(pixels.buffer), src=new Uint32Array(tile.buffer);
        for(let y=0;y<height;y++){
          const row=((y+pad-height)%size+size)%size;
          for(let x=0;x<span;x++) dst[y*width+left+x]=src[row*size+(x+size-pad)%size];
        }
      });
    }
    return out;
  }
  // 同一解像度のRGBA8画像を樹皮用に変換。単独マップは赤を使用。
  // 標準ORMの青は金属度なので無視し、内部の青には高さだけを格納する。
  function adaptMaps({baseColor,normal,ao,roughness,height,orm},R){
    const size=4*R*R;
    if(!Number.isInteger(R)||R<1||!baseColor||[baseColor,normal,ao,roughness,height,orm]
      .some(a=>a!=null && (!(a instanceof Uint8ClampedArray || a instanceof Uint8Array)||a.length!==size)))
      throw new RangeError('樹皮マップには同じサイズの正方形RGBA8画像が必要です');
    const O=new Uint8ClampedArray(size), N=normal || new Uint8ClampedArray(size);
    for(let i=0;i<size;i+=4){
      if(!normal){ N[i]=N[i+1]=128; N[i+2]=N[i+3]=255; }
      O[i]=ao?.[i] ?? orm?.[i] ?? 255;
      O[i+1]=roughness?.[i] ?? orm?.[i+1] ?? 230;
      O[i+2]=height?.[i] ?? 128;
      O[i+3]=255;
    }
    return {C:baseColor,N,O,R};
  }
  const toCanvas = (d, R, H=R) => { const c = document.createElement('canvas'); c.width=R; c.height=H; c.getContext('2d').putImageData(new ImageData(d, R, H), 0, 0); return c; };
  return { atlas, packCherry, materialName, meshHeight, adaptMaps, toCanvas, pineFissure, pineScale, pinePlateHeight, has: n => !!SP[speciesName(n)], tile: n => SP[speciesName(n)]?.tile ?? 0.5 };
}
const BARK2 = BARK2_FACTORY();
const BARK2_OF = { 'ケヤキ':'keyaki', 'サクラ':'sakura', 'マツ':'matsu', 'スギ':'sugi' };
