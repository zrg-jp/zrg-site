// dsh-mobile-ui の見本。引き出し式のサイドバー、横はみ出し、キーボードの補正を再現する。
// ドロワーと 16px 入力は DSH 本体にも入ったので、オフは「スマホ向けの工夫がない画面」の再現として残す。
import { isCalm, isFine, need } from './env.ts';
import { find, foundList, log, on } from './garage.ts';
import { buzz, clack } from './sound.ts';

const root = need<HTMLElement>(document, '[data-phone]');
const device = need<HTMLElement>(root, '[data-device]');
const screen = need<HTMLElement>(root, '[data-screen]');
const side = need<HTMLElement>(root, '[data-side]');
const sessions = need<HTMLElement>(root, '[data-sessions]');
const fab = need<HTMLButtonElement>(root, '[data-fab]');
const composer = need<HTMLButtonElement>(root, '[data-composer]');
const keyboard = need<HTMLElement>(root, '.phone__keys');
// サイドバーを開いている間は、裏の操作部に Tab でも触れさせない
const behind = [need<HTMLElement>(root, '.phone__main'), need<HTMLElement>(root, '.phone__right'), composer, keyboard];
const plugin = need<HTMLInputElement>(root, '[data-plugin-switch]');
const say = need<HTMLElement>(root, '[data-phone-say]');
const GUIDE = '入力欄をタップ。オンとオフで比べよう';
const OVER = '3 列のまま縮まないので画面の右へはみ出しました — 入力欄を押すと勝手に拡大されて隠れます';
let open = false;
let keys = false;

/** 新しく増えた行は、少しのあいだ目立たせる。端末内に通知は重ねない */
let shown = new Set<string>();
const list = () => {
  const items = foundList();
  const fresh = shown.size ? items.filter((d) => !shown.has(d.id)) : [];
  shown = new Set(items.map((d) => d.id));
  if (!items.length) {
    const li = document.createElement('li');
    li.textContent = 'まだありません';
    sessions.replaceChildren(li);
    return;
  }
  sessions.replaceChildren(
    ...items.map((d) => {
      const li = document.createElement('li');
      li.textContent = d.done;
      if (fresh.some((f) => f.id === d.id)) li.dataset.new = '';
      return li;
    }),
  );
};
list();

const setOpen = (next: boolean, announce = true) => {
  if (next !== open) clack(0.25, 1100);
  open = next;
  root.toggleAttribute('data-open', open);
  fab.setAttribute('aria-expanded', String(open));
  // 閉じている引き出しは、読み上げからも外す
  side.inert = plugin.checked && !open;
  for (const el of behind) el.inert = open;
  fab.toggleAttribute('data-fresh', false);
  if (announce) say.textContent = open ? '暗い部分か Esc で閉じます。' : '左上のボタンを押すと、サイドバーが開きます。';
};
const setKeys = (next: boolean, announce = true) => {
  keys = next;
  root.toggleAttribute('data-keys', keys);
  root.toggleAttribute('data-zoom', keys && !plugin.checked);
  composer.setAttribute('aria-expanded', String(keys));
  if (!announce) return;
  say.textContent = keys
    ? plugin.checked
      ? '入力欄が、キーボードの上まで持ち上がりました。'
      : '画面が勝手に拡大されて、入力欄がキーボードの下に隠れました。'
    : plugin.checked
      ? GUIDE
      : OVER;
};
const used = () => find('phone');
fab.addEventListener('click', () => {
  setOpen(!open);
  used();
});
/** 閉じたあとは、開閉ボタンへ戻る。閉じたことが見えない人も、続きの操作を迷わない */
const close = () => {
  setOpen(false);
  fab.focus({ preventScroll: true });
};
need(root, '[data-veil]').addEventListener('click', close);
composer.addEventListener('click', () => {
  setKeys(!keys);
  used();
});
keyboard.addEventListener('click', () => keys && setKeys(false));
plugin.addEventListener('change', () => {
  root.dataset.plugin = plugin.checked ? 'on' : 'off';
  setKeys(false, false);
  setOpen(false);
  say.textContent = plugin.checked ? GUIDE : OVER;
  log(plugin.checked ? 'スマホの見本に、プラグインを入れた' : 'スマホの見本から、プラグインを外した');
  shake();
  used();
});
screen.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (open) close();
  else if (keys) setKeys(false);
});
setOpen(false, false);
setKeys(false, false);

// --- ページのできごとが、スマホに届く ---
function shake() {
  if (isCalm()) return;
  buzz([20, 30, 20]);
  device.animate(
    [0, -3, 3, -2.5, 2.5, -1.5, 1.5, 0].map((r) => ({ rotate: `${r}deg` })),
    { duration: 420 },
  );
}
on('found', () => {
  list();
  // 閉じている間は、開閉ボタンの印で新着を知らせる
  if (!open) fab.toggleAttribute('data-fresh', true);
  shake();
});
document.addEventListener('zrg:refill', () => {
  shown = new Set();
  list();
  // 記録が消えたり別のタブで変わったりした時は、前の新着の印も消す
  fab.toggleAttribute('data-fresh', false);
});
on('lit', (zone) => {
  if (!zone.contains(root)) return;
  shake();
  // 触らなくても何ができるか分かるよう、引き出しを少しだけ見せる
  if (isCalm() || !plugin.checked || open) return;
  side.animate([{ translate: '-100% 0' }, { translate: '-55% 0', offset: 0.45 }, { translate: '-100% 0' }], {
    duration: 1100,
    delay: 500,
    easing: 'ease-in-out',
  });
});

// 机に立てかけたスマホのように、ポインターの方へ傾く
if (isFine()) {
  root.addEventListener('pointermove', (e) => {
    if (isCalm()) return;
    const box = device.getBoundingClientRect();
    const x = (e.clientX - box.left - box.width / 2) / innerWidth;
    const y = (e.clientY - box.top - box.height / 2) / innerHeight;
    device.style.transform = `perspective(1100px) rotateY(${(x * 22).toFixed(1)}deg) rotateX(${(-y * 14).toFixed(1)}deg)`;
  });
  root.addEventListener('pointerleave', () => (device.style.transform = ''));
}
