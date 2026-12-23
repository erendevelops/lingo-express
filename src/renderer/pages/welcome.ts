// The first run: choose a line and a ride length, check what is already known, learn the rules, and say
// whether to start with Windows. Nothing here locks.
import type { Pack, RideStep, Snapshot } from '../../shared/types.ts';
import { app, plain } from '../bridge.ts';
import { lever, toggle } from '../controls.ts';
import { announce, button, courseText, h } from '../dom.ts';
import { calm, set, spring } from '../motion.ts';
import type { Scene } from '../scene.ts';
import { showSteps } from '../shell.ts';
import { snd } from '../sound.ts';
import { choiceTickets } from '../ticket.ts';
import { holes, stationAt } from './today.ts';

type Step = 'line' | 'length' | 'check' | 'rules' | 'start';
const LABELS: Record<Step, string> = { line: 'Line', length: 'Ride Length', check: 'What You Know', rules: 'Skips', start: 'Start' };

export interface WelcomeContext {
  scene: Scene;
  /** The colours and scenery of the line now chosen. */
  theme(s: Snapshot): void;
  finished(s: Snapshot): void;
}

export function showWelcome(first: Snapshot, context: WelcomeContext): void {
  const { scene } = context;
  let s = first;
  let minutes = first.settings.minutes;
  let startWithWindows = first.settings.startWithWindows;
  /** The line whose check is to count, and how far it got. */
  let checked: { line: string; knownStops: number } | undefined;

  const VIEW = 'The view from the train';
  const canvas = h('canvas', { role: 'img', 'aria-label': VIEW }) as HTMLCanvasElement;
  /** What the sign says, for those who cannot see it. Never how it is read: that is the question. */
  const signed = (text: string) => canvas.setAttribute('aria-label', `A station sign reading ${text}`);
  const hero = h('div', { class: 'hero' }, canvas);
  const page = () => document.querySelector<HTMLElement>('.page')!;

  const chosen = () => s.lines.find((line) => line.id === s.line.manifest.id)!;
  /** A line not ridden before can be placed. */
  const isNew = () => chosen().rides === 0 && s.line.words.length === 0;
  const steps = (): Step[] => (isNew() ? ['line', 'length', 'check', 'rules', 'start'] : ['line', 'length', 'rules', 'start']);
  const sidebar = (step: Step) => showSteps(s, steps().map((each) => LABELS[each]), steps().indexOf(step));
  const after = (step: Step) => steps()[steps().indexOf(step) + 1]!;
  const before = (step: Step) => steps()[steps().indexOf(step) - 1]!;

  const next = (step: Step, label = 'Continue') => button(label, { main: true, glyph: 'forward', onclick: () => go(after(step)) });
  const back = (step: Step) => button('Back', { onclick: () => go(before(step)) });
  const actions = (...buttons: HTMLElement[]) => h('div', { class: 'row' }, ...buttons);

  /** Puts a step on the page and gives focus to its first control. */
  function show(step: Step, title: string, text: string, body: HTMLElement[], focus?: string) {
    sidebar(step);
    const heading = h('h1', { tabindex: -1 }, title);
    const head = h('div', { class: 'head' }, h('div', {}, heading, h('p', {}, text)));
    canvas.setAttribute('aria-label', VIEW);
    const rest = body.map((el, i) => {
      set(el, { y: 30, o: 0 });
      setTimeout(() => spring(el, { y: 0, o: 1 }, 260, 25), calm.matches ? 0 : 40 + i * 45);
      return el;
    });
    page().classList.add('welcome');
    page().replaceChildren(head, hero, ...rest);
    page().scrollTop = 0;
    scene.show(canvas);
    ((focus ? page().querySelector<HTMLElement>(focus) : null) ?? heading).focus({ preventScroll: true });
    announce(`${title} ${text}`);
  }

  function go(step: Step) {
    scene.settle(0.36, 150);
    snd.clack(0.9);
    ({ line, length, check, rules, start })[step]();
  }

  function line() {
    let asked = 0;
    const cards = s.lines.map((each) => {
      const glyph = courseText('span', each.glyph, each.lang, { class: 'big' });
      glyph.style.setProperty('--own', each.colour);
      const name = h('span', {}, h('strong', {}, each.name), h('small', {}, `${each.stops} ${each.stops === 1 ? 'stop' : 'stops'} ready`), h('span', { class: 'on' }, 'Chosen'));
      const card = h('button', { type: 'button', class: 'tk course', role: 'radio', 'data-press': true }, glyph, name);
      card.style.setProperty('--paper', each.paper);
      card.style.setProperty('--hatch', each.hatch);
      card.onclick = () => void select(each.id);
      return card;
    });
    const mark = () =>
      cards.forEach((card, i) => {
        const on = s.lines[i]!.id === s.line.manifest.id;
        card.setAttribute('aria-checked', String(on));
        card.tabIndex = on ? 0 : -1;
      });
    async function select(id: string) {
      const turnNumber = ++asked;
      let snapshot: Snapshot;
      try {
        snapshot = await app.setLine(id);
      } catch (error) {
        return void console.warn(error);
      }
      if (turnNumber !== asked) return;
      s = snapshot;
      context.theme(s);
      mark();
      sidebar('line');
      scene.jolt(0.5);
    }
    const group = h('div', { class: 'courses', role: 'radiogroup', 'aria-label': 'Line' }, ...cards);
    group.onkeydown = (event) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const at = (cards.indexOf(document.activeElement as HTMLElement) + step + cards.length) % cards.length;
      cards[at]!.focus();
      void select(s.lines[at]!.id);
    };
    mark();
    show('line', 'Choose Your Line', 'Each language is its own line. You can change later, and each keeps its own progress.',
      [group, actions(next('line'))], '[role=radio][aria-checked=true]');
  }

  function length() {
    const control = lever(minutes, (value) => void (minutes = value));
    show('length', 'How Long Is a Ride?', 'Minutes of practice each day. The train always arrives on time, even mid-lesson.',
      [h('div', { class: 'levered' }, control), actions(back('length'), next('length'))], '[role=slider]');
  }

  function check() {
    if (checked?.line === s.line.manifest.id) return result(checked.knownStops);
    const skip = button('Start From the Beginning', {
      onclick: () => {
        checked = undefined;
        go(after('check'));
      },
    });
    const test = button('Check What I Know', { main: true, glyph: 'check', onclick: () => void begin() });
    show('check', 'Do you know some already?', `A short check finds your place on the ${s.line.manifest.lineName}. It stops at your first miss.`,
      [actions(test, skip, back('check'))], '.btn.main');
  }

  const stopped = (error: unknown) => show('check', 'The check stopped', plain(error), [actions(back('check'), next('check'))], '.btn.main');

  async function begin() {
    const lineId = s.line.manifest.id;
    try {
      const { step, pack } = await app.placementStart(lineId);
      if (step) question(lineId, pack, step);
      else done(lineId, 0);
    } catch (error) {
      stopped(error);
    }
  }

  function question(lineId: string, pack: Pack, step: RideStep) {
    let answered = false;
    const answer = async (value: string | null) => {
      if (answered) return;
      answered = true;
      for (const each of page().querySelectorAll('.tickets button, .row button')) each.setAttribute('aria-disabled', 'true');
      try {
        const reply = await app.placementAnswer(value);
        if (reply.step) question(lineId, pack, reply.step);
        else done(lineId, reply.knownStops);
      } catch (error) {
        stopped(error);
      }
    };
    const tickets = choiceTickets(step.options ?? [], (option) => void answer(option));
    const recognise = step.type === 'recognise';
    show('check', recognise ? 'Which station is this?' : 'What does this sign say?',
      recognise ? 'Pick the ticket with the matching sound.' : 'Pick the ticket with the matching meaning.',
      [
        h('div', { class: 'tickets' }, ...tickets),
        actions(button('I Don’t Know This', { onclick: () => void answer(null) }), button('Start From the Beginning', {
          onclick: () => {
            checked = undefined;
            go(after('check'));
          },
        })),
      ], '.choice');
    signed(pack.items[step.item]!.text);
    void scene.arriveAt({ text: pack.items[step.item]!.text });
  }

  function done(line: string, knownStops: number) {
    checked = { line, knownStops };
    result(knownStops);
  }

  function result(knownStops: number) {
    const { stops } = s.line;
    const at = Math.min(knownStops, stops.length - 1);
    const text = knownStops
      ? `You know ${knownStops} ${knownStops === 1 ? 'stop' : 'stops'} already. You’ll start at ${stops[at]!.name}.`
      : 'You’ll start at the beginning of the line.';
    show('check', 'Your Place Is Marked', text, [actions(back('check'), next('check'))], '.btn.main');
    signed(stops[at]!.name);
    scene.stopAt(stationAt(s.line, at));
  }

  function rules() {
    const rule = (title: string, text: string, end?: HTMLElement) =>
      h('li', {}, h('div', {}, h('strong', {}, title), h('p', {}, text)), end ?? null);
    const card = h('div', { class: 'tk rules' },
      h('ul', {},
        rule('Each morning', 'Your PC stays on this screen until your ride is done.'),
        rule('Two skips a week', 'Back every Monday. A skipped day isn’t made up later.', holes(2)),
        rule('The emergency exit', 'Ctrl+Alt+Del always works, even mid-ride. Ending the app from Task Manager ends it for that day.')),
      h('strong', { class: 'plainly' }, 'This is a commitment tool, not security. Ctrl+Alt+Del always works.'));
    show('rules', 'Skips and Emergencies', 'How a morning goes, in plain words.', [card, actions(back('rules'), next('rules'))], '.btn.main');
  }

  function start() {
    const row = h('div', { class: 'set' },
      h('div', {}, h('strong', {}, 'Start with Windows'), h('p', {}, 'Appears the first time you use your PC each day.')),
      toggle('Start with Windows', startWithWindows, (on) => void (startWithWindows = on)));
    const trouble = h('p', { class: 'trouble', role: 'alert' });
    const finish = button('Finish', {
      main: true,
      glyph: 'check',
      onclick: () => void (async () => {
        finish.setAttribute('aria-disabled', 'true');
        try {
          context.finished(await app.finishWelcome({ minutes, startWithWindows, place: checked?.line === s.line.manifest.id }));
        } catch (error) {
          trouble.textContent = plain(error);
          finish.removeAttribute('aria-disabled');
        }
      })(),
    });
    show('start', 'Before You Go', 'Your first morning ride is tomorrow. You can take one today whenever you like.',
      [row, actions(back('start'), finish), trouble], '[role=switch]');
  }

  scene.settle(0.36, 150);
  line();
}
