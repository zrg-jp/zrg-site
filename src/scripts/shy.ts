// 画面の隅に固定した物（部品箱、猫の寝床）を、押す所に重なる間だけしまう。

/** 避ける相手。ボタン、入力欄、開閉の見出し */
const CONTROLS = 'main button:not([hidden]), main .button, main input:not(.sr), main summary';
/** 狭い画面の記事では、本文を読む間もしまう。文字が下に入らないようにするため */
const PROSE = 'main :is(p, li, td, th, pre, figcaption, h2, h3, blockquote)';

type Area = { left: number; top: number; width: number; height: number };

/** アドレスバーの伸縮中でも、監視枠の各辺は画面の内側に収める */
function margin(a: Area) {
  const { clientWidth: w, clientHeight: h } = document.documentElement;
  const inset = (n: number, limit: number) => `${-Math.max(0, Math.min(n, limit))}px`;
  return [inset(a.top, h), inset(w - a.left - a.width, w), inset(h - a.top - a.height, h), inset(a.left, w)].join(' ');
}

/**
 * area は画面の中で守る四角（隅の物が見えない時は null）。重なり始めと終わりに onChange を呼ぶ。
 * prose を false にすると、狭い画面の記事でも本文は避けず、押す所だけを避ける
 */
export function watchOverlap(
  area: () => Area | null,
  onChange: (over: boolean) => void,
  extra = '',
  prose = true,
) {
  let over = false;
  let targets: Element[] = [];
  let key = '';
  let watcher: IntersectionObserver | null = null;
  const check = () => {
    const a = area();
    const article = prose && document.body.classList.contains('is-article') && matchMedia('(max-width: 760px)').matches;
    const selector = [CONTROLS, extra, article && PROSE].filter(Boolean).join();
    const rootMargin = a ? margin(a) : '';
    if (key !== rootMargin + selector) {
      key = rootMargin + selector;
      watcher?.disconnect();
      targets = a ? [...document.querySelectorAll(selector)] : [];
      if (a) {
        watcher = new IntersectionObserver(check, { rootMargin });
        for (const el of targets) watcher.observe(el);
      }
    }
    // 古い位置への通知が遅れて届くこともある。通知は合図にだけ使い、今の四角同士を比べる。
    const next =
      !!a &&
      targets.some((el) => {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || r.right <= a.left || r.left >= a.left + a.width || r.bottom <= a.top || r.top >= a.top + a.height) return false;
        const style = getComputedStyle(el);
        return style.visibility === 'visible' && style.pointerEvents !== 'none';
      });
    if (next === over) return;
    over = next;
    onChange(over);
  };
  // 寝床だけが動くと resize も交差の通知も来ない。毎コマ全要素を測らず、止まった所で照合する。
  let timer = 0;
  const later = () => {
    clearTimeout(timer);
    timer = window.setTimeout(check, 120);
  };
  addEventListener('scroll', later, { passive: true });
  addEventListener('resize', later);
  visualViewport?.addEventListener('scroll', later);
  visualViewport?.addEventListener('resize', later);
  // 見本のサイドバーなど、開閉で位置を変えずに押せるようになるボタンもある。
  addEventListener('click', later);
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') later();
  });
  check();
}
