import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { judge } from '../src/engine/answers.ts';
import { allStops, readPack } from '../src/engine/pack.ts';
import { grade, markKnown } from '../src/engine/reviews.ts';
import { firstSteps, moreSteps, newProgress, reviewCap, type RideContext } from '../src/engine/ride.ts';
import type { LineProgress, Pack, RideStep } from '../src/shared/types.ts';

const load = (name: string) => readPack(join(import.meta.dirname, '..', 'packs', name));
const japanese = await load('japanese');
const spanish = await load('spanish');
const PACKS = { japanese, spanish };

const day = (date: number, hour = 12) => new Date(2026, 11, date, hour);
const context = (pack: Pack, progress: Partial<LineProgress> = {}, more: Partial<RideContext> = {}): RideContext =>
  ({ pack, progress: { ...newProgress(), ...progress }, minutes: 7, daysAway: 1, at: day(23), ...more });
const stopItems = (pack: Pack, from: number, to: number) => allStops(pack).slice(from, to).flatMap((stop) => stop.items);
/** Cards answered right on 1 December, so all of them are due by the 23rd. */
const cardsFor = (ids: string[]) => Object.fromEntries(ids.filter((id) => id !== 'っ').map((id) => [id, markKnown(day(1))]));
/** Cards answered today, so none is due. */
const freshFor = (ids: string[]) => Object.fromEntries(ids.filter((id) => id !== 'っ').map((id) => [id, markKnown(day(23, 8))]));
const reviews = (steps: RideStep[]) => steps.filter((step) => step.review);
const rightOption = (pack: Pack, step: RideStep) => pack.items[step.item]![step.type === 'recognise' ? 'reading' : 'meaning'];

test('a new line starts empty', () => {
  assert.deepEqual(newProgress(), { cards: {}, stop: 0, step: 0, rides: 0, placed: false });
});

test('half a ride of reviews at most, at 15 seconds each', () => {
  assert.deepEqual([5, 7, 10].map(reviewCap), [10, 14, 20]);
});

test('a first ride teaches the first stop', () => {
  const stop = allStops(japanese)[0]!;
  const steps = firstSteps(context(japanese));
  assert.deepEqual(steps.map((step) => [step.type, step.item]), stop.steps.map((step) => [step.type, step.item]));
  assert.ok(steps.every((step) => !step.review));
  assert.equal(new Set(steps.map((step) => step.key)).size, steps.length);
});

test('stop steps are grouped by their type', () => {
  const groups = Object.fromEntries(
    [japanese, spanish].flatMap((pack) => allStops(pack).flatMap((_, stop) => firstSteps(context(pack, { stop })).map((step) => [step.type, step.group]))),
  );
  assert.deepEqual(groups, { trace: 'Write', recognise: 'Recognise', meaning: 'Meaning', build: 'Build', read: 'Read', order: 'Word Order' });
});

test('each item is introduced before its first step, and only then', () => {
  const steps = firstSteps(context(japanese));
  const introduced = steps.flatMap((step) => step.introduce);
  assert.deepEqual(introduced, allStops(japanese)[0]!.items);
  assert.deepEqual(steps[0]!.introduce, ['あ']);
  assert.deepEqual(steps[5]!.introduce, []);
});

test('an item with a card is not introduced again', () => {
  const steps = firstSteps(context(japanese, { cards: freshFor(['あ']) }));
  assert.deepEqual(steps.filter((step) => step.item === 'あ').flatMap((step) => step.introduce), []);
});

test('an item with no step of its own is introduced with the item listed after it', () => {
  const stop = allStops(japanese).length - 1;
  const cards = freshFor(stopItems(japanese, 0, stop));
  const steps = firstSteps(context(japanese, { cards, stop }));
  assert.deepEqual(steps[0]!.introduce, ['っ', 'きって']);
  assert.equal(steps.flatMap((step) => step.introduce).filter((id) => id === 'っ').length, 1);
  // Resuming after that step does not show it again.
  const resumed = firstSteps(context(japanese, { cards: { ...cards, ...freshFor(['きって']) }, stop, step: 1 }));
  assert.ok(!resumed.flatMap((step) => step.introduce).includes('っ'));
});

test('a ride resumes at the saved step of the stop', () => {
  const stop = allStops(japanese)[0]!;
  const steps = firstSteps(context(japanese, { step: 3 }));
  assert.deepEqual(steps.map((step) => [step.type, step.item]), stop.steps.slice(3).map((step) => [step.type, step.item]));
  // What was taught before is still there to choose from.
  assert.equal(steps.find((step) => step.type === 'recognise')!.options!.length, 4);
});

test('a position out of range is taken as the nearest one', () => {
  const stops = allStops(japanese);
  const items = (progress: Partial<LineProgress>) => firstSteps(context(japanese, progress)).map((step) => step.item);
  assert.deepEqual(items({ stop: -4, step: -1 }), items({}));
  assert.deepEqual(items({ step: 999 }), [stops[0]!.steps.at(-1)!.item]);
  assert.deepEqual(items({ stop: Number.NaN, step: Number.NaN }), items({}));
  const cards = cardsFor(stopItems(japanese, 0, stops.length));
  assert.ok(firstSteps(context(japanese, { cards, stop: 999 })).every((step) => step.review));
});

test('due items come first, 14 at most for 7 minutes', () => {
  const cards = cardsFor(stopItems(japanese, 0, 3));
  const steps = firstSteps(context(japanese, { cards, stop: 3 }));
  assert.equal(reviews(steps).length, 14);
  assert.deepEqual(steps.slice(0, 14), reviews(steps));
  assert.deepEqual(steps.slice(14).map((step) => step.item), allStops(japanese)[3]!.steps.map((step) => step.item));
  for (const step of reviews(steps)) assert.deepEqual([step.group, step.introduce], ['Review', []]);
  assert.equal(new Set(steps.map((step) => step.key)).size, steps.length);
});

test('characters are reviewed by recognising, words by meaning or reading in turn, phrases by meaning', () => {
  const words = firstSteps(context(japanese, { cards: cardsFor(['い', 'いえ', 'あう', 'あお']), stop: 1 }));
  assert.deepEqual(reviews(words).map((step) => [step.item, step.type, step.ask]), [
    ['い', 'recognise', undefined],
    // いえ and あう have read steps; あお is only ever built, so it is asked for its meaning.
    ['いえ', 'read', 'reading'],
    ['あう', 'meaning', undefined],
    ['あお', 'meaning', undefined],
  ]);
  const phrases = firstSteps(context(spanish, { cards: cardsFor(['casa', 'mesa', 'por favor', 'buenos días']), stop: 3 }));
  assert.deepEqual(reviews(phrases).map((step) => [step.item, step.type, step.ask]), [
    ['casa', 'meaning', undefined],
    ['mesa', 'read', 'text'],
    ['por favor', 'meaning', undefined],
    ['buenos días', 'meaning', undefined],
  ]);
});

test('cards of items the pack no longer has are ignored', () => {
  const cards = cardsFor(['gone', 'constructor', 'っ']);
  cards['っ'] = markKnown(day(1));
  assert.deepEqual(reviews(firstSteps(context(japanese, { cards }))), []);
});

test('a due item is not asked twice in a row where reviews meet the stop', () => {
  const two = firstSteps(context(japanese, { cards: cardsFor(['あ', 'い']), step: 5 }));
  assert.equal(two[1]!.review, true);
  assert.notEqual(two[1]!.item, two[2]!.item);
  const one = firstSteps(context(japanese, { cards: cardsFor(['あ']), step: 5 }));
  assert.ok(one.every((step, index) => index === 0 || step.item !== one[index - 1]!.item));
});

test('options are the right one and three others already introduced, confused ones first', () => {
  const cards = freshFor(stopItems(japanese, 0, 8));
  cards['あ'] = markKnown(day(1));
  const step = reviews(firstSteps(context(japanese, { cards, stop: 8 })))[0]!;
  assert.equal(step.options!.length, 4);
  assert.ok(step.options!.includes('a'));
  assert.ok(step.options!.includes('o'), 'お is confused with あ');
  const readings = new Set(Object.keys(cards).map((id) => japanese.items[id]!).filter((item) => item.kind === 'character').map((item) => item.reading));
  assert.ok(step.options!.every((option) => readings.has(option)), String(step.options));
});

test('options of a first ride are filled from the same stop, in an order set by the key', () => {
  const first = firstSteps(context(japanese)).find((step) => step.type === 'recognise')!;
  assert.equal(first.options!.length, 4);
  assert.ok(first.options!.every((option) => ['a', 'i', 'u', 'e', 'o'].includes(option)));
  assert.deepEqual(firstSteps(context(japanese)).find((step) => step.key === first.key)!.options, first.options);
  const places = firstSteps(context(japanese)).filter((step) => step.type === 'recognise').map((step) => step.options!.indexOf(rightOption(japanese, step)));
  assert.ok(new Set(places).size > 1, 'the right option moves about');
});

test('no option is also a right answer, and none repeats', () => {
  for (const pack of [japanese, spanish]) {
    const cards = cardsFor(stopItems(pack, 0, allStops(pack).length));
    for (const item of Object.values(pack.items).filter((item) => Object.hasOwn(cards, item.id))) {
      const step = firstSteps(context(pack, { cards: { ...freshFor(Object.keys(cards)), [item.id]: markKnown(day(1)) }, stop: 999 }))[0]!;
      if (!step.options) continue;
      assert.equal(step.options.length, 4, item.id);
      assert.equal(new Set(step.options).size, 4, item.id);
      assert.equal(step.options.filter((option) => option === rightOption(pack, step)).length, 1, item.id);
    }
  }
});

test('a course with few items offers fewer options, looking ahead only to reach two', () => {
  const item = (id: string) => ({ id, kind: 'word' as const, text: id, reading: id, meaning: id, source: 'test', reviewed: false });
  const stop = (id: string, items: string[]) => ({ id, name: id, title: id, summary: id, items, steps: items.map((each) => ({ type: 'meaning' as const, item: each })) });
  const tiny = (stops: ReturnType<typeof stop>[]): Pack =>
    ({ ...spanish, units: [{ id: 'u', name: 'u', stops }], items: Object.fromEntries(stops.flatMap((each) => each.items).map((id) => [id, item(id)])) });
  const options = (pack: Pack) => [...firstSteps(context(pack))[0]!.options!].sort();
  assert.deepEqual(options(tiny([stop('one', ['a', 'b', 'c']), stop('two', ['d'])])), ['a', 'b', 'c']);
  assert.deepEqual(options(tiny([stop('one', ['a']), stop('two', ['b', 'c'])])).length, 2);
});

test('after four days away there are only reviews, twice as many', () => {
  const cards = cardsFor(stopItems(japanese, 0, 5));
  const steps = firstSteps(context(japanese, { cards, stop: 5 }, { daysAway: 4 }));
  assert.equal(steps.length, 28);
  assert.ok(steps.every((step) => step.review));
  const more = moreSteps(context(japanese, { cards, stop: 5 }, { daysAway: 4 }), steps.at(-1)!.item);
  assert.ok(more.length > 0 && more.every((step) => step.review));
});

test('after four days away with nothing due, the weakest ten are reviewed', () => {
  const cards = freshFor(stopItems(japanese, 0, 2));
  cards['こ'] = grade(undefined, false, day(23, 8));
  const steps = firstSteps(context(japanese, { cards, stop: 2 }, { daysAway: 6 }));
  assert.equal(steps.length, 10);
  assert.ok(steps.every((step) => step.review));
  assert.equal(steps[0]!.item, 'こ');
});

test('after four days away with nothing learnt, the stop is still taught', () => {
  const steps = firstSteps(context(japanese, {}, { daysAway: 9 }));
  assert.equal(steps.length, allStops(japanese)[0]!.steps.length);
});

test('with a single known item a long absence still teaches the stop', () => {
  const stop = allStops(japanese)[0]!;
  for (const cards of [freshFor(['あ']), cardsFor(['あ'])]) {
    const c = context(japanese, { cards }, { daysAway: 9 });
    for (const steps of [firstSteps(c), moreSteps(c, 'あ')]) {
      assert.equal(steps.filter((step) => !step.review).length, stop.steps.length);
      assert.ok(steps.every((step, index) => index === 0 || step.item !== steps[index - 1]!.item));
    }
  }
});

test('with two known items a long absence means reviews only', () => {
  const c = context(japanese, { cards: freshFor(['あ', 'い']) }, { daysAway: 9 });
  assert.ok(firstSteps(c).every((step) => step.review));
  assert.ok(moreSteps(c).every((step) => step.review));
});

test('moreSteps teaches the stop that progress now points at', () => {
  const cards = freshFor(stopItems(japanese, 0, 1));
  const steps = moreSteps(context(japanese, { cards, stop: 1 }), 'いい');
  assert.deepEqual(steps.map((step) => step.item), allStops(japanese)[1]!.steps.map((step) => step.item));
});

test('a finished course gives practice of the eight weakest, never the same item twice running', () => {
  for (const pack of [japanese, spanish]) {
    let progress: LineProgress = { ...newProgress(), cards: freshFor(stopItems(pack, 0, allStops(pack).length)), stop: allStops(pack).length };
    let last: string | undefined;
    const keys = new Set<string>();
    for (let call = 0; call < 50; call++) {
      const at = new Date(day(23).getTime() + call * 60_000);
      const steps = moreSteps(context(pack, progress, { at }), last);
      assert.equal(steps.length, 8, `call ${call}`);
      for (const step of steps) {
        assert.notEqual(step.item, last, `call ${call}`);
        assert.deepEqual([step.review, step.group, step.introduce], [true, 'Review', []]);
        keys.add(step.key);
        last = step.item;
        progress = { ...progress, cards: { ...progress.cards, [step.item]: grade(progress.cards[step.item], call % 3 > 0, at) } };
      }
    }
    assert.equal(keys.size, 400);
  }
  // The weakest item is the previous one: it does not lead the next batch.
  const cards = freshFor(stopItems(spanish, 0, 5));
  cards['sol'] = grade(undefined, false, day(23, 8));
  const steps = moreSteps(context(spanish, { cards, stop: 5 }), 'sol');
  assert.notEqual(steps[0]!.item, 'sol');
  assert.equal(steps[1]!.item, 'sol');
});

test('a finished course with nothing due starts with practice', () => {
  const cards = freshFor(stopItems(spanish, 0, 5));
  assert.equal(firstSteps(context(spanish, { cards, stop: 5 })).length, 8);
});

/** Deterministic mix of right and wrong answers: about one in four is wrong. */
function coin() {
  let seed = 7;
  return () => (seed = (seed * 48271) % 2147483647) % 4 > 0;
}

function answerFor(pack: Pack, step: RideStep, right: boolean): string | string[] {
  const item = pack.items[step.item]!;
  if (step.type === 'recognise' || step.type === 'meaning') {
    return right ? rightOption(pack, step) : step.options!.find((option) => option !== rightOption(pack, step))!;
  }
  if (step.type === 'build' || step.type === 'order') return right ? step.answer! : [...step.answer!].reverse().concat('x');
  if (step.type === 'trace') return item.text;
  return right ? (step.ask === 'reading' ? item.reading : item.text) : 'zzz';
}

for (const [name, pack] of Object.entries(PACKS)) {
  test(`${name}: 60 days of rides finish the course and ask nothing before teaching it`, () => {
    const stops = allStops(pack);
    const right = coin();
    const taught = new Set<string>();
    let progress = newProgress();
    let lastDay = 0;
    let rides = 0;

    for (let date = 1; rides < 60; date++) {
      // Now and then a few days are missed.
      if (date % 23 === 0) date += 5;
      const daysAway = lastDay === 0 ? 0 : date - lastDay;
      const at = day(date);
      const c = () => ({ pack, progress, minutes: 7, daysAway, at: new Date(at) });
      const keys = new Set<string>();
      let steps = firstSteps(c());
      let asked = 0;
      let last: string | undefined;

      while (asked < 28) {
        assert.ok(steps.length > 0, `day ${date}: no steps`);
        for (const step of steps) {
          const about = `day ${date}: ${step.key} ${step.type} ${step.item}`;
          assert.ok(!keys.has(step.key), `${about}: key repeats`);
          keys.add(step.key);
          for (const id of step.introduce) taught.add(id);
          assert.ok(taught.has(step.item), `${about}: asked before it was introduced`);
          assert.notEqual(step.item, 'っ');
          assert.equal(step.review, step.group === 'Review', about);
          assert.notEqual(step.item, last, `${about}: twice running`);
          if (step.type === 'recognise' || step.type === 'meaning') {
            // Four, unless the course has not reached that many of this kind yet.
            const stopIndex = stops.findIndex((stop) => stop.items.includes(step.item));
            const reachable = new Set([...taught, ...stops[stopIndex]!.items]);
            const answers = new Set([...reachable].map((id) => pack.items[id]!)
              .filter((item) => item.kind === pack.items[step.item]!.kind && item.id !== 'っ')
              .map((item) => item[step.type === 'recognise' ? 'reading' : 'meaning']));
            assert.equal(step.options!.length, Math.max(2, Math.min(4, answers.size)), about);
            assert.equal(new Set(step.options).size, step.options!.length, about);
            assert.ok(step.options!.every((option) => answers.has(option)), about);
            assert.ok(step.options!.includes(rightOption(pack, step)), about);
          } else {
            assert.equal(step.options, undefined, about);
          }
          if (step.type === 'read') assert.ok(step.ask, about);

          const correct = right();
          const verdict = judge(step, pack, answerFor(pack, step, correct));
          assert.equal(verdict.correct, correct || step.type === 'trace', about);
          progress = { ...progress, cards: { ...progress.cards, [step.item]: grade(progress.cards[step.item], verdict.correct, new Date(at)) } };
          if (!step.review) {
            const done = progress.step + 1 === stops[progress.stop]!.steps.length;
            progress = { ...progress, stop: progress.stop + (done ? 1 : 0), step: done ? 0 : progress.step + 1 };
          }
          last = step.item;
          asked++;
          at.setSeconds(at.getSeconds() + 15);
          if (asked === 28) break;
        }
        if (asked < 28) steps = moreSteps(c(), last);
      }
      lastDay = date;
      rides++;
    }

    assert.equal(progress.stop, stops.length);
    assert.equal(Object.keys(progress.cards).length, Object.keys(pack.items).filter((id) => id !== 'っ').length);
  });
}

test('an extra ride is reviews and practice only, from the first step on', () => {
  for (const cards of [cardsFor(['あ']), freshFor(['あ', 'い'])]) {
    const c = context(japanese, { cards, stop: 1 }, { extra: true });
    for (const steps of [firstSteps(c), moreSteps(c)]) assert.ok(steps.length > 0 && steps.every((step) => step.review));
  }
});

test('an extra ride with nothing to practise teaches the stop, so that it is not empty', () => {
  const c = context(japanese, {}, { extra: true });
  for (const steps of [firstSteps(c), moreSteps(c)]) assert.equal(steps.filter((step) => !step.review).length, allStops(japanese)[0]!.steps.length);
});
