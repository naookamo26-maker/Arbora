# Arbora

ブラウザで動く樹木ジェネレーター（試作）。芽が毎年光を求めて伸び、日陰の枝は枯れ落ちる成長シミュレーションで樹形を作り、three.js で描画します。

- 本体：https://claude.ai/artifact/NGaHvSt3Ymotq35Dqhys8F
- オフライン版（単体 HTML のダウンロード）：https://claude.ai/artifact/6Ae7sCCCVr1zWGyMQuKzcs

## ビルド

```sh
npm ci                     # three@0.170.0 と lil-gui@0.20.0（オフライン版にだけ必要）
python3 tools/build.py     # dist/index.html と dist/arbora-offline.html を作る
npm run serve              # http://localhost:8766/ で dist を開く
```

- `src/index.html`・`src/style.css`・`src/js/*.js`（ファイル名の順）をつなげて `dist/index.html` を作ります。JS は1つの `<script type="module">` になり、ファイル同士は同じスコープを共有します。
- オフライン版は、three.js・lil-gui・HDRI・葉テクスチャをすべて1つの通常の `<script>` に埋め込んだ単体 HTML です（Teams などの埋め込み表示でも動くよう、importmap や data URL のモジュールは使いません）。

構成・仕様・守ること・公開のしかたは [HANDOFF.md](HANDOFF.md) にまとめています。

## 素材

- HDRI：Poly Haven（CC0）
- 葉の写真：ambientCG「LeafSet024」（CC0）
