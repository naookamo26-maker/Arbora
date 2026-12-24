// 高品質の静止画（176）：仕上がるまで進むこと、いちばん細かい葉で描くこと、画像の大きさ、閉じたあとに元の表示へ戻ることを確かめる。
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { launch } = require('./qa-browser.cjs');
const swap = (s, a, b) => { assert.equal(s.split(a).length, 2, '差し込む場所がない: ' + a); return s.replace(a, () => b); };
(async () => {
  let page = fs.readFileSync(path.join(__dirname, '../dist/arbora-offline.html'), 'utf8');
  page = swap(page, 'SAMPLES = 256', 'SAMPLES = 8');
  page = swap(page, 'editHistory.start();', `P.age = 9;
    window.__still = { still, leaves: () => leafChunks.map(m => m.userData.lod), ready: () => !!trunk?.visible && !$('busy').classList.contains('on'),
      state: () => JSON.stringify([sun.position, sun.color, sun.intensity, sun.castShadow, hemi.intensity, envProbe, ground.material.uuid, ground.material.color, person.visible, petals.active(), scene.children.length, U.uClump.value, U.uFill.value, leafShadow, scene.background?.uuid, renderer.getClearAlpha(), renderer.autoClear, camera.view?.enabled ?? false, canvas.clientWidth]) };`);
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
    for (const scene of ['studio', 'sky']) {
      await p.click('#stillopen');
      await p.selectOption('#stillscene', scene);
      await until(() => __still.still.progress === 1);
      assert.ok(await p.evaluate(() => __still.leaves().every(l => l === 0)), 'いちばん細かい葉');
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
      assert.equal(await p.evaluate(() => __still.state()), before, '閉じたあとの表示');
    }
    assert.deepEqual(errors, []);
    console.log('高品質の静止画 OK');
  } finally { await browser.close(); fs.rmSync(dir, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exit(1); });
