# zrg.jp

Zigzag Runtime Garage（ZRG）のサイトです。[Astro](https://astro.build/) で静的な HTML を書き出し、Cloudflare Workers の静的アセットとして配信します。サーバーで動くプログラムはありません。

## 動かす

Node.js 22.23.4 以降を使います。

```sh
npm ci
npm run build
npm run preview   # http://localhost:4517
```

`npm run preview` は書き出した `dist/` を Astro のプレビューサーバーで配信します。404 ページと表示を確かめられます（`public/_headers` のヘッダーは Cloudflare へ配信したときに付きます）。書きながら見るときは `npm run dev`、Cloudflare の配信物としてまとめるときは `cf build` を使います。`cf dev` は `astro dev` を起動します。

## 配信

Cloudflare Workers の静的アセットとして配信します。認証（`cf auth login` または `CLOUDFLARE_API_TOKEN`）を済ませてから実行します。

```sh
npm run deploy          # cf deploy（本番へ配信）
cf deploy --dry-run     # ビルドと配信内容の確認だけ
```

## CI とプレビュー

PR と `main` への push で、型・テスト・ビルド・`cf build` を GitHub Actions が確かめます。同じリポジトリ（Private）の PR には、Cloudflare Workers の Preview URL がコメントされます。1 回だけの設定（API トークンと GitHub Secrets）は [docs/ci-preview.md](docs/ci-preview.md) にあります。

## 直す場所

| 変えたいもの | ファイル |
|---|---|
| サイト名、説明、GitHub と X のリンク、Work の一覧 | `src/data/site.ts` |
| 記事 | `src/content/notes/` に `.md` か `.mdx` を置く |
| 色（昼、夜、まっすぐな時）、文字、レールと球 | `src/styles/global.css`。区画の色は先頭の `--c-*` |
| 各部の見た目 | `src/styles/board.css`（看板）、`sections.css`（トップの各区画）、`pages.css`（記事と 404） |
| 寄り道の一覧（記事の部品箱と横からの質問） | `src/lib/detours.ts` |
| セキュリティヘッダー | `public/_headers` |
| 配信の設定 | `cloudflare.config.ts` |
| CI とプレビュー | `.github/workflows/ci.yml`、`docs/ci-preview.md` |

記事の先頭には次の項目を書きます。`draft: true` を足すと公開しません。

```yaml
---
title: 記事の題
description: 一覧に出る説明
date: 2026-12-23
---
```

Work を増やすときは、`src/data/site.ts` の `works` に足し、実演を `src/components/bench/` に作って `src/pages/index.astro` の `benches` に、区画の色を `src/data/zones.ts` に登録します。`featured` に作品名を 1〜2 件指定すると、その順で先頭に大きく表示します。広い画面で説明と見本を横に並べる 2 カラム表示は、天体模型（Orrery）付きの注目枠専用です。残りは `works` の順に並び、球の進む向きは表示順から決まります。

## 仕掛け

トップの看板は無音です。Z・R・G を弾くと根元のレンズが光ります。灯りは 1・2・4・8 灯、ずれは中央が 0 です。ページを下る球が区画に届くと、同じ数のレンズが応答します。点灯は全区画を合わせて 500 ms に 1 回までです（[ADR-20261227-1307](docs/adr/20261227-1307-spring-sign.md)）。

| 仕掛け | 本体 |
|---|---|
| 看板、文字とつまみ | `src/components/Board.astro`、`src/scripts/letters.ts` |
| 共通の状態、点灯の間隔 | `src/scripts/garage.ts`、`src/lib/pulse.ts` |
| 区画の境目、球の道、照明 | `src/scripts/line.ts`、`src/lib/curve.ts`、`src/lib/route.ts` |
| 天体模型 | `src/scripts/orrery.ts` |
| スマホ、横からの質問、字形 | `src/scripts/phone.ts`、`btw.ts`、`glyphs.ts` |
| シャッターとスプレー | `src/scripts/shutter.ts` |
| 記事の読み進み、記事の中のレース、404 | `src/scripts/reader.ts`、`derby.ts`、`lost.ts`、`src/lib/track.ts` |
| トップ以外の部品箱と音 | `src/scripts/box.ts`、`balls.ts`、`sound.ts` |

動きを減らす設定では、看板は反動・点灯の代わりに輪郭で応答し、球は区画ごとに置きます。各作品の「見本」で実演を開閉できます。天体模型は昼夜の実画像を先に表示し、見本を開いて絵が画面に入ると描画を始めます。操作中は 240×135 で 1 枚、静止後は 720×405 で既定 16 枚を重ねます。画面外や収納時には停止し、WebGL や読み込みに問題があれば実画像を残します。スクリプトが動かない環境でも、作品・記事・リンクは読めます。

## 確かめる

```sh
npm run check          # 型
npm test               # レースと、球の道などの計算
npm run test:browser   # 実ブラウザー（build と preview を済ませてから）
```

`npm run test:browser -- pc1440` のように名前の一部を渡すと、その組だけを動かします。`public/_headers` の CSP を付けて開くので、本番で止められるスクリプトやスタイルもここで見つかります。結果の画像は `tmp/screenshots/` に入ります。ブラウザーがないときは `npx playwright install chromium` で入れます。

## 作り直すもの

- `public/og.png`: `npm run og`
- `src/data/glyphs.json`: `scripts/make-glyphs.mjs` の先頭に手順があります
- `src/assets/noto-sans-sc-subset.woff2`: 記事を足して漢字が増えたら、ビルドの後に `node scripts/make-sc-font.mjs`

設計の判断は [docs/adr](docs/adr/README.md) に、ほかから使わせてもらったものは [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) にあります。
