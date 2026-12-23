// Work「dsh-font-ja」の実演で、ページ全体の漢字を簡体字の字形で見せるためのフォントを作り直す。
// ふだんのビルドでは動かさない。記事を足して漢字が増えたら、`npm run build` の後に実行する。
//   node scripts/make-sc-font.mjs
// サイトで使っている漢字だけを Google Fonts に渡し、その字だけの Noto Sans SC（SIL OFL 1.1）を受け取る。
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const OUT = 'src/assets/noto-sans-sc-subset.woff2';
const pages = readdirSync('dist', { recursive: true }).filter((f) => f.endsWith('.html'));
const text = pages.map((f) => readFileSync(`dist/${f}`, 'utf8')).join('');
const scripts = readdirSync('src', { recursive: true }).filter((f) => /\.(ts|astro)$/.test(f));
const used = text + scripts.map((f) => readFileSync(`src/${f}`, 'utf8').replace(/\/\/.*$/gm, '')).join('');
const kanji = [...new Set(used.match(/\p{Script=Han}/gu))].sort().join('');

const css = await fetch(`https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400&text=${encodeURIComponent(kanji)}`, {
  // 新しいブラウザーとして尋ねないと、大きな TTF が返る
  headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36' },
});
if (!css.ok) throw new Error(`Google Fonts: ${css.status}`);
const url = (await css.text()).match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\) format\('woff2'\)/)?.[1];
if (!url) throw new Error('woff2 の場所が見つからない');
const font = Buffer.from(await (await fetch(url)).arrayBuffer());
if (font.toString('latin1', 0, 4) !== 'wOF2') throw new Error('woff2 ではないものが返った');
writeFileSync(OUT, font);
console.log(`${kanji.length} 字、${(font.length / 1024).toFixed(0)} KB → ${OUT}`);
