// 品質検証ツール（tools/tree.cjs）のページを、今のソースから作れるか。
// src の書き方が変わって tools/build-qa.py の目印に合わなくなると、ここで不合格になる
const { spawnSync } = require('node:child_process'), path = require('node:path');
const r = spawnSync(process.platform === 'win32' ? 'py' : 'python3', [path.join(__dirname, 'build-qa.py')], { encoding: 'utf8' });
if (r.status !== 0) {
  console.error((r.stderr || String(r.error)).trim().split('\n').at(-1) + '\ntools/build-qa.py の目印を、今の src に合わせて直してください。');
  process.exit(1);
}
console.log('合格：検証用ページを作れる');
