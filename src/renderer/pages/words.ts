// Words: everything met on the line, how well it is remembered and when it comes back.
import type { Snapshot, WordRow } from '../../shared/types.ts';
import { announce, backOn, courseText, h, svg } from '../dom.ts';
import { calm, onFrame, set, spring } from '../motion.ts';
import type { Page, ShellContext } from '../shell.ts';
import { snd } from '../sound.ts';

const STRENGTHS = ['All', 'Fading', 'Holding', 'Strong'];
const COLUMNS = ['Word', 'Sounds like', 'Means', 'Memory', 'Comes back'];
/** How long the typing has to stop before the number found is said. */
const SAY_AFTER_MS = 600;
/** Rows come in one after another, up to this many; the rest come with the last of them. */
const STAGGERED = 12;

/** A station sign with nothing on it yet, beside its stretch of line. */
const blankSign = () => h('div', { class: 'blank', 'aria-hidden': true }, h('i', { class: 'board' }), h('i', { class: 'rail' }));

/** For searching: lower case, and without the accents of Latin letters. Marks of other scripts stay. */
const bare = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase();

/** Three signal lamps, always with a word beside them. */
function lamps(strength: number): HTMLElement {
  return h('span', { class: `sig s${strength}` }, h('i', { 'aria-hidden': true }, h('u')), STRENGTHS[strength]!);
}

function table(words: WordRow[], lang: string): HTMLElement[] {
  const cell = (...content: (string | HTMLElement)[]) => h('span', { role: 'cell' }, ...content);
  const head = h('div', { role: 'row', class: 'columns' }, ...COLUMNS.map((name) => h('span', { role: 'columnheader' }, name)));
  const rows = words.map((word) => h('div', { role: 'row', class: 'word' },
    cell(courseText('b', word.text, lang)), cell(word.reading), cell(word.meaning), cell(lamps(word.strength)), cell(backOn(word.comesBack))));
  return [head, ...rows];
}

export function wordsPage(s: Snapshot, context: ShellContext): Page {
  const { words, manifest } = s.line;
  const head = h('div', { class: 'head' },
    h('div', {}, h('h1', { tabindex: -1 }, 'Words'), h('p', {}, 'Everything you’ve met on this line, and when it comes back.')));
  if (words.length === 0) {
    const on = h('button', { type: 'button', class: 'textbtn', onclick: () => context.go('today') }, 'Go to Today');
    return { content: [head, h('div', { class: 'none' }, blankSign(), h('p', {}, 'Your words will appear here after your first ride.'), on)] };
  }

  let strength = 0;
  let due: ReturnType<typeof setTimeout> | undefined;
  const list = h('div', { class: 'words', role: 'table', 'aria-label': 'Words' });
  const none = h('div', { class: 'none' });
  const input = h('input', { id: 'q', type: 'text', 'aria-label': 'Find a word', placeholder: 'Find a word', autocomplete: 'off', spellcheck: 'false' }) as HTMLInputElement;

  /** Draws the words that pass the tab and the search, and says in a sentence how that came out. */
  const show = (): string => {
    const asked = input.value.trim();
    const query = bare(asked);
    const found = words.filter((word) => (!strength || word.strength === strength)
      && [word.text, word.reading, word.meaning].some((field) => bare(field).includes(query)));
    list.hidden = found.length === 0;
    none.hidden = found.length > 0;
    list.replaceChildren(...table(found, manifest.lang));
    if (found.length > 0) return found.length === 1 ? '1 word' : `${found.length} words`;
    const under = strength ? ` under ${STRENGTHS[strength]}` : '';
    const text = asked ? `No words match “${asked}”${under}.` : `No words are ${STRENGTHS[strength]!.toLowerCase()} right now.`;
    const back = h('button', { type: 'button', class: 'textbtn' }, asked ? 'Clear Search' : 'Show All Words');
    back.onclick = () => {
      if (asked) {
        input.value = '';
        announce(show());
        input.focus();
      } else tabs[0]!.click();
    };
    none.replaceChildren(blankSign(), h('p', {}, text), back);
    return text;
  };

  const slider = h('span', { class: 'slider', 'aria-hidden': true });
  const tabs = STRENGTHS.map((name, i) => {
    const tab = h('button', { type: 'button', 'aria-pressed': i === 0 }, name);
    tab.onclick = () => {
      const lost = none.contains(document.activeElement);
      strength = i;
      tabs.forEach((each) => each.setAttribute('aria-pressed', String(each === tab)));
      slide(tab);
      snd.tap();
      clearTimeout(due);
      announce(show());
      if (lost) tab.focus();
      list.querySelectorAll<HTMLElement>('.word').forEach((row, j) => {
        set(row, { x: 26, o: 0 });
        setTimeout(() => spring(row, { x: 0, o: 1 }, 320, 26), calm.matches ? 0 : Math.min(j, STAGGERED) * 28);
      });
    };
    return tab;
  });
  let watching: (() => void) | undefined;
  /**
   * The dark tab slides to the one chosen. The label turns light once it is mostly covered, and the tab
   * takes the dark for its own only when the slider has got there.
   */
  const slide = (tab: HTMLElement, first = false) => {
    slider.style.width = `${tab.offsetWidth}px`;
    if (first) {
      set(slider, { x: tab.offsetLeft });
      return tab.classList.add('near', 'there');
    }
    watching?.();
    for (const each of tabs) each.classList.remove('near', 'there');
    spring(slider, { x: tab.offsetLeft }, 330, 24);
    watching = onFrame(() => {
      const apart = Math.abs(slider.getBoundingClientRect().left - tab.getBoundingClientRect().left);
      tab.classList.toggle('near', apart < tab.offsetWidth / 3);
      if (apart > 3 && tab.isConnected) return;
      tab.classList.add('near', 'there');
      watching!();
    });
  };

  input.oninput = () => {
    const found = show();
    clearTimeout(due);
    due = setTimeout(() => {
      if (input.isConnected) announce(found);
    }, SAY_AFTER_MS);
  };

  const glass = svg(['M16.5 10a6.5 6.5 0 1 1-13 0a6.5 6.5 0 1 1 13 0', 'M15 15l6 6']);
  const tools = h('div', { class: 'tools' },
    h('div', { class: 'tabs', role: 'group', 'aria-label': 'Memory strength' }, slider, ...tabs),
    h('label', { class: 'find' }, glass as unknown as HTMLElement, input));
  return {
    content: [head, tools, h('div', {}, list, none)],
    mounted() {
      slide(tabs[0]!, true);
      show();
    },
  };
}
