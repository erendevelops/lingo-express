// A sign at the station, answered by ticket. `meaning` is the same question about a word.
import type { Pack, RideStep, Verdict } from '../../shared/types.ts';
import { courseText } from '../dom.ts';
import { kick, spring } from '../motion.ts';
import { choiceTickets, dropTicket, fitTickets, punch } from '../ticket.ts';
import { capital, t } from '../text/index.ts';
import type { Lesson, LessonUi } from './lesson.ts';
import { deal, phrase, pullIn, sentences } from './parts.ts';

/** Meanings longer than this are set smaller on their tickets. */
const LONG_OPTION = 14;
const HOP_MS = 420;

/** The heading of a question of this kind, and what to do about it. */
export function question(field: 'reading' | 'meaning'): [string, string] {
  const words = t().choice;
  return field === 'reading' ? [words.whichStation, words.pickSound] : [words.signSays, words.pickMeaning];
}

export function choice(field: 'reading' | 'meaning', step: RideStep, pack: Pack, ui: LessonUi, answer: (a: string) => Promise<Verdict>) {
  const item = pack.items[step.item]!;
  const { lang } = pack.manifest;
  pullIn(ui.win, ui.scene, pack, step.item);
  ui.say(...question(field));
  let picked = false;
  const tickets = choiceTickets(step.options ?? [], (option, ticket) => {
    if (picked) return;
    picked = true;
    for (const each of tickets) each.setAttribute('aria-disabled', 'true');
    void answer(option).then(({ correct, reason }) => {
      ui.scene.revealReading();
      const right = tickets.find((each) => each.querySelector('strong')!.textContent === item[field]);
      for (const each of tickets) if (each !== ticket && each !== right) spring(each, { y: 10, o: 0.45 }, 200, 22);
      if (correct) punch(ticket);
      else {
        dropTicket(ticket, ui.later);
        if (right) ui.later(() => kick(right, 'y', -300, 300, 13), HOP_MS);
      }
      const words = t().choice;
      const said = !correct ? words.wrong : field === 'reading' ? words.rightSound : words.rightMeaning;
      const title = phrase(...said(courseText('span', item.text, lang), item[field]));
      const known = field === 'reading' ? words.meaningAlone(capital(item.meaning)) : t().common.reading(item.reading);
      void ui.verdict(correct, title, correct ? (item.note ?? known) : sentences(reason ?? item.note, t().lesson.backTomorrow));
    });
  });
  // One size for all the tickets of a question.
  const long = tickets.some((ticket) => ticket.textContent!.length > LONG_OPTION);
  for (const ticket of tickets) ticket.classList.toggle('long', long);
  deal(ui, ...tickets);
  fitTickets();
  tickets[0]?.focus({ preventScroll: true });
  return { destroy() {} };
}

export const recognise: Lesson = (step, pack, ui, answer) => choice('reading', step, pack, ui, answer);
