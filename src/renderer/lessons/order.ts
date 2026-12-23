// Coupling carriages: each word is one, and words that do not agree will not latch.
import { h } from '../dom.ts';
import { calm, kick, set, spring } from '../motion.ts';
import { snd } from '../sound.ts';
import { fitTickets, punch } from '../ticket.ts';
import { t } from '../text/index.ts';
import type { Lesson } from './lesson.ts';
import { deal, phrase, said, saidRight, sentences } from './parts.ts';

const PULL_UP = 1500;
const ROLL_MS = 330;
const CHECK_AFTER_MS = 850;
const PART_AFTER_MS = 1300;
const CAR = 156;
const GAP = 16;
const YARD_HEIGHT = 128;

export const order: Lesson = (step, pack, ui, answer) => {
  const item = pack.items[step.item]!;
  const { lang } = pack.manifest;
  const right = step.answer!;
  ui.scene.pullUp(PULL_UP);
  const words = t().order;
  ui.say(words.couple(item.meaning), step.hint ?? words.inOrder);

  const loco = h('div', { class: 'car loco', 'aria-hidden': true }, h('span', { class: 'body' }));
  const bays = right.map(() => h('div', { class: 'bay' }));
  const yard = h('div', { class: 'yard', role: 'group', 'aria-label': words.train }, loco, ...bays);
  const rails = h('div', { class: 'rails', 'aria-hidden': true });
  ui.win.append(rails, yard);

  // The whole train is scaled to the window.
  const natural = (right.length + 1) * CAR + right.length * GAP;
  yard.style.width = `${natural}px`;
  let scale = 1;
  const fit = new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = ui.win;
    scale = Math.min(innerWidth >= 1600 ? 1.35 : 1, (width - 24) / natural, (height * 0.87) / YARD_HEIGHT);
    yard.style.scale = String(scale);
  });
  fit.observe(ui.win);

  /** The ticket of each carriage, and the carriage. */
  const put: (HTMLElement | null)[] = right.map(() => null);
  const cars: (HTMLElement | null)[] = right.map(() => null);
  let sent = false;
  let checking: ReturnType<typeof setTimeout> | undefined;

  const roll = (i: number, word: string) => {
    const body = h('span', { class: 'body' }, h('span', {}, word));
    const car = h('button', { type: 'button', class: 'car', lang, 'aria-label': words.carriage(i + 1, word) }, body, h('span', { class: 'hook' }));
    bays[i]!.append(car);
    cars[i] = car;
    // A long word is set smaller, to stay inside its carriage.
    const label = body.firstElementChild as HTMLElement;
    const room = CAR - 20;
    if (label.offsetWidth > room) label.style.fontSize = `${(room / label.offsetWidth) * 100}%`;
    set(car, { x: (ui.win.clientWidth * 0.75) / scale });
    spring(car, { x: 0 }, 88, 17);
    ui.later(() => {
      if (!car.isConnected || car.inert) return;
      snd.punch();
      [loco, ...cars.slice(0, i)].forEach((each, j) => {
        if (each) ui.later(() => kick(each, 'x', -190, 520, 17), (i - j) * 32);
      });
    }, calm.matches ? 0 : ROLL_MS);
    return car;
  };
  const gone = (car: HTMLElement) => {
    car.inert = true;
    spring(car, { x: ui.win.clientWidth / scale }, 34, 11);
    ui.later(() => car.remove(), calm.matches ? 0 : 700);
  };
  const free = (ticket: HTMLElement) => {
    ticket.setAttribute('aria-pressed', 'false');
    spring(ticket, { y: 0, o: 1 }, 320, 18);
  };
  const uncouple = (i: number) => {
    const ticket = put[i];
    if (sent || !ticket) return;
    clearTimeout(checking);
    put[i] = null;
    gone(cars[i]!);
    cars[i] = null;
    free(ticket);
    ticket.focus({ preventScroll: true });
  };

  const check = () => {
    if (sent || put.includes(null)) return;
    sent = true;
    const placed = put.map((ticket) => ticket!.dataset.w!);
    for (const each of tickets) each.setAttribute('aria-disabled', 'true');
    for (const car of cars) car!.setAttribute('aria-disabled', 'true');
    void answer(placed).then((verdict) => {
      const { correct, wrongAt } = verdict;
      if (correct) {
        cars.forEach((car, i) => ui.later(() => {
          car!.classList.add('ok');
          kick(car!, 'y', -170, 480, 15);
        }, i * 110));
        put.forEach((ticket, i) => {
          spring(ticket!, { y: 0, o: 1 }, 320, 18);
          ui.later(() => punch(ticket!), 150 + i * 140);
        });
      } else {
        // From the first wrong one on, the carriages come apart, and the right ones roll in.
        const bad = wrongAt ?? 0;
        const loose = cars.slice(bad);
        loose.forEach((car, i) => {
          if (!car) return;
          car.classList.toggle('no', i === 0);
          spring(car, { x: 74 }, 60, 8);
        });
        ui.later(() => loose.forEach((car, i) => {
          if (car) gone(car);
          ui.later(() => {
            const next = roll(bad + i, right[bad + i]!);
            next.inert = true;
            next.dataset.right = '';
          }, calm.matches ? 0 : 520 + i * 260);
        }), PART_AFTER_MS);
      }
      const whole = h('span', { lang }, item.text);
      const title = correct ? phrase(saidRight(), ...words.right(whole)) : phrase(...words.wrong(whole));
      void ui.verdict(correct, title, correct ? (item.note ?? words.everyLink) : sentences(said(verdict), t().lesson.backTomorrow));
    });
  };

  const tickets = step.tiles!.map((word) => {
    const ticket = h('button', { type: 'button', class: 'tk coupler', lang, 'data-press': true, 'data-w': word, 'aria-pressed': false }, h('strong', {}, word));
    ticket.onclick = () => {
      if (sent) return;
      clearTimeout(checking);
      const on = put.indexOf(ticket);
      if (on >= 0) return uncouple(on);
      const i = put.indexOf(null);
      if (i < 0) return;
      put[i] = ticket;
      ticket.setAttribute('aria-pressed', 'true');
      spring(ticket, { y: 44, o: 0.6 }, 300, 24);
      roll(i, word).onclick = () => uncouple(i);
      if (put.includes(null)) return;
      checking = setTimeout(check, calm.matches ? 50 : CHECK_AFTER_MS);
    };
    return ticket;
  });

  deal(ui, ...tickets);
  fitTickets();
  tickets[0]?.focus({ preventScroll: true });
  return {
    destroy() {
      clearTimeout(checking);
      fit.disconnect();
    },
  };
};
