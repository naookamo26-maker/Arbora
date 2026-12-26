/* ---------- 樹皮の画像の加工 ----------
   読み込んだ樹皮の画像から、色の調整・若い樹皮・苔をかぶった樹皮の画像を作る。1樹種で1秒以上かかるので Worker で行う
   （src/worker/mesh.js の paint。呼ぶのは 100-materials.js と 126-moss-material.js）。Worker が使えないときは画面側で同じ処理をする。
   このファイルは Worker でも動くので、document に触らず newCanvas で作る */
function newCanvas(size){
  if (typeof document === 'undefined') return new OffscreenCanvas(size, size);
  const c = document.createElement('canvas'); c.width = c.height = size;
  return c;
}
const paintOn = c => c.getContext('2d', { willReadFrequently: true });
function drawSquare(image, size){ const c = newCanvas(size); paintOn(c).drawImage(image, 0, 0, size, size); return c; }
// images は IMAGE_BARK（100-materials.js）と同じ名前の画像。戻り値は老木の画像の組と、若さの段階ごとの組
function paintBark(name, images){
  const c = {}; for (const [k, image] of Object.entries(images)) c[k] = drawSquare(image, 1024);
  const orm = name === 'matsuImage' ? paintPine(c) : c.orm, old = { map: c.color, normal: c.normal, orm };
  if (name === 'sakuraImage') paintLichen(old.map, orm);
  return [old, ...youngBark(name, old)];
}
// クロマツの灰黒色に合わせ、赤みを抑える（彩度は明るい板で32%、割れの奥で50%）。剥がれたばかりの赤い面だけは色を少し多く残す。
// 縦の割れは、形の側で面が落ち込む位置（086 の pineFissure）に合わせて暗い茶色に沈める。色と法線は書き換え、遮蔽と粗さをまとめた画像を返す
function paintPine({ color: map, normal, ao, rough }){
  const ctx=paintOn(map), p=ctx.getImageData(0,0,1024,1024), a=p.data, S=THREE.MathUtils.smoothstep;
  const cells=256, crack=new Float32Array(cells*cells);
  for(let y=0,i=0;y<cells;y++) for(let x=0;x<cells;x++,i++) crack[i]=BARK2.pineFissure((x+.5)/cells,-(y+.5)/cells,.017);
  const crackAt=(x,y)=>{
    const fx=x/4-.375, fy=y/4-.375, x0=Math.floor(fx), y0=Math.floor(fy), tx=fx-x0, ty=fy-y0, m=cells-1;
    const at=(i,j)=>crack[(j&m)*cells+(i&m)];
    return (at(x0,y0)*(1-tx)+at(x0+1,y0)*tx)*(1-ty)+(at(x0,y0+1)*(1-tx)+at(x0+1,y0+1)*tx)*ty;
  };
  for(let i=0;i<a.length;i+=4){
    const k=i/4, l=.2126*a[i]+.7152*a[i+1]+.0722*a[i+2], fresh=S((a[i]-a[i+2])/(l+1),.55,.95), s=.50-.24*S(l,45,110)+.14*fresh;
    const c=crackAt(k%1024,Math.floor(k/1024)), shade=c*(1-.45*S(l,95,165)), dark=.89*(1-.45*shade), lift=20*(1-S(l,20,110));   // lift：日陰の幹で割れと板の差がつぶれないだけの明るさを残す
    for(let c=0;c<3;c++) a[i+c]=Math.min(255,Math.round((l+s*(a[i+c]-l))*dark*[1,1,.97-.12*shade][c]+lift));
  }
  ctx.putImageData(p,0,0);
  const orm=newCanvas(1024);
  const ctxO=paintOn(orm), dst=ctxO.createImageData(1024,1024);
  const ar=paintOn(ao).getImageData(0,0,1024,1024).data, rr=paintOn(rough).getImageData(0,0,1024,1024).data;
  for(let i=0;i<dst.data.length;i+=4){
    dst.data[i]=.299*ar[i]+.587*ar[i+1]+.114*ar[i+2];
    dst.data[i+1]=.299*rr[i]+.587*rr[i+1]+.114*rr[i+2];
    dst.data[i+2]=0;dst.data[i+3]=255;
  }
  // 割れの底は形の側が落ち込むので、法線画像の傾きを弱め、つやを消す（斜めから見た底に白い点が光るのを防ぐ）
  const ctxN=paintOn(normal), np=ctxN.getImageData(0,0,1024,1024), N=np.data, O=dst.data;
  for(let k=0;k<N.length/4;k++){
    const i=4*k, c=crackAt(k%1024,Math.floor(k/1024));
    let x=(N[i]/127.5-1)*(1-.45*c), y=(N[i+1]/127.5-1)*(1-.45*c);
    const l=Math.hypot(x,y), m=Math.min(1,.72/Math.max(l,1e-6));x*=m;y*=m;
    N[i]=(x+1)*127.5;N[i+1]=(y+1)*127.5;N[i+2]=(Math.sqrt(1-x*x-y*y)+1)*127.5;
    O[i]*=1-.22*c;O[i+1]=Math.max(O[i+1],170+70*c);
  }
  ctxN.putImageData(np,0,0);ctxO.putImageData(dst,0,0);
  return orm;
}
/* ---------- 若い樹皮の画像 ----------
   若い枝・若木の樹皮を、読み込んだ古い樹皮の画像から作る。同じ画像が元なので、色も凹凸の位置も古い樹皮と自然につながる。
   新しい画像ファイルは足さない（オフライン版の大きさは変わらない）。
   tone: 若い樹皮の平均の色（sRGB 0〜255）/ broad: 大きな色むらを残す割合 / fine: 細かな模様を残す割合
   relief: 法線の凹凸を残す割合 / rough: 粗さの平均 / shrink: 模様の縮め方（2 で半分の大きさ。若いほど割れが細かい樹種）
   patch: 中間の画像で、残る古い樹皮のまとまりの大きさ（画素）
   lenticel: 横長の皮目の色と、その下地に入れる横じわの強さ。桜の老木の画像は縦に割れているので、皮目はここで描き足す。
     marks は皮目の [横の並びの数, 縦の並びの数, 最小の半幅, 幅の広がり, 縦の倍率, 描く割合]（画素は1024px換算）、fold は横じわの深さ。ケヤキは短い皮目が細かく散る */
const YOUNG_BARK = {
  sakuraImage: { tone: [119, 109, 103], broad: .34, fine: .13, relief: .16, rough: .52, shrink: 1, patch: 15, lenticel: { color: [118, 97, 84], core: [62, 48, 42], wrinkle: 3.4, fold: .045, marks: [22, 40, 6, 54, 1.45, .36] } },
  matsuImage:  { tone: [126, 112, 99],  broad: .45, fine: .62, relief: .55, rough: .86, shrink: 2 },
  keyakiImage: { tone: [129, 122, 111], broad: .16, fine: .07, relief: .10, rough: .66, shrink: 1, patch: 11, lenticel: { color: [160, 126, 92], core: [132, 100, 72], wrinkle: 5, fold: .035, marks: [84, 104, 2.4, 9, .72, .5] } },
  momijiImage: { tone: [116, 106, 91], broad: .55, fine: .38, relief: .40, rough: .60, shrink: 1, patch: 13 },   // 若い樹皮はなめらかで、赤みを帯びた灰褐色
  sugiImage:   { tone: [134, 100, 78],  broad: .45, fine: .65, relief: .60, rough: .88, shrink: 2 },
};
// 端がつながったまま、横 rx・縦 ry の範囲で平均する（縦横それぞれ2回）
function tileBlur(src, size, rx, ry){
  let a = Float32Array.from(src), b = new Float32Array(a.length);
  const mask = size - 1;
  for (let pass = 0; pass < 2; pass++) for (const [r, step, line] of [[rx, 1, size], [ry, size, 1]]) {
    if (!r) continue;
    const k = 1 / (2 * r + 1);
    for (let l = 0; l < size; l++) {
      const o = l * line;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += a[o + (i & mask) * step];
      for (let i = 0; i < size; i++) {
        b[o + i * step] = sum * k;
        sum += a[o + (i + r + 1 & mask) * step] - a[o + (i - r & mask) * step];
      }
    }
    [a, b] = [b, a];
  }
  return a;
}
// 桜の横長の皮目。縁が盛り上がり、中央は暗い筋になる。幹の周方向（画像の横）へ並べ、端はつなげる。
// 戻り値は1画素ごとの量（rim：縁まで含む皮目、core：中央の筋、height：盛り上がり、wrinkle：下地の細かな横じわ）
function lenticels(size, [columns, rows, least, spread, tall, share]){
  const n = size * size, k = size / 1024, R = rng(4127), mask = size - 1;
  const rim = new Float32Array(n), core = new Float32Array(n), height = new Float32Array(n), S = THREE.MathUtils.smoothstep;
  const grain = Float32Array.from({ length: n }, () => R() - .5), fold = tileBlur(grain, size, Math.round(26 * k), 1), broad = tileBlur(grain, size, Math.round(60 * k), Math.round(5 * k));
  const level = src => { let sum = 0; for (const v of src) sum += v * v; const g = 1 / Math.sqrt(sum / n); return src.map(v => v * g); };
  const fine = level(fold), wide = level(broad), wrinkle = fine.map((v, i) => .7 * v + .45 * wide[i]);
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    const cx = (x + .5 * (y & 1) + R()) * size / columns, cy = (y + .15 + .7 * R()) * size / rows;
    const a = (least + spread * R() ** 2.4) * k, b = (2.1 + 2.3 * R()) * tall * k * (a > 26 * k ? 1.25 : 1), tilt = .16 * (R() - .5), lift = .6 + .4 * R(), show = R();
    if (show > share) continue;
    for (let j = -Math.ceil(b * 2 + a * .1); j <= b * 2 + a * .1; j++) for (let i = -Math.ceil(a * 1.3); i <= a * 1.3; i++) {
      const v = j - tilt * i, q = (i / a) ** 2 + (v / b) ** 2;
      if (q > 1.7) continue;
      const at = (Math.round(cy + j) & mask) * size + (Math.round(cx + i) & mask), body = 1 - S(q, .45, 1.6);
      if (body <= rim[at]) continue;
      rim[at] = body; core[at] = Math.exp(-((v / (.42 * b)) ** 2)) * (1 - S(q, .3, .9)); height[at] = lift * (body - .55 * core[at]);
    }
  }
  return { rim, core, height, wrinkle };
}
// 戻り値は若さの段階ごとの画像の組（少し若い、かなり若い、若い）
function youngBark(name, { map, normal, orm }){
  const Y = YOUNG_BARK[name], size = map.width, n = size * size;
  if (!Y) return null;
  // 模様を縮める樹種は、縮めた画像を並べてから加工する
  const read = c => {
    const t = newCanvas(size), g = paintOn(t), w = size / Y.shrink;
    for (let y = 0; y < Y.shrink; y++) for (let x = 0; x < Y.shrink; x++) g.drawImage(c, x * w, y * w, w, w);
    return { t, g, px: g.getImageData(0, 0, size, size) };
  };
  const write = ({ t, g, px }) => { g.putImageData(px, 0, 0); return t; };
  const color = read(map), C = color.px.data, clamp = x => Math.max(0, Math.min(255, x));
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = .2126 * C[4*i] + .7152 * C[4*i+1] + .0722 * C[4*i+2];
  const marks = Y.lenticel && lenticels(size, Y.lenticel.marks), lent = marks ? marks.rim : new Float32Array(n);
  for (let c = 0; c < 3; c++) {
    const src = new Float32Array(n); let mean = 0;
    for (let i = 0; i < n; i++) mean += src[i] = C[4*i+c];
    mean /= n;
    const low = tileBlur(src, size, 28, 28);
    for (let i = 0; i < n; i++) {
      const base = Y.tone[c] + (mean - Y.tone[c]) * .22 + (low[i] - mean) * Y.broad + (src[i] - low[i]) * Y.fine;
      if (!marks) { C[4*i+c] = clamp(base); continue; }
      const skin = base + Y.lenticel.wrinkle * marks.wrinkle[i], spot = skin + (Y.lenticel.color[c] - skin) * .8 * lent[i];
      C[4*i+c] = clamp(spot + (Y.lenticel.core[c] - spot) * .75 * marks.core[i]);
    }
  }
  const out = { map: write(color), normal: null, orm: null };
  if (normal) {
    const N = read(normal), d = N.px.data;
    for (let i = 0; i < n; i++) {
      let x = (d[4*i] / 127.5 - 1) * Y.relief, y = (d[4*i+1] / 127.5 - 1) * Y.relief;
      if (marks) { // 皮目の盛り上がりと横じわの傾き（画像の上が +V）
        const row = i - i % size, col = i % size, at = j => 1.5 * marks.height[j] + (Y.lenticel.fold ?? .10) * marks.wrinkle[j];
        const right = row + (col + 1) % size, left = row + (col + size - 1) % size, up = (i + n - size) % n, down = (i + size) % n;
        x -= .5 * (at(right) - at(left)); y -= .5 * (at(up) - at(down));
        const l = Math.hypot(x, y); if (l > .85) { x *= .85 / l; y *= .85 / l; }
      }
      const z = Math.sqrt(Math.max(.05, 1 - x*x - y*y));
      d[4*i] = (x + 1) * 127.5; d[4*i+1] = (y + 1) * 127.5; d[4*i+2] = (z + 1) * 127.5;
    }
    out.normal = write(N);
  }
  // 粗さと遮蔽。元の画像に無い樹種は、明るさの細かな差から粗さだけを付ける
  const O = read(orm || map), d = O.px.data; let mean = 0;
  if (orm) { for (let i = 0; i < n; i++) mean += d[4*i+1]; mean /= n; }
  for (let i = 0; i < n; i++) {
    d[4*i] = orm ? 255 - (255 - d[4*i]) * .5 : 255;
    d[4*i+1] = clamp(255 * (Y.rough + .22 * lent[i]) + (orm ? (d[4*i+1] - mean) * .5 : 0));
    d[4*i+2] = 0; d[4*i+3] = 255;
  }
  out.orm = write(O);
  return [...blendBark({ map, normal, orm: orm || null }, out, [.34, .67], Y.patch), out];
}
// 老木の樹皮が板ごとに残り、間から若い樹皮が見える中間の画像。残る場所は明るさの小さな山で決め、縁をぼかす
function blendBark(old, young, amounts, patch = 4){
  const size = old.map.width, n = size * size, data = c => paintOn(c).getImageData(0, 0, size, size);
  const color = data(old.map).data, lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = .2126 * color[4*i] + .7152 * color[4*i+1] + .0722 * color[4*i+2];
  const near = tileBlur(lum, size, patch, patch), wide = tileBlur(lum, size, 40, 40), field = near.map((v, i) => v - wide[i]);
  const sorted = Float32Array.from({ length: 4096 }, (_, i) => field[Math.floor(i * n / 4096)]).sort(), soft = (sorted[3480] - sorted[615]) * (patch > 4 ? .16 : .5), base = patch > 4 ? .12 : .3;   // まとまりが大きいほど、縁を細くして板の形を残す
  const mix = (a, b, amount) => {
    const A = data(a), d = A.data, y = data(b).data, edge = sorted[Math.floor(amount * 4095)];
    for (let i = 0; i < n; i++) {
      const w = base * amount + (1 - base) * (1 - THREE.MathUtils.smoothstep(field[i], edge - soft, edge + soft));
      for (let c = 0; c < 3; c++) d[4*i+c] += (y[4*i+c] - d[4*i+c]) * w;
    }
    const t = newCanvas(size); paintOn(t).putImageData(A, 0, 0);
    return t;
  };
  return amounts.map(amount => ({
    map: mix(old.map, young.map, amount), normal: old.normal && mix(old.normal, young.normal, amount), orm: old.orm ? mix(old.orm, young.orm, amount) : young.orm,
  }));
}
// 桜の樹皮に、白っぽい地衣類の斑を薄く重ねる。樹皮の色画像と粗さだけを書き換えるので、そのまま書き出しにも入る。
// 斑は数か所に寄せて大小を混ぜ、縁は細かく欠けさせる。割れの底には付けず、板の面だけに残す
function paintLichen(map, orm){
  const size = map.width, n = size * size, k = size / 1024, mask = size - 1, R = rng(9137), S = THREE.MathUtils.smoothstep;
  const g = paintOn(map), px = g.getImageData(0, 0, size, size), C = px.data;
  const noise = r => { const a = tileBlur(Float32Array.from({ length: n }, () => R() - .5), size, r, r); let s = 0; for (const v of a) s += v * v; const m = 1 / Math.sqrt(s / n); return a.map(v => v * m); };
  const ragged = noise(Math.max(1, Math.round(5 * k))), grit = noise(1), cover = new Float32Array(n), hue = new Float32Array(n);
  const groups = Array.from({ length: 7 }, () => [R() * size, R() * size, (50 + 90 * R()) * k]);
  for (let s = 0; s < 64; s++) {
    const [gx, gy, spread] = groups[s % groups.length], a = 2 * Math.PI * R(), d = spread * Math.sqrt(R()) * 1.3;
    const cx = gx + d * Math.cos(a), cy = gy + 1.5 * d * Math.sin(a), r = (7 + 36 * R() ** 3) * k, tint = R(), lean = 2 * Math.PI * R(), wide = 1 + .5 * R();
    for (let j = -Math.ceil(2.4 * r); j <= 2.4 * r; j++) for (let i = -Math.ceil(2.4 * r); i <= 2.4 * r; i++) {
      const at = (Math.round(cy + j) & mask) * size + (Math.round(cx + i) & mask);
      const u = (i * Math.cos(lean) + j * Math.sin(lean)) * wide, v = (j * Math.cos(lean) - i * Math.sin(lean)) / wide;
      const w = 1 - S(Math.hypot(u, v) / r + .26 * ragged[at] + .1 * grit[at], .62, 1.18);
      if (w > cover[at]) { cover[at] = w; hue[at] = tint; }
    }
  }
  const G = orm && paintOn(orm), rough = G && G.getImageData(0, 0, size, size);
  for (let i = 0; i < n; i++) {
    if (!cover[i]) continue;
    const lum = .2126 * C[4*i] + .7152 * C[4*i+1] + .0722 * C[4*i+2], w = .72 * cover[i] * S(lum, 34, 92), shade = .82 + .0022 * lum + .035 * grit[i];
    for (let c = 0; c < 3; c++) C[4*i+c] += ([172, 173, 160][c] + [-14, 0, -20][c] * hue[i]) * shade * w - C[4*i+c] * w;
    if (rough) rough.data[4*i+1] += (232 - rough.data[4*i+1]) * w;
  }
  g.putImageData(px, 0, 0);
  if (rough) G.putImageData(rough, 0, 0);
}
// 苔だけの画像。色の A が抜き模様で、苔の縁は A が半分より小さい所を抜いて樹皮を見せ、濃い所は A を使わずに全面へ貼る。
// 模様は樹皮の暗い割れの底から順に残す。樹皮の絵は入れないので、樹皮と苔の画像は別々に差し替えられる。
// MOSS_COVER は縁で苔を残す割合、MOSS_THIN はそこを湿った土の茶緑へ寄せる度合い。苔がまばらな白っぽい樹皮では、緑が浮かないよう強くする
const MOSS_REPEAT = 8, MOSS_COVER = { 'サクラ': .34, 'マツ': .34, 'スギ': .34, 'ケヤキ': .34, 'モミジ': .38 }, MOSS_THIN = { 'ケヤキ': .85, 'モミジ': .85 };
const MOSS_CLEAR = 40;   // 抜く所の A。0 にすると canvas で色が失われ、縮めた画像の縁が黒ずむ。大きくすると、遠くで抜く所が埋まる
function paintMoss(species, { map, moss: mossImage, mossNormal }){
 const size=map.width,n=size*size,S=THREE.MathUtils.smoothstep;
 const read=draw=>{const g=paintOn(newCanvas(size));draw(g);return g.getImageData(0,0,size,size)};
 const tile=src=>read(g=>{const w=size/MOSS_REPEAT;for(let y=0;y<MOSS_REPEAT;y++)for(let x=0;x<MOSS_REPEAT;x++)g.drawImage(src,x*w,y*w,w,w)});
 const color=tile(mossImage),d=color.data,bark=read(g=>g.drawImage(map,0,0)).data,lum=new Float32Array(n);
 for(let i=0;i<n;i++)lum[i]=.2126*bark[4*i]+.7152*bark[4*i+1]+.0722*bark[4*i+2];
 const near=tileBlur(lum,size,2,2),wide=tileBlur(lum,size,30,30),field=near.map((v,i)=>wide[i]-v+.35*(d[4*i+1]-90));
 const sorted=Float32Array.from({length:4096},(_,i)=>field[Math.floor(i*n/4096)]).sort(),spread=sorted[3480]-sorted[615],edge=sorted[Math.floor((1-MOSS_COVER[species])*4095)];
 // 松と杉は割れの陰になじむよう、緑を暗めにする
 const tone=species==='マツ'||species==='スギ'?[.68,.76,.74]:[.80,.91,.90];
 const weak=MOSS_THIN[species]??.5;
 // 群れごとの色むら。明るい黄緑と深い緑を、画像がつながる周期の波でゆるく混ぜる
 const wave=(x,y)=>(Math.sin(3*x+2*y+1.7*Math.sin(2*y-x))+Math.sin(5*y-2*x+1.4*Math.sin(3*x+y)+2)+.7*Math.sin(7*x+4*y+4))/2.7;
 for(let i=0;i<n;i++){
  const patch=wave(i%size/size*2*Math.PI,Math.floor(i/size)/size*2*Math.PI);
  // 縁に近いほど薄い苔なので、湿った土の茶緑へ寄せる（weak）。抜いた所は、濃い所に貼ると見えるので、
  // 毛の生えた苔と同じ深い緑にする（毛を付けない LOD でも色がそろう）
  const thin=weak*S(field[i],edge-.5*spread,edge-.1*spread)*(1-S(field[i],edge-.1*spread,edge+(.45+.5*(weak-.5))*spread)),deep=1-S(field[i],edge-.3*spread,edge),green=d[4*i+1],l=(.8+.6*(weak-.5))*green;
  for(let k=0;k<3;k++){const c=(d[4*i+k]*.86+green*.06)*tone[k];d[4*i+k]=(c+(l*[.98,.92,.52][k]-c)*thin)*(1-[.32,.16,.3][k]*deep)*(1+[.2,.13,.08][k]*patch)}
  d[4*i+3]=MOSS_CLEAR+(255-MOSS_CLEAR)*S(field[i],edge-.1*spread,edge+.13*spread);
 }
 const canvas=px=>{const c=newCanvas(size);paintOn(c).putImageData(px,0,0);return c};
 return [{map:canvas(color),normal:canvas(tile(mossNormal))}];
}
