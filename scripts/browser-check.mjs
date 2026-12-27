// 実ブラウザーでの確認。先に `npm run build` と `npm run preview` を済ませておく。
//   npm run test:browser            すべて
//   npm run test:browser -- pc1440  名前が一致するものだけ
// 互いに独立な組に分け、組ごとに別のブラウザーで同時に動かす。
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:4517';
const SHOTS = 'tmp/screenshots';
mkdirSync(SHOTS, { recursive: true });

const sizes = {
  pc1440: { width: 1440, height: 900 },
  pc1024: { width: 1024, height: 768 },
  sp390: { width: 390, height: 844, touch: true },
};
/** 本番で付くヘッダー。プレビューサーバーは付けないので、ここで足して CSP 違反も見つける */
const csp = readFileSync('public/_headers', 'utf8').match(/Content-Security-Policy: (.+)/)[1];
const log = [];

async function session(name, { width, height, touch = false, calm = false, night = false, webgl = true, script = true }, run) {
  const began = Date.now();
  const args = webgl
    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
    : ['--disable-gpu', '--disable-3d-apis'];
  const browser = await chromium.launch({ args });
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: touch,
    isMobile: touch,
    reducedMotion: calm ? 'reduce' : 'no-preference',
    colorScheme: night ? 'dark' : 'light',
    acceptDownloads: true,
    javaScriptEnabled: script,
  });
  const page = await context.newPage();
  await page.route(
    (url) => url.origin === BASE && !/\.\w+$/.test(url.pathname),
    async (route) => {
      if (route.request().resourceType() !== 'document') return route.continue();
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': csp } });
    },
  );
  const problems = [];
  // 読み込み失敗の行き先が分かるよう、発生元の URL も残す
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(`${m.type()}: ${m.text()}${m.location().url ? ` @ ${m.location().url}` : ''}`));
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('response', (r) => r.status() >= 400 && !r.url().includes('no-such-page') && problems.push(`${r.status()} ${r.url()}`));
  const passed = [];
  const t = {
    page,
    touch,
    problems,
    ok(label, value, detail = '') {
      assert.ok(value, `${name}: ${label} ${detail}`);
      passed.push(detail ? `${label}（${detail}）` : label);
    },
    shot: (label) => page.screenshot({ path: `${SHOTS}/${name}-${label}.png` }),
    async home() {
      await page.goto(BASE);
      await page.waitForSelector(`[data-race][data-ready="${webgl ? '3d' : 'svg'}"]`, { timeout: 25000 });
    },
    async show(selector, gap = 12) {
      const el = page.locator(selector).first();
      await el.evaluate(
        (e, gap) => {
          const head = document.querySelector('.header').offsetHeight;
          scrollTo({ top: e.getBoundingClientRect().top + scrollY - head - gap, behavior: 'instant' });
        },
        gap,
      );
      return el;
    },
    text: (selector) => page.locator(selector).first().textContent(),
    until: (fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }),
    async noOverflow(label) {
      const over = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
      t.ok(`${label} に横はみ出しがない`, over === 0, over ? `${over}px` : '');
    },
    /** 指またはマウスで、点の列をなぞる */
    async drag(points, hold = 60) {
      if (touch) {
        const cdp = await context.newCDPSession(page);
        const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
        await send('touchStart', [points[0]]);
        for (const p of points.slice(1)) await send('touchMove', [p]);
        await page.waitForTimeout(hold);
        await send('touchEnd', []);
      } else {
        await page.mouse.move(points[0].x, points[0].y);
        await page.mouse.down();
        for (const p of points.slice(1)) await page.mouse.move(p.x, p.y, { steps: 2 });
        await page.waitForTimeout(hold);
        await page.mouse.up();
      }
    },
    /** 1 点ずつ送る指またはマウス。touch は CDP の touchStart / touchMove / touchEnd */
    async pen() {
      if (touch) {
        const cdp = await context.newCDPSession(page);
        const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
        return {
          down: (p) => send('touchStart', [p]),
          move: (p) => send('touchMove', [p]),
          up: () => send('touchEnd', []),
        };
      }
      return {
        down: async (p) => {
          await page.mouse.move(p.x, p.y);
          await page.mouse.down();
        },
        move: (p) => page.mouse.move(p.x, p.y),
        up: () => page.mouse.up(),
      };
    },
    /** 想定した失敗が起きたことを確かめ、その行だけをエラー集計から外す。pageerror と、別の種類・別の URL の行は残す */
    expect(label, pattern) {
      const hit = problems.filter((p) => pattern.test(p));
      assert.ok(hit.length >= 1, `${name}: 想定した失敗が観測されなかった: ${label}`);
      for (const p of hit) problems.splice(problems.indexOf(p), 1);
      passed.push(`${label}（${hit.length} 件を想定内として除外）`);
    },
    found: () => page.evaluate(() => (localStorage.getItem('zrg:found') ?? '').split(',').filter(Boolean)),
  };
  let error = null;
  try {
    await run(t);
    t.ok('コンソール、ページ、CSP のエラーが 0 件', problems.length === 0, problems.join(' / '));
  } catch (e) {
    // 失敗した位置が分かるよう、試験スクリプト内の呼び出し行を付ける
    error = `${e.message} ${(e.stack?.split('\n').filter((l) => l.includes('browser-check.mjs')) ?? []).slice(0, 3).map((l) => l.replace(/.*browser-check.mjs/, '')).join(' ')}`;
    await t.shot('FAILED').catch(() => {});
  }
  await browser.close();
  log.push({ name, passed, error, problems, ms: Date.now() - began });
}

/** requestAnimationFrame の予約数と、音の源の開始・停止を数える。ページの読み込み前に入れる */
const probes = () => {
  const raf = window.requestAnimationFrame.bind(window);
  const caf = window.cancelAnimationFrame.bind(window);
  const pending = new Map();
  const stats = (window.__probe = { total: 0, sprayPeak: 0, sprayRan: 0, loops: { start: 0, stop: 0 } });
  window.__sprayPending = () => [...pending.values()].filter(Boolean).length;
  window.requestAnimationFrame = (cb) => {
    stats.total++;
    // スプレーの描画だけが持つ名前で見分ける（ビルド後も残るプロパティ名）
    const spray = String(cb).includes('.still');
    const id = raf((t) => {
      pending.delete(id);
      if (spray) stats.sprayRan++;
      cb(t);
    });
    pending.set(id, spray);
    if (spray) stats.sprayPeak = Math.max(stats.sprayPeak, window.__sprayPending());
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    pending.delete(id);
    caf(id);
  };
  const start = AudioBufferSourceNode.prototype.start;
  const stop = AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.start = function (...a) {
    if (this.loop) stats.loops.start++;
    return start.apply(this, a);
  };
  AudioBufferSourceNode.prototype.stop = function (...a) {
    if (this.loop) stats.loops.stop++;
    return stop.apply(this, a);
  };
};

const line = (from, to, steps = 6) =>
  Array.from({ length: steps + 1 }, (_, i) => ({
    x: from.x + ((to.x - from.x) * i) / steps,
    y: from.y + ((to.y - from.y) * i) / steps,
  }));
const middle = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

/** 判定文が変わるまで待つ */
const settled = (page) =>
  page.waitForFunction(() => /着きました|遅れました|足りなく|同じ速さ/.test(document.querySelector('[data-verdict]').textContent), null, {
    timeout: 25000,
  });
const railPath = (page) => page.locator('#about .edge [data-rail]').first().getAttribute('d');

/** 主役のレースと、ページ全体への波及 */
async function race(t) {
  const { page } = t;
  await t.home();
  await settled(page);
  t.ok('最初に自動で転がり、ジグザグが先に着く', /0\.17 秒早く/.test(await t.text('[data-verdict]')));
  t.ok('副文に「ページごと曲がります」が残り、結果欄は勝敗だけを出す', /ページごと曲がります/.test(await t.text('.race__head p')) && !/ページごと曲がる/.test(await t.text('[data-verdict]')));
  t.ok('部品箱は、まだ出ていない', !(await page.locator('[data-parts]').isVisible()));
  await t.until(() => 'out' in document.querySelector('[data-ball]').dataset);
  await page.waitForTimeout(1600);
  t.ok('ゴールした球が、ページのレールへ出てくる', true);
  await t.shot('race');
  await t.noOverflow('レース');

  const before = await railPath(page);
  await page.locator('label:has(input[value="straight"])').click();
  t.ok('まっすぐにすると、ページの状態も変わる', (await page.evaluate(() => document.documentElement.dataset.shape)) === 'straight');
  await t.until(() => /まっすぐも/.test(document.querySelector('#hero-title').getAttribute('aria-label')));
  await settled(page);
  t.ok('直線どうしは同じ速さ', /同じ速さ/.test(await t.text('[data-verdict]')));
  await t.until(() => {
    const y = document.querySelector('#about .edge [data-rail]').getAttribute('d').match(/ (-?[\d.]+)/g).map(Number);
    // 直線なら、どの 2 点の間も同じだけ下がる
    const step = y.slice(1).map((v, i) => v - y[i]);
    return Math.max(...step) - Math.min(...step) < 0.12;
  });
  t.ok('区画の境目もまっすぐになる', true);
  await page.waitForTimeout(500);
  await t.shot('straight');
  t.ok('寄り道「まっすぐ」が記録され、部品箱が出てくる', (await t.found()).includes('straight') && (await page.locator('[data-parts]').isVisible()));

  // つまみを下へ引く
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(400);
  const knob = page.locator('[data-knob]').nth(1);
  const from = middle(await knob.boundingBox());
  const was = Number(await knob.getAttribute('aria-valuenow'));
  const scrolled = await page.evaluate(() => scrollY);
  // 画面の大きさで 1 cm あたりの px が変わるので、2 つのつまみの間隔から換算し、直線より確実に早くなる 92 cm まで引き下げる
  // （70 cm 付近は直線との差が 0.005 秒未満で「同じ速さ」になる）
  const far = page.locator('[data-knob]').nth(3);
  const pxPerCm = (middle(await far.boundingBox()).y - from.y) / (was - Number(await far.getAttribute('aria-valuenow')));
  await t.drag(line(from, { x: from.x, y: from.y + Math.round((was - 92) * pxPerCm) }));
  const now = Number(await knob.getAttribute('aria-valuenow'));
  t.ok('つまみを引くとレールが下がる', now < was - 10, `${was}cm → ${now}cm`);
  t.ok('つまみの操作中にページが動かない', (await page.evaluate(() => scrollY)) === scrolled);
  await t.until(() => /着きました/.test(document.querySelector('[data-verdict]').textContent), null, 25000);
  t.ok('曲げたレールが直線に勝つ', /早く着きました/.test(await t.text('[data-verdict]')));
  t.ok('自己ベストが出る', /自己ベスト \d\.\d{3} 秒/.test(await t.text('[data-best]')));
  t.ok('見出しが元の文に戻る', (await page.locator('#hero-title').getAttribute('aria-label')) === '寄り道からおもしろいものを');
  t.ok('ページの境目も、新しい形に曲がる', (await railPath(page)) !== before);
}

async function raceBest(t) {
  const { page } = t;
  await t.home();
  const other = await page.context().newPage();
  await other.goto(BASE);
  await other.waitForSelector('[data-race][data-ready="svg"]');
  const stored = () => page.evaluate(() => localStorage.getItem('zrg:best'));
  await other.locator('label:has(input[value="cycloid"])').click();
  await other.locator('[data-knob]').first().press('ArrowUp');
  await other.waitForSelector('[data-best]:not(:empty)');
  const best = await stored();
  t.ok('最速の曲線を調整した記録が残る', Number(best) > 0, best);

  await page.locator('label:has(input[value="straight"])').click();
  await page.locator('[data-knob]').first().press('ArrowUp');
  await t.until(() => document.querySelector('[data-verdict]').textContent.includes('遅れました'));
  const shown = await t.text('[data-best]');
  await page.reload();
  await page.waitForSelector('[data-best]:not(:empty)');
  const after = await stored();
  t.ok('遅い記録で別タブの自己ベストを上書きしない', after === best, after);
  t.ok('ゴール時に別タブの自己ベストを表示する', shown === (await other.textContent('[data-best]')), shown);
  t.ok('再読み込み後も同じ記録を表示する', shown === (await t.text('[data-best]')));
  await other.close();
}

async function raceKeys(t) {
  const { page } = t;
  await t.home();
  const knob = page.locator('[data-knob]').nth(1);
  await knob.focus();
  await page.keyboard.press('End');
  t.ok('End キーで最も高くなる', (await knob.getAttribute('aria-valuenow')) === '150');
  await settled(page);
  t.ok('高い山は越えられない', /足りなく/.test(await t.text('[data-verdict]')));
  t.ok('時計が「届かず」になる', (await t.text('[data-clock="mine"]')) === '届かず');
  const hit3d = await headHits(page);
  t.ok('3D 表示でも、右端が上限のつまみは見出し・副文に掛からず、文字は模型の領域の上にある', hit3d.knobs.length === 0 && hit3d.textBottom <= hit3d.stageTop + 1, JSON.stringify(hit3d));
  // 部品数の札（箱の上へはみ出す部分を含む）が、失速の理由文の文字に掛からない（箱が引っ込んでいれば掛からない）
  await page.waitForTimeout(700);
  const clash = await page.evaluate(() => {
    const parts = document.querySelector('[data-parts]');
    const tag = parts.querySelector('.parts__count').getBoundingClientRect();
    const hidden = getComputedStyle(parts).visibility === 'hidden';
    const text = document.querySelector('[data-verdict]');
    const range = document.createRange();
    range.selectNodeContents(text);
    const hit = [...range.getClientRects()].some((r) => r.width && tag.right > r.left && tag.left < r.right && tag.bottom > r.top && tag.top < r.bottom);
    return { hidden, hit, text: text.textContent.slice(0, 20) };
  });
  t.ok('失速の理由文の文字に、部品数の札が掛からない', clash.hidden || !clash.hit, JSON.stringify(clash));
  await t.shot('race-stuck');

  // 左の 2 つが山を越えられない形では、「締める」は何も動かさず、複数箇所の調整が要ると伝える
  const knobs = () => page.locator('[data-knob]').evaluateAll((k) => k.map((x) => x.getAttribute('aria-valuenow')).join());
  await page.locator('[data-knob]').nth(0).focus();
  await page.keyboard.press('End');
  await settled(page);
  const stuckKnobs = await knobs();
  t.ok('左の 2 つを 150 cm にすると、どちらも End の高さ', stuckKnobs.startsWith('150,150'), stuckKnobs);
  await page.locator('[data-tool="driver"]').click();
  await t.until(() => /複数のつまみ|秒縮みました|これがいちばん速い|ゴールに届くように/.test(document.querySelector('[data-verdict]').textContent));
  const driverSays = await t.text('[data-verdict]');
  t.ok('全候補が届かない時は、複数箇所の調整が必要と案内する', /複数のつまみを調整する必要があります/.test(driverSays), driverSays);
  t.ok('その時、つまみは動かず、NaN も出ない', (await knobs()) === stuckKnobs && !/NaN|0 cm/.test(driverSays));
  await settled(page);
  t.ok('そのあとのレースも「届かず」のまま', (await t.text('[data-clock="mine"]')) === '届かず' && (await knobs()) === stuckKnobs);

  await page.locator('[data-slow]').check();
  await page.locator('label:has(input[value="cycloid"])').click();
  const start = Date.now();
  await t.until(() => /着きました/.test(document.querySelector('[data-verdict]').textContent), null, 25000);
  t.ok('¼ の速さで再生される', Date.now() - start > 4000, `${((Date.now() - start) / 1000).toFixed(1)} 秒`);
  await page.locator('[data-slow]').uncheck();
  await page.locator('[data-go]').click();
  await t.until(() => /着きました/.test(document.querySelector('[data-verdict]').textContent), null, 25000);
  t.ok('「転がす」でもう一度走る', /0\.43 秒早く/.test(await t.text('[data-verdict]')));
}

/** 壁の道具。ゆるめる・締める・形を残す */
async function tools(t, touch) {
  const { page } = t;
  await t.home();
  await settled(page);
  const value = () => page.locator('[data-knob]').evaluateAll((k) => k.map((x) => x.getAttribute('aria-valuenow')).join());
  await page.locator('[data-tool="tape"]').click();
  await t.until(() => /壁に残しました/.test(document.querySelector('[data-verdict]').textContent));
  t.ok('テープで形を残せる', (await t.text('[data-tool="tape"]')) === 'はがす');
  const before = await value();
  await page.locator('[data-tool="spanner"]').click();
  await t.until(() => /勝手な形/.test(document.querySelector('[data-verdict]').textContent));
  t.ok('ゆるめるとレールの形が変わる', (await value()) !== before);
  await t.until(() => /着きました|遅れました/.test(document.querySelector('[data-verdict]').textContent), null, 25000);
  t.ok('残した形との差も出る', /壁に残した形(?:より|と同じ速さ)/.test(await t.text('[data-verdict]')), await t.text('[data-verdict]'));
  await t.shot('tools');
  await page.locator('[data-tool="driver"]').click();
  await t.until(() => /秒縮みました|これがいちばん速い/.test(document.querySelector('[data-verdict]').textContent));
  t.ok('締めると、何番目を何 cm 動かして何秒縮んだかが出る', true, await t.text('[data-verdict]'));
  t.ok('寄り道「道具」が記録され、部品箱の数が増える', (await t.found()).includes('tool'));
  await t.until(() => Number(document.querySelector('[data-count]').textContent) >= 1);

  // 3D の鐘と作業灯。画面の大きさで位置が変わるので、反応する所を探して押す
  if (touch) return;
  await t.until(() => /着きました|遅れました/.test(document.querySelector('[data-verdict]').textContent), null, 25000);
  const press = async (left, right, top, bottom) => {
    const { width, height } = page.viewportSize();
    // 揺れる札を押し直す時に Playwright がページを動かすことがある。画面の割合で探すので、先頭へ戻しておく
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    for (let y = top; y <= bottom; y += 0.03)
      for (let x = left; x <= right; x += 0.02) {
        await page.mouse.move(width * x, height * y);
        if (!(await page.locator('[data-race]').evaluate((e) => 'hot' in e.dataset))) continue;
        await page.mouse.click(width * x, height * y);
        return;
      }
  };
  await press(0.68, 0.86, 0.45, 0.7);
  t.ok('鐘を押すと鳴り、記録に残る', /鐘を鳴らした/.test(await t.text('[data-steps]')));
  await press(0.3, 0.5, 0.2, 0.45);
  t.ok('作業灯を押すと、夜になる', (await page.evaluate(() => document.documentElement.dataset.light)) === 'night');
}

/** ページを貫くレール。球、照明、境目のつまみ */
async function journey(t, touch) {
  const { page } = t;
  await t.home();
  const live = () => page.locator('[data-zone][data-live]').count();
  t.ok('はじめは、どの区画も照明が点いていない', (await live()) === 0);
  // 案内の全体が画面に入る前は点かず、入ってから 8 秒だけ読める（先に 10 秒待ってから境目へ行っても消えない）
  const hintState = () =>
    page.evaluate(() => {
      const h = document.querySelector('.edge__hint');
      if (!h) return { gone: true };
      const r = h.getBoundingClientRect();
      return { gone: false, on: h.hasAttribute('data-on'), whole: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth };
    });
  const early = await hintState();
  await page.waitForTimeout(10000);
  const late = await hintState();
  t.ok('最初の画面で案内全体が見えていない間は、10 秒たっても消えず、点きもしない', late.gone === false && (late.whole || late.on === false), JSON.stringify({ early, late }));
  await t.show('[data-zone] .edge', 200);
  await t.until(() => document.querySelector('.edge__hint')?.hasAttribute('data-on'));
  const hint = await page.locator('.edge__hint').boundingBox();
  t.ok(
    '最初の境目に「ここの赤丸でも曲げられます」が出て、画面に収まる',
    /ここの赤丸でも曲げられます/.test(await t.text('.edge__hint')) && hint.x >= 0 && hint.x + hint.width <= page.viewportSize().width,
    JSON.stringify(hint),
  );
  // 赤丸 4 個（半径 13px まで）と案内が重ならない
  const overlap = await page.evaluate(() => {
    const h = document.querySelector('.edge__hint').getBoundingClientRect();
    return [...document.querySelectorAll('[data-zone] .edge')[0].querySelectorAll('.peg:not(.peg--cap)')].map((peg, i) => {
      const c = peg.getBoundingClientRect();
      const x = c.left + c.width / 2;
      const y = c.top + c.height / 2;
      const dx = Math.max(h.left - x, 0, x - h.right);
      const dy = Math.max(h.top - y, 0, y - h.bottom);
      return { i: i + 1, gap: Math.round(Math.hypot(dx, dy)) };
    });
  });
  t.ok('案内は 4 個の赤丸（半径 13px）のどれとも重ならない', overlap.length === 4 && overlap.every((o) => o.gap >= 13), JSON.stringify(overlap));
  const whole = await hintState();
  t.ok('案内全体が画面に入ってから点いている', whole.on === true && whole.whole === true, JSON.stringify(whole));
  await page.waitForTimeout(5500);
  t.ok('全体が見えてから 5 秒後も、案内はまだ読める', (await hintState()).gone === false);
  await t.until(() => !document.querySelector('.edge__hint'), null, 6000);
  t.ok('8 秒たつと、案内は片づき、既読として保存される', (await page.evaluate(() => localStorage.getItem('zrg:hint-edge'))) === '1');
  await page.evaluate(() => localStorage.removeItem('zrg:hint-edge'));
  await t.home();
  await t.show('[data-zone] .edge', 200);
  await t.until(() => document.querySelector('.edge__hint')?.hasAttribute('data-on'));
  await page.locator('[data-zone] .edge').first().click({ position: { x: 4, y: 4 }, force: true });
  await t.until(() => !document.querySelector('.edge__hint'));
  await t.home();
  await page.waitForTimeout(800);
  t.ok('触ると消え、次に開いた時は出ない', (await page.locator('.edge__hint').count()) === 0 && (await page.evaluate(() => localStorage.getItem('zrg:hint-edge'))) === '1');
  const ball = () => page.evaluate(() => {
    const b = document.querySelector('[data-ball]').getBoundingClientRect();
    return { x: b.x, y: b.y };
  });
  const seen = [];
  const total = await page.locator('[data-zone]').count();
  const step = page.viewportSize().height * 0.45;
  const end = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y <= end; y += step) {
    await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), y);
    await page.waitForTimeout(230);
    const b = await ball();
    if (b.y > -40 && b.y < page.viewportSize().height + 40) seen.push(Math.round(b.x));
  }
  t.ok('スクロールの間、球が画面の中をついて来る', seen.length > end / step / 2, `${seen.length} 回`);
  t.ok('球が左右の端を行き来する', Math.min(...seen) < 60 && Math.max(...seen) > page.viewportSize().width - 80);
  await t.until(() => 'in' in document.querySelector('[data-ball]').dataset);
  t.ok('最後は箱に入る', true);
  await page.waitForTimeout(600);
  await t.shot('end');
  t.ok('通った区画の照明が全部点く', (await live()) === total, `${total} 区画`);

  // 途中へ飛んでも、球が追いつく
  await page.locator('.header nav a', { hasText: 'Notes' }).click();
  await t.until(() => {
    const b = document.querySelector('[data-ball]').getBoundingClientRect();
    return Math.abs(document.querySelector('#notes').getBoundingClientRect().top) < 120 && b.y > 0 && b.y < innerHeight;
  });
  t.ok('ページ内リンクで移動しても、球が追いつく', true);
  t.ok('ヘッダーの下線が、球のいる区画を示す', (await page.locator('.header nav a[data-here]').textContent()) === 'Notes');

  // 境目のつまみ
  await t.show('#work-dsh-mobile-ui', 160);
  await page.waitForTimeout(700);
  const hero = await page.locator('[data-knob]').nth(2).getAttribute('aria-valuenow');
  const peg = middle(await page.locator('#work-dsh-mobile-ui [data-peg]').nth(2).evaluate((e) => e.getBoundingClientRect().toJSON()));
  const other = () => page.locator('#notes .edge [data-rail]').first().getAttribute('d');
  const far = await other();
  if (touch) await page.touchscreen.tap(peg.x, peg.y);
  else await t.drag(line(peg, { x: peg.x, y: peg.y - 70 }));
  await page.waitForTimeout(900);
  t.ok('境目のつまみで、主役のレールも曲がる', (await page.locator('[data-knob]').nth(2).getAttribute('aria-valuenow')) !== hero);
  t.ok('離れた境目も、同じ形に曲がる', (await other()) !== far);
  t.ok('寄り道「レール」が記録される', (await t.found()).includes('rail'));
  await t.shot('edge-bent');
  if (touch) {
    // つまみの上から始めたスワイプでも、ページはスクロールする
    const start = await page.evaluate(() => scrollY);
    const at = middle(await page.locator('#work-dsh-mobile-ui [data-peg]').nth(1).evaluate((e) => e.getBoundingClientRect().toJSON()));
    await t.drag(line(at, { x: at.x, y: at.y - 160 }, 10));
    await page.waitForTimeout(500);
    t.ok('つまみの上からでもスクロールできる', (await page.evaluate(() => scrollY)) > start + 60);
  }
}

async function rulerEdge(t) {
  const { page } = t;
  await t.home();
  await t.show('#ruler');
  await page.locator('#ruler canvas[aria-label*="と 1 文字ずつ"]').waitFor();
  await page.locator('#ruler-text').fill('旅');
  await t.until(() => document.querySelector('[data-path]').textContent === '20');
  await page.evaluate(() => document.fonts.ready);
  const canvas = page.locator('#ruler canvas');
  const box = await canvas.boundingBox();
  const center = middle(box);
  await t.drag(line({ x: center.x - 62, y: center.y + 6 }, { x: box.x + box.width - 8, y: center.y }));
  await t.shot('edge');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-save]').click()]);
  const png = readFileSync(await download.path());
  writeFileSync(`${SHOTS}/ruler-edge.png`, png);
  // 右端に寄せた 1 節の中央だけを見る。目盛りと留め具の黒は数えない
  const ink = await canvas.evaluate(async (el, bytes) => {
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const copy = document.createElement('canvas');
    copy.width = image.width;
    copy.height = image.height;
    copy.getContext('2d').drawImage(image, 0, 0);
    return [el, copy].map((c) => {
      const { data } = c.getContext('2d').getImageData(c.width * 0.68, c.height * 0.46, c.width * 0.13, c.height * 0.08);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 80 && data[i + 3] > 240) count++;
      }
      return count;
    });
  }, new Uint8Array(png));
  t.ok('右端へ引いても画面と PNG に「旅」が残る', ink.every((count) => count > 20), ink.join(' / '));

  await page.locator('#ruler-text').fill('旅行');
  await page.locator('#ruler-fold').fill('20');
  await t.until(() => document.querySelector('[data-gap]').textContent === '38');
  await t.drag(line({ x: center.x + 122, y: center.y + 19 }, { x: center.x, y: center.y + 19 }, 16));
  await t.shot('center');
  t.ok('右端を中央まで引いて曲げられる', Number(await t.text('[data-gap]')) < 30, await t.text('[data-gap]'));

  await page.locator('#ruler-fold').fill('0');
  await t.until(() => document.querySelector('[data-gap]').textContent === '40');
  await t.drag(line({ x: center.x + 120, y: center.y }, { x: box.x + 8, y: center.y }, 16));
  await t.shot('left');
  t.ok('左端へ引いてもまっすぐな 2 節が重ならない', (await t.text('[data-gap]')) === '40', await t.text('[data-gap]'));
}

async function rulerRotate(t) {
  const { page } = t;
  await t.home();
  await t.show('#ruler');
  const canvas = page.locator('.ruler canvas');
  await page.locator('#ruler canvas[aria-label*="と 1 文字ずつ"]').waitFor();
  await page.locator('#ruler-text').fill('旅行');
  await page.locator('#ruler-fold').fill('20');
  await page.evaluate(() => document.fonts.ready);
  await t.until(() => document.querySelector('[data-gap]').textContent === '38');
  await page.waitForTimeout(1500);
  const { x, y, width, height } = await canvas.boundingBox();
  const from = { x: x + width - 50, y: y + height / 2 + 20 };
  await t.drag(line(from, { x: x + width / 2, y: y + height / 2 }, 10), 500);
  await page.waitForTimeout(2500);
  const gap = await t.text('[data-gap]');
  t.ok('右端を曲げて尺が縮む', Number(gap) < 38, `38 → ${gap} cm`);
  const image = () => canvas.evaluate((c) => c.toDataURL());
  const bent = await image();
  await t.shot('bent');
  await page.setViewportSize({ width: 844, height: 390 });
  await t.until((w) => document.querySelector('.ruler canvas').width > w, width);
  await t.show('#ruler');
  await t.shot('wide');
  const wide = await t.text('[data-gap]');
  await page.setViewportSize({ width: 390, height: 844 });
  await t.show('#ruler');
  await t.shot('back');
  const back = await t.text('[data-gap]');
  t.ok('縦横を切り替えても曲げた形を保つ', wide === gap && back === gap && (await image()) === bent, `${gap} → ${wide} → ${back} cm`);
}

async function rulerRestore(t, animate = false) {
  const { page } = t;
  await t.home();
  await t.show('#ruler');
  await t.until(() => document.querySelector('[data-gap]').textContent);
  await page.evaluate(() => document.fonts.ready);
  const canvas = page.locator('.ruler canvas');
  const { x, y, height } = await canvas.boundingBox();
  const from = { x: x + 40, y: y + height / 2 + 30 };
  const initial = await t.text('[data-gap]');
  if (animate) await t.drag(line(from, { x: from.x + 265, y: from.y - 120 }, 1));
  else await t.drag(line(from, { x: from.x + 180, y: from.y + 55 }, 8));
  const gap = await t.text('[data-gap]');
  t.ok('左端を曲げて端から端までの長さが変わる', gap !== initial, `${initial} → ${gap} cm`);
  const image = () => canvas.evaluate((c) => c.toDataURL());
  const bent = await image();
  await t.shot('bent');
  await page.locator('[data-measure]').click();
  await t.until(() => /レースの計算では/.test(document.querySelector('[data-ruler-note]').textContent));
  // 同じ曲げ方を再現できるよう、戻すときだけアニメーションを有効にする。
  if (animate) await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('[data-measure]').click();
  await t.until((value) => document.querySelector('.ruler canvas').toDataURL() === value, bent, 5000);
  await t.shot('restored');
  const restored = await t.text('[data-gap]');
  t.ok('測定前の折れ尺の形に戻る', restored === gap && (await image()) === bent, `${gap} → ${restored} cm`);
}

async function ruler(t, touch) {
  const { page } = t;
  await page.addInitScript(probes);
  await t.home();
  await t.show('#about', 0);
  await t.until(() => document.querySelector('[data-rate]').textContent);
  const folded = Number(await t.text('[data-rate]'));
  t.ok('球が届くまで、折れ尺はたたまれている', folded > 6, String(folded));
  await t.show('#ruler');
  const rate = () => t.text('[data-rate]').then(Number);
  const still = () =>
    page.evaluate(async () => {
      const read = () => document.querySelector('[data-gap]').textContent;
      for (let i = 0, last = ''; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 150));
        if (read() === last) return;
        last = read();
      }
    });
  await t.until(() => 'live' in document.querySelector('#about').dataset);
  await still();
  const first = await rate();
  t.ok('球が届くと伸びる', first < folded * 0.6, `${folded} → ${first}`);
  await t.shot('ruler');
  const defaultNote = await t.text('[data-ruler-note]');
  await page.locator('#ruler-fold').fill('80');
  await t.until((r) => Number(document.querySelector('[data-rate]').textContent) > r * 1.3, first);
  t.ok('「たたむ」で寄り道率が上がる', true, `${first} → ${await rate()}`);

  await page.locator('[data-measure]').click();
  // 尺が止まると、読み取った値と計算の値が並んで出る
  await t.until(() =>
    document.querySelector('[data-ruler-note]').textContent.includes(`${document.querySelector('[data-rate]').textContent} 倍、レースの計算では 1.29 倍`),
  );
  const measured = await rate();
  t.ok('レールを測ると、レースの 1.29 倍より少し短く出る', measured > 1.2 && measured <= 1.29, String(measured));
  t.ok('測った値と計算の値を、並べて説明する', true);
  await t.shot('ruler-measure');
  await page.locator('[data-measure]').click();
  t.ok('元の形に戻すと案内も戻る', (await t.text('[data-ruler-note]')) === defaultNote);

  // 1 文字・2 文字でも、測定が完了条件に届いて描画が止まる
  for (const text of ['寄', '寄り']) {
    await page.locator('#ruler-text').fill(text);
    await page.locator('[data-measure]').click();
    await t.until(() => /レースの計算では/.test(document.querySelector('[data-ruler-note]').textContent), null, 8000);
    await page.waitForTimeout(400);
    const before = await page.evaluate(() => window.__probe.total);
    await page.waitForTimeout(900);
    const frames = (await page.evaluate(() => window.__probe.total)) - before;
    t.ok(`折れ尺が「${text}」だけでも、測定が終わって描画が止まる`, frames <= 3, `${frames} フレーム`);
    await page.locator('[data-measure]').click();
  }

  await page.locator('#ruler-text').fill('旅行');
  await page.locator('#ruler-fold').fill('20');
  await page.locator('[data-measure]').click();
  await t.until(() => /レースの計算では/.test(document.querySelector('[data-ruler-note]').textContent));
  await page.locator('#ruler-fold').fill('80');
  await page.locator('#ruler-text').fill('旅');
  await t.until(() => document.querySelector('[data-rate]').textContent === '1.00');
  const note = await t.text('[data-ruler-note]');
  t.ok('「たたむ」で測定を解除すると案内も戻る', note === defaultNote, note);

  await page.locator('#ruler-text').fill('寄り道');
  await t.until(() => document.querySelector('[data-path]').textContent === '60');
  t.ok('文字を変えると節の数が変わる', true);
  t.ok('頭の 1 文字が球に入る', (await t.text('[data-mark]')) === '寄');
  t.ok('書いた言葉がシャッターに入る', (await t.text('[data-stencil]')) === '寄り道');
  await page.locator('#ruler-fold').fill('10');
  await still();
  const canvas = page.locator('.ruler canvas');
  await canvas.scrollIntoViewIfNeeded();
  const c = await canvas.boundingBox();
  const gap = await t.text('[data-gap]');
  const from = middle(c);
  const scrolled = await page.evaluate(() => scrollY);
  // 真ん中の節をつかんで動かす
  await t.drag(line(from, { x: from.x + 40, y: from.y + 90 }, 8), 250);
  t.ok('折れ尺をつまむ間はページが動かない', (await page.evaluate(() => scrollY)) === scrolled);
  await page.waitForTimeout(200);
  t.ok('折れ尺をつまんで曲げられる', (await t.text('[data-gap]')) !== gap, `端から端まで ${gap} → ${await t.text('[data-gap]')} cm`);
  await t.shot('ruler-bent');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-save]').click()]);
  t.ok('PNG を保存できる', download.suggestedFilename() === 'zrg-ruler.png');

  // 歯車。1 つ回すと 3 つとも回る
  await t.show('#gears', 0);
  await page.waitForTimeout(500);
  const turns = () => page.locator('[data-gear]').evaluateAll((g) => g.map((x) => Number(x.getAttribute('transform').match(/rotate\((-?[\d.]+)/)[1])));
  const g0 = await turns();
  // 歯の先のあたりをつかむ。隙間に当たっても回せる
  const gear = await page.locator('[data-gear="0"] .gear__hit').evaluate((e) => {
    const m = e.getScreenCTM();
    return { x: m.e, y: m.f, r: Number(e.getAttribute('r')) * Math.hypot(m.a, m.b) };
  });
  await t.drag(line({ x: gear.x - gear.r * 0.95, y: gear.y }, { x: gear.x, y: gear.y - gear.r * 0.6 }, 6));
  const g1 = await turns();
  const [a, b, d] = g1.map((v, i) => v - g0[i]);
  t.ok('歯車が歯数の比で、互い違いに回る', Math.abs(a) > 5 && Math.abs(b / a + 14 / 20) < 0.03 && Math.abs(d / a - 1) < 0.03, `${a.toFixed(0)}° ${b.toFixed(0)}° ${d.toFixed(0)}°`);
  await t.shot('gears');

  // 取っ手を持てなくても、通常のボタンで押せる。説明は歯車のすぐ下にある
  const order = await page.evaluate(() => {
    const svg = document.querySelector('.gears > svg').getBoundingClientRect();
    const note = document.querySelector('.gears__note').getBoundingClientRect();
    const first = document.querySelector('.gears ul').getBoundingClientRect();
    return { below: note.top >= svg.bottom - 1, before: note.bottom <= first.top + 1 };
  });
  t.ok('「歯車をひと押しすると下の模型も回ります」が、歯車のすぐ下・説明の前にある', order.below && order.before, JSON.stringify(order));
  const before = await turns();
  await page.locator('[data-gear-push]').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  const after = await turns();
  t.ok('ボタンだけで歯車が回る', after.some((v, i) => Math.abs(v - before[i]) > 3), after.join());
}

async function shutter(t, touch) {
  const { page } = t;
  await page.addInitScript(() => localStorage.setItem('zrg:words', 'ガレージ当番'));
  await page.addInitScript(probes);
  await t.home();
  const y = () => page.locator('.shutter__door').evaluate((e) => Math.round(e.getBoundingClientRect().y));
  const size = page.viewportSize();
  const tab = middle(await page.locator('[data-pull]').boundingBox());

  // 途中まで引いて離すと、戻る
  await t.drag(line(tab, { x: tab.x, y: tab.y + size.height * 0.12 }));
  await t.until(() => !document.querySelector('.shutter').open);
  t.ok('少し引いて離すと、シャッターは戻る', true);
  // しっかり引くと閉まる
  await t.drag(line(tab, { x: tab.x, y: tab.y + size.height * 0.6 }, 10));
  await t.until(() => document.querySelector('.shutter').matches(':modal') && document.querySelector('.shutter__door').getBoundingClientRect().y === 0);
  t.ok('取っ手を引くと、シャッターが閉まる', true);
  t.ok('書いた名前が吹き付けてある', (await t.text('[data-stencil]')) === 'ガレージ当番');
  const door = await page.locator('.shutter canvas').boundingBox();
  t.ok('シャッターが画面を覆う', door.y === 0 && door.width === size.width, `y=${door.y}`);
  await page.mouse.move(door.width * 0.25, door.height * 0.3);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++)
    await page.mouse.move(door.width * (0.25 + i * 0.04), door.height * (0.3 + (i % 2) * 0.12), { steps: 3 });
  await page.waitForTimeout(700);
  await page.mouse.up();
  const paint = (points) =>
    page.evaluate((points) => {
      const c = document.querySelector('.shutter canvas');
      const copy = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d');
      copy.drawImage(c, 0, 0);
      const d = copy.getImageData(0, 0, c.width, c.height).data;
      if (points) return points.map(({ x, y }) => d[4 * (Math.floor(y * c.height) * c.width + Math.floor(x * c.width)) + 3]);
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
      return n;
    }, points);
  t.ok('スプレーで描ける', (await paint()) > 2000, `${await paint()} 画素`);
  await t.shot('shutter');
  if (touch) {
    await page.locator('.shutter [data-wipe]').click();
    const peak = [{ x: 0.15, y: 0.62 }, { x: 0.5, y: 0.24 }, { x: 0.85, y: 0.62 }];
    await t.drag(peak.map(({ x, y }) => ({ x: x * size.width, y: y * size.height })));
    t.ok('山形の両端と頂点に塗料がある', (await paint(peak)).every(Boolean));
    const marks = [];
    for (const viewport of [{ width: size.height, height: size.width }, size]) {
      await page.setViewportSize(viewport);
      await t.until(({ width, height }) => {
        const c = document.querySelector('.shutter canvas');
        return c.width === width * devicePixelRatio && c.height === height * devicePixelRatio;
      }, viewport);
      marks.push(await paint(peak));
      await t.shot(`shutter-${viewport.width}`);
    }
    t.ok('横向きでも縦に戻しても山形の両端と頂点が残る', marks.flat().every(Boolean), JSON.stringify(marks));
  }
  await page.locator('.can').nth(1).click();
  await page.locator('.shutter [data-wipe]').click();
  t.ok('落書きを消せる', (await paint()) === 0);
  // 下端の棒を持ち上げる
  const bar = middle(await page.locator('[data-lift]').boundingBox());
  await t.drag(line(bar, { x: bar.x, y: bar.y - size.height * 0.5 }, 10));
  await t.until(() => !document.querySelector('.shutter').open);
  t.ok('棒を持ち上げると開き、夜になる', (await page.evaluate(() => document.documentElement.dataset.light)) === 'night');
  await page.waitForTimeout(500);
  await t.shot('night');

  await page.locator('[data-shutter-close]').click();
  await t.until(() => document.querySelector('.shutter__door').getBoundingClientRect().y === 0);
  await page.waitForTimeout(100);
  await page.keyboard.press('Escape');
  await t.until(() => !document.querySelector('.shutter').open);
  t.ok('ボタンで閉め、Esc で開けると昼に戻る', (await page.evaluate(() => document.documentElement.dataset.light)) === 'day');
  t.ok('閉じたあと、元のボタンにフォーカスが戻る', await page.evaluate(() => document.activeElement.matches('[data-shutter-close]')));
  t.ok('寄り道「シャッター」が記録される', (await t.found()).includes('shutter'));
  await page.evaluate(() => localStorage.setItem('zrg:light', 'night'));
  await page.reload();
  t.ok('夜の設定が次の表示にも残る', (await page.evaluate(() => document.documentElement.dataset.light)) === 'night');
  t.ok('ドアの位置が画面の外にある', (await y()) < 0 || !(await page.locator('.shutter').evaluate((e) => e.open)));

  // 長押しで描画の予約が増えない。押している間は最大 1、押したまま Esc で閉じれば 0
  await page.locator('[data-shutter-close]').click();
  await t.until(() => document.querySelector('.shutter').matches(':modal') && document.querySelector('.shutter__door').getBoundingClientRect().y === 0);
  await page.waitForTimeout(150);
  const spot = { x: size.width * 0.5, y: size.height * 0.4 };
  await page.mouse.move(spot.x, spot.y);
  await page.mouse.down();
  await t.until(() => window.__probe.sprayRan >= 120, null, 30000);
  const held = await page.evaluate(() => ({ peak: window.__probe.sprayPeak, now: window.__sprayPending(), ran: window.__probe.sprayRan }));
  t.ok('同じ所を長押ししても、描画の予約は同時に 1 本まで', held.peak <= 1 && held.now === 1, `${held.ran} 回描いて、最大 ${held.peak} 本`);
  await page.keyboard.press('Escape');
  await t.until(() => !document.querySelector('.shutter').open);
  await page.waitForTimeout(150);
  const closed = await page.evaluate(() => ({ now: window.__sprayPending(), ran: window.__probe.sprayRan }));
  await page.waitForTimeout(300);
  t.ok('押したまま Esc で閉じると、予約が 0 になり描画も止まる', closed.now === 0 && (await page.evaluate(() => window.__probe.sprayRan)) === closed.ran, JSON.stringify(closed));
  await page.mouse.up();
  void touch;
}

async function spill(t) {
  const { page } = t;
  await page.addInitScript(() => localStorage.setItem('zrg:found', 'rail,ruler,phone,btw'));
  await t.home();
  t.ok('前に見つけた寄り道が、部品箱に残っている', (await t.text('[data-count]')) === '4');
  await page.locator('[data-sound]').click();
  t.ok('音のボタンが入る', (await page.locator('[data-sound]').getAttribute('aria-pressed')) === 'true');
  await page.locator('[data-sound]').click();
  await t.show('#work-dsh-mobile-ui');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.type('zigzag');
  await page.waitForSelector('.spill');
  await page.waitForTimeout(2400);
  await t.shot('spill');
  t.ok('zigzag と打つと、箱の球が落ちる', true);
  await page.waitForSelector('.spill', { state: 'detached', timeout: 25000 });
  t.ok('球は自然に片づく', true);
  await t.show('.footer');
  await t.until(() => 'docked' in document.querySelector('[data-parts]').dataset);
  t.ok('本物の箱が見えると、隅の箱はしまわれる', true);
  await page.locator('[data-spill]').click();
  t.ok('フッターの箱からも球が出る', (await page.waitForSelector('.spill')) !== null);
}

async function orrery(t) {
  const { page } = t;
  await t.home();
  await t.show('[data-orrery]');
  if (t.touch) {
    await page.waitForSelector('[data-orrery][data-live]');
    const view = await page.locator('[data-view]').boundingBox();
    const x = view.x + view.width / 2;
    const y = view.y + view.height / 2;
    const top = await page.evaluate(() => scrollY);
    await t.drag([{ x, y }, { x, y: y - 130 }], 200);
    await t.until((top) => scrollY > top, top);
    t.ok('縦スクロールでは天体模型を回したことにならない', !(await t.found()).includes('orrery'));
    await t.show('[data-orrery]');
  }
  await t.until(() => document.querySelector('[data-orrery]').dataset.done === '16/16', null, 45000);
  t.ok('天体模型が 16 サンプルまで描けて止まる', true);
  await t.shot('work-orrery');
  // 入力後、実際に積算用バッファに描いた大きさを記録する
  await page.evaluate(() => {
    const gl = document.querySelector('.orrery canvas').getContext('webgl2');
    const viewport = gl.viewport.bind(gl);
    const bind = gl.bindFramebuffer.bind(gl);
    let target = false;
    window.traceSizes = [];
    gl.bindFramebuffer = (type, buffer) => {
      target = !!buffer;
      bind(type, buffer);
    };
    gl.viewport = (x, y, w, h) => {
      if (target) window.traceSizes.push([w, h]);
      viewport(x, y, w, h);
    };
  });
  await page.locator('#o-frame').fill('0');
  await page.locator('#o-samples').fill('0');
  await page.locator('#o-shutter').fill('50');
  await page.locator('#o-gate').fill('50');
  const command = await t.text('[data-command]');
  t.ok(
    'スライダーがコマンドに反映される',
    command === 'build/mfr --size 960x540 --samples 1 --exposures 3 --shutter 0.5 --gate 0,0,0.5 out/orbit out/frames 0',
    command,
  );
  const view = await page.locator('[data-view]').boundingBox();
  await page.mouse.move(view.x + 60, view.y + 60);
  await page.mouse.down();
  await page.mouse.move(view.x + 60 + view.width / 4, view.y + 60, { steps: 4 });
  await page.waitForTimeout(200);
  await page.mouse.up();
  t.ok('絵をなぞるとフレームが進む', Math.abs(Number(await t.text('[data-out="frame"]')) - 45) <= 2, await t.text('[data-out="frame"]'));
  t.ok('寄り道「天体模型」が記録される', (await t.found()).includes('orrery'));
  await t.until(() => document.querySelector('[data-orrery]').dataset.done === '3/3', null, 25000);
  const sizes = await page.evaluate(() => window.traceSizes);
  t.ok('操作中は縮小し、静止後は 720×405 で 3 枚を積算する',
    sizes.some(([w, h]) => w < 720 && h < 405 && w * 9 === h * 16) &&
    sizes.length >= 4 && sizes.slice(-3).every(([w, h]) => w === 720 && h === 405), JSON.stringify(sizes));
  await page.locator('[data-real]').check();
  t.ok('実物の PNG に切り替わる', (await t.text('[data-label]')) === 'mfr で描いた実物');
  await page.waitForTimeout(150);
  await t.shot('work-orrery-real');
  await orreryLights(t);
}

/** 実物の画像は、昼は昼用・夜は夜用の 1 枚だけが見え、どちらも読み込めていて、切り替えても大きさが変わらない */
async function orreryLights(t) {
  const { page } = t;
  const images = () =>
    page.evaluate(() => {
      const view = document.querySelector('.orrery__view');
      const read = (kind) => {
        const img = view.querySelector(`img[data-real-${kind}]`);
        const box = img.getBoundingClientRect();
        return { shown: getComputedStyle(img).visibility === 'visible', loaded: img.complete && img.naturalWidth > 0, src: img.currentSrc, alt: img.alt, w: Math.round(box.width), h: Math.round(box.height) };
      };
      const box = view.getBoundingClientRect();
      return { day: read('day'), night: read('night'), w: Math.round(box.width), h: Math.round(box.height) };
    });
  const light = async (night) => {
    await page.evaluate((night) => {
      document.documentElement.dataset.light = night ? 'night' : 'day';
      document.dispatchEvent(new CustomEvent('zrg:light'));
    }, night);
    await page.waitForTimeout(150);
  };
  await t.show('[data-orrery]');
  await page.locator('[data-orrery] img[data-real-day]').evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
  await t.until(() => [...document.querySelectorAll('.orrery__view img')].every((i) => i.complete && i.naturalWidth > 0));
  const day = await images();
  await light(true);
  const night = await images();
  await t.shot('work-orrery-real-night');
  t.ok('昼は昼用の実物の画像だけが見える', day.day.shown && !day.night.shown);
  t.ok('夜は夜用の実物の画像だけが見える', night.night.shown && !night.day.shown);
  t.ok('昼用・夜用の実物の画像がどちらも読み込めている', day.day.loaded && day.night.loaded, `${day.day.src} / ${day.night.src}`);
  t.ok('昼用と夜用は別の画像で、夜用は orrery-night から作られる', day.day.src !== day.night.src && /orrery-night/.test(day.night.src), day.night.src);
  t.ok('昼夜で説明文が違い、夜用には「夜」とある', day.day.alt !== day.night.alt && day.night.alt.includes('夜') && !day.day.alt.includes('夜'));
  t.ok('昼夜を切り替えても、絵の枠と 2 枚の画像の大きさが変わらない', JSON.stringify([day.w, day.h, day.day.w, day.day.h, day.night.w, day.night.h]) === JSON.stringify([night.w, night.h, night.day.w, night.day.h, night.night.w, night.night.h]) && day.day.w === day.night.w && day.day.h === day.night.h, JSON.stringify([day, night]));
  t.ok('夜でも実物の見比べがオンのまま、ラベルは実物を指す', (await t.text('[data-label]')) === 'mfr で描いた実物' && (await page.locator('[data-orrery]').getAttribute('data-real-on')) !== null);
  await light(false);
  const back = await images();
  t.ok('昼へ戻すと、昼用の画像だけが見える', back.day.shown && !back.night.shown);
  // 見比べをはずすと、描き直しが昼夜の絵で出る（夜は光源が真ん中の球になる）
  await page.locator('[data-real]').uncheck();
  await light(true);
  await page.waitForTimeout(250);
  t.ok('夜に見比べをはずしても、近似の絵（canvas）が見える', (await page.locator('.orrery canvas').evaluate((e) => getComputedStyle(e).opacity)) === '1');
  await light(false);
}

async function plugins(t) {
  const { page } = t;
  await t.home();
  // スマホ
  await t.show('[data-phone]');
  await page.waitForTimeout(1900);
  const phone = page.locator('[data-phone]');
  const isOpen = () => phone.evaluate((e) => e.hasAttribute('data-open'));
  const isKeys = () => phone.evaluate((e) => e.hasAttribute('data-keys'));
  const isZoom = () => phone.evaluate((e) => e.hasAttribute('data-zoom'));
  t.ok('見本の上の案内は短く、1 文にまとまっている', (await t.text('[data-phone-say]')) === '入力欄を押すとオンとオフを比べられます' && /見本です。左上を押すと/.test(await t.text('.phone-bench__note')));
  const screen = await page.locator('[data-screen]').boundingBox();
  await page.locator('[data-screen]').click({ position: { x: screen.width / 2, y: 280 } });
  await page.waitForTimeout(200);
  t.ok('画面をタップしても開かない', !(await isOpen()));
  await page.locator('[data-fab]').click();
  await page.waitForTimeout(500);
  t.ok('左上のボタンで開く', await isOpen());
  t.ok('見つけた寄り道が、スマホのサイドバーに並ぶ', /スマホの見本を操作した/.test(await t.text('[data-sessions]')));
  await page.waitForTimeout(500);
  await t.shot('work-phone-open');
  const veil = await page.locator('[data-veil]').boundingBox();
  await page.locator('[data-veil]').click({ position: { x: veil.width - 16, y: veil.height / 2 } });
  t.ok('暗い部分を押すと閉じる', !(await isOpen()));
  t.ok('背景タップで閉じたあと、フォーカスは開閉ボタンへ戻る', await page.evaluate(() => document.activeElement.matches('[data-fab]')));
  // 通知の消えるのを待たずに、同じ位置を続けて押せる
  const onFab = () =>
    page.evaluate(() => {
      const b = document.querySelector('[data-fab]').getBoundingClientRect();
      return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('[data-fab]') !== null;
    });
  t.ok('開閉ボタンの中央に、通知などが重ならない', await onFab());
  await page.locator('[data-fab]').click();
  t.ok('もう一度ボタンで開く（初回の通知を待たずに）', await isOpen());
  t.ok('開いている間、裏の入力ボタン・本文は inert', await page.evaluate(() => ['[data-composer]', '.phone__main', '.phone__keys'].every((q) => document.querySelector(q).inert)));
  t.ok('開いている間も、開閉ボタンの上に通知が重ならない', await onFab());
  for (let i = 0; i < 8; i++) await page.keyboard.press('Tab');
  const reached = await page.evaluate(() => [...document.querySelectorAll('[data-composer], .phone__keys')].some((e) => e.contains(document.activeElement)));
  t.ok('開いたまま Tab を押しても、裏の入力ボタンに移らない', !reached);
  await page.locator('[data-fab]').focus();
  await page.keyboard.press('Escape');
  t.ok('Esc で閉じる', !(await isOpen()));
  t.ok('Esc で閉じたあと、フォーカスは開閉ボタンにある', await page.evaluate(() => document.activeElement.matches('[data-fab]')));
  t.ok('閉じたあとは、裏の入力ボタンを使える', await page.evaluate(() => !document.querySelector('[data-composer]').inert));
  const toast = await page.evaluate(() => getComputedStyle(document.querySelector('[data-toast]')).opacity);
  t.ok('達成の通知は画面に重ねず、読み上げにだけ出す', toast === '0' && /寄り道 \d+ \/ 12/.test(await t.text('[data-toast]')), toast);
  await page.locator('[data-composer]').click();
  await page.waitForTimeout(600);
  const place = async () => {
    const a = await page.locator('[data-composer]').boundingBox();
    const k = await page.locator('.phone__keys').boundingBox();
    return a.y + a.height <= k.y + 3;
  };
  t.ok('入力欄がキーボードの上に出る', await place());
  t.ok('入れたままなら、画面は拡大されない', !(await isZoom()));
  await page.locator('[data-composer]').click();
  await page.waitForTimeout(400);
  t.ok('もう一度押すと、キーボードがしまう', !(await isKeys()));
  await page.locator('.phone-bench .switch').click();
  await page.waitForTimeout(900);
  const wide = await page.evaluate(() => {
    const app = document.querySelector('[data-app]').getBoundingClientRect();
    return Math.round(app.right - document.querySelector('[data-screen]').getBoundingClientRect().right);
  });
  t.ok('外すと、画面がスマホの枠からはみ出す', wide > 300, `${wide}px`);
  await t.noOverflow('はみ出した時のページ');
  await t.shot('work-phone-off');
  await page.locator('[data-composer]').click();
  await page.waitForTimeout(700);
  const zoomed = await page.locator('[data-app]').evaluate((e) => parseFloat(getComputedStyle(e).scale));
  t.ok('外したまま押すと、画面が勝手に拡大される', (await isZoom()) && zoomed > 1.2, `scale ${zoomed.toFixed(2)}`);
  const hidden = await page.evaluate(() => {
    const a = document.querySelector('[data-composer]').getBoundingClientRect();
    const hit = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2);
    return Boolean(hit && hit.closest('.phone__keys'));
  });
  t.ok('外したまま押すと、入力欄がキーボードの下に隠れる', hidden && (await isKeys()));
  await t.shot('work-phone-zoom');
  await page.locator('.phone__keys').click({ position: { x: 20, y: 20 } });
  await page.waitForTimeout(400);
  t.ok('キーボードを押すと、拡大も収まる', !(await isKeys()) && !(await isZoom()));
  await page.locator('.phone-bench .switch').click();

  // 横からの質問。答えは、このページで起きたことから作る
  await t.show('[data-btw]');
  await page.waitForTimeout(800);
  const steps = await t.text('[data-steps]');
  t.ok('このページで起きたことが、作業の記録に並ぶ', /プラグインを/.test(steps), steps.slice(-40));
  t.ok('球の進み具合が、棒に出る', (await page.locator('[data-progress]').evaluate((e) => e.value)) > 20);
  const done = () => t.until(() => /。$/.test(document.querySelector('[data-answer]').textContent));
  await page.locator('[data-ask="where"]').click();
  await done();
  await page.waitForTimeout(300);
  t.ok('球の場所を答える', /「dsh-btw-local」のところにいます/.test(await t.text('[data-answer]')), await t.text('[data-answer]'));
  await page.locator('[data-ask="next"]').click();
  await t.until(() => /個まわりました。$/.test(document.querySelector('[data-answer]').textContent));
  t.ok('まだの寄り道を答える', /「レールを曲げる」/.test(await t.text('[data-answer]')), await t.text('[data-answer]'));
  t.ok('質問しても、会話の履歴は 1 件のまま', (await t.text('[data-history]')) === '1' && (await t.text('[data-asked]')) === '2');
  await t.shot('work-btw');
  await page.locator('[data-close]').click();
  t.ok('パネルを閉じられる', await page.locator('[data-panel]').isHidden());
  // 履歴が 6 件並んだ状態で、どの質問でも回答の末尾と「閉じる」が枠の中に収まり、閉じてもう一度聞ける
  t.ok('履歴が 6 件並んでいる', (await page.locator('[data-steps] li').count()) === 6);
  for (const ask of ['where', 'next', 'straight', 'where']) {
    await page.locator(`[data-ask="${ask}"]`).click();
    // 打ち終わる（400 ms 変わらない）まで待つ
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-answer]');
        const same = el.__last === el.textContent && el.textContent.endsWith('。');
        el.__last = el.textContent;
        return same;
      },
      null,
      { polling: 400, timeout: 15000 },
    );
    const fit = await page.evaluate(() => {
      const w = document.querySelector('.btw__window').getBoundingClientRect();
      const c = document.querySelector('[data-close]').getBoundingClientRect();
      const a = document.querySelector('[data-answer]').getBoundingClientRect();
      const hit = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2);
      return { inside: c.bottom <= w.bottom + 0.5 && a.bottom <= w.bottom + 0.5 && c.top >= w.top, hit: hit?.closest('[data-close]') !== null, win: w.height, close: c.bottom - w.bottom };
    });
    t.ok(`/btw「${ask}」の回答末尾と「閉じる」が枠内に収まり、押せる`, fit.inside && fit.hit, JSON.stringify(fit));
    await page.locator('[data-close]').click();
    t.ok('閉じると元の表示へ戻る', await page.locator('[data-panel]').isHidden());
  }

  // 字形
  await t.show('[data-glyphs]');
  await page.waitForTimeout(1800);
  await page.locator('[data-wipe][type="range"]').focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowLeft');
  t.ok('矢印キーで境目が動く', parseFloat(await page.locator('[data-glyphs]').evaluate((e) => e.style.getPropertyValue('--at'))) === 36);
  const at = () => page.locator('[data-glyphs]').evaluate((e) => parseFloat(e.style.getPropertyValue('--at')));
  const sheetBox = await page.locator('.glyphs__sheet').boundingBox();
  const lineBox = await page.locator('.glyphs__line').boundingBox();
  await t.drag([{ x: lineBox.x + lineBox.width / 2, y: sheetBox.y + sheetBox.height / 2 }, { x: sheetBox.x + sheetBox.width * 0.72, y: sheetBox.y + sheetBox.height / 2 }]);
  await page.waitForTimeout(300);
  t.ok('境目のラインを直接つかんで動かせる', Math.abs((await at()) - 72) <= 2, String(await at()));
  t.ok('ドラッグに合わせて input の値も合う', Number(await page.locator('[data-wipe][type="range"]').inputValue()) === Math.round(await at()), await page.locator('[data-wipe][type="range"]').inputValue());
  const knobBox = await page.locator('.glyphs__knob').boundingBox();
  await t.drag([{ x: knobBox.x + knobBox.width / 2, y: knobBox.y + knobBox.height / 2 }, { x: sheetBox.x + sheetBox.width * 0.25, y: sheetBox.y + sheetBox.height }]);
  await page.waitForTimeout(300);
  t.ok('下の丸をつかんでも境目を動かせる', Math.abs((await at()) - 25) <= 2, String(await at()));
  await page.locator('.glyphs__sheet').click({ position: { x: sheetBox.width * 0.85, y: sheetBox.height * 0.3 } });
  await page.waitForTimeout(300);
  t.ok('シートのタップでも境目が動く', Math.abs((await at()) - 85) <= 2, String(await at()));
  await t.drag([{ x: sheetBox.x + sheetBox.width * 0.5, y: sheetBox.y + sheetBox.height * 0.5 }, { x: sheetBox.x + sheetBox.width * 0.2, y: sheetBox.y + sheetBox.height * 0.5 }]);
  await page.waitForTimeout(300);
  t.ok('シートを横へなぞっても境目が動く', Math.abs((await at()) - 20) <= 2, String(await at()));
  // 字の描画部から始めて横へなぞる連続操作（子要素が暗黙にキャプチャを持つ経路）。シートへ移した後も最後まで追従する
  await page.evaluate(() => addEventListener('pointerdown', (e) => (window.__pid = e.pointerId), true));
  await page.locator('[data-wipe][type="range"]').focus();
  await page.keyboard.press('Home');
  await page.waitForTimeout(300);
  const onGlyph = () =>
    page.evaluate(() => {
      const sheet = document.querySelector('.glyphs__sheet');
      const b = sheet.getBoundingClientRect();
      const line = document.querySelector('.glyphs__line').getBoundingClientRect();
      const found = [];
      for (let ix = 3; ix <= 97; ix++)
        for (const fy of [0.5, 0.35, 0.65, 0.2, 0.8]) {
          const x = b.left + (b.width * ix) / 100;
          const y = b.top + b.height * fy;
          const el = document.elementFromPoint(x, y);
          // 字の描画部分（path）で、ラインとも丸とも重ならない点
          if (el?.tagName === 'path' && el.closest('.glyphs__sheet') && Math.abs(x - (line.left + line.width / 2)) > 30) found.push({ x, y, ix });
        }
      return { found, left: b.left, width: b.width, top: b.top, height: b.height };
    });
  const field = await onGlyph();
  t.ok('字の描画部分がヒット対象になっている', field.found.length >= 3, `${field.found.length} 点`);
  const row = field.found.filter((p) => p.y === field.found[0].y);
  const startPoint = row[0];
  const endPoint = row[row.length - 1];
  t.ok('始点と終点の間に十分な幅がある', endPoint.x - startPoint.x > field.width * 0.3, `${Math.round(endPoint.x - startPoint.x)}px`);
  const sheetPercent = (x) => ((x - field.left) / field.width) * 100;
  const pen = await t.pen();
  const track = [];
  const nudges = 8;
  await pen.down({ x: startPoint.x, y: startPoint.y });
  for (let i = 1; i <= nudges; i++) {
    const x = startPoint.x + ((endPoint.x - startPoint.x) * i) / nudges;
    await pen.move({ x, y: startPoint.y });
    await page.waitForTimeout(40);
    track.push({ want: sheetPercent(x), got: await at(), range: Number(await page.locator('[data-wipe][type="range"]').inputValue()) });
  }
  await pen.up();
  t.ok(
    '字の描画部から 8 回連続で横へなぞると、最初の移動・中間・終点まで境目が指に追従する',
    track.every((p) => Math.abs(p.got - p.want) <= 3 && Math.abs(p.range - p.want) <= 3.5),
    track.map((p) => `${p.want.toFixed(0)}→${p.got.toFixed(0)}/${p.range}`).join(' '),
  );
  // 縦に動かしてスクロールへ渡した後でも、次の横なぞりが効く
  const rest = await at();
  await pen.down({ x: startPoint.x, y: startPoint.y });
  for (let i = 1; i <= 4; i++) await pen.move({ x: startPoint.x, y: startPoint.y + i * 14 });
  await pen.up();
  await page.waitForTimeout(200);
  t.ok('縦に動かしただけでは、境目は動かない', Math.abs((await at()) - rest) <= 0.5, `${rest} → ${await at()}`);
  await page.evaluate(() => scrollTo({ top: scrollY, behavior: 'instant' }));
  const again = await onGlyph();
  const rowAgain = again.found.filter((p) => p.y === again.found[0].y);
  const second = rowAgain[0];
  const secondEnd = rowAgain.at(-1);
  await pen.down({ x: second.x, y: second.y });
  for (let i = 1; i <= 6; i++) await pen.move({ x: second.x + ((secondEnd.x - second.x) * i) / 6, y: second.y });
  await page.waitForTimeout(60);
  const afterScroll = await at();
  await pen.up();
  t.ok('縦のスクロール後でも、字の描画部からの横なぞりが終点まで追従する', Math.abs(afterScroll - sheetPercent(secondEnd.x)) <= 3, `${afterScroll} / ${sheetPercent(secondEnd.x).toFixed(0)}`);
  // 実際にキャプチャを失った後（シートがキャプチャを手放した場合）も、次の操作を受け付ける
  await pen.down({ x: second.x, y: second.y });
  for (let i = 1; i <= 3; i++) await pen.move({ x: second.x + ((secondEnd.x - second.x) * i) / 6, y: second.y });
  await page.evaluate(() => document.querySelector('.glyphs__sheet').releasePointerCapture(window.__pid));
  await pen.move({ x: second.x + ((secondEnd.x - second.x) * 5) / 6, y: second.y });
  await pen.up();
  await page.waitForTimeout(100);
  const lostAt = await at();
  await page.locator('[data-wipe][type="range"]').focus();
  await page.keyboard.press('End');
  await page.waitForTimeout(200);
  await pen.down({ x: second.x, y: second.y });
  const reuseTrack = [];
  for (let i = 1; i <= 6; i++) {
    await pen.move({ x: second.x + ((secondEnd.x - second.x) * i) / 6, y: second.y });
    await page.waitForTimeout(40);
    reuseTrack.push((await at()).toFixed(0));
  }
  const reuse = await at();
  await pen.up();
  t.ok('実際にキャプチャを失った後でも、次の横なぞりが終点まで追従する', Math.abs(reuse - sheetPercent(secondEnd.x)) <= 3, `失った直後 ${lostAt} → 再操作 ${reuseTrack.join(' ')} / ${sheetPercent(secondEnd.x).toFixed(0)}`);

  t.ok('境目ラインの当たり判定は 48px 以上ある', lineBox.width >= 48, String(lineBox.width));
  t.ok('下の丸の当たり判定は 56px 以上ある', knobBox.width >= 56, String(knobBox.width));
  const lineHover = await page.locator('.glyphs__line').evaluate((e) => ({ cursor: getComputedStyle(e).cursor, touch: getComputedStyle(e).touchAction }));
  t.ok('境目ラインは横にだけドラッグできる', lineHover.cursor === 'ew-resize' && lineHover.touch === 'none', JSON.stringify(lineHover));
  // つかみそこねても、次の操作を受け付ける（キャプチャを失い、領域の外でマウスを離した後）
  const pointKnob = async () => {
    const b = await page.locator('.glyphs__knob').boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  let kc = await pointKnob();
  await page.mouse.move(kc.x, kc.y);
  await page.mouse.down();
  await page.evaluate(() => {
    const k = document.querySelector('.glyphs__knob');
    for (let id = 0; id < 12; id++) if (k.hasPointerCapture(id)) k.releasePointerCapture(id);
  });
  await page.mouse.move(8, 8);
  await page.mouse.up();
  kc = await pointKnob();
  await page.mouse.move(kc.x, kc.y);
  await page.mouse.down();
  await page.mouse.move(sheetBox.x + sheetBox.width * 0.3, kc.y, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  t.ok('キャプチャを失って領域外で離しても、次のドラッグで境目が動く', Math.abs((await at()) - 30) <= 2, String(await at()));
  // ボタンを離した状態で戻ってきたマウスは、境目を動かさない
  const resting = await at();
  kc = await pointKnob();
  await page.mouse.move(kc.x, kc.y);
  await page.mouse.down();
  await page.evaluate(() =>
    document.querySelector('.glyphs__knob').dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', buttons: 0, clientX: 40, clientY: 40, bubbles: true })),
  );
  await page.waitForTimeout(200);
  t.ok('主ボタンを離したマウスが動いても、境目は動かない', (await at()) === resting, `${resting} → ${await at()}`);
  await page.mouse.up();
  // ウィンドウのフォーカス喪失でも、つかんだ状態を捨てる
  kc = await pointKnob();
  await page.mouse.move(kc.x, kc.y);
  await page.mouse.down();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.mouse.move(sheetBox.x + sheetBox.width * 0.9, kc.y, { steps: 3 });
  await page.waitForTimeout(200);
  t.ok('フォーカスを失うと、つかんでいた状態を捨てる', (await at()) === resting, `${resting} → ${await at()}`);
  await page.mouse.up();
  const knobArrows = await page.evaluate(() => {
    const k = document.querySelector('.glyphs__knob').getBoundingClientRect();
    const s = document.querySelector('.glyphs__knob svg').getBoundingClientRect();
    return s.width > 8 && s.left >= k.left && s.right <= k.right && Math.abs(s.left + s.width / 2 - (k.left + k.width / 2)) < 2;
  });
  t.ok('下の丸の中央に、左右の山形がある', knobArrows);
  await page.locator('.glyphs__chars label').nth(1).click();
  t.ok('字を切り替えられる', (await page.locator('[data-char="骨"] svg').isVisible()) && !(await page.locator('[data-char="直"] svg').isVisible()));
  await page.locator('.glyphs__page').click();
  await t.until(() => 'sc' in document.documentElement.dataset);
  t.ok('ページ全体の漢字を、簡体字の字形にできる', await page.evaluate(() => [...document.fonts].some((f) => f.family.includes('ZRG Glyph SC') && f.status === 'loaded')));
  await page.waitForTimeout(900);
  await t.shot('work-glyphs');
  await page.locator('.glyphs__page').click();
  t.ok('公開リポジトリ 4 本へのリンクがある', (await page.locator('.work__text a[href^="https://github.com/zrg-jp/"]').count()) === 4);
  t.ok('3 つの寄り道が記録される', (await t.found()).sort().join() === 'btw,glyph,phone', (await t.found()).join());
}

async function report(t) {
  const { page } = t;
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('zrg:found', 'rail,ruler,orrery');
    localStorage.setItem('zrg:words', 'ネジ丸');
    localStorage.setItem('zrg:best', '1.234');
  });
  await t.home();
  // 行って戻ると寄り道率が上がる
  for (const s of ['#notes', '#about', '#links', '#log']) {
    await t.show(s);
    await page.waitForTimeout(250);
  }
  await t.until(() => /まっすぐ来た場合の [\d.]+ 倍/.test(document.querySelector('[data-r-text="walk"]').textContent));
  t.ok('読んだ道のりが寄り道率になる', true, (await t.text('[data-r-text="walk"]')).match(/[\d.]+ 倍/)[0]);
  t.ok('当番に、折れ尺の名前が入る', (await t.text('[data-duty]')) === 'ネジ丸');
  t.ok('レールの形と自己ベストが入る', /1\.29 倍.*1\.46 秒.*1\.234 秒/.test(await t.text('[data-r-text="rail"]')));
  t.ok('見つけた寄り道が 3 個並ぶ', (await page.locator('.report__list [data-found]').count()) === 3 && (await t.text('[data-r-count]')) === '3');
  await page.waitForTimeout(500);
  await t.shot('report');
  // 隅の部品箱は、押す所に重ならない（重なる間はしまわれる）
  for (const target of ['[data-report-save]', '[data-report-clear]']) {
    await page.locator(target).evaluate((e) => e.scrollIntoView({ block: 'end', behavior: 'instant' }));
    await page.waitForTimeout(700);
    const covered = await page.evaluate(() => {
      const box = document.querySelector('[data-parts]');
      if (getComputedStyle(box).visibility === 'hidden') return [];
      const a = box.getBoundingClientRect();
      return [...document.querySelectorAll('main button, main .button, main input:not(.sr)')]
        .filter((e) => e.getClientRects().length)
        .filter((e) => {
          const b = e.getBoundingClientRect();
          return b.right > a.left && b.left < a.right && b.bottom > a.top && b.top < a.bottom && b.bottom > 0 && b.top < innerHeight;
        })
        .map((e) => e.textContent.trim().slice(0, 12) || e.className);
    });
    t.ok(`${target} の近くで、部品箱が押す所に重なっていない`, covered.length === 0, covered.join());
  }
  t.ok('見つけた寄り道が、スマホ見本のサイドバーにも 3 個並ぶ', (await page.locator('[data-sessions] li').count()) === 3);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-report-save]').click()]);
  t.ok('日報を PNG で保存できる', /^zrg-report-\d{8}\.png$/.test(download.suggestedFilename()));
  await download.saveAs(`${SHOTS}/report-${page.viewportSize().width}.png`);
  await page.locator('[data-report-clear]').click();
  t.ok('記録を消せる', (await t.found()).length === 0 && (await t.text('[data-count]')) === '0');
  t.ok('消すと、スマホ見本の一覧も空表示に戻る', /まだありません/.test(await t.text('[data-sessions]')) && (await page.locator('[data-sessions] li').count()) === 1);
  // 獲得の直後に消しても、飛んでいた球が古い数を戻さない
  await page.evaluate(() => {
    document.querySelector('[data-gear-push]').click();
    setTimeout(() => document.querySelector('[data-report-clear]').click(), 120);
  });
  await page.waitForTimeout(1600);
  t.ok(
    '獲得の直後に消しても、1 秒後まで部品箱・日報・スマホ見本・記録が空のまま',
    (await t.text('[data-count]')) === '0' && (await t.text('[data-r-count]')) === '0' && /まだありません/.test(await t.text('[data-sessions]')) && (await t.found()).length === 0 && (await page.locator('.flying').count()) === 0,
  );
  await t.show('[data-btw]');
  await page.locator('[data-ask="next"]').click();
  await t.until(() => /個まわりました。$/.test(document.querySelector('[data-answer]').textContent));
  const answer = await t.text('[data-answer]');
  const count = await t.text('[data-count]');
  t.ok('初回の質問も寄り道に数え、回答と部品箱が一致する', count === '1' && / 11 個です。いままでに 1 個まわりました。$/.test(answer), `${answer} 部品箱: ${count}`);
  // 11 件の状態で最後の 1 件を獲得し、通知が出ている間に日報を消す。通知・新着の印・箱の表示条件が残らない
  await page.evaluate(() => localStorage.setItem('zrg:found', 'rail,straight,tool,shutter,gear,ruler,orrery,phone,btw,glyph,note'));
  await page.reload();
  await page.waitForSelector('[data-race][data-ready="svg"]', { timeout: 25000 });
  await t.until(() => document.querySelector('[data-count]').textContent === '11');
  await page.evaluate(() => document.querySelector('[data-spill]').click());
  await t.until(() => document.querySelector('[data-toast]').hasAttribute('data-on'), null, 4000);
  t.ok('12 件そろうと、画面に達成の通知が出る', /全部見つけた/.test(await t.text('[data-toast]')) && (await page.locator('[data-fab][data-fresh]').count()) === 1);
  await page.evaluate(() => document.querySelector('[data-report-clear]').click());
  const gone = await page.evaluate(() => ({
    on: document.querySelector('[data-toast]').hasAttribute('data-on'),
    text: document.querySelector('[data-toast]').textContent,
    fresh: document.querySelector('[data-fab]').hasAttribute('data-fresh'),
  }));
  t.ok('日報を消すと、達成の通知・文・スマホ見本の新着の点も消える', !gone.on && gone.text === '' && !gone.fresh, JSON.stringify(gone));
  await page.evaluate(() => document.querySelector('[data-spill]').click());
  await page.waitForTimeout(400);
  const again = await page.evaluate(() => ({ on: document.querySelector('[data-toast]').hasAttribute('data-on'), text: document.querySelector('[data-toast]').textContent }));
  t.ok('そのあと 1 件だけ獲得しても、前の「全部そろった」表示は戻らず、読み上げ用の文だけ入る', !again.on && /1 \/ 12/.test(again.text), JSON.stringify(again));
  await page.waitForTimeout(4800);
  t.ok('4.2 秒を過ぎても、通知は画面に出ない', !(await page.locator('[data-toast][data-on]').count()));
  // 別のタブで 0→1 件になった時、ページ先頭の箱は「まだ出さない」状態を引きずらない
  await page.evaluate(() => {
    document.querySelector('[data-report-clear]').click();
    scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.waitForTimeout(500);
  const idleBefore = await page.locator('[data-parts][data-idle]').count();
  const other = await page.context().newPage();
  await other.goto(BASE);
  await other.evaluate(() => localStorage.setItem('zrg:found', 'note'));
  await t.until(() => document.querySelector('[data-count]').textContent === '1');
  await page.waitForTimeout(300);
  t.ok('別のタブで 0→1 件になると、ページ先頭でも箱の data-idle が外れる', idleBefore === 1 && (await page.locator('[data-parts][data-idle]').count()) === 0, `前 ${idleBefore}`);
  await other.close();
  const hrefs = await page.locator('.links a').evaluateAll((a) => a.map((x) => x.href));
  t.ok('GitHub と X へのリンク', hrefs.join() === 'https://github.com/zrg-jp,https://x.com/HARU_4538');
  await t.show('#links');
  await page.waitForTimeout(600);
  await t.shot('links');
  await t.show('#notes');
  await page.waitForTimeout(1200);
  await t.shot('notes-section');
}

async function pages(t, touch) {
  const { page } = t;
  await t.home();
  await page.locator('.header nav a', { hasText: 'Work' }).click();
  await t.until(() => location.hash === '#work' && Math.abs(document.querySelector('#work').getBoundingClientRect().top) < 90);
  t.ok('ヘッダーから Work へ移動する', true);
  await page.locator('#notes .button').click();
  await page.waitForURL('**/notes/');
  t.ok('記事一覧に 2 本並ぶ', (await page.locator('.notes li').count()) === 2);
  await t.noOverflow('記事一覧');
  await page.waitForTimeout(500);
  await t.shot('notes');
  /** 共通ヘッダーの幅と、ロゴ・ナビ・道具が 1 行に収まっているか（各語の高さ）を測る */
  const headerStat = () =>
    page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const h = document.querySelector('.header');
      return {
        width: Math.round(box(h).width),
        left: Math.round(box(h).left),
        words: [...h.querySelectorAll('.brand span, nav a, .tool span')].map((e) => ({ text: e.textContent, lines: e.getClientRects().length, h: Math.round(box(e).height) })),
      };
    });
  const listHeader = await headerStat();
  t.ok('記事一覧のヘッダーは画面幅いっぱいで、各語が 1 行', listHeader.width === page.viewportSize().width && listHeader.words.every((w) => w.lines === 1), JSON.stringify(listHeader));
  for (const id of ['detour-race', 'about-this-site']) {
    await page.goto(`${BASE}/notes/`);
    await page.locator(`a[href="/notes/${id}/"]`).click();
    await page.waitForURL(`**/notes/${id}/`);
    t.ok(`記事 ${id} が開く`, (await page.locator('h1').count()) === 1);
    await t.noOverflow(`記事 ${id}`);
    const head = await headerStat();
    t.ok(
      `記事 ${id} のヘッダーは一覧と同じ幅で、ロゴ・ナビ・シャッターが 1 行のまま（折り返しなし）`,
      head.width === listHeader.width && head.left === listHeader.left && head.words.length === listHeader.words.length && head.words.every((w, i) => w.lines === 1 && w.h === listHeader.words[i].h),
      JSON.stringify(head),
    );
    t.ok(`記事 ${id} ではシャッターの取っ手を出さない（ヘッダーのボタンは残る）`, !(await page.locator('[data-pull]').isVisible()) && (await page.locator('[data-shutter-close]').isVisible()));
    // 章の留め具は、隣と中心が 44px 以上離れるか、目次に切り替わる
    const stopsAt = await page.locator('.reader a').evaluateAll((links) =>
      links.filter((a) => a.getClientRects().length).map((a) => { const b = a.getBoundingClientRect(); return b.x + b.width / 2; }).sort((x, y) => x - y),
    );
    const gaps = stopsAt.slice(1).map((x, i) => x - stopsAt[i]);
    const crowded = await page.locator('.reader[data-crowded]').count();
    t.ok(
      `記事 ${id} の章の留め具は、中心間隔が 44px 以上、または目次になる`,
      crowded ? await page.locator('[data-reader-toc]').isVisible() : gaps.every((g) => g >= 43.5),
      crowded ? '目次' : gaps.map((g) => g.toFixed(0)).join(),
    );
    // 隣り合う留め具の端でも、目的の章へ移れる
    const chapters = await page.locator('.reader a').count();
    for (let i = 0; i < chapters && !crowded; i++) {
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await page.waitForTimeout(80);
      await page.locator('.reader a').nth(i).click();
      await t.until((i) => decodeURIComponent(location.hash.slice(1)) === document.querySelectorAll('.prose h2')[i].id, i);
    }
    t.ok(`記事 ${id} の全ての章の留め具が、押すとその章へ移る`, true);
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    // ページの切り替わりの重なりが消えてから撮る
    await page.waitForTimeout(700);
    await t.shot(`note-${id}`);
  }
  // 読み進みのレール
  await page.goto(`${BASE}/notes/detour-race/`);
  const stops = page.locator('.reader a');
  t.ok('章の数だけ留め具がある', (await stops.count()) === (await page.locator('.prose h2').count()));
  await stops.nth(1).click();
  await t.until(() => {
    const top = document.querySelectorAll('.prose h2')[1].getBoundingClientRect().top;
    return top > 60 && top < 220;
  });
  t.ok('留め具を押すと、その章へ移る', true);
  await page.locator('[data-derby-go]').click();
  await t.until(() => document.querySelectorAll('.derby tr[data-done]').length === 5);
  t.ok('記事の中で 5 本のレールを転がせる', true);
  await t.shot('note-derby');
  for (let i = 0; i < 24; i++) {
    await page.evaluate(() => scrollBy({ top: innerHeight * 0.5, behavior: 'instant' }));
    await page.waitForTimeout(60);
  }
  await t.until(() => (localStorage.getItem('zrg:found') ?? '').includes('note'));
  t.ok('最後まで読むと、寄り道「記事」が記録される', true);

  // ページ内リンクの行き先がすべてある
  const seen = new Set();
  const queue = ['/'];
  while (queue.length) {
    const path = queue.pop();
    if (seen.has(path)) continue;
    seen.add(path);
    const r = await page.request.get(BASE + path);
    t.ok(`${path} が 200 を返す`, r.status() === 200);
    if (!(r.headers()['content-type'] ?? '').includes('html')) continue;
    for (const [, href] of (await r.text()).matchAll(/(?:href|src)="(\/[^"#]*)/g)) queue.push(href);
  }
  const home = await (await page.request.get(BASE)).text();
  const ids = new Set([...home.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
  const lost = [...home.matchAll(/href="\/?#([^"]+)"/g)].map((m) => m[1]).filter((id) => !ids.has(id));
  t.ok('ページ内の行き先がすべてある', lost.length === 0, lost.join());

  // 404
  const missing = await page.goto(`${BASE}/no-such-page`);
  t.ok('無いページは 404 を返し、案内が出る', missing.status() === 404 && (await page.locator('.lost__ways a').count()) === 2);
  t.ok('常設の「404　ページが見つかりません」が小さく置かれ、見出しは外れている', /404.*ページが見つかりません/.test(await t.text('.lost__code')) && (await page.locator('h1').getAttribute('aria-label')) === 'レールが外れている');
  await t.noOverflow('404');
  await page.waitForTimeout(400);
  await t.shot('404');
  const box = await page.locator('[data-lost] svg').boundingBox();
  const k = box.width / 860;
  const at = (x, y) => ({ x: box.x + x * k, y: box.y + y * k });
  await t.drag(line(at(520, 246), at(504, 152), 10));
  await t.until(() => /トップへ戻れます/.test(document.querySelector('[data-lost-say]').textContent));
  t.ok('外れたレールをはめると、球が渡る', await page.evaluate(() => document.activeElement.matches('[data-lost-home]')));
  t.ok('つながったら、見出しも「レールがつながった」に替わる', (await page.locator('h1').getAttribute('aria-label')) === 'レールがつながった');
  await t.until(() => [...document.querySelectorAll('h1 .letters__row')].map((r) => r.textContent).join('') === 'レールがつながった');
  t.ok('見出しの表示も入れ替わっている', true);
  t.ok('常設の「404」の表示は残る', await page.locator('.lost__code').isVisible());
  await t.shot('404-fixed');
  void touch;
  // 404 の文書そのものは、ブラウザーが必ずエラーとして記録する（その URL の行だけを外す）
  t.expect('存在しないページの 404 文書の読み込み', /^error: Failed to load resource: the server responded with a status of 404 .*@ \S+\/no-such-page$/);
}

async function calm(t) {
  const { page } = t;
  await t.home();
  await page.waitForTimeout(1200);
  t.ok('動きを減らす設定では、勝手に転がらない', (await t.text('[data-clock="mine"]')) === '0.00');
  t.ok('動きを減らす設定のため自動では転がらないことを、操作パネルが知らせる', await page.locator('[data-calm-note]').isVisible());
  t.ok('照明は、はじめから全部点いている', (await page.locator('[data-zone]:not([data-live])').count()) === 0);
  // 自動では転がらないが、「転がす」を明示的に押した 1 回は、球が転がり、時計が途中の値を経て進む
  const seen = page.evaluate(
    () =>
      new Promise((done) => {
        const clock = document.querySelector('[data-clock="mine"]');
        const values = new Set();
        const stop = (reason) => {
          clearInterval(timer);
          clearTimeout(limit);
          done({ values: [...values], reason });
        };
        const timer = setInterval(() => {
          values.add(clock.textContent);
          if (/0\.17 秒早く/.test(document.querySelector('[data-verdict]').textContent)) stop('');
        }, 16);
        // 転がらなくなった時に、止まらず待ち続けない
        const limit = setTimeout(() => stop(`8 秒たっても結果が出ない（時計: ${[...values].join(',')} / 文: ${document.querySelector('[data-verdict]').textContent}）`), 8000);
      }),
  );
  await page.locator('[data-go]').click();
  const { values, reason } = await seen;
  t.ok('動きを減らす設定でも、「転がす」を押すと、球が転がって時計が進む', !reason && values.some((v) => v !== '0.00' && v !== '1.46'), reason || values.join());
  t.ok('転がり終えると、結果が出る', (await t.text('[data-clock="mine"]')) === '1.46');
  // 形を変えた後の自動の転がしは、動かさずに結果だけを出す
  await page.locator('label:has(input[value="dive"])').click();
  await page.waitForTimeout(300);
  // 直前の「ジグザグ」の結果（1.46）が残っているだけの場合を除くため、別の値になったことを見る
  const dive = await t.text('[data-clock="mine"]');
  t.ok('形を変えた時は、動かさずに結果だけがすぐ出る', /早く着きました|遅れました|同じ速さ/.test(await t.text('[data-verdict]')) && dive !== '0.00' && dive !== '1.46', dive);
  await page.locator('label:has(input[value="zigzag"])').click();
  await page.waitForTimeout(300);
  // 開いたまま設定が変わっても、案内の表示が追従する
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await t.until(() => document.querySelector('[data-calm-note]').hidden);
  t.ok('動きを減らす設定を切ると、案内が消える', true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await t.until(() => !document.querySelector('[data-calm-note]').hidden);
  t.ok('動きを減らす設定に戻すと、案内がまた出る', true);
  await t.shot('race');
  // 動きを減らす設定でも、歯車は押すだけで回り、寄り道が記録される
  await t.show('#gears', 0);
  const angles = () => page.locator('[data-gear]').evaluateAll((g) => g.map((x) => Number(x.getAttribute('transform').match(/rotate\((-?[\d.]+)/)[1])));
  const a0 = await angles();
  await page.locator('[data-gear-push]').click();
  await page.waitForTimeout(300);
  const a1 = await angles();
  t.ok('動きを減らしていても、ボタンで歯車の角度が変わる', a1.some((v, i) => Math.abs(v - a0[i]) > 3), a1.join());
  t.ok('寄り道「歯車」が記録される', (await t.found()).includes('gear'));
  await page.locator('[data-shutter-close]').click();
  await page.waitForTimeout(150);
  t.ok('シャッターは動かずに切り替わる', (await page.locator('.shutter__door').boundingBox()).y === 0);
  await page.locator('[data-shutter-open]').click();
  await t.until(() => !document.querySelector('.shutter').open);
  await t.show('#work-dsh-btw-local');
  await page.waitForTimeout(300);
  await t.shot('work');
  await t.show('.footer');
  await page.locator('[data-spill]').click();
  t.ok('球の代わりに説明が出る', /しまって/.test(await t.text('[data-spill-note]')) && !(await page.locator('.spill').count()));
  const running = await page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === 'running')
      .map((a) => `${a.animationName ?? a.transitionProperty ?? 'script'} ${a.effect.target.className} ${a.effect.getComputedTiming().activeDuration}ms`),
  );
  t.ok('動き続けるアニメーションがない', running.length === 0, running.join());
}

/** 画面の px で測った、ヒーローの筒の中心線・太さ・両端の口金・最初のレールの始まりと、筒が掛かった文字や操作部 */
const pipeNow = (page) =>
  page.evaluate(() => {
    const rect = (e) => e.getBoundingClientRect().toJSON();
    const svg = document.querySelector('[data-first]');
    const path = svg.querySelector('[data-pipe="glass"]');
    const m = path.getScreenCTM();
    const length = path.getTotalLength();
    const points = [];
    for (let s = 0; s <= length; s += 4) points.push(path.getPointAtLength(s).matrixTransform(m));
    points.push(path.getPointAtLength(length).matrixTransform(m));
    const line = points.map(({ x, y }) => ({ x, y }));
    const half = parseFloat(getComputedStyle(svg).strokeWidth) / 2;
    const rail = document.querySelector('[data-zone] .rail--core');
    const start = rail.getPointAtLength(0).matrixTransform(rail.getScreenCTM());
    const covered = [...document.querySelectorAll('.race__head p, .race__head .letters__word, .race__panel :is(button, label, dt, dd, p), .race__tools .tag, [data-knob], .pull')]
      .filter((e) => e.getClientRects().length)
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return line.some((p) => Math.hypot(Math.max(r.left - p.x, 0, p.x - r.right), Math.max(r.top - p.y, 0, p.y - r.bottom)) < half);
      })
      .map((e) => e.textContent.trim() || e.className);
    return {
      line,
      half,
      length,
      covered,
      start: { x: start.x, y: start.y },
      ball: document.querySelector('[data-ball]').offsetWidth,
      end: rect(svg.querySelector('[data-pipe="end"]')),
      race: rect(document.querySelector('.race')),
      stage: rect(document.querySelector('[data-stage]')),
      panel: rect(document.querySelector('.race__panel')),
      goal: rect(document.querySelector('.s-goal')),
    };
  });

function pipeOk(t, label, g) {
  const first = g.line[0];
  const last = g.line[g.line.length - 1];
  const show = (o) => JSON.stringify(o, (_, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v));
  t.ok(`${label}: 筒の口は天井ではなく、模型の高さにある`, first.y - g.half > g.stage.top + g.stage.height * 0.25 && first.y + g.half < g.panel.top, show({ first, stage: g.stage }));
  t.ok(`${label}: 筒は、口から出口まで下り続け、右へ戻らない`, g.line.every((p, i) => !i || (p.y > g.line[i - 1].y - 0.01 && p.x > g.line[i - 1].x - 0.1)));
  // 下の口金の下端とレールの間に、球 1 個ぶんが通る隙間（球 34px + 余裕）。離れすぎてもいけない
  const gap = g.end.bottom - g.start.y;
  const clear = g.start.y - g.end.bottom;
  t.ok(`${label}: 筒の下の口は、最初のレールの真上にあり、球 1 個ぶんより少し広い隙間（${g.ball}px 超 〜 ${g.ball + 24}px）を空けている`, Math.abs(last.x - g.start.x) <= 2 && clear > g.ball + 6 && clear < g.ball + 24 && gap < 0, show({ last, start: g.start, clear, ball: g.ball }));
  t.ok(`${label}: 下の口金は、レールまで伸びない（球が口金とレールの間を通れる）`, g.end.bottom < g.start.y - g.ball, show(g.end));
  t.ok(`${label}: 筒が画面の右へはみ出さない`, last.x + g.half <= g.race.right + 0.5, show(last));
  t.ok(`${label}: 筒が、文字・ボタン・つまみ・名札に掛からない`, g.covered.length === 0, g.covered.join());
}

/** 縦の筒を落ちている球が、筒の幅の中（左右に余裕を持って）に収まる。筒ごとに、筒の真ん中を読んでいる位置へスクロールして測る */
async function dropFit(t) {
  const { page } = t;
  await t.home();
  await page.locator('[data-go]').click();
  await t.until(() => 'out' in document.querySelector('[data-ball]').dataset);
  const count = await page.locator('[data-zone] > .tube').count();
  const rows = [];
  for (let i = 0; i < count; i++) {
    const row = await page.evaluate(async (i) => {
      const tube = document.querySelectorAll('[data-zone] > .tube')[i];
      const ball = document.querySelector('[data-ball]');
      const r = tube.getBoundingClientRect();
      const mid = r.top + scrollY + r.height * 0.6;
      scrollTo({ top: Math.max(0, mid - innerHeight * 0.55), behavior: 'instant' });
      for (let k = 0; k < 40; k++) await new Promise((done) => setTimeout(done, 60));
      const now = tube.getBoundingClientRect();
      const b = ball.getBoundingClientRect();
      const cx = now.left + now.width / 2;
      const y = b.top + b.height / 2;
      return { i, inside: y > now.top + b.height * 0.8 && y < now.bottom, off: Math.abs(b.left + b.width / 2 - cx), room: (now.width - b.width) / 2, ball: b.width };
    }, i);
    rows.push(row);
  }
  const seen = rows.filter((r) => r.inside);
  t.ok('縦の筒を落ちる球を、7 本のうち 5 本以上で捉えた', seen.length >= 5, JSON.stringify(rows));
  t.ok('縦の筒の中の球は、筒の中心から 1.5px 以内を通り、壁から左右に 3px 以上の余裕がある', seen.length > 0 && seen.every((r) => r.off <= 1.5 && r.room - r.off >= 3), JSON.stringify(seen));
}

/** 一番下までスクロールすると、画面の高さが低くても高くても、球が最後のレールを走り切って箱の口まで届く */
async function bottom(t) {
  const { page } = t;
  const { width, height } = page.viewportSize();
  try {
    for (const h of [height, Math.max(3000, height * 2)]) {
      await page.setViewportSize({ width, height: h });
      await t.home();
      await page.waitForTimeout(500);
      await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await page.waitForTimeout(300);
      await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      const ok = await page
        .waitForFunction(() => 'in' in document.querySelector('[data-ball]').dataset, null, { timeout: 15000 })
        .then(() => true, () => false);
      const miss = await page.evaluate(() => {
        const b = document.querySelector('[data-ball]').getBoundingClientRect();
        const m = document.querySelector('[data-spill]').getBoundingClientRect();
        return Math.round(Math.hypot(b.left + b.width / 2 - (m.left + m.width / 2), b.top + b.height / 2 - (m.top + m.height * 0.3)));
      });
      t.ok(`${width}×${h}: 一番下までスクロールすると、球が箱に着く（口との距離 ${miss}px）`, ok && miss < 40, `着いた ${ok} / ${miss}px`);
      if (h === height) await t.shot('bottom');
    }
  } finally {
    await page.setViewportSize({ width, height });
  }
}

async function railMeasure(t) {
  const { page } = t;
  await t.home();
  await page.evaluate(() => document.fonts.ready);
  const settledLayout = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await settledLayout();
  const result = await page.evaluate(() => {
    const tube = document.querySelector('[data-tube]');
    const rect = tube.getBoundingClientRect.bind(tube);
    let reads = 0;
    tube.getBoundingClientRect = () => {
      reads++;
      return rect();
    };
    const rail = document.querySelector('[data-rail]');
    const before = rail.getAttribute('d');
    document.querySelector('[data-knob]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    return { reads, changed: before !== rail.getAttribute('d') };
  });
  t.ok('高さだけ変えると、筒の位置を読み直さずにレールが曲がる', result.changed && result.reads === 0, JSON.stringify(result));
  await page.setViewportSize({ width: 390, height: 844 });
  await settledLayout();
  const gap = await page.evaluate(() => {
    const tube = document.querySelector('[data-tube]').getBoundingClientRect();
    const rail = document.querySelectorAll('[data-edge]')[1].querySelector('[data-rail]');
    const start = rail.getPointAtLength(0).matrixTransform(rail.getScreenCTM());
    return Math.abs(start.x - tube.left - tube.width / 2);
  });
  t.ok('幅を変えても次のレールは筒の中央から始まる', gap < 1, String(gap));
}

/**
 * 筒とレールが途切れない。ヒーローの筒は、ゴールの鐘から最初のレールまで 1 本で続き、
 * 以降の筒は、前の境目の出口から次の境目のレールの始まりまで続く（浮き・ずれ・すき間がない）
 */
async function tubes(t, wide = false) {
  const { page } = t;
  await t.home();
  let before;
  if (wide) {
    // vw による寸法変更を止め、中央寄せの枠が横に動くだけの状態を作る。
    await page.evaluate(() => {
      const race = document.querySelector('.race');
      const head = race.querySelector('.race__head');
      head.style.fontSize = getComputedStyle(head).fontSize;
      race.style.setProperty('--gutter', '72px');
      race.style.setProperty('--lane', '72px');
      race.style.setProperty('--edge', '187.2px');
      race.style.maxWidth = '1440px';
      race.style.marginInline = 'auto';
    });
    before = await pipeNow(page);
    await page.waitForFunction(() => document.querySelector('[data-ball][data-out]'));
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  }
  // ゴールした球が、筒の中を通って出てくる。球の中心と、筒の中心線の距離を毎コマ測る
  const watch = () => page.evaluate(
    () =>
      new Promise((done) => {
        const ball = document.querySelector('[data-ball]');
        const path = document.querySelector('[data-pipe="glass"]');
        const seen = [];
        let from = 0;
        let began = 0;
        const frame = (now) => {
          began ||= now;
          // ゴールの知らせが壊れて球が出てこない時も、待ち続けずに失敗として返す
          if (now - began > 10000) return done({ seen, out: false });
          if ('out' in ball.dataset) {
            from ||= now;
            const b = ball.getBoundingClientRect();
            const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
            const m = path.getScreenCTM();
            const length = path.getTotalLength();
            let near = { d: Infinity, s: 0, rest: 0 };
            for (let s = 0; s <= length; s += 3) {
              const q = path.getPointAtLength(s).matrixTransform(m);
              const d = Math.hypot(q.x - c.x, q.y - c.y);
              if (d < near.d) near = { d, s: s / length, rest: length - s };
            }
            // 出口の手前（球 1 個ぶん）からは、レールに載る位置へ寄っていく
            if (near.rest < b.width * 1.5 || now - from > 4000) return done({ seen, out: near.rest < b.width * 1.5 });
            seen.push(near);
          }
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
  );
  let { seen: ride, out } = await watch();
  // 端末が重くて途中のコマがほとんど取れなかった時だけ、転がし直して測り直す
  for (let i = 0; i < 3 && ride.length < 4; i++) {
    await page.locator('[data-go]').click();
    await t.until(() => !('out' in document.querySelector('[data-ball]').dataset));
    ({ seen: ride, out } = await watch());
  }
  t.ok('ゴールした球が、筒の中に現れる', ride.length > 0, ride.length ? '' : '10 秒待っても、筒の中の球を 1 コマも測れない');
  const worst = Math.max(...ride.map((r) => r.d));
  t.ok(
    'ゴールした球は、筒の口に現れ、中心線から 4px 以内を通って下の口まで進む',
    out && ride.length > 3 && ride[0].s < 0.35 && worst <= 4,
    `${ride.length} コマ / 最初 ${ride[0].s.toFixed(2)} / ずれ ${worst.toFixed(1)}px`,
  );
  if (wide) {
    const after = await pipeNow(page);
    t.ok('1440→1600px で模型の幅は変わらず、筒の口が 80px 右に移る',
      before.stage.width === after.stage.width && Math.abs(after.line[0].x - before.line[0].x - 80) < 1);
    return;
  }
  // 落ちている途中でページの幅が変わっても筒から外れず、転がし直したら、落ちかけの球は残らない
  const disturb = () => page.evaluate(async () => {
    const ball = document.querySelector('[data-ball]');
    const path = document.querySelector('[data-pipe="glass"]');
    const out = () => 'out' in ball.dataset;
    // 筒の置き直しは描画の直前に済むので、描いた後の位置を測る
    const painted = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
    const waitFor = async (fn) => {
      for (const end = performance.now() + 10000; performance.now() < end; await painted()) if (fn()) return true;
      return false;
    };
    const near = () => {
      const b = ball.getBoundingClientRect();
      const m = path.getScreenCTM();
      const length = path.getTotalLength();
      let best = { d: Infinity, rest: 0 };
      for (let s = 0; s <= length; s += 3) {
        const q = path.getPointAtLength(s).matrixTransform(m);
        const d = Math.hypot(q.x - b.x - b.width / 2, q.y - b.y - b.height / 2);
        if (d < best.d) best = { d, rest: length - s };
      }
      return best;
    };
    const go = document.querySelector('[data-go]');
    scrollTo({ top: 0, behavior: 'instant' });
    go.click();
    if (!(await waitFor(() => !out())) || !(await waitFor(out))) return null;
    document.body.style.width = '70%';
    const seen = [];
    for (let i = 0; i < 4; i++) {
      await painted();
      seen.push(near());
    }
    const falling = seen[3].rest > 80;
    go.click();
    await painted();
    await painted();
    const after = { out: out(), rest: near().rest };
    document.body.style.width = '';
    return { falling, worst: Math.max(...seen.map((r) => r.d)), after };
  });
  let shaken = await disturb();
  // 重くて、測る前に落ちきった時だけやり直す
  for (let i = 0; i < 3 && shaken && !shaken.falling && shaken.worst <= 4; i++) shaken = await disturb();
  t.ok('落ちている途中でページの幅が変わっても、球は筒の中心線から 4px 以内にいる', shaken?.falling && shaken.worst <= 4, JSON.stringify(shaken));
  t.ok('落ちている途中で転がし直すと、球は隠れて、筒の外（最初のレール）へ戻る', !shaken.after.out && shaken.after.rest < 40, JSON.stringify(shaken.after));
  await t.until(() => 'out' in document.querySelector('[data-ball]').dataset);
  await page.waitForTimeout(800);
  const joints = () =>
    page.evaluate(() => {
      const ends = (edge) => {
        const path = edge.querySelector('.rail--core');
        const m = path.getScreenCTM();
        return [0, path.getTotalLength()].map((l) => path.getPointAtLength(l).matrixTransform(m));
      };
      const zones = [...document.querySelectorAll('[data-zone]')];
      return zones.slice(0, -1).map((z, i) => {
        const tube = z.querySelector(':scope > .tube').getBoundingClientRect();
        const c = (tube.left + tube.right) / 2;
        const out = ends(z.querySelector('.edge'))[1];
        const into = ends(zones[i + 1].querySelector('.edge'))[0];
        // 口金は、筒の下端から 6px 下まである。ball は球の直径
        const ball = document.querySelector('[data-ball]').offsetWidth;
        return { i, rise: out.y - tube.top, sideways: Math.abs(out.x - c), clear: into.y - tube.bottom - 6, ball, off: Math.abs(into.x - c) };
      });
    });
  for (const night of [false, true]) {
    await page.evaluate((night) => {
      document.documentElement.dataset.light = night ? 'night' : 'day';
    }, night);
    await page.waitForTimeout(300);
    const label = night ? '夜' : '昼';
    const g = await pipeNow(page);
    pipeOk(t, `${label}・図`, g);
    const mouth = g.line[0];
    t.ok(`${label}・図: 筒の口は、鐘の背中に付いている`, Math.abs(mouth.x - g.goal.right) <= 10 && mouth.y > g.goal.top && mouth.y < g.goal.bottom, JSON.stringify({ mouth, goal: g.goal }));
    const joins = await joints();
    t.ok(`${label}・境目ごとの筒が 7 本ある`, joins.length === 7, String(joins.length));
    for (const j of joins) {
      t.ok(`${label}・${j.i + 1} 本目の筒は、出口のレールから始まり、次のレールの真上で、球 1 個ぶんより少し広い隙間を空けて終わる`, j.rise >= 0 && j.rise <= 30 && j.sideways <= 40 && j.off <= 2 && j.clear > j.ball + 6 && j.clear < j.ball + 24, JSON.stringify(j));
    }
    await t.show('[data-zone] .edge', 260);
    await page.waitForTimeout(500);
    await t.shot(`tube-${night ? 'night' : 'day'}`);
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(300);
    await t.shot(`hero-${night ? 'night' : 'day'}`);
  }
}

/** 3D の模型でも、鐘の背中から筒が出る。ポインターで模型が傾いても、画面の高さが低くても離れない */
async function pipe3d(t) {
  const { page } = t;
  await t.home();
  await settled(page);
  // まっすぐな間は壁の色が抜けるので、鐘の真ちゅう色だけを見分けられる
  await page.locator('label:has(input[value="straight"])').click();
  await settled(page);
  await page.waitForTimeout(1500);
  // しきい値（赤 − 青 > 40 の点が 6 割超）は、いまの真ちゅう色と照明が前提。three-view.ts の色や明かりを変えたら測り直す。
  // 壁は灰色なので、真ちゅうの反射で白く飛ぶ点を除いても、管があれば半分を大きく超える
  const brass = async (mouth) => {
    const clip = { x: Math.round(mouth.x - 18), y: Math.round(mouth.y - 5), width: 8, height: 8 };
    const png = (await page.screenshot({ clip })).toString('base64');
    return page.evaluate(async (png) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: 'image/png' }));
      const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
      g.drawImage(bitmap, 0, 0);
      const { data } = g.getImageData(0, 0, bitmap.width, bitmap.height);
      let gold = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] - data[i + 2] > 40) gold++;
      return gold / (data.length / 4);
    }, png);
  };
  const { width, height } = page.viewportSize();
  const sizes = t.touch ? [height] : [height, 680];
  for (const h of sizes) {
    await page.setViewportSize({ width, height: h });
    await page.waitForTimeout(700);
    for (const [x, y] of t.touch ? [[0, 0]] : [[width / 2, h / 2], [4, h - 4], [width - 4, 70]]) {
      if (!t.touch) await page.mouse.move(x, y);
      await page.waitForTimeout(1500);
      const label = `3D・${width}×${h}・ポインター (${Math.round(x)},${Math.round(y)})`;
      const g = await pipeNow(page);
      pipeOk(t, label, g);
      if (h === height && x === 4) await t.shot('joint');
      const share = await brass(g.line[0]);
      t.ok(`${label}: 筒の口のすぐ左に、鐘の真ちゅう色の管がある`, share > 0.6, `${Math.round(share * 100)}%`);
    }
  }
  await page.setViewportSize({ width, height });
  await page.locator('label:has(input[value="zigzag"])').click();
  await settled(page);
  for (const night of [false, true]) {
    await page.evaluate((night) => {
      document.documentElement.dataset.light = night ? 'night' : 'day';
      document.dispatchEvent(new CustomEvent('zrg:light'));
    }, night);
    await page.waitForTimeout(1500);
    await t.shot(night ? 'night' : 'day');
  }
}

/**
 * dsh-mobile-ui の見本のスマホの置き場所。
 * 点線の枠を出す 1241px 以上では左に寄せ（右に枠が並ぶ）、枠を出さない 1240px 以下では、見本の中央に置く。
 * プラグインを外して 3 列ぶんがはみ出しても、ページに横スクロールが出ない
 */
async function phonePlace(t) {
  const { page } = t;
  await t.home();
  const width = page.viewportSize().width;
  await t.show('[data-phone]', 80);
  await page.waitForTimeout(500);
  const place = () =>
    page.evaluate(() => {
      const bench = document.querySelector('.phone-bench');
      const phone = document.querySelector('.phone');
      const plan = document.querySelector('.phone__plan');
      const top = document.querySelector('.phone-bench__top');
      const note = document.querySelector('.phone-bench__note');
      // スマホは触れると少し傾く・膨らむので、大きさでなく中心で位置を測る
      const b = bench.getBoundingClientRect();
      const p = phone.getBoundingClientRect();
      const left = p.left + p.width / 2 - b.left - 142;
      const right = b.right - (p.left + p.width / 2) - 142;
      return {
        left,
        right,
        phone: phone.offsetWidth,
        bench: b.width,
        top: top.getBoundingClientRect().width,
        note: note.getBoundingClientRect().width,
        plan: getComputedStyle(plan).display !== 'none' && plan.getBoundingClientRect().width > 0 ? plan.getBoundingClientRect().toJSON() : null,
        benchBox: bench.getBoundingClientRect().toJSON(),
        phoneBox: phone.getBoundingClientRect().toJSON(),
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
  const on = await place();
  const mark = `${width}px`;
  t.ok(`${mark}: スマホの幅は 284px のまま`, on.phone === 284, String(on.phone));
  // 760px 以下は、見本全体が 284px の 1 列になる（従来どおり）
  const full = width > 760 ? on.bench : 284;
  t.ok(`${mark}: スイッチと注釈の幅は変わらない`, Math.abs(on.top - full) <= 1 && Math.abs(on.note - full) <= 1, JSON.stringify({ top: on.top, note: on.note, bench: on.bench }));
  if (width > 1240) {
    t.ok(`${mark}: 点線の枠があるので、スマホは左に寄っている`, Math.abs(on.left) <= 3, String(on.left));
    t.ok(`${mark}: 点線の枠は、スマホの右にあり、見本からはみ出さない`, on.plan && on.plan.left >= on.phoneBox.right && on.plan.right <= on.benchBox.right + 0.5, JSON.stringify(on.plan));
  } else {
    t.ok(`${mark}: 点線の枠は出ない`, on.plan === null);
    t.ok(`${mark}: スマホは見本の中央にある（左右の余白の差 3px 以内）`, Math.abs(on.left - on.right) <= 3, `${on.left} / ${on.right}`);
  }
  t.ok(`${mark}: 横スクロールが出ない`, on.over <= 0, String(on.over));
  await t.shot('phone-on');
  // プラグインを外すと、3 列ぶんの画面が枠を突き破る。それでも、スマホの位置は動かず、横スクロールも出ない
  await page.locator('.phone-bench .switch').click();
  await page.waitForTimeout(1200);
  const off = await place();
  t.ok(`${mark}: 外した状態でも、スマホは動かない`, Math.abs(off.left - on.left) <= 3 && Math.abs(off.right - on.right) <= 3, `${off.left} / ${off.right}`);
  t.ok(`${mark}: 外して 3 列がはみ出しても、横スクロールが出ない`, off.over <= 0, String(off.over));
  await t.shot('phone-off');
}

async function noWebgl(t) {
  const { page } = t;
  await t.home();
  await settled(page);
  t.ok('WebGL なしでも、図でレースができる', /早く着きました/.test(await t.text('[data-verdict]')));
  await t.shot('race');
  const knob = page.locator('[data-knob]').first();
  const mine = () => page.locator('[data-svg="mine"]').getAttribute('d');
  const before = await mine();
  await knob.focus();
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(300);
  t.ok('図のレールも曲がる', (await mine()) !== before);
  await page.locator('[data-tool="tape"]').click();
  await t.until(() => document.querySelector('[data-svg="ghost"]').hasAttribute('d'));
  t.ok('図でも、道具が使える', true);
  await t.show('[data-orrery]');
  await t.until(() => /描き直しを表示できません/.test(document.querySelector('[data-label]').textContent));
  t.ok('天体模型は実物の画像を出す', true);
  // WebGL がなくても、スライダーからコマンドが変わり、キーボードだけで寄り道になる
  const frame = page.locator('#o-frame');
  await frame.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await t.until(() => /out\/frames 2$/.test(document.querySelector('[data-command]').textContent));
  t.ok('代替表示でも、フレームのスライダーでコマンドが変わる', true, await t.text('[data-command]'));
  t.ok('寄り道「天体模型」がキーボードだけで記録される', (await t.found()).includes('orrery'));
  t.ok('代替表示の説明が、操作を伝える', /スライダーを動かすと/.test(await t.text('[data-label]')));
  // 描き直しがない環境でも、夜は夜用の実物の画像が見える
  const shown = () => page.evaluate(() => [...document.querySelectorAll('.orrery__view img')].filter((i) => getComputedStyle(i).visibility === 'visible').map((i) => i.hasAttribute('data-real-night') ? 'night' : 'day').join());
  const dayShown = await shown();
  await page.evaluate(() => (document.documentElement.dataset.light = 'night'));
  t.ok('代替表示でも、昼は昼用・夜は夜用の画像が 1 枚だけ見える', dayShown === 'day' && (await shown()) === 'night', `${dayShown} → ${await shown()}`);
}

async function reread(t) {
  const { page } = t;
  await page.goto(`${BASE}/notes/about-this-site/`);
  const finish = () => page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await finish();
  await t.until(() => document.querySelector('[data-count]').textContent === '1');
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await t.until(() => !document.querySelector('.reader a[data-past]'));

  const report = await page.context().newPage();
  await report.goto(`${BASE}/#log`);
  await report.locator('[data-report-clear]').click();
  await t.until(() => document.querySelector('[data-count]').textContent === '0');
  await finish();
  await t.until(() => !document.querySelector('.reader a:not([data-past])'));
  const found = await t.found();
  t.ok('別タブで記録を消しても、同じ記事を再読すると記録される', found.join() === 'note', JSON.stringify(found));
  await report.close();
}

/** 記事から戻る・別のタブ・保存できない環境で、寄り道の記録が上書きされない */
async function sync(t) {
  const { page } = t;
  await t.home();
  const other = await page.context().newPage();
  await other.goto(BASE);
  const stored = () => page.evaluate(() => (localStorage.getItem('zrg:found') ?? '').split(',').filter(Boolean).sort().join());
  // 別のタブが記録を書く。storage イベントで、こちらの数も追いつく
  await other.evaluate(() => localStorage.setItem('zrg:found', 'note'));
  await t.until(() => document.querySelector('[data-count]').textContent === '1');
  t.ok('別のタブが書いた寄り道が、部品箱の数に反映される', true);
  await page.locator('label:has(input[value="straight"])').click();
  await t.until(() => (localStorage.getItem('zrg:found') ?? '').includes('straight'));
  t.ok('その後の追加が、別のタブの記録を消さない', (await stored()) === 'note,straight', await stored());
  // 戻る操作で復元された古いページ。storage イベントを受けずに、保存値だけが進んだ状態を作る
  await page.evaluate(() => localStorage.setItem('zrg:found', 'note,straight,ruler'));
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await t.until(() => document.querySelector('[data-count]').textContent === '3');
  t.ok('pageshow で、最新の記録に表示が追いつく', true);
  await page.evaluate(() => localStorage.setItem('zrg:found', 'note,straight,ruler,gear'));
  await page.evaluate(() => document.querySelector('[data-gear-push]').click());
  await page.waitForTimeout(300);
  t.ok('追記の直前にも読み直し、古いメモリの上書きで消えない', (await stored()) === 'gear,note,ruler,straight', await stored());
  // 別のタブで消した記録を、こちらが復活させない
  await other.evaluate(() => localStorage.setItem('zrg:found', ''));
  await t.until(() => document.querySelector('[data-count]').textContent === '0');
  await page.evaluate(() => document.querySelector('[data-gear-push]').click());
  await page.waitForTimeout(300);
  t.ok('別のタブで消した記録を、復活させない', (await stored()) === 'gear', await stored());
  await page.reload();
  t.ok('再読み込みしても、記録が残る', (await t.found()).join() === 'gear');
  await other.close();
}

/** 保存できない環境でも、メモリ内の記録は消えない */
async function noStorage(t) {
  const { page } = t;
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('quota', 'QuotaExceededError');
    };
  });
  await t.home();
  await page.evaluate(() => document.querySelector('[data-gear-push]').click());
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector('[data-gear-push]').click());
  await t.until(() => document.querySelector('[data-count]').textContent === '1');
  await page.waitForTimeout(1200);
  t.ok('保存できなくても、その場の記録（部品箱）は消えない', (await t.text('[data-count]')) === '1');

  // 試し書き（zrg:probe）は通るが、記録（zrg:found）の書き込みだけ失敗する場合。未保存の発見を、次の同期で消さない
  const partial = await page.context().newPage();
  const partialProblems = [];
  partial.on('pageerror', (e) => partialProblems.push(e.message));
  await partial.addInitScript(() => {
    const set = Storage.prototype.setItem;
    window.__foundFails = true;
    Storage.prototype.setItem = function (key, value) {
      if (window.__foundFails && key === 'zrg:found') throw new DOMException('quota', 'QuotaExceededError');
      return set.call(this, key, value);
    };
  });
  await partial.goto(BASE);
  await partial.waitForSelector('[data-race][data-ready="svg"]', { timeout: 25000 });
  const shown = () => partial.evaluate(() => document.querySelector('[data-count]').textContent);
  await partial.evaluate(() => document.querySelector('[data-gear-push]').click());
  await partial.waitForFunction(() => document.querySelector('[data-count]').textContent === '1', null, { timeout: 8000 });
  await partial.locator('label:has(input[value="straight"])').click();
  await partial.waitForFunction(() => document.querySelector('[data-count]').textContent === '2', null, { timeout: 8000 });
  await partial.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await partial.evaluate(() => dispatchEvent(new StorageEvent('storage', { key: 'zrg:found' })));
  await partial.waitForTimeout(600);
  t.ok('記録の書き込みだけ失敗しても、歯車→まっすぐ→pageshow・storage の後に 2 件が残る', (await shown()) === '2' && (await partial.evaluate(() => localStorage.getItem('zrg:found'))) === null, await shown());
  const listed = await partial.evaluate(() => document.querySelectorAll('.report__list li:not([hidden]) [data-done]:not([hidden])').length);
  t.ok('日報の「見つけた寄り道」も 2 件のまま', listed === 2, String(listed));
  // 保存できるようになった後の同期で、メモリ内の 2 件を書き込む
  await partial.evaluate(() => {
    window.__foundFails = false;
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await partial.waitForTimeout(300);
  t.ok('保存できるようになったら、次の同期で未保存の 2 件を書き込む', (await partial.evaluate(() => (localStorage.getItem('zrg:found') ?? '').split(',').sort().join())) === 'gear,straight' && (await shown()) === '2');
  t.ok('部分的な保存失敗でもページ例外は出ない', partialProblems.length === 0, partialProblems.join());
  await partial.close();
}

/** タブを離れたら転がる音を止め、非表示の間は鳴らし直さない */
async function soundStops(t) {
  const { page } = t;
  await page.addInitScript(probes);
  await page.addInitScript(() => localStorage.setItem('zrg:sound', 'on'));
  await t.home();
  await page.locator('[data-slow]').check();
  await page.locator('[data-go]').click();
  await t.until(() => window.__probe.loops.start >= 1, null, 20000);
  t.ok('音をオンにして転がすと、転がる音が鳴る', true);
  const hide = (hidden) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  const loops = () => page.evaluate(() => ({ ...window.__probe.loops }));
  await hide(true);
  await page.waitForTimeout(400);
  const stopped = await loops();
  t.ok('タブを離れると、転がる音を止める', stopped.stop >= 1 && stopped.stop === stopped.start, JSON.stringify(stopped));
  await page.waitForTimeout(900);
  t.ok('非表示の間は、音を作り直さない', (await loops()).start === stopped.start, JSON.stringify(await loops()));
  await hide(false);
  await t.until((n) => window.__probe.loops.start > n, stopped.start, 8000);
  t.ok('戻ってくると、進行中の操作だけで音が再開する', true);
  const before = await loops();
  await page.evaluate(() => dispatchEvent(new Event('pagehide')));
  await page.waitForTimeout(300);
  t.ok('pagehide でも、転がる音を止める', (await loops()).stop > before.stop);
}

/** 天体模型の初期化が途中で失敗しても、実画像とコマンド更新が使える */
function orreryFails(kind) {
  return async (t) => {
    const { page } = t;
    await page.addInitScript((kind) => {
      const gl = WebGL2RenderingContext.prototype;
      // 天体模型の canvas だけを壊す。レース本体の 3D には触れない
      window.__broken = 0;
      const break_ = (name, value) => {
        const original = gl[name];
        gl[name] = function (...args) {
          if (!this.canvas?.closest?.('.orrery')) return original.apply(this, args);
          window.__broken++;
          return value;
        };
      };
      if (kind === 'compile') break_('getShaderParameter', false);
      if (kind === 'link') break_('getProgramParameter', false);
      if (kind === 'framebuffer') break_('checkFramebufferStatus', 0x8cd6);
    }, kind);
    await t.home();
    await t.show('[data-orrery]');
    await t.until(() => /描き直しを表示できません/.test(document.querySelector('[data-label]').textContent), null, 20000);
    const state = await page.evaluate(() => ({ live: 'live' in document.querySelector('[data-orrery]').dataset, opacity: getComputedStyle(document.querySelector('.orrery canvas')).opacity, real: document.querySelector('[data-real]').disabled }));
    t.ok(`${kind} の失敗でも、実画像のまま表示し、canvas は出さない`, !state.live && state.opacity === '0' && state.real, JSON.stringify(state));
    await page.locator('#o-samples').fill('2');
    t.ok('失敗後も、スライダーでコマンドが変わる', /--samples 4 /.test(await t.text('[data-command]')), await t.text('[data-command]'));
    await page.locator('#o-frame').focus();
    await page.keyboard.press('ArrowRight');
    await t.until(() => (localStorage.getItem('zrg:found') ?? '').includes('orrery'));
    t.ok('失敗後も、キーボードで寄り道「天体模型」が記録される', true);
    // 模擬した GL メソッドに実際に到達した（拡張が無くて先に代替表示へ進んだのではない）
    const reached = await page.evaluate(() => window.__broken);
    t.ok(`${kind} の模擬した GL メソッドに実際に到達した`, reached >= 1, String(reached));
    // 想定した失敗の警告（天体模型の初期化の警告で、発生元が orrery のスクリプト）だけを外す。それ以外のエラー・pageerror は残す
    t.expect(`${kind} の失敗で出る天体模型の警告`, /^warning: 天体模型の描き直しを始められません[\s\S]*\/_astro\/orrery\.[\w-]+\.js/);
  };
}

/** 簡体字の切り替え。遅い読み込みでも最後の操作が勝ち、失敗したら元へ戻る */
async function glyphFont(t) {
  const { page } = t;
  let delay = 1500;
  let fail = false;
  await page.route('**/noto-sans-sc-subset.*.woff2', async (route) => {
    if (fail) return route.abort();
    await new Promise((r) => setTimeout(r, delay));
    await route.continue();
  });
  await t.home();
  await t.show('[data-glyphs]');
  await page.waitForTimeout(600);
  const sc = () => page.evaluate(() => 'sc' in document.documentElement.dataset);
  await page.locator('.glyphs__page').click();
  await page.waitForTimeout(150);
  await page.locator('.glyphs__page').click();
  await page.waitForTimeout(5000);
  t.ok('読み込み中にオンからオフへ戻すと、完了後も日本語の字形のまま', !(await sc()) && !(await page.locator('[data-page-glyph]').isChecked()));
  fail = true;
  await page.reload();
  await t.show('[data-glyphs]');
  await page.waitForTimeout(600);
  await page.locator('.glyphs__page').click();
  await t.until(() => /取得できませんでした/.test(document.querySelector('[data-page-glyph-say]').textContent), null, 8000);
  t.ok('取得に失敗すると、スイッチは元のオフに戻り、案内が出る', !(await sc()) && !(await page.locator('[data-page-glyph]').isChecked()));
  // 差し止めた簡体字フォントの取得失敗だけを外す。別のファイルの読み込み失敗や pageerror は残す
  t.expect('差し止めた簡体字フォントの読み込み失敗', /^error: Failed to load resource: net::ERR_FAILED @ \S*\/_astro\/noto-sans-sc-subset\.[\w-]+\.woff2$/);
}

/** 見出しの文字と案内の副文に、つまみ（上下の矢印まで）と青線が掛かっている数を返す。SVG 表示の時だけ線も測る */
const headHits = (page) =>
  page.evaluate(() => {
    const pad = 4;
    const texts = [...document.querySelectorAll('.race__head .letters i, .race__head p')].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
    const cross = (b) => texts.some((r) => b.r > r.left - pad && b.l < r.right + pad && b.b > r.top - pad && b.t < r.bottom + pad);
    const knobs = [];
    document.querySelectorAll('[data-knob]').forEach((k, i) => {
      const c = k.getBoundingClientRect();
      const x = c.x + c.width / 2;
      const y = c.y + c.height / 2;
      if (cross({ l: x - 14, r: x + 14, t: y - 28, b: y + 28 })) knobs.push(i + 1);
    });
    let rail = 0;
    const path = document.querySelector('[data-svg="mine"]');
    if (path && getComputedStyle(path.closest('svg')).opacity !== '0') {
      const m = path.getScreenCTM();
      const total = path.getTotalLength();
      for (let d = 0; d <= total; d += 3) {
        const q = path.getPointAtLength(d);
        const x = m.a * q.x + m.c * q.y + m.e;
        const y = m.b * q.x + m.d * q.y + m.f;
        if (cross({ l: x - 3, r: x + 3, t: y - 3, b: y + 3 })) rail++;
      }
    }
    const stage = document.querySelector('[data-stage]').getBoundingClientRect();
    const low = Math.max(...texts.map((r) => r.bottom));
    return { knobs, rail, textBottom: Math.round(low), stageTop: Math.round(stage.top), texts: texts.length };
  });

/** 副文・昼夜・各プリセットで、つまみの矢印が文に重ならない。右端を上限にして再読込しても、見出し・副文と青線・つまみが分かれている */
async function raceLayout(t) {
  const { page } = t;
  await t.home();
  const wide = page.viewportSize().width >= 760;
  const covered = () =>
    page.evaluate(() => {
      // 副文（p）だけを対象にする。上限まで上げた矢印が大見出しに掛かるのは、見出しが 3D の上に重なる設計のため
      const head = [...document.querySelectorAll('.race__head p')].map((e) => e.getBoundingClientRect());
      const hits = [];
      document.querySelectorAll('[data-knob]').forEach((k, i) => {
        const c = k.getBoundingClientRect();
        const x = c.x + c.width / 2;
        const y = c.y + c.height / 2;
        // 上下の矢印まで含めた範囲
        const box = { l: x - 12, r: x + 12, t: y - 32, b: y + 32 };
        if (head.some((h) => box.r > h.left && box.l < h.right && box.b > h.top && box.t < h.bottom)) hits.push(i + 1);
      });
      return hits;
    });
  for (const night of [false, true]) {
    await page.evaluate((night) => {
      document.documentElement.dataset.light = night ? 'night' : 'day';
    }, night);
    for (const preset of ['straight', 'zigzag', 'dive', 'cycloid']) {
      await page.locator(`label:has(input[value="${preset}"])`).click();
      await page.waitForTimeout(700);
      const hits = await covered();
      if (wide) t.ok(`${night ? '夜' : '昼'}・${preset}: 矢印が副文に重ならない`, hits.length === 0, hits.join());
    }
    // 右端のつまみを上限まで上げる
    const knob = page.locator('[data-knob]').nth(3);
    await knob.focus();
    await page.keyboard.press('End');
    await page.waitForTimeout(700);
    if (wide) t.ok(`${night ? '夜' : '昼'}・右端のつまみが上限でも、矢印が副文に重ならない`, (await covered()).length === 0, (await covered()).join());
    // 上限を保存して再読込しても、見出しの文字・副文と、つまみ・青線が重ならない
    await page.waitForTimeout(500);
    for (const when of ['上限にした直後', '保存して再読込した後']) {
      if (when === '保存して再読込した後') {
        await page.evaluate(() => new Promise((r) => setTimeout(r, 400)));
        await page.reload();
        await page.waitForSelector('[data-race][data-ready="svg"]', { timeout: 25000 });
        await page.evaluate((night) => {
          document.documentElement.dataset.light = night ? 'night' : 'day';
        }, night);
        await page.waitForTimeout(700);
        t.ok(`${night ? '夜' : '昼'}・再読込しても右端のつまみは上限 150cm のまま`, (await page.locator('[data-knob]').nth(3).getAttribute('aria-valuenow')) === '150');
      }
      const hit = await headHits(page);
      t.ok(
        `${night ? '夜' : '昼'}・右端が上限（${when}）: 大見出し・副文と、つまみ・青線が重ならない`,
        hit.texts >= 10 && hit.knobs.length === 0 && hit.rail === 0 && hit.textBottom <= hit.stageTop + 1,
        JSON.stringify(hit),
      );
    }
  }
  await t.shot('race-layout');
  const under = await page.evaluate(() => getComputedStyle(document.querySelector('.s-straight-under')).stroke);
  t.ok('白い直線の下に、暗色の下線がある', /rgb\(22, 24, 27\)/.test(under), under);
  await t.noOverflow('レース');
}

/**
 * 3D の模型で、低い位置のつまみがほかの操作部（道具の札・操作パネル）に隠れない。
 * 「急降下」・左端 50 cm・各つまみの下限 6 cm を保存して再読込しても、
 * 昼夜どちらでも、赤いつまみの中心に対応するボタンがあり、そこから上へ引き直せる
 */
async function raceLow(t) {
  const { page } = t;
  const scenarios = {
    急降下: [0.4, 0.12, 0.08, 0.12],
    左端50cm: [0.5, 0.12, 0.08, 0.12],
    '1番目が下限6cm': [0.06, 0.12, 0.08, 0.12],
    '2番目が下限6cm': [0.4, 0.06, 0.08, 0.12],
    '3番目が下限6cm': [0.4, 0.12, 0.06, 0.12],
    '4番目が下限6cm': [0.4, 0.12, 0.08, 0.06],
  };
  await t.home();
  // 実際の操作で保存されることも確かめる（急降下から、2 番目を Home で下限へ）
  await page.locator('label:has(input[value="dive"])').click();
  await page.locator('[data-knob]').nth(1).focus();
  await page.keyboard.press('Home');
  await page.waitForTimeout(700);
  await page.reload();
  await page.waitForSelector('[data-race][data-ready="3d"]', { timeout: 25000 });
  t.ok('操作で下限 6 cm にして再読込しても、2 番目は 6 cm のまま', (await page.locator('[data-knob]').nth(1).getAttribute('aria-valuenow')) === '6');

  const probe = () =>
    page.evaluate(() => {
      const panel = document.querySelector('.race__panel').getBoundingClientRect();
      const tags = [...document.querySelectorAll('.race__tools .tag')].map((e) => ({ name: e.textContent.trim(), r: e.getBoundingClientRect() }));
      const out = [];
      document.querySelectorAll('[data-knob]').forEach((k, i) => {
        const c = k.getBoundingClientRect();
        const x = c.x + c.width / 2;
        const y = c.y + c.height / 2;
        // 赤い輪と上下の矢印まで含めた範囲
        const box = { l: x - 16, r: x + 16, t: y - 32, b: y + 32 };
        const hit = document.elementFromPoint(x, y);
        const over = tags.filter((g) => box.r > g.r.left && box.l < g.r.right && box.b > g.r.top && box.t < g.r.bottom).map((g) => g.name);
        out.push({
          i: i + 1,
          x: Math.round(x),
          y: Math.round(y),
          hit: hit === k || k.contains(hit),
          over,
          panel: box.b > panel.top,
          value: Number(k.getAttribute('aria-valuenow')),
        });
      });
      return out;
    });

  for (const [name, knobs] of Object.entries(scenarios)) {
    await page.evaluate((v) => localStorage.setItem('zrg:knobs', v.map((n) => n.toFixed(3)).join()), knobs);
    await page.reload();
    await page.waitForSelector('[data-race][data-ready="3d"]', { timeout: 25000 });
    for (const light of ['day', 'night']) {
      await page.evaluate((light) => {
        document.documentElement.dataset.light = light;
        document.dispatchEvent(new CustomEvent('zrg:light'));
      }, light);
      // ポインターの傾きで投影が少し動くので、両端と中央で測る
      const w = page.viewportSize().width;
      const h = page.viewportSize().height;
      for (const [px, py] of [[w / 2, h / 2], [4, h - 4], [w - 4, 4]]) {
        await page.mouse.move(px, py);
        await page.waitForTimeout(900);
        const rows = await probe();
        const bad = rows.filter((r) => !r.hit || r.over.length || r.panel);
        t.ok(`${name}・${light === 'day' ? '昼' : '夜'}・ポインター (${Math.round(px)},${Math.round(py)}): つまみが札・パネルに隠れない`, bad.length === 0, JSON.stringify(bad));
      }
      await page.mouse.move(w / 2, h / 2);
      await page.waitForTimeout(900);
    }
    // 中心から上へ引き直せる（下限のものは 1 つずつ）
    await page.evaluate(() => (document.documentElement.dataset.light = 'day'));
    const rows = await probe();
    for (const r of rows) {
      if (name.includes('番目') && r.i !== Number(name[0])) continue;
      const knob = page.locator('[data-knob]').nth(r.i - 1);
      const was = Number(await knob.getAttribute('aria-valuenow'));
      await t.drag(line({ x: r.x, y: r.y }, { x: r.x, y: r.y - 60 }));
      const now = Number(await knob.getAttribute('aria-valuenow'));
      t.ok(`${name}: ${r.i} 番目の中心から上へ引き直せる`, now > was + 5, `${was}cm → ${now}cm`);
      await page.waitForTimeout(150);
    }
  }
  await t.noOverflow('レース');
}

/** 狭い画面の記事では、部品箱が本文の文字に掛からない（掛かる間は箱がしまう） */
async function articleBox(t) {
  const { page } = t;
  await page.addInitScript(() => localStorage.setItem('zrg:found', 'straight'));
  for (const id of ['detour-race', 'about-this-site']) {
    await page.goto(`${BASE}/notes/${id}/`);
    await page.waitForTimeout(800);
    const height = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    const seen = { visible: 0, hit: [] };
    for (let y = 0; y <= height; y += 120) {
      await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), y);
      // 箱がしまう動きは 0.3 秒かかる
      await page.waitForTimeout(450);
      const r = await page.evaluate(() => {
        const parts = document.querySelector('[data-parts]');
        if (getComputedStyle(parts).visibility === 'hidden') return { hidden: true, hit: false };
        const tag = parts.querySelector('.parts__count').getBoundingClientRect();
        const box = parts.getBoundingClientRect();
        const l = Math.min(tag.left, box.left), r = Math.max(tag.right, box.right), tp = Math.min(tag.top, box.top), b = Math.max(tag.bottom, box.bottom);
        const range = document.createRange();
        let hit = false;
        for (const e of document.querySelectorAll('main :is(p, li, td, th, pre, figcaption, h2, h3, blockquote)')) {
          range.selectNodeContents(e);
          if ([...range.getClientRects()].some((q) => q.width && r > q.left && l < q.right && b > q.top && tp < q.bottom)) hit = true;
        }
        return { hidden: false, hit };
      });
      if (!r.hidden) seen.visible++;
      if (r.hit) seen.hit.push(y);
    }
    t.ok(`記事 ${id}（狭幅）: 部品箱が本文の文字に掛からない`, seen.hit.length === 0, JSON.stringify(seen));
  }
}

/** スクリプトを切っていても、文章とリンクに届く */
async function noScript(t) {
  const { page } = t;
  await page.goto(BASE);
  const shown = await page.locator('h1, h2:not(.sr):not(#shutter-title), h3, .work__text p, .notes a').evaluateAll((els) =>
    els.filter((e) => !e.closest('dialog, [hidden], .report__grid') && !e.getClientRects().length).map((e) => e.textContent.trim().slice(0, 20)),
  );
  t.ok('見出しと本文がすべて見える', shown.length === 0, shown.join(' | '));
  await t.noOverflow('スクリプトなし');
  // 動かない操作部は隠れ、Tab で止まるのはリンクだけ
  const deadControls = await page.evaluate(() =>
    [...document.querySelectorAll('button, input, summary, [role="slider"]')].filter((e) => !e.closest('dialog, [hidden]') && e.getClientRects().length).map((e) => `${e.tagName}.${e.className}`),
  );
  t.ok('スクリプトなしでは、無反応のボタン・入力が見えていない', deadControls.length === 0, deadControls.join(' | '));
  // 空の進捗バーと、操作を前提にした案内文は出さない。見えているページ内リンクの行き先は、すべて表示されている
  const idle = await page.evaluate(() => [...document.querySelectorAll('progress, [data-steps]')].filter((e) => e.getClientRects().length).map((e) => e.tagName));
  t.ok('スクリプトなしでは、空の進捗バー・空の一覧が見えていない', idle.length === 0, idle.join());
  const body = await page.evaluate(() => document.body.innerText);
  const stale = ['左上を押すと', '境目を左右に動かすと', '赤いつまみを上下に', '絵を横へはじくと'].filter((w) => body.includes(w));
  t.ok('スクリプトなしでは、操作できない部品の操作案内が出ていない', stale.length === 0, stale.join());
  const dead = await page.evaluate(() =>
    [...document.querySelectorAll('a[href*="#"]')]
      .filter((a) => a.getClientRects().length)
      .filter((a) => {
        const id = decodeURIComponent(new URL(a.href).hash.slice(1));
        const target = id && document.getElementById(id);
        return id && (!target || !target.getClientRects().length);
      })
      .map((a) => a.getAttribute('href')),
  );
  t.ok('見えているページ内リンクの行き先が、すべて表示されている', dead.length === 0, dead.join());
  t.ok('「折れ尺を曲げる」は、通常の文として日報の一覧に残る', (await page.locator('.report__list li', { hasText: '折れ尺を曲げる' }).first().innerText()).includes('折れ尺を曲げる') && (await page.locator('.report__list a[href="/#ruler"]').evaluateAll((l) => l.filter((a) => a.getClientRects().length).length)) === 0);
  const stops = new Set();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    stops.add(await page.evaluate(() => document.activeElement.tagName));
  }
  t.ok('Tab で止まるのはリンクだけ', [...stops].every((tag) => ['A', 'BODY', 'HTML'].includes(tag)), [...stops].join());
  t.ok('「その場で触れます」はスクリプトなしでは出さず、代わりの案内がある', /JavaScript を有効にすると見本にその場で/.test(await page.locator('#work').innerText()) && !/（その場で触れます）/.test(await page.locator('#work').innerText()));
  await t.shot('top');
  await page.screenshot({ path: `${SHOTS}/noscript-full.png`, fullPage: true });
}

/** 何もしていない時に CPU を使わず、スクロール中も滑らかに動くか */
async function speed(t) {
  const { page } = t;
  await t.home();
  await settled(page);
  await t.show('#ruler');
  await page.waitForTimeout(5000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const busy = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const a = await busy();
  await page.waitForTimeout(1500);
  const b = await busy();
  t.ok('眺めている間は、ほぼ何も動かしていない', b.TaskDuration - a.TaskDuration < 0.15, `1.5 秒のうち ${((b.TaskDuration - a.TaskDuration) * 1000).toFixed(0)} ms`);
  // 遅い端末のつもりで CPU を 4 分の 1 にし、読み進める
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const frames = await page.evaluate(async () => {
    scrollTo({ top: 600, behavior: 'instant' });
    const times = [];
    let last = performance.now();
    await new Promise((done) => {
      const step = (now) => {
        times.push(now - last);
        last = now;
        scrollBy({ top: 16, behavior: 'instant' });
        if (times.length < 260) requestAnimationFrame(step);
        else done();
      };
      requestAnimationFrame(step);
    });
    times.sort((x, y) => x - y);
    return { half: times[130], slow: times[Math.floor(260 * 0.95)] };
  });
  t.ok('CPU を 4 分の 1 にしても、スクロールの 95% が 34 ms 以内に描ける', frames.slow <= 34, `中央値 ${frames.half.toFixed(1)} ms、95% ${frames.slow.toFixed(1)} ms`);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
}

/** 読みやすさ。文字と背景の比、はみ出し、押せる大きさ */
async function layout(t) {
  const { page } = t;
  await t.home();
  await t.noOverflow('トップ');
  // 画面に収まるべき文字とボタンが、親からはみ出していない
  const cut = await page.evaluate(() =>
    [...document.querySelectorAll('h1, h2, h3, p, .button, label, dt, dd, .header *')]
      .filter((e) => e.getClientRects().length && !e.closest('.phone, .scroll, .sr, .shutter, svg, .pull, .letters i, .toast') && !e.matches('.sr'))
      .filter((e) => {
        const b = e.getBoundingClientRect();
        return b.right > innerWidth + 1 || b.left < -1 || (e.scrollWidth > e.clientWidth + 3 && !['inline'].includes(getComputedStyle(e).display) && !e.closest('.letters'));
      })
      .map((e) => `${e.tagName}.${e.className}:${e.textContent.trim().slice(0, 20)}`),
  );
  t.ok('文字とボタンがはみ出していない', cut.length === 0, cut.join(' | '));
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('button, .button, .header a, .footer a, .check, .switch, .report__list a:not([hidden])')]
      .filter((e) => e.getClientRects().length && !e.closest('dialog'))
      .filter((e) => e.getBoundingClientRect().height < 43.5)
      .map((e) => `${e.className}:${e.textContent.trim().slice(0, 16)}`),
  );
  t.ok('押す場所の高さが 44px 以上ある', small.length === 0, small.join(' | '));

  // 昼と夜、点灯前と後、まっすぐな間の、どの組み合わせでも読める
  const contrast = () =>
    page.evaluate(() => {
      const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const rgb = (color) => {
        canvas.clearRect(0, 0, 1, 1);
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
        return [r, g, b, a / 255];
      };
      const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3]));
      const light = (c) => {
        const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const bad = [];
      for (const e of document.querySelectorAll('h1, h2, h3, p, li, a, b, small, span, dt, dd, label, legend, button, time, output, code')) {
        if (e.closest('dialog, .sr, .phone__app, .phone__out, [aria-hidden="true"]:not(.letters__row), [hidden], .race__head, .toast, noscript')) continue;
        if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || !e.getClientRects().length) continue;
        const layers = [];
        for (let p = e; p; p = p.parentElement) layers.unshift(rgb(getComputedStyle(p).backgroundColor));
        const back = layers.reduce((under, top) => over(top, under), [255, 255, 255]);
        const style = getComputedStyle(e);
        const front = over(rgb(style.color), back);
        const [x, y] = [light(front), light(back)].sort((a, b) => b - a);
        const ratio = (x + 0.05) / (y + 0.05);
        const large = parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.6 && Number(style.fontWeight) >= 600);
        if (ratio < (large ? 3 : 4.5)) bad.push(`${ratio.toFixed(2)} ${e.className || e.tagName}「${e.textContent.trim().slice(0, 14)}」`);
      }
      return bad;
    });
  for (const lit of [false, true])
    for (const light of ['day', 'night'])
      for (const shape of ['bent', 'straight']) {
        await page.evaluate(
          ([light, shape, lit]) => {
            document.documentElement.dataset.light = light;
            document.documentElement.dataset.shape = shape;
            for (const z of document.querySelectorAll('[data-zone]')) z.toggleAttribute('data-live', lit);
          },
          [light, shape, lit],
        );
        await page.waitForTimeout(700);
        const bad = await contrast();
        t.ok(`文字と背景の比が足りている: ${light} / ${shape} / ${lit ? '点灯' : '点灯前'}`, bad.length === 0, bad.slice(0, 8).join(' | '));
      }
  await page.evaluate(() => {
    document.documentElement.dataset.light = 'day';
    document.documentElement.dataset.shape = 'bent';
  });
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += innerHeight * 0.5) {
      scrollTo({ top: y, behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 90));
    }
    scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/full-${page.viewportSize().width}.png`, fullPage: true });
}

// --- 寝床の猫 ---
const cat = {
  mode: (page) => page.locator('[data-cat]').getAttribute('data-mode'),
  /** 足もとの中央（画面の px） */
  feet: (page) =>
    page.locator('[data-cat]').evaluate((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.bottom };
    }),
  /** 猫パンチや昼寝のような一瞬の状態を取りこぼさないよう、状態の履歴を残す */
  async trace(page) {
    await page.evaluate(() => {
      const el = document.querySelector('[data-cat]');
      window.__modes = [el.dataset.mode];
      new MutationObserver(() => {
        if (window.__modes.at(-1) !== el.dataset.mode) window.__modes.push(el.dataset.mode);
      }).observe(el, { attributes: true, attributeFilter: ['data-mode'] });
    });
  },
  modes: (page) => page.evaluate(() => window.__modes),
  /** 猫の絵。色の数え上げと、変わったかどうかの比較に使う */
  pixels: (page) =>
    page.locator('[data-cat] canvas').evaluate((c) => {
      const copy = new OffscreenCanvas(c.width, c.height).getContext('2d', { willReadFrequently: true });
      copy.drawImage(c, 0, 0);
      const { data } = copy.getImageData(0, 0, c.width, c.height);
      let sum = 0;
      let painted = 0;
      let amber = 0;
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
        sum = (sum * 31 + r + g * 3 + b * 7 + a * 11) % 1000000007;
        if (a > 200) painted++;
        if (a > 200 && r > 230 && g > 180 && g < 225 && b > 60 && b < 140) amber++;
      }
      return { sum, painted, amber };
    }),
  until: (t, mode, timeout = 10000) => t.until((m) => document.querySelector('[data-cat]').dataset.mode === m, mode, timeout),
};
/** 音の源（発振器）の開始を数える。猫の声は発振器で作る */
const oscProbe = () => {
  window.__osc = 0;
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (...a) {
    window.__osc++;
    return start.apply(this, a);
  };
  // 毛糸玉の音は、雑音を鳴らす
  window.__noise = 0;
  const play = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) {
    window.__noise++;
    return play.apply(this, a);
  };
};

async function catPc(t) {
  const { page } = t;
  await page.addInitScript(oscProbe);
  await t.home();
  await t.until(() => !('opening' in document.documentElement.dataset));
  await cat.trace(page);
  const bed = page.locator('[data-cat-bed]');
  t.ok('初めての訪問では、猫は寝ている', (await cat.mode(page)) === 'sleep' && (await page.evaluate(() => localStorage.getItem('zrg:cat'))) === null);
  t.ok('寝床は、ボタンで、寝ている猫を起こすと伝える', (await bed.getAttribute('aria-label')) === '寝ている猫を起こす' && (await bed.evaluate((e) => e.tagName)) === 'BUTTON');
  t.ok('寝ている猫に zZ が出る', (await page.locator('.cat__z i').first().isVisible()));
  const box = await bed.boundingBox();
  const vp = page.viewportSize();
  t.ok('寝床は画面の左下に収まる', box.x >= 0 && box.y + box.height <= vp.height && box.x + box.width < vp.width / 3, JSON.stringify(box));
  const z = await page.evaluate(() => {
    const z = (s) => Number(getComputedStyle(document.querySelector(s)).zIndex);
    return { bed: z('[data-cat-bed]'), cat: z('[data-cat]'), parts: z('[data-parts]'), header: z('.header'), shutter: z('[data-shutter]'), cover: getComputedStyle(document.querySelector('[data-cat]')).pointerEvents };
  });
  t.ok('猫は押せず、ヘッダーより上、シャッターより下', z.cover === 'none' && z.cat > z.header && z.cat < z.shutter, JSON.stringify(z));
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-cat-bed]') !== null, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  t.ok('寝ている猫の上を押しても、寝床のボタンに届く', hit);
  await t.noOverflow('寝ている時');
  await t.shot('day-sleep');
  const dozing = await cat.pixels(page);
  t.ok('寝ている猫が描かれている', dozing.painted > 1500, `${dozing.painted} 画素`);
  // 近づくと薄目を開け、離れるとまた閉じる
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(700);
  t.ok('カーソルを近づけると、寝たまま薄目を開ける', (await cat.pixels(page)).sum !== dozing.sum && (await cat.mode(page)) === 'sleep');

  // 音を切ったままでは、起こしても鳴らない
  await bed.click();
  await cat.until(t, 'sit');
  t.ok('寝床を押すと、猫が起きて座る（起きる → 座る）', (await cat.modes(page)).join() === 'sleep,wake,sit', (await cat.modes(page)).join());
  t.ok('起きた猫の寝床は、猫を戻すと伝え、保存される', (await bed.getAttribute('aria-label')) === '猫を寝床へ戻す' && (await page.evaluate(() => localStorage.getItem('zrg:cat'))) === 'awake');
  t.ok('音が切れている間は、猫は鳴かない', (await page.evaluate(() => window.__osc)) === 0);
  await t.shot('day-awake-sit');

  // 追いかける
  await page.mouse.move(700, 300);
  await page.mouse.move(820, 360, { steps: 10 });
  await cat.until(t, 'walk', 3000);
  t.ok('寝床からは、跳んで出る', (await cat.modes(page)).includes('hop'), (await cat.modes(page)).join());
  await t.shot('day-walk');
  await t.until(() => document.querySelector('[data-cat]').dataset.mode === 'sit', null, 8000);
  const p = { x: 820, y: 360 };
  const f = await cat.feet(page);
  t.ok('カーソルの少し後ろの斜め下で止まる', Math.abs(f.x - (p.x - 44)) < 12 && Math.abs(f.y - (p.y + 46)) < 12, JSON.stringify(f));
  await t.shot('day-follow');
  // 猫の下のリンクも押せる
  const under = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.cat') === null, f);
  t.ok('猫の下にあるものは、猫に遮られない', under);
  await page.mouse.move(1100, 500, { steps: 12 });
  await t.until(() => document.querySelector('[data-cat]').dataset.mode === 'sit', null, 8000);
  const g = await cat.feet(page);
  t.ok('カーソルが動くと、ついて来る', g.x > f.x + 100, `${Math.round(f.x)} → ${Math.round(g.x)}`);

  // クリックの反応。遠くでは空振りせずに追いかけ、追いついた所では猫パンチ
  await page.mouse.click(300, 200);
  await cat.until(t, 'walk', 2000);
  await page.mouse.click(300, 200);
  await cat.until(t, 'sit', 8000);
  t.ok('遠くをクリックしても猫パンチはせず、追いかける', !(await cat.modes(page)).includes('swat'), (await cat.modes(page)).join());
  await page.mouse.click(300, 200);
  await page.waitForFunction(() => window.__modes.includes('swat'), null, { timeout: 2000 });
  t.ok('追いついた所でクリックすると、猫パンチをする', true);
  await t.shot('day-swat');
  await page.waitForTimeout(700);
  t.ok('猫パンチのあとは、また座る', (await cat.mode(page)) === 'sit', await cat.mode(page));
  // 追従中でも、リンクやボタンのクリックは普通に届く
  await page.locator('[data-sound]').click();
  t.ok('追従中でもボタンが押せる（音のスイッチ）', (await page.locator('[data-sound]').getAttribute('aria-pressed')) === 'true');
  await page.locator('[data-sound]').click();

  // 昼寝
  await cat.until(t, 'nap', 9000);
  t.ok('カーソルが 4 秒ほど止まると、昼寝する', true);
  await t.shot('day-nap');
  t.ok('昼寝の猫に zZ が出る', await page.locator('.cat__z i').first().isVisible());
  await page.mouse.move(600, 200, { steps: 6 });
  await t.until(() => document.querySelector('[data-cat]').dataset.mode !== 'nap', null, 3000);
  t.ok('カーソルが動くと、昼寝から起きる', true);

  // 再読込で、起きたまま戻る
  await page.reload();
  await page.waitForSelector('[data-cat][data-mode="sit"]', { timeout: 15000 });
  const b2 = await bed.boundingBox();
  const f2 = await cat.feet(page);
  t.ok('再読込しても、起きたまま寝床に座っている', Math.abs(f2.x - (b2.x + b2.width / 2)) < 2 && f2.y > b2.y);

  // 夜
  await page.evaluate(() => {
    document.documentElement.dataset.light = 'night';
  });
  await page.mouse.move(700, 300);
  await page.mouse.move(760, 340, { steps: 8 });
  await t.until(() => document.querySelector('[data-cat]').dataset.mode === 'sit' && document.querySelector('[data-cat]').dataset.face, null, 10000);
  await page.waitForTimeout(400);
  await t.shot('night-follow');
  // まばたきの瞬間を引かないよう、少し待って数え直す
  let eye = 0;
  for (let i = 0; i < 8 && eye < 12; i++) {
    eye = (await cat.pixels(page)).amber;
    await page.waitForTimeout(90);
  }
  t.ok('夜は、猫の目がやさしい色に光る', eye >= 12, `${eye} 画素`);
  await page.evaluate(() => {
    document.documentElement.dataset.light = 'day';
  });

  // 音。入れると、起きた時とクリックの時に鳴く
  await page.locator('[data-sound]').click();
  const base = await page.evaluate(() => window.__osc);
  await page.keyboard.press('Escape');
  await cat.until(t, 'home', 2000);
  await cat.until(t, 'sleep', 8000);
  t.ok('Escape で寝床へ歩いて戻り、寝る。保存も寝たに変わる', (await page.evaluate(() => localStorage.getItem('zrg:cat'))) === 'asleep' && (await bed.getAttribute('aria-label')) === '寝ている猫を起こす');
  t.ok('寝る時に、小さな声で鳴く', (await page.evaluate(() => window.__osc)) > base);
  const bed2 = await bed.boundingBox();
  const f3 = await cat.feet(page);
  t.ok('寝床に戻った猫は、寝床の上にいる', Math.abs(f3.x - (bed2.x + bed2.width / 2)) < 2 && f3.y > bed2.y && f3.y < bed2.y + bed2.height);
  const n0 = await page.evaluate(() => window.__osc);
  await page.waitForTimeout(600);
  await bed.focus();
  await page.keyboard.press('Enter');
  // カーソルが離れているので、座るとすぐ跳び出す。一瞬の「座る」ではなく、起き終わったことを待つ
  await t.until(() => !['sleep', 'wake'].includes(document.querySelector('[data-cat]').dataset.mode), null, 3000);
  t.ok('キーボード（Enter）でも起こせて、起きた時に鳴く', (await page.evaluate(() => window.__osc)) > n0);
  const n1 = await page.evaluate(() => window.__osc);
  await page.mouse.move(900, 300, { steps: 6 });
  await cat.until(t, 'walk', 4000);
  await cat.until(t, 'sit', 8000);
  await page.waitForTimeout(500);
  await page.mouse.click(900, 300);
  const n2 = await page.evaluate(() => window.__osc);
  await page.mouse.click(904, 304);
  await page.mouse.click(908, 308);
  const n3 = await page.evaluate(() => window.__osc);
  t.ok('クリックの時に鳴くが、続けて押しても 1 回だけ', n2 > n1 && n3 === n2, `${n1} → ${n2} → ${n3}`);
  // 寝床で寝かせる
  await bed.click();
  await cat.until(t, 'sleep', 8000);
  t.ok('寝床をもう一度押しても、寝床へ戻って寝る', (await page.evaluate(() => localStorage.getItem('zrg:cat'))) === 'asleep');
  await page.evaluate(() => (document.documentElement.dataset.light = 'night'));
  await page.waitForTimeout(200);
  await t.shot('night-sleep');
  await catShy(t);
}

/** スクロールすると、外の猫は紙と一緒に流されて、歩いて戻る。寝床の猫は耳を振るだけ */
async function catScroll(t) {
  const { page } = t;
  await t.home();
  await t.until(() => !('opening' in document.documentElement.dataset));
  const wheel = (dy) => page.mouse.wheel(0, dy);
  await page.waitForTimeout(1500);
  // 眠っている猫は、動かずに耳だけ振り、すぐ描画を止める
  const still = await cat.pixels(page);
  const at = await cat.feet(page);
  await wheel(150);
  const seen = new Set();
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(25);
    seen.add((await cat.pixels(page)).sum);
  }
  const f = await cat.feet(page);
  t.ok('寝ている猫は、スクロールで耳を振るだけで動かない', seen.size > 2 && (await cat.mode(page)) === 'sleep' && Math.hypot(f.x - at.x, f.y - at.y) < 1, `${seen.size} 通りの絵`);
  await page.waitForTimeout(900);
  const rested = (await cat.pixels(page)).sum;
  await wheel(100);
  await page.waitForTimeout(30);
  await wheel(100);
  await page.waitForTimeout(1200);
  const a = (await cat.pixels(page)).sum;
  await page.waitForTimeout(400);
  t.ok('耳を振ったあとは、描画を止める', a === (await cat.pixels(page)).sum && a === rested && still.painted > 0);

  await page.locator('[data-cat-bed]').click();
  await cat.until(t, 'sit');
  await page.mouse.move(700, 400);
  await page.mouse.move(760, 420, { steps: 5 });
  await cat.until(t, 'walk', 5000);
  await cat.until(t, 'sit', 8000);
  await page.waitForTimeout(500);
  const home = await cat.feet(page);
  for (const dy of [260, -200]) {
    await page.evaluate(() => {
      window.__ys = [];
      const e = document.querySelector('[data-cat]');
      const read = () => window.__ys.push(Number(e.style.getPropertyValue('--y'))) < 60 && requestAnimationFrame(read);
      read();
    });
    await wheel(dy);
    await t.until(() => window.__ys.length >= 60, null, 5000);
    const moved = (await page.evaluate(() => window.__ys)).map((y) => y - home.y);
    const far = dy > 0 ? Math.min(...moved) : Math.max(...moved);
    t.ok(`${dy}px スクロールすると、猫も紙と一緒に流される`, Math.sign(far) === -Math.sign(dy) && Math.abs(far) > Math.abs(dy) * 0.4 && Math.abs(far) <= Math.abs(dy) + 2, `${far.toFixed(0)}px`);
    await t.shot('scroll' + dy);
    await cat.until(t, 'sit', 6000);
    await page.waitForTimeout(400);
    const back = await cat.feet(page);
    t.ok('流された猫は、カーソルのそばへ歩いて戻る', Math.hypot(back.x - home.x, back.y - home.y) < 32, JSON.stringify({ home, back }));
  }
  await cat.until(t, 'nap', 9000);
  const nap = await cat.feet(page);
  await wheel(200);
  await page.waitForTimeout(300);
  const g = await cat.feet(page);
  t.ok('昼寝の猫は、スクロールで流されも起きもしない', (await cat.mode(page)) === 'nap' && Math.hypot(g.x - nap.x, g.y - nap.y) < 2);
}

/** 押す所に重なる間は、寝床が猫ごと引っ込む */
async function catShy(t) {
  const { page } = t;
  // 寝床と横に重なる操作部品を 1 つ選び、寝床の真上に来るまでスクロールする
  await page.evaluate(() => {
    const bed = document.querySelector('[data-cat-bed]');
    const target = [...document.querySelectorAll('main button:not([hidden]), main .button, main input:not(.sr), main summary')]
      .map((e) => e.getBoundingClientRect())
      .find((r) => r.width && r.left < bed.offsetLeft + bed.offsetWidth && r.right > bed.offsetLeft && r.top + scrollY > innerHeight);
    window.__target = Boolean(target);
    if (target) scrollBy({ top: target.top + target.height / 2 - bed.offsetTop - bed.offsetHeight / 2, behavior: 'instant' });
  });
  if (!(await page.evaluate(() => window.__target))) return;
  await t.until(() => 'shy' in document.querySelector('[data-cat-bed]').dataset, null, 3000);
  await page.waitForTimeout(500);
  const seen = await page.evaluate(() => ['[data-cat-bed]', '[data-cat-lip]', '[data-cat]'].map((s) => getComputedStyle(document.querySelector(s)).visibility));
  t.ok('押す所に重なる間は、寝床と猫が引っ込む', seen.every((v) => v === 'hidden'), seen.join());
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await t.until(() => !('shy' in document.querySelector('[data-cat-bed]').dataset), null, 3000);
  t.ok('重ならなくなると、また出てくる', true);
}

/** ドラッグに付き合う 5 種。もとの操作がそのまま効くことも、いっしょに確かめる */
async function catDrag(t) {
  const { page } = t;
  await page.addInitScript(oscProbe);
  await page.addInitScript(() => localStorage.setItem('zrg:cat', 'awake'));
  await t.home();
  await t.until(() => !('opening' in document.documentElement.dataset));
  const kind = () => page.locator('[data-cat]').evaluate((e) => `${e.dataset.mode} ${e.dataset.drag ?? ''}`.trim());
  const yarn = () =>
    page.locator('[data-cat] canvas').evaluate((c) => {
      const copy = new OffscreenCanvas(c.width, c.height).getContext('2d', { willReadFrequently: true });
      copy.drawImage(c, 0, 0);
      const { data } = copy.getImageData(0, 0, c.width, c.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && data[i] > 205 && data[i + 1] > 95 && data[i + 1] < 125 && data[i + 2] > 140 && data[i + 2] < 165) n++;
      return n;
    });
  /** そばまで来させてから、つかんで動かす。離す前に during、離した後に、置いて座るまでを確かめる */
  const drag = async (name, from, to, want, during = async () => {}, before = async () => {}) => {
    await page.mouse.move(from.x - 30, from.y);
    await page.mouse.move(from.x, from.y, { steps: 4 });
    await t.until(() => !['sleep', 'wake', 'hop', 'drop', 'drag'].includes(document.querySelector('[data-cat]').dataset.mode) && !document.querySelector('[data-cat-lip]').hasAttribute('data-over'), null, 8000);
    await page.waitForTimeout(700);
    await before();
    await page.mouse.down();
    await page.mouse.move(from.x + 3, from.y + 3);
    await page.waitForTimeout(60);
    t.ok(`${name}: 少し動いただけでは、まだドラッグにならない`, !(await kind()).startsWith('drag'), await kind());
    for (const p of line(from, to, 8).slice(1)) {
      await page.mouse.move(p.x, p.y);
      await page.waitForTimeout(40);
    }
    await t.until((k) => document.querySelector('[data-cat]').dataset.drag === k && document.querySelector('[data-cat]').dataset.mode === 'drag', want, 3000).catch(() => {});
    t.ok(`${name}: 付き合い方は ${want}`, (await kind()) === `drag ${want}`, await kind());
    await during();
    await t.shot(want + '-' + name);
    await page.mouse.up();
    await t.until(() => !('drag' in document.querySelector('[data-cat]').dataset), null, 4000);
    t.ok(`${name}: 離すと、置いて座る`, ['sit', 'walk'].includes(await kind()), await kind());
  };
  /** カーソルを画面の端から端まで振っても、部品のそばから動かない */
  const stays = async (name, want, at, within) => {
    const foot = () => page.locator('[data-cat]').evaluate((e) => ({ x: Number(e.style.getPropertyValue('--x')), y: Number(e.style.getPropertyValue('--y')) }));
    await page.waitForTimeout(1200);
    const from = await foot();
    t.ok(`${name}: 部品のそばにいる`, Math.hypot(from.x - at.x, from.y - at.y) < within, JSON.stringify({ from, at }));
    const { width, height } = page.viewportSize();
    let far = 0;
    for (const p of [[width - 20, 80], [width - 20, height - 20], [20, height - 20], [20, 80], [width / 2, height / 2]]) {
      await page.mouse.move(p[0], p[1], { steps: 6 });
      await page.waitForTimeout(250);
      const now = await foot();
      far = Math.max(far, Math.hypot(now.x - from.x, now.y - from.y));
    }
    t.ok(`${name}: カーソルが離れても、追いかけずに付き合い続ける`, far < 2 && (await kind()) === `drag ${want}`, `${far.toFixed(1)}px ${await kind()}`);
  };
  const center = async (selector) => middle(await page.locator(selector).first().boundingBox());

  await page.mouse.move(700, 300);
  await page.mouse.move(760, 340, { steps: 5 });
  await cat.until(t, 'walk', 5000);

  // レースのつまみ
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  const knob = page.locator('[data-knob]').nth(2);
  const before = await knob.getAttribute('aria-valuenow');
  const k = middle(await knob.boundingBox());
  await drag('knob', k, { x: k.x, y: k.y + 60 }, 'pull');
  t.ok('knob: レールはそのまま曲がる', (await knob.getAttribute('aria-valuenow')) !== before);

  // 本文の文字の選択。毛糸玉をくわえ、離すとしまう
  await t.show('.about p', 200);
  const text = await page.locator('.about p').first().boundingBox();
  // どの部品でもない所の操作は、最後まで止められずに届くはず
  await page.evaluate(() => {
    window.__heard = {};
    for (const name of ['pointerdown', 'pointermove', 'pointerup', 'mousedown', 'selectstart']) {
      window.__heard[name] = { came: 0, stopped: 0 };
      addEventListener(name, (e) => {
        window.__heard[name].came++;
        if (e.defaultPrevented) window.__heard[name].stopped++;
      });
    }
  });
  await drag('text', { x: text.x + 6, y: text.y + 12 }, { x: text.x + 330, y: text.y + 14 }, 'carry', async () => {
    t.ok('text: 毛糸玉をくわえている', (await yarn()) > 40, `${await yarn()} 画素`);
  });
  t.ok('text: 文字はそのまま選べる', (await page.evaluate(() => getSelection().toString().length)) > 3);
  const heard = await page.evaluate(() => window.__heard);
  t.ok('text: 猫は、ドラッグの操作を何も止めていない', Object.values(heard).every((h) => h.came > 0 && h.stopped === 0), JSON.stringify(heard));
  await page.waitForTimeout(1300);
  t.ok('text: 離した毛糸玉は、しばらくすると消える', (await yarn()) < 5, `${await yarn()} 画素`);
  await page.evaluate(() => getSelection().removeAllRanges());

  // 境目のつまみ
  await t.show('#work-dsh-mobile-ui .edge', 200);
  const peg = middle(await page.locator('#work-dsh-mobile-ui [data-peg]').nth(1).evaluate((e) => e.getBoundingClientRect().toJSON()));
  // 乗せた時の見た目の印が付いていなくても、つまみをつかめていれば、レンチで引っ張る
  const unmark = () => page.locator('#work-dsh-mobile-ui .edge').first().evaluate((e) => e.classList.remove('is-held'));
  await drag('edge', peg, { x: peg.x, y: peg.y + 40 }, 'pull', async () => {
    // 下へ引くので、猫は真横より下側へ回り込み、来た側（左右）は替えない
    const at = await cat.feet(page);
    t.ok('edge: 下へ引く時は、つまみより下側へ回り込み、来た側のまま引っ張る', at.y - (peg.y + 40) > 26 && Math.abs(at.x - peg.x) < 110, JSON.stringify(at));
  }, unmark);
  // つまみのない余白では、毛糸玉
  const gap = await page.locator('#work-dsh-mobile-ui .edge').first().boundingBox();
  await drag('edgeGap', { x: gap.x + gap.width / 2, y: gap.y + gap.height - 6 }, { x: gap.x + gap.width / 2 + 80, y: gap.y + gap.height - 6 }, 'carry');

  await t.show('[data-gears]', 60);
  const angle = () => page.locator('[data-gear="0"]').getAttribute('transform');
  const gear = await center('[data-gear="0"]');
  const turned = await angle();
  await drag('gear', { x: gear.x + 70, y: gear.y }, { x: gear.x, y: gear.y + 70 }, 'wrench', async () => {
    // 軸のまわりを 1 周させると、猫も上下左右を回る。画面のどこを回しても、歯車から離れない
    const orbit = async (name, radius) => {
      const at = [];
      for (let i = 0; i <= 48; i++) {
        const a = Math.PI / 2 + (i * Math.PI) / 24;
        await page.mouse.move(gear.x + Math.cos(a) * radius, Math.max(8, gear.y + Math.sin(a) * radius));
        await page.waitForTimeout(40);
        const { x, y } = await page.locator('[data-cat]').evaluate((e) => ({ x: Number(e.style.getPropertyValue('--x')), y: Number(e.style.getPropertyValue('--y')) }));
        at.push([x - gear.x, y - gear.y]);
        if (i % 12 === 6) await t.shot(`wrench-${name}-${i}`);
      }
      const span = (k) => [Math.min(...at.map((p) => p[k])), Math.max(...at.map((p) => p[k]))].map(Math.round);
      const [xs, ys] = [span(0), span(1)];
      t.ok(`gear: ${name}に 1 周回すと、猫も軸のまわりをひと回りする`, xs[0] < -30 && xs[1] > 30 && ys[0] < 0 && ys[1] > 50, JSON.stringify({ xs, ys }));
      t.ok(`gear: ${name}に回しても、カーソルを追わず軸のそばにいる`, at.every((p) => Math.hypot(...p) < 100) && (await kind()) === 'drag wrench', JSON.stringify({ xs, ys }));
    };
    await page.waitForTimeout(1000);
    await orbit('歯車の上で', 90);
    await orbit('遠く離れて大きく', 420);
    // 手を止めて描画が休んでからページを動かしても、歯車について行く
    const apart = () => page.evaluate(() => document.querySelector('[data-gear="0"]').getScreenCTM().f - Number(document.querySelector('[data-cat]').style.getPropertyValue('--y')));
    const was = await apart();
    await page.waitForTimeout(4500);
    await page.evaluate(() => scrollBy({ top: 90, behavior: 'instant' }));
    await page.waitForTimeout(900);
    t.ok('gear: ページを動かすと、歯車について行く', Math.abs((await apart()) - was) < 12, `${was} → ${await apart()}`);
  });
  t.ok('gear: 歯車はそのまま回る', (await angle()) !== turned);

  await t.show('[data-view]', 160);
  const orrery = await page.locator('[data-view]').boundingBox();
  const sky = middle(orrery);
  await drag('view', sky, { x: sky.x + 120, y: sky.y }, 'watch', () => stays('view', 'watch', { x: orrery.x + orrery.width / 2, y: orrery.y + orrery.height }, orrery.width / 2 + 40));

  await t.show('.ruler canvas', 60);
  await drag('ruler', await center('.ruler canvas'), { x: 760, y: 420 }, 'peek');

  await t.show('.glyphs__sheet', 60);
  const share = () => page.locator('[data-glyphs]').evaluate((e) => parseFloat(e.style.getPropertyValue('--at')));
  const wipe = await center('.glyphs__knob');
  const at = await share();
  await drag('glyphs', wipe, { x: wipe.x + 70, y: wipe.y }, 'peek');
  t.ok('glyphs: 境目はそのまま動く', Math.abs((await share()) - at) > 3, `${at} → ${await share()}`);

  // シャッター。引く間も、閉まってからも、猫は手前にいる
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(600);
  const front = () => page.locator('[data-cat]').evaluate((e) => e.matches(':popover-open'));
  t.ok('シャッターが開いている間は、猫は最前面に出ない', !(await front()));
  const pull = await center('[data-pull]');
  await drag('pull', pull, { x: pull.x, y: pull.y + 500 }, 'pull', async () => t.ok('pull: 下りてくるシャッターの手前にいる', await front()));
  await t.until(() => document.querySelector('.shutter').matches(':modal') && document.querySelector('.shutter__door').getBoundingClientRect().y === 0);
  await page.waitForTimeout(200);
  t.ok('閉まったシャッターの手前にいて、押す物は遮らない', (await front()) && (await page.evaluate(() => document.elementFromPoint(700, 300)?.closest('.shutter') !== null)));
  await drag('spray', { x: 500, y: 300 }, { x: 760, y: 340 }, 'peek');
  await page.locator('[data-shutter-open]').click();
  await t.until(() => !document.querySelector('.shutter').open);
  await page.waitForTimeout(100);
  t.ok('シャッターが上がると、最前面から戻る', !(await front()));

  // 夜の色。どの部品にも当てはまらない所は毛糸玉
  await t.shot('night');
  const sounds = () => page.evaluate(() => ({ osc: window.__osc, noise: window.__noise }));
  const off = await sounds();
  t.ok('音を切ったままなら、どのドラッグでも発振器も雑音も 0', off.osc === 0 && off.noise === 0, JSON.stringify(off));
  await page.locator('[data-sound]').click();
  await t.show('.about p', 200);
  await page.waitForTimeout(500);
  const p = await page.locator('.about p').first().boundingBox();
  const quiet = await sounds();
  await drag('withSound', { x: p.x + 6, y: p.y + 12 }, { x: p.x + 330, y: p.y + 14 }, 'carry');
  const on = await sounds();
  t.ok('音を入れると、くわえる時と置く時に小さく鳴り、鳴き声は出さない', on.noise - quiet.noise === 3 && on.osc === quiet.osc, `${JSON.stringify(quiet)} → ${JSON.stringify(on)}`);
}

async function catTouch(t) {
  const { page } = t;
  await t.home();
  await t.until(() => !('opening' in document.documentElement.dataset));
  t.ok('指の端末でも、猫は寝ている', (await cat.mode(page)) === 'sleep');
  const box = await page.locator('[data-cat-bed]').boundingBox();
  const vp = page.viewportSize();
  t.ok('寝床は画面の左下の隅にあり、画面を覆わない', box.x < 20 && box.y + box.height <= vp.height && box.width <= 80 && box.height <= 60, JSON.stringify(box));
  await t.noOverflow('寝ている時');
  await t.shot('day-sleep');
  await page.locator('[data-cat-bed]').tap();
  await cat.until(t, 'sit');
  const f = await cat.feet(page);
  await page.waitForTimeout(300);
  const drag = await t.page.evaluate(() => [innerWidth / 2, innerHeight / 2]);
  await t.drag(line({ x: drag[0], y: drag[1] }, { x: drag[0] + 60, y: drag[1] - 60 }), 80);
  await page.waitForTimeout(800);
  const g = await cat.feet(page);
  t.ok('指では追いかけず、猫は寝床に座ったまま', Math.hypot(g.x - f.x, g.y - f.y) < 2 && (await cat.mode(page)) === 'sit', `${JSON.stringify(f)} → ${JSON.stringify(g)}`);
  await t.shot('day-awake');
  await t.noOverflow('起きている時');
  // 座って待つ猫は、数秒でしっぽも休める。まばたきはするが、描画のタイマー（requestAnimationFrame）は回さない
  await page.waitForTimeout(5000);
  await page.evaluate(() => {
    window.__idle = { frames: 0, paints: 0 };
    const raf = requestAnimationFrame;
    window.requestAnimationFrame = (f) => (window.__idle.frames++, raf(f));
    const g = document.querySelector('[data-cat] canvas').getContext('2d');
    const clear = g.clearRect;
    g.clearRect = (...a) => (window.__idle.paints++, clear.apply(g, a));
  });
  await page.waitForTimeout(5600);
  const idle = await page.evaluate(() => window.__idle);
  t.ok('待っている間は、まばたきの分だけ描き、描画のタイマーは止まっている', idle.frames <= 2 && idle.paints >= 1 && idle.paints < 60, JSON.stringify(idle));
  await page.evaluate(() => (document.documentElement.dataset.light = 'night'));
  await page.waitForTimeout(200);
  await t.shot('night-awake');
  await page.locator('[data-cat-bed]').tap();
  await cat.until(t, 'sleep');
  t.ok('もう一度押すと寝る', true);
  await t.shot('night-sleep');
  await catShy(t);
}

/** 指の端末の猫。触れた要素へ歩いて行って、あとから猫パンチ。部品のドラッグには付き合い、遠ければワープする */
async function catRoam(t) {
  const { page } = t;
  await page.addInitScript(() => localStorage.setItem('zrg:cat', 'awake'));
  await t.home();
  await t.until(() => !('opening' in document.documentElement.dataset));
  await page.waitForTimeout(600);
  const bed0 = await page.locator('[data-cat-bed]').boundingBox();
  const f0 = await cat.feet(page);
  t.ok('起きたままの猫は、寝床に座っている', (await cat.mode(page)) === 'sit' && Math.abs(f0.x - (bed0.x + bed0.width / 2)) < 2, JSON.stringify({ mode: await cat.mode(page), f0, bed0 }));
  const viewH = () => page.evaluate(() => innerHeight);
  const settle = async (timeout = 9000) => {
    await t.until(() => ['sit', 'nap'].includes(document.querySelector('[data-cat]').dataset.mode), null, timeout);
  };
  /** 触れた位置にある要素と、画面上の位置 */
  const probe = (x, y) =>
    page.evaluate(([x, y]) => {
      const el = document.elementFromPoint(x, y);
      const r = el.getBoundingClientRect();
      window.__probe = { el, dx: x - r.left, dy: y - r.top };
      return el.tagName;
    }, [x, y]);
  const where = () => page.evaluate(() => { const r = window.__probe.el.getBoundingClientRect(); return { x: r.left + window.__probe.dx, y: r.top + window.__probe.dy }; });
  const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  // 1. 触れた所へ、寝床から跳んで出て、歩いて行き、着いたら猫パンチ
  await cat.trace(page);
  const spot = { x: 300, y: 380 };
  await probe(spot.x, spot.y);
  await page.touchscreen.tap(spot.x, spot.y);
  await cat.until(t, 'swat', 8000);
  const during = await cat.feet(page);
  await settle();
  const modes = await cat.modes(page);
  t.ok('触れると、跳んで出て、歩いて、猫パンチをして、座る', modes.join().startsWith('sit,hop,walk,swat,sit'), modes.join());
  t.ok('猫パンチは 1 回だけ', modes.filter((m) => m === 'swat').length === 1, modes.join());
  t.ok('触れた所のそばで打つ', apart(during, spot) < 100, `${apart(during, spot).toFixed(0)}px`);
  await t.shot('roam-swat');

  // 2. 歩いている間にスクロールされても、要素の今の位置へ向かう（DOM 基準）
  await page.waitForTimeout(400);
  const there = { x: 120, y: 650 };
  await probe(there.x, there.y);
  await cat.trace(page);
  await page.touchscreen.tap(there.x, there.y);
  await cat.until(t, 'walk', 4000);
  await page.evaluate(() => scrollBy({ top: 180, behavior: 'instant' }));
  await cat.until(t, 'swat', 8000);
  const hit = await cat.feet(page);
  const moved = await where();
  t.ok('歩いている間にページが動いても、要素の今の位置のそばで打つ', apart(hit, moved) < 110 && apart(hit, there) > 110, JSON.stringify({ hit, moved, there }));
  await settle();
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(300);

  // 3. 行き先が画面の外へ出たら、空振りせず、その場に座る
  await probe(there.x, there.y);
  await cat.trace(page);
  await page.touchscreen.tap(there.x, there.y);
  await cat.until(t, 'walk', 4000);
  await page.evaluate(() => scrollBy({ top: 2500, behavior: 'instant' }));
  await page.waitForTimeout(1800);
  const cancelled = await cat.modes(page);
  t.ok('要素が画面の外へ出たら、猫パンチをせずに座る', !cancelled.includes('swat') && ['sit', 'nap'].includes(await cat.mode(page)), cancelled.join());
  const f3 = await cat.feet(page);
  t.ok('猫は画面の中にいて、いなくならない', f3.x > 0 && f3.x < 390 && f3.y > 0 && f3.y < (await viewH()) + 40, JSON.stringify(f3));
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));

  t.ok('猫は押せず、元の操作を邪魔しない', (await page.evaluate(() => getComputedStyle(document.querySelector('[data-cat]')).pointerEvents)) === 'none');

  // 4. 遠くのつまみを指でつかむと、ワープして、すぐ引っ張る。値も、もとどおり変わる
  await page.locator('[data-cat-bed]').tap();
  await cat.until(t, 'sleep', 8000);
  await page.locator('[data-cat-bed]').tap();
  await cat.until(t, 'sit', 4000);
  const knob = page.locator('[data-knob]').nth(1);
  await knob.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const value = await knob.getAttribute('aria-valuenow');
  const box = middle(await knob.boundingBox());
  const pen = await t.pen();
  await cat.trace(page);
  await pen.down(box);
  for (const p of line(box, { x: box.x, y: box.y - 70 }, 8).slice(1)) {
    await pen.move(p);
    await page.waitForTimeout(40);
  }
  await t.until(() => document.querySelector('[data-cat]').dataset.drag === 'pull', null, 4000);
  const pulling = await cat.modes(page);
  t.ok('遠くのつまみには、歩かずにワープして付き合う', pulling.join().startsWith('sit,warp,drag') && !pulling.includes('hop') && !pulling.includes('walk'), pulling.join());
  const near = await cat.feet(page);
  t.ok('ワープした猫は、つまみのそばにいる', apart(near, box) < 200, `${apart(near, box).toFixed(0)}px`);
  await t.shot('roam-pull');
  await pen.up();
  await t.until(() => !('drag' in document.querySelector('[data-cat]').dataset), null, 4000);
  t.ok('つまみの値が、指で動かした通りに変わる', (await knob.getAttribute('aria-valuenow')) !== value);
  await settle();
  t.ok('指を離すと、その場に座る', ['sit', 'nap'].includes(await cat.mode(page)));

  // 5. 歯車も、指で回すと付き合う。空白のドラッグは、スクロールなので毛糸玉を運ばない
  await t.show('#gears', 0);
  await page.waitForTimeout(500);
  const gear = middle(await page.locator('[data-gear="0"] .gear__hit').first().boundingBox());
  await cat.trace(page);
  await pen.down(gear);
  for (const p of line(gear, { x: gear.x + 40, y: gear.y + 30 }, 8).slice(1)) {
    await pen.move(p);
    await page.waitForTimeout(40);
  }
  await t.until(() => document.querySelector('[data-cat]').dataset.drag === 'wrench', null, 4000);
  t.ok('歯車は、指で回すと、レンチで付き合う', true, (await cat.modes(page)).join());
  await pen.up();
  await settle(6000);
  await cat.trace(page);
  await page.waitForTimeout(300);
  await t.drag(line({ x: 90, y: 400 }, { x: 330, y: 400 }, 10), 60);
  await page.waitForTimeout(500);
  t.ok('空白のドラッグでは、毛糸玉を運ばない', !(await cat.modes(page)).includes('drag'), (await cat.modes(page)).join());
}

async function catLinks(t) {
  const { page, touch } = t;
  await page.goto(`${BASE}/notes/`);
  await page.evaluate(() => document.fonts.ready);
  const link = page.locator(touch ? '[data-note] a' : 'footer a[href="/#about"]').last();
  const href = await link.getAttribute('href');
  // 記事は見出しの外もリンク。寝床と重なる行の上部を実際にタップする。
  const { x, y } = await link.evaluate((a) => {
    const bed = document.querySelector('[data-cat-bed]');
    const row = a.closest('[data-note]');
    const r = (row ?? a).getBoundingClientRect();
    const y = bed.offsetTop + bed.offsetHeight / 2;
    scrollBy({ top: r.top + (row ? 80 : r.height / 2) - y, behavior: 'instant' });
    return { x: r.left + 24, y };
  });
  await page.waitForTimeout(600);
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await page.waitForURL(BASE + href);
  const saved = await page.evaluate(() => localStorage.getItem('zrg:cat'));
  t.ok('リンク先へ移動しても猫は寝たまま', (await cat.mode(page)) === 'sleep' && saved === 'asleep');
}

/** 画面の高さ（スマホのアドレスバー）が変わっても、寝床と猫が離れない。記事の本文では、寝床を隠さない */
async function catViewport(t) {
  const { page } = t;
  await page.addInitScript(() => localStorage.setItem('zrg:cat', 'awake'));
  await t.home();
  await t.until(() => !('opening' in document.documentElement.dataset));
  await page.waitForTimeout(400);
  // 引っ込んでいる間も位置がずれないよう、transform を含まない配置（offset）で比べる
  const gap = async () => {
    const bed = await page.locator('[data-cat-bed]').evaluate((e) => ({ x: e.offsetLeft + e.offsetWidth / 2, y: e.offsetTop + e.offsetHeight / 2, bottom: e.offsetTop + e.offsetHeight }));
    const f = await page.locator('[data-cat]').evaluate((e) => ({ x: Number(e.style.getPropertyValue('--x')), y: Number(e.style.getPropertyValue('--y')), mode: e.dataset.mode }));
    return { dx: f.x - bed.x, dy: f.y - bed.y, bottom: bed.bottom, mode: f.mode };
  };
  for (const height of [700, 640, 844]) {
    await page.setViewportSize({ width: 390, height });
    await page.waitForTimeout(700);
    const g = await gap();
    t.ok(`画面の高さが ${height}px になっても、猫は寝床の上にいて、寝床は画面の中`, Math.abs(g.dx) < 3 && Math.abs(g.dy) < 3 && g.bottom <= height, JSON.stringify(g));
  }
  // 見本のサイドバーを閉じている間、透明なボタンは操作できない。390px 幅では寝床の右端と重なる。
  const veil = await page.locator('[data-veil]').evaluate((e) => {
    const bed = document.querySelector('[data-cat-bed]');
    const r = e.getBoundingClientRect();
    scrollBy({ top: r.top + r.height / 2 - bed.offsetTop, behavior: 'instant' });
    return r.left < bed.offsetLeft + bed.offsetWidth && getComputedStyle(e).pointerEvents === 'none';
  });
  await page.waitForTimeout(600);
  const corners = () => page.locator('[data-cat-bed]:visible, [data-parts]:visible').count();
  t.ok('押せない透明なボタンでは、寝床も部品箱も出ている', veil && (await corners()) === 2);
  // タップに伴う自動スクロールを避け、位置が同じまま操作の可否だけが変わる場合を確かめる。
  await page.locator('[data-fab]').evaluate((e) => {
    e.focus({ preventScroll: true });
    e.click();
  });
  await page.waitForTimeout(600);
  t.ok('ボタンを押せる間は、寝床と部品箱がしまわれる', (await corners()) === 0);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  t.ok('サイドバーを閉じると、スクロールしなくても両方戻る', (await corners()) === 2);
  await page.goto(`${BASE}/notes/about-this-site/`);
  await page.waitForTimeout(1200);
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  let prose = 0;
  let steps = 0;
  for (let y = 0; y < total - 800; y += 200) {
    await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), y);
    await page.waitForTimeout(350);
    steps++;
    const { hidden, link } = await page.evaluate(() => {
      const bed = document.querySelector('[data-cat-bed]');
      const link = [...document.querySelectorAll('main a[href], footer a[href]')].some((a) => {
        const r = a.getBoundingClientRect();
        return r.left < bed.offsetLeft + bed.offsetWidth && r.right > bed.offsetLeft && r.top < bed.offsetTop + bed.offsetHeight && r.bottom > bed.offsetTop;
      });
      return { hidden: bed.hasAttribute('data-shy'), link };
    });
    t.ok(`記事ではリンクと重なる時だけ寝床を隠す（${y}px）`, hidden === link);
    if (!link) prose++;
  }
  t.ok('本文だけの位置とリンクに重なる位置の両方を通る', prose >= 4 && prose < steps, `${prose}/${steps}`);
}

/** スクロール中にアドレスバーが動き、resize が来ないまま寝床と操作部の重なりが変わる。 */
async function catToolbar(t) {
  const { page } = t;
  await t.home();
  await t.until(() => !('opening' in document.documentElement.dataset));
  const bed = page.locator('[data-cat-bed]');
  await page.locator('[data-slow]').evaluate((e) => {
    const b = document.querySelector('[data-cat-bed]');
    const r = e.getBoundingClientRect();
    scrollBy({ top: r.top + r.height / 2 - b.offsetTop - b.offsetHeight / 2, behavior: 'instant' });
  });
  await bed.waitFor({ state: 'hidden', timeout: 3000 });
  // 3px のスクロールだけなら操作部はまだ元の寝床の位置にある。寝床の方を移動させる。
  for (const bottom of [100, 6, 100]) {
    await page.evaluate((bottom) => {
      for (const e of document.querySelectorAll('[data-cat-bed], [data-cat-lip]')) e.style.bottom = `${bottom}px`;
      scrollBy({ top: 3, behavior: 'instant' });
    }, bottom);
    await page.waitForTimeout(750);
    const state = await page.evaluate(() => {
      const b = document.querySelector('[data-cat-bed]');
      const control = document.querySelector('[data-slow]').getBoundingClientRect();
      const over = control.bottom > b.offsetTop && control.top < b.offsetTop + b.offsetHeight;
      const visible = ['[data-cat-bed]', '[data-cat-lip]', '[data-cat]'].map((s) => getComputedStyle(document.querySelector(s)).visibility === 'visible');
      return { over, visible };
    });
    t.ok(`寝床の下端が ${bottom}px に動くと、操作部と重なる間だけ猫ごとしまう`, state.over === (bottom === 6) && state.visible.every((v) => v !== state.over), JSON.stringify(state));
  }
  await bed.tap();
  await cat.until(t, 'sit');
  t.ok('戻ってきた寝床をタップして猫を起こせる', (await cat.mode(page)) === 'sit');
}

/**
 * iOS Safari 相当。スクロール中にアドレスバーが伸び縮みして寝床が動いても、resize が来ないので scroll だけで追従する。
 * 指の pointermove は buttons が 0 になるので、そこでも歯車のドラッグに付き合う
 */
async function catIos(t) {
  const { page } = t;
  await page.addInitScript(() => {
    localStorage.setItem('zrg:cat', 'awake');
    // 指（touch）の pointermove では、触れている間も buttons が 0
    const buttons = Object.getOwnPropertyDescriptor(MouseEvent.prototype, 'buttons');
    Object.defineProperty(MouseEvent.prototype, 'buttons', {
      configurable: true,
      get() {
        return this.pointerType === 'touch' && this.type !== 'pointerdown' ? 0 : buttons.get.call(this);
      },
    });
  });
  await t.home();
  await t.until(() => !('opening' in document.documentElement.dataset));
  await page.waitForTimeout(600);
  const gap = async () => {
    const bed = await page.locator('[data-cat-bed]').evaluate((e) => {
      const r = e.getBoundingClientRect();
      const [dx = 0, dy = 0] = getComputedStyle(e).translate.split(/\s+/).map((v) => parseFloat(v) || 0);
      return { x: r.left - dx + r.width / 2, y: r.top - dy + r.height / 2 };
    });
    const f = await page.locator('[data-cat]').evaluate((e) => ({ x: Number(e.style.getPropertyValue('--x')), y: Number(e.style.getPropertyValue('--y')) }));
    return { dx: f.x - bed.x, dy: f.y - bed.y, bed };
  };

  // 1. アドレスバーの伸び縮み（resize なしで、寝床の下端だけが動く）。scroll だけで、猫は寝床に追従する
  const before = await gap();
  t.ok('はじめは、猫は寝床の足もとにいる', Math.abs(before.dx) < 1 && Math.abs(before.dy) < 1, JSON.stringify(before));
  for (const lift of [96, 0, 56, 140, 0]) {
    await page.evaluate((lift) => {
      for (const e of document.querySelectorAll('[data-cat-bed], [data-cat-lip]')) e.style.bottom = lift ? `${lift}px` : '';
      scrollBy({ top: 3, behavior: 'instant' });
    }, lift);
    await page.waitForTimeout(250);
    const g = await gap();
    t.ok(`寝床の下端が ${lift}px の時、スクロールだけで、猫は寝床からずれない（ズレ 0px）`, Math.abs(g.dx) < 1 && Math.abs(g.dy) < 1, JSON.stringify(g));
  }
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));

  // 2. 指で歯車をなぞる。buttons が 0 でも、ワープして付き合い、軸のまわりを回る
  await t.show('[data-gears]', 60);
  await page.waitForTimeout(600);
  t.ok('指の pointermove では buttons が 0 になっている', await page.evaluate(() => new PointerEvent('pointermove', { pointerType: 'touch', buttons: 1 }).buttons === 0));
  const hit = await page.locator('[data-gear="0"] .gear__hit').evaluate((e) => {
    const m = e.getScreenCTM();
    return { x: m.e, y: m.f, r: Number(e.getAttribute('r')) * Math.hypot(m.a, m.b) };
  });
  const rad = hit.r * 0.7;
  const angle = () => page.locator('[data-gear="0"]').getAttribute('transform');
  const turned0 = await angle();
  const pen = await t.pen();
  await cat.trace(page);
  await pen.down({ x: hit.x + rad, y: hit.y });
  const feet = [];
  for (let i = 1; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 1.5;
    await pen.move({ x: hit.x + Math.cos(a) * rad, y: hit.y + Math.sin(a) * rad * (i < 4 ? 0.2 : 1) });
    await page.waitForTimeout(50);
    if (i > 12) feet.push(await cat.feet(page));
  }
  await t.until(() => document.querySelector('[data-cat]').dataset.drag === 'wrench', null, 4000);
  const axis = await page.locator('[data-gear="0"]').evaluate((e) => ({ x: e.getScreenCTM().e, y: e.getScreenCTM().f }));
  const modes = await cat.modes(page);
  t.ok('歯車は、buttons が 0 の指でも、レンチで付き合う', true, modes.join());
  t.ok('遠ければ、歩かずにワープする', modes.includes('warp') && !modes.includes('walk'), modes.join());
  t.ok('歯車が回っている', (await angle()) !== turned0);
  t.ok('歯車を回している間、猫は軸のそばにいる', feet.length > 0 && feet.every((f) => Math.hypot(f.x - axis.x, f.y - axis.y) < 130), JSON.stringify({ axis, feet: feet.slice(0, 3) }));
  t.ok('回している間は、ドラッグに付き合い続ける', (await page.locator('[data-cat]').getAttribute('data-drag')) === 'wrench');
  await t.shot('ios-gear');
  await pen.up();
  await t.until(() => !('drag' in document.querySelector('[data-cat]').dataset), null, 4000);
}

/** 遠くの部品をつかむと、カーソルの端末でもワープする。近ければ歩く */
async function catWarp(t) {
  const { page } = t;
  await page.addInitScript(() => localStorage.setItem('zrg:cat', 'awake'));
  await t.home();
  await t.until(() => !('opening' in document.documentElement.dataset));
  await page.waitForTimeout(500);
  const knob = page.locator('[data-knob]').nth(1);
  await knob.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  const at = middle(await knob.boundingBox());
  await page.evaluate(() => {
    const el = document.querySelector('[data-cat]');
    window.__warp = [];
    new MutationObserver(() => window.__warp.push([el.dataset.mode, Math.round(performance.now())])).observe(el, { attributes: true, attributeFilter: ['data-mode'] });
  });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 4, at.y - 6);
  for (const p of line(at, { x: at.x, y: at.y - 60 }, 6).slice(1)) {
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(30);
  }
  await t.until(() => document.querySelector('[data-cat]').dataset.drag === 'pull', null, 4000);
  const seen = await page.evaluate(() => window.__warp);
  const order = seen.map(([m]) => m);
  t.ok('遠くのつまみをつかむと、歩かずにワープして付き合う', order.includes('warp') && order.indexOf('warp') < order.indexOf('drag') && !order.slice(order.indexOf('warp')).includes('walk'), order.join());
  const w = seen.findIndex(([m]) => m === 'warp');
  const took = seen[w + 1][1] - seen[w][1];
  t.ok('ワープは 0.3 秒ほどで終わる', took >= 180 && took <= 700, `${took}ms`);
  await t.shot('warp-pull');
  await page.mouse.up();
  await t.until(() => ['sit', 'walk'].includes(document.querySelector('[data-cat]').dataset.mode), null, 4000);
  // 近くなら、ワープしない
  await page.waitForTimeout(800);
  const feet = await cat.feet(page);
  await page.mouse.move(feet.x + 40, feet.y - 20, { steps: 4 });
  await page.waitForTimeout(600);
  await page.evaluate(() => (window.__warp.length = 0));
  const near = middle(await knob.boundingBox());
  const sit = await cat.feet(page);
  t.ok('寝床から遠いつまみの近くに猫はいる', apart2(sit, near) < 400);
  await page.mouse.move(near.x, near.y, { steps: 12 });
  await page.waitForTimeout(1500);
  await page.mouse.down();
  await page.mouse.move(near.x, near.y - 40, { steps: 5 });
  await t.until(() => document.querySelector('[data-cat]').dataset.drag === 'pull', null, 4000);
  const order2 = (await page.evaluate(() => window.__warp)).map(([m]) => m);
  t.ok('近くのつまみには、これまでどおり、歩いて付き合う', !order2.includes('warp'), order2.join());
  await page.mouse.up();
}
const apart2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

async function catCalm(t) {
  const { page } = t;
  await t.home();
  await page.locator('[data-cat-bed]').click();
  await cat.until(t, 'sit');
  const f = await cat.feet(page);
  await page.mouse.move(700, 300);
  await page.mouse.move(900, 400, { steps: 8 });
  await page.waitForTimeout(900);
  const g = await cat.feet(page);
  t.ok('動きを減らす設定では、追いかけず寝床に座ったまま', Math.hypot(g.x - f.x, g.y - f.y) < 2 && (await cat.mode(page)) === 'sit');
  await page.mouse.click(300, 200);
  await page.waitForTimeout(300);
  t.ok('クリックにも反応しない', (await cat.mode(page)) === 'sit');
  const running = await page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === 'running' && a.effect.target.closest?.('.cat, .cat-bed'))
      .map((a) => a.animationName ?? a.transitionProperty),
  );
  t.ok('猫の動くアニメーションがない', running.length === 0, running.join());
  await t.shot('awake');
  await page.keyboard.press('Escape');
  await cat.until(t, 'sleep', 5000);
  t.ok('Escape で寝る', true);
  // 猫が外を歩いている間に設定が替わっても、歩いて戻る動きは見せない
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('[data-cat-bed]').click();
  await page.mouse.move(700, 300);
  await page.mouse.move(800, 340, { steps: 4 });
  await cat.until(t, 'walk', 4000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await cat.trace(page);
  await page.keyboard.press('Escape');
  await cat.until(t, 'sleep', 1000);
  t.ok('途中で動きを減らす設定にしても、すぐ寝床で寝る', !(await cat.modes(page)).includes('home'), (await cat.modes(page)).join());
}

async function night(t) {
  await t.home();
  await settled(t.page);
  await t.shot('race');
  for (const [name, selector] of Object.entries({ about: '#about', gears: '#gears', phone: '#work-dsh-mobile-ui', btw: '#work-dsh-btw-local', glyphs: '#work-dsh-font-ja', notes: '#notes', links: '#links', log: '#log' })) {
    await t.show(selector, 0);
    await t.page.waitForTimeout(900);
    await t.shot(name);
  }
}

const jobs = [];
for (const [name, size] of Object.entries(sizes)) {
  for (const [part, run] of Object.entries({ race, raceKeys, tools, journey, ruler, shutter, spill, orrery, plugins, report, pages, layout, tubes: (t) => tubes(t), dropFit, bottom, phonePlace })) {
    // 3D に関わらない組では、時間のかかるソフトウェア描画を省く
    const webgl = ['race', 'raceKeys', 'tools', 'orrery', 'shutter'].includes(part);
    jobs.push([`${name}-${part}`, { ...size, webgl }, (t) => run(t, size.touch)]);
  }
  jobs.push([`${name}-night`, { ...size, webgl: false, night: true }, night]);
}
for (const [name, size] of Object.entries(sizes)) jobs.push([`${name}-pipe3d`, { ...size }, pipe3d]);
for (const name of ['pc1440', 'pc1024']) jobs.push([`${name}-raceLow`, { ...sizes[name] }, raceLow]);
for (const [name, size] of Object.entries(sizes)) {
  jobs.push([`${name}-raceLayout`, { ...size, webgl: false }, raceLayout]);
}
jobs.push(['sp390-rulerRotate', { ...sizes.sp390, webgl: false }, rulerRotate]);
jobs.push(['sp390-rulerRotateCalm', { ...sizes.sp390, webgl: false, calm: true }, rulerRotate]);
jobs.push(['sp390-rulerEdge', { ...sizes.sp390, webgl: false, calm: true }, rulerEdge]);
jobs.push(['sp390-rulerRestore', { ...sizes.sp390, webgl: false, calm: true }, rulerRestore]);
jobs.push(['sp390-rulerRestoreAnimated', { ...sizes.sp390, webgl: false, calm: true }, (t) => rulerRestore(t, true)]);
jobs.push(['sp390-articleBox', { ...sizes.sp390, webgl: false }, articleBox]);
jobs.push(['pc1440-cat', { ...sizes.pc1440, webgl: false }, catPc]);
jobs.push(['pc1440-catDrag', { ...sizes.pc1440, webgl: false }, catDrag]);
jobs.push(['pc1440-catScroll', { ...sizes.pc1440, webgl: false }, catScroll]);
jobs.push(['sp390-cat', { ...sizes.sp390, webgl: false }, catTouch]);
jobs.push(['sp390-catRoam', { ...sizes.sp390, webgl: false }, catRoam]);
jobs.push(['sp390-catViewport', { ...sizes.sp390, webgl: false }, catViewport]);
jobs.push(['sp390-catLinks', { ...sizes.sp390, height: 620, webgl: false }, catLinks]);
jobs.push(['pc725-catLinks', { width: 725, height: 841, webgl: false }, catLinks]);
jobs.push(['sp390-catToolbar', { ...sizes.sp390, webgl: false }, catToolbar]);
jobs.push(['sp390-catIos', { ...sizes.sp390, webgl: false }, catIos]);
jobs.push(['pc1440-catWarp', { ...sizes.pc1440, webgl: false }, catWarp]);
jobs.push(['calm1440-cat', { ...sizes.pc1440, webgl: false, calm: true }, catCalm]);
jobs.push(['pc1440-wideTubes', { ...sizes.pc1440, webgl: false }, (t) => tubes(t, true)]);
jobs.push(['pc1440-railMeasure', { ...sizes.pc1440, calm: true, webgl: false }, railMeasure]);
jobs.push(['pc1440-sync', { ...sizes.pc1440, webgl: false }, sync]);
jobs.push(['pc1440-reread', { ...sizes.pc1440, calm: true, webgl: false }, reread]);
jobs.push(['pc1440-raceBest', { ...sizes.pc1440, webgl: false, calm: true }, raceBest]);
jobs.push(['pc1440-noStorage', { ...sizes.pc1440, webgl: false }, noStorage]);
jobs.push(['pc1440-soundStops', { ...sizes.pc1440, webgl: false }, soundStops]);
jobs.push(['pc1440-glyphFont', { ...sizes.pc1440, webgl: false }, glyphFont]);
for (const kind of ['compile', 'link', 'framebuffer']) jobs.push([`pc1440-orreryFail-${kind}`, { ...sizes.pc1440 }, orreryFails(kind)]);
jobs.push(['calm1440', { ...sizes.pc1440, calm: true }, calm]);
jobs.push(['calm390', { ...sizes.sp390, calm: true }, calm]);
jobs.push(['nowebgl1440', { ...sizes.pc1440, webgl: false }, noWebgl]);
jobs.push(['nowebgl390', { ...sizes.sp390, webgl: false }, noWebgl]);
jobs.push(['noscript1440', { ...sizes.pc1440, webgl: false, script: false }, noScript]);
jobs.push(['noscript390', { ...sizes.sp390, webgl: false, script: false }, noScript]);

const only = process.argv.slice(2);
const queue = jobs.filter(([name]) => !only.length || only.some((o) => name.includes(o)));
const pool = (list, size) =>
  Promise.all(
    Array.from({ length: size }, async () => {
      for (let job; (job = list.shift()); ) await session(...job);
    }),
  );
// ソフトウェア描画の 3D は 1 組で何コアも使う。待ち時間で落ちないよう、3D の組は同時に動かす数を少なくする
const cores = Number(process.env.CORES ?? availableParallelism());
const heavy = ([, options]) => options.webgl !== false;
await Promise.all([
  pool(queue.filter(heavy), Math.max(1, Math.floor(cores / 6))),
  pool(queue.filter((job) => !heavy(job)), Math.max(1, Math.floor(cores / 6))),
]);
// 速さは、ほかの組が動いていない時に測る
if (!only.length || only.some((o) => 'speed1440'.includes(o))) await session('speed1440', { ...sizes.pc1440, webgl: false }, speed);

log.sort((a, b) => a.name.localeCompare(b.name));
for (const r of log) {
  console.log(`${r.error ? 'NG' : 'OK'}  ${r.name}  ${r.passed.length} 項目  ${(r.ms / 1000).toFixed(1)}s`);
  if (r.error) console.log(`    ${r.error}\n    ${r.problems.join('\n    ')}`);
}
writeFileSync(`tmp/browser-check${only.length ? '-part' : ''}.json`, JSON.stringify(log, null, 2));
process.exitCode = log.some((r) => r.error) ? 1 : 0;
