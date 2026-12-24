# CI、PR のプレビュー、本番配信

GitHub Actions（`.github/workflows/ci.yml`）が、次の処理を自動で行います。

| job | 動く時 | すること |
|---|---|---|
| `verify` | PR の作成・コミット更新・再オープンと `main` への push | `npm ci` → `npm run check` → `npm test` → `npm run build` → `cf build`。`cf build` の出力が Worker スクリプトなしの静的アセットだけであることも確かめます |
| `preview` | 同じリポジトリの PR の作成・コミット更新・再オープン（`verify` の成功後） | `cf previews deploy` で Cloudflare Workers の Preview（名前は `pr-<PR 番号>`）を作り、URL を PR にコメントします。再 push では同じコメントを更新します |
| `preview-cleanup` | 同じリポジトリの PR のクローズ・マージ | `cf previews delete` で対象 PR の Preview を削除します。Cloudflare が Preview 不在（HTTP 404、エラーコード `10025`）を返したときは通知して完了します |
| `deploy` | `main` への push（`verify` の成功後） | `npm ci` → `npm run build` → `cf build` で準備し、静的アセットだけであることを確かめてから `cf deploy --prebuilt` でその出力を [zrg.jp](https://zrg.jp/) へ配信します |

フォークからの PR では、Secrets を使わない `verify` が動きます。`preview`、`preview-cleanup`、`deploy` はスキップされ、Secrets に触れません。同じリポジトリの PR を閉じると、進行中の CI をキャンセルして Preview を削除します。

PR を `main` にマージすると、`push` の CI がマージ後のコミットを検証し、成功後に本番へ配信します。`main` の CI は同時に 1 本だけ実行し、新しい push が来ても実行中の配信はキャンセルしません。待機中の実行は、新しい実行に置き換わる場合があります。`preview`、`preview-cleanup`、`deploy` は Cloudflare の Secret が片方でも未設定なら、通知を出してクラウド操作を省きます。

## リポジトリの運用

`zrg-jp/zrg-site` は Public リポジトリです。`main` のルールセットは PR 経由の変更と `verify` の成功を必須にし、force push とブランチの削除を禁止しています。

## 1 回だけ行う設定

### 1. API トークンを作る

1. Cloudflare ダッシュボードの「My Profile → API Tokens → Create Token」を開き、「Create Custom Token」を選びます。
2. 権限は Account › Workers Scripts › Edit だけにします。
3. Account Resources は、このサイトを置くアカウント 1 つだけに絞ります。Zone Resources は初期設定では追加しません。
4. 作ったトークンの値はこの画面でしか表示されません。次の手順で Secrets に入れるまで、チャットやファイルに貼らないでください。

> トークンは Cloudflare の Preview 用 GitHub Actions の例に合わせて `Workers Scripts: Edit` だけを付与しています。この権限でカスタムドメイン `zrg.jp` への本番配信までできるかは、自動配信を導入した最初の `main` マージで `deploy` の実行結果とサイトへの反映を確かめます。

### 2. GitHub の Secrets に登録する

`zrg-jp/zrg-site` の「Settings → Secrets and variables → Actions → New repository secret」で、次の 2 つを登録します。値はこのリポジトリのファイルには書きません。

| 名前 | 値 |
|---|---|
| `CLOUDFLARE_API_TOKEN` | 手順 1 のトークン |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare ダッシュボード「Workers & Pages」の右側にある Account ID |

`gh` が使える場合は、`gh secret set CLOUDFLARE_API_TOKEN` と `gh secret set CLOUDFLARE_ACCOUNT_ID` でも登録できます（値は対話入力します）。

### 3. workers.dev の Preview URL を有効にする

Preview の URL は `<preview 名>-zrg-site.<サブドメイン>.workers.dev` の形で、「Worker の Preview URL」の設定が有効なときだけ発行されます。`cloudflare.config.ts` で `workersDev: false`（本番の workers.dev は出さない）と `previewUrls: true`（Preview の workers.dev は出す）を指定しています。この設定は本番の配信（`cf deploy`）で反映されます。Preview の upload では反映されません。

次のどちらかを、Preview を使いたい前に 1 回行います。

- `main` の CI で `deploy` が完了し、設定が反映されたことを確かめる。
- ダッシュボードの「Workers & Pages → zrg-site → Domains」で、Worker URL の「Preview」を有効にする。

有効になる前の PR では、Preview は作られますが URL は返らず、コメントにその旨が出ます。

## Preview の性質

- Preview の URL を知っていれば誰でも開けます。workers.dev の URL には `X-Robots-Tag: noindex` が付き、検索には載りません。限定したいときは Cloudflare Access で保護します。
- Preview は Worker ごとに 100 個まで（無料プラン）です。超えると最も古く使われた Preview から自動で消えます。同じリポジトリの PR を閉じるかマージすると、自動削除が走ります。手動で削除する場合は `npx cf previews delete pr-<番号> --worker zrg-site` を実行します。手順 1 の最小権限トークンでの実削除は未実測です。導入後の初回マージで `preview-cleanup` の結果を確認してください。
- `zrg.jp` の本番には影響しません。Preview は本番のドメインへは出ません。
- Worker スクリプトのない静的アセットだけの構成を保ちます（[ADR-20261223-0446](adr/20261223-0446-static-assets-hosting.md)）。`verify` と `deploy` は同じ検査を使い、Worker スクリプトが混じったら CI を失敗させます。

## 外部アクションの固定

使う外部アクションはコミット SHA で固定しています（コメントに版を併記）。更新するときは版の SHA を確かめて書き換えます。

| アクション | 版 |
|---|---|
| `actions/checkout` | v7.0.1 |
| `actions/setup-node` | v7.2.0 |

## 根拠

- 手順の元: Cloudflare Docs「Previews」「Previews › Examples」「Use cf in CI」「Programmatic configuration」（2026-12-24 取得）
- Preview（`cf previews deploy`）を使い、Version URL（`cf workers versions create --preview-alias`）は使いません。公式が「ブランチや PR のテストには Version URL でなく Previews を使う」と案内しているためです。
