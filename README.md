# BOSS在庫管理画面

BOSS OMSに登録されている商品のSKUと在庫数を、自動連携で表示・管理するWeb管理画面。
v1は**読み取り専用**（在庫の書き換えはしない）。

## 技術の選び方

- **Node.js（標準ライブラリのみ、外部パッケージなし）**。理由：
  - `npm install` が実質不要で、Render無料枠へのデプロイが一番シンプルになる。
  - BOSS APIの呼び出しはNode標準の `fetch` で足りる。
  - 画面は静的HTML＋少量のJavaScriptで、ビルド工程がいらない。
- 依存パッケージがゼロなので、`package.json` に `dependencies` はない。

## Vercel対応（サーバーレス化）の考え方

Renderは常駐サーバーだが、**Vercelはサーバーレス**（Functions）で、呼び出しごとに
別プロセスになる可能性があり、インスタンス間でメモリを共有しない。そのため
Vercelで動かすには、サーバーのメモリに置いていたものを外に出す必要があった：

- **トークン（access_token / refresh_token）**：メモリ保持をやめ、AES-256-GCMで
  暗号化してブラウザのCookie（`boss_tokens`）に保存する。暗号化の鍵は環境変数
  `BOSS_SESSION_SECRET` から作る。Vercelではこの環境変数の設定が必須。
  未設定の場合はプロセスごとにランダムな鍵になり、liveモードの認証が
  インスタンスをまたいで維持できない（デモモードには影響しない）。
- **OAuthのstate（CSRF対策）**：メモリのMapをやめ、Cookie（`boss_oauth_state`）に
  保存してコールバックで照合する。
- **在庫のキャッシュ（5分間）**：プロセス内のメモリに置いたまま。常駐サーバーでは
  従来どおり効く。Vercelでは呼び出しごとに別プロセスになることがあるため、
  キャッシュが効かない呼び出しがあり、その場合はBOSSへ取り直す（遅くなるだけで動く）。
- **APIの関数化**：`server.js` の処理本体を `lib/core.js` に集約し、Vercel用の
  `api/*.js` はそれを呼ぶだけの薄いラッパーにした。`server.js`（ローカル・Render用）
  も同じ `lib/core.js` を使うので、両方の置き場所で同じ動きになる。
- **静的ファイル**：Vercelは `public/` をルート配信するため、`index.html` の
  参照を `/public/app.js` → `/app.js`、`/public/style.css` → `/style.css` に変えた。
  `server.js` は両方のパス（`/app.js` と `/public/app.js`）で配信するので、
  ローカル・Renderでも従来どおり動く。
- **OAuthコールバック**：Vercelでは `api/oauth-callback.js` が `/api/oauth-callback`
  になるため、`vercel.json` の rewrite で `/oauth/callback` → `/api/oauth-callback`
  に振り分けている。ハングリードへの申請に書くRedirectURLは `/oauth/callback` のまま。

## 構成

```
app/
├── server.js          サーバー本体（ローカル・Render用。処理は lib/core.js）
├── lib/
│   └── core.js        共通ロジック（API・OAuth・暗号化Cookie。server.jsとapi/*.jsが共用）
├── api/               Vercel Functions（lib/core.jsを呼ぶだけの薄いラッパー）
│   ├── status.js      GET /api/status
│   ├── inventory.js   GET /api/inventory
│   ├── refresh.js     POST /api/refresh
│   ├── auth/login.js  GET /api/auth/login
│   └── oauth-callback.js  GET /oauth/callback（vercel.jsonのrewrite経由）
├── vercel.json        Vercelの設定（/oauth/callback の rewrite）
├── boss.js            BOSS外部連携APIクライアント（OAuth・GetInventory。ステートレス）
├── demo-data.js       デモモード用のサンプル在庫（wd379ls系など18件）
├── public/
│   ├── index.html     管理画面（日本語UI）
│   ├── app.js         画面の動き（検索・絞り込み・更新）
│   └── style.css      画面の見た目
├── package.json
├── render.yaml        Render無料枠へのデプロイ設定
├── .env.example       環境変数のひな形（本物の値は書かない）
└── README.md          このファイル
```

## 画面の機能（v1）

- SKU一覧：商品コード（SKU）、JANコード、販売可能数、引当済、実在庫、倉庫別在庫、最終更新日時
- SKU・商品コードでの検索（入力するとその場で絞り込む）
- 僅少在庫のハイライト・絞り込み：販売可能数が基準（初期値5）以下の行を色付け、「僅少在庫だけ表示」チェックで絞り込み。基準の数は画面で変えられる
- 「更新する」ボタン：BOSSから再取得する（5分間のキャッシュを破棄して取り直す）

## 動かし方（ローカル）

```bash
cd app
node server.js
# ブラウザで http://localhost:3000 を開く
```

Node.js 18以上が必要。外部パッケージはないので `npm install` は不要。

## デモモード

認証情報（環境変数 `BOSS_CLIENT_ID` / `BOSS_CLIENT_SECRET`）が設定されていないときは、
自動的に**デモモード**になる。サンプルSKU（wd379ls系15件＋wd644mi_Mなど計18件）で
画面の見た目と動きを確認できる。画面上部に「デモモード：サンプルデータを表示しています」
と出るので、本物の在庫と間違えることはない。デモデータの数値・JANコードはダミー。

## 環境変数

| 変数 | 意味 | 既定値 |
|---|---|---|
| `BOSS_CLIENT_ID` | ハングリードから発行されるクライアントID | （未設定＝デモモード） |
| `BOSS_CLIENT_SECRET` | ハングリードから発行されるクライアントシークレット | （未設定＝デモモード） |
| `BOSS_SESSION_SECRET` | トークン暗号化用の秘密の文字列。**Vercelのliveモードでは必須**。ランダムな長い文字列を入れる（例：`openssl rand -hex 32` で作ったもの）。未設定だとプロセスごとにランダムな鍵になり、Vercelでは認証が維持できない | （未設定＝警告つきで起動） |
| `BOSS_REDIRECT_URI` | OAuthのコールバックURL。デプロイ後の公開URL＋`/oauth/callback` | — |
| `BOSS_API_BASE` | BOSS APIのホスト | `https://api.boss-oms.jp/BOSS-API/` |
| `BOSS_AUTH_BASE` | OAuthの認可サーバー | `https://auth.boss-oms.jp/realms/boss` |
| `BOSS_SCOPE` | OAuthのスコープ | `order inventory mow-shipment` |
| `BOSS_INVENTORY_DAYS` | GetInventoryでさかのぼる期間（日数） | `90` |
| `LOW_STOCK_THRESHOLD` | 僅少在庫の基準（販売可能数がこの数以下） | `5` |
| `PORT` | 待ち受けるポート | `3000` |

秘密情報は環境変数からのみ読む。コードや `.env.example` に本物の値を書かないこと。
`.env` は `.gitignore` 済み。

## BOSS連携のしくみ

1. 画面の「BOSSと連携する」ボタン → BOSSの認可画面へ（`https://auth.boss-oms.jp/realms/boss/protocol/openid-connect/auth`）
2. 認可後、`/oauth/callback` にコードが返り、サーバーがトークンと交換する
3. 在庫取得は `GET /v1/inventory/list`（`fromDateTime`〜`toDateTime` の期間に更新のあった商品）
4. `access_token` は5分で切れるので、`refresh_token`（30日）で自動更新する
5. トークンはAES-256-GCMで暗号化してブラウザのCookieに保存する（`BOSS_SESSION_SECRET` で暗号化）。サーバーの再起動では消えない。Cookieは30日で切れる（refresh_tokenと同じ期間）

## 注意：実接続の前に確認すること

BOSSマニュアル（2026-11-21確認）で確定しているのは、APIホスト・在庫取得は
`GET /v1/inventory/list` のみ・OAuth 2.0＋OpenID Connect・認可URL・スコープ・
トークンの有効期限（5分／30日）・月額5,000円まで。次の2点はマニュアルの記述と
Keycloakの標準パターンから推定して実装してあるので、**実接続のときにマニュアルで確認すること**：

- トークンエンドポイントのURL：`https://auth.boss-oms.jp/realms/boss/protocol/openid-connect/token` と推定
- GetInventoryのクエリパラメータ：`fromDateTime` / `toDateTime`（ISO 8601形式）と推定

また、GetInventoryは「期間内に更新のあった商品」だけ返すので、更新のない古い商品は
一覧に出ない。`BOSS_INVENTORY_DAYS`（初期値90日）を広げれば拾える範囲が広がる。

## 残りの手順（デプロイ→申請→動作確認）

### 1. デプロイする（Render か Vercel）

置き場所はどちらか一方を選ぶ。どちらも公開URLがもらえ、そのURLが **homeURL**、
公開URL＋`/oauth/callback` が **RedirectURL** になる。

#### 1-A. Renderにデプロイする（無料枠）

1. この `app/` をGitHubのリポジトリに置く（`.env` は上げないこと）
2. Renderで「New +」→「Web Service」→「Build and deploy from a Git repository」
3. リポジトリを選び、`render.yaml` があるのでBlueprintとして読み込まれる
4. デプロイが終わると公開URLがもらえる（例：`https://boss-inventory-dashboard.onrender.com`）
   - 注意：無料枠は15分アクセスがないとスリープし、次に開くとき30〜60秒ほど待つ
   - 注意：2026-11-28現在、Renderは無料プランでも本人確認のためのクレジットカード登録を求める
5. この公開URLが **homeURL**、公開URL＋`/oauth/callback` が **RedirectURL**

#### 1-B. Vercelにデプロイする（Hobbyプラン・無料）

1. この `app/` をGitHubのリポジトリに置く（`.env` は上げないこと）
2. Vercelで「Add New...」→「Project」→ GitHubのリポジトリを「Import」する
3. Framework Preset は「Other」（Node.jsの素のプロジェクトのため）。Build Command・
   Output Directory は空欄のままでよい（ビルド工程なし、依存パッケージなしのため）
4. 「Deploy」を押す。デプロイが終わると公開URLがもらえる
   （例：`https://boss-inventory-dashboard.vercel.app`）
   - VercelはRender無料枠のような15分スリープはない。使われていないときは
     Functionsが止まるが、次に開くときの復帰は数秒程度。
   - デプロイ時は環境変数をまだ設定しなくてよい（未設定＝デモモードで動く）。
     先に画面の見た目だけ確認できる。
5. この公開URLが **homeURL**、公開URL＋`/oauth/callback` が **RedirectURL**

### 2. ハングリードへテスト環境の申請メールを送る

宛先：boss@hunglead.com　件名：BOSS外部連携API利用開始申請の件（テスト環境）

- BOSSカスタマーID：73352
- カスタマー名：_demo_bsweet
- 店舗様名：_demo_bsweet
- ご担当者様名：高橋
- 接続システム名：自社システム（在庫管理画面連携）
  - ※以前のGrok Bot連携用の下書きでは「自社システム（Grok Bot連携）」だった。この画面用に書き換える
- 接続システム提供会社名：自社開発
- homeURL：［手順1でもらった公開URL］
- RedirectURL：［公開URL＋`/oauth/callback`］
- 登録完了希望日：**送る日から5営業日以上先**。送る当日に数え直すこと
  - 例：2026-11-30（月）に送るなら2026-12-07（月）以降

クライアントキーは店舗の登録連絡先アドレスに送られ、exeファイルで受け取る形（Macの場合はexeを開く方法が必要）。BOSS外部連携APIは月額5,000円で、認証したタイミングから課金開始。

### 3. クライアント情報を環境変数に設定する

Renderの場合：ダッシュボードで、対象サービス → Environment に次を設定する：

- `BOSS_CLIENT_ID`：発行されたクライアントID
- `BOSS_CLIENT_SECRET`：発行されたクライアントシークレット
- `BOSS_REDIRECT_URI`：`https://<サービス名>.onrender.com/oauth/callback`

Vercelの場合：ダッシュボードで、対象プロジェクト → Settings → Environment Variables に次を設定する：

- `BOSS_CLIENT_ID`：発行されたクライアントID
- `BOSS_CLIENT_SECRET`：発行されたクライアントシークレット
- `BOSS_REDIRECT_URI`：`https://<プロジェクト名>.vercel.app/oauth/callback`
- `BOSS_SESSION_SECRET`：トークン暗号化用の秘密の文字列（**Vercelのliveモードでは必須**）。
  ランダムな長い文字列（例：`openssl rand -hex 32` で作ったもの）。設定しないと
  認証がインスタンスをまたいで維持できない。

設定後、Renderは自動で再デプロイする（手動で「Manual Deploy」でもよい）。
Vercelは環境変数の保存後に「Redeploy」する（Deployments →「…」→「Redeploy」）。

### 4. テスト環境で動作確認する

1. 公開URLを開く。「BOSS連携中」と出て、「BOSSと連携する」ボタンが出る
2. ボタンを押してBOSSの認可画面で認証する（テスト環境のアカウント）
3. 一覧にテスト環境の在庫（SKU・販売可能数など）が出ることを確認する
4. 検索・僅少在庫の絞り込み・「更新する」ボタンを試す

うまくいったら本番環境（カスタマーID 58296、bittesweet）への申請も同じ流れで進める。
本番の店舗は DRESS B'SWEET と SWEETORU（2026-11-27にBOSSログインで確認済み）。
