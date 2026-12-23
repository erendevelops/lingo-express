// A sign at the station, answered by ticket. `meaning` is the same question about a word.
import type { Pack, RideStep, Verdict } from '../../shared/types.ts';
import { courseText } from '../dom.ts';
import { kick, spring } from '../motion.ts';
import { choiceTickets, dropTicket, punch } from '../ticket.ts';
import type { Lesson, LessonUi } from './lesson.ts';
import { BACK_TOMORROW, capital, deal, phrase, pullIn, sentences } from './parts.ts';

/** Meanings longer than this are set smaller on their tickets. */
const LONG_OPTION = 14;
const HOP_MS = 420;

export const QUESTIONS = {
  reading: ['Which station is this?', 'Pick the ticket with the matching sound.'],
  meaning: ['What does this sign say?', 'Pick the ticket with the matching meaning.'],
} as const;

export function choice(field: 'reading' | 'meaning', step: RideStep, pack: Pack, ui: LessonUi, answer: (a: string) => Promise<Verdict>) {
  const item = pack.items[step.item]!;
  const { lang } = pack.manifest;
  pullIn(ui.win, ui.scene, pack, step.item);
  ui.say(QUESTIONS[field][0], QUESTIONS[field][1]);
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
      const start = correct ? (field === 'reading' ? 'Correct. This is ' : 'Correct. ') : 'Not this stop. ';
      const title = phrase(start, courseText('span', item.text, lang), field === 'reading' && correct ? `, “${item[field]}”.` : ` is “${item[field]}”.`);
      const known = field === 'reading' ? `${capital(item.meaning)}.` : `Reading: “${item.reading}”.`;
      void ui.verdict(correct, title, correct ? (item.note ?? known) : sentences(reason ?? item.note, BACK_TOMORROW));
    });
  });
  for (const ticket of tickets) if (ticket.textContent!.length > LONG_OPTION) ticket.classList.add('long');
  deal(ui, ...tickets);
  tickets[0]?.focus({ preventScroll: true });
  return { destroy() {} };
}

export const recognise: Lesson = (step, pack, ui, answer) => choice('reading', step, pack, ui, answer);
