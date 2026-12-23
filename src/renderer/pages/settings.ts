// Settings, and where each course came from. It stays shut while the PC is locked.
import type { Credit } from '../../../tools/credits.ts';
import type { Settings, Snapshot } from '../../shared/types.ts';
import { app, notKept } from '../bridge.ts';
import { lever, toggle, type Control } from '../controls.ts';
import { announce, h } from '../dom.ts';
import type { Page, ShellContext } from '../shell.ts';
import { setMuted, snd } from '../sound.ts';

/** Put in by the build. */
declare const PACK_CREDITS: Credit[];

/** A line of Markdown as plain text. An address is shown, and is never something to open. */
const plainText = (line: string) => line
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
  .replace(/<(https?:[^>]+)>/g, '$1')
  .replace(/`/g, '');

/** A pack's list of sources: its headings, paragraphs, points and quoted notices. */
function sources(markdown: string): HTMLElement[] {
  // The fences of a quoted notice come in pairs, so every second part is one.
  return markdown.split(/^```.*$/m).flatMap((part, i) => {
    if (i % 2) return [h('p', { class: 'quoted' }, part.trim())];
    return part.split(/\n{2,}/).map((block) => block.trim()).filter((block) => block !== '' && !block.startsWith('# ')).map((block) => {
      if (block.startsWith('#')) return h('h4', {}, plainText(block.replace(/^#+\s*/, '')));
      // Lines are joined, but each point keeps its own.
      return h('p', {}, plainText(block.replace(/\n(?!\s*[*-] )/g, ' ')));
    });
  });
}

function credit({ name, license, sources: from, text }: Credit): HTMLElement {
  const sheets = [
    { label: 'Sources', content: from === null ? [h('p', {}, 'This course pack came without a list of sources.')] : sources(from) },
    { label: 'Licence', content: [h('p', { class: text === null ? undefined : 'quoted' }, text ?? 'This course pack came without a licence text.')] },
  ].map(({ label, content }) => {
    const paper = h('div', { class: 'paper', role: 'region', 'aria-label': `${label}, ${name}`, tabindex: 0 }, ...content);
    paper.hidden = true;
    const button = h('button', { type: 'button', class: 'textbtn', 'aria-expanded': false }, label);
    return { button, paper };
  });
  for (const sheet of sheets) {
    sheet.button.onclick = () => {
      const open = sheet.paper.hidden;
      for (const each of sheets) {
        each.paper.hidden = !(open && each === sheet);
        each.button.setAttribute('aria-expanded', String(!each.paper.hidden));
      }
      snd.tap();
      if (open) sheet.paper.scrollIntoView({ block: 'nearest' });
    };
  }
  const title = h('div', {}, h('h3', {}, name), h('p', {}, license));
  const asks = h('div', { class: 'asks' }, ...sheets.map((sheet) => sheet.button));
  return h('div', { class: 'credit' }, h('div', { class: 'named' }, title, asks), ...sheets.map((sheet) => sheet.paper));
}

/** One setting: its name, what it does, and the control. */
function row(name: string, does: string, control: HTMLElement, trouble?: HTMLElement): HTMLElement {
  return h('div', { class: 'opt' }, h('div', {}, h('strong', {}, name), h('p', {}, does), trouble ?? null), control);
}

export function settingsPage(s: Snapshot, context: ShellContext): Page {
  /** A row whose control saves what it is set to, and goes back to what is saved when that fails. */
  const saving = <K extends keyof Settings>(
    key: K, name: string, does: string, make: (value: Settings[K], change: (value: Settings[K]) => void) => Control<Settings[K]>,
  ) => {
    const trouble = h('p', { class: 'trouble' });
    /** How many changes this control has asked for. Only the last has a say in what it shows. */
    let asked = 0;
    const change = async (value: Settings[K]) => {
      const turn = ++asked;
      if (key === 'sounds') setMuted(!value);
      let now: Snapshot;
      let why: string | undefined;
      try {
        now = await app.setSettings({ [key]: value });
      } catch (error) {
        why = notKept(error);
        now = await app.snapshot();
      }
      context.keep(now);
      // The page was left meanwhile: what is there now was drawn from before the answer.
      if (!control.isConnected) context.redraw();
      if (!why) {
        // Saving works again, so nothing said about it before still holds.
        for (const each of document.querySelectorAll('.opt .trouble')) each.textContent = '';
        return;
      }
      if (turn !== asked) return;
      control.show(now.settings[key]);
      // A lock takes Settings away, and then the page that is there says why.
      const place = document.querySelector(`.opt[data-key="${key}"] .trouble`) ?? (now.locked ? document.querySelector('.head p') : null);
      if (place) place.textContent = why;
      announce(why);
    };
    const control = make(s.settings[key], (value) => void change(value));
    const made = row(name, does, control, trouble);
    made.dataset.key = key;
    return made;
  };

  const { skipsLeft } = s;
  const head = h('div', { class: 'head' }, h('div', {}, h('h1', { tabindex: -1 }, 'Settings'), h('p', {}, 'These are closed while your PC is locked.')));
  const options = h('div', { class: 'options' },
    saving('minutes', 'Ride length', 'The train always arrives on time, even mid-lesson.',
      (value, change) => lever(value, () => {}, change)),
    saving('startWithWindows', 'Start with Windows',
      'Starts ForceLanguage when you sign in to Windows, so that the daily lock comes by itself. Off, it comes only while the app is already running.',
      (value, change) => toggle('Start with Windows', value, change)),
    saving('sounds', 'Sounds', 'Chimes, punches and the rails.', (value, change) => toggle('Sounds', value, change)),
    row('Skips', 'Two full skips a week, back every Monday.', h('span', { class: 'value' }, `${skipsLeft} left this week`)),
  );
  const credits = h('section', { class: 'credits' }, h('h2', {}, 'Sources and Licences'), ...PACK_CREDITS.map(credit));
  return { content: [head, options, credits] };
}
