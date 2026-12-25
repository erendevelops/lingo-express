import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { judge } from '../src/engine/answers.ts';
import { allStops, readPack } from '../src/engine/pack.ts';
import { answerPlacement, applyPlacement, startPlacement, type PlacementState } from '../src/engine/placement.ts';
import { markKnown } from '../src/engine/reviews.ts';

const load = (name: string) => readPack(join(import.meta.dirname, '..', 'packs', name));
const japanese = await load('japanese');
const spanish = await load('spanish');
const at = new Date(2026, 11, 23, 12);

const current = (s: PlacementState) => s.asked.at(-1)!;
const answer = (s: PlacementState, pack: typeof japanese, ...results: boolean[]) =>
  results.reduce((state, correct) => answerPlacement(state, pack, correct), s);

test('it starts by asking a character of the first stop', () => {
  const s = startPlacement(japanese);
  assert.deepEqual([s.stop, s.asked.length, s.missed, s.done, s.knownStops], [0, 1, 0, false, 0]);
  const step = current(s);
  assert.equal(step.type, 'recognise');
  assert.ok(allStops(japanese)[0]!.items.includes(step.item));
  assert.equal(japanese.items[step.item]!.kind, 'character');
  assert.equal(step.options!.length, 4);
  assert.ok(step.options!.includes(japanese.items[step.item]!.reading));
  assert.deepEqual([step.introduce, step.review], [[], false]);
});

test('two right answers move to the next stop', () => {
  let s = answer(startPlacement(japanese), japanese, true);
  assert.deepEqual([s.stop, s.knownStops, s.asked.length], [0, 0, 2]);
  assert.notEqual(s.asked[0]!.item, s.asked[1]!.item);
  s = answer(s, japanese, true);
  assert.deepEqual([s.stop, s.knownStops, s.done], [1, 1, false]);
  assert.ok(allStops(japanese)[1]!.items.includes(current(s).item));
});

test('a wrong answer among the two ends it, without counting that stop', () => {
  for (const results of [[false, true], [true, false], [false, false]]) {
    const s = answer(startPlacement(japanese), japanese, true, true, ...results);
    assert.deepEqual([s.done, s.knownStops], [true, 1], String(results));
    assert.equal(answerPlacement(s, japanese, true), s);
  }
});

test('it asks items when a stop has no characters, and ends when stops run out', () => {
  for (const pack of [japanese, spanish]) {
    let s = startPlacement(pack);
    const keys = new Set<string>();
    while (!s.done) {
      const step = current(s);
      const item = pack.items[step.item]!;
      const right = step.type === 'recognise' ? item.reading : item.meaning;
      assert.ok(step.options!.length >= 2 && step.options!.includes(right), step.item);
      assert.equal(new Set(step.options).size, step.options!.length);
      assert.equal(judge(step, pack, right).correct, true);
      assert.equal(step.type, item.kind === 'character' ? 'recognise' : 'meaning');
      assert.notEqual(item.id, 'っ');
      keys.add(step.key);
      s = answerPlacement(s, pack, true);
    }
    assert.equal(s.knownStops, allStops(pack).length);
    assert.equal(keys.size, allStops(pack).length * 2);
  }
});

test('applying it marks every askable item of the known stops and starts at the next', () => {
  const s = answer(startPlacement(japanese), japanese, true, true, true, true, false, true);
  const progress = applyPlacement(s, japanese, at);
  const known = allStops(japanese).slice(0, 2).flatMap((stop) => stop.items);
  assert.deepEqual(Object.keys(progress.cards), known);
  assert.deepEqual(progress.cards['あ'], markKnown(at));
  assert.deepEqual([progress.stop, progress.step, progress.rides, progress.placed], [2, 0, 0, true]);
});

test('an item without any step never gets a card', () => {
  let s = startPlacement(japanese);
  while (!s.done) s = answerPlacement(s, japanese, true);
  const progress = applyPlacement(s, japanese, at);
  assert.equal(progress.stop, allStops(japanese).length);
  assert.equal(Object.keys(progress.cards).length, Object.keys(japanese.items).length - 3);
  for (const id of ['っ', 'ー', 'ッ']) assert.equal(Object.hasOwn(progress.cards, id), false);
});

test('a stop that only drills earlier items is asked through its steps', () => {
  const first = allStops(japanese)[0]!;
  const drill = { ...first, id: 'drill', items: ['っ'] };
  const pack = { ...japanese, units: [{ id: 'u', name: 'u', stops: [first, drill] }] };
  const s = answer(startPlacement(pack), pack, true, true, true, true);
  assert.deepEqual([s.done, s.knownStops], [true, 2]);
});
