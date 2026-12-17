# Arbora

[開発計画・進捗・再開手順](ROADMAP.md)

ブラウザで動く樹木ジェネレーター（試作）。芽が毎年光を求めて伸び、日陰の枝は枯れ落ちる成長シミュレーションで樹形を作り、three.js で描画します。

## 木の保存と再開

「手描き」から「現在の木を保存（JSON）」で1本分の設定と手描きを保存し、「木を読み込む（JSON）」で再開できます。読み込みは対象樹種の手描きを置き換えます。風や照明、カメラは保存対象外です。

シード変更・再生成・樹齢変更でも幹のパスと樹冠の輪郭を保持します。樹種を切り替えると育成と造形の数値は従来どおり樹種の初期値に戻ります。手描きは樹種ごとにページを閉じるまで残ります。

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

### 共有用ダウンロードページ

初回は `npm ci` を実行します。以降は `npm run build` で `dist/share/` に配布ページ一式を生成します。AIやAPIキーは不要です。既存の `src/share/` を使い回し、ダウンロードと全文コピーは同じ `arbora-offline.html` を参照します。公開時はこの3ファイルを既存サイトの `dist/` に反映してデプロイします。ビルドだけでは公開されません。
