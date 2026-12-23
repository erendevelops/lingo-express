import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beatCounter, longestIdle, overnightReturn, serviceClock } from '../src/main/triggers.ts';

test('an overnight return is the first input after an hour or more away, with a ride due', () => {
  const table: [number, number, boolean, boolean][] = [
    [3600, 0, true, true],
    [3600, 4, true, true],
    [30_000, 1, true, true],
    [3599, 0, true, false],
    [3600, 5, true, false],
    [3600, 3600, true, false],
    [0, 0, true, false],
    [3600, 0, false, false],
    [30_000, 4, false, false],
  ];
  for (const [before, idle, due, expected] of table) assert.equal(overnightReturn(before, idle, due), expected, `${before} ${idle} ${due}`);
});

test('a long absence is remembered until input is seen, even when a poll misses the first moment', () => {
  assert.equal(longestIdle(0, 40), 40);
  assert.equal(longestIdle(3700, 20), 3700, 'back, but not typing at this moment');
  assert.equal(longestIdle(20, 50), 50);
  assert.equal(longestIdle(3700, 2), 2, 'seen at the keyboard');
});

test('missed beats are counted in the ticks of the one who checks', () => {
  const silence = beatCounter(3);
  assert.deepEqual([silence.tick(), silence.tick(), silence.tick()], [false, false, true]);
  silence.beat();
  assert.deepEqual([silence.tick(), silence.tick()], [false, false]);
  silence.beat();
  assert.deepEqual([silence.tick(), silence.tick(), silence.tick()], [false, false, true]);
});

test('the service clock is the real one, unless development moves it or speeds it up', () => {
  const real = { ms: 1000 };
  const read = () => real.ms;
  const plain = serviceClock({ FORCELANGUAGE_NOW: '2027-01-01T08:00:00Z', FORCELANGUAGE_SPEED: '60' }, false, read);
  assert.deepEqual([plain.now().getTime(), plain.intervalMs], [1000, 1000], 'ignored outside development');
  real.ms += 90_000;
  plain.advance();
  assert.equal(plain.now().getTime(), 91_000);

  const moved = serviceClock({ FORCELANGUAGE_NOW: '2027-01-01T08:00:00Z' }, true, read);
  assert.equal(moved.now().toISOString(), '2027-01-01T08:00:00.000Z');
  real.ms += 5000;
  assert.equal(moved.now().toISOString(), '2027-01-01T08:00:05.000Z');

  const fast = serviceClock({ FORCELANGUAGE_SPEED: '10' }, true, read);
  assert.equal(fast.intervalMs, 100);
  const start = fast.now().getTime();
  // However late a tick comes, it moves the time by one second, so the ride clock counts it.
  real.ms += 60_000;
  fast.advance();
  assert.equal(fast.now().getTime() - start, 1000);

  for (const bad of ['', 'x', '0', '-4']) assert.equal(serviceClock({ FORCELANGUAGE_SPEED: bad, FORCELANGUAGE_NOW: bad }, true, read).intervalMs, 1000);
});
