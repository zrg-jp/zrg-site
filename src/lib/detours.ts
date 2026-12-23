// 寄り道の一覧。部品箱の球、作業日報、横からの質問が、同じ一覧を使う。

export interface Detour {
  id: string;
  /** まだの人に見せる、することの説明 */
  todo: string;
  /** 済んだ後の記録 */
  done: string;
  where: string;
  /** 部品箱に入る球の色 */
  color: string;
  secret?: boolean;
  /** 行き先がスクリプトなしでは隠れる。その間はリンクにせず、文だけを出す */
  needsScript?: boolean;
}

export const detours = [
  { id: 'rail', todo: 'レールを曲げる', done: 'レールを曲げた', where: '/#race', color: '#e23b22' },
  { id: 'straight', todo: 'レールをまっすぐにする', done: 'レールをまっすぐにした', where: '/#race', color: '#fbfcfc' },
  { id: 'tool', todo: '壁の道具を使う', done: '壁の道具を使った', where: '/#race', color: '#3b7f78' },
  { id: 'shutter', todo: 'シャッターを下ろす', done: 'シャッターを下ろした', where: '/#race', color: '#8d979e' },
  { id: 'gear', todo: '歯車を回す', done: '歯車を回した', where: '/#gears', color: '#e2a63a' },
  { id: 'ruler', todo: '折れ尺を曲げる', done: '折れ尺を曲げた', where: '/#ruler', color: '#ffc420', needsScript: true },
  { id: 'orrery', todo: '天体模型を回す', done: '天体模型を回した', where: '/#work-metal-frame-renderer', color: '#ff7a3c' },
  { id: 'phone', todo: 'スマホの見本を操作する', done: 'スマホの見本を操作した', where: '/#work-dsh-mobile-ui', color: '#1f45d8' },
  { id: 'btw', todo: '横から質問する', done: '横から質問した', where: '/#work-dsh-btw-local', color: '#2f6f68' },
  { id: 'glyph', todo: '漢字の字形を見比べる', done: '漢字の字形を見比べた', where: '/#work-dsh-font-ja', color: '#16181b' },
  { id: 'note', todo: '記事を最後まで読む', done: '記事を最後まで読んだ', where: '/#notes', color: '#9db4ff' },
  { id: 'box', todo: '？？？', done: '箱をひっくり返した', where: '/#log', color: '#c3cbd1', secret: true },
] as const satisfies readonly Detour[];

export type DetourId = (typeof detours)[number]['id'];

export const detourById = (id: string): Detour | undefined => detours.find((d) => d.id === id);
