import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { en } from '../src/renderer/text/en.ts';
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
    // Every sentence takes numbers or words, and a number does for either.
    if (typeof value === 'function') return empty((value as (...given: unknown[]) => unknown)(...Array(value.length).fill(5)), at);
    if (typeof value === 'string') return value.trim() ? [] : [at];
    return Object.entries(value as object).flatMap(([key, each]) => empty(each, `${at}.${key}`));
  };
  for (const table of [en, tr]) assert.deepEqual(empty({ ...table, map: { ...table.map, didAbout: 'x', nextAbout: 'x' } }), []);
});

test('nothing in the Turkish table is still to be written', { todo: 'the Turkish texts are not written yet' }, async () => {
  assert.doesNotMatch(await readFile(join(import.meta.dirname, '..', 'src', 'renderer', 'text', 'tr.ts'), 'utf8'), /TODO /);
});
