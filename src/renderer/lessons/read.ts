// A word on the sign, answered in the letter boxes under it. The real input lies over the boxes, so that
// typing, pasting and input methods work as anywhere else, and the boxes only show what it holds.
import { typedIndex } from '../../engine/answers.ts';
import { button, courseText, h } from '../dom.ts';
import { kick, set, spring } from '../motion.ts';
import { snd } from '../sound.ts';
import { t } from '../text/index.ts';
import type { Lesson } from './lesson.ts';
import { deal, part, phrase, reveal, wordSign } from './parts.ts';

const FEWEST_BOXES = 6;
const SPARE_BOXES = 2;
/** The boxes are still on screen while the verdict comes. */
const TURN_MS = 160;

export const read: Lesson = (step, pack, ui, answer) => {
  const item = pack.items[step.item]!;
  const { lang, language } = pack.manifest;
  const written = step.ask === 'text';
  const accepted = written ? [item.text] : [item.reading, ...(item.accept ?? [])];
  const boxes = Math.max(FEWEST_BOXES, Math.max(...accepted.map((each) => [...each].length)) + SPARE_BOXES);

  const words = t().read;
  wordSign(written ? h('div', { class: 'meant' }, item.meaning) : courseText('div', item.text, lang));
  ui.say(written ? words.howWritten(language) : words.howSounds, '');

  const label = written ? words.writtenBox(item.meaning, language) : words.soundBox(item.text);
  const input = h('input', {
    'aria-label': label, lang: written ? lang : 'en', maxlength: boxes,
    autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
  }) as HTMLInputElement;
  const cells = Array.from({ length: boxes }, () => h('i', { 'aria-hidden': true }));
  const row = h('span', { class: 'cells' }, ...cells, input);
  const slip = h('label', { class: 'write' }, row);
  slip.style.setProperty('--boxes', String(boxes));

  let sent = false;
  /** The boxes follow the input. */
  const draw = () => {
    const chars = [...input.value.normalize('NFC')];
    const active = !input.readOnly && document.activeElement === input;
    const from = [...input.value.slice(0, input.selectionStart ?? 0).normalize('NFC')].length;
    const to = [...input.value.slice(0, input.selectionEnd ?? 0).normalize('NFC')].length;
    cells.forEach((cell, i) => {
      const was = cell.textContent;
      const now = chars[i] ?? '';
      cell.textContent = now;
      cell.classList.toggle('full', !!now);
      cell.classList.toggle('at', active && from === to && i === Math.min(from, boxes - 1));
      cell.classList.toggle('picked', active && i >= from && i < to);
      if (!now || now === was) return;
      set(cell, { s: 1.5, r: ((i * 7 + chars.length * 3) % 16) - 8 });
      spring(cell, { s: 1, r: 0 }, 620, 24);
      snd.flap();
    });
  };

  const submit = () => {
    if (sent) return;
    const typed = input.value.trim();
    if (!typed) {
      kick(slip, 'x', 380, 700, 15);
      snd.tap();
      return input.focus();
    }
    sent = true;
    const value = input.value;
    input.readOnly = true;
    check.setAttribute('aria-disabled', 'true');
    draw();
    void answer(typed).then((verdict) => {
      const { correct, wrongAt } = verdict;
      // The focus leaves before the button does.
      check.style.visibility = 'hidden';
      row.classList.add(correct ? 'good' : 'bad');
      if (correct) cells.filter((cell) => cell.textContent).forEach((cell, i) => ui.later(() => kick(cell, 'y', -190, 460, 14), i * 80));
      else {
        // The place is counted in the answer as it was compared, which was trimmed.
        const at = wrongAt === undefined ? undefined : typedIndex(typed, written ? 'text' : 'reading', wrongAt);
        const lead = [...value.slice(0, value.length - value.trimStart().length)].length;
        if (at !== undefined) cells[at + lead]?.classList.add('wrong');
        kick(slip, 'x', 520, 420, 12);
      }
      const right = written ? courseText('span', item.text, lang) : item.reading;
      reveal(written ? (item.reading === item.text ? '' : item.reading) : item.meaning);
      ui.later(() => {
        // Only an accent away: that is said in place of the right spelling, which it names.
        const nearly = verdict.spelling?.kind === 'nearly' ? t().lesson.nearly(verdict.spelling.text) : undefined;
        const title = nearly ?? (correct ? phrase('“', right, '”') : phrase(...(written ? words.wrongWritten(right as Node) : [t().choice.wrongSound(item.reading)])));
        void ui.verdict(correct, title, correct ? '' : (verdict.reason ?? item.note ?? ''));
      }, TURN_MS);
    });
  };
  const check = button(words.check, { main: true, glyph: 'check', onclick: submit });
  input.onkeydown = (event) => {
    if (event.key !== 'Enter') return;
    // While an input method composes, Enter is its own.
    if (event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    submit();
  };
  input.oninput = input.onfocus = input.onblur = draw;
  input.addEventListener('selectionchange', draw);
  input.addEventListener('compositionend', draw);

  part('#face .rd').before(slip);
  deal(ui, check);
  input.focus({ preventScroll: true });
  draw();
  return {
    destroy() {
      input.removeEventListener('selectionchange', draw);
      input.removeEventListener('compositionend', draw);
      input.onkeydown = input.oninput = input.onfocus = input.onblur = null;
    },
  };
};
