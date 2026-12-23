// dsh-font-ja の見本。字形の境目を動かすほか、ページ全体の漢字を簡体字の字形に替えて確かめられる。
import { isCalm, need, watchVisible } from './env.ts';
import { find, log, on } from './garage.ts';
import { clack } from './sound.ts';
import { pull, run, type Spring } from './ticker.ts';

const root = need<HTMLElement>(document, '[data-glyphs]');
const sheet = need<HTMLElement>(root, '.glyphs__sheet');
const lineEl = need<HTMLElement>(root, '.glyphs__line');
const knob = need<HTMLElement>(root, '[data-wipe-knob]');
const wipe = need<HTMLInputElement>(root, '[data-wipe]');
const page = need<HTMLInputElement>(root, '[data-page-glyph]');
const pageSay = need<HTMLElement>(root, '[data-page-glyph-say]');
const seen = watchVisible(root);

const line: Spring = { value: Number(wipe.value), speed: 0 };
let goal = line.value;
const show = () => root.style.setProperty('--at', `${line.value.toFixed(2)}%`);
const swing = (dt: number) => {
  const moving = pull(line, goal, dt, 120, 5, 0.05);
  show();
  return moving && seen.visible;
};
const used = () => find('glyph');
const setAt = (value: number) => {
  const next = Math.min(100, Math.max(0, value));
  goal = line.value = next;
  line.speed = 0;
  show();
  wipe.value = String(Math.round(next));
  used();
};
wipe.addEventListener('input', () => {
  goal = line.value = Number(wipe.value);
  line.speed = 0;
  show();
  used();
});
show();

const sheetAt = (clientX: number) => {
  const box = sheet.getBoundingClientRect();
  return ((clientX - box.left) / box.width) * 100;
};
let grab: { id: number; offset: number; el: Element } | null = null;
const startGrab = (e: PointerEvent, el: Element) => {
  if (grab) return;
  const box = sheet.getBoundingClientRect();
  const current = box.left + (box.width * line.value) / 100;
  grab = { id: e.pointerId, offset: el === sheet ? 0 : current - e.clientX, el };
  el.setPointerCapture(e.pointerId);
  if (el === sheet) setAt(sheetAt(e.clientX));
};
/** つかんだ状態と、向きの判定待ちを捨てる。次の操作を受け付けられるようにする */
const abort = () => {
  if (grab?.el.hasPointerCapture(grab.id)) grab.el.releasePointerCapture(grab.id);
  grab = null;
  pending = null;
};
/** ボタンを離した状態で戻ってきたマウスは、動かしても何も起きない */
const released = (e: PointerEvent) => e.pointerType === 'mouse' && !(e.buttons & 1);
const moveGrab = (e: PointerEvent) => {
  if (!grab || grab.id !== e.pointerId) return;
  if (released(e)) return abort();
  setAt(sheetAt(e.clientX + grab.offset));
};
const endGrab = (e: PointerEvent) => {
  if (!grab || grab.id !== e.pointerId) return;
  if (grab.el.hasPointerCapture(e.pointerId)) grab.el.releasePointerCapture(e.pointerId);
  grab = null;
};
for (const el of [lineEl, knob]) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    startGrab(e, el);
  });
  el.addEventListener('pointermove', moveGrab);
  el.addEventListener('pointerup', endGrab);
  el.addEventListener('pointercancel', endGrab);
  el.addEventListener('lostpointercapture', (e) => grab?.id === e.pointerId && abort());
}
addEventListener('blur', abort);
let pending: { id: number; x: number; y: number } | null = null;
const sheetUp = (e: PointerEvent) => {
  if (pending?.id === e.pointerId) {
    pending = null;
    if (!grab) setAt(sheetAt(e.clientX));
  }
  endGrab(e);
};
const sheetCancel = (e: PointerEvent) => {
  if (pending?.id === e.pointerId) pending = null;
  endGrab(e);
};
sheet.addEventListener('pointerdown', (e) => {
  if (grab || (e.pointerType === 'mouse' && e.button !== 0)) return;
  pending = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
sheet.addEventListener('pointermove', (e) => {
  if (released(e)) {
    if (pending || grab) abort();
    return;
  }
  if (grab) {
    if (grab.el === sheet) moveGrab(e);
    return;
  }
  if (!pending || pending.id !== e.pointerId) return;
  const dx = e.clientX - pending.x;
  const dy = e.clientY - pending.y;
  if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
  if (Math.abs(dy) >= Math.abs(dx)) {
    pending = null;
    return;
  }
  pending = null;
  startGrab(e, sheet);
});
sheet.addEventListener('pointerup', sheetUp);
sheet.addEventListener('pointercancel', sheetCancel);
// 字の SVG など子要素が暗黙に持っていたキャプチャをシートへ移すと、子からの lostpointercapture もここへ伝わる。
// 発生元がシートでなく、今の所有者がシートのままなら、その喪失は引き継ぎなので捨てない
sheet.addEventListener('lostpointercapture', (e) => {
  if (e.target !== sheet && sheet.hasPointerCapture(e.pointerId)) return;
  if (grab?.id === e.pointerId) abort();
  if (pending?.id === e.pointerId) pending = null;
});

for (const input of root.querySelectorAll<HTMLInputElement>('[name="glyph"]')) {
  input.addEventListener('change', () => {
    for (const el of root.querySelectorAll<HTMLElement>('[data-char]')) el.hidden = el.dataset.char !== input.value;
    clack(0.3, 1500);
    used();
    if (isCalm()) return;
    line.speed = 150;
    run(swing);
  });
}

/** 切り替えの操作番号。読み込みの完了が前後しても、最後の操作だけを反映する */
let switching = 0;
const scReady = () => [...document.fonts].some((f) => f.family.includes('ZRG Glyph SC') && f.status === 'loaded');
page.addEventListener('change', async () => {
  const turn = ++switching;
  const next = page.checked;
  pageSay.textContent = '';
  if (next) {
    let ok = true;
    try {
      await document.fonts.load("1rem 'ZRG Glyph SC'", '直');
      ok = scReady();
    } catch {
      ok = false;
    }
    if (turn !== switching) return;
    if (!ok) {
      // 取得できなかった時は、元の状態へ戻して知らせる
      page.checked = false;
      pageSay.textContent = '簡体字の字形を取得できませんでした。日本語の字形のままです。';
      log('簡体字の字形を取得できなかった');
      return;
    }
  }
  document.documentElement.toggleAttribute('data-sc', next);
  clack(0.5);
  log(next ? 'ページの漢字を、簡体字の字形にした' : 'ページの漢字を、日本語の字形に戻した');
  used();
});

// 球がぶつかると、境目が振り子のように揺れる
on('lit', (zone) => {
  if (!zone.contains(root) || isCalm()) return;
  line.speed = -260;
  run(swing);
});
