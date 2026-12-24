# CI と PR のプレビュー

GitHub Actions（`.github/workflows/ci.yml`）が、次の処理を自動で行います。

| job | 動く時 | すること |
|---|---|---|
| `verify` | PR の作成・コミット更新・再オープンと `main` への push | `npm ci` → `npm run check` → `npm test` → `npm run build` → `cf build`。`cf build` の出力が Worker スクリプトなしの静的アセットだけであることも確かめます |
| `preview` | 同じリポジトリの PR の作成・コミット更新・再オープン（`verify` の成功後） | `cf previews deploy` で Cloudflare Workers の Preview（名前は `pr-<PR 番号>`）を作り、URL を PR にコメントします。再 push では同じコメントを更新します |
| `preview-cleanup` | 同じリポジトリの PR のクローズ・マージ | `cf previews delete` で対象 PR の Preview を削除します。Cloudflare が Preview 不在（HTTP 404、エラーコード `10025`）を返したときは通知して完了します |

`verify` は Secrets を使わないため、フォークからの PR でも動きます。`preview` と `preview-cleanup` は同じリポジトリの PR に限定し、どちらかの Cloudflare Secret が未設定なら通知を出して発行・削除を省きます。両ジョブのワークフローは PR 番号で同じ concurrency グループを使うため、クローズ時は同じ PR の進行中の CI をキャンセルして削除に進みます。本番への配信（`cf deploy`）は CI では行いません。

## リポジトリの運用

`zrg-jp/zrg-site` は Private リポジトリです。GitHub Actions の `ubuntu-latest` は、1 回 1〜2 分ほどの実行なら、プランに含まれる無料の実行時間に収まる見込みです（含まれる分数はプランで違い、超えると課金されることがあるため、Settings の Billing で使用量を見てください）。発行と削除は、Secrets を守るため `pull_request` イベントで同じリポジトリのブランチからの PR に限ります。

## 1 回だけ行う設定

### 1. API トークンを作る

1. Cloudflare ダッシュボードの「My Profile → API Tokens → Create Token」を開き、「Create Custom Token」を選びます。
2. 権限は Account › Workers Scripts › Edit だけにします。
3. Account Resources は、このサイトを置くアカウント 1 つだけに絞ります。Zone Resources は不要です。
4. 作ったトークンの値はこの画面でしか表示されません。次の手順で Secrets に入れるまで、チャットやファイルに貼らないでください。

> 最小の権限は Cloudflare の公式例（Preview の GitHub Actions）にある「Workers Scripts の編集」に合わせています。初回の実行で権限不足と出たら、出た名前の権限だけを足してください。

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

- この変更を `main` に入れたあと `npm run deploy` を行う。
- ダッシュボードの「Workers & Pages → zrg-site → Domains」で、Worker URL の「Preview」を有効にする。

有効になる前の PR では、Preview は作られますが URL は返らず、コメントにその旨が出ます。

## Preview の性質

- リポジトリが Private でも、Preview の URL を知っていれば誰でも開けます。workers.dev の URL には `X-Robots-Tag: noindex` が付き、検索には載りません。限定したいときは Cloudflare Access で保護します。
- Preview は Worker ごとに 100 個まで（無料プラン）です。超えると最も古く使われた Preview から自動で消えます。同じリポジトリの PR を閉じるかマージすると、自動削除が走ります。手動で削除する場合は `npx cf previews delete pr-<番号> --worker zrg-site` を実行します。手順 1 の最小権限トークンでの実削除は未実測です。導入後の初回マージで `preview-cleanup` の結果を確認してください。
- `zrg.jp` の本番には影響しません。Preview は本番のドメインへは出ません。
- Worker スクリプトのない静的アセットだけの構成を保ちます（[ADR-20261223-0446](adr/20261223-0446-static-assets-hosting.md)）。`verify` の「Assets-only を確かめる」が、Worker スクリプトが混じったときに CI を失敗させます。

## 外部アクションの固定

使う外部アクションはコミット SHA で固定しています（コメントに版を併記）。更新するときは版の SHA を確かめて書き換えます。

| アクション | 版 |
|---|---|
| `actions/checkout` | v7.0.1 |
| `actions/setup-node` | v7.2.0 |

## 根拠

- 手順の元: Cloudflare Docs「Previews」「Previews › Examples」「Use cf in CI」「Programmatic configuration」（2026-12-24 取得）
- Preview（`cf previews deploy`）を使い、Version URL（`cf workers versions create --preview-alias`）は使いません。公式が「ブランチや PR のテストには Version URL でなく Previews を使う」と案内しているためです。
