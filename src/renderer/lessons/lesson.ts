// The full ride: one screen after another, each a lesson from the step's type. Here is what every lesson
// has in common: what to show first, how an answer is sent, the verdict, and clearing up after each.
import type { Pack, RideStep, Snapshot, StepType, Verdict } from '../../shared/types.ts';
import { app, plain } from '../bridge.ts';
import { announce, button } from '../dom.ts';
import { CRUISE, enterRide } from '../pages/ride.ts';
import type { Scene } from '../scene.ts';
import { snd } from '../sound.ts';
import { capital, t } from '../text/index.ts';
import { build } from './build.ts';
import { meaning } from './meaning.ts';
import { order } from './order.ts';
import { message, newSign, part, sentences, spoken } from './parts.ts';
import { read } from './read.ts';
import { recognise } from './recognise.ts';
import { trace } from './trace.ts';

export interface LessonUi {
  scene: Scene;
  win: HTMLElement;
  tiles: HTMLElement;
  say(title: Node | string, text: string): void;
  verdict(ok: boolean, title: Node | string, text: string): Promise<void>;
  later(fn: () => void, ms: number): void;
}
export type Lesson = (step: RideStep, pack: Pack, ui: LessonUi, answer: (a: string | string[]) => Promise<Verdict>) => { destroy(): void };

const LESSONS: Record<StepType, Lesson> = { recognise, meaning, trace, build, read, order };

/** How long a new question or verdict takes no input, so that a double press counts once. */
const GUARD_MS = 250;
/** How long a right answer stays before the ride moves on by itself; longer when there is more to read. */
const RIGHT_MS = 2400;
const LONG_RIGHT_MS = 4500;
const LONG_TEXT = 60;
const SKIPPED_MS = 1000;

export interface RideHost { scene: Scene; riding(s: Snapshot): void; endRide(): void; refresh(s: Snapshot): void }
let host: RideHost;
let current: { stop(): void } | undefined;
let guard: ReturnType<typeof setTimeout> | undefined;

const screen = () => part('#ui').dataset;

function arm() {
  delete screen().ready;
  clearTimeout(guard);
  guard = setTimeout(() => void (screen().ready = ''), GUARD_MS);
}

function setState(state: 'intro' | 'asking' | 'judging' | 'right' | 'wrong' | 'skipped' | 'failed') {
  screen().state = state;
  if (state !== 'judging' && state !== 'skipped') arm();
}

export function initRide(h: RideHost): void {
  host = h;
  const inRide = (target: EventTarget | null) => !!(target as Element | null)?.closest?.('#ui');
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  // Capturing, so that these come before anything that would take the input as an answer.
  addEventListener('click', (event) => {
    if (inRide(event.target) && screen().ready === undefined) swallow(event);
  }, true);
  addEventListener('keydown', (event) => {
    if (part('#ui')?.hidden !== false || !/^(Enter| |[1-9])$/.test(event.key)) return;
    // The sidebar's buttons are not part of the screen, and take their keys at any time.
    if (!/^[1-9]$/.test(event.key) && event.target !== document.body && !inRide(event.target)) return;
    const typing = (event.target as Element).matches?.('input');
    if (typing && event.key !== 'Enter') return;
    // A held key is one press, and a new screen waits a moment for a new one.
    if (event.repeat || (screen().ready === undefined && !typing)) return swallow(event);
    // With the focus nowhere, Enter and Space still move on.
    if (event.target === document.body && !/^[1-9]$/.test(event.key)) document.getElementById('next')?.click();
  }, true);
  // A click beside the controls must not take the focus away from them.
  addEventListener('mousedown', (event) => {
    const el = event.target as Element;
    if (part('#ui')?.hidden === false && el.closest?.('#ui, .side') && !el.closest('button, input, label')) event.preventDefault();
  }, true);
}

/** Ends the screen at once, without an answer: the time is up, or the ride is gone. */
export function stopRide(): void {
  current?.stop();
  current = undefined;
}

/** Runs the ride that main has, from where it is, and answers with how things stand once it is over. */
export async function runRide(): Promise<Snapshot> {
  stopRide();
  let over = false;
  /** Clears up the screen on show. */
  let leave = () => {};
  let release = () => {};
  const stopped = new Promise<void>((resolve) => void (release = resolve));
  current = {
    stop() {
      over = true;
      leave();
      release();
      clearTimeout(guard);
      host.scene.hold(false);
    },
  };

  const from = document.querySelector<HTMLElement>('.page .hero')?.getBoundingClientRect();
  const start = await app.startRide();
  const first = await app.snapshot();
  if (over || first.phase !== 'riding') return first;
  host.riding(first);
  const { lang } = first.line.manifest;
  const { pack } = start;
  const ride = enterRide(first, start, { scene: host.scene, from, endRide: host.endRide });
  const win = part('#win');
  const tiles = part('#sill');

  /** Asks again for as long as the learner wants. Without a result, the ride is gone. */
  async function insist<T>(call: () => Promise<T>): Promise<T | undefined> {
    for (;;) {
      try {
        return await call();
      } catch (error) {
        const sentence = plain(error);
        const now = await app.snapshot().catch(() => undefined);
        if (over) return undefined;
        if (now && now.phase !== 'riding') return void host.refresh(now);
        await Promise.race([failure(t().lesson.rideStuck, sentence), stopped]);
        if (over) return undefined;
      }
    }
  }

  function failure(title: string, text: string): Promise<void> {
    return new Promise((resolve) => {
      const again = button(t().lesson.tryAgain, { main: true, glyph: 'forward', onclick: () => resolve() });
      again.id = 'next';
      message(title, text, { lang, button: again });
      setState('failed');
      announce(spoken());
      again.focus({ preventScroll: true });
    });
  }

  /** One screen: resolves when the learner is through with it, or never if the ride stops first. */
  function show(step: RideStep, item: string, introducing: boolean): Promise<void> {
    return new Promise((done) => {
      const timers = new Set<ReturnType<typeof setTimeout>>();
      let lesson: { destroy(): void } | undefined;
      let gone = false;
      leave = () => {
        if (gone) return;
        gone = true;
        for (const timer of timers) clearTimeout(timer);
        lesson?.destroy();
        // The sign of a new item goes with its screen: nothing of it may stand behind a question.
        if (introducing) win.replaceChildren();
        win.removeAttribute('role');
        win.removeAttribute('aria-label');
      };
      const finish = () => {
        if (gone) return;
        leave();
        done();
      };
      const later = (fn: () => void, ms: number) => {
        const timer = setTimeout(() => {
          timers.delete(timer);
          if (!gone) fn();
        }, ms);
        timers.add(timer);
      };
      const onward = (label = t().common.continue) => {
        const next = button(label, { main: true, glyph: 'forward', onclick: finish });
        next.id = 'next';
        return next;
      };

      const ui: LessonUi = {
        scene: host.scene,
        win,
        tiles,
        later,
        say(title, text) {
          message(title, text, { lang });
          announce(spoken());
        },
        verdict(ok, title, text) {
          if (gone) return Promise.resolve();
          if (ok) snd.good();
          else {
            snd.bad();
            host.scene.brake();
          }
          host.scene.jolt(ok ? -0.35 : 1.5);
          const next = onward();
          message(title, text, { lang, lamp: ok ? 'ok' : 'no', button: next });
          setState(ok ? 'right' : 'wrong');
          announce(spoken());
          next.focus({ preventScroll: true });
          if (ok) later(finish, text.length > LONG_TEXT ? LONG_RIGHT_MS : RIGHT_MS);
          return Promise.resolve();
        },
      };

      let sent = false;
      const answer = (given: string | string[]) =>
        new Promise<Verdict>((resolve) => {
          if (sent || gone) return;
          sent = true;
          setState('judging');
          const send = async () => {
            try {
              let verdict: Verdict;
              if (step.type === 'trace') {
                // For a trace the answer only says whether it was finished.
                const finished = given.length > 0;
                await app.traced(step.key, finished);
                verdict = { correct: finished };
              } else verdict = await app.answer(step.key, given);
              if (gone) return;
              if (step.type === 'trace' && !verdict.correct) {
                setState('skipped');
                later(finish, SKIPPED_MS);
              }
              resolve(verdict);
            } catch (error) {
              const sentence = plain(error);
              const now = await app.snapshot().catch(() => undefined);
              if (gone) return;
              if (now && now.phase !== 'riding') return host.refresh(now);
              await failure(t().lesson.answerStuck, sentence);
              if (gone) return;
              setState('judging');
              void send();
            }
          };
          void send();
        });

      Object.assign(screen(), { type: step.type, item, key: step.key });
      tiles.replaceChildren();
      win.replaceChildren();
      if (introducing) {
        const { kind, note } = pack.items[item]!;
        const words = t().lesson;
        host.scene.runOn(CRUISE);
        const shown = newSign(ui, pack, item);
        const text = sentences(words.sayAloud, note && capital(note));
        const next = onward(words.gotIt);
        message(words.newItem[kind], text, { lang, button: next });
        const ended = (each: string | Node) => (/[.?!]$/.test(typeof each === 'string' ? each : each.textContent!) ? ' ' : '. ');
        announce(...[words.newItem[kind], ...shown].flatMap((each) => [each, ended(each)]), text);
        setState('intro');
        next.focus({ preventScroll: true });
      } else {
        setState('asking');
        lesson = LESSONS[step.type](step, pack, ui, answer);
      }
      if (!part('#ui').contains(document.activeElement)) part('#msg h1').focus({ preventScroll: true });
    });
  }

  const groups: RideStep['group'][] = [];
  const steps: RideStep[] = [];
  let fresh = start.steps;
  let at = 0;
  for (;;) {
    for (const step of fresh) {
      if (step.group !== groups.at(-1)) groups.push(step.group);
      steps.push(step);
    }
    // The steps of one group are next to each other, so the sidebar can count the runs.
    let run = -1;
    for (let i = 0; i < steps.length; i++) {
      if (i === 0 || steps[i]!.group !== steps[i - 1]!.group) run++;
      if (i < at) continue;
      const step = steps[i]!;
      ride.at(groups.map((group) => t().lesson.groups[group]), run);
      for (const item of step.introduce) {
        await Promise.race([show(step, item, true), stopped]);
        if (over) return app.snapshot();
      }
      await Promise.race([show(step, step.item, false), stopped]);
      if (over) return app.snapshot();
    }
    at = steps.length;
    const more = await insist(() => app.more());
    if (over || !more) return app.snapshot();
    if (more.length === 0) break;
    fresh = more;
  }
  return (await insist(() => app.endRide())) ?? app.snapshot();
}
