import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { en } from '../src/renderer/text/en.ts';
import { clockLocale } from '../src/renderer/text/index.ts';
import { tr } from '../src/renderer/text/tr.ts';

/** Every entry of a table, as its place and what kind of thing is there. */
function shape(value: unknown, at = ''): string[] {
  if (typeof value === 'string') return [`${at} text`];
  if (typeof value === 'function') return [`${at} a sentence of ${value.length}`];
  return Object.entries(value as object).flatMap(([key, each]) => shape(each, `${at}.${key}`));
}

test('both tables have the same entries, each taking the same values', () => {
  assert.deepEqual(shape(tr).sort(), shape(en).sort());
});

test('no entry of either table is empty', () => {
  const empty = (value: unknown, at = ''): string[] => {
    // Every sentence takes numbers, words or lists of them. A number does for the first two, a list of one for the rest.
    if (typeof value === 'function') {
      const sentence = (given: unknown) => (value as (...given: unknown[]) => unknown)(...Array(value.length).fill(given));
      try {
        return empty(sentence(5), at);
      } catch {
        return empty(sentence([5]), at);
      }
    }
    if (typeof value === 'string') return value.trim() ? [] : [at];
    return Object.entries(value as object).flatMap(([key, each]) => empty(each, `${at}.${key}`));
  };
  for (const table of [en, tr]) assert.deepEqual(empty({ ...table, map: { ...table.map, didAbout: 'x', nextAbout: 'x' } }), []);
});

test('nothing in the Turkish table is still to be written', async () => {
  assert.doesNotMatch(await readFile(join(import.meta.dirname, '..', 'src', 'renderer', 'text', 'tr.ts'), 'utf8'), /TODO /);
});

test('clock times in English take the form of an English system, and a British one otherwise', (t) => {
  const own = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
  t.after(() => Object.defineProperty(globalThis, 'navigator', own));
  const on = (language: string) => {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { language } });
    return clockLocale();
  };
  assert.deepEqual(['en-US', 'en', 'tr-TR', 'de-DE'].map(on), ['en-US', 'en', 'en-GB', 'en-GB']);
});
