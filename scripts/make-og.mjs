// トップページの装置を撮って、SNS 用の画像 public/og.png を作る。
// 先に `npm run build` と `npm run preview` を済ませておく。
import { chromium } from 'playwright';

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const context = await browser.newContext({
  viewport: { width: 1200, height: 630 },
  reducedMotion: 'reduce',
  bypassCSP: true,
});
const page = await context.newPage();
await page.goto('http://localhost:4517');
await page.addStyleTag({
  content: `
    .race { height: 630px !important; }
    .race__panel, .header, .parts, .ball, .race__knob i, .tag { display: none !important; }
    .race__stage { margin: 34px 24px 22px 62px !important; }
    .race__head { padding: 34px 56px 0 0 !important; }
    .race__head h1 { font-size: 82px !important; }
    .race__head p { font-size: 21px; }
  `,
});
await page.waitForSelector('[data-ready="3d"]', { timeout: 25000 });
await page.evaluate(() => document.querySelector('[data-go]').click());
await page.waitForTimeout(2500);
await page.screenshot({ path: 'public/og.png' });
await browser.close();
