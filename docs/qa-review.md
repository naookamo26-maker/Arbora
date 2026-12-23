# 開発用 AI 品質検証 API (v1)

Arbora の生成・材質・レンダリング・木部メッシュ検査を同じ入口から呼び出すための開発専用ツール。
AI が個体の比較を繰り返すたびに専用の JavaScript や撮影コードを書き直す必要を減らす。
**通常版・配布用オフライン版には API を含めない。** 生成アルゴリズムや素材、既存 UI の変更はない。

## 実行

Node.js 18 以上、Python 3、デスクトップ版 Edge（または Chrome）を使用する。
QA のみ Playwright Core が必要。通常ビルド依存には追加しない。

```sh
npm ci
npm install --no-save --package-lock=false playwright-core@1.56.1
python3 tools/build-qa.py
node tools/qa-review.cjs tools/qa-review-example.json dist/qa-before
```

Windows では Python が `py -3` の場合は `py -3 -X utf8 tools/build-qa.py`。
Chrome を使う場合は環境変数 `ARBORA_QA_BROWSER=chrome` を指定する（既定は msedge）。
QA ページは既存のビルド処理から dist/arbora-qa.html に別途作り、外部通信は CLI で遮断する。
通常版のビルドや保存データ、API キーには影響しない。

## 前後比較

変更前の report.json を保持し、変更後に同じケース定義で再ビルド・実行する。

```sh
python3 tools/build-qa.py
node tools/qa-review.cjs tools/qa-review-example.json dist/qa-after dist/qa-before/report.json
```

前回の ID、樹種、シード、樹齢、指定パラメータ、ビューが一致することを検査し、前回のカメラ座標・画角・解像度を再利用する。
光・樹形の有効パラメータは report.json の effectiveParams に残り、変更されたキーは parameterDiff に記録する。
比較対象の意図に応じて、hdri / envLight / hdriBg / shadows 等を明示して固定する。
delta は樹高・幅・幹径・頂点ではなく節点数・小枝数・木部と苔の三角形数の差。
元の樹形の自動フレーミングは比較時に使わない（形が変わってもカメラが移動しない）。

### ケースとビュー

tools/qa-review-example.json をコピーし、cases を変更する。views は個体ごとに上書き可能。
数値だけを一括で取得する場合は `"views": []`。後から対象個体だけ撮影できる。
角度はラジアン、座標は m (Y-up)、画像サイズは 256〜2048 px。

- full：全体・葉/花あり（生成時に有効の場合）
- wood：全体・葉/花なし
- root：根元の接写、樹皮と苔あり
- root-wide：地表に出ている根を広く収める
- clay / clay-wide：根元の無地（苔を除き、樹皮 Normal/AO 等も外す）
- wire：根元の無地＋ワイヤー
- 任意の位置は `"pose":{"position":[3,2,5],"target":[0,1,0],"fov":40}` をビューに指定。

params は公開した小さな許可リストのみ。breakage, veteran, blossom, roots, leaves, mossEnabled,
groundRelief, rootExpose, rootThick, mossHeight, mossDensity, trunkForm, pruneYear, hdri, hdriBg,
envLight, shadows。風・落花・人型は品質比較のため固定でオフ。

### 結果

個体別PNGと report.json（バージョン・ビルドの Git コミット/dirty 状態・HTML SHA256、
有効な設定、生成時間、GPU 情報、Worker 状態、三角形数、非有限値・不正インデックス、
極小面と符号付き UV 面積の生の件数、面積分布、主根の数値、素材・通信状況）。
画像を直接モデルのコンテキストへ渡すのは必要な個体だけにする。

- status=ok は実行成功・通信なし・致命的な数値不正なしを示す。造形上の合格判定ではない。
- 極小面・UV 面積の生の件数は、既存の接合や苔用 UV の用途も含む比較指標。合否閾値にはしない。
  正式な木部密度・UV 検査は引き続き npm run check:quality を使用する。
- 主根は地表からの中心線相対高、半径、中心＋半径による上面近似、末端1/4の上昇量、
  外側の露出推定・再露出回数・上向き角を返す。これは**主根の骨格の近似**であり、
  側根・メッシュの干渉や空洞・見た目の品質は自動判定しない。岩モードでは相対高を返さない。
- ケース単位の失敗は記録して残りを続行する。いずれかの失敗で終了コード 1。
- MCP は未実装。今はローカルのバッチとブラウザ内 API が共通入口。必要になれば同じ契約を薄く包む。

## 外部 AI 用の呼び出し

専用ページにのみ `window.arboraQA` がある。操作は1件ずつ await する。

```js
await window.arboraQA.generate({species:'ケヤキ',seed:12,age:50});
const report = window.arboraQA.report();
const shot = await window.arboraQA.capture({view:'root-wide',angle:0.57});
```

capture は PNG の data URL と実際のカメラ姿勢を返す。CLI は PNG をファイルに保存する。
UI の履歴・自動保存・最初の自動生成は QA ページで起動しない。開発者用の一時ページであって、
既存編集中の木の編集APIではない。
