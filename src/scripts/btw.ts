// dsh-btw-local の見本。答えは、このページで実際に起きたことだけから組み立てる。
import { detours } from '../lib/detours.ts';
import { isCalm, need } from './env.ts';
import { find, foundCount, isFound, journey, on, recent } from './garage.ts';
import { clack } from './sound.ts';

const root = need<HTMLElement>(document, '[data-btw]');
const steps = need<HTMLOListElement>(root, '[data-steps]');
const progress = need<HTMLProgressElement>(root, '[data-progress]');
const job = need<HTMLElement>(root, '[data-job]');
const panel = need<HTMLElement>(root, '[data-panel]');
const question = need<HTMLElement>(root, '[data-question]');
const answer = need<HTMLElement>(root, '[data-answer]');
const asked = need<HTMLElement>(root, '[data-asked]');
const SHOWN = 6;

const add = (text: string) => {
  const li = document.createElement('li');
  li.textContent = text;
  steps.append(li);
  while (steps.children.length > SHOWN) steps.firstElementChild!.remove();
};
recent().slice(-SHOWN).forEach(add);
on('log', add);

const percent = () => Math.round(Math.min(Math.max(journey.progress, 0), 1) * 100);
const update = () => {
  const now = percent();
  if (progress.value === now) return;
  progress.value = now;
  job.textContent = now >= 99 ? '運び終えました' : `運んでいます（${now}%）`;
};
on('move', update);
update();

const answers: Record<string, () => string> = {
  where: () =>
    percent() >= 99
      ? '箱に着いています。上へ戻ると、球も箱から出てきます。'
      : `「${journey.zone}」の所にいます。箱までの道のりは、あと ${100 - percent()}% です。`,
  next: () => {
    const rest = detours.filter((d) => !isFound(d.id));
    const open = rest.filter((d) => !('secret' in d)).slice(0, 2);
    if (!rest.length) return '全部まわり終わっています。残っている所はありません。';
    if (!open.length) return `残りは 1 個です。書いていない仕掛けなので、ここでは答えられません。`;
    return `まだなのは、${open.map((d) => `「${d.todo}」`).join('と')}${rest.length > open.length ? 'など' : 'の'}、${rest.length} 個です。いままでに ${foundCount()} 個まわりました。`;
  },
  straight: () => 'ここではツールを使えないので、レールには触れません。赤いつまみは、あなたの手で動かしてください。',
};

let typing = 0;
root.querySelectorAll<HTMLButtonElement>('[data-ask]').forEach((button) =>
  button.addEventListener('click', () => {
    clearInterval(typing);
    question.textContent = button.textContent;
    panel.hidden = false;
    asked.textContent = String(Number(asked.textContent) + 1);
    const text = answers[button.dataset.ask!]();
    if (isCalm()) answer.textContent = text;
    else {
      let i = 0;
      answer.textContent = '';
      typing = window.setInterval(() => {
        answer.textContent = text.slice(0, ++i);
        if (i % 3 === 0) clack(0.08, 2600);
        if (i >= text.length) clearInterval(typing);
      }, 30);
    }
    // 本線の記録には残さない。部品箱に球が入るだけ
    find('btw');
  }),
);
need(root, '[data-close]').addEventListener('click', () => {
  clearInterval(typing);
  panel.hidden = true;
  need<HTMLButtonElement>(root, '[data-ask]').focus();
});
