import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comesBack, dueItems, grade, markKnown, retrievability, strength } from '../src/engine/reviews.ts';
import type { CardState, LineProgress } from '../src/shared/types.ts';

/** A local time in December 2026; days past 31 roll into January. */
const day = (date: number, hour = 12) => new Date(2026, 11, date, hour);
const progress = (cards: Record<string, CardState>): LineProgress => ({ cards, stop: 0, step: 0, rides: 0, placed: false });

/** A card answered correctly each time it came due. */
function practised(times: number): { card: CardState; at: Date } {
  let at = day(1);
  let card = grade(undefined, true, at);
  for (let i = 1; i < times; i++) {
    at = new Date(card.due);
    card = grade(card, true, at);
  }
  return { card, at };
}

test('a right answer is never due again on the same day', () => {
  const card = grade(undefined, true, day(10));
  assert.ok(new Date(card.due) >= day(11, 4));
  assert.equal(card.lastCorrect, true);
  assert.deepEqual(dueItems(progress({ a: card }), day(10, 23)), []);
});

test('a wrong answer comes back tomorrow, not today, however well the item was known', () => {
  for (const { card, at } of [{ card: undefined, at: day(1) }, practised(4)]) {
    const wrong = grade(card, false, at);
    assert.equal(wrong.lastCorrect, false);
    assert.equal(comesBack(wrong, at).days, 1);
    assert.deepEqual(dueItems(progress({ a: wrong }), new Date(at.getTime() + 60_000)), []);
    assert.deepEqual(dueItems(progress({ a: wrong }), new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1, 5)), ['a']);
  }
});

test('before 04:00 the next day starts at 04:00 the same morning', () => {
  const wrong = grade(undefined, false, day(10, 2));
  assert.equal(new Date(wrong.due).getTime(), day(10, 4).getTime());
  assert.deepEqual(dueItems(progress({ a: wrong }), day(10, 3)), []);
  assert.deepEqual(dueItems(progress({ a: wrong }), day(10, 5)), ['a']);
});

test('markKnown counts as one correct answer', () => {
  assert.deepEqual(markKnown(day(3)), grade(undefined, true, day(3)));
});

test('due items are those due by the end of today, weakest first', () => {
  const cards = { strong: practised(3).card, wrong: grade(undefined, false, day(1)), right: grade(undefined, true, day(1)) };
  assert.deepEqual(dueItems(progress(cards), day(1, 13)), []);
  // Early in the morning, before the time of day at which the item was answered.
  assert.deepEqual(dueItems(progress(cards), day(3, 5)), ['wrong', 'right']);
  assert.deepEqual(dueItems(progress(cards), day(90)), ['wrong', 'right', 'strong']);
  assert.ok(retrievability(cards.wrong, day(3)) < retrievability(cards.right, day(3)));
});

test('strength is by stability: under 3 days, under 21 days, and above', () => {
  const at = day(1);
  const card = (stability: number): CardState => ({ ...grade(undefined, true, at), data: { stability } });
  assert.deepEqual([0.5, 2.9, 3, 20.9, 21, 400].map((stability) => strength(card(stability), at)), [1, 1, 2, 2, 3, 3]);
  assert.equal(strength(grade(undefined, false, at), at), 1);
  assert.equal(strength(practised(4).card, at), 3);
});

test('comesBack names the day a card is due', () => {
  const due = (at: Date): CardState => ({ ...markKnown(day(1)), due: at.toISOString() });
  // 23 December 2026 is a Wednesday.
  const now = day(23);
  assert.deepEqual(comesBack(due(day(20)), now), { days: 0, date: '2026-12-23' });
  assert.deepEqual(comesBack(due(day(23, 23)), now), { days: 0, date: '2026-12-23' });
  assert.deepEqual(comesBack(due(day(24, 3)), now), { days: 0, date: '2026-12-23' });
  assert.deepEqual(comesBack(due(day(24)), now), { days: 1, date: '2026-12-24' });
  assert.deepEqual(comesBack(due(day(25)), now), { days: 2, date: '2026-12-25' });
  assert.deepEqual(comesBack(due(day(29)), now), { days: 6, date: '2026-12-29' });
  assert.deepEqual(comesBack(due(day(30)), now), { days: 7, date: '2026-12-30' });
  assert.deepEqual(comesBack(due(day(54)), now), { days: 31, date: '2027-01-23' });
});

test('a card behaves the same after being saved as JSON', () => {
  let card = practised(3).card;
  let saved = card;
  for (const [date, correct] of [[60, true], [61, false], [70, true], [120, true]] as const) {
    saved = JSON.parse(JSON.stringify(saved)) as CardState;
    assert.deepEqual(saved, card);
    assert.equal(retrievability(saved, day(date)), retrievability(card, day(date)));
    card = grade(card, correct, day(date));
    saved = grade(saved, correct, day(date));
    assert.deepEqual(saved, card);
  }
});

test('a right answer on the day of a wrong one leaves the item due tomorrow', () => {
  const wrong = grade(undefined, false, new Date(2026, 11, 23, 12));
  const later = new Date(2026, 11, 24, 3, 59);
  assert.deepEqual(grade(wrong, true, later), wrong);
  assert.deepEqual(grade(grade(wrong, true, later), true, later), wrong);
  // A wrong answer always counts, and so does a right one on a later day.
  assert.notDeepEqual(grade(wrong, false, later), wrong);
  assert.equal(grade(wrong, true, new Date(2026, 11, 24, 4)).lastCorrect, true);
});

test('a clock set back before the last review still grades, from the time it now shows', () => {
  const day = 86_400_000;
  // Each pair is the time of the last review and the earlier time the clock now shows.
  const pairs = [
    [Date.UTC(2026, 11, 23, 12), Date.UTC(2026, 11, 1, 12)],
    [Date.UTC(2026, 11, 24, 0, 0, 10), Date.UTC(2026, 11, 23, 23, 59, 30)],
    [Date.UTC(2031, 0, 1), Date.UTC(2026, 11, 23, 12)],
  ];
  for (const [last, now] of pairs as [number, number][]) {
    for (const correct of [true, false]) {
      const card = grade(markKnown(new Date(last)), correct, new Date(now));
      assert.equal((card.data as { lastReviewAt: string }).lastReviewAt, new Date(now).toISOString());
      const wait = Date.parse(card.due) - now;
      assert.ok(wait > 0 && wait < 60 * day, `${new Date(now).toISOString()}: ${card.due}`);
      // And it can be graded again, whatever the clock does next.
      grade(card, correct, new Date(now - 2 * day));
      grade(card, correct, new Date(last));
    }
  }
});

test('a clock set back before the last review breaks nothing that reads cards', () => {
  const card = markKnown(new Date(2026, 11, 23, 12));
  const earlier = new Date(2026, 11, 1, 12);
  assert.equal(retrievability(card, earlier), 1);
  assert.equal(strength(card, earlier), 1);
  assert.deepEqual(dueItems({ cards: { a: card }, stop: 0, step: 0, rides: 0, placed: false }, earlier), []);
  assert.deepEqual(comesBack(card, earlier), { days: 24, date: '2026-12-25' });
});
