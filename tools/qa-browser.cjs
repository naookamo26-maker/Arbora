// QA 用のブラウザを開く。ARBORA_QA_BROWSER で msedge・chrome を選べる。指定がなければ、
// Playwright に付属の Chromium があればそれを、なければ Edge を使う。
const fs = require('node:fs');
function load(){
  for (const name of ['playwright', 'playwright-core']) try { return require(name).chromium; } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
  throw Error('Install QA dependency: npm install --no-save --package-lock=false playwright-core@1.56.1');
}
exports.launch = async () => {
  const chromium = load();
  const channel = process.env.ARBORA_QA_BROWSER || (fs.existsSync(chromium.executablePath()) ? undefined : 'msedge');
  const browser = await chromium.launch({channel, headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'].slice(channel ? 2 : 0)});
  return {browser, channel: channel ?? 'chromium'};
};
