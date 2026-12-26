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
  // 樹種ごとの高さ：(u, v) → o.h（0〜1）
  const SP = {
    // ケヤキ：灰色〜灰褐色のなめらかな地肌に、小さく盛り上がった橙褐色の皮目（横に少し長い点）が一面に散る。
    //         ところどころ薄い横じわと、緑がかった灰色の地衣類のくすみ（参考写真に合わせた）
    keyaki: { tile: 0.35, f(u, v, o){
      const m = fbm(u, v, 5, 5, 5, 3), fine = fbm(u, v, 60, 60, 3, 5);
      // 皮目：細かいボロノイの点。横に1.6倍ほど長い楕円で、大きさと出方にむらをつける
      const w = wor(u, v, 24, 40, 21, 0.9);
      const dx = (w.cx - u * 24) / 24 * 40 / 2.4, dy = w.cy - v * 40;
      const dens = ss(-0.3, 0.3, fbm(u, v, 4, 6, 3, 77));                       // 皮目の多い所・少ない所
      const size = 0.085 + 0.22 * fr(w.id*7.23);
      const dot = (1 - ss(size * 0.6, size, Math.sqrt(dx * dx + dy * dy))) * (w.id < 0.13 + 0.55 * dens ? 1 : 0);
      const ring = (1 - ss(0.0, 0.04, Math.abs(fbm(u + 0.02 * m, v, 1, 10, 2, 12)))) * ss(0.0, 0.4, fbm(u, v, 3, 2, 2, 14));  // 薄い横じわ
      const moss = ss(0.1, 0.45, fbm(u, v, 6, 6, 4, 31)) * ss(0.2, 0.6, fbm(u, v, 30, 30, 2, 33) + 0.4);
      o.h = 0.5 + 0.04 * m + 0.015 * fine + 0.1 * dot - 0.03 * ring + 0.02 * moss;
      // 薄片の剥離。縁の細い影と露出した黄褐色の内皮を対応させる。
      const patch=fbm(u+0.035*m,v,4,3,5,53)+0.08*fine;
      const skin=ss(0.17,0.22,patch), lip=1-ss(0.01,0.045,Math.abs(patch-0.18));
      o.h-=0.048*skin+0.035*lip;
    } },
    // モミジ：なめらかな樹皮の低いうねりと、浅く短い縦の裂け目、所々の横のしわ
    momiji: { tile: 0.4, f(u, v, o){
      const m = fbm(u, v, 5, 3, 4, 61), wu = u + 0.018 * fbm(u, v, 8, 5, 2, 62);
      const crack = (1 - ss(0.02, 0.10, Math.abs(fbm(wu, v, 13, 3, 3, 63)))) * ss(-0.15, 0.35, fbm(u, v, 7, 5, 2, 64));
      const fold = fbm(u, v, 5, 34, 2, 65) * ss(-0.1, 0.4, fbm(u, v, 3, 6, 2, 66));
      o.h = 0.5 + 0.09 * m + 0.05 * fold - 0.13 * crack + 0.012 * fbm(u, v, 60, 40, 2, 67);
    } },
    // 地際の旧変位を保持するための高さ。上幹と材質は cherrySurface を使用。
    sakura: { tile: 0.4, f(u, v, o){
      const m = fbm(u, v, 3, 5, 4, 41);
      // 皮目：横に長い楕円（長さ 1.5〜5cm、高さ 3〜5mm）。行ごとに少しずらして並べる
      const w = wor(u + 0.008 * fbm(u, v, 6, 40, 2, 3), v, 7, 40, 51, 0.6);
      const L = 1.8 + 5.3 * fr(w.id*6.12);                                               // 横の伸び
      const dx = (w.cx - u * 7) / 7 * 40 / L, dy = w.cy - v * 40;
      const r = Math.hypot(dx,dy*(0.92+0.75*fr(w.id*15.6))) + 0.18 * fbm(u, v, 60, 30, 2, 9);
      const show = w.id < 0.5 + 0.25 * ss(-0.3, 0.3, fbm(u, v, 3, 4, 2, 88)) ? 1 : 0;
      const len = (1 - ss(0.22, 0.3, r)) * show, lrim = (ss(0.16, 0.24, r) - ss(0.24, 0.32, r)) * show;
      const rough = fbm(u, v, 160, 120, 2, 71);                                  // 皮目の中のざらつき
      o.h = 0.5 + 0.03 * m + len * (0.1 + 0.05 * rough) - lrim * 0.02;
      const band=fbm(u,v+0.012*m,2,72,2,32);
      // 桜の横長の皮目は中央が窪み、その縁に薄い盛り上がりが残る。
      o.h+=0.023*band+0.012*rough-0.14*len+0.085*lrim;
      o.h+=0.028*fbm(u,v,5,43,3,39);
    } },

    // マツ：縦長で不ぞろいな厚い板が、幅の不ぞろいな深く暗い割れ目で区切られる。板の表面は薄い層が何枚も重なって
    //       ぎざぎざに剥がれ、表は白っぽい灰色〜灰褐色、剥がれ跡に赤褐色がのぞく（参考写真に合わせた）
    matsu: { tile: 0.86, f(u, v, o){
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
      o.h = 0.08 + 0.5 * Math.pow(plate, 0.5) * (0.75 + 0.25 * sub2) + plate * (0.08 * layer + 0.03 * lvl + 0.05 * fine);
      const chips=plate*ss(0.18,0.44,fine+0.18*m);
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
    } },
    // スギ：形だけを CEDAR_HEIGHT から作る。画像は tools/make-cedar-bark.py が同じ高さから描く（1枚0.9m）
    sugi: { tile: 0.9 },
  };

  // 周期つきの箱型ぼかし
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

  // 傾いた板が重なる位置では、手前の板で高さを決める。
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
    }
  }

  // baseHeight の高さに大小の板を重ね、割れ・繊維の細かな差だけを残す。
  function finishPine(H,R){
    const fine=boxBlur(H,R,Math.max(1,Math.round(9*R/1024)),1);
    const mid=boxBlur(H,R,Math.max(1,Math.round(30*R/1024)),1);
    const big=pineCells(8,4,401),small=pineCells(19,10,647);
    const a={},b={};
    for(let y=0,i=0;y<R;y++) for(let x=0;x<R;x++,i++){
      const u=(x+.5)/R,v=(y+.5)/R;
      const wu=u+.043*fbm(u,v,5,3,3,18)+.015*fbm(u,v,19,14,2,21);
      const wv=v+.055*fbm(u,v,3,5,3,32)+.018*fbm(u,v,15,18,2,36);
      const grit=fbm(u,v,74,59,4,135,.60), fibre=fbm(wu,wv,70,15,4,84,.55), macro=fbm(u,v,6,5,4,170);
      const jag=.085*fbm(u,v,47,35,3,166);
      pineFace(big,wu,wv,jag+.035*grit,fibre,a);
      pineFace(small,wu,wv,jag+.035*grit,fibre,b);
      const peel=ss(-.17,.24,macro+.28*(a.id-.5))*.65;
      const line=(1-ss(.035,.12,fr(a.flow*3.6+.14*fibre+.8*a.id)))*a.plate*ss(.25,.66,a.flow);
      const h=.02+a.h*1.32+.29*b.h*peel+.062*line+.032*fibre+.025*grit;
      const d=H[i]-fine[i],m=H[i]-mid[i];
      H[i]=h+.13*d+.045*m;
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
      finishPine(source,R);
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
  const CEDAR_HEIGHT = { w: 96, h: 64, data: 'd21ucYFqbE1ZaXFkZoKQuKmrwMW/nGo8tuPczsOgfaKCUjmayJmKfGQ/jZWVrK60rsuklogXPXKFlJeiwMnG3tOniW9hWIahl418g4yBb3iUb5yNpK+mn6nZ9OGbq3J8dm5ucoh+bUdWYm5hYoOdua6nucnAnnM8uebdzsScfpyDTkmgypKLgmY+lpGObZCljsKcdn4nPXaIkpqoxs3J3taui3BkZZWopZmAhI+DcnmSgJ6drrmoo6rc+OGXqG96dXFtb4aQa0BSXm9iXYShu7Ckt8u9nXZAvevf0ceTcpWCTk+Nvo+GgVw6nIyIVIihgr+YdYQvP3iKk56ty9TK3NGti3Jma5Wps6J/h5GEdX2QhoGhucOpprHg9+GYqnV5dXFqWHaQZDlOVHFkYYSgv66ntMq+n3hCxfHl08WHe5eHVlKEqIt8V01Cm4Z/S4OjirqXfXgYQW+Jk6Oxz9jL2suojHNqcIqkvah/ipKFeX+JhIWuxMqopLzR4OGTqXp7d29qTWqJZ0hPXnRoaoqiw6iksMe9oH9Cs+rYuLGHgpmGV1eGoIZxPkdYmIF3Sn+ji7mYl3QDQmCDlKi01NzK186vjXNwdIqgxKt/i5CIe3p6f5C9zNConruq1OGTqXl+fG5qTGOEalRQVnxuc5Kdw6yhrMS7oINArNLGt62KiKGJWGCLoX1dNUJfkH1uQ3qfe7KcmHEARERtlq652d7K1M+0j3V1fYqoyquAjIqKeXpwf5y/ztConJOT1uCNpoR6fnBpRmaCb11XXn1iX4qPwamhq8O3n4VCsdbJtqeFiKWGW2iRoXVDKzxWfXtkPHCfdKmXkWIAQzxAmbS93d/I1NC1kHdmf5G0zKmGjoWHdn9sj7K9y8qoj3eN1+CMn3tzeHFsTGR+dGRcVmZSWn6FvLCrrMSvnIRGsNXItKJ7d5BvXG2ZpHg+KT1cdXlhPGiQbaWahEUAQkU0oLnF5ebL1NG2k3tgfpSptqKOjn+Fd4dymLjD082pkXaP1OCNoY9ab3JtV2J3eGpgXGdSXYGDubGrq8SsnYNQq9XHtJ1veo11bHOhpXo8KEBgb3diOFV0V5qgfz0AQ1NTsb3I7ezK09O4loJkgI+ctKKVjn2GfopwmbnA1cypi2WEyt+On5pTfHRvYGFzeW1jWWhTYYWEu7CkrcWlooNcrdjIsZdme419eICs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l9ni29Ohh6NwYSpsnJSKjqFohcfM2+zZ2Om9nZJXWGR7h36er7bizdK0b0gjNVVsZGdRe3VgYmthb2tpcniNqZnE7NGgy4Fcd3VrSl9kToCSoZaFcIWF0MW4zNW4gUk8ndjd2dGdkqViYCJ6o5aPiYpVjMTG2OnS0OO/m4hTWWR9i3aTsbvayMqldlEsN05jaWlYf3RmZnNxcntpeH+IppjC6dOTxYtqgHhvT2NaPGGPopaBbYeDz8u/zNS8iVRKqNfX1syWf6VgYC2AqZuPhoddg72+0+nV0+S/l4tQW2N8i3CWu77HxLyWfFk0S0xhb2tjhX9xbHuCbI52d4GLoZW/39WXwoN0hXpwVWlcSTFzmomAaoeAy8y/zNC8kE86qtnW0cqQgaVnZEF7qKCKgH5giri4zuPN0+K6l5NRWmR5hmaHs7Guv7eWgWA+L1xgdW9zjYt+c4OMYYN8dH6QnZW929mbvn96hnhtVXRpUixflYSEboR6yMe7y8W2kEUzrtzZz8eLc6FvZEVyqKKJgXpgjLKxy9rH1t22mppWV2Z1g2F4qKqswq2OhWVINmBqfHR4lJGEZ3mNV4yEdn2WmZfF3tSjvnp7gnRuYnx1ZzxagX59bIN1wbq3yr+yjUU3tN7cz8SIRZV2YDiBtZ9+emZXjKuqyNDJ1dWzoJdPT2RqiGBrqrK2y7GPhmlSRmWAhXtygoN1VW2NUo6BfoiZlZrP4defunx5fnFua3x1d0VRb3dvZ4R4tq+yyb+zkVA8s9/cz8SQSZl+WieSwaB+fGVLj6Kiw8XG08+voIE0SmdvkXNyrb2/1sKah2xTSmqOjYFyf4N5W3GIUJOFi5ycl6LS59qfuHh2e29ubn1sbUhUa3NoZYKDt6uvxcC5l1s0teHbzsSaWpmAWSqXxqOIf2k9iJqcvru8x86vooIZQm59lIqMt8bF3cmciG1YQnWYk4V4gYl9aHaJWJeJmKiinqjW7t2gtHV6' };
  function cedarStrips(R){
    const {w,h,data}=CEDAR_HEIGHT, raw=atob(data), H=new Float32Array(R*R);
    const at=(x,y)=>raw.charCodeAt((y+h)%h*w+(x+w)%w)/255;
    for(let y=0,i=0;y<R;y++) for(let x=0;x<R;x++,i++){
      const fx=(x+.5)*w/R-.5, fy=(y+.5)*h/R-.5, a=Math.floor(fx), b=Math.floor(fy), s=fx-a, t=fy-b;
      H[i]=(at(a,b)*(1-s)+at(a+1,b)*s)*(1-t)+(at(a,b+1)*(1-s)+at(a+1,b+1)*s)*t;
    }
    return H;
  }
  // 差し替えた高さの画像（P.barkForm）。128²の白黒（0〜255）を base64 にした文字列で、上下左右がつながるものとして使う
  function formPixels(form){ return Uint8Array.from(atob(form),c=>c.charCodeAt(0)); }
  /* 手元の画像を、形に使う高さにする。gray は lowResolution² の明るさ。
     面の頂点の間隔（3〜8cm）で拾えない細かな模様は、頂点ごとにばらついた凹凸になるので、約34mmの窓を二度通して落とす。細部は法線の画像が受け持つ */
  function formFrom(gray,name){
    const R=lowResolution, H=boxBlur(Float32Array.from(gray),R,Math.max(1,Math.round((.034/SP[speciesName(name)].tile*R-1)/2)));
    let low=Infinity,high=-Infinity;
    for(const h of H){ low=Math.min(low,h); high=Math.max(high,h); }
    if(!(high-low>1)) throw new Error('高さの差がない画像です');
    return btoa(Array.from(H,h=>String.fromCharCode(Math.round(255*(h-low)/(high-low)))).join(''));
  }
  function meshHeight(name,R){
    if(name==='sugi') return cedarStrips(R);
    if(name==='sakuraLegacy') return baseHeight('sakura',R);
    if(speciesName(name)==='sakura') return resampleLow(cherryLow(cherryStage(name)),R);
    return name==='matsu' ? pineRidges(R) : baseHeight(name,R);
  }
  function baseHeight(name,R,surface=SP[name]){
    const H=new Float32Array(R*R),o={};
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
    const band=fbm(u+.016*m,v,3,57,4,32);
    const wu=u+.018*fbm(u,v,5,12,3,25),wv=v+.006*fbm(u,v,12,10,3,27);
    const w=wor(wu,wv,7,18,151,.99), id=w.id,cx=w.cx,cy=w.cy;
    const dx=(wu*7-cx)/(0.20+.80*fr(id*7.31)),dy=(wv*18-cy-.10*Math.sin(3.7*dx+id*7.0))/(.087+.14*fr(id*12.07));
    const shape=Math.pow(Math.abs(dx),1.8)+dy*dy+.10*fbm(u,v,80,52,2,8);
    const show=id<.83+.16*m?1:0;
    const len=(1-ss(.57,1.0,shape))*show, lip=(ss(.46,.72,shape)-ss(.78,1.24,shape))*show;
    o.h=.44+.025*m+.055*band+.012*fine-.10*len+.25*lip;
  }

  // 薄い剥離を残す場所を連続的に選び、剥がれていない面には横長の皮目を残す。
  function cherrySurface(stage){
    if(stage===0) return {tile:SP.sakura.tile,f:cherrySkin};
    const cells=[];
    for(let j=0;j<3;j++) for(let i=0;i<7;i++){
      const id=rnd(i,j,401);
      cells.push({id,x:.5+.67*(id-.5),y:.5+.75*(rnd(i,j,412)-.5),
        lean:.28*(rnd(i,j,416)-.5),width:.63+.29*rnd(i,j,422),length:.79+.48*rnd(i,j,425)});
    }
    return {tile:SP.sakura.tile,f(u,v,o){
      cherrySkin(u,v,o);
      const macro=fbm(u,v,5,5,4,170), grit=fbm(u,v,78,66,4,135,.6);
      const amount=(stage===1 ? .46 : .86)*ss(-.37,.12,macro+.10*grit);
      if(!amount) return;
      const wu=u+.025*fbm(u,v,5,3,3,18)+.011*fbm(u,v,21,12,2,21);
      const wv=v+.073*fbm(u,v,3,5,3,32)+.02*fbm(u,v,16,15,2,36);
      const fibre=fbm(wu,wv,72,12,4,84,.55),jag=.07*fbm(u,v,47,35,3,166)+.03*grit;
      const x=wu*7,y=wv*3,ix=Math.floor(x),iy=Math.floor(y);
      let best=-1,id=0,plate=0,flow=0;
      for(let j=iy-1;j<=iy+1;j++) for(let i=ix-1;i<=ix+1;i++){
        const c=cells[((j+3)%3)*7+(i+7)%7];
        const dy=y-j-c.y,t=dy/c.length,dx=x-i-c.x-c.lean*dy;
        const width=c.width*(.72+.30*Math.sin(cl(.5+.5*t)*Math.PI));
        const d=Math.sqrt((dx/width)**2+t*t)+jag;
        const mask=1-ss(.92,1.02,d),tilt=ss(-.80,.88,t);
        const h=mask*(.15+.40*tilt+.09*c.id+.04*fibre);
        if(h<=best) continue;
        best=h; id=c.id; plate=mask; flow=tilt;
      }
      const line=(1-ss(.03,.13,fr(flow*4.2+.18*fibre+.8*id)))*plate*ss(.20,.65,flow);
      o.h=mix(o.h,.025+best*1.38+.092*line+.072*fibre+.038*grit,amount);
    }};
  }

  return { materialName, meshHeight, formPixels, formFrom, formSize: lowResolution, pineFissure, has: n => !!SP[speciesName(n)], tile: n => SP[speciesName(n)]?.tile ?? 0.5 };
}
const BARK2 = BARK2_FACTORY();
const BARK2_OF = { 'ケヤキ':'keyaki', 'サクラ':'sakura', 'マツ':'matsu', 'スギ':'sugi', 'モミジ':'momiji' };
