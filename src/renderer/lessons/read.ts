// A word lit in the dark of a tunnel, answered in letter boxes. The real input lies over the boxes, so
// that typing, pasting and input methods work as anywhere else, and the boxes only show what it holds.
import { typedIndex } from '../../engine/answers.ts';
import { button, courseText, h } from '../dom.ts';
import { calm, kick, onFrame, set, spring } from '../motion.ts';
import { snd } from '../sound.ts';
import type { Lesson } from './lesson.ts';
import { BACK_TOMORROW, deal, phrase, said, saidRight, sentences } from './parts.ts';

const CRUISE = 900;
const LIT_AFTER_MS = 850;
/** How far the light of the word reaches beside it. */
const GLOW = 34;
const FEWEST_BOXES = 6;
const SPARE_BOXES = 2;

export const read: Lesson = (step, pack, ui, answer) => {
  const item = pack.items[step.item]!;
  const { lang, language } = pack.manifest;
  const written = step.ask === 'text';
  const accepted = written ? [item.text] : [item.reading, ...(item.accept ?? [])];
  const boxes = Math.max(FEWEST_BOXES, Math.max(...accepted.map((each) => [...each].length)) + SPARE_BOXES);

  ui.scene.cruise(CRUISE);
  ui.scene.tunnel(true);
  if (written) ui.say(`How is this written in ${language}?`, 'Accents are welcome. Press Check when you’re done.');
  else ui.say('How does this sound?', 'Type it in English letters.');

  const word = written ? h('span', {}, item.meaning) : courseText('span', item.text, lang);
  const dark = h('div', { class: written ? 'dark meant' : 'dark', 'data-behind': '11,16,15' }, word);
  dark.style.setProperty('--chars', String([...(written ? item.meaning : item.text)].length));
  ui.win.append(dark);
  set(dark, { o: 0, s: 0.94 });
  // Lit once the tunnel is behind all of it: a pale word cannot be read against the sky.
  let waited = 0;
  const light = onFrame((dt) => {
    waited += dt * 1000;
    if ((waited < LIT_AFTER_MS && !calm.matches) || !ui.scene.darkFrom(word.offsetLeft - GLOW)) return;
    light();
    spring(dark, { o: 1, s: 1 }, 90, 16);
  });

  const label = written ? `“${item.meaning}” in ${language}` : `How ${item.text} sounds, in English letters`;
  const input = h('input', {
    'aria-label': label, lang: written ? lang : 'en', maxlength: boxes,
    autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
  }) as HTMLInputElement;
  const cells = Array.from({ length: boxes }, () => h('i', { 'aria-hidden': true }));
  const row = h('span', { class: 'cells' }, ...cells, input);
  const slip = h('label', { class: 'tk write' }, h('small', {}, written ? language : 'Reading'), row);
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
      const reason = said(verdict);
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
      const shown = courseText('span', item.text, lang);
      const meant = written ? item.meaning : item.reading;
      let title;
      if (written) title = correct ? phrase(saidRight(), '“', shown, `”. It means “${meant}”.`) : phrase('Not quite. It’s “', shown, '”.');
      else title = correct ? phrase(saidRight(), `“${meant}”. It means ${item.meaning}.`) : phrase('Not quite. ', shown, ` is “${meant}”, ${item.meaning}.`);
      const text = correct ? sentences(reason, item.note) : sentences(`You typed “${typed}”.`, reason ?? item.note, BACK_TOMORROW);
      void ui.verdict(correct, title, text);
    });
  };
  const check = button('Check', { main: true, glyph: 'check', onclick: submit });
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

  deal(ui, slip, check);
  input.focus({ preventScroll: true });
  draw();
  return {
    destroy() {
      input.removeEventListener('selectionchange', draw);
      input.removeEventListener('compositionend', draw);
      light();
      input.onkeydown = input.oninput = input.onfocus = input.onblur = null;
      ui.scene.tunnel(false);
    },
  };
};
