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
  { label: 'About', href: '/#about' },
  { label: 'Work', href: '/#work' },
  { label: 'Notes', href: '/#notes' },
  { label: 'Links', href: '/#links' },
] as const;

export const links = {
  github: { label: 'GitHub', handle: 'zrg-jp', href: 'https://github.com/zrg-jp', note: '公開しているコード' },
  x: { label: 'X', handle: '@HARU_4538', href: 'https://x.com/HARU_4538', note: 'お知らせと連絡' },
} as const;

export type BenchName = 'orrery' | 'phone' | 'btw' | 'glyphs';

/** 本体の変化で役割が変わった作品に添える、バッジと一言 */
export interface WorkStatus {
  kind: 'archived' | 'merged';
  label: string;
  note: string;
}

export interface Work {
  name: string;
  bench: BenchName;
  /** ひとことで何をするものか */
  lead: string;
  body: string;
  features: string[];
  status?: WorkStatus;
  needs: string;
  languages: string;
  license: string;
  href: string;
}

export const works: Work[] = [
  {
    name: 'metal-frame-renderer',
    bench: 'orrery',
    lead: 'Mac の Metal で描く連番レイトレーサー',
    body: 'macOS の Metal でレイトレーシングを行うコマンドラインツールです。柔らかな影、光沢のある反射、被写界深度、モーションブラーを計算します。',
    features: [
      '横長も縦長も、中心をずらした構図も 1 つのコマンドで描ける',
      '--check で GPU を使わずに入力を検査し、--resume で中断した続きから描ける',
      'シーンは数値だけのバイナリ形式で、シーン内のコードは実行しない',
    ],
    needs: 'Metal のレイトレーシングに対応した Mac と libpng',
    languages: 'C++ / Metal / Objective-C++ / Python',
    license: 'MIT',
    href: 'https://github.com/zrg-jp/metal-frame-renderer',
  },
  {
    name: 'dsh-mobile-ui',
    bench: 'phone',
    lead: 'DSH Web のスマホ表示を本体の標準対応から補う',
    body: '本体を再ビルドせずに足せるローカルプラグインです。いまは本体にない部分の補完に絞っています。安定した data 属性と公開サービスだけに頼るので、本体側が変わって合わなくなったときは元の表示に戻ります。',
    features: [
      'iOS のキーボードが開いても入力欄が隠れないように画面を追従させる',
      'ノッチやホームバー（safe-area）に内容が潜り込まないよう余白と表示領域を整える',
      'スワイプ操作とターミナルのタッチ操作を補う',
    ],
    status: {
      kind: 'merged',
      label: '一部は本体に取り込み済み',
      note: 'スマホ幅のドロワーと 16px の入力欄は DSH 0.2.2 以降の本体が標準で備えています。この見本では、スマホ向けの工夫がある画面とない画面をオンとオフで見比べられます。DSH 0.3.0-rc.4 での動作は実機で確認中です。',
    },
    needs: 'DeepSeek Harness（DSH）の Web 版',
    languages: 'JavaScript',
    license: 'MIT',
    href: 'https://github.com/zrg-jp/dsh-mobile-ui',
  },
  {
    name: 'dsh-btw-local',
    bench: 'btw',
    lead: '作業の横でちょっと聞ける /btw',
    body: 'DSH Web に /btw を足すローカルプラグインです。いまの会話の文脈だけを使って 1 回だけ答え、会話の履歴には残しません。',
    features: [
      '進行中の作業を止めずに質問できる',
      'ツールを渡さないので質問がファイルやコマンドに触れない',
      '送信ボタン横のチップか入力欄の「/btw 質問」から開く',
    ],
    needs: 'DeepSeek Harness（DSH）の Web 版',
    languages: 'JavaScript',
    license: 'MIT',
    href: 'https://github.com/zrg-jp/dsh-btw-local',
  },
  {
    name: 'dsh-font-ja',
    bench: 'glyphs',
    lead: 'DSH Web の漢字を日本語フォントにしていたプラグイン',
    body: 'DSH Web の画面とコードのフォント指定で、ヒラギノなどの日本語フォントを中国語フォントより前に置くローカルプラグインでした。',
    features: [
      '画面用とコード用の両方のフォント指定を上書きしていた',
      '入れたあとはページを読み直すだけで反映された',
    ],
    status: {
      kind: 'archived',
      label: 'アーカイブ扱い',
      note: 'DSH 0.2.1 以降は本体の「設定 → 一般 → フォント」でヒラギノなどの日本語フォントを選べるので、このプラグインは役目を終えました。この見本は漢字の字形が変わる理由を確かめる展示として残しています。',
    },
    needs: 'DeepSeek Harness（DSH）の Web 版',
    languages: 'JavaScript',
    license: 'MIT',
    href: 'https://github.com/zrg-jp/dsh-font-ja',
  },
];
