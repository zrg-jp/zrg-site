// Work「dsh-font-ja」の実演で使う字形を SVG のパスとして書き出す。
// ふだんのビルドでは動かさない。字を増やすときだけ、次の 2 行を実行する。
//   npm i --no-save fontkit @fontsource/noto-sans-jp @fontsource/noto-sans-sc
//   node scripts/make-glyphs.mjs
import { readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? '.');
const require = createRequire(join(root, 'package.json'));
const fontkit = require('fontkit');

const CHARS = process.argv[3] ?? '直骨角道画今';
const out = {};
for (const lang of ['jp', 'sc']) {
  const dir = join(root, 'node_modules', '@fontsource', `noto-sans-${lang}`, 'files');
  const fonts = readdirSync(dir)
    .filter((f) => f.endsWith('-700-normal.woff2') && !/latin|cyrillic|vietnamese|greek/.test(f))
    .map((f) => fontkit.openSync(join(dir, f)));
  for (const c of CHARS) {
    const font = fonts.find((f) => f.hasGlyphForCodePoint(c.codePointAt(0)));
    if (!font) throw new Error(`${lang} に ${c} がない`);
    const scale = 1000 / font.unitsPerEm;
    // SVG は下向きが正なので上下を返し、1000×1000 の枠に収める
    const path = font.glyphForCodePoint(c.codePointAt(0)).path.scale(scale, -scale).translate(0, 880);
    (out[c] ??= {})[lang] = path.toSVG().replace(/-?\d+\.\d+/g, (n) => String(Math.round(Number(n))));
  }
}
writeFileSync('src/data/glyphs.json', JSON.stringify(out, null, 1) + '\n');
