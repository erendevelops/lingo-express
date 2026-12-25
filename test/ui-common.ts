// What the tests of the dashboard share: a learner, a started app and what every screen must hold to.
import { after, before, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { markKnown } from '../src/engine/reviews.ts';
import { newState } from '../src/engine/schedule.ts';
import type { AppState } from '../src/shared/types.ts';
import { launch, type Driver } from '../tools/drive.ts';

export const root = join(import.meta.dirname, '..');
/** A Wednesday morning. */
export const NOW = '2027-01-06T09:00:00';
export const TODAY = '2027-01-06';
export const SIZES: [number, number][] = [[760, 760], [1440, 860], [1920, 1080]];

// `npm test` has built already, and a second build would pull the app from under the other files.
if (!process.env.LINGO_EXPRESS_BUILT) before(() => void execFileSync(process.execPath, [join(root, 'build.mjs')], { cwd: root, stdio: 'inherit' }));

// These tests are about the program, so a new course in packs/ does not change what they see.
const courses = await mkdtemp(join(tmpdir(), 'fl-courses-'));
await Promise.all(['japanese', 'spanish', 'english'].map((name) => cp(join(root, 'packs', name), join(courses, name), { recursive: true })));
after(() => rm(courses, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

// State

/** Three stops done, rides on two days of this week. */
export function learner(change: Partial<AppState> = {}, line = 'japanese'): AppState {
  const at = new Date('2027-01-05T09:00:00');
  const known = line === 'japanese' ? ['あ', 'い', 'う', 'え', 'お', 'あお', 'いえ'] : [];
  return {
    ...newState(line),
    firstRunDone: true,
    days: { '2027-01-04': { status: 'done' }, '2027-01-05': { status: 'done' } },
    lines: { [line]: { cards: Object.fromEntries(known.map((id) => [id, markKnown(at)])), stop: 1, step: 0, rides: 8, placed: false } },
    ...change,
  };
}

export const withToday = (record: AppState['days'][string]) => ({ ...learner().days, [TODAY]: record });

export interface Start { data?: string; state?: AppState; size?: [number, number]; reducedMotion?: boolean; args?: string[]; env?: Record<string, string> }

export async function start(t: TestContext, o: Start = {}) {
  const data = o.data ?? (await mkdtemp(join(tmpdir(), 'fl-ui-')));
  if (o.state) await writeFile(join(data, 'state.json'), JSON.stringify(o.state));
  let app: Driver | undefined;
  t.after(async () => {
    await app?.close();
    if (!o.data) await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  app = await launch({ data, size: o.size, reducedMotion: o.reducedMotion, args: o.args, env: { LINGO_EXPRESS_NOW: NOW, LINGO_EXPRESS_PACKS: courses, ...o.env } });
  return { app, data };
}

export const log = (data: string) => readFile(join(data, 'main.log'), 'utf8').catch(() => '');

export async function logged(data: string, line: RegExp, ms = 10_000) {
  for (const end = Date.now() + ms; ; await sleep(100)) {
    if (line.test(await log(data))) return;
    if (Date.now() > end) assert.fail(`no ${line} in the log:\n${await log(data)}`);
  }
}

export const saved = async (data: string) => JSON.parse(await readFile(join(data, 'state.json'), 'utf8')) as AppState;

// The page

export const phase = (name: string) => `document.documentElement.dataset.phase === '${name}'`;
export const text = (app: Driver, selector: string) => app.js<string>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`);
export const focused = (app: Driver) => app.js<string>(`(document.activeElement === document.body ? 'BODY' : document.activeElement.textContent.trim())`);
export const labels = (app: Driver) => app.js<string[]>(`[...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim())`);

/** Presses Tab until the focused control reads like this. */
export async function tabTo(app: Driver, label: RegExp) {
  for (let presses = 0; presses < 30; presses++) {
    if (label.test(await focused(app))) return;
    await app.key('Tab');
  }
  assert.fail(`Tab does not reach ${label}`);
}

export async function choose(app: Driver, label: RegExp) {
  await tabTo(app, label);
  await app.key('Enter');
}

export const heading = (app: Driver, wanted: string) => app.wait(`document.querySelector('h1')?.textContent === ${JSON.stringify(wanted)}`);

/** Text under 4.5:1 against what is behind it. */
export const POOR_CONTRAST = `(() => {
  const parse = (css) => css.match(/[\\d.]+/g).map(Number);
  const light = ([r, g, b]) => [r, g, b].map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const behind = (el) => {
    for (; el; el = el.parentElement) {
      // What the scene's canvas paints behind an element, where the element says so.
      if (el.dataset.behind) return parse(el.dataset.behind);
      const colour = parse(getComputedStyle(el).backgroundColor);
      if ((colour[3] ?? 1) > 0.5) return colour;
    }
    return [237, 242, 238];
  };
  const poor = [];
  for (const el of document.querySelectorAll('body *')) {
    const words = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
    const style = getComputedStyle(el);
    if (!words || !el.getClientRects().length || style.visibility === 'hidden' || el.closest('.sr')) continue;
    const [a, b] = [light(parse(style.color)), light(behind(el))];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 4.5) poor.push(words + ' ' + ratio.toFixed(2));
  }
  return poor;
})()`;

/** Everything that reaches past the side of the window, or makes something scroll sideways. */
export const SIDEWAYS = `(() => {
  const wide = [...document.querySelectorAll('html, body, #dash, .side, .page, .board, .line, .head')]
    .filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className || el.tagName);
  const out = [...document.querySelectorAll('button, h1, h2, p, li, .tk, .hero, .notice')]
    .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > innerWidth + 1).map((el) => el.textContent.slice(0, 40));
  return [...wide, ...out];
})()`;

export async function assertSound(app: Driver) {
  assert.deepEqual(await app.js(SIDEWAYS), []);
  assert.deepEqual(await app.js(POOR_CONTRAST), []);
  assert.deepEqual(app.errors, []);
}
