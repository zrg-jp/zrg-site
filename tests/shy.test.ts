import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { watchOverlap } from '../src/scripts/shy.ts';

test('退避中に寝床が動いたら、離脱通知がなくても戻り、遅れた交差通知でも隠れない', async (t) => {
  const page = new EventTarget();
  const viewport = new EventTarget();
  const bed = { left: 6, top: 787, width: 80, height: 51 };
  const button = { getBoundingClientRect: () => ({ left: 20, top: 800, right: 60, bottom: 840, width: 40, height: 40 }) };
  const notifications: (() => void)[] = [];
  // ツールバーの伸縮中、innerHeight だけが先に縮み、監視開始時の寝床の下端はそれより下にある。
  const globals = {
    innerWidth: 390,
    innerHeight: 760,
    visualViewport: viewport,
    window: globalThis,
    addEventListener: page.addEventListener.bind(page),
    document: {
      documentElement: { clientWidth: 390, clientHeight: 844 },
      body: { classList: { contains: () => false } },
      querySelectorAll: () => [button],
    },
    getComputedStyle: () => ({ pointerEvents: 'auto', visibility: 'visible' }),
    IntersectionObserver: class {
      constructor(notify: (entries: unknown[]) => void) {
        notifications.push(() => notify([{ target: button, isIntersecting: true }]));
      }
      observe() {}
      disconnect() {}
    },
  };
  Object.assign(globalThis, globals);
  t.after(() => {
    for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
  });

  const changes: boolean[] = [];
  watchOverlap(() => bed, (over) => changes.push(over));
  notifications[0]();
  assert.equal(changes.at(-1), true, '実際に重なったら退避する');
  bed.top -= 94;
  page.dispatchEvent(new Event('scroll'));
  await wait(250);
  assert.equal(changes.at(-1), false, 'resize も離脱通知も届かない');
  notifications[0]();
  assert.equal(changes.at(-1), false, '以前の位置への交差通知が遅れて届いた');
  bed.top += 94;
  viewport.dispatchEvent(new Event('scroll'));
  await wait(250);
  assert.equal(changes.at(-1), true, '表示範囲だけ動いて再び重なった');
  viewport.dispatchEvent(new Event('resize'));
  await wait(250);
  assert.deepEqual(changes.slice(changes.indexOf(true)), [true, false, true], '重なったままなら退避を解除しない');
});
