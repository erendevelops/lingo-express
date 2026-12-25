// A word that is only heard: pick which one it was. Without a voice, or with the sounds off, its meaning is asked instead.
import { courseText, h } from '../dom.ts';
import { snd } from '../sound.ts';
import { choiceTickets, fitTickets } from '../ticket.ts';
import { t } from '../text/index.ts';
import { audible, hearButton, speak } from '../voice.ts';
import type { Lesson } from './lesson.ts';
import { deal, part, phrase, resolvePicks, reveal, wordSign } from './parts.ts';
import { recall } from './recognise.ts';

/** The sign stands before it speaks. */
const SAY_MS = 600;
const TURN_MS = 160;
const LONG_OPTION = 14;

export const listen: Lesson = (step, pack, ui, answer) => {
  const item = pack.items[step.item]!;
  const { lang } = pack.manifest;
  const { text, say = text } = item;
  if (!audible(lang)) return recall(step, pack, ui, answer);
  const words = t().choice;
  const again = hearButton(say, lang)!;
  const heard = h('div', { class: 'heard' }, again);
  /** Starts the rings over. */
  const ring = () => {
    heard.classList.remove('saying');
    void heard.offsetWidth;
    heard.classList.add('saying');
  };
  again.addEventListener('click', ring);
  part('#face').replaceChildren(heard);
  ui.say(words.whatHeard, '');
  ui.later(() => {
    speak(say, lang);
    ring();
  }, SAY_MS);

  let picked = false;
  const picks = choiceTickets(step.options ?? [], (option, pick) => {
    if (picked) return;
    picked = true;
    for (const each of picks) each.setAttribute('aria-disabled', 'true');
    snd.punch();
    void answer(option).then((verdict) => {
      resolvePicks(picks, [pick], verdict.correct);
      wordSign(courseText('div', text, lang));
      if (item.reading !== text) reveal(item.reading);
      ui.later(() => {
        const title = verdict.correct ? item.meaning : phrase(...words.youHeard(courseText('span', text, lang)));
        void ui.verdict(verdict.correct, title, verdict.correct ? '' : item.meaning);
      }, TURN_MS);
    });
  }, 'pick choice word');
  const long = picks.some((pick) => pick.querySelector('strong')!.textContent!.length > LONG_OPTION);
  for (const pick of picks) {
    pick.classList.toggle('long', long);
    const strong = pick.querySelector('strong')!;
    strong.replaceChildren(courseText('span', strong.textContent!, lang));
  }
  deal(ui, ...picks);
  fitTickets();
  picks[0]?.focus({ preventScroll: true });
  return { destroy() {} };
};
