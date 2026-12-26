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
| 各部の見た目 | `src/styles/race.css`（レース）、`sections.css`（トップの各区画）、`pages.css`（記事と 404） |
| 寄り道の一覧（部品箱と作業日報） | `src/lib/detours.ts` |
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

主役のレールの形、折れ尺の言葉、見つけた寄り道、歯車の回転、昼夜を `src/scripts/garage.ts` に集めています。仕掛けは互いを直接呼ばず、ここの状態を変え、ここの知らせを聞きます（[ADR-20261223-1216](docs/adr/20261223-1216-page-follows-the-rail.md)）。

| 仕掛け | 本体 | 変えるもの、聞くもの |
|---|---|---|
| 寄り道レースの計算 | `src/lib/track.ts` | なし（純粋な計算） |
| 寄り道レースの描画（3D と図）、壁の道具 | `src/scripts/race/` | 形を変える。鐘で衝撃を送る |
| ゴールの鐘から最初のレールまでの筒 | `src/scripts/race/pipe.ts`、`src/lib/chute.ts` | 鐘の位置と操作パネルの高さから形を決め、球の道として渡す |
| 区画の境目、球の道、照明 | `src/scripts/line.ts`、`src/lib/curve.ts`、`src/lib/route.ts` | 形を変える、聞く。球が届いたことを知らせる |
| 見出しの文字 | `src/scripts/letters.ts` | 形、衝撃、照明を聞く |
| 折れ尺 | `src/scripts/ruler.ts` | 言葉を変える。測る時に形を聞く |
| 歯車 | `src/scripts/gears.ts`、`src/lib/gears.ts` | 回転を変える、聞く |
| 天体模型 | `src/scripts/orrery.ts` | 回転、形（輪の傾き）、昼夜を聞く |
| スマホ、横からの質問、字形 | `src/scripts/phone.ts`、`btw.ts`、`glyphs.ts` | 寄り道と記録を聞く |
| 部品箱と、ぶちまける球 | `src/scripts/box.ts`、`balls.ts` | 寄り道を聞く |
| 寝床の猫（左下のタイヤで寝ていて、押すと起きてカーソルを追う。近くを押すと猫パンチ、ドラッグすると毛糸玉を運ぶか、つかんだ部品に合わせて付き合う。つまみとシャッターは、口にくわえたレンチで引っ張って後ろずさりし、歯車は軸に掛けたレンチをくわえて、歯車と一緒に軸のまわりを回り、天体模型はそばで眺める。歯車と天体模型では、カーソルが離れても追わない。外にいる時にページをスクロールすると、紙に乗っているように流されて、歩いて戻る。遠く（180px 以上）の部品をつかむと、歩かずに縮んで消え、部品のそばへ現れる。触れたポインターの種類（touch か mouse か）で、カーソルを追う体系と指の体系を切り替える。指では、触れた要素の位置を毎コマ取り直しながらトコトコ歩いて行き、着いたら猫パンチをする。要素が消える・画面の外へ出る時は空振りせず座る。部品のドラッグには付き合い、空白のドラッグ（スクロール）では毛糸玉を運ばない。画面の高さが変わっても寝床と一緒に動き、記事の本文に重なっただけでは寝床を隠さない） | `src/lib/cat.ts`（どこで何をするか。部品ごとの付き合い方は `GRIPS`）、`src/lib/cat-rig.ts`（姿勢、足運び、視線）、`src/lib/cat-yarn.ts`（毛糸玉と糸）、`src/lib/cat-wrench.ts`（レンチ）、`src/lib/blob.ts`（輪郭）、`src/scripts/cat-draw.ts`（絵）、`src/scripts/cat.ts`（操作） | 昼夜とレールの形（首輪の色）を見る。何も変えない |
| 作業日報 | `src/scripts/report.ts` | すべて聞く |
| シャッターとスプレー | `src/scripts/shutter.ts` | 昼夜を変える。言葉を聞く |
| 記事の読み進み、記事の中のレース、404 | `src/scripts/reader.ts`、`derby.ts`、`lost.ts` | 寄り道を知らせる |
| 音（すべてその場で合成） | `src/scripts/sound.ts` | つまみの高さが音の高さになる |

動きは `src/scripts/ticker.ts` の 1 本のタイマーで進め、動くものがなければ止まります。隅に固定した部品箱と寝床は、押す所に重なる間だけしまいます（`src/scripts/shy.ts`）。

動きを減らす設定では、自動では球を転がさず、形を変えた時は 0.1 秒ごとの位置を 1 枚で見せ、照明ははじめから全部点けます（その旨は操作パネルに出ます）。「転がす」を押した 1 回だけは球が転がります。WebGL が使えない環境では、レースを SVG で、天体模型を実物の画像で表示します。スクリプトが動かない環境でも、文章とリンクはすべて読めます。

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
