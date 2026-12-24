// 自動検査を CPU の数だけ並べて実行し、結果と時間をまとめて表示する。先に npm run build を実行しておく。
//   node tools/check-all.cjs              すべての検査
//   node tools/check-all.cjs root edits   名前に root か edits を含む検査だけ
//   node tools/check-all.cjs --quality    npm run check:quality の検査
const { spawn } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = path.join(__dirname, '..');
if (!fs.existsSync(path.join(root, 'dist/arbora-offline.html'))) {
  console.error('dist/ がありません。先に npm ci と npm run build を実行してください。');
  process.exit(1);
}

const QUALITY = ['bark', 'flower', 'uv-checker', 'pine-density', 'wood --forks', 'thin-turns', 'thick-turns', 'wood-attached', 'branch-weld', 'trunk-balance', 'lying-trunk', 'bark-flow', 'root-shelf', 'moss', 'lod', 'qa-build'];
// 同じ検査を別の条件で走らせるもの
const VARIANTS = {
  wood: ['', '--forks', '--uv-matrix', '--young', '--roots', '--profile'],
  veteran: ['--mesh'],
};
// qa-inspect は撮影済みの報告2つを引数で受け取るので、ここでは動かさない（docs/qa-review.md）
const SKIP = ['all', 'qa-inspect'];
const all = fs.readdirSync(__dirname).map(f => /^check-(.+)\.cjs$/.exec(f)?.[1]).filter(n => n && !SKIP.includes(n)).sort()
  .flatMap(n => (VARIANTS[n] ?? ['']).map(option => `${n} ${option}`.trim()));

const words = process.argv.slice(2);
const queue = words.includes('--quality') ? [...QUALITY] : words.length ? all.filter(t => words.some(w => t.includes(w))) : all;
if (!queue.length) {
  console.error('当てはまる検査がありません。\n' + all.join('\n'));
  process.exit(1);
}

const total = queue.length, failed = [], start = Date.now();
const seconds = t => ((Date.now() - t) / 1000).toFixed(0) + '秒';

function run(task) {
  const [name, ...options] = task.split(' '), t = Date.now();
  return new Promise(resolve => {
    let output = '';
    const child = spawn(process.execPath, [path.join(__dirname, `check-${name}.cjs`), ...options], { cwd: root });
    child.stdout.on('data', d => output += d);
    child.stderr.on('data', d => output += d);
    child.on('error', e => output += e);
    child.on('close', code => {
      console.log(code === 0 ? '合格  ' : '不合格', task, seconds(t));
      if (code !== 0) failed.push({ task, output });
      resolve();
    });
  });
}

async function worker() {
  while (queue.length) await run(queue.shift());
}

Promise.all(Array.from({ length: Math.min(os.availableParallelism(), total) }, worker)).then(() => {
  for (const f of failed) console.log(`\n--- ${f.task}\n${f.output.slice(-3000)}`);
  console.log(`\n${total}件中 ${total - failed.length}件合格（${seconds(start)}）`);
  if (failed.length) console.log('不合格：' + failed.map(f => f.task).join('、'));
  process.exitCode = failed.length ? 1 : 0;
});
