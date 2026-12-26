// 画面の隅に固定した物（部品箱、猫の寝床）を、押す所に重なる間だけしまう。

/** 避ける相手。ボタン、入力欄、開閉の見出し */
const CONTROLS = 'main button:not([hidden]), main .button, main input:not(.sr), main summary';
/** 狭い画面の記事では、本文を読む間もしまう。文字が下に入らないようにするため */
const PROSE = 'main :is(p, li, td, th, pre, figcaption, h2, h3, blockquote)';

/**
 * area は画面の中で守る四角（隅の物が見えない時は null）。重なり始めと終わりに onChange を呼ぶ。
 * prose を false にすると、狭い画面の記事でも本文は避けず、押す所だけを避ける
 */
export function watchOverlap(
  area: () => { left: number; top: number; width: number; height: number } | null,
  onChange: (over: boolean) => void,
  extra = '',
  prose = true,
) {
  const touching = new Set<Element>();
  let watcher: IntersectionObserver | null = null;
  const watch = () => {
    watcher?.disconnect();
    touching.clear();
    onChange(false);
    const a = area();
    if (!a) return;
    // 監視する範囲を、その四角だけに切り詰める
    const margin = `${-a.top}px ${-(innerWidth - a.left - a.width)}px ${-(innerHeight - a.top - a.height)}px ${-a.left}px`;
    watcher = new IntersectionObserver(
      (entries) => {
        for (const e of entries) e.isIntersecting ? touching.add(e.target) : touching.delete(e.target);
        onChange(touching.size > 0);
      },
      { rootMargin: margin },
    );
    const article = prose && document.body.classList.contains('is-article') && matchMedia('(max-width: 760px)').matches;
    for (const el of document.querySelectorAll([CONTROLS, extra, article && PROSE].filter(Boolean).join())) watcher.observe(el);
  };
  let resizing = 0;
  const later = () => {
    clearTimeout(resizing);
    resizing = window.setTimeout(watch, 200);
  };
  // スマホのアドレスバーが伸び縮みしても、守る四角の位置を取り直す
  addEventListener('resize', later);
  visualViewport?.addEventListener('resize', later);
  watch();
}
