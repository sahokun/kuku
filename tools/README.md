# 検証ツール

アプリの実行にこれらのツールは不要です。自動テストの実行方法はリポジトリ直下の AGENTS.md を参照してください。

## 学習の流れの模擬

`simulate-roadmap.cjs` は、ホームのおすすめだけを毎日10分遊ぶ子を、3つの型（すぐ言える・数えて答える・ときどき間違える）で60日分進めます。段のクリア・テストの解放・★3がそろう日と、毎日のラウンドを出します。ブラウザは使いません。

```sh
node tools/simulate-roadmap.cjs
```

おすすめが無くなる日（行き止まり）があると、終了コード1で知らせます。学習の規則やおすすめの順を変えたら実行し、`docs/learning.md` の「1日の流れと日数の見込み」の表を結果に合わせます。答える速さと正誤は単純な型なので、日数は目安です。

## ブラウザ検証

Node.jsからCDPで起動済みChromeへ接続します。対象はこのチェックアウトの `index.html` を直接開いた既存タブです。ブラウザやタブの起動・終了は行いません。タブの検索と接続は、どのスクリプトも `cdp.mjs` の `connectTab` を使い、接続したタブを前面に出します。前面にないタブでは Chrome がタイマーを絞り、待ち時間が進まないためです。ラウンドの開始の画面を自動で閉じる処理は、検証の手順に合わせて各スクリプトの側に置きます。

| スクリプト | 確認する内容 |
| --- | --- |
| `verify-browser.mjs` | 学習の進行、保存、回答時間、画面遷移、音声・演出 |
| `verify-mobile.mjs` | 縦7条件・横1条件の画面配置、初期倍率、結果表示、CPU負荷 |
| `verify-voice.mjs` | 録音の準備範囲、待機、再試行、中断 |
| `verify-diagnostics.mjs` | 診断条件の切り替え、停止の検出、通常データの保護 |

第1引数はCDP接続先です。省略時は `http://127.0.0.1:9223` を使います。以下は接続先を明示する例です。実際に起動しているChromeの接続先へ置き換えてください。

```sh
node tools/verify-browser.mjs http://127.0.0.1:9223
node tools/verify-mobile.mjs http://127.0.0.1:9223
node tools/verify-voice.mjs http://127.0.0.1:9223
node tools/verify-diagnostics.mjs http://127.0.0.1:9223
```

Node 側の待ちの期限は `performance.now()`（単調な時計）で測ります。WSL では `Date.now()` が一時的に20秒ほど先へ跳ぶことがあり、期限を誤って切らせるためです。

第2引数で、対象のタブの URL を渡せます。省略時は、このチェックアウトの `index.html` を `file://` で開いた URL です。Windows の Chrome で WSL のチェックアウトを開くと URL が `file://wsl.localhost/<ディストリビューション>/...` になり、WSL の Node.js が作る URL と一致しないので、そのときは開いているタブの URL を渡します。

```sh
node tools/verify-browser.mjs http://127.0.0.1:9222 file://wsl.localhost/Ubuntu-24.04/home/<ユーザー>/workspace/kuku/index.html
```

### HTTP で配信して確かめる

`serve.py` は、このチェックアウトを `Cache-Control: no-store` 付きで配信します（127.0.0.1 だけ）。`python3 -m http.server` はキャッシュの指示を出さないので、Chrome が前に読んだ JS を使い続け、コードを直したあとの確認が古い JS で動くことがあります。

```sh
python3 tools/serve.py 8791
# Chrome で http://127.0.0.1:8791/index.html を開いてから
node tools/verify-browser.mjs http://127.0.0.1:9222 http://127.0.0.1:8791/index.html
```

保存データ（localStorage）は配信元ごとに分かれ、`file://` で開いたタブどうしは同じ保存データを使います。別の作業で `file://` のタブを使っているときは、ポートを分けた HTTP で確かめると、保存データを取り合いません。

スクリプトは同じタブを操作するため1本ずつ実行します。Windows Chromeへの接続でWindows版Node.jsを使う場合、スクリプトのパスもWindowsからアクセスできる形式で渡してください。

## 画面を撮る

`capture-screens.mjs` は、保存データを差し替えた状態で、指定した画面を画面サイズごとに撮り、最後に保存データを元に戻します。ブラウザ検証と同じく、`index.html` を開いた既存のタブを使います。

| 引数 | 内容 |
| --- | --- |
| 第1引数・第2引数 | CDP の接続先と、対象のタブの URL（ブラウザ検証と同じ） |
| `--setup <file.js>` | ページの中で実行する JavaScript。`KukuStore.state` を書き換えて、見たい状態を作る。ファイルの中身をそのまま評価する（`await` も書ける） |
| `--fresh` | 保存データが無い状態（はじめて遊ぶ子）から始める |
| `--click <selector>` | 画面サイズごとに、撮る前に順にクリックする要素。くり返して指定できる |
| `--sizes <幅x高さ,...>` | 画面サイズ。省略時は `verify-mobile.mjs` と同じ8条件 |
| `--name <名前>` | スクリーンショットのファイル名の先頭 |
| `--fake-clock` | 時計と読み上げを差し替えてから読み込み直す。`--setup` の中で `await __playUntil(() => 条件)` を呼ぶと、条件が満たされるまで（最大3分ぶん）ゲームを進め、満たされたかを返す。`__advance(ミリ秒)` はその分だけ時計を進める（待ちを挟まないので、声の準備などの非同期の処理は進まない）。読み上げは1つ1.4秒で終わる扱い。タブがほかのウィンドウの裏にあっても止まらない |

```sh
cat > /tmp/route-steps.js <<'JS'
const s = KukuStore.state;
s.tutorial = true; s.introduced = [2, 3, 4, 5, 6]; s.ordered = [2, 3, 4, 5]; s.descended = [2, 3, 4]; s.rewards.trail.cleared = [2, 3, 7];
JS
node tools/capture-screens.mjs http://127.0.0.1:9222 <タブの URL> --setup /tmp/route-steps.js --click '[data-open="route"]' --click '[data-route-page="rows"]' --name route-steps
```

ゲームを進めた後の画面は、`--fake-clock` で撮ります。実際の時計で待つと「きく」1回で約1分かかり、タブが裏にあると `document.hidden` でゲームが止まるためです。次の例は、3のだんの「きく」を最後まで聞いた結果の画面を撮ります。

```sh
cat > /tmp/listen-result.js <<'JS'
const s = KukuStore.state;
s.tutorial = true; s.focusDan = 3; s.introduced = [2]; s.ordered = [2]; s.descended = [2]; s.rewards.trail.cleared = [2];
document.getElementById('brand').click();
document.getElementById('auto-start').click();
if (!await __playUntil(() => !document.getElementById('result').hidden)) throw Error('the listen round did not finish');
JS
node tools/capture-screens.mjs http://127.0.0.1:9222 <タブの URL> --fake-clock --setup /tmp/listen-result.js --sizes 375x667,320x480 --name listen-result
```

サイズごとに、スクロールせずに収まれば `FITS`、収まらなければ `SCROLLS` と、スクリーンショットのパスを出します。最後に保存データを戻せたことを確かめて `RESTORED` を出します。途中で失敗しても戻します。`--click` のセレクタと保存データは、コードの文字列に埋め込まず、値として関数に渡します（`cdp.mjs` の `call`）。アプリは離脱するときに今の状態を保存し直すので、戻す前に保存を止めてから書き戻し、読み込み直します。

## 保存データと後始末

検証に応じて学習状態・時計・音声処理を一時的に差し替えます。元の `kuku:learning:v1` を退避し、終了時の `finally` で保存状態を戻してページを再読み込みします。診断の検証では `kuku:diagnostics:learning:v1` も復元します。検証中は同じ配信元の別タブでアプリを操作しないでください。

画面サイズやCPU制限など、各ツールが変更したCDP設定も終了時に戻します。プロセスの強制終了・ブラウザ切断では後始末が完了しない場合があります。

スクリーンショットはWindowsでは `%TEMP%/kuku-check`、その他では `/tmp/kuku-check` に保存します。実際のファイルパスは `SCREENSHOT` 行で出力します。`PASS` は各確認項目の通過を表し、失敗は例外と非ゼロの終了コードで知らせます。Chromeのエミュレーション・CPU制限での結果はiPhone実機の検証結果とは区別してください。

## 音声の生成

`generate-voice.py` の準備・実行方法と音声の利用条件は [音声ファイル](../docs/VOICE.md) を参照してください。
