// Split flaps on the sign, one for each tile of the answer, filled from the tiles under it.
import { courseText, h } from '../dom.ts';
import { calm, set, spring } from '../motion.ts';
import { snd } from '../sound.ts';
import { t } from '../text/index.ts';
import type { Lesson } from './lesson.ts';
import { deal, part, phrase, resolvePicks, reveal } from './parts.ts';

/** Time to see the last flap settle before the board is judged. */
const CHECK_AFTER_MS = 620;
const SHOW_RIGHT_AFTER_MS = 900;
const FLIPS = 3;
const FLAP_WIDTH = 150;
const FLAP_HEIGHT = 166;
/** How much of the window's height the flaps may take. */
const SHARE = 0.27;

/** One flap, which turns through a few other tiles before it shows its own. */
function flap(el: HTMLElement, others: string[], later: (fn: () => void, ms: number) => void) {
  const leaves = ['t', 'b', 't lt', 'b lb'].map((name) => h('span', { class: name, 'aria-hidden': true }));
  const [top, bottom, falling, landing] = leaves as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  el.append(...leaves);
  let shown = '';
  /** What the flap was last asked to show. */
  let wanted = '';
  let run = 0;
  const put = (leaf: HTMLElement, text: string) => {
    leaf.dataset.k = text;
    leaf.style.setProperty('--chars', String(Math.max(1, [...text].length)));
  };
  const once = (next: string, ms: number) => {
    for (const leaf of [falling, landing]) for (const each of leaf.getAnimations()) each.cancel();
    put(top, next);
    put(bottom, shown);
    put(falling, shown);
    put(landing, next);
    falling.animate([{ transform: 'rotateX(0)' }, { transform: 'rotateX(-90deg)' }], { duration: ms / 2, easing: 'ease-in', fill: 'forwards' });
    landing.animate([{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(0)' }], { duration: ms / 2, delay: ms / 2, easing: 'ease-out', fill: 'both' });
    shown = next;
    snd.flap();
  };
  return {
    /** Shows at once what it was turning to. */
    settle() {
      run++;
      for (const leaf of leaves) put(leaf, wanted);
      shown = wanted;
    },
    to(text: string) {
      const id = ++run;
      wanted = text;
      if (calm.matches) {
        for (const leaf of leaves) put(leaf, text);
        shown = text;
        return;
      }
      const turns = [...Array(FLIPS)].map(() => others[Math.floor(Math.random() * others.length)]!).concat(text);
      turns.forEach((each, i) => later(() => {
        if (id === run) once(each, i === FLIPS ? 170 : 90);
      }, i * 95));
    },
  };
}

export const build: Lesson = (step, pack, ui, answer) => {
  const item = pack.items[step.item]!;
  const { lang } = pack.manifest;
  const right = step.answer!;
  const words = t().build;
  ui.say(words.put(item.meaning), '');

  const buttons = right.map(() => h('button', { type: 'button', class: 'flap', lang }));
  const flaps = buttons.map((el) => flap(el, step.tiles!, ui.later));
  const row = h('div', { class: 'flaps' }, ...buttons);
  const board = h('div', { class: 'flapboard', role: 'group', 'aria-label': words.board }, row);
  ui.face.replaceChildren(board, h('div', { class: 'rd' }));

  /** The ticket on each flap. */
  const word: (HTMLElement | null)[] = right.map(() => null);
  let sent = false;
  let checking: ReturnType<typeof setTimeout> | undefined;

  const put = (i: number, ticket: HTMLElement | null) => {
    word[i] = ticket;
    const text = ticket?.dataset.k ?? '';
    flaps[i]!.to(text);
    buttons[i]!.setAttribute('aria-label', text ? words.space(i + 1, text) : words.emptySpace(i + 1));
  };
  const free = (ticket: HTMLElement) => {
    ticket.classList.remove('used');
    ticket.setAttribute('aria-pressed', 'false');
    spring(ticket, { y: 0, o: 1 }, 320, 18);
  };

  const check = () => {
    if (sent || word.includes(null)) return;
    sent = true;
    const placed = word.map((ticket) => ticket!.dataset.k!);
    for (const each of tickets) each.setAttribute('aria-disabled', 'true');
    void answer(placed).then((verdict) => {
      const { correct } = verdict;
      board.classList.add(correct ? 'ok' : 'no');
      if (correct) {
        buttons.forEach((el, i) => ui.later(() => {
          set(el, { y: -14 });
          spring(el, { y: 0 }, 420, 13);
        }, i * 90));
      } else {
        ui.later(() => {
          board.classList.remove('no');
          right.forEach((tile, i) => {
            flaps[i]!.to(tile);
            buttons[i]!.setAttribute('aria-label', words.space(i + 1, tile));
          });
        }, SHOW_RIGHT_AFTER_MS);
      }
      const spelled = courseText('span', right.join(''), lang);
      resolvePicks(tickets, [], correct);
      if (item.reading !== item.text) reveal(item.reading);
      void ui.verdict(correct, correct ? item.meaning : phrase(...t().choice.wrongWord(spelled, item.meaning)), verdict.reason ?? '');
    });
  };

  const tickets = step.tiles!.map((tile) => {
    const ticket = h('button', { type: 'button', class: 'pick kana', lang, 'data-press': true, 'data-k': tile, 'aria-pressed': false }, h('strong', {}, tile));
    ticket.onclick = () => {
      if (sent) return;
      clearTimeout(checking);
      const on = word.indexOf(ticket);
      if (on >= 0) {
        put(on, null);
        return free(ticket);
      }
      const i = word.indexOf(null);
      if (i < 0) return;
      put(i, ticket);
      ticket.classList.add('used');
      ticket.setAttribute('aria-pressed', 'true');
      snd.punch();
      spring(ticket, { y: 14, o: 0.35 }, 300, 24);
      if (word.includes(null)) return;
      checking = setTimeout(check, calm.matches ? 50 : CHECK_AFTER_MS);
    };
    return ticket;
  });
  buttons.forEach((el, i) => {
    el.setAttribute('aria-label', words.emptySpace(i + 1));
    el.onclick = () => {
      const ticket = word[i];
      if (sent || !ticket) return;
      clearTimeout(checking);
      free(ticket);
      put(i, null);
    };
  });

  // The flaps shrink until all of them are on the sign.
  const fit = new ResizeObserver(() => {
    const size = Math.min(FLAP_WIDTH, (ui.face.clientWidth - 48 - (right.length - 1) * 12) / right.length, (part('#win').clientHeight * SHARE * FLAP_WIDTH) / FLAP_HEIGHT);
    board.style.setProperty('--flap', `${Math.max(36, Math.floor(size))}px`);
  });
  fit.observe(part('#win'));

  deal(ui, ...tickets);
  tickets[0]?.focus({ preventScroll: true });
  return {
    destroy() {
      clearTimeout(checking);
      fit.disconnect();
      // The flaps leave with their sign after this, and must not be left on a letter it was only passing.
      for (const each of flaps) each.settle();
    },
  };
};
