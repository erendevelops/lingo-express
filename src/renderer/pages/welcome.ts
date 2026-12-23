// The first run: choose a line and a ride length, check what is already known, learn the rules, and say
// whether to start with Windows. Nothing here locks.
import type { Pack, RideStep, Snapshot } from '../../shared/types.ts';
import { app, plain } from '../bridge.ts';
import { languageChoice, lever, toggle } from '../controls.ts';
import { announce, button, courseText, h } from '../dom.ts';
import { calm, set, spring } from '../motion.ts';
import { question as questionFor } from '../lessons/recognise.ts';
import type { Scene } from '../scene.ts';
import { showSteps } from '../shell.ts';
import { snd } from '../sound.ts';
import { LANGUAGE_CHOICE, setUi, t } from '../text/index.ts';
import type { Ui } from '../../shared/types.ts';
import { choiceTickets, fitTickets } from '../ticket.ts';
import { holes, stationAt } from './today.ts';

type Step = 'line' | 'length' | 'check' | 'rules' | 'start';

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

  const canvas = h('canvas', { role: 'img' }) as HTMLCanvasElement;
  const signed = (text: string) => canvas.setAttribute('aria-label', t().lesson.sign(text));
  /** How many choices of line or language have been asked for. Only the last has a say. */
  let asked = 0;
  /** Draws the step on screen once more. */
  let again = () => {};
  /** While that is done, nothing flies in. */
  let still = false;
  const hero = h('div', { class: 'hero' }, canvas);
  const page = () => document.querySelector<HTMLElement>('.page')!;

  const chosen = () => s.lines.find((line) => line.id === s.line.manifest.id)!;
  /** A line not ridden before can be placed. */
  const isNew = () => chosen().rides === 0 && s.line.words.length === 0;
  const steps = (): Step[] => (isNew() ? ['line', 'length', 'check', 'rules', 'start'] : ['line', 'length', 'rules', 'start']);
  const sidebar = (step: Step) => showSteps(s, steps().map((each) => t().welcome.steps[each]), steps().indexOf(step));
  const after = (step: Step) => steps()[steps().indexOf(step) + 1]!;
  const before = (step: Step) => steps()[steps().indexOf(step) - 1]!;

  const next = (step: Step) => button(t().common.continue, { main: true, glyph: 'forward', onclick: () => go(after(step)) });
  const back = (step: Step) => button(t().common.back, { onclick: () => go(before(step)) });
  const actions = (...buttons: HTMLElement[]) => h('div', { class: 'row' }, ...buttons);

  /** Puts a step on the page and gives focus to its first control. */
  function show(step: Step, title: string, text: string, body: HTMLElement[], focus?: string) {
    sidebar(step);
    const heading = h('h1', { tabindex: -1 }, title);
    const head = h('div', { class: 'head' }, h('div', {}, heading, h('p', {}, text)));
    canvas.setAttribute('aria-label', t().welcome.view);
    const rest = body.map((el, i) => {
      if (still) return el;
      set(el, { y: 30, o: 0 });
      setTimeout(() => spring(el, { y: 0, o: 1 }, 260, 25), calm.matches ? 0 : 40 + i * 45);
      return el;
    });
    page().classList.add('welcome');
    page().dataset.step = step;
    page().replaceChildren(head, hero, ...rest);
    page().scrollTop = 0;
    scene.show(canvas);
    ((focus ? page().querySelector<HTMLElement>(focus) : null) ?? heading).focus({ preventScroll: true });
    announce(`${title} ${text}`);
  }

  /** Draws the step again, as after a change of language, with the focus on the same control. */
  function redraw() {
    const focusable = () => [...document.querySelectorAll<HTMLElement>('.page h1, .page button, .page [tabindex]')];
    const at = focusable().indexOf(document.activeElement as HTMLElement);
    still = true;
    again();
    still = false;
    if (at >= 0) focusable()[at]?.focus({ preventScroll: true });
  }

  function go(step: Step) {
    scene.settle(0.36, 150);
    snd.clack(0.9);
    ({ line, length, check, rules, start })[step]();
  }

  function line() {
    again = line;
    const words = t().welcome;
    const cards = s.lines.map((each) => {
      const glyph = courseText('span', each.glyph, each.lang, { class: 'big' });
      glyph.style.setProperty('--own', each.colour);
      const name = h('span', {}, h('strong', {}, each.name), h('small', {}, words.stopsReady(each.stops)), h('span', { class: 'on' }, words.chosen));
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
    /**
     * Takes in the answer to a choice. A change of language draws the step again, from the new snapshot,
     * so that nothing of the course stays in the old one. The step may have been left meanwhile.
     */
    async function take(choose: () => Promise<Snapshot>, chosenLine: boolean) {
      const turnNumber = ++asked;
      let snapshot: Snapshot;
      try {
        snapshot = await choose();
      } catch (error) {
        console.warn(error);
        return tongue.show(s.settings.ui);
      }
      if (turnNumber !== asked) return;
      s = snapshot;
      context.theme(s);
      const spoke = setUi(s.settings.ui);
      // The welcome may be over by now.
      if (!page().classList.contains('welcome')) return;
      // A step gone on to meanwhile was drawn from what held before this answer.
      if (spoke || !group.isConnected) return redraw();
      mark();
      sidebar('line');
      if (chosenLine) scene.jolt(0.5);
    }
    const select = (id: string) => take(() => app.setLine(id), true);
    const speak = (ui: Ui) => void take(() => app.setSettings({ ui }), false);
    const tongue = languageChoice(speak);
    const choice = h('div', { class: 'tongue' }, h('span', { 'aria-hidden': true }, LANGUAGE_CHOICE), tongue);
    const group = h('div', { class: 'courses', role: 'radiogroup', 'aria-label': words.lines }, ...cards);
    group.onkeydown = (event) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const at = (cards.indexOf(document.activeElement as HTMLElement) + step + cards.length) % cards.length;
      cards[at]!.focus();
      void select(s.lines[at]!.id);
    };
    mark();
    show('line', words.lineTitle, words.lineText, [choice, group, actions(next('line'))], '.course[aria-checked=true]');
  }

  function length() {
    again = length;
    const control = lever(minutes, (value) => void (minutes = value));
    show('length', t().welcome.lengthTitle, t().welcome.lengthText,
      [h('div', { class: 'levered' }, control), actions(back('length'), next('length'))], '[role=slider]');
  }

  function check() {
    if (checked?.line === s.line.manifest.id) return result(checked.knownStops);
    again = check;
    const words = t().welcome;
    const skip = button(words.fromStart, {
      onclick: () => {
        checked = undefined;
        go(after('check'));
      },
    });
    const test = button(words.checkNow, { main: true, glyph: 'check', onclick: () => void begin() });
    show('check', words.checkTitle, words.checkText(s.line.manifest.lineName),
      [actions(test, skip, back('check'))], '.btn.main');
  }

  function stopped(error: unknown) {
    again = () => stopped(error);
    show('check', t().welcome.checkStopped, plain(error), [actions(back('check'), next('check'))], '.btn.main');
  }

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
    again = () => question(lineId, pack, step);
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
    const [title, sentence] = questionFor(step.type === 'recognise' ? 'reading' : 'meaning');
    show('check', title, sentence,
      [
        h('div', { class: 'tickets' }, ...tickets),
        actions(button(t().welcome.dontKnow, { onclick: () => void answer(null) }), button(t().welcome.fromStart, {
          onclick: () => {
            checked = undefined;
            go(after('check'));
          },
        })),
      ], '.choice');
    fitTickets();
    signed(pack.items[step.item]!.text);
    void scene.arriveAt({ text: pack.items[step.item]!.text });
  }

  function done(line: string, knownStops: number) {
    checked = { line, knownStops };
    result(knownStops);
  }

  function result(knownStops: number) {
    again = () => result(knownStops);
    const { stops } = s.line;
    const at = Math.min(knownStops, stops.length - 1);
    const text = knownStops ? t().welcome.placeKnown(knownStops, stops[at]!.name) : t().welcome.placeStart;
    show('check', t().welcome.placeTitle, text, [actions(back('check'), next('check'))], '.btn.main');
    signed(stops[at]!.name);
    scene.stopAt(stationAt(s.line, at));
  }

  function rules() {
    again = rules;
    const rule = (title: string, text: string, end?: HTMLElement) =>
      h('li', {}, h('div', {}, h('strong', {}, title), h('p', {}, text)), end ?? null);
    const words = t().welcome;
    const card = h('div', { class: 'tk rules' },
      h('ul', {},
        rule(words.morning, words.morningText),
        rule(words.twoSkips, words.twoSkipsText, holes(2)),
        rule(words.exit, words.exitText)),
      h('strong', { class: 'plainly' }, words.plainly));
    show('rules', words.rulesTitle, words.rulesText, [card, actions(back('rules'), next('rules'))], '.btn.main');
  }

  function start() {
    again = start;
    const words = t().welcome;
    const row = h('div', { class: 'set' },
      h('div', {}, h('strong', {}, words.startWithWindows), h('p', {}, words.startWithWindowsDoes)),
      toggle(words.startWithWindows, startWithWindows, (on) => void (startWithWindows = on)));
    const trouble = h('p', { class: 'trouble', role: 'alert' });
    const finish = button(words.finish, {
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
    show('start', words.startTitle, words.startText,
      [row, actions(back('start'), finish), trouble], '[role=switch]');
  }

  scene.settle(0.36, 150);
  line();
}
