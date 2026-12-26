// ADR-20261223-1216
// ページを貫く 1 本のレール。スクロールで決まる「読んでいる高さ」を、球の位置へ直す。
import type { Point } from './curve.ts';

export interface Leg {
  /** 横切る境目か、筒の中を落ちる区間か */
  kind: 'edge' | 'drop';
  points: Point[];
}

interface Span extends Leg {
  /** 読んでいる高さの範囲 */
  from: number;
  to: number;
  length: number;
  /** 各点までの道のり */
  sum: number[];
}

export interface Place extends Point {
  leg: number;
  /** 区間の中での割合 */
  t: number;
}

export class Route {
  readonly spans: Span[] = [];
  /** pad は、境目を横切るのに余分に使うスクロール量（px）。end は、最後の区間が終わる高さ */
  constructor(legs: readonly Leg[], pad: number, end = 0) {
    for (const leg of legs) {
      const sum = [0];
      for (let i = 1; i < leg.points.length; i++) {
        const a = leg.points[i - 1];
        const b = leg.points[i];
        sum.push(sum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
      }
      const ys = leg.points.map((p) => p.y);
      const extra = leg.kind === 'edge' ? pad : 0;
      this.spans.push({
        ...leg,
        sum,
        length: sum[sum.length - 1],
        from: Math.min(...ys) - extra,
        to: Math.max(...ys) + extra,
      });
    }
    // 落ちる区間は、前後の境目に挟まれた残りを受け持つ。境目どうしが近い時は真ん中で分ける
    const s = this.spans;
    for (let i = 0; i < s.length; i++) {
      if (s[i].kind === 'drop') {
        if (s[i - 1]) s[i].from = s[i - 1].to;
        if (s[i + 1]) s[i].to = s[i + 1].from;
        if (s[i].to < s[i].from) {
          const middle = (s[i].to + s[i].from) / 2;
          s[i].from = s[i].to = middle;
          if (s[i - 1]) s[i - 1].to = middle;
          if (s[i + 1]) s[i + 1].from = middle;
        }
      }
    }
    // どの区間も end（読める最後の高さ）を超えない。超えると、ページの一番下まで来ても球が最後のレールの途中で止まる。
    // 最後が落ちる区間（箱へ）なら、手前のレールを少し早く終えて、その区間の分を残す
    const tail = s[s.length - 1];
    if (tail && end > 0) {
      const before = s[s.length - 2];
      if (tail.kind === 'drop' && before) {
        const room = Math.min(pad, Math.max(end - before.from, 0) / 2);
        before.to = Math.max(Math.min(before.to, end - room), before.from);
        tail.from = before.to;
      }
      tail.to = Math.max(end, tail.from);
      // end が手前の区間より上にある（極端に高い画面や短いページ）時は、後ろから順に end の下へ詰める。どの区間も from <= to <= end になる
      let limit = end;
      for (let i = s.length - 1; i >= 0; i--) {
        s[i].to = Math.min(s[i].to, limit);
        s[i].from = Math.min(s[i].from, s[i].to);
        limit = s[i].from;
      }
    }
  }

  get from() {
    return this.spans[0]?.from ?? 0;
  }
  get to() {
    return this.spans[this.spans.length - 1]?.to ?? 0;
  }

  /** 読んでいる高さ q にいる球の位置 */
  at(q: number): Place {
    let i = this.spans.findIndex((s) => q < s.to);
    if (i < 0) i = this.spans.length - 1;
    const span = this.spans[i];
    const t = span.to > span.from ? Math.min(Math.max((q - span.from) / (span.to - span.from), 0), 1) : 1;
    const target = t * span.length;
    let k = 1;
    while (k < span.sum.length - 1 && span.sum[k] < target) k++;
    const a = span.points[k - 1];
    const b = span.points[k];
    const f = (target - span.sum[k - 1]) / (span.sum[k] - span.sum[k - 1] || 1);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, leg: i, t };
  }
}

/**
 * 読んでいる高さ。ふだんは画面の中ほどで、ページの終わりでは画面の下端まで下がる。
 * こうしないと、最後の区画に球が届かない。
 */
export function readingLine(scroll: number, view: number, page: number): number {
  const max = Math.max(page - view, 1);
  const tail = Math.min(view * 0.6, max);
  const k = Math.min(Math.max((scroll - (max - tail)) / tail, 0), 1);
  return scroll + view * (0.55 + 0.45 * k);
}
