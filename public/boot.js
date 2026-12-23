// 最初の描画より前に、昼と夜、開店の演出を決める。CSP のためインラインにしない。
// astro.config.mjs の bootAfterStyles が、書き出した HTML の中で CSS のすぐ後ろへ移す。
(() => {
  const root = document.documentElement;
  const read = (area, key) => {
    try {
      return area().getItem(`zrg:${key}`);
    } catch {
      return null;
    }
  };
  const saved = read(() => localStorage, 'light');
  const night = saved ? saved === 'night' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.light = night ? 'night' : 'day';
  root.classList.add('js');
  // シャッターが開く演出は、トップページを開いた 1 回だけ。途中の場所へ来た人には見せない
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (location.pathname === '/' && !location.hash && !calm && !read(() => sessionStorage, 'opened')) {
    root.dataset.opening = '';
    try {
      sessionStorage.setItem('zrg:opened', '1');
    } catch {}
  }
})();
