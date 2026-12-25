#!/usr/bin/env node
// 木を作って、測る・撮る・前の版と比べる開発用のコマンド。使い方は docs/qa-review.md、または引数なしで実行。
// 画面に出すのは短い結果だけ。詳しい値は出力先の report.json に残す。
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {execFileSync} = require('node:child_process'), {pathToFileURL} = require('node:url'), {parseArgs} = require('node:util');
const {launch} = require('./qa-browser.cjs');
const REPO = path.join(__dirname, '..'), DIST = path.join(REPO, 'dist');
const VIEWS = ['full', 'wood', 'root', 'root-wide', 'clay', 'clay-wide', 'bare', 'wire'];
const USAGE = `使い方: node tools/tree.cjs <命令> <樹種,..|all> [条件]

  info                     樹種の標準、変えられる値と範囲、手の編集の項目
  measure サクラ,マツ       寸法、枝の浮き、幹の太り、根の浮き上がりを測る
  shot    サクラ            撮影して1枚の画像に並べる
  diff    サクラ            前の版（--ref、標準は origin/main）と数値・画像を同じ視点で比べる
  pick    サクラ --at .5,.6 画像のその位置にある部位、番号、地面からの高さ（左上が 0,0、右下が 1,1）
  parts   サクラ            手で直せる枝と樹冠の形の番号、位置、大きさ
  fit     サクラ --target 目標.glb  木部の面を目標の3Dモデルへ寄せる編集を作り、前後を測って並べる
  save    サクラ            アプリで開ける樹形データ（.json）を書き出す

条件
  --seeds 1,5-8   --ages 20,50     組み合わせをすべて作る。省くと樹種の標準の1本
  --standard                       標準の40条件（8シード×5樹齢）
  --set trunkThick=1.6,knobby=4    値を変える。--set を重ねると、設定ごとに別の木を作る
  --edits 編集.json                 手の編集（樹形データの edits と同じ形。樹形データそのものも可）
  --views full,root   --angle 0.57 撮る範囲（${VIEWS.join('・')}）と向き（ラジアン。,で複数）
  --size 520                       画像1コマの幅。省くと枚数に合わせる
  --top 1.5 --reach 1.3            fit で寄せる範囲。高さと、幹の中心からの距離（m）
  --amount 0.5 --cells .4,.2,.1    fit で寄せる割合（0〜1）と、寄せる格子の間隔（m、粗い順）
  --all                            measure・diff で、問題や差のない木も1本ずつ表示
  --out DIR                        出力先（標準は dist/tree/<命令>）
  --jobs N                         同時に作る本数`;
// 1本ずつ見る目安。合否ではない（docs/qa-review.md）
const LIMITS = {swell: 1.15, rise: .12};
const fail = message => { throw Error(message); };
const list = text => text.split(',').map(s => s.trim()).filter(Boolean);
const integers = text => list(text).flatMap(part => {
  const [, a, b] = /^(\d+)(?:-(\d+))?$/.exec(part) ?? fail('数の指定が不正です: ' + part);
  return b === undefined ? [+a] : Array.from({length: b - a + 1}, (_, i) => +a + i);
});
const value = text => { try { return JSON.parse(text); } catch { return text; } };
const settings = text => Object.fromEntries(list(text).map(pair => {
  const at = pair.indexOf('=');
  if (at < 1) fail('--set は 名前=値 で指定します: ' + pair);
  return [pair.slice(0, at), value(pair.slice(at + 1))];
}));

/* ---------- 検証用ページ ---------- */
const newest = target => {
  const s = fs.statSync(target);
  return s.isDirectory() ? Math.max(s.mtimeMs, ...fs.readdirSync(target).map(f => newest(path.join(target, f)))) : s.mtimeMs;
};
const python = (...args) => execFileSync(process.platform === 'win32' ? 'py' : 'python3', args, {cwd: REPO, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8'});
const git = (...args) => execFileSync('git', args, {cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 29}).trim();
const qaSources = () => ['build.py', 'build-qa.py', 'qa-review-browser.js', 'qa-inspect.js', 'qa-measure.js', 'qa-fit.js'].map(f => path.join(__dirname, f));
function currentPage(){
  const page = path.join(DIST, 'arbora-qa.html');
  const inputs = [path.join(REPO, 'src'), path.join(REPO, 'assets'), ...qaSources()];
  if (!fs.existsSync(page) || Math.max(...inputs.map(newest)) > fs.statSync(page).mtimeMs) python(path.join(__dirname, 'build-qa.py'));
  return page;
}
// 別の版のソースを取り出し、今の QA API を組み込んで作る。版ごとに dist/qa-ref/ へ残して使い回す
function pageOf(ref){
  const sha = git('rev-parse', '--verify', ref + '^{commit}'), dir = path.join(DIST, 'qa-ref', sha.slice(0, 12)), page = path.join(dir, 'dist/arbora-qa.html');
  if (!fs.existsSync(page) || Math.max(...qaSources().map(newest)) > fs.statSync(page).mtimeMs) {
    fs.rmSync(dir, {recursive: true, force: true}); fs.mkdirSync(dir, {recursive: true});
    const tar = path.join(dir, 'source.tar');
    execFileSync('git', ['archive', '-o', tar, sha, 'src', 'assets', 'tools'], {cwd: REPO});
    execFileSync('tar', ['-xf', 'source.tar'], {cwd: dir});
    fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(dir, 'node_modules'), 'junction');
    try { python(path.join(__dirname, 'build-qa.py'), '--root', dir, '--revision', sha); }
    catch { fs.rmSync(dir, {recursive: true, force: true}); fail(`${ref} は今の QA API を組み込めません。もっと新しい版を --ref に指定してください`); }
    for (const f of ['source.tar', 'src', 'assets', 'tools', 'node_modules']) fs.rmSync(path.join(dir, f), {recursive: true, force: true});
  }
  return {page, sha};
}

/* ---------- 生成 ---------- */
async function openPage(browser, file){
  const context = await browser.newContext({viewport: {width: 1100, height: 900}, deviceScaleFactor: 1});
  const page = await context.newPage();
  page.setDefaultTimeout(240000);
  await context.route(/^https?:/, route => route.abort());
  const broken = new Promise((_, reject) => page.once('pageerror', e => reject(Error('検証用ページが動きません: ' + e.message))));
  broken.catch(() => {});
  await page.goto(pathToFileURL(file).href);
  await Promise.race([page.waitForFunction(() => window.arboraQA?.measure), broken]);
  return page;
}
// ケースを jobs 本のページで分担する。1本の失敗は error に残し、残りを続ける
async function runCases(browser, file, cases, jobs, work){
  const results = Array(cases.length);
  let next = 0;
  await Promise.all(Array.from({length: Math.min(jobs, cases.length)}, async () => {
    let page = await openPage(browser, file);
    while (next < cases.length) {
      const i = next++;
      try { results[i] = await work(page, cases[i], i); }
      catch (e) {
        results[i] = {error: e.message.split('\n')[0]};
        await page.context().close(); page = await openPage(browser, file);
      }
    }
    await page.context().close();
  }));
  return results;
}
const generate = (page, spec, measured) => page.evaluate(async ({spec, measured}) => {
  const {metrics: m} = await arboraQA.generate(spec);
  return {heightM: m.heightM, widthM: m.widthM, baseCm: m.baseDiameterM * 100, sprigs: m.sprigs, woodTriangles: m.wood.triangles,
    broken: m.wood.nonFinite + m.wood.invalidIndices, ...(measured && arboraQA.measure())};
}, {spec, measured});
const capture = (page, view) => page.evaluate(v => arboraQA.capture(v), view);

// 目標の3Dモデル（.glb）の頂点と法線。根元が原点、Y が上、単位は m のものに限る
function readTarget(file){
  const b = fs.readFileSync(file);
  if (b.toString('latin1', 0, 4) !== 'glTF') fail('--target は .glb を指定します');
  const length = b.readUInt32LE(12), gltf = JSON.parse(b.toString('utf8', 20, 20 + length)), data = b.subarray(28 + length);
  if (gltf.extensionsRequired?.length) fail('圧縮された .glb は読めません: ' + gltf.extensionsRequired);
  if (gltf.nodes?.some(n => n.matrix || n.translation || n.rotation || n.scale)) fail('移動・回転・拡大を頂点に適用した .glb にしてください');
  const read = index => {
    const a = gltf.accessors[index], view = gltf.bufferViews[a?.bufferView], stride = view?.byteStride ?? 12;
    if (!view || a.componentType !== 5126 || a.type !== 'VEC3' || a.sparse) fail('頂点と法線は float の VEC3 に限ります');
    const from = (view.byteOffset ?? 0) + (a.byteOffset ?? 0), out = Buffer.alloc(12 * a.count);
    for (let i = 0; i < a.count; i++) data.copy(out, 12 * i, from + stride * i, from + stride * i + 12);
    return out;
  };
  const parts = gltf.meshes.flatMap(m => m.primitives).map(({attributes: a}) => {
    if (a.NORMAL === undefined) fail('法線のない .glb は使えません');
    return [read(a.POSITION), read(a.NORMAL)];
  });
  return [0, 1].map(k => Buffer.concat(parts.map(p => p[k])).toString('base64'));
}

/* ---------- 表示 ---------- */
const fixed = (v, digits) => Number.isFinite(v) ? v.toFixed(digits) : '-';
const COLUMNS = [
  ['高さ', r => fixed(r.heightM, 1) + 'm'], ['幅', r => fixed(r.widthM, 1) + 'm'],
  ['胸高径', r => fixed(r.girth?.dbhCm, 0) + 'cm'], ['小枝', r => String(r.sprigs)],
  ['木部', r => fixed(r.woodTriangles / 1e4, 1) + '万'],
  ['浮き', r => r.floating.count ? `${r.floating.count}(${fixed(r.floating.maxM, 2)}m)` : '0'],
  ['幹の太り', r => fixed(r.girth.swell?.ratio, 2)], ['根の上がり', r => r.rootRise.unavailable ? '-' : fixed(r.rootRise.riseM * 100, 0) + 'cm'],
];
function concerns(r){
  if (r.error) return ['失敗: ' + r.error];
  const out = [], s = r.girth.swell, f = r.floating.largest[0], rise = r.rootRise;
  if (r.broken) out.push(`無効な値${r.broken}`);
  if (f) out.push(`浮いた枝 [${f.center.map(v => fixed(v, 1))}]`);
  if (s?.ratio > LIMITS.swell) out.push(`幹が${s.fromM}→${s.toM}mで太る`);
  if (rise.riseM > LIMITS.rise) out.push(`根が上がる 方位${rise.azimuthDeg}° 距離${fixed(rise.distanceM, 1)}m`);
  return out;
}
const row = r => r.error ? '' : COLUMNS.map(([name, show]) => name + show(r)).join(' ');
const labelOf = c => `${c.species} ${c.seed}/${c.age}` + (Object.keys(c.params).length ? ' ' + Object.entries(c.params).map(([k, v]) => k + '=' + v).join(',') : '') + (c.edits ? ' 編集あり' : '');
function summary(results){
  const ok = results.filter(r => !r.error), n = test => ok.filter(test).length;
  return `${results.length}本: 浮き ${n(r => r.floating.count)}本、幹の太り>${LIMITS.swell} ${n(r => r.girth.swell?.ratio > LIMITS.swell)}本、` +
    `根の上がり>${LIMITS.rise * 100}cm ${n(r => r.rootRise.riseM > LIMITS.rise)}本、失敗 ${results.length - ok.length}本`;
}
function printMeasured(cases, results, all){
  const every = all || cases.length <= 8;
  results.forEach((r, i) => {
    const notes = concerns(r);
    if (every || notes.length) console.log([labelOf(cases[i]), row(r), notes.length ? '← ' + notes.join('、') : ''].filter(Boolean).join(' | '));
  });
  console.log(summary(results));
}
// コマを1枚に並べて保存する。cells は {png, label}
async function sheet(browser, cells, columns, size, file){
  const page = await browser.newPage();
  const data = await page.evaluate(async ({cells, columns, size}) => {
    const BAR = 22, canvas = document.createElement('canvas'), g = canvas.getContext('2d');
    canvas.width = size.width * columns; canvas.height = (size.height + BAR) * Math.ceil(cells.length / columns);
    g.fillStyle = '#222'; g.fillRect(0, 0, canvas.width, canvas.height);
    g.font = '14px sans-serif'; g.textBaseline = 'middle';
    for (const [i, cell] of cells.entries()) {
      const x = i % columns * size.width, y = Math.floor(i / columns) * (size.height + BAR);
      const image = new Image(); image.src = cell.png; await image.decode();
      g.drawImage(image, x, y + BAR);
      g.fillStyle = '#fff'; g.fillText(cell.label, x + 6, y + BAR / 2, size.width - 12);
    }
    return canvas.toDataURL('image/jpeg', .88);
  }, {cells, columns, size});
  await page.close();
  fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
}
const frameSize = (requested, columns) => {
  const width = requested ?? Math.max(256, Math.min(760, Math.floor(1560 / columns)));
  return {width, height: Math.max(256, Math.round(width * 5 / 6))};
};

(async () => {
  const {values: o, positionals: [command, names]} = parseArgs({allowPositionals: true, options: {
    seeds: {type: 'string'}, ages: {type: 'string'}, standard: {type: 'boolean'}, set: {type: 'string', multiple: true}, edits: {type: 'string'},
    views: {type: 'string'}, angle: {type: 'string', default: '0.57'}, size: {type: 'string'}, at: {type: 'string'}, ref: {type: 'string', default: 'origin/main'},
    target: {type: 'string'}, top: {type: 'string', default: '1.5'}, reach: {type: 'string', default: '1.3'}, amount: {type: 'string', default: '1'}, cells: {type: 'string', default: '.4,.2,.1,.05'},
    all: {type: 'boolean'}, out: {type: 'string'}, jobs: {type: 'string'}, help: {type: 'boolean'},
  }});
  if (o.help || !command) return console.log(USAGE);
  if (!['info', 'measure', 'shot', 'diff', 'pick', 'parts', 'fit', 'save'].includes(command)) fail('命令が不正です: ' + command + '\n' + USAGE);
  const jobs = o.jobs ? integers(o.jobs)[0] : Math.max(1, Math.min(4, os.availableParallelism()));
  const views = list(o.views ?? (command === 'pick' ? 'root' : 'full,root'));
  for (const v of views) if (!VIEWS.includes(v)) fail(`撮る範囲が不正です: ${v}（${VIEWS.join('・')}）`);
  const angles = list(o.angle).map(Number);
  if (!angles.every(Number.isFinite)) fail('--angle が不正です');
  const file = currentPage(), {browser} = await launch();
  try {
    const page = await openPage(browser, file), info = await page.evaluate(() => arboraQA.describe());
    await page.context().close();
    if (command === 'info') {
      console.log('樹種（標準のシード/樹齢）: ' + Object.entries(info.species).map(([k, v]) => `${k} ${v.seed}/${v.age}`).join('、'));
      console.log('値: ' + Object.entries(info.ranges).map(([k, r]) => `${k} ${r.join('〜')}`).join('、'));
      console.log('true/false: ' + info.flags.join('、') + '\nnull で自動: ' + info.automatic.join('、'));
      console.log('手の編集: ' + info.edits.join('、') + '\nhdri: ' + info.hdri.join('、'));
      return;
    }

    /* 作る木の一覧 */
    const saved = o.edits ? JSON.parse(fs.readFileSync(o.edits, 'utf8')) : null;
    const base = saved?.format === 'Arbora' ? saved.base : null, edits = base ? saved.edits : saved ?? undefined;
    if (!names && !base) fail('樹種を指定してください');
    const species = !names ? [base.species] : names === 'all' ? Object.keys(info.species) : list(names);
    for (const s of species) if (!info.species[s]) fail('樹種が不正です: ' + s);
    const {species: _, seed: savedSeed, age: savedAge, ...savedParams} = base ?? {};
    const cases = species.flatMap(s => {
      const preset = info.species[s], own = [3, 5, 7, 12, 17, 42, 60];
      const seeds = o.seeds ? integers(o.seeds) : o.standard ? [...own, own.includes(preset.seed) ? 7079 : preset.seed] : [savedSeed ?? preset.seed];
      const ages = o.ages ? integers(o.ages) : o.standard ? [20, 35, 50, 70, 100] : [savedAge ?? preset.age];
      return seeds.flatMap(seed => ages.flatMap(age => (o.set ?? ['']).map(set =>
        ({species: s, seed, age, params: settings(set), ...(edits && {edits})}))));
    });
    // 樹形データを開いたときは、保存した値の上に --set を重ねる
    const specOf = c => ({...c, params: {...savedParams, ...c.params}});
    const out = path.resolve(o.out ?? path.join(DIST, 'tree', command)), show = f => path.relative(process.cwd(), f) || '.';
    fs.mkdirSync(out, {recursive: true});
    const report = data => {
      const f = path.join(out, 'report.json');
      fs.writeFileSync(f, JSON.stringify({command: process.argv.slice(2), revision: git('rev-parse', 'HEAD'), ...data}, null, 1));
      return show(f);
    };
    const shots = views.flatMap(view => angles.map(angle => ({view, angle})));
    const shotLabel = v => v.view + (angles.length > 1 ? ' ' + v.angle : '');

    if (command === 'measure') {
      const results = await runCases(browser, file, cases, jobs, (page, c) => generate(page, specOf(c), true));
      printMeasured(cases, results, o.all);
      console.log('詳細: ' + report({cases: cases.map((c, i) => ({...c, ...results[i]}))}));
      if (results.some(r => r.error)) process.exitCode = 1;
    } else if (command === 'shot') {
      const total = cases.length * shots.length;
      if (total > 24) fail(`${total}コマになります。1枚に24コマまでです`);
      const columns = shots.length > 1 && shots.length <= 4 && cases.length > 1 ? shots.length : Math.min(total, total <= 4 ? 2 : 4), size = frameSize(o.size && integers(o.size)[0], columns);
      const results = await runCases(browser, file, cases, jobs, async (page, c) => {
        await generate(page, specOf(c), false);
        const cells = [];
        for (const v of shots) cells.push({png: (await capture(page, {...v, ...size})).png, label: `${labelOf(c)} ${shotLabel(v)}`});
        return {cells};
      });
      results.forEach((r, i) => r.error && console.log(`${labelOf(cases[i])} | 失敗: ${r.error}`));
      const cells = results.flatMap(r => r.cells ?? []), image = path.join(out, 'sheet.jpg');
      if (cells.length) { await sheet(browser, cells, columns, size, image); console.log('画像: ' + show(image)); }
      if (results.some(r => r.error)) process.exitCode = 1;
    } else if (command === 'diff') {
      const before = pageOf(o.ref), withShots = o.views !== undefined || cases.length <= 4;
      if (withShots && cases.length * shots.length > 12) fail('比べる画像は12組までです。--views を減らしてください');
      const columns = cases.length * shots.length > 1 ? 4 : 2, size = frameSize(o.size && integers(o.size)[0], columns);
      const poses = [];
      const work = (tag, posed) => async (page, c, i) => {
        const result = await generate(page, specOf(c), true), cells = [];
        if (withShots) for (const [k, v] of shots.entries()) {
          // 前の版と同じカメラで撮る
          const shot = await capture(page, {...v, ...size, ...(posed && poses[i]?.[k] && {pose: poses[i][k]})});
          if (!posed) (poses[i] ??= [])[k] = shot.pose;
          cells.push({png: shot.png, label: `${tag}：${labelOf(c)} ${shotLabel(v)}`});
        }
        return {result, cells};
      };
      const old = await runCases(browser, before.page, cases, jobs, work('前', false));
      const now = await runCases(browser, file, cases, jobs, work('後', true));
      const a = old.map(r => r.result ?? r), b = now.map(r => r.result ?? r);
      let same = 0;
      cases.forEach((c, i) => {
        if (a[i].error || b[i].error) return console.log(`${labelOf(c)} | 失敗 前:${a[i].error ?? 'なし'} 後:${b[i].error ?? 'なし'}`);
        const changed = COLUMNS.map(([name, get]) => [name, get(a[i]), get(b[i])]).filter(([, x, y]) => x !== y).map(([name, x, y]) => `${name} ${x}→${y}`);
        if (!changed.length) same++;
        const notes = concerns(b[i]);
        if (changed.length || notes.length || o.all) console.log([labelOf(c), changed.join(' ') || '数値は同じ', notes.length ? '← ' + notes.join('、') : ''].filter(Boolean).join(' | '));
      });
      console.log(`前（${o.ref} ${before.sha.slice(0, 7)}） ${summary(a)}\n後（作業中） ${summary(b)}\n表示した数値が同じ木: ${same}本`);
      const cells = old.flatMap((r, i) => (r.cells ?? []).flatMap((cell, k) => now[i].cells?.[k] ? [cell, now[i].cells[k]] : []));
      if (cells.length) {
        const image = path.join(out, 'sheet.jpg'), equal = cells.filter((c, i) => i % 2 && c.png === cells[i - 1].png).length;
        await sheet(browser, cells, columns, size, image);
        console.log(`画像: ${show(image)}（${cells.length / 2}組中 ${equal}組は完全に同じ）`);
      }
      console.log('詳細: ' + report({ref: before.sha, cases: cases.map((c, i) => ({...c, before: a[i], after: b[i]}))}));
      if ([...a, ...b].some(r => r.error)) process.exitCode = 1;
    } else if (command === 'fit') {
      if (cases.length !== 1) fail('fit は1本ずつ使います');
      const target = readTarget(o.target ?? fail('--target 目標.glb を指定してください')), [c] = cases, page = await openPage(browser, file);
      const options = {top: +o.top, reach: +o.reach, amount: +o.amount, cells: list(o.cells).map(Number), max: .35};
      if (!(options.top > 0 && options.reach > 0 && options.amount > 0 && options.amount <= 1 && options.cells.every(v => v >= .02 && v <= 5))) fail('--top・--reach・--amount・--cells の値が不正です');
      const fitViews = o.views ? shots : ['full', 'root', 'clay'].map(view => ({view, angle: angles[0]})), size = frameSize(o.size && integers(o.size)[0], fitViews.length);
      const cells = [], take = async tag => { for (const [k, v] of fitViews.entries()) cells.push({png: (await capture(page, {...v, ...size, ...(tag === '後' && {pose: poses[k]})})).png, label: `${tag}：${labelOf(c)} ${v.view} ${v.angle}`}); };
      const poses = [];
      const before = await generate(page, specOf(c), true);
      for (const v of fitViews) poses.push((await capture(page, {...v, ...size})).pose);
      await take('前');
      const made = await page.evaluate(([target, options]) => { arboraQA.loadTarget(...target); return arboraQA.fit(options); }, [target, options]);
      // 先にある頂点の編集に続けて掛ける
      const sculpt = {seed: c.seed, age: c.age, strokes: [...(Array.isArray(edits?.sculpt) ? edits.sculpt : edits?.sculpt?.strokes ?? []), ...made.strokes]};
      const edited = {...c, edits: {...edits, sculpt}}, after = await generate(page, specOf(edited), true);
      await take('後');
      const editFile = path.join(out, `${c.species}-${c.seed}-${c.age}.json`), image = path.join(out, 'sheet.jpg');
      fs.writeFileSync(editFile, await page.evaluate(() => arboraQA.save()));
      await sheet(browser, cells, fitViews.length, size, image);
      const gap = g => `平均${fixed(g.meanCm, 1)}cm 9割が${fixed(g.p90Cm, 1)}cm以内 対応なし${fixed(100 * g.unmatched / g.points, 0)}%`;
      console.log(`目標との差（参考）: 前 ${gap(made.before)} → 後 ${gap(made.after)}`);
      for (const [tag, r] of [['前', before], ['後', after]]) console.log([tag, row(r), concerns(r).length ? '← ' + concerns(r).join('、') : ''].filter(Boolean).join(' | '));
      console.log(`画像: ${show(image)}\n編集した木: ${show(editFile)}（--edits とアプリの「開く」で使える）\n詳細: ` + report({case: c, options, gap: {before: made.before, after: made.after}, before, after}));
    } else if (command === 'parts') {
      if (cases.length !== 1) fail('parts は1本ずつ使います');
      const page = await openPage(browser, file);
      await generate(page, specOf(cases[0]), false);
      const {limbs, crown} = await page.evaluate(() => arboraQA.parts()), at = v => `[${v.join(',')}]`;
      console.log(labelOf(cases[0]) + '（枝は編集前の位置）');
      for (const l of limbs) console.log(`${!l.id ? '幹' : l.parent === null ? '主枝' : `  ${l.parent}の枝`} ${l.id} | 付け根${at(l.from)} 先${at(l.tip)} 長さ${l.lengthM}m 半径${l.radiusCm}cm`);
      for (const c of crown) {
        console.log(`樹冠 ${c.key} | 中心(x,z)${at(c.center)} 高さ${c.bottomM}〜${c.topM}m 半径（1行が1段、下から。左から +x、+x+z、+z … の8方位）`);
        for (const r of c.radius) console.log('  ' + r.map(v => v.toFixed(1)).join(' '));
      }
    } else if (command === 'pick') {
      const [x, y] = list(o.at ?? fail('--at x,y を指定してください')).map(Number);
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) fail('--at は 0〜1 で指定します');
      if (cases.length !== 1 || shots.length !== 1) fail('pick は1本、1つの範囲で使います');
      const page = await openPage(browser, file), size = {width: 960, height: 800};
      await generate(page, specOf(cases[0]), false);
      const hit = await page.evaluate(async ({view, at}) => {
        const shot = await arboraQA.capture(view);
        return arboraQA.inspect(shot.captureId, ...at);
      }, {view: {...shots[0], ...size}, at: [Math.min(959, Math.floor(x * 960)), Math.min(799, Math.floor(y * 800))]});
      const keep = ['part', 'source', 'id', 'startNode', 'node', 'parent', 'order', 'forkDepth', 'startRadiusM', 'position', 'aboveBaseM'];
      console.log(hit.hit ? JSON.stringify(Object.fromEntries(keep.filter(k => hit[k] != null).map(k => [k, hit[k]]))) : '何もない（空）');
    } else {
      for (const [i, text] of (await runCases(browser, file, cases, jobs, async (page, c) => { await generate(page, specOf(c), false); return page.evaluate(() => arboraQA.save()); })).entries()) {
        if (text.error) { console.log(`${labelOf(cases[i])} | 失敗: ${text.error}`); process.exitCode = 1; continue; }
        const c = cases[i], f = path.join(out, `${c.species}-${c.seed}-${c.age}${cases.length > 1 ? '-' + (i + 1) : ''}.json`);
        fs.writeFileSync(f, text); console.log(show(f));
      }
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
