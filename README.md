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

Work を増やすときは、`src/data/site.ts` の `works` に足し、実演を `src/components/bench/` に作って `src/pages/index.astro` の `benches` に、区画の色を `src/data/zones.ts` に登録します。球の進む向きは、並び順から自動で決まります。

## 仕掛け

トップは無音です。静止した看板から「作品を試す」で Work へ、「実験メモを読む」で Notes へ進めます。「5 本のレールで遊ぶ」は記事の「計算した結果」を開きます。レースは記事のボタンを押すと始まります（[ADR-20261227-1307](docs/adr/20261227-1307-static-sign.md)）。

| 仕掛け | 本体 |
|---|---|
| 看板の紹介文と三つのリンク | `src/components/Board.astro` |
| 共通の状態、区画の見出しの動き | `src/scripts/garage.ts`、`src/scripts/letters.ts` |
| 区画の境目、球の道、照明 | `src/scripts/line.ts`、`src/lib/curve.ts`、`src/lib/route.ts` |
| 天体模型 | `src/scripts/orrery.ts` |
| スマホ、横からの質問、字形 | `src/scripts/phone.ts`、`btw.ts`、`glyphs.ts` |
| シャッターとスプレー | `src/scripts/shutter.ts` |
| 記事の読み進み、記事の中のレース、404 | `src/scripts/reader.ts`、`derby.ts`、`lost.ts`、`src/lib/track.ts` |
| 左下の寝床の猫と、押す所に重なると寝床や部品箱をしまう処理 | `src/components/Cat.astro`、`src/scripts/cat.ts`、`cat-draw.ts`、`shy.ts`、`src/lib/cat*.ts`、`blob.ts` |
| トップ以外の部品箱と音 | `src/scripts/box.ts`、`balls.ts`、`sound.ts` |

左下のタイヤで寝ている猫を起こすと、カーソルや指で触れた所を追いかけます。レールのつまみやシャッターを引くとレンチをくわえて手伝い、天体模型を回すとそばで眺めます。もう一度寝床を押すか、Esc キーで寝床に戻せます。

ページを下る一球が区画に届くと照明が点きます。動きを減らす設定では初めから全区画を照らし、球は区画ごとに置きます。WebGL が使えない環境では天体模型の実画像を表示します。JavaScript が無効のときは、看板から作品の見本、実験メモ、レールの図と表を案内します。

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
