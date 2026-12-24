// One word on the sign, answered by picking: how it sounds, what it means, or which word it is.
import type { Pack, RideStep, Verdict } from '../../shared/types.ts';
import { courseText, h } from '../dom.ts';
import { snd } from '../sound.ts';
import { choiceTickets, fitTickets } from '../ticket.ts';
import { t } from '../text/index.ts';
import type { Lesson, LessonUi } from './lesson.ts';
import { deal, phrase, resolvePicks, reveal, wordSign } from './parts.ts';

/** Answers longer than this are set smaller. */
const LONG_OPTION = 14;
/** The picked answer is on its way before the strip turns. */
const TURN_MS = 160;

type Field = 'reading' | 'meaning' | 'text';

function choice(field: Field, step: RideStep, pack: Pack, ui: LessonUi, answer: (a: string) => Promise<Verdict>) {
  const item = pack.items[step.item]!;
  const { lang } = pack.manifest;
  const words = t().choice;
  const reverse = field === 'text';
  wordSign(reverse ? h('div', { class: 'meant' }, item.meaning) : courseText('div', item.text, lang));
  ui.say(reverse ? words.whichOne[item.kind] : field === 'reading' ? words.howSounds : words.whatMeans, '');
  let picked = false;
  const picks = choiceTickets(step.options ?? [], (option, pick) => {
    if (picked) return;
    picked = true;
    for (const each of picks) each.setAttribute('aria-disabled', 'true');
    snd.punch();
    void answer(option).then((verdict) => {
      const { correct } = verdict;
      resolvePicks(picks, [pick], correct);
      if (field !== 'reading' && item.reading !== item.text) reveal(item.reading);
      ui.later(() => {
        const right = reverse ? courseText('span', item.text, lang) : item[field];
        const title = correct
          ? phrase(...(field === 'reading' ? ['“', right, '”'] : [right]))
          : phrase(...(reverse ? words.wrongWord(right as Node, item.meaning) : field === 'reading' ? [words.wrongSound(item.reading)] : [words.wrongMeaning(item.meaning)]));
        void ui.verdict(correct, title, correct ? '' : verdict.reason ?? item.note ?? '');
      }, TURN_MS);
    });
  }, reverse ? 'pick choice word' : 'pick choice');
  // One size for all the answers of a question.
  const long = picks.some((pick) => pick.querySelector('strong')!.textContent!.length > LONG_OPTION);
  for (const pick of picks) {
    pick.classList.toggle('long', long);
    if (reverse) pick.querySelector('strong')!.replaceChildren(courseText('span', pick.querySelector('strong')!.textContent!, lang));
  }
  deal(ui, ...picks);
  fitTickets();
  picks[0]?.focus({ preventScroll: true });
  return { destroy() {} };
}

export const recognise: Lesson = (step, pack, ui, answer) => choice('reading', step, pack, ui, answer);
export const meaning: Lesson = (step, pack, ui, answer) => choice('meaning', step, pack, ui, answer);
export const recall: Lesson = (step, pack, ui, answer) => choice('text', step, pack, ui, answer);
