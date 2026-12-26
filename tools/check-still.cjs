// 高品質の静止画（176）：仕上がるまで進むこと、制作用モデルはいちばん細かい葉で、LOD は表示中の段のまま描くこと、画像の大きさ、閉じたあとに元の表示へ戻ることを確かめる。
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { launch } = require('./qa-browser.cjs');
const swap = (s, a, b) => { assert.equal(s.split(a).length, 2, '差し込む場所がない: ' + a); return s.replace(a, () => b); };
(async () => {
  let page = fs.readFileSync(path.join(__dirname, '../dist/arbora-offline.html'), 'utf8');
  page = swap(page, 'SAMPLES = 256', 'SAMPLES = 8');
  // GPU のない環境でも進むよう、影の画像を小さくする（インポスターの影は1画素ごとの計算が重い）
  page = swap(page, 'const SM = Math.min(4096,', 'const SM = Math.min(512,'); page = swap(page, 'mapSize.set(2048, 2048)', 'mapSize.set(512, 512)');
  page = swap(page, 'editHistory.start();', `P.age = 9;
    window.__still = { still, lodView, pick: (pick, auto = false) => { lodView.state.auto = auto; lodView.state.pick = pick; invalidate(); },
      // 画面に出ている木の部品（元の木か、選んだ段か）
      drawn: () => scene.children.filter(o => o.visible && o.layers.test(camera.layers) && (o.isSkinnedMesh || o === mossMesh || o.isInstancedMesh && !o.userData.noWire || o.material === impostorMat) && o !== closeUp).map(o => o.uuid).sort().join(),
      far: k => { camera.position.sub(controls.target).multiplyScalar(k).add(controls.target); controls.update(); },
      cut: () => impostorMat.alphaToCoverage, leaves: () => leafChunks.map(m => m.userData.lod), ready: () => !!trunk?.visible && !$('busy').classList.contains('on'),
      // 枝葉の中の照り返し（174）が全部の格子で正しい数になり、使われているか。返すのは、いちばん明るい格子の [赤, 緑, 青]
      bounce: () => { const d = U.uBounceMap.value.image.data, top = [0, 0, 0]; for (let i = 0; i < d.length; i++) { const v = THREE.DataUtils.fromHalfFloat(d[i]); if (!(v >= 0 && v < 100)) return null; if (i % 4 < 3) top[i % 4] = Math.max(top[i % 4], v); } return U.uBounce.value > 0 ? top : null; },
      // 木の骨格が写る左右の端（画面の端が -1 と 1）
      sides: () => { camera.updateMatrixWorld(); const v = new THREE.Vector3(); let l = 1, r = -1; for (let i = 0; i < tree.n; i++) { v.set(tree.px[i], Math.max(0, tree.py[i]), tree.pz[i]).project(camera); l = Math.min(l, v.x); r = Math.max(r, v.x); } return [l, r]; },
      eye: () => camera.position.toArray(), backdrop: () => backdrop.studio() ? 'studio' : 'sky',
      // 木の骨格が、画面の左右と上、下の操作欄の内側に全部入っているか
      fits: () => { camera.updateMatrixWorld(); const v = new THREE.Vector3(), low = $('stillbar').hidden ? innerHeight : $('stillbar').getBoundingClientRect().top, c = canvas.getBoundingClientRect();
        for (let i = 0; i < tree.n; i++) { v.set(tree.px[i], tree.py[i], tree.pz[i]).project(camera); const y = c.top + (1 - v.y) / 2 * c.height; if (Math.abs(v.x) > 1 || v.y > 1 || y > low) return false; } return true; },
      // スタジオの光は視点に付くので、視点を戻したときの丸め誤差（1e-16 ほど）は同じとみなす
      state: () => JSON.stringify([sun.position, sun.color, sun.intensity, sun.castShadow, hemi.intensity, envProbe, ground.material.uuid, ground.material.color, person.visible, petals.active(), scene.children.length, U.uClump.value, U.uFill.value, leafShadow, U.uTrans.value, U.uBounce.value, U.uBounceMap.value, U.uEven.value, U.uBarkLift.value, renderer.toneMapping, scene.background?.uuid, renderer.getClearAlpha(), renderer.autoClear, camera.view?.enabled ?? false, canvas.clientWidth], (k, v) => typeof v === 'number' ? +v.toPrecision(9) : v) };`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arbora-still-')), file = path.join(dir, 'still.html');
  fs.writeFileSync(file, page);
  const { browser } = await launch(), errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 900, height: 600 }, acceptDownloads: true });
    p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
    await p.goto('file://' + file);
    const until = f => p.waitForFunction(f, null, { timeout: 120000, polling: 200 });
    await until(() => window.__still?.ready());
    await p.waitForTimeout(1500);
    const before = await p.evaluate(() => __still.state());
    assert.equal(await p.evaluate(() => __still.backdrop()), 'studio', '初めの背景');
    for (const scene of ['sky', 'studio']) {
      await p.click('#stillopen');
      await p.selectOption('#stillscene', scene);
      await until(() => __still.still.progress === 1);
      assert.ok(await p.evaluate(() => __still.leaves().every(l => l === 0)), 'いちばん細かい葉');
      const light = await p.evaluate(() => __still.bounce());
      assert.ok(light && light.every(v => v > 0.01), '枝葉の中の照り返し: ' + light);
      assert.equal(await p.textContent('#stillstate'), '仕上がりました');
      if (scene === 'studio') {   // 光を変えると描き直し、終わったら画像の大きさどおりに保存できる
        await p.selectOption('#stillsize', '3840');
        assert.ok(await p.evaluate(() => __still.still.progress < 1), '描き直し');
        await until(() => __still.still.progress === 1);
      }
      const [d] = await Promise.all([p.waitForEvent('download'), p.click('#stillsave')]);
      const png = fs.readFileSync(await d.path()), wide = scene === 'studio' ? 3840 : 900;
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [wide, wide * 2 / 3]);
      if (process.argv[2]) { fs.copyFileSync(await d.path(), path.join(process.argv[2], scene + '.png')); await p.screenshot({ path: path.join(process.argv[2], scene + '-screen.png') }); }
      await p.selectOption('#stillsize', '0');
      await p.keyboard.press('Escape');
      await p.waitForTimeout(800);
      // 背景はふだんの画面と共通なので、空と地面のまま残る。初めのスタジオへ戻して閉じると、元の表示と同じになる
      assert.equal(await p.evaluate(() => __still.backdrop()), scene);
      if (scene === 'studio') assert.equal(await p.evaluate(() => __still.state()), before, '閉じたあとの表示');
    }
    // LOD を表示しているときは、その段の部品だけを描き、閉じても同じ段のまま
    for (const pick of [0, 1, 4]) {
      await p.evaluate(n => __still.pick(n), pick);
      await until(() => !__still.lodView.waiting); await p.waitForTimeout(500);
      const [name, parts] = await p.evaluate(() => [__still.lodView.name, __still.drawn()]);
      assert.equal(name, pick === 4 ? 'インポスター' : 'LOD' + pick);
      await p.click('#stillopen');
      assert.equal(await p.textContent('#stillmodel'), name);
      assert.equal(await p.evaluate(() => __still.drawn()), parts, name + ' をそのまま描く');
      if (pick === 1) await until(() => __still.still.progress === 1);
      if (process.argv[2]) await p.screenshot({ path: path.join(process.argv[2], 'lod' + pick + '.png') });
      assert.equal(await p.evaluate(() => __still.cut()), false);
      await p.click('#stillclose'); await p.waitForTimeout(300);
      assert.equal(await p.evaluate(() => __still.drawn()), parts, name + ' のまま閉じる');
      assert.equal(await p.evaluate(() => __still.cut()), true);
    }
    // 距離で切り替える表示では、開いたときの段のまま描き、近づくと細かい段へ替わる
    await p.evaluate(() => { __still.pick(-2, true); __still.far(4); }); await p.waitForTimeout(500);
    const auto = await p.evaluate(() => __still.lodView.level);
    assert.ok(auto > 0, '離れると粗い段');
    await p.click('#stillopen'); await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => __still.lodView.level), auto, '開いたときの段');
    await p.evaluate(() => __still.far(.1));
    await until(() => __still.lodView.level === 0);
    await p.click('#stillclose');
    await p.evaluate(() => __still.pick(-2)); await p.click('[data-view=fit]'); await p.waitForTimeout(500);
    // 縦長の画面でも、全体が見えている木は開いたあとも全部入る。視点は閉じると戻る
    await p.setViewportSize({ width: 420, height: 800 });
    await p.waitForTimeout(500);
    for (const view of ['front', 'side', 'top', 'fit']) {
      await p.evaluate(v => document.querySelector(`[data-view=${v}]`).click(), view);   // 狭い画面では「全体」だけを出している
      assert.ok(await p.evaluate(() => __still.fits()), view + ' で全体');
      const [left, right] = await p.evaluate(() => __still.sides());
      assert.ok(Math.abs(left + right) < 0.02, view + ' で左右の余白がそろう: ' + [left, right]);
    }
    const eye = () => p.evaluate(() => __still.eye());
    const from = await eye();
    assert.ok(await p.evaluate(() => __still.fits()), 'ふだんの画面で全体');
    await p.click('#stillopen');
    assert.ok(await p.evaluate(() => __still.fits()), '開いたときに全体');
    await p.click('#stillfit');
    assert.ok(await p.evaluate(() => __still.fits()), '「全体」で全体');
    await p.click('#stillclose');
    await p.click('[data-view=fit]'); await p.click('#stillopen'); await p.click('#stillclose');
    assert.ok((await eye()).every((x, i) => Math.abs(x - from[i]) < 1e-3), '閉じると視点が戻る');
    assert.deepEqual(errors, []);
    console.log('高品質の静止画 OK');
  } finally { await browser.close(); fs.rmSync(dir, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exit(1); });
