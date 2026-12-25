# 開発用 AI 品質検証 API (v2)

Arbora の生成・材質・レンダリング・木部メッシュ検査を同じ入口から呼び出すための開発専用ツール。
AI が個体の比較を繰り返すたびに専用の JavaScript や撮影コードを書き直す必要を減らす。
**通常版・配布用オフライン版には API を含めない。** 生成アルゴリズムや素材、既存 UI の変更はない。

## 短いコマンドで使う（普段の作業）

`tools/tree.cjs` は、木の生成・計測・撮影・前の版との比較を1行で行い、短い結果だけを表示する。
検証用ページは、ソースが変わっていれば自動で作り直す。`npm ci` と、下の「実行」にある Playwright が必要
（ブラウザは付属の Chromium、なければ Edge。`ARBORA_QA_BROWSER` で選べる）。

```sh
node tools/tree.cjs                                    # 使い方の一覧
node tools/tree.cjs info                               # 変えられる値と範囲、手の編集の項目
node tools/tree.cjs measure サクラ --standard           # 標準の40条件。目安を超えた木と合計だけを表示
node tools/tree.cjs measure サクラ,マツ --ages 50,80 --set trunkThick=1.6,knobby=4 --set trunkThick=0.6
node tools/tree.cjs shot all --views full,root         # 4樹種の全身と根元を1枚に並べる
node tools/tree.cjs diff サクラ --seeds 7784,17 --ages 80   # origin/main と、数値と同じ視点の画像を比べる
node tools/tree.cjs pick ケヤキ --views root --at .5,.6  # 画像のその位置の部位と番号
node tools/tree.cjs save サクラ --set trunkBend=1.5     # アプリで開ける樹形データを書き出す
node tools/tree.cjs measure --edits 樹形データ.json      # 手で編集した木を読み込んで測る
```

- 画面に出ない詳しい値は `dist/tree/<命令>/report.json` に残る。同時に別の条件で使うときは `--out` を分ける。
- `--set` の名前と範囲、`--edits` の形は、保存データ（`src/js/011-edit-state.js`）と同じ。
  編集は `{"trunk":{…}}` のように、必要な項目だけでもよい。検証もアプリの「開く」と同じ処理で行う。
- `diff` は比べる版を `dist/qa-ref/` に作って使い回す。QA の目印に合わない古い版は比べられない。
- 計測の「浮き」「幹の太り」「根の上がり」は、見る木を絞るための目安で、合否ではない。

| 表示 | 意味 |
|---|---|
| 浮き | 木の本体から約5〜10cm以上離れ、差し渡しが15cmを超える木部の数と、最大の大きさ |
| 幹の太り | 幹に直角な断面の等価半径で、下の細い所に対する上の太い所の倍率（高さ0.6m以上。前後40cmの最小で比べ、付け根のふくらみを除く）。1.15を超えると表示する。裾が広い木や低く分かれる木では、自然でも大きくなることがある |
| 根の上がり | 幹から外へ行くほど、地面からの根の高さが増えた量。12cmを超えると表示する |
| 胸高径 | 幹に沿って1.3mの断面の等価直径 |

### 枝と樹冠の形を編集する

`parts` で番号と位置を調べ、変える値だけを書く。残りは「変えない」値で補い、シードも作る木に合わせる。

```sh
node tools/tree.cjs parts サクラ          # 枝と樹冠の形の番号、位置（m）、大きさ
node tools/tree.cjs shot サクラ --edits 編集.json --views full,wood
```

```json
{"limbs":[{"id":13,"length":0.75,"thick":1.2},{"id":219,"seat":{"id":13,"at":0.4},"turn":30}],
 "adds":[{"on":{"id":0,"at":0.5},"size":0.5,"pick":0}],
 "crown":[{"swell":[1,1.2,1.2,1,0.9],"rise":[0,0,0,0,0,0,0.1],"leaf":0.8}],
 "cuts":{"saw":false,"list":[{"id":219,"keep":0.4,"years":4},{"at":[1.2,4.5,-0.3]}]}}
```

- 枝の `id` が 0 なら幹（地面から分かれ目まで）。`bend` は、付け根から先まで等間隔に置いた点のずれ（枝の長さに対する比）の並び。点の位置も決めるときは `points` に `{"at":割合,"move":[x,y,z],"thick":1,"sharp":0}` を並べる（最後の `at` は 1）。`thick` はその点での太さの倍率、`sharp` は角ばり（0〜1）。`seat` は付け根を移す所で、付ける枝の番号（幹は 0）と付け根からの割合。`turn` は付け根の向き（度）。`length` は長さ、`thick` は太さの倍率、`foot` は付け根（幹では根元）の太さの倍率。`leaf` は花・葉の量の倍率（0〜2）、`twig` は残す小枝の割合（0〜1）で、どちらもその先の枝にも効く。
- `adds` は足す枝。`on` は付ける所（`seat` と同じ書き方）、`size` は付ける所の太さに対する枝の太さ、`pick` は候補の何番目を使うか（0 が最初）。足した枝も `parts` に出て、番号で曲げられる。
- 幹の点ごとの形は `trunk` の `profile` に、`[太さの増減%, ねじれ°, 角ばり%]` を点の数だけ並べる（根元は 0）。
- `cuts` は枝を切る所。`id` と `keep`（残す長さの割合）か、位置 `at`（`pick` の `position`。枝を曲げる前の木での位置）で書く。`saw` は切り口で、false は自然に折れた口、true は平らな口。`years` は切ってからの年数（0〜10、省くと 0）で、ケヤキとサクラは切った所から新しい枝が伸びる。
- 樹冠の `key` は省くと 0（本体）。`swell` は半径の倍率で、1つの値、下からの5段、5段×8方位のどれでも書ける。`rise` は下端・5段・上端の高さのずれ（形の高さに対する比）、`leaf` は葉・花の量。
- 値の範囲は `src/js/011-edit-state.js` と `042-shape-edit.js`。

### 木部の頂点を編集する

手の編集 `sculpt` は、できあがった木部の面を動かす。根元、分かれ目、幹の表面を直すときに使い、枝ぶりや根の本数は骨格の編集で先に決める。
操作の配列だけを書けば、作る木のシードと樹齢を補う。座標と長さは m、根元が原点、Y が上。`pick` の `position` をそのまま `at` に使える。

```json
{"sculpt":[
  {"op":"grab","at":[0.3,0.8,0.3],"radius":0.5,"move":[0.15,0,0.15]},
  {"op":"inflate","at":[0.6,2,0],"radius":0.4,"amount":0.08},
  {"op":"smooth","at":[0,0.4,0.5],"radius":0.6,"amount":0.8}
]}
```

`grab` は引く、`inflate` は面の向きへ膨らませる（負ならへこませる）、`smooth` は周りとならす（0〜1）。書いた順に掛かる。

```sh
node tools/tree.cjs shot サクラ --edits 編集.json --views root,clay
node tools/tree.cjs fit サクラ --target 目標.glb --top 1.5 --reach 1.25            # 目標の面へ寄せる編集を作る
node tools/tree.cjs fit サクラ --target 目標.glb --amount 0.5 --cells .4,.2        # 大きな形だけを半分寄せる
```

`fit` は、編集した木の樹形データと、前後を並べた画像を書き出す。目標は、頂点と法線を持つ圧縮なしの `.glb`（根元が原点、Y が上、m）。

- **目標は参考**。差が小さいほど自然とは限らない。全身と近景を見て、不自然になるなら `--amount` を下げるか、使わない。
- 編集は1本の木だけに効く。生成の品質は、分かった形の違いを樹種のルールへ直し、複数のシードと樹齢で確かめて上げる。
- 頂点の数とつながりは変わらない。根の本数や向きが目標と違うと、根の先が切れたように見えたり、樹皮が伸びたりする。小枝・葉・風の骨は動かないので、枝先や幹の上部を大きく動かさない。

ブラウザ内の API では `arboraQA.measure()`、`arboraQA.describe()`、`arboraQA.save()` と、`generate` の `edits` が対応する。
以下は、固定したケースを JSON で定義し、詳しい記録を残すときの手順。

## 実行

Node.js 18 以上、Python 3、デスクトップ版 Edge（または Chrome）を使用する。
QA のみ Playwright（または Playwright Core）が必要。通常ビルド依存には追加しない。

```sh
npm ci
npm install --no-save --package-lock=false playwright-core@1.56.1
python3 tools/build-qa.py
node tools/qa-review.cjs tools/qa-review-example.json dist/qa-before
```

Windows では Python が `py -3` の場合は `py -3 -X utf8 tools/build-qa.py`。
Chrome を使う場合は環境変数 `ARBORA_QA_BROWSER=chrome` を指定する（既定は Playwright 付属の Chromium、なければ msedge）。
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
- bare：地面を隠した無地。土の中へ伸びる根まで見る
- wire：根元の無地＋ワイヤー
- 任意の位置は `"pose":{"position":[3,2,5],"target":[0,1,0],"fov":40}` をビューに指定。

params は保存データにある樹形の値（`node tools/tree.cjs info` で一覧）と、hdri, hdriBg, envLight, shadows。風・落花・人型は品質比較のため固定でオフ。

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
アプリで開いている木を外から編集する API ではない。

## v2 で画像の位置から調べる

v1 のケース、ビュー順、固定カメラ、比較用 report.json はそのまま使える。
ブラウザの version は 2、共通レポートの schema は 1。CLI は v1 ページも受け付ける。
追加計測を使うときは先に QA ページを再ビルドする。
次の例では、上記の qa-before に v1 の例とその PNG が残っているものとする。

```sh
python3 tools/build-qa.py
node tools/qa-review.cjs tools/qa-inspect-example.json dist/qa-v2 dist/qa-before/report.json
node tools/check-qa-inspect.cjs dist/qa-v2/report.json dist/qa-before/report.json
```

比較基準なしなら2行目の最後の引数を省略する。3行目は同一の描画環境で
4樹種の例を検証する回帰テスト。視点・PNG バイト列・部位・空振り・主根の数値を確認する。
GPU やブラウザが変わると PNG は変わり得る。基準と出力には別々のディレクトリを使う。

単独の設定ファイル例。CLI の第1引数に指定して実行する。
座標例は #132 の形状に合わせている。樹形が変わったときは新しい基準画像を確認し、同じ部位を指すように pixels を選び直す。

```json
{
  "cases": [{"id":"keyaki-12-50","species":"ケヤキ","seed":12,"age":50}],
  "views": [{"view":"root-wide","angle":0.57,"pixels":[[650,447],[485,514]],"meters":["roots","cost"]}]
}
```

出力は `cases[].views[]` の file、pose、captureId、picks、pickMs、diagnostics。
pixels は PNG 左上が [0,0] の整数座標で1ビュー64点まで。右端は width−1。
縮小表示した画像では原寸座標に戻す。空は hit=false。範囲外・未知の計測名はエラー。
ピクセル数に応じてレイ判定時間が増える。meters、pixels を省けば追加走査を実行しない。
ブラウザでは、上の capture の直後に次のように呼ぶ。

```js
const point = window.arboraQA.inspect(shot.captureId, 650, 447);
const details = window.arboraQA.diagnose(['structure','roots','materials','cost']);
```

- 最新の成功した撮影だけが有効。次の生成・撮影で旧 ID は失効する。
  ID はページ内の連番。別ケース、別年齢、別ビルドで同じ番号の源が同じとは限らない。
- 各点の position（m、Y-up）、面の幾何法線、UV、面積、face、材質スロットは
  カメラから画素中央へのレイと、表示対象の三角形の最前交点から求める。
  輪郭のアンチエイリアス、ワイヤーの線、陰影、法線マップや描画用シェーダーの効果は含まない。
  aboveGroundM は**当たった表面**の相対高。根が浮いた距離は断面下端で調べる。
- 木部は生成時に頂点へ鎖の開始節または根 ID と断面番号を記録。
  3頂点が同じ由来の場合だけ chain / root を返す。owner の正値は開始節+1、
  負値は −根ID−1、0 は不明。row=-1 は補間点。混在面は unknown/mixed とし、近傍 ID を割り当てない。
  order が無い樹種では null。forkDepth は幹から親の継続先を外れた回数。
- 全景の葉・花・針葉は LOD 3 の小枝インスタンス単位。id、配置元の node、cluster、軸、縮尺を返す。
  簡略化で複数の花や葉が一面になり得る。個々の花弁や針の ID は未計測。
  苔・地面・岩はオブジェクトと面まで。指定条件は case、実効値はケースの effectiveParams を参照する。

### 計測値の読み方

| meters | 実測範囲と近似・未計測 |
|---|---|
| structure | 骨格の分岐回数別に半径、総延長、最大折れ角・分岐角と半径比を集計。UV 複製を戻した共有頂点の連結成分数も返す。別の殻が重なって接合する場合がある。交差候補は同一25cmセルの半径2cm以上の節球で一部の近縁節を除外。厳密な三角形交差や浮きの判定には使えない。 |
| roots | 地面の三角形上の高さを補間し、圧縮後に全周が残った根の各断面の頂点で上下端を測定。最高の下端、最後の露出、断面中心の曲がり、相対高の幅、下端が正の連続区間の最長推定長を返す。断面間や穴の空いた接合部は保証しない。全主根と、ほかの露出根のうち最高下端順に20本。個別照会はこの制限なし。岩面の相対高は未計測。 |
| canopy | 全小枝の配置原点の外接箱、箱内密度、軸の傾きと縮尺。投影原点を8px区画に集めた空隙・偏り・重なりは近似。葉の枚数や衝突率ではない。 |
| silhouette | 全景の小枝三角形を原寸の画素中心で両面集計。各走査行の左右端に挟まれた範囲での空隙率、被覆画素内の多重被覆率、重心。幹・地面による遮蔽や深度範囲をまたぐ三角形は除外。補助配列は幅×高さ×4バイト。 |
| materials | 材質別 PBR 設定、画像寸法、反復。木部の面積、表示用タイル幅、相対線密度0.8〜1.25の面積率、面積加重の伸縮比、幹の +V が下を向く面積率、UV 複製数。接合面や木口も含む。色や継ぎ目が自然かは画像で判断する。 |
| cost | 主描画時の renderer.info、木の属性・索引・インスタンス用配列の重複を除いたバイト数、由来の数値配列サイズ、全小枝を各 LOD で描く場合の三角形数。ピークメモリや GPU 時間は未計測。書き出し前の非有限値・不正索引・極小面の確認まで。実際の LOD 遷移、FBX 出力・再読込は未実行。 |

無い対象には unavailable、計算不能な比率には null を返す。これらの値や status から美観や樹種らしさを自動判定しない。
計測器を増やす場合は tools/qa-inspect.js の meters に関数を登録する。
生成元の追跡は tools/build-qa.py が QA HTML の本体と Worker にのみ挿入する。
挿入位置の件数が変わればビルドが停止するので、元の生成関数と照合し、同一視点で再検証する。
