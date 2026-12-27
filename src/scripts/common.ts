// 全ページで動くもの
import { isCalm, isFine, isNight, need, onLight } from './env.ts';
import { find, log } from './garage.ts';
import { setupBoxes } from './box.ts';
import { setupCat } from './cat.ts';
import { setupLetters } from './letters.ts';
import { setupLine } from './line.ts';
import { setupShutter } from './shutter.ts';
import { setSound, soundOn, stopRoll } from './sound.ts';

log('ページを開いた');

const sound = need<HTMLButtonElement>(document, '[data-sound]');
const showSound = () => sound.setAttribute('aria-pressed', String(soundOn()));
sound.addEventListener('click', () => {
  setSound(!soundOn());
  showSound();
  log(soundOn() ? '音を出した' : '音を止めた');
});
showSound();
setupBoxes();
setupLetters();
setupLine();
setupShutter();
setupCat();

document.querySelector('[data-opening-door]')?.addEventListener('animationend', (e) => {
  (e.currentTarget as Element).remove();
  delete document.documentElement.dataset.opening;
});

// ページの先頭にいる間だけ、シャッターの取っ手を垂らす
const tab = need<HTMLElement>(document, '[data-pull]');
const hang = () => tab.toggleAttribute('data-up', scrollY > 60);
addEventListener('scroll', hang, { passive: true });
hang();

// --- 夜の作業灯。ポインターの手元を照らす ---
const lamp = need<HTMLElement>(document, '[data-lamp]');
if (isFine()) {
  let shown = false;
  addEventListener(
    'pointermove',
    (e) => {
      if (!isNight()) return;
      lamp.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
      if (!shown) lamp.dataset.on = '';
      shown = true;
    },
    { passive: true },
  );
  onLight(() => {
    shown = false;
    delete lamp.dataset.on;
  });
}

// --- 隠し仕掛け ---
const spill = () => {
  find('box');
  if (isCalm()) {
    need<HTMLElement>(document, '[data-spill-note]').textContent =
      '動きを減らす設定のため球は箱にしまっておきました';
  } else void import('./balls.ts').then((m) => m.spill());
};
let typed = '';
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
  if ((e.target as Element).closest('input, textarea, dialog')) return;
  typed = (typed + e.key.toLowerCase()).slice(-6);
  if (typed === 'zigzag') spill();
});
need(document, '[data-spill]').addEventListener('click', spill);
console.info('ページのどこかで zigzag と打つと、何かが落ちてきます。');

// --- 別のタブへ行っている間も、寄り道 ---
const title = document.title;
let left = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopRoll();
    left = Date.now();
    document.title = `寄り道中 | ${title}`;
    return;
  }
  document.title = title;
  const minutes = Math.round((Date.now() - left) / 60000);
  if (left && minutes) log(`別のタブへ ${minutes} 分寄り道した`);
});
// 転がる音は描画フレームに頼らず止める（bfcache へ入る時を含む）
addEventListener('pagehide', stopRoll);
