// レースの形をページへ写す計算と、球の道、寄り道の一覧
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { beside, chutePath, fromEnd, lengthOf } from '../src/lib/chute.ts';
import { bow, edgePoints, knobsFromText, pitch, sag, trackFromText } from '../src/lib/curve.ts';
import { detours } from '../src/lib/detours.ts';
import { TRAIN } from '../src/lib/gears.ts';
import { phrases } from '../src/lib/phrase.ts';
import { readingLine, Route, type Leg } from '../src/lib/route.ts';
import { MAX_Y, MIN_Y, presets, simulate, straightTrack, trackFromKnobs } from '../src/lib/track.ts';

test('まっすぐなレールは、ページのどこも曲げない', () => {
  const straight = straightTrack();
  for (let i = 0; i <= 20; i++) assert.ok(Math.abs(bow(straight, i / 20)) < 1e-6);
});

test('つまみをどう動かしても、境目のレールが区画の高さに収まる', () => {
  for (const knobs of [
    [MIN_Y, MIN_Y, MIN_Y, MIN_Y],
    [MAX_Y, MAX_Y, MAX_Y, MAX_Y],
    [MIN_Y, MAX_Y, MIN_Y, MAX_Y],
  ])
    for (const p of edgePoints(trackFromKnobs(knobs), 'right', 0.03)) assert.ok(p.y > 0.03 && p.y < 0.92, String(p.y));
});

test('右向きと左向きの境目は、左右を返した同じ形になる', () => {
  const track = trackFromKnobs(presets.zigzag);
  const a = edgePoints(track, 'right', 0.03);
  const b = edgePoints(track, 'left', 0.03);
  a.forEach((p, i) => {
    assert.ok(Math.abs(p.x + b[i].x - 1) < 1e-9);
    assert.equal(p.y, b[i].y);
  });
  assert.ok(Math.abs(sag(track, 0)) < 1e-6 && Math.abs(sag(track, 1) - 1) < 1e-6);
});

test('高いつまみほど、高い音になる', () => {
  let last = 0;
  for (let y = MIN_Y; y <= MAX_Y; y += 0.05) {
    assert.ok(pitch(y) >= last);
    last = pitch(y);
  }
  assert.ok(pitch(MAX_Y) > pitch(MIN_Y) * 3.9);
});

test('記事のレールは、id が同じなら同じ形で、どれもゴールに届く', () => {
  assert.deepEqual(knobsFromText('detour-race'), knobsFromText('detour-race'));
  assert.notDeepEqual(knobsFromText('detour-race'), knobsFromText('about-this-site'));
  for (let i = 0; i < 200; i++) assert.notEqual(simulate(trackFromText(`note-${i}`)).time, null, `note-${i}`);
});

const edge = (y: number, right: boolean): Leg => ({
  kind: 'edge',
  points: Array.from({ length: 11 }, (_, i) => ({ x: right ? i * 100 : 1000 - i * 100, y: y + i * 10 })),
});
const legs = (gap: number): Leg[] => {
  const a = edge(100, false);
  const b = edge(200 + gap, true);
  return [a, { kind: 'drop', points: [a.points[10], b.points[0]] }, b];
};

test('読み進めるほど、球は道の先へ進む。区画が近すぎても逆戻りしない', () => {
  for (const gap of [900, 120, 0]) {
    const route = new Route(legs(gap), 140);
    let last = -1;
    for (let q = route.from; q <= route.to; q += 3) {
      const p = route.at(q);
      const progress = p.leg + p.t;
      assert.ok(progress >= last - 1e-9, `gap ${gap} q ${q}`);
      last = progress;
    }
    const end = route.at(route.to);
    assert.deepEqual([Math.round(end.x), Math.round(end.y)], [1000, 300 + gap]);
  }
});

test('最後のレールの高さが end に近くても、末尾の区間まで end 以内に収まり、end で箱へ着く', () => {
  // 最後のレールの下端 + pad が、ページの終わり（end）を超える形
  for (const end of [310, 330, 400, 500]) {
    const a = edge(100, false);
    const b = edge(200, true);
    const box = [b.points[10], { x: 1100, y: b.points[10].y + 24 }, { x: 1200, y: b.points[10].y + 40 }];
    const route = new Route([a, { kind: 'drop', points: [a.points[10], b.points[0]] }, b, { kind: 'drop', points: box }], 140, end);
    for (const s of route.spans) assert.ok(s.to <= end + 1e-9 && s.from <= s.to, `end ${end}`);
    assert.equal(route.to, end);
    // ページの一番下で読める高さ（end 以下）でも、箱の口まで着く
    const last = route.at(end);
    assert.deepEqual([last.x, last.y], [1200, b.points[10].y + 40], `end ${end}`);
    assert.equal(last.leg, route.spans.length - 1);
    // 最後のレールは、末尾の区間の前に走り切る
    const rail = route.spans[route.spans.length - 2];
    assert.ok(route.at(rail.to).leg >= route.spans.length - 2);
  }
});

test('end が最後のレールの始まりより上にある極端な場合も、全区間が end 以内に収まり、end で箱へ着く', () => {
  for (const end of [250, 150, 60, 10]) {
    const a = edge(100, false);
    const b = edge(200, true);
    const box = [b.points[10], { x: 1200, y: b.points[10].y + 40 }];
    const route = new Route([a, { kind: 'drop', points: [a.points[10], b.points[0]] }, b, { kind: 'drop', points: box }], 140, end);
    let last = -Infinity;
    for (const s of route.spans) {
      assert.ok(s.from <= s.to && s.to <= end + 1e-9 && s.from >= last - 1e-9, `end ${end}`);
      last = s.to;
    }
    const p = route.at(end);
    assert.equal(p.leg, route.spans.length - 1);
    assert.deepEqual([p.x, p.y], [1200, b.points[10].y + 40], `end ${end}`);
    for (let q = route.from; q <= end; q += 7) assert.ok(Number.isFinite(route.at(q).x), `end ${end} q ${q}`);
  }
});

test('球の位置が、区間のつなぎ目で跳ばない', () => {
  const route = new Route(legs(700), 140);
  let before = route.at(route.from);
  for (let q = route.from; q <= route.to; q += 1) {
    const p = route.at(q);
    assert.ok(Math.hypot(p.x - before.x, p.y - before.y) < 12, String(q));
    before = p;
  }
});

test('読んでいる高さは、先頭で画面の中ほど、終わりでページの下端になる', () => {
  assert.ok(Math.abs(readingLine(0, 900, 9000) - 495) < 1e-6);
  assert.ok(Math.abs(readingLine(8100, 900, 9000) - 9000) < 1e-6);
  let last = 0;
  for (let y = 0; y <= 8100; y += 50) {
    assert.ok(readingLine(y, 900, 9000) > last);
    last = readingLine(y, 900, 9000);
  }
});

test('歯車の歯と谷が、噛み合う所でちょうど向かい合う', () => {
  for (let i = 1; i < TRAIN.length; i++) {
    const a = TRAIN[i - 1];
    const b = TRAIN[i];
    assert.ok(Math.abs(Math.hypot(b.x - a.x, b.y - a.y) - a.radius - b.radius) < 0.5);
    for (const turn of [0, 0.1, 0.37]) {
      const toward = Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI * 2);
      const toothA = (toward - a.phase / 360 - turn * a.ratio) * a.teeth;
      const toothB = (toward + 0.5 - b.phase / 360 - turn * b.ratio) * b.teeth;
      const sum = (((toothA + toothB - 0.5) % 1) + 1) % 1;
      assert.ok(Math.min(sum, 1 - sum) < 1e-6, `${i} ${turn} ${sum}`);
    }
  }
});

test('見出しは、助詞や読点の前では折り返さない', () => {
  assert.deepEqual(phrases('遠回りのレールが、先に着く'), ['遠回りの', 'レールが、', '先に', '着く']);
  assert.deepEqual(phrases('metal-frame-renderer'), ['metal-', 'frame-', 'renderer']);
  for (const text of ['このサイトの仕掛けと、つくり', '寄り道から', '作業日報', 'Work'])
    assert.equal(phrases(text).join(''), text);
});

test('寄り道の id が重ならず、行き先がトップページにある', () => {
  assert.equal(new Set(detours.map((d) => d.id)).size, detours.length);
  const source = ['pages/index.astro', 'components/Race.astro', 'components/Gears.astro', 'components/Ruler.astro', 'components/Report.astro', 'data/site.ts']
    .map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8'))
    .join('\n');
  for (const d of detours) {
    const id = d.where.replace('/#', '').replace(/^work-/, '');
    assert.ok(source.includes(`id="${id}"`) || source.includes(`name: '${id}'`), d.where);
  }
});

test('スマホの見本は横スワイプを使わず、入力欄のタップで拡大とキーボードを再現する', () => {
  const script = readFileSync(new URL('../src/scripts/phone.ts', import.meta.url), 'utf8');
  const markup = readFileSync(new URL('../src/components/bench/Phone.astro', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/sections.css', import.meta.url), 'utf8');
  for (const text of [script, markup]) assert.ok(!/スワイプ|横へ引く/.test(text));
  for (const text of [script, css]) assert.ok(!/data-swiping/.test(text));
  assert.ok(!/setPointerCapture|pointercancel|pointerup/.test(script));
  assert.ok(!/screen\.addEventListener\(\s*['"]pointer/.test(script));
  assert.ok(script.includes('data-zoom') && markup.includes('data-composer') && markup.includes('data-fab'));
});

test('字形の見本は境目と下の丸を直接つかんで動かせ、入力欄は操作を邪魔しない', () => {
  const script = readFileSync(new URL('../src/scripts/glyphs.ts', import.meta.url), 'utf8');
  const markup = readFileSync(new URL('../src/components/bench/Glyphs.astro', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/sections.css', import.meta.url), 'utf8');
  assert.ok(markup.includes('class="sr" type="range"'));
  assert.ok(markup.includes('data-wipe-knob'));
  assert.ok(!/\.glyphs__sheet input\s*\{[^}]*inset: 0/.test(css));
  assert.ok(script.includes('setPointerCapture'));
  for (const sel of ['lineEl', 'knob', 'sheet']) assert.ok(script.includes(sel), sel);
  assert.ok(/\.glyphs__line\s*\{[^}]*touch-action: none/.test(css));
  assert.ok(/\.glyphs__knob\s*\{[^}]*touch-action: none/.test(css));
  assert.ok(/\.glyphs__sheet\s*\{[^}]*touch-action: pan-y/.test(css));
});

test('Node.js の下限が、README・package.json・ロックのルート・Astro の要求でそろっている', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const astro = JSON.parse(readFileSync(new URL('../node_modules/astro/package.json', import.meta.url), 'utf8'));
  const floor = (range: string) => range.match(/>=\s*([\d.]+)/)![1];
  assert.equal(floor(pkg.engines.node), floor(lock.packages[''].engines.node));
  assert.ok(readme.includes(`Node.js ${floor(pkg.engines.node)} 以降`));
  const need = floor(astro.engines.node).split('.').map(Number);
  const have = floor(pkg.engines.node).split('.').map(Number);
  const cmp = need.map((n, i) => have[i] - n).find((d) => d !== 0) ?? 0;
  assert.ok(cmp >= 0, `${pkg.engines.node} は Astro の ${astro.engines.node} を下回る`);
});

test('シャッターのスプレーは、描画の予約を 1 か所だけで行い、閉じる時に一括で止める', () => {
  const script = readFileSync(new URL('../src/scripts/shutter.ts', import.meta.url), 'utf8');
  // requestAnimationFrame(run) を呼ぶのは schedule だけ
  assert.equal([...script.matchAll(/requestAnimationFrame\(run\)/g)].length, 1);
  assert.ok(/const schedule = /.test(script) && /function clearSpray/.test(script));
  assert.ok(/addEventListener\('close', \(\) => clearSpray\(\)\)/.test(script));
  assert.ok(script.includes("'lostpointercapture'"));
});

test('JS 無効時に動かない操作部は、html:not(.js) で隠す', () => {
  const css = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8');
  for (const sel of ['.header__tools', '.ruler', '.report__buttons', '.btw__asks', '.glyphs__chars', '[data-derby-go]', '.orrery__controls'])
    assert.ok(css.includes(`html:not(.js) ${sel}`), sel);
});

test('夜の 3D のつまみには、光に左右されない輪がある', () => {
  const script = readFileSync(new URL('../src/scripts/race/three-view.ts', import.meta.url), 'utf8');
  assert.ok(/haloMaterial = new MeshBasicMaterial/.test(script) && /head\.add\(halo\)/.test(script));
});

test('部品箱の通知は画面に重ねず、読み上げにだけ出し、押す所に重なる間はしまう', () => {
  const box = readFileSync(new URL('../src/scripts/box.ts', import.meta.url), 'utf8');
  const phone = readFileSync(new URL('../src/scripts/phone.ts', import.meta.url), 'utf8');
  const markup = readFileSync(new URL('../src/components/bench/Phone.astro', import.meta.url), 'utf8');
  assert.ok(box.includes('data-shy') && box.includes('generation'));
  assert.ok(!markup.includes('phone__push') && !phone.includes('data-push'));
  assert.ok(phone.includes('inert') && phone.includes('fab.focus'));
});

test('記事の body クラスは本文用の .article と分け、共通ヘッダーが本文幅に縮まない', () => {
  const layout = readFileSync(new URL('../src/layouts/Base.astro', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/pages.css', import.meta.url), 'utf8');
  assert.ok(layout.includes("'is-article': type === 'article'") && !/\barticle: type === 'article'/.test(layout));
  // 本文用の規則は、記事本体（article 要素）だけに掛ける
  assert.ok(/^article\.article > \* \{/m.test(css) && /^article\.article > header \{/m.test(css));
  assert.ok(!/^\.article > /m.test(css) && css.includes('body.is-article .pull'));
});

test('字形シートは、子要素からのキャプチャ喪失の伝播で、新しい操作を捨てない', () => {
  const script = readFileSync(new URL('../src/scripts/glyphs.ts', import.meta.url), 'utf8');
  assert.ok(/e\.target !== sheet && sheet\.hasPointerCapture\(e\.pointerId\)/.test(script));
});

test('記録の保存に失敗したら呼び出し元へ返し、未保存の間は保存値で上書きしない', () => {
  const env = readFileSync(new URL('../src/scripts/env.ts', import.meta.url), 'utf8');
  const garage = readFileSync(new URL('../src/scripts/garage.ts', import.meta.url), 'utf8');
  assert.ok(/export function store\(key: string, value: string\): boolean/.test(env));
  assert.ok(/unsaved = !store\('found'/.test(garage) && /if \(unsaved\) return persist\(\)/.test(garage));
  // 記録の書き込みは persist だけを通す
  assert.equal([...garage.matchAll(/store\('found'/g)].length, 1);
});

test('日報を消す・別のタブで変わった時は、達成の通知・新着の点・箱の表示条件も戻す', () => {
  const box = readFileSync(new URL('../src/scripts/box.ts', import.meta.url), 'utf8');
  const phone = readFileSync(new URL('../src/scripts/phone.ts', import.meta.url), 'utf8');
  assert.ok(/zrg:refill[\s\S]*delete toast\.dataset\.on[\s\S]*peek\(\)/.test(box));
  // 部品数の札は箱の上へはみ出すので、退避の四角に含める
  assert.ok(box.includes(".parts__count'") && box.includes('Math.min(0, tag.offsetTop)'));
  assert.ok(/zrg:refill[\s\S]*data-fresh', false/.test(phone));
});

test('JS 無効時、空の進捗・操作前提の案内・非表示先へのリンクは出さない', () => {
  const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
  assert.ok(/class="btw__job js-only"/.test(read('components/bench/Btw.astro')));
  assert.ok(/class="js-only">左上を押すと/.test(read('components/bench/Phone.astro')));
  assert.ok(/class="js-only">境目を左右に動かすと/.test(read('components/bench/Glyphs.astro')));
  assert.ok(/class="js-only"><br \/>赤いつまみを上下に/.test(read('components/Race.astro')));
  // スクリプトなしでは隠れる折れ尺への日報のリンクは、文だけにする
  assert.ok(detours.find((d) => d.id === 'ruler') && 'needsScript' in detours.find((d) => d.id === 'ruler')!);
  assert.ok(read('components/Report.astro').includes('nojs-only') && read('styles/global.css').includes('html.js .nojs-only'));
});

test('最初の境目の案内は、全体が見えてから 8 秒数え、赤丸の最下点の下に置く', () => {
  const line = readFileSync(new URL('../src/scripts/line.ts', import.meta.url), 'utf8');
  assert.ok(line.includes('io.observe(hint)') && /intersectionRatio >= 0\.98/.test(line) && line.includes('remain'));
  assert.ok(/for \(const p of pegs\) if \(p\.x > left - 18/.test(line));
});

test('ADR-20261223-2232: 日本語文言の文体・句点・表記が役割ごとに統一されている', async () => {
  const { readdirSync } = await import('node:fs');
  const { works } = await import('../src/data/site.ts');
  const files = readdirSync(new URL('../src', import.meta.url), { recursive: true })
    .map(String)
    .filter((f) => /\.(astro|ts|md|mdx)$/.test(f));

  for (const f of files) {
    const raw = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    const noComments = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/ブラウザ(?!ー)/.test(noComments), `${f}: 長音なしの「ブラウザ」`);
    assert.ok(!/JavaScript をオンに/.test(noComments), `${f}: noscript の表記ゆれ`);
    assert.ok(!/(?:外れ|見|出|し|き)てます/.test(noComments), `${f}: い抜き言葉`);
    assert.ok(!/ — /.test(noComments), `${f}: 和文中のスペース付きダッシュ`);

    if (f.endsWith('.astro')) {
      for (const [, text] of noComments.matchAll(/<(?:p[^>]*role="status"[^>]*|p[^>]*class="(?:ruler|report)__note"[^>]*)>([^<]+)<\/p>/g)) {
        const trimmed = text.trim();
        if (!trimmed) continue;
        assert.ok(/(?:ます|です|ません|でした)$/.test(trimmed) && !trimmed.includes('。'), `${f}: 単文の状態・注記は敬体・句点なしにする「${trimmed}」`);
      }
      for (const [, text] of noComments.matchAll(/<noscript>\s*<p>([^<]+)<\/p>\s*<\/noscript>/g)) {
        const trimmed = text.trim();
        assert.ok(/(?:ます|です|ません)$/.test(trimmed) && !trimmed.includes('。'), `${f}: 単文 noscript は敬体・句点なしにする「${trimmed}」`);
      }
    }
  }

  const race = readFileSync(new URL('../src/components/Race.astro', import.meta.url), 'utf8');
  for (const [, hint] of race.matchAll(/hint:\s*'([^']+)'/g)) {
    assert.ok(/(?:ます|です)$/.test(hint) && !hint.includes('。'), `Race.astro: 単文の道具ヒントは敬体・句点なしにする「${hint}」`);
  }

  for (const w of works) {
    for (const feat of w.features) {
      assert.ok(!feat.includes('。'), `${w.name}: features に句点が混在「${feat}」`);
      assert.ok(!/(?:ます|です)$/.test(feat), `${w.name}: features に敬体が混在「${feat}」`);
    }
  }
  for (const d of detours) {
    assert.ok(!d.todo.includes('。') && !d.done.includes('。'), `${d.id}: 寄り道項目に句点`);
    assert.ok(/(?:た|だ)$/.test(d.done) && !/てみた$/.test(d.done), `${d.id}: 寄り道記録の文末不統一「${d.done}」`);
  }
});

test('ゴールの筒は、どの画面でも口から出口まで下り続け、曲がりが折れない', () => {
  // [口の x, 口の y, 落ちる線の x, 出口の y, 操作パネルの上端, 太さ]
  for (const [x, y, to, bottom, floor, width] of [
    [1016, 430, 1404, 783, 577, 44],
    [738, 330, 998, 645, 453, 44],
    [796, 310, 1248, 610, 412, 44],
    [342, 398, 368, 974, 541, 32],
    [360, 398, 368, 974, 541, 32],
  ]) {
    const { points, fall } = chutePath({ x, y }, to, bottom, width * 1.9, floor);
    assert.deepEqual(points[0], { x, y });
    assert.ok(Math.abs(points[points.length - 1].x - to) < 1e-6 && points[points.length - 1].y === bottom);
    points.forEach((p, i) => i && assert.ok(p.y > points[i - 1].y && p.x > points[i - 1].x - 1e-6, `${i}`));
    assert.ok(points[fall].y <= floor, '曲がりは操作パネルの上で終わる');
    // 1 か所で急に折れない
    for (let i = 1; i < points.length - 1; i++) {
      const a = Math.atan2(points[i].y - points[i - 1].y, points[i].x - points[i - 1].x);
      const b = Math.atan2(points[i + 1].y - points[i].y, points[i + 1].x - points[i].x);
      assert.ok(Math.abs(b - a) < 0.1, `${i}: ${b - a}`);
    }
  }
});

test('筒の壁は中心線から同じだけ離れ、道のりを戻ると口に着く', () => {
  const { points } = chutePath({ x: 100, y: 100 }, 500, 600, 84);
  const wall = beside(points, 22);
  wall.forEach((p, i) => assert.ok(Math.abs(Math.hypot(p.x - points[i].x, p.y - points[i].y) - 22) < 1e-6));
  const back = fromEnd(points, lengthOf(points));
  assert.ok(Math.hypot(back.x - 100, back.y - 100) < 1e-6);
  const end = fromEnd(points, 0);
  assert.deepEqual([end.x, end.y, end.dx, end.dy], [500, 600, 0, 1]);
});

test('待機中の球とつまみの矢印は数回動いた後に止まる', () => {
  for (const [file, names] of [['global', ['sway', 'tilt']], ['race', ['nudge-up', 'nudge-down']]] as const) {
    const css = readFileSync(new URL(`../src/styles/${file}.css`, import.meta.url), 'utf8');
    for (const name of names) {
      const animation = css.match(new RegExp(`animation: ${name} ([^;]+);`))?.[1];
      assert.ok(animation && !animation.includes('infinite'), name);
    }
  }
});
