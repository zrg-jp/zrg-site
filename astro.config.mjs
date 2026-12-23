import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 対応ブラウザーはすべて woff2 を読めるので、予備の woff を配信物に含めない */
const woff2Only = {
  name: 'woff2-only',
  enforce: 'pre',
  transform(code, id) {
    if (id.includes('@fontsource') && id.endsWith('.css')) {
      return code.replace(/,\s*url\([^)]+\.woff\) format\('woff'\)/g, '');
    }
  },
};

/**
 * boot.js を <head> の最後、CSS の後ろへ移す。
 * CSS が届く前に <body> が作られると、ブラウザーがページ間の重ね合わせ（@view-transition）を取り消す。
 * <head> の中でスクリプトが CSS を待てば、必ず間に合う。Astro は CSS を <head> の最後に差し込むので、書き出した後に直す。
 */
const bootAfterStyles = {
  name: 'boot-after-styles',
  hooks: {
    'astro:build:done': ({ dir }) => {
      const root = fileURLToPath(dir);
      const boot = '<script src="/boot.js"></script>';
      for (const file of readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.html'))) {
        const html = readFileSync(join(root, file), 'utf8');
        if (!html.includes(boot)) throw new Error(`${file} に boot.js がない`);
        writeFileSync(join(root, file), html.replace(boot, '').replace('</head>', `${boot}</head>`));
      }
    },
  },
};

export default defineConfig({
  site: 'https://zrg.jp',
  output: 'static',
  integrations: [mdx(), sitemap(), bootAfterStyles],
  // CSP で 'unsafe-inline' を許さずに済むよう、スクリプトもスタイルも別ファイルに出す
  build: { inlineStylesheets: 'never' },
  vite: {
    plugins: [woff2Only],
    // three.js は後から読むので、大きさの警告は 3D 用のかたまりに合わせる
    build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 650 },
    preview: { headers: { 'Cache-Control': 'public, max-age=300' } },
  },
  // shiki は style 属性で色を付けるため、class で済む prism を使う
  markdown: { syntaxHighlight: 'prism' },
});
