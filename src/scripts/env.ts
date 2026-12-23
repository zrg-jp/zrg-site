// 端末の設定と、昼夜の切り替え。ほかの仕掛けはここだけを見る。

const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const isCalm = () => calm.matches;

/** 指ではなく、細かく指せるポインターを使っているか */
export const isFine = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

export const isNight = () => document.documentElement.dataset.light === 'night';

export function setNight(night: boolean) {
  document.documentElement.dataset.light = night ? 'night' : 'day';
  store('light', night ? 'night' : 'day');
  document.dispatchEvent(new CustomEvent('zrg:light'));
}

export const onLight = (fn: () => void) => document.addEventListener('zrg:light', fn);

/** 保存できたか。できなければ false（その場かぎりの設定になる）。大事な記録は、戻り値を見て保持する */
export function store(key: string, value: string): boolean {
  try {
    localStorage.setItem(`zrg:${key}`, value);
    return true;
  } catch {
    return false;
  }
}

/** 保存できる環境か。できない時は、その場かぎりの記録を消さずに持ち続ける */
export function storable(): boolean {
  try {
    localStorage.setItem('zrg:probe', '1');
    localStorage.removeItem('zrg:probe');
    return true;
  } catch {
    return false;
  }
}

export function recall(key: string): string | null {
  try {
    return localStorage.getItem(`zrg:${key}`);
  } catch {
    return null;
  }
}

/** 近づいたら一度だけ呼ぶ */
export function whenNear(el: Element, fn: () => void, margin = '400px') {
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      fn();
    },
    { rootMargin: margin },
  );
  io.observe(el);
}

/** 見えているかどうかを保持する。描画を止める判断に使う */
export function watchVisible(el: Element, onChange?: (visible: boolean) => void) {
  const state = { visible: false };
  new IntersectionObserver((entries) => {
    state.visible = entries[entries.length - 1].isIntersecting;
    onChange?.(state.visible);
  }).observe(el);
  return state;
}

export const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function need<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`要素が見つからない: ${selector}`);
  return el;
}
