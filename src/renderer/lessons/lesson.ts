// The full ride: one screen after another, each a lesson from the step's type. Here is what every lesson
// has in common: what to show first, how an answer is sent, the verdict, and clearing up after each.
import type { Pack, RideStep, Snapshot, StepType, Verdict } from '../../shared/types.ts';
import { app, plain } from '../bridge.ts';
import { announce, button } from '../dom.ts';
import { CRUISE, enterRide, GROW_MS } from '../pages/ride.ts';
import { calm, set, spring } from '../motion.ts';
import type { Scene } from '../scene.ts';
import { snd } from '../sound.ts';
import { t } from '../text/index.ts';
import { hearButton, hush, speak } from '../voice.ts';
import { build } from './build.ts';
import { listen } from './listen.ts';
import { order } from './order.ts';
import { bringIn, LEAVE_MS, message, moveOn, newSign, part, shake, spoken } from './parts.ts';
import { read } from './read.ts';
import { meaning, recall, recognise } from './recognise.ts';
import { trace } from './trace.ts';

export interface LessonUi {
  scene: Scene;
  /** The sign over its strip, for the lesson to fill. */
  face: HTMLElement;
  tiles: HTMLElement;
  say(title: Node | string, text: string): void;
  verdict(ok: boolean, title: Node | string, text: string): Promise<void>;
  later(fn: () => void, ms: number): void;
}
export type Lesson = (step: RideStep, pack: Pack, ui: LessonUi, answer: (a: string | string[]) => Promise<Verdict>) => { destroy(): void };

const LESSONS: Record<StepType, Lesson> = { recognise, meaning, recall, listen, trace, build, read, order };

/** How long a new question or verdict takes no input, so that a double press counts once. */
const GUARD_MS = 250;
/** How long a right answer stays before the ride moves on by itself; longer when there is more to read. */
const RIGHT_MS = 2400;
const LONG_RIGHT_MS = 4500;
const SKIPPED_MS = 1000;
/** A word is said once its sign stands, and after the chime of a verdict: never while it is still asked. */
const SAY_NEW_MS = 450;
const SAY_VERDICT_MS = 550;
/** The answers are gone before the button that moves on takes their place. */
const BUTTON_AFTER_MS = 320;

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

/** The sign is on its way out: whatever is pressed now was not meant for the next one. */
function disarm() {
  clearTimeout(guard);
  delete screen().ready;
}

function setState(state: 'intro' | 'asking' | 'judging' | 'right' | 'wrong' | 'skipped' | 'failed') {
  screen().state = state;
  if (state !== 'judging' && state !== 'skipped') arm();
}

export function initRide(h: RideHost): void {
  host = h;
  const inRide = (target: EventTarget | null) => !!(target as Element | null)?.closest?.('#win');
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
    // The buttons under the window are not part of the sign, and take their keys at any time.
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
    if (part('#ui')?.hidden === false && el.closest?.('#ui') && !el.closest('button, input, label')) event.preventDefault();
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
  /** The question just missed, and where it comes back. */
  const missed: NonNullable<Verdict['again']>[] = [];
  /** Clears up the screen on show. */
  let leave = () => {};
  let release = () => {};
  const stopped = new Promise<void>((resolve) => void (release = resolve));
  current = {
    stop() {
      over = true;
      hush();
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
  enterRide(first, start, { scene: host.scene, from, endRide: host.endRide });
  const face = part('#face');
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
      message(title, text, { lang });
      tiles.replaceChildren(again);
      set(tiles, { y: 0, o: 1 });
      if (!part('#win').classList.contains('quiet')) bringIn();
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
        part('.sign .hear')?.remove();
      };
      let leaving = false;
      const finish = () => {
        if (gone || leaving) return;
        leaving = true;
        disarm();
        moveOn(host.scene);
        later(() => {
          leave();
          host.scene.cruise(CRUISE);
          done();
        }, calm.matches ? 0 : LEAVE_MS);
      };
      const later = (fn: () => void, ms: number) => {
        const timer = setTimeout(() => {
          timers.delete(timer);
          if (!gone) fn();
        }, ms);
        timers.add(timer);
      };
      const aloud = (after: number) => {
        const { text: written, say = written } = pack.items[item]!;
        if (!say) return;
        const again = hearButton(say, lang);
        if (!again) return;
        part('.sign').append(again);
        // Enter still moves on after it.
        again.addEventListener('click', () => document.getElementById('next')?.focus({ preventScroll: true }));
        later(() => speak(say, lang), after);
      };
      const onward = (label = t().common.continue) => {
        const next = button(label, { main: true, glyph: 'forward', onclick: finish });
        next.id = 'next';
        return next;
      };

      const ui: LessonUi = {
        scene: host.scene,
        face,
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
          shake(ok);
          message(title, text, { lang, lamp: ok ? 'ok' : 'no' });
          announce(spoken());
          aloud(SAY_VERDICT_MS);
          later(() => {
            const next = onward();
            tiles.replaceChildren(next);
            set(next, { y: 20, o: 0 });
            spring(next, { y: 0, o: 1 });
            setState(ok ? 'right' : 'wrong');
            next.focus({ preventScroll: true });
            if (ok) later(finish, text ? LONG_RIGHT_MS : RIGHT_MS);
          }, calm.matches ? 0 : BUTTON_AFTER_MS);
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
              if (verdict.again) missed.push(verdict.again);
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
              tiles.replaceChildren();
              setState('judging');
              void send();
            }
          };
          void send();
        });

      Object.assign(screen(), { type: step.type, item, key: step.key });
      for (const each of [tiles, face, part('#msg')]) each.replaceChildren();
      part('#win').classList.toggle('misted', step.type === 'trace' && !introducing);
      bringIn();
      if (introducing) {
        const words = t().lesson;
        const shown = newSign(pack, item);
        const next = onward(words.gotIt);
        tiles.replaceChildren(next);
        announce(words.newItem[pack.items[item]!.kind], '. ', ...shown);
        aloud(SAY_NEW_MS);
        setState('intro');
        next.focus({ preventScroll: true });
      } else {
        setState('asking');
        lesson = LESSONS[step.type](step, pack, ui, answer);
      }
      if (!part('#ui').contains(document.activeElement)) part('#msg h1').focus({ preventScroll: true });
    });
  }

  if (from && !calm.matches) await Promise.race([new Promise((resolve) => setTimeout(resolve, GROW_MS)), stopped]);
  if (over) return app.snapshot();
  const steps: RideStep[] = [];
  let fresh = start.steps;
  let at = 0;
  for (;;) {
    steps.push(...fresh);
    for (; at < steps.length; at++) {
      const step = steps[at]!;
      for (const item of step.introduce) {
        await Promise.race([show(step, item, true), stopped]);
        if (over) return app.snapshot();
      }
      await Promise.race([show(step, step.item, false), stopped]);
      if (over) return app.snapshot();
      // A missed question comes back a few questions on, where main has put it too.
      for (const { step: again, after } of missed.splice(0)) steps.splice(at + 1 + after, 0, again);
    }
    const more = await insist(() => app.more());
    if (over || !more) return app.snapshot();
    if (more.length === 0) break;
    fresh = more;
  }
  return (await insist(() => app.endRide())) ?? app.snapshot();
}
