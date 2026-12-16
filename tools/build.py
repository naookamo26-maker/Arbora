#!/usr/bin/env python3
"""Arbora のビルド。

分割したソース（src/）から、次の2つを作る。

  dist/index.html          本体。three.js と lil-gui は CDN から読む。
                           dist/hdri/ と dist/leaf/ も一緒に置く（Artifact にも同じ構成で入っている）。
  dist/arbora-offline.html オフライン版。three.js・アドオン・lil-gui・本体・HDRI・葉テクスチャを
                           1つの通常の <script> に埋め込んだ単体 HTML。
  dist/offline/            オフライン版の Artifact に送るもの（ダウンロード用ページ index.html と、
                           オフライン版の中身を .txt にした arbora-offline.txt）。

使い方:
  npm ci                 # three@0.170.0 と lil-gui@0.20.0（オフライン版にだけ必要）
  python3 tools/build.py           # 両方
  python3 tools/build.py --main    # 本体だけ（node_modules 不要）

本体の組み立て:
  src/index.html の <!-- build:style --> 行を src/style.css で、
  <!-- build:script --> 行を src/js/*.js をファイル名順につなげたもので置き換える。
  JS はつなげて1つの <script type="module"> になるので、ファイル同士は同じスコープを共有する
  （import / export は使わない）。ファイルの順番がそのまま実行順。

オフライン版の決まりごと（Teams などの埋め込み表示で動かすため。変えないこと）:
  importmap も data URL のモジュールも使わない。全部を1つの通常の <script> にまとめる。
"""
import base64, json, re, shutil, sys, pathlib

REPO = pathlib.Path(__file__).resolve().parent.parent
SRC = REPO / 'src'
ASSETS = REPO / 'assets'
DIST = REPO / 'dist'
NM = REPO / 'node_modules'


def build_main():
    page = (SRC / 'index.html').read_text()
    css = (SRC / 'style.css').read_text()
    js = ''.join(p.read_text() for p in sorted((SRC / 'js').glob('*.js')))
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


def addon(path):
    code = path.read_text()
    m = re.search(r"import\s*\{([^}]*)\}\s*from\s*'three';", code, re.S); assert m
    names = [x.strip().replace(' as ', ': ') for x in m.group(1).split(',') if x.strip()]
    code = code[:m.start()] + 'const {' + ', '.join(names) + '} = THREE;' + code[m.end():]
    assert "from '" not in code, path
    body, obj = esm_tail_exports(code)
    return f'(()=>{{{body}\nreturn {obj};}})()'


def build_offline(src):
    if not (NM / 'three').exists():
        sys.exit('node_modules がありません。先に `npm ci` を実行してください。')
    three_body, three_obj = esm_tail_exports((NM / 'three/build/three.module.min.js').read_text())
    gui_body, gui_obj = esm_tail_exports((NM / 'lil-gui/dist/lil-gui.esm.min.js').read_text())
    J = NM / 'three/examples/jsm'

    main = re.search(r'<script type="module">(.*?)</script>', src, re.S)
    code = main.group(1)
    imp = {
      "import * as THREE from 'three';": '',
      "import { OrbitControls } from 'three/addons/controls/OrbitControls.js';": 'const { OrbitControls } = __ADD.orbit;',
      "import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';": 'const { GLTFExporter } = __ADD.gltf;',
      "import { LightProbeGenerator } from 'three/addons/lights/LightProbeGenerator.js';": 'const { LightProbeGenerator } = __ADD.probe;',
      "import GUI from 'lil-gui';": 'const GUI = __GUI.default;',
    }
    for k, v in imp.items():
        assert code.count(k) == 1, k; code = code.replace(k, v)
    assert not re.search(r'^\s*import\s', code, re.M), '未対応の import があります（build.py の imp に追加）'

    hdri = {p.name[:-len('.rgbe.png')]: 'data:image/png;base64,' + base64.b64encode(p.read_bytes()).decode()
            for p in sorted((ASSETS / 'hdri').glob('*.rgbe.png'))}
    leaftex = {p.name: 'data:image/jpeg;base64,' + base64.b64encode(p.read_bytes()).decode()
               for p in sorted((ASSETS / 'leaf').glob('*.jpg'))}
    bundle = ('window.__HDRI__ = ' + json.dumps(hdri) + ';\n'
      + 'window.__LEAFTEX__ = ' + json.dumps(leaftex) + ';\n'
      + f'const THREE = (()=>{{{three_body}\nreturn {three_obj};}})();\n'
      + f'const __GUI = (()=>{{{gui_body}\nreturn {gui_obj};}})();\n'
      + 'const __ADD = { orbit: ' + addon(J / 'controls/OrbitControls.js') + ', gltf: ' + addon(J / 'exporters/GLTFExporter.js') + ', probe: ' + addon(J / 'lights/LightProbeGenerator.js') + ' };\n'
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
    for d in ('hdri', 'leaf'):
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
