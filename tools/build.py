#!/usr/bin/env python3
"""Arbora のビルド。

分割したソース（src/）から、次の2つを作る。

  dist/index.html          本体。three.js は CDN から読む。
                           dist/hdri/ と dist/leaf/ も一緒に置く（Artifact にも同じ構成で入っている）。
  dist/arbora-offline.html オフライン版。three.js・アドオン・本体・HDRI・葉テクスチャを
                           1つの通常の <script> に埋め込んだ単体 HTML。
  dist/offline/            オフライン版の Artifact に送るもの（ダウンロード用ページ index.html と、
                           オフライン版の中身を .txt にした arbora-offline.txt）。

使い方:
  npm ci                 # three@0.170.0（オフライン版にだけ必要）
  python3 tools/build.py           # 両方
  python3 tools/build.py --main    # 本体だけ（node_modules がないと Worker 用の three.js を埋め込めない）

本体の組み立て:
  src/index.html の <!-- build:style --> 行を src/style.css で、
  <!-- build:script --> 行を src/js/*.js をファイル名順につなげたもので置き換える。
  JS はつなげて1つの <script type="module"> になるので、ファイル同士は同じスコープを共有する
  （import / export は使わない）。ファイルの順番がそのまま実行順。
  131-mesh-worker.js の MESH_WORKER の行には、枝のメッシュを作る Worker のソース
  （three.js ＋ src/js の 01x〜08x ＋ src/worker/mesh.js）を文字列で埋め込む。
  01x〜08x には画面（document・scene など）に触る処理を置かないこと（Worker で動かすため）。

オフライン版の決まりごと（Teams などの埋め込み表示で動かすため。変えないこと）:
  importmap も data URL のモジュールも使わない。全部を1つの通常の <script> にまとめる。
"""
import base64, gzip, json, re, shutil, sys, pathlib

REPO = pathlib.Path(__file__).resolve().parent.parent
SRC = REPO / 'src'
ASSETS = REPO / 'assets'
DIST = REPO / 'dist'
NM = REPO / 'node_modules'


THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js'
WORKER_MARK = 'const MESH_WORKER = null; // build:mesh-worker\n'


def mesh_worker(three=None, embedded='', packed=None):
    # 枝のメッシュを作る Worker のソース（131-mesh-worker.js）。画面に依存しない 01x〜08x の生成処理と
    # src/worker/mesh.js をつなげる。本体は three に CDN の URL を入れ、読み込み方は実行時に選ぶ
    # （モジュール Worker で import、だめなら three.js を取ってきて通常の Worker に埋め込む）。
    # オフライン版は three.js を埋め込んだ通常の Worker。
    core = ''.join(p.read_text() for p in sorted((SRC / 'js').glob('*.js')) if re.match(r'0[1-8]', p.name))
    w = {'src': embedded + core + (SRC / 'worker/mesh.js').read_text()}
    if three: w = {'three': three, **w}
    if packed: w['packed'] = packed
    return 'const MESH_WORKER = ' + json.dumps(w, ensure_ascii=False) + ';\n'


def packed_three():
    # スマホの Claude アプリ内では、Worker からも fetch でも CDN に届かない。three.js を gzip＋base64 で
    # 持っておき、そのときだけ展開して通常の Worker に埋め込む（約0.2 MB。node_modules がなければ持たない）
    f = NM / 'three/build/three.module.min.js'
    if not f.exists():
        print('注意: node_modules がないので、Worker 用の three.js を埋め込みません（アプリ内では同じスレッドになります）')
        return None
    return base64.b64encode(gzip.compress(f.read_bytes(), 9, mtime=0)).decode()


def build_main():
    page = (SRC / 'index.html').read_text()
    css = (SRC / 'style.css').read_text()
    js = ''.join(p.read_text() for p in sorted((SRC / 'js').glob('*.js')))
    assert js.count(WORKER_MARK) == 1, WORKER_MARK
    js = js.replace(WORKER_MARK, mesh_worker(three=THREE_CDN, packed=packed_three()))
    for marker, body in (('<!-- build:style -->\n', css), ('<!-- build:script -->\n', js)):
        assert page.count(marker) == 1, marker
        page = page.replace(marker, body)
    return page


# ---------- オフライン版 ----------

def esm_tail_exports(code):
    # 末尾の export{a as X,...} を取り出して {X:a,...} に変える
    m = re.search(r'export\s*\{([^}]*)\}\s*;?\s*$', code); assert m, 'no export'
    pairs = []
    for part in m.group(1).split(','):
        part = part.strip()
        if not part: continue
        if ' as ' in part: loc, pub = [x.strip() for x in part.split(' as ')]
        else: loc = pub = part
        pairs.append(f'{json.dumps(pub)}:{loc}')
    return code[:m.start()], '{' + ','.join(pairs) + '}'


def addon(path, active=()):
    # Bundle the pinned Three.js named-import addon graph for the offline build.
    assert path not in active, f'circular addon import: {path}'
    code = path.read_text()
    def bind(m):
        names = [x.strip().replace(' as ', ': ') for x in m.group(1).split(',') if x.strip()]
        module = m.group(2)
        if module == 'three':
            source = 'THREE'
        else:
            assert module.startswith('.'), f'unsupported addon import: {module}'
            source = addon((path.parent / module).resolve(), active + (path,))
        return 'const {' + ', '.join(names) + '} = ' + source + ';'
    code = re.sub(r"import\s*\{([^}]*)\}\s*from\s*'([^']+)';", bind, code, flags=re.S)
    assert not re.search(r'^\s*import\s', code, re.M), path
    body, obj = esm_tail_exports(code)
    return f'(()=>{{{body}\nreturn {obj};}})()'


def build_offline(src):
    if not (NM / 'three').exists():
        sys.exit('node_modules がありません。先に `npm ci` を実行してください。')
    three_body, three_obj = esm_tail_exports((NM / 'three/build/three.module.min.js').read_text())
    J = NM / 'three/examples/jsm'

    main = re.search(r'<script type="module">(.*?)</script>', src, re.S)
    code = main.group(1)
    imp = {
      "import * as THREE from 'three';": '',
      "import { OrbitControls } from 'three/addons/controls/OrbitControls.js';": 'const { OrbitControls } = __ADD.orbit;',
      "import { LightProbeGenerator } from 'three/addons/lights/LightProbeGenerator.js';": 'const { LightProbeGenerator } = __ADD.probe;',
      "import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';": 'const { GTAOPass } = __ADD.gtao;',
    }
    for k, v in imp.items():
        assert code.count(k) == 1, k; code = code.replace(k, v)
    # Worker も通常のスクリプトにして three.js を埋め込む（オフラインで CDN に届かないため）
    m = re.search(r'^const MESH_WORKER = \{"three": .*$', code, re.M); assert m, 'MESH_WORKER'
    code = code[:m.start()] + mesh_worker(embedded=f'const THREE = (()=>{{{three_body}\nreturn {three_obj};}})();\n').rstrip('\n') + code[m.end():]
    assert not re.search(r'^\s*import\s', code, re.M), '未対応の import があります（build.py の imp に追加）'

    hdri = {p.name[:-len('.rgbe.png')]: 'data:image/png;base64,' + base64.b64encode(p.read_bytes()).decode()
            for p in sorted((ASSETS / 'hdri').glob('*.rgbe.png'))}
    leaftex = {p.name: 'data:image/jpeg;base64,' + base64.b64encode(p.read_bytes()).decode()
               for p in sorted((ASSETS / 'leaf').glob('*.jpg'))}
    barktex = {p.name: 'data:image/' + ('jpeg' if p.suffix == '.jpg' else 'png') + ';base64,' + base64.b64encode(p.read_bytes()).decode()
               for p in sorted((ASSETS / 'bark').iterdir()) if p.suffix in ('.jpg', '.png')}
    bundle = ('window.__HDRI__ = ' + json.dumps(hdri) + ';\n'
      + 'window.__LEAFTEX__ = ' + json.dumps(leaftex) + ';\n'
      + 'window.__BARKTEX__ = ' + json.dumps(barktex) + ';\n'
      + f'const THREE = (()=>{{{three_body}\nreturn {three_obj};}})();\n'
      + 'const __ADD = { orbit: ' + addon(J / 'controls/OrbitControls.js') + ', probe: ' + addon(J / 'lights/LightProbeGenerator.js') + ', gtao: ' + addon(J / 'postprocessing/GTAOPass.js') + ' };\n'
      + '(async () => {\n' + code + '\n})();\n')
    bundle = bundle.replace('</script', '<\\/script')
    im = re.search(r'<script type="importmap">.*?</script>\n?', src, re.S)
    out = src[:im.start()] + src[im.end():main.start()] + '<script>\n' + bundle + '</script>' + src[main.end():]
    out = re.sub(r'<link rel="preconnect" href="https://fonts.googleapis.com">\n?', '', out)
    out = re.sub(r'<link href="https://fonts.googleapis.com/[^"]*" rel="stylesheet">\n?', '', out)
    return out


def main():
    args = set(sys.argv[1:])
    DIST.mkdir(exist_ok=True)
    page = build_main()
    (DIST / 'index.html').write_text(page)
    for d in ('hdri', 'leaf', 'bark'):
        shutil.copytree(ASSETS / d, DIST / d, dirs_exist_ok=True)
    print('dist/index.html', round(len(page.encode()) / 1024, 1), 'KB')
    if '--main' not in args:
        off = build_offline(page)
        (DIST / 'arbora-offline.html').write_text(off)
        # 公開ページは固定テンプレートを使用。コピーと保存は同じファイルを参照する。
        share = DIST / 'share'
        share.mkdir(exist_ok=True)
        for name in ('index.html', 'pine.png'):
            shutil.copyfile(SRC / 'share' / name, share / name)
        shutil.copyfile(DIST / 'arbora-offline.html', share / 'arbora-offline.html')
        print('dist/share/ 配布ページ')
        # オフライン版の Artifact（ダウンロード用ページ＋本体のテキスト）
        (DIST / 'offline').mkdir(exist_ok=True)
        shutil.copy(SRC / 'offline/index.html', DIST / 'offline/index.html')
        (DIST / 'offline/arbora-offline.txt').write_text(off)
        print('dist/arbora-offline.html', round(len(off.encode()) / 1048576, 2), 'MB')


if __name__ == '__main__':
    main()
