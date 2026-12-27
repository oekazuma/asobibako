# わんにゃんハウス

わんにゃんハウス（`pet-house`）は子犬 8 種・子猫 7 種と触れ合う自由あそび（`levels: 1`）で、three で描く。
ステータス・コイン・おみせ・芸・保存は `engine.ts`、ペットの行動とおもちゃの物理は `behavior.ts` が DOM も three も使わずに持ち、`session.svelte.ts` が両者と 3D（`world3d.ts`）・画面をつなぐ。
Session 本体は画面から見える状態・ボタンと指の口・場面の出入りだけを持ち、投げるおもちゃとねこじゃらし（`toys.ts`）・なでるとブラシ（`rubbing.ts`）・芸のボタンとほめる（`training.ts`）・ペットの出来事の演出と公園のプレゼント（`reactions.ts`）・お皿（`bowls.ts`）・スタンプを押す列（`stamp-queue.ts`）・遊びのモードの出入り（`modes.ts`）は部品に分けてある。
部品は Session の中身を `core.ts` の `Core`（actors・view・world・fx・say など、場面が変わっても今のものを返す口）で受け取る。
部屋と公園の範囲・お皿・ベッド・カメラは `layout.ts` の 1 か所で、行動と 3D が同じ数字を使う。
コンテスト・おふろ・リードのおさんぽ・ふれあいひろば（ペットを選ぶ 3D の広場）・しつけのリズムあそびは「遊びのモード」として `activity.ts` の口に挿し、それぞれ自分の場面（`scene-*.ts`）と HUD を持つ（挿し方は `activity.ts` の先頭のコメント）。
ふれあいひろばは全種類を一度に組み立てると重いので、飼っていない種類から犬と猫を 4 匹ずつ出し、「ほかの子たち」で入れ替える（`plaza.svelte.ts` の `roster`）。
場面の組み立ては数百 ms 止まるので、Session は「いどうちゅう…」を 1 度描かせてから組み立てる（`moving`）。
組み立てたあとは `compileAsync` でシェーダーの準備が済むまで描かずに待つ（最長 1.5 秒）。
初めて使う種類のペットは組み立てに数百 ms かかるので、world3d は 1 回の呼び出しで 40ms までは続けて作り、超えたら残りを次のフレームへ回す（`pending` に残りの数）。
Session とひろばは全員そろうまで覆いを外さない。
部屋の模様替えは `decor.ts`（テーマと部位・値段・持ちもの）と `scene-room.ts` / `room-furniture.ts` / `room-textures.ts` で、部位ごとに作り直す。
アクセサリーは `accessories.ts` がペットごとに首や頭の形を測って合わせ、体と同じ骨で曲げる。
ねこじゃらしのひもと羽根の揺れは `wand.ts` の質点ばね。
BGM は `bgm.ts` の `Bgm`（曲は `songs.ts`）が場面ごとのループを毎フレームの `tick()` で先の拍まで予約し、共通の `src/lib/music/` の `tune.ts`（`playStep`）と `synth.ts`（出口の `bgmOut`）で鳴らし、鳴き声は `cries.ts` がフォルマントで種類ごとに合成する。
どちらも `#asobibako/lib/audio.svelte.ts` の `bus()`（wake 前・ミュート中は無い）から出す。
ソファとベッドは `layout.ts` の `roomPerches()` が返す「乗る場所」で、ペットは高さ（`Actor.y`）を持って飛び乗る。
なでた場所（頭・あご・おなか・しっぽなど）は `world3d.ts` の `pickPart` が骨を覆う丸で決め、場所ごとの好き嫌いと反応は `petting.ts` の表にある。
しつけの「おしえる」はリズムあそび（`rhythm-play.svelte.ts`）で、曲に合わせて流れてくるノーツを芸ごとの指の動き（タップ・スワイプ・ぐるっと・長押し）で叩き、1 曲の成績で覚えた回数が進む。
譜面・判定・成績は `rhythm.ts`、曲の時計は `#asobibako/lib/music/clock.ts` の `SongClock`、レーンの絵は `rhythm-draw.ts` で、曲は `#asobibako/lib/music/tune.ts` の `Tune` が同じ時計に合わせて鳴らす。
時計は音が鳴っていれば AudioContext の時刻から出力の遅れを引いたもの、ミュート中は performance の時刻で進め、切り替わっても飛ばない。
このモードは `smooth` で描く回数を 60 に保つ。
スタンプ帳の条件とごほうびは `stamps.ts`（数える値は Save の `counters`）。
組み立てたペットの形は重いので、版ごとに IndexedDB（`asobibako-pet-house`）へ控える。
タイトルのあいだに読むのは飼っている種類だけで、ほかの種類は、ひろばとおさんぽが `prepare()` で、いどうちゅうのあいだに読む（最長 1.5 秒）。
ペットのモデル（`models.ts`）は種類ごとの寸法の表（`looks.ts`）と action ごとの目標のかっこう（`pose.ts`）から、なめらかな 1 枚の体（`#asobibako/lib/sculpt.ts`。形の控えの版にも含める）を骨で曲げ、体の面に色と短い毛並みを描く（`fur.ts`）。
足の短い種類（コーギー・ダックス・マンチカン）は `looks.ts` の `lower()` が胴の下の足だけを縦に縮め、`models.ts` の `shorten()` がかっこうの腰の下げ方を浅くし、おすわりでは胸から上を起こして床に沈まないようにする。
3D の画面の細かさと影の大きさは、遊ぶ端末（iPad Air）に合わせた値に `world3d.ts` が固定する。
保存は `asobibako:pet-house`（写真は `asobibako:pet-house:photos`）で、読めない保存は新しく始める前に `asobibako:pet-house:broken` へ 1 つだけ写して（すでに写しがあれば残す。書き出しと控えにも入る）、閉じていたあいだの減りは開いたときと前面に戻ったときだけ `catchUp()` でまとめて入れ、下限より下げない。
ペットは来た日（`since`）を持ち、札に「うちに きて N にちめ」を出す。
来た日の無い古い保存は、読み込んだ日を来た日にする。
アルバムの大きな写真は「ほぞん」で共有シートから写真アプリへ入れられる。
`save` は深い `$state` なので、ゆっくり変わるステータスはループの中で 0.25 秒ごとにまとめて進める。
時間帯と天気は `daytime.ts`（端末の時計と日付から決まる）が光・空・窓の外を決め、雨・雪・星は `sky3d.ts` が描く。
ペット同士の交流（あいさつ・じゃれ合い・毛づくろい・くっつき寝）と体の押しのけは `social.ts` が種類ごとの体の形で決める。
