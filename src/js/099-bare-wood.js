/* ---------- 樹皮のない所の画像 ----------
   切り口・空洞の内側と、枯れ枝・折れた先の画像。画面だけの計算で描くと書き出したときに消えるので、ふつうの画像にして材質に貼る。
   面の分け方と UV は 085-bark-joint.js の markBareWood */
const paintLinear = canvasSize => {
  const canvas = newCanvas(canvasSize), ctx = paintOn(canvas), image = ctx.createImageData(canvasSize, canvasSize);
  const srgb = c => 255 * (c < .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055);
  return { put(i, rgb){ for (let k = 0; k < 3; k++) image.data[i + k] = srgb(Math.min(1, Math.max(0, rgb[k]))); image.data[i + 3] = 255; }, done(){ ctx.putImageData(image, 0, 0); return canvas; } };
};
const toLinear = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c < .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
const barkPixels = bark => { const a = paintOn(drawSquare(bark, 1024)).getImageData(0, 0, 1024, 1024).data; return i => [toLinear[a[i]], toLinear[a[i+1]], toLinear[a[i+2]]]; };
// 切り口（切ったばかり、風化した灰色）と空洞の内側を、1枚に3つ並べる。空洞の外側は樹皮の画像へなじませ、面の境目を目立たせない
function cutWoodImage(bark){
  const barkAt = barkPixels(bark), size = 1024, out = paintLinear(size), S = THREE.MathUtils.smoothstep, mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
  for (let py = 0, i = 0; py < size; py++) for (let px = 0; px < size; px++, i += 4) {
    const u = (px + .5) / size, v = 1 - (py + .5) / size, tile = Math.floor(2 * u) + 2 * Math.floor(2 * v), at = cutTile(tile);
    const reach = tile < 2 ? 1 : HOLLOW_REACH, x = (u - at.u) / at.half * reach, y = (v - at.v) / at.half * reach;
    if (tile < 2) {
      // 年輪と細かい繊維。風化したほうは、中心から放射状に割れる
      const worn = tile, r = Math.hypot(x + .08, y + .04), grain = Math.sin(41 * r + 1.2 * Math.sin(y * 9) + .5 * Math.sin(x * 27)), fibres = Math.sin(98 * x + 7 * y) * Math.sin(51 * x);
      const ray = Math.abs(Math.sin(2.5 * Math.atan2(y + .04, x + .08) + .9 * Math.sin(r * 5))), check = worn * (1 - S(ray, .02, .11)) * S(r, .08, .35) * (1 - S(r, .7, .98));
      out.put(i, (worn ? [.19, .165, .14] : [.49, .36, .25]).map(c => c * (.89 + .12 * grain + .09 * fibres) * (1 - .75 * check)));
    } else {
      // 空洞。奥は暗く、縁は灰色に風化した木部
      const a = Math.atan2(y, x), r = Math.hypot(x, y) + .05 * Math.sin(3 * a + .7) + .03 * Math.sin(7 * a + 1.3), grain = Math.sin(a * 23 + 2 * Math.sin(a * 5)) * S(r, .25, .6);
      const skin = barkAt(4 * (((Math.floor(-y * 300) & 1023) * 1024) + (Math.floor(x * 300) & 1023))), rough = .7 + 2.4 * Math.min(.25, (skin[0] + skin[1] + skin[2]) / 3);
      const wood = mix(mix([.005, .0035, .0025], [.05, .033, .021], S(r, .25, .8)), [.15, .118, .088], S(r, .8, .98)).map(c => c * (.92 + .08 * grain) * rough);
      out.put(i, mix(wood, skin, S(r, .9, 1.06)));
    }
  }
  return out.done();
}
// 枯れ枝と折れた先。樹皮の画像の割れやむらに沿って、灰色の木部を出す。暗い所には樹皮を残す
function deadBarkImage(bark){
  const size = 1024, barkAt = barkPixels(bark), out = paintLinear(size), S = THREE.MathUtils.smoothstep;
  for (let i = 0; i < 4 * size * size; i += 4) {
    const c = barkAt(i), tone = .3 * c[0] + .55 * c[1] + .15 * c[2], bare = .45 + .5 * S(tone, .03, .14), wood = .45 + 3.2 * Math.min(tone, .25);
    out.put(i, [.185, .168, .148].map((w, k) => .8 * c[k] * (1 - bare) + w * wood * bare));
  }
  return out.done();
}
