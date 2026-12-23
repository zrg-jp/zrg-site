// 見出しを文節に近いまとまりへ分ける。1 文字ずつ動かしても、語の途中で折り返さないようにする。

/** 漢字やカタカナで始まり、続くひらがなと読点までを 1 つにまとめる */
const JAPANESE = /[^\p{Script=Hiragana}、。\s-]*[\p{Script=Hiragana}]*[、。]*/gu;

export function phrases(text: string): string[] {
  const out: string[] = [];
  // 英数字の名前は、空白とハイフンの後ろで折り返せる
  for (const word of text.match(/\s+|[^\s-]+-?|-/g) ?? []) {
    if (/^[\x20-\x7e]+$/.test(word)) out.push(word);
    else out.push(...(word.match(JAPANESE) ?? []).filter(Boolean));
  }
  return out;
}

export const letters = (text: string) =>
  [...new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(text)].map((s) => s.segment);
