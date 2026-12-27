// ADR-20261223-2232
// サイトの基本情報、リンク、作品はすべてここで差し替える。

export const site = {
  name: 'Zigzag Runtime Garage',
  short: 'ZRG',
  title: 'Zigzag Runtime Garage（ZRG）',
  description:
    'Zigzag Runtime Garage（ZRG）は気になったことを調べたり作ったり試したりする遊び場です。思いついたツールや実験メモを気ままに並べています。',
  locale: 'ja_JP',
} as const;

export const nav = [
  { label: 'Work', href: '/#work' },
  { label: 'Notes', href: '/#notes' },
  { label: 'Links', href: '/#links' },
] as const;

export const links = {
  github: { label: 'GitHub', handle: 'zrg-jp', href: 'https://github.com/zrg-jp' },
  x: { label: 'X', handle: '@HARU_4538', href: 'https://x.com/HARU_4538' },
} as const;

export type BenchName = 'orrery' | 'phone' | 'btw' | 'glyphs';

export const works = [
  {
    name: 'metal-frame-renderer',
    bench: 'orrery',
    lead: '光と影を一コマずつ描くレイトレーサー',
    tags: ['C++', 'Metal', 'Objective-C++', 'Python'],
    href: 'https://github.com/zrg-jp/metal-frame-renderer',
  },
  {
    name: 'dsh-mobile-ui',
    bench: 'phone',
    lead: 'DSH Web のスマホ表示を補うプラグイン',
    tags: ['JavaScript'],
    href: 'https://github.com/zrg-jp/dsh-mobile-ui',
  },
  {
    name: 'dsh-btw-local',
    bench: 'btw',
    lead: '作業を止めずに横から聞ける /btw',
    tags: ['JavaScript'],
    href: 'https://github.com/zrg-jp/dsh-btw-local',
  },
  {
    name: 'dsh-font-ja',
    bench: 'glyphs',
    lead: '日本語の字形に替えていたプラグイン',
    tags: ['JavaScript'],
    href: 'https://github.com/zrg-jp/dsh-font-ja',
  },
] as const satisfies readonly {
  name: string;
  bench: BenchName;
  lead: string;
  tags: readonly string[];
  href: string;
}[];

type WorkName = (typeof works)[number]['name'];
type Picks = readonly [WorkName] | readonly [WorkName, WorkName];
const featured: Picks = ['metal-frame-renderer'];

export function arrangeWorks(picks: Picks = featured) {
  if (new Set(picks).size !== picks.length) throw new Error('イチオシの作品名が重複しています');
  const first = picks.map((name) => works.find((w) => w.name === name)!);
  return [...first, ...works.filter((w) => !first.includes(w))].map((w, i) => ({ ...w, featured: i < first.length }));
}
