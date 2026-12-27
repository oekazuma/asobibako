# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 概要

iPad 1 台をテーブルに置き、画面の上下から 2 人が同時に操作して遊ぶ対戦ゲーム集 PWA。画面全体を 1 人で使い、レベルを順にクリアする 1 人用のゲームもある。SvelteKit（Svelte 5 runes、TypeScript）+ adapter-static で、`main` への push で GitHub Pages（`/asobibako/`）へ自動デプロイされる。ランタイム依存は three（雪原サバイバル・わんにゃんハウス・やっぱりカメレオンの 3D 表示と、アニマルサバイバーのガチャの 3D の演出が使い、そのゲームや演出を開くときに読み込む）と onnxruntime-web（ぬりえの「AI で せんを かく」が Web Worker の中で使い、押したときに読み込む）と jsqr・uqr（端末どうしを QR でつなぐ手順で、`src/lib/net/camera.ts` が QR を読み取り、`src/lib/net/Qr.svelte` が QR を描く）で、効果音は Web Audio のオシレータ合成、アプリのアイコンは `scripts/make-icon.ts` がロゴ（`Logo.svelte`）を端末の Chrome で撮って作る。

## コマンド

```bash
pnpm dev                      # http://localhost:5173/asobibako/
pnpm test:run                 # vitest 一括実行（node の unit と happy-dom の dom の 2 project）。pnpm test で watch
pnpm lint                     # prettier --check と eslint と markuplint（CI と同じ）
pnpm check                    # svelte-check と tsconfig.scripts.json の型チェック
pnpm vitals                   # svelte-vitals の全体スキャン。編集後は `pnpm vitals --diff`
pnpm verify                   # lint / check / test:run / vitals / build をまとめて実行（CI と同じ判定）
pnpm format                   # prettier --write
pnpm build && pnpm preview    # 静的ビルドと確認（Service Worker は build でのみ有効）
pnpm icon                     # static/icon-180/192/512.png と README のロゴ（.github/logo.png）を再生成
pnpm thumbs [id...]           # static/thumbs/<id>.webp を実際のゲーム画面から撮り直す（端末の Chrome）
pnpm spots [--body normal|petit]  # やっぱりカメレオンの隠れる CPU の候補の目立ちを、指した体型（既定は normal）の表だけ測り直して cpu/spot-seen.ts に書く（端末の Chrome）
```

## 構成

`/` はゲーム一覧、`/games/[id]` は動的ルート 1 つで全ゲームを受ける（`+page.ts` の `entries` が `src/lib/games.ts` の `games` から全ゲームをプリレンダーする）。ゲーム 1 本は `src/lib/games/<id>/` に閉じ、対戦本体・`Howto.svelte`（タイトル画面の遊び方）・`meta.ts`（一覧用の情報と `load()`）を持つ。本体は `load()` の動的 import で遊ぶときに読み込み、一覧画面には載せない。追加は `games` 配列に 1 行足すだけで、既存のゲームには触らない。一覧は「ひとりで」「ふたりで」のタブと画像のタイルで、最後に選んだタブと最近開いたゲーム（3 本まで、`/games/[id]` を開いたときに入れる）は `src/lib/recent.ts` が localStorage に覚える。localStorage の保存名はすべて `asobibako:` で始め、改名前の `table-duel:` の記録は `src/hooks.client.ts` の `init` で `src/lib/storage-migrate.ts` が起動のたびに残りを移す（新しい名前がすでにあれば上書きしない）。アプリについて（`/about`）のバックアップは、`src/lib/backup.ts` が `asobibako:` で始まるキーを 1 つの JSON に書き出し、読み込むときは保護者ゲート（`src/lib/gate.svelte.ts` の掛け算、間違いは 1 日 3 回まで）を通してから全部置き換える。端末ごとの控え（`asobibako:last-error` と `asobibako:gate`）と前の版の画質の設定（`asobibako:graphics`）は書き出さず、読み込みではそのキーを読み飛ばす（他のキーは読み込む。除くキーを増やしても、前に書き出したファイルや控えは読める）。iOS のホーム画面アプリは固まって終わらされたあとに localStorage がまるごと空になることがある（固まったアプリを終わらせたら、全部のゲームの記録が消えたことがある）。そこで `src/lib/mirror.ts` がバックアップと同じ JSON を IndexedDB（`asobibako-mirror`、localStorage とは別のファイル）へ写し、`hooks.client.ts` の `init` が、記録が 1 つもなく控えがあれば全部戻す（控えが開けなくても 1.5 秒で見切って起動する。見切ったあと遅れて控えが読めたら、控えから戻してページを読み直す）。最近開いたゲーム・タブ・ミュート・らくがきパレードの絵柄・やっぱりカメレオンの CPU の設定と体型だけの状態は「記録あり」に数えない。控えを読み終える前と、読み切れなかった起動の直後（`asobibako:restore-pending`、次の起動でも記録の有無にかかわらず控えから戻す）は上書きせず、それ以外は画面が隠れるとき・ページを移るとき・見えているあいだ 30 秒ごとに取る。`init` は `navigator.storage.persist()` も頼む。書き出した日を `asobibako:backup-at` に覚え、アプリについてで見せる。

タイトル（両者の長押しでスタート）・結果・再戦・一覧へ戻る・ミュートは `src/lib/components/GameShell.svelte` が全ゲーム共通で持ち、ゲームは `onfinish(1 | 2)` を呼ぶだけでよい。1 人用（`meta.players` が 1）は `SoloShell.svelte` が受け、ゲームは `level` を受け取って `onfinish(true | false)` を呼ぶ。レベルはゲームごとに localStorage へ保存し、タイトルの「レベル N」を押すと、たどり着いた面までを四角の一覧（`LevelSelect.svelte`）から選んで始められる。`meta.levels` が 1 ならタイトルにレベル選びを出さないので、`onfinish` を呼ばないクリアのない自由あそびにもできる（らくがきパレード）。難しさの順に並ばないゲームは `meta.levelName` で面を「レベル」以外の名前で呼ぶ（ひらめきナゾは「ナゾ」）。正解の説明などを自分で見せるゲームは `meta.ownResult` で共通の結果画面を飛ばし、クリアなら次の面、しっぱいなら同じ面をすぐ始める（最後の面をクリアしたときだけ結果画面を出す）。`meta.ownMenu` のゲームでは、遊んでいるあいだシェルが隅の ✕ と ↻ を出さず、ゲームが自分の一時停止とタイトルへ戻る口（`onquit`）を持つ（長い 1 回を押し間違いで失わないため）。`meta.anyOrder` のゲームはどの面でも選べ、遊んでいるあいだ「とばす」で次の解いていない面へ進める。解いた面は `asobibako:solved:<id>` に番号の集合で覚える。決着後の合成 click 対策（`settling`）は両方のシェルが `src/lib/settle.svelte.ts` を使う。プレイヤー番号の型は `src/lib/player.ts`（1 が手前、2 が向かい）で、特定のゲームには依存しない。ルールは DOM に依存しない純粋なモジュール（hockey なら `engine.ts` の `step()`）に閉じて vitest で検証し、`.svelte` は描画と Pointer Events の配線だけを持つ。

コンポーネントは 200 行未満に保つ（`architecture/component-size`、抑制コメントは使っていない）。上下 2 分割のレイアウト（`.stage` / `.half` と向かい側の 180 度回転）は画面をまたぐので `src/app.css` の共通クラスに置く。全体に `touch-action: none` をかけているので、スクロールが要る一覧画面は自分をスクロール領域にして `touch-action: pan-y` を許す。

border-rush の盤面は、境界線の移動を `transform` だけで表現し、レイアウトを毎フレーム起こさない。玉の寿命はタイマーを持たず、スポーンの周期で `expire()` が落とす。

盤面の上を指で操作するゲームは、共通の `src/lib/board-input.ts`（指の追跡・盤面座標への変換・リサイズ監視。中で `src/lib/fingers.ts` を使う）と `src/lib/loop.ts`（dt を抑えた `requestAnimationFrame` ループ）に載せる。得点の丸表示は `src/lib/components/Pips.svelte`。

BGM の部品は共通の `src/lib/music/` にある。楽譜を楽器の音で先読みして鳴らす `tune.ts`、楽器の `instruments.ts`、波形の部品と出口の `synth.ts`、1 曲を繰り返し流す `loop.ts` の `Loop`（アニマルサバイバーとやっぱりカメレオンの BGM が使う）があり、ピコピコ音の楽器 `pulse`・`tri`・`kick`・`hat` と 8 ビートの伴奏 `drive` もここにある。

粒・群れ・動物など多数の動くものは DOM ではなく canvas 1 枚に描く（影付きの DOM を大量に動かすと iPad で 10 倍以上遅くなった）。絵文字は使わない（端末で見た目が変わり、チープに見えるため）。アイコンは `src/lib/icons.ts` に SVG パスで定義し、DOM では `src/lib/components/Icon.svelte`、canvas では `src/lib/fx.ts` の `icon()` で描く（パーティクル・浮かぶ文字・画面の揺れ・絵のキャッシュも `fx.ts` にある）。雪原サバイバルは three で描き、人や動物は球・円柱などの組み合わせで作る（`snow-camp/models.ts`）。線分との当たり判定は `src/lib/segments.ts`。

bomb-relay と hockey は物理があるのでループで動かす。ルールと物理はそれぞれの `engine.ts` に閉じ、bomb-relay のはじく速さは `fingers.ts` の `velocity()`、hockey のマレットの速さは `engine.ts` の `updateMallets` が前のフレームの位置から出す。hockey は速いパックと速く振ったマレットがすり抜けないよう、動く量に応じて 1 フレームを細かく分けて当たり判定し、そのあいだのマレット位置は前のフレームから補間する。爆弾の位置・脈・熱はループが DOM に直接書き、Svelte の状態にはメーター・持ち主・爆発のように変化が少ないものだけを載せる。座標は盤面の幅・高さに対する 0..1 で、距離と速さは高さを 1 とした単位に揃えている（縦向き・横向きで手触りを変えないため）。

## ゲームごとの説明

次のゲームは、仕様をそのゲームのフォルダの `CLAUDE.md` に書いてある（そのフォルダのファイルを読むと Claude Code が読み込む）。

- わんにゃんハウス（`pet-house`）は `src/lib/games/pet-house/CLAUDE.md`
- らくがきパレード（`doodle-worm`）は `src/lib/games/doodle-worm/CLAUDE.md`
- ぬりえ（`nurie`、ぬりえの共用部品 `src/lib/coloring/` も）は `src/lib/games/nurie/CLAUDE.md`
- おえかきのもり（`oekaki-mori`、つなぐ部品 `src/lib/net/` の `Handshake` と `Party` も）は `src/lib/games/oekaki-mori/CLAUDE.md`
- ひらめきナゾ（`hirameki`）は `src/lib/games/hirameki/CLAUDE.md`
- アニマルサバイバー（`animal-survivors`）は `src/lib/games/animal-survivors/CLAUDE.md`
- やっぱりカメレオン（`yappari-chameleon`）は `src/lib/games/yappari-chameleon/CLAUDE.md`

## 見た目

明るいパーティーゲームの見た目に揃える。色・影・模様・書体は `src/app.css` の `:root` にまとめてあり、各ゲームはそれを使う（地は `--bg`、1P は青 `--p1`、2P は赤 `--p2`、陣地は淡い `--zone-1` / `--zone-2` に水玉 `--dots` を重ねる）。ゲームの中の部品は白いふちと下に厚みのある影を持ち（`--lift`）、押すと沈む。太い文字は `.sticker`。一覧・タイトル・結果・隅のボタン・吹き出し・エラーの共通の画面は、ロゴ（`Logo.svelte`）に合わせたゆるかわで、こげ茶の細い線 `--line`・パステル（`--pastel-p1` / `--pastel-p2` / `--pastel-gold`）・薄い影 `--soft-shadow`・紙の地 `--paper` と `--paper-dots` を使う。ボタンは `.pill`（`.p1` / `.p2` / `.gold`）、隅の丸いボタンは `.round`、見出しと勝敗の文字は `.yuru`（塗りは `--fill`）。ゲームの中で使うトークンと `.sticker` は共通の画面のために変えない。書体は端末のヒラギノ丸ゴを使い、外部フォントは読み込まない（CSP とオフラインのため）。出てくる動きには `--spring` のばねを使い、`prefers-reduced-motion` では止める。一覧のカードの絵は `pnpm thumbs` で実際の画面から撮った `static/thumbs/<id>.webp`（台本は `scripts/thumbs/scenes.ts`）で、1 人用のタイトル画面の額にも同じ画像を使う。

## 横向き

横向きのタッチ端末では、ゲーム画面の外枠（`.stage`）だけを CSS で時計回りに 90 度回し、盤面を縦長に保つ（`app.css` の `@media (orientation: landscape) and (pointer: coarse)`）。各ゲームは縦長の盤面だけを前提にしてよい。指の座標は `BoardInput` が `.stage` を回す条件と同じメディアクエリ（`TURNED_QUERY`）で回っているかを知って直し（iPad を回しても盤面の大きさは変わらないことがあるので、向きが変わるたびにも測り直す）、描画の位置は盤面そのものの大きさ（`offsetWidth` / `offsetHeight`）で書く。盤面の中の大きさは画面基準の `dvh` ではなく、盤面の高さに対する `%` か、`.stage` を基準にしたコンテナ単位（`cqh` / `cqw`）で指定する（回すと `dvh` は盤面の幅を指してしまうため）。大きな見出しは `min(…cqh, …cqw)` で幅にも合わせ、iPhone のような細長い画面でも折り返さないようにする。

端の安全域は `env(safe-area-inset-*)` を直接書かず、`app.css` の `--safe-top` / `--safe-right` / `--safe-bottom` / `--safe-left` で読む。回した `.stage` の中ではこれが枠から見た上下左右に入れ替わり、180 度回した `.half.p2` は自分の余白を入れ替えて持つ（2 人の境目の辺は画面の端に接しないので安全域を足さない）。iPhone Duo のように左右の安全域が違う画面があるので、左右も 1 辺ずつ `max(16px, var(--safe-left))` のように取る。ホーム画面のアプリはステータスバーを `black-translucent` にして画面をその下まで描くので、上端に置く部品も `--safe-top` の下に出す（canvas に描く HUD は、アニマルサバイバーの `.as-probe` のように DOM で測って渡す）。

外枠のクラスを `.board` にすると各ゲームの盤面（`.board`）にも効いて高さが潰れるので、共通のクラスはゲームで使わない名前にする。

## 更新

新版の検知は SvelteKit の `version.pollInterval`（5 分）と、画面が前面に戻ったときの `updated.check()`（`+layout.svelte`、1 分に 1 回まで）で行う。ホーム画面のアプリはページ遷移が少なくポーリングも止まりがちなため。一覧の右上の「？」（`.round`）は `/about`（アプリについて）へのリンクで、新版があるとき（`updated.current`）は赤い点を付ける。`/about` は更新（`AppUpdate.svelte`）・アプリの状態・データの扱い・自動バックアップ（`MirrorRestore.svelte`。`mirror.ts` の `peek()` で控えの日付と本数を見せ、保護者ゲートを通して控えで全部を置き換える）・バックアップ（`Backup.svelte`）のカードを縦に並べる。`AppUpdate.svelte` は新版があるときだけ「最新版に更新」を出し、`src/lib/pwa.ts` の `updateApp()` が新しい Service Worker の取り込みを待ってから読み直す（30 秒で見切る）。アプリの状態（ホーム画面からの起動・Service Worker・`asobibako-` のキャッシュ）は同じファイルの `pwaStatus()` が mount 後に読む。

## 入力

2 人が同時に触るので、入力は必ず `pointerdown` と `pointerId` で扱う。長押しは `setPointerCapture`（合成イベントでは失敗しうるので try/catch）。`touch-action: none` と `user-select: none` を全体にかけ、iOS の長押しメニュー・選択・ダブルタップズームを封じる。iPad の Safari は離した指の `pointerup` を届けないことがあるので、`BoardInput`・`Settle`・`GameShell` のパッドは、ほかに触れている指の無いタッチ（`pointerType` が `touch` で `isPrimary`）が来たら、残っている指を離れたものとして忘れる（`BoardInput` は各ゲームの `up` へ `pointercancel` として渡し、ペンの指は忘れない）。

決着した指を離した位置に結果画面のボタンが現れると、iOS Safari はそこへ合成 `click` を飛ばす。`preventDefault()` では止まらず、リンクは SvelteKit のルーターが先に拾う。そこで決着後は、画面上の指がすべて離れてから 350ms（取りこぼしに備えて最長 3 秒）経つまで、結果画面と端のボタンを `pointer-events: none` にして当たり判定ごと消す（`GameShell.svelte` の `settling`）。爆弾を握ったまま勝つゲームもあるので、決着の時刻からではなく指が離れた時刻から数える。

効果音（`tone`・`sweep`・`noise`）は 1 つの出口（GainNode）を通り、ミュートでその音量を 0 にするので、先の時刻に予約した音も止まる。机に置いて遊ぶため Wake Lock で画面を保つ。`AudioContext` は iOS では操作イベント内で `resume()` しないと無音のままなので、最初のタッチで `wake()` を呼ぶ。

## 規約

`src/` のファイルは、`package.json` の `imports` に定義した `#asobibako/`（`src/` を指す）で参照し、`#asobibako/lib/fx.ts` のように拡張子まで書く（`.svelte.ts` も省かない）。`$lib` は使わない（ESLint が落とす。`import()` と `vi.mock()` の文字列は見ないので、自分で気をつける）。近くのファイルは拡張子なしの相対パスでよい。

svelte-vitals は `svelte-vitals.config.ts` の方針（個人用・noindex なので共有向け SEO 規則はオフ、`src/lib/*` は kebab-case、全ページに `<main>`、`failOn: 'warning'`）で動く。markuplint は `pnpm lint` の中で `src/**/*.svelte` と `src/app.html` を検査する（警告も失敗扱い）。外している規則とその理由は `.markuplintrc.jsonc` のコメントにある。

使わせてもらったものとライセンスは `/about` の「つかわせて もらったもの」と `static/licenses.txt` に書く。依存やモデルを足したら両方に足す。依存は `pnpm-workspace.yaml` の catalog で一元管理し（`minimumReleaseAge` あり）、Renovate が minor/patch を自動マージする。CI（`.github/workflows/ci.yml`）は PR では lint（+ svelte-vitals 全体スキャン）/ check / test / build を並列に、`main` への push では build を除く 3 つを回す（ビルドと配信は `deploy.yml` で、ビルドの前に `pnpm check` と `pnpm test:run` を通す）。

GitHub Pages のサブパス配下で動かすため、アセットは `$app/paths` 経由か `%sveltekit.assets%` で参照する。CSP はヘッダを出せないぶん `vite.config.ts` の `csp`（`mode: 'hash'`）が `<meta http-equiv>` で配る。Service Worker は `build` / `files` / `prerendered` をまとめてキャッシュする（GitHub Pages が配信しないファイルを `files` に入れると `addAll` ごと失敗してインストールされない）。
