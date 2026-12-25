// What the tests of a ride share: where it starts, what is on screen and how to answer it.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { allStops, readPack } from '../src/engine/pack.ts';
import { markKnown } from '../src/engine/reviews.ts';
import type { AppState, Pack, Step } from '../src/shared/types.ts';
import type { Driver } from '../tools/drive.ts';
import { choose, learner, phase, root, saved, start, text, type Start } from './ui-common.ts';

export const packs = { japanese: await readPack(join(root, 'packs', 'japanese')), spanish: await readPack(join(root, 'packs', 'spanish')), english: await readPack(join(root, 'packs', 'english')) };
export type Line = keyof typeof packs;
export const stopIndex = (line: Line, id: string) => allStops(packs[line]).findIndex((stop) => stop.id === id);
export const stepAt = (line: Line, id: string, type: Step['type']) => allStops(packs[line])[stopIndex(line, id)]!.steps.findIndex((step) => step.type === type);

/** A learner at this step of a stop, who has met what came before it (and, unless `fresh`, the stop's own items). */
export function at(line: Line, stopId: string, step: number, o: { fresh?: boolean; change?: Partial<AppState> } = {}): AppState {
  const stop = stopIndex(line, stopId);
  const known = allStops(packs[line]).slice(0, o.fresh ? stop : stop + 1).flatMap((each) => each.items);
  const askable = new Set(allStops(packs[line]).flatMap((each) => each.steps.map((s) => s.item)));
  const cards = Object.fromEntries(known.filter((id) => askable.has(id)).map((id) => [id, markKnown(new Date('2027-01-05T09:00:00'))]));
  return learner({ lines: { [line]: { cards, stop, step, rides: 3, placed: false } }, ...o.change }, line);
}

export const UI = `document.getElementById('ui')`;
export interface Screen { type: string; state: string; item: string; key: string }
export const screen = (app: Driver) => app.js<Screen>(`({ ...${UI}.dataset })`);
/** A new screen takes no input for a moment, so that a double press cannot answer it. */
export const ready = (app: Driver, state = 'asking', more = 'true', ms = 15_000) =>
  app.wait(`${UI}.dataset.ready !== undefined && ${UI}.dataset.state === '${state}' && (${more})`, ms);
export const after = (app: Driver, key: string) => app.wait(`${UI}.dataset.key !== ${JSON.stringify(key)} && ${UI}.dataset.ready !== undefined`, 15_000);

/** True in the page while the new word on screen is this one. */
export const introducing = (item: string) => `document.querySelector('#face .big')?.textContent === ${JSON.stringify(item)}`;
/** What is on the sign of a new word: the word, how it is read and the strip. Blank where there is nothing to say. */
export const plate = (app: Driver) => app.js<string[]>(`['#face .big', '#face .rd', '#msg h1'].map((each) => document.querySelector(each)?.textContent ?? '')`);

export async function depart(app: Driver) {
  await app.wait(phase('due'));
  await choose(app, /^Depart$/);
  await app.wait(`${UI}.dataset.ready !== undefined`, 10_000);
}

export async function ride(t: TestContext, o: Start) {
  const started = await start(t, o);
  await depart(started.app);
  return started;
}

export const step = (line: Line, s: Screen): Step => {
  // A question that came back has the key of the one it repeats at its end.
  const [id, place] = s.key.split(':').slice(-2);
  return allStops(packs[line])[stopIndex(line, id!)]!.steps[Number(place)]!;
};

/** Clicks the button among these that reads so, the first not yet used. */
export async function press(app: Driver, selector: string, label: string) {
  await app.js(`(() => {
    document.querySelectorAll('[data-test]').forEach((el) => el.removeAttribute('data-test'));
    [...document.querySelectorAll(${JSON.stringify(selector)})].find((el) => el.textContent.replace(/^[1-9]/, '') === ${JSON.stringify(label)} && el.getAttribute('aria-pressed') !== 'true').dataset.test = '';
  })()`);
  await app.click('[data-test]');
}

/** Screen points of each stroke of a character on the glass, as it is drawn there. */
export async function strokePoints(app: Driver, pack: Pack, item: string): Promise<[number, number][][]> {
  // The glass comes in with its sign, and is drawn on once it stands still.
  await app.wait(`Math.abs(new DOMMatrix(getComputedStyle(document.querySelector('.stage')).transform).e) < 0.5`);
  await sleep(300);
  return app.js(`(() => {
    const box = document.getElementById('pad').getBoundingClientRect();
    const size = Math.min(box.height * 0.92, box.width * 0.8);
    const x0 = box.x + (box.width - size) / 2, y0 = box.y + (box.height - size) / 2;
    return ${JSON.stringify(pack.strokes[pack.items[item]!.text])}.map((d) => {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      const length = path.getTotalLength();
      return Array.from({ length: 24 }, (_, i) => { const p = path.getPointAtLength((length * i) / 23); return [x0 + (p.x * size) / 109, y0 + (p.y * size) / 109]; });
    });
  })()`);
}

export const hint = (app: Driver) => text(app, '#msg p');

/** Draws each stroke of the character with the pointer, waiting for the glass to ask for it. */
export async function write(app: Driver, pack: Pack, item: string) {
  const strokes = await strokePoints(app, pack, item);
  for (const [n, points] of strokes.entries()) {
    await app.wait(`document.querySelector('#msg p')?.textContent.startsWith('Stroke ${n + 1} of ${strokes.length}.')`, 15_000);
    await app.drag(points);
  }
}

export async function type(app: Driver, answer: string) {
  await app.js(`document.querySelector('.cells input').focus()`);
  await app.type(answer);
}

/** Answers the question on screen, rightly or wrongly. `pack` is the course in the language on screen. */
export async function answer(app: Driver, line: Line, right = true, pack: Pack = packs[line]) {
  const s = await screen(app);
  const item = pack.items[s.item]!;
  if (s.type === 'recognise' || s.type === 'meaning' || s.type === 'recall' || s.type === 'listen') {
    const good = s.type === 'recognise' ? item.reading : s.type === 'recall' || s.type === 'listen' ? item.text : item.meaning;
    const options = await app.js<string[]>(`[...document.querySelectorAll('.choice strong')].map((each) => each.textContent)`);
    await app.click(`.choice[data-key="${1 + options.findIndex((each) => (each === good) === right)}"]`);
  } else if (s.type === 'trace') {
    await write(app, pack, s.item);
  } else if (s.type === 'build') {
    const tiles = step(line, s).answer!;
    for (const tile of right ? tiles : [...tiles].reverse()) await press(app, '.pick.kana', tile);
  } else if (s.type === 'order') {
    const tiles = step(line, s).answer!;
    for (const tile of right ? tiles : [...tiles].reverse()) await press(app, '.pick.coupler', tile);
  } else {
    const good = step(line, s).ask === 'text' ? item.text : item.reading;
    await type(app, right ? good : 'zzz');
    await app.key('Enter');
  }
}

/** Goes through the screens until `done`, answering everything rightly. Says what it saw. */
export async function rideOn(app: Driver, line: Line, done: () => Promise<boolean>) {
  const seen: Screen[] = [];
  const end = Date.now() + 150_000;
  while (!(await done())) {
    assert.ok(Date.now() < end, `still riding: ${JSON.stringify(await screen(app))} ${await text(app, '#msg')} ${app.errors.join()}`);
    const s = await screen(app);
    if (await app.js(`!(${UI}.dataset.ready !== undefined && ['intro', 'asking'].includes(${UI}.dataset.state))`)) {
      await sleep(100);
      continue;
    }
    seen.push(s);
    if (s.state === 'intro') {
      const shown = await text(app, '#face .big');
      await app.key('Enter');
      await app.wait(`${UI}.dataset.state !== 'intro' || document.querySelector('#face .big')?.textContent !== ${JSON.stringify(shown)}`);
      continue;
    }
    await answer(app, line);
    if (s.type !== 'trace') await ready(app, 'right');
    else await app.wait(`${UI}.dataset.state === 'right' && ${UI}.dataset.ready !== undefined`, 15_000);
    // Enter moves on sooner than waiting does.
    await app.key('Enter');
    await app.wait(`${UI}.dataset.key !== ${JSON.stringify(s.key)} || document.documentElement.dataset.phase !== 'riding'`);
  }
  return seen;
}

export const progress = async (data: string, line: Line = 'japanese') => (await saved(data)).lines[line]!;
