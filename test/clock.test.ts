import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RideClock } from '../src/main/clock.ts';

/** Ticks once a second from 1 to `seconds` after `from`, with input at every tick when `active`. */
function run(clock: RideClock, from: number, seconds: number, active = true) {
  let state = clock.tick(from);
  for (let second = 1; second <= seconds; second++) {
    if (active) clock.activity(from + second * 1000);
    state = clock.tick(from + second * 1000);
  }
  return state;
}

const started = (seconds: number) => {
  const clock = new RideClock(seconds);
  clock.activity(0);
  clock.tick(0);
  return clock;
};

test('a 7-minute ride with constant activity ends at 420 seconds', () => {
  const clock = started(420);
  assert.deepEqual(run(clock, 0, 419), { secondsLeft: 1, held: false, ended: false });
  clock.activity(420_000);
  assert.deepEqual(clock.tick(420_000), { secondsLeft: 0, held: false, ended: true });
});

test('activity more than 45 seconds old holds the clock, and new activity releases it', () => {
  const clock = started(420);
  assert.deepEqual(run(clock, 0, 45, false), { secondsLeft: 375, held: false, ended: false });
  assert.deepEqual(run(clock, 45_000, 60, false), { secondsLeft: 375, held: true, ended: false });
  clock.activity(106_000);
  assert.deepEqual(clock.tick(106_000), { secondsLeft: 374, held: false, ended: false });
});

test('a gap of more than 5 seconds between ticks counts as nothing', () => {
  const clock = started(100);
  clock.activity(5000);
  assert.equal(clock.tick(5000).secondsLeft, 95);
  clock.activity(3_600_000);
  assert.equal(clock.tick(3_600_000).secondsLeft, 95);
});

test('a clock that jumps backwards counts as nothing, and idle time is still noticed afterwards', () => {
  const clock = new RideClock(100);
  clock.activity(1_000_000);
  clock.tick(1_000_000);
  assert.equal(clock.tick(10_000).secondsLeft, 100);
  assert.equal(run(clock, 10_000, 60, false).secondsLeft, 55);
});
