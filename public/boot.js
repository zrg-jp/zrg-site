// 最初の描画より前に、昼と夜を決める。CSP のためインラインにしない。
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
})();
