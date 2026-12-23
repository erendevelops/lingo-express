import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, daysAway, isRideDue, newState, settleDay, skipsLeft, skipToday, uiFor, weekKey } from '../src/engine/schedule.ts';
import type { AppState, DayStatus } from '../src/shared/types.ts';

/** Local time, no zone. */
const at = (s: string) => new Date(s);
const ready = (): AppState => ({ ...newState('line-a'), firstRunDone: true });
const withDay = (s: AppState, when: string, status: DayStatus) => settleDay(s, at(when), { status });

/** Runs `body` with another local time zone, to reach daylight saving changes. */
function inZone(zone: string, body: () => void) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    body();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

test('a day starts at 04:00 local time', () => {
  assert.equal(dayKey(at('2026-12-23T03:59')), '2026-12-22');
  assert.equal(dayKey(at('2026-12-23T04:00')), '2026-12-23');
  assert.equal(dayKey(at('2027-01-01T01:00')), '2026-12-31');
});

test('a week starts on Monday at 04:00', () => {
  assert.equal(weekKey(at('2026-12-27T23:00')), '2026-12-21');
  assert.equal(weekKey(at('2026-12-28T03:59')), '2026-12-21');
  assert.equal(weekKey(at('2026-12-28T04:00')), '2026-12-28');
});

test('a new state has the default settings and no history', () => {
  assert.deepEqual(newState('line-a'), {
    version: 1,
    firstRunDone: false,
    line: 'line-a',
    settings: { minutes: 7, startWithWindows: false, sounds: true, ui: 'en' },
    skipDays: [],
    days: {},
    lines: {},
  });
});

test('two skips a week, and Monday 04:00 restores them', () => {
  let s = ready();
  assert.equal(skipsLeft(s, at('2026-12-22T09:00')), 2);
  s = skipToday(s, at('2026-12-22T09:00'));
  assert.equal(s.days['2026-12-22']?.status, 'skipped');
  assert.equal(skipsLeft(s, at('2026-12-22T09:00')), 1);
  s = skipToday(s, at('2026-12-23T09:00'));
  assert.equal(skipsLeft(s, at('2026-12-23T09:00')), 0);
  assert.throws(() => skipToday(s, at('2026-12-24T09:00')), { message: 'No skips left' });
  assert.equal(skipsLeft(s, at('2026-12-28T03:59')), 0);
  assert.equal(skipsLeft(s, at('2026-12-28T04:00')), 2);
});

test('a skip before 04:00 counts against the day and week that are ending', () => {
  const s = skipToday(ready(), at('2026-12-28T02:00'));
  assert.deepEqual(s.skipDays, ['2026-12-27']);
  assert.equal(skipsLeft(s, at('2026-12-27T12:00')), 1);
  assert.equal(skipsLeft(s, at('2026-12-28T09:00')), 2);
});

test('a settled day cannot be skipped', () => {
  for (const status of ['done', 'skipped', 'left-early'] as const) {
    const s = withDay(ready(), '2026-12-23T09:00', status);
    assert.throws(() => skipToday(s, at('2026-12-23T10:00')), { message: 'Today is already settled' }, status);
  }
});

test('a partly done day can still be skipped', () => {
  const s = withDay(ready(), '2026-12-23T09:00', 'partial');
  assert.equal(skipToday(s, at('2026-12-23T10:00')).days['2026-12-23']?.status, 'skipped');
});

test('skipToday does not mutate its input', () => {
  const s = ready();
  const before = structuredClone(s);
  skipToday(s, at('2026-12-23T09:00'));
  assert.deepEqual(s, before);
});

test('a ride is due on an unsettled day after the first run', () => {
  const now = at('2026-12-23T09:00');
  assert.equal(isRideDue(newState('line-a'), now), false);
  assert.equal(isRideDue(ready(), now), true);
  assert.equal(isRideDue(withDay(ready(), '2026-12-23T08:00', 'partial'), now), true);
  for (const status of ['done', 'skipped', 'left-early'] as const) {
    assert.equal(isRideDue(withDay(ready(), '2026-12-23T08:00', status), now), false, status);
  }
});

test('a clock jumping back to a done day does not make a ride due', () => {
  let s = withDay(ready(), '2026-12-20T09:00', 'done');
  s = withDay(s, '2026-12-23T09:00', 'done');
  assert.equal(isRideDue(s, at('2026-12-20T12:00')), false);
});

test('skips left stays within 0 and 2 even with too many skip days stored', () => {
  const s = { ...ready(), skipDays: ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'] };
  assert.equal(skipsLeft(s, at('2026-12-23T09:00')), 0);
  assert.equal(skipsLeft(s, at('2026-12-14T09:00')), 2);
});

test('days away counts from the last done day', () => {
  const now = at('2026-12-23T09:00');
  let s = withDay(ready(), '2026-12-10T09:00', 'done');
  s = withDay(s, '2026-12-18T09:00', 'done');
  s = withDay(s, '2026-12-21T09:00', 'skipped');
  assert.equal(daysAway(s, now), 5);
  assert.equal(daysAway(ready(), now), 0);
  assert.equal(daysAway(withDay(ready(), '2026-12-30T09:00', 'done'), now), 0);
});

test('settleDay records the day without mutating its input', () => {
  const s = withDay(ready(), '2026-12-22T09:00', 'done');
  const before = structuredClone(s);
  const next = settleDay(s, at('2026-12-23T09:00'), { status: 'partial', secondsLeft: 90 });
  assert.deepEqual(s, before);
  assert.deepEqual(next.days['2026-12-23'], { status: 'partial', secondsLeft: 90 });
  assert.deepEqual(next.days['2026-12-22'], { status: 'done' });
});

test('daylight saving does not shift days', () => {
  // British clocks jump from 01:00 to 02:00 on 2027-03-28, a 23 hour day.
  inZone('Europe/London', () => {
    assert.equal(dayKey(at('2027-03-28T04:30')), '2027-03-28');
    assert.equal(dayKey(at('2027-03-29T00:30')), '2027-03-28');
    assert.equal(weekKey(at('2027-03-29T00:30')), '2027-03-22');
    const s = withDay(ready(), '2027-03-27T12:00', 'done');
    assert.equal(daysAway(s, at('2027-03-29T12:00')), 2);
  });
});

test('a done day later than today does not hide the real last ride', () => {
  const s = withDay(withDay(ready(), '2026-12-15T12:00', 'done'), '2026-12-30T12:00', 'done');
  assert.equal(daysAway(s, at('2026-12-23T12:00')), 8);
});

test('a new state can start in Turkish, and the system locale says which language', () => {
  assert.equal(newState('line-a', 'tr').settings.ui, 'tr');
  assert.deepEqual(['tr', 'tr-TR', 'TR', 'en-US', 'de', ''].map(uiFor), ['tr', 'tr', 'tr', 'en', 'en', 'en']);
});
