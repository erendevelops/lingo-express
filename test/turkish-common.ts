// What the tests of the Turkish interface share. Nothing here depends on how a Turkish text is worded:
// the tables are asked for what they say.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readCoursePack } from '../src/engine/pack.ts';
import { en } from '../src/renderer/text/en.ts';
import { tr } from '../src/renderer/text/tr.ts';
import type { AppState } from '../src/shared/types.ts';
import type { Driver } from '../tools/drive.ts';
import type { Line } from './ride-common.ts';
import { assertSound, root, SIZES } from './ui-common.ts';

const read = (line: Line) => readCoursePack(join(root, 'packs', line), assert.fail);
export const courses = { japanese: await read('japanese'), spanish: await read('spanish'), english: await read('english') };
export const turkish = { japanese: courses.japanese.texts.tr!, spanish: courses.spanish.texts.tr!, english: courses.english.texts.tr! };

export const inTurkish = (state: AppState): AppState => ({ ...state, settings: { ...state.settings, ui: 'tr' } });

/** The fixed texts of a table. */
const fixed = (value: unknown): string[] =>
  typeof value === 'string' ? [value.trim()] : typeof value === 'function' ? [] : Object.values(value as object).flatMap(fixed);

/**
 * What the sentences of a table say around the values given to them, as far as it could be nothing else.
 * Each is tried with text and with numbers, so that both arms of a plural are met.
 */
function pieces(value: unknown): string[] {
  if (typeof value !== 'function') return typeof value === 'object' ? Object.values(value!).flatMap(pieces) : [];
  const sentence = value as (...given: unknown[]) => unknown;
  return ['\u0001', 0, 1, 2]
    // What a sentence takes may be a word, a list of words or a list of those, and not every trial fits it.
    .flatMap((given) => [given, [given], [[given]]].flatMap((each) => {
      try {
        return [sentence(...Array(sentence.length).fill(each))].flat();
      } catch {
        return [];
      }
    }))
    .flatMap((said) => String(said).split(/\u0001|undefined|\d+/))
    .map((piece) => piece.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, ''))
    .filter((piece) => piece.length >= 7);
}

const same = new Set(fixed(tr));
/** What would only be on screen if something were still said in English. */
const ENGLISH = fixed(en).filter((each) => !same.has(each));
const IN_SENTENCES = [...new Set(pieces(en))];
assert.ok(IN_SENTENCES.length > 40, IN_SENTENCES.join(' | '));

/** The page is in Turkish as far as its words tell: none of the English table's texts is read or shown. */
export async function assertTurkish(app: Driver) {
  assert.equal(await app.js('document.documentElement.lang'), 'tr');
  assert.deepEqual(await app.js(`(() => {
    const english = new Set(${JSON.stringify(ENGLISH)});
    const inSentences = ${JSON.stringify(IN_SENTENCES)};
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const found = [];
    // The sources and licences stay as written, and are marked as English.
    while (walk.nextNode()) if (!walk.currentNode.parentElement.closest('[lang=en], script')) found.push(walk.currentNode.textContent);
    for (const el of document.querySelectorAll('[aria-label], [placeholder], [aria-valuetext]')) {
      for (const name of ['aria-label', 'placeholder', 'aria-valuetext']) found.push(el.getAttribute(name) ?? '');
    }
    return found.map((each) => each.trim()).filter((each) => english.has(each) || inSentences.some((piece) => each.includes(piece)));
  })()`), []);
}

export async function resize(app: Driver, width: number, height: number) {
  await app.protocol('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await app.wait(`innerWidth === ${width}`);
  // The page places what it must at the next frame.
  await app.js('new Promise((done) => requestAnimationFrame(() => setTimeout(done, 700)))');
}

/** Turkish, and sound at every size. */
export async function assertScreen(app: Driver) {
  await assertTurkish(app);
  for (const [width, height] of SIZES) {
    await resize(app, width, height);
    await assertSound(app);
  }
}

export const all = (app: Driver, selector: string) =>
  app.js<string[]>(`[...document.querySelectorAll(${JSON.stringify(selector)})].map((each) => each.textContent)`);

/** The words on answer tickets that are set on more than one line. */
export const broken = (app: Driver) => app.js<string[]>(`[...document.querySelectorAll('.choice strong, .coupler strong')].flatMap((el) => {
  const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
  return [...node.textContent.matchAll(/[^\\s\\-/]+/g)].filter((word) => {
    const range = document.createRange();
    range.setStart(node, word.index);
    range.setEnd(node, word.index + word[0].length);
    return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size > 1;
  }).map((word) => word[0]);
})`);
