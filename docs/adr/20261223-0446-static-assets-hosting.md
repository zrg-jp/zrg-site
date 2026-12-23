# ADR-20261223-0446: Astro の静的出力を Cloudflare Workers Static Assets で配信する

- Date: 2026-12-23
- Status: accepted
- Level: 3
- Deciders: ユーザー（構成の指定）、Claude Opus 5.6（設定の詳細）

## Context
zrg.jp は 1 ページの静的 HTML で、記事や作品紹介を増やしにくい。記事を Markdown で足せ、サーバー処理なしで配信できる構成にする。Astro と Workers Static Assets の採用はユーザーが指定した。

## Considered Options
1. `assets` だけを設定し、Worker スクリプトを置かない
2. Worker スクリプトを置き、`run_worker_first` でヘッダーなどを付ける
3. GitHub Pages を続ける

## 外部根拠（配信基盤の課金は手元で比較実験できないため）
- Billing and Limitations / https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/ / Cloudflare Docs / 2026-12-23 取得 / curl（Markdown 版）/ 「Requests to static assets are free and unlimited」。`run_worker_first` に一致する要求は必ず Worker を呼び、無料枠を超えると 429 になる
- Static Site Generation (SSG) and custom 404 pages / https://developers.cloudflare.com/workers/static-assets/routing/static-site-generation/ / 同 / `not_found_handling: "404-page"` で `404.html` を 404 として返す

## Decision
案 1。静的アセットの配信だけなら無料かつ回数無制限で、壊れる部品も増えない。セキュリティヘッダーは `_headers` で付ける。

## Consequences
- Positive: Worker の実行回数を消費しない。ローカルの `wrangler dev` で 404 とヘッダーまで確かめられる
- Negative: フォーム受付などサーバー処理が要る機能は、そのままでは足せない
- 再検討条件: サーバー処理が必要になった時、または課金の条件が変わった時
