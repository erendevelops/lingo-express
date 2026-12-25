import { test, type TestContext } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate, setTimeout as sleep } from 'node:timers/promises';
import { allStops, readCoursePack, readPack, type CoursePack } from '../src/engine/pack.ts';
import { grade, markKnown } from '../src/engine/reviews.ts';
import { newState } from '../src/engine/schedule.ts';
import { RideClock } from '../src/main/clock.ts';
import { AppService, type Host } from '../src/main/service.ts';
import { Store } from '../src/main/store.ts';
import type { AppState, Pack, RideStep, Verdict } from '../src/shared/types.ts';

const load = (name: string) => readPack(join(import.meta.dirname, '..', 'packs', name));
const japanese = await load('japanese');
const spanish = await load('spanish');
const BOOT = 1_000_000;
/** Wednesday 23 December 2026, 08:00. */
const MORNING = new Date(2026, 11, 23, 8).getTime();
const TODAY = '2026-12-23';

const ready = (more: Partial<AppState> = {}): AppState => ({ ...newState('japanese'), firstRunDone: true, ...more });

/** A service in its own folder, with a host that notes what it is asked and a clock the test moves. */
async function setup(t: TestContext, o: { state?: AppState; packs?: Pack[]; courses?: CoursePack[]; locale?: string; dir?: string } = {}) {
  const dir = o.dir ?? (await mkdtemp(join(tmpdir(), 'fl-app-')));
  const store = new Store(dir);
  // Some saves are not waited for by the service, so the test keeps hold of them all.
  const writes: Promise<void>[] = [];
  const write = store.save.bind(store);
  store.save = (state) => {
    const writing = write(state);
    writes.push(writing);
    return writing;
  };
  if (!o.dir) {
    t.after(async () => {
      await Promise.allSettled(writes);
      await rm(dir, { recursive: true, force: true });
    });
  }
  if (o.state) await store.save(o.state);

  const calls: string[] = [];
  const host: Host = {
    showLocked: () => void calls.push('lock'),
    openPc: () => void calls.push('open'),
    setStartup: (on) => void calls.push(`startup ${on}`),
    keepStartup: () => void calls.push('startup kept'),
    send: (event) => void (event !== 'tick' && calls.push(event)),
  };
  const time = { ms: MORNING };
  const boot = { ms: BOOT };
  const up = { ms: 30_000 };
  const courses = o.courses ?? (o.packs ?? [japanese, spanish]).map((base) => ({ base, texts: {} }));
  const create = () => AppService.create({ store, packs: courses, locale: o.locale ?? 'en', host, now: () => new Date(time.ms), bootTime: boot.ms, uptime: () => up.ms });
  const app = await create();

  const made = {
    app, dir, store, host, calls, time, boot, up, create,
    async saved() {
      await Promise.allSettled(writes);
      return JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')) as AppState;
    },
    opened: () => calls.filter((call) => call === 'open').length,
    /** Lets time pass, ticking once a second. */
    pass(seconds: number, active = true, on: AppService = app) {
      for (let second = 0; second < seconds; second++) {
        time.ms += 1000;
        if (active) on.activity();
        on.tick();
      }
    },
  };
  return made;
}

const rightAnswer = (pack: Pack, step: RideStep): string | string[] => {
  const item = pack.items[step.item]!;
  if (step.type === 'recognise') return item.reading;
  if (step.type === 'meaning') return item.meaning;
  if (step.type === 'recall' || step.type === 'listen') return item.text;
  if (step.type === 'build' || step.type === 'order') return step.answer!;
  return step.ask === 'reading' ? item.reading : item.text;
};

async function finishSteps(app: AppService, pack: Pack, steps: RideStep[]) {
  for (const step of steps) {
    if (step.type === 'trace') await app.traced(step.key, true);
    else await app.answer(step.key, rightAnswer(pack, step));
  }
}

/** The steps to come after a miss, with the missed question where it comes back. */
const withAgain = (steps: RideStep[], { again }: Verdict) => steps.toSpliced(again!.after, 0, again!.step);

const locked = async (t: TestContext, o: Parameters<typeof setup>[1] = {}) => {
  const made = await setup(t, { state: ready(), ...o });
  made.app.wake();
  return made;
};

test('with no usable pack the app cannot be made, and nothing is locked', async (t) => {
  await assert.rejects(setup(t, { packs: [] }), /pack/i);
  await assert.rejects(setup(t, { packs: [{ ...spanish, units: [] }, {} as Pack] }), /pack/i);
});

test('a pack that does not check is left out', async (t) => {
  const { app } = await setup(t, { packs: [{ ...japanese, items: {} }, spanish] });
  const snapshot = await app.snapshot();
  assert.deepEqual(snapshot.lines.map((line) => line.id), ['spanish']);
  assert.equal(snapshot.line.manifest.id, 'spanish');
});

test('before the first run, waking never locks', async (t) => {
  const { app, calls } = await setup(t);
  app.wake();
  assert.deepEqual(calls, []);
  const { phase, locked } = await app.snapshot();
  assert.deepEqual([phase, locked], ['welcome', false]);
  await assert.rejects(app.startRide());
});

test('finishing the welcome offers a ride unlocked, and locks from the next day', async (t) => {
  const { app, calls, time, saved } = await setup(t);
  const snapshot = await app.finishWelcome({ minutes: 30, startWithWindows: true, place: false });
  assert.deepEqual([snapshot.phase, snapshot.locked, snapshot.settings.minutes, snapshot.settings.startWithWindows], ['free', false, 10, true]);
  assert.deepEqual(calls, ['startup true']);
  assert.deepEqual((await saved()).days, { [TODAY]: { status: 'welcome' } });
  assert.equal(snapshot.week[2]!.state, 'today');

  app.wake();
  assert.deepEqual(calls, ['startup true']);
  await assert.rejects(app.finishWelcome({ minutes: 5, startWithWindows: false, place: false }));
  await assert.rejects(app.skip());

  time.ms += 86_400_000;
  app.wake();
  assert.equal((await app.snapshot()).phase, 'due');
  assert.equal((await app.snapshot()).week[2]!.state, 'later', 'the day of the welcome was not missed');
});

test('the placement result is kept only when asked for', async (t) => {
  for (const place of [true, false]) {
    const { app, saved } = await setup(t);
    let { step, pack } = await app.placementStart('spanish');
    let known = 0;
    // Everything in the first stop is known, then the first answer of the second is missed.
    for (let asked = 0; step; asked++) {
      const next = await app.placementAnswer(asked < 2 ? (rightAnswer(pack, step) as string) : null);
      step = next.step;
      known = next.knownStops;
    }
    assert.equal(known, 1);
    assert.deepEqual(await app.placementAnswer(null), { step: null, knownStops: 1 });
    const snapshot = await app.finishWelcome({ minutes: 7, startWithWindows: false, place });
    const progress = (await saved()).lines.spanish;
    if (place) {
      assert.equal(snapshot.line.manifest.id, 'spanish');
      assert.deepEqual([progress!.stop, progress!.placed, Object.keys(progress!.cards).length], [1, true, 5]);
    } else {
      assert.equal(snapshot.line.manifest.id, 'japanese');
      assert.equal(progress, undefined);
    }
  }
});

test('placement asks for a known line, and nothing is answered before it starts', async (t) => {
  const { app } = await setup(t);
  await assert.rejects(app.placementStart('constructor'));
  await assert.rejects(app.placementAnswer('a'));
});

test('a start with Windows is wanted before the setup, and then as the setting says', async (t) => {
  const { app } = await setup(t);
  assert.equal(app.startsInBackground, true);
  await app.finishWelcome({ minutes: 7, startWithWindows: false, place: false });
  assert.equal(app.startsInBackground, false);
  await app.setSettings({ startWithWindows: true });
  assert.equal(app.startsInBackground, true);
});

test('waking on a day with a ride due locks the PC, once', async (t) => {
  const { app, calls, saved } = await locked(t);
  app.wake();
  assert.deepEqual(calls, ['lock', 'changed']);
  const snapshot = await app.snapshot();
  assert.deepEqual([snapshot.phase, snapshot.locked], ['due', true]);
  await app.systemEnding();
  assert.deepEqual((await saved()).days[TODAY], { status: 'partial', secondsLeft: 420, bootTime: BOOT, uptime: 30_000, endedBySystem: true });
});

test('the record that Windows is ending is on disk before the call returns', async (t) => {
  const { app, dir, pass, saved } = await locked(t);
  await app.startRide();
  pass(100);
  await saved();
  const ending = app.systemEnding();
  // Nothing is awaited between the call and this read: Windows may end the process right here.
  const { days } = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')) as AppState;
  assert.deepEqual([days[TODAY]!.endedBySystem, days[TODAY]!.secondsLeft], [true, 320]);
  await ending;
});

test('a lock left overnight moves to the new day', async (t) => {
  const { app, time, saved } = await locked(t);
  time.ms += 86_400_000;
  app.wake();
  await app.skip();
  const { days, skipDays } = await saved();
  assert.deepEqual([days[TODAY]!.status, days['2026-12-24']!.status, skipDays], ['partial', 'skipped', ['2026-12-24']]);
});

test('closing the app by force ends the day, without locking again', async (t) => {
  const first = await locked(t);
  await first.app.systemEnding();
  // The record as it is when the app had no chance to say goodbye.
  const state = await first.saved();
  delete state.days[TODAY]!.endedBySystem;
  await first.store.save(state);
  first.boot.ms += 59_000;
  const again = await first.create();
  first.calls.length = 0;
  again.wake();
  assert.deepEqual(first.calls, []);
  assert.equal((await again.snapshot()).phase, 'free');
  assert.equal((await first.saved()).days[TODAY]!.status, 'left-early');
});

for (const [what, uptime, status] of [
  ['a clock put right since does not lock the PC again', 600_000, 'left-early'],
  ['a power cut leaves the ride waiting', 35_000, 'partial'],
] as const) {
  test(`closed by force: ${what}`, async (t) => {
    const first = await locked(t);
    await first.saved();
    first.boot.ms += 300_000;
    first.up.ms = uptime;
    const again = await first.create();
    again.wake();
    assert.equal((await again.snapshot()).locked, status === 'partial');
    assert.equal((await first.saved()).days[TODAY]!.status, status);
  });
}

for (const [what, newBoot] of [['a restart', BOOT + 3_600_000], ['signing out', BOOT]] as const) {
  test(`the minutes left are waiting after ${what}`, async (t) => {
    const first = await locked(t);
    await first.app.startRide();
    first.pass(100);
    await first.app.systemEnding();
    first.pass(3, true);
    first.boot.ms = newBoot;
    const again = await first.create();
    again.wake();
    assert.equal((await again.snapshot()).phase, 'due');
    const { secondsLeft } = await again.startRide();
    assert.ok(secondsLeft >= 317 && secondsLeft <= 320, String(secondsLeft));
  });
}

test('while locked, settings, the line and Close wait', async (t) => {
  const { app, calls, saved } = await locked(t);
  const before = await app.snapshot();
  for (const during of ['due', 'riding']) {
    await assert.rejects(app.setSettings({ minutes: 5 }), during);
    await assert.rejects(app.setLine('spanish'), during);
    await assert.rejects(app.openPc(), during);
    await assert.rejects(app.close(), during);
    await assert.rejects(app.endRide(), during);
    if (during === 'due') await app.startRide();
  }
  await assert.rejects(app.skip(), 'a ride that has started is not skipped');
  assert.deepEqual((await app.snapshot()).settings, before.settings);
  assert.equal((await saved()).line, 'japanese');
  assert.deepEqual(calls, ['lock', 'changed']);
});

test('a 7-minute ride with constant activity ends at 420 seconds and opens the PC a minute later', async (t) => {
  const { app, calls, pass, saved, opened } = await locked(t);
  assert.equal((await app.startRide()).secondsLeft, 420);
  pass(419);
  assert.equal((await app.snapshot()).locked, true);
  pass(1);
  assert.deepEqual(calls, ['lock', 'changed', 'time-up']);
  const snapshot = await app.snapshot();
  assert.deepEqual([snapshot.phase, snapshot.locked], ['arrived', false]);
  assert.deepEqual(snapshot.result, { early: true, opensPc: true, extra: false, complete: true, reached: [], moved: false, items: [] });
  assert.equal((await saved()).days[TODAY]!.status, 'done');
  assert.equal(snapshot.line.rides, 1);

  pass(59, false);
  assert.equal(opened(), 0);
  pass(1, false);
  assert.equal(opened(), 1);
  pass(60, false);
  await app.openPc();
  await app.openPc();
  assert.equal(opened(), 1);
  assert.equal((await app.snapshot()).phase, 'free');
});

test('Open My PC opens it once, and the fallback then does nothing', async (t) => {
  const { app, pass, opened } = await locked(t);
  await app.startRide();
  pass(420);
  await app.openPc();
  await app.openPc();
  pass(30);
  assert.equal(opened(), 1);
  assert.equal((await app.snapshot()).phase, 'free');
});

test('Close puts an unlocked app out of the way, with no opening to come', async (t) => {
  const { app, opened } = await setup(t);
  await app.close();
  assert.equal(opened(), 1);
});

test('a clock set back after time-up still opens the PC', async (t) => {
  const { app, time, pass, opened } = await locked(t);
  await app.startRide();
  pass(420);
  time.ms -= 3_600_000;
  app.tick();
  assert.equal(opened(), 1);
});

test('without input the clock holds', async (t) => {
  const { app, host, pass } = await locked(t);
  const ticks: unknown[] = [];
  host.send = (event, data) => void (event === 'tick' && ticks.push(data));
  await app.startRide();
  pass(100, false);
  assert.deepEqual(ticks.at(-1), { secondsLeft: 375, held: true });
  assert.equal((await app.startRide()).secondsLeft, 375);
});

test('answers are graded and saved, and a stop is reached with its last step', async (t) => {
  const { app, saved } = await locked(t);
  const { steps, pack } = await app.startRide();
  const stop = allStops(japanese)[0]!;
  assert.equal(steps.length, stop.steps.length);

  await finishSteps(app, pack, steps.slice(0, 5));
  assert.equal(steps[5]!.type, 'recognise');
  const wrong = await app.answer(steps[5]!.key, 'no such sound');
  assert.equal(wrong.correct, false);
  let progress = (await saved()).lines.japanese!;
  assert.deepEqual([progress.stop, progress.step, progress.cards['あ']!.lastCorrect], [0, 6, false]);

  const left = withAgain(steps.slice(6), wrong);
  await finishSteps(app, pack, left.slice(0, -1));
  assert.equal((await saved()).lines.japanese!.stop, 0);
  assert.equal((await app.snapshot()).line.stops[0]!.state, 'next');
  await finishSteps(app, pack, left.slice(-1));
  progress = (await saved()).lines.japanese!;
  assert.deepEqual([progress.stop, progress.step, progress.rides], [1, 0, 0]);
  assert.deepEqual((await app.snapshot()).line.stops.slice(0, 3).map((each) => each.state), ['did', 'next', 'later']);

  // Every step is answered, but there is time for more.
  await assert.rejects(app.endRide());
  const more = await app.more();
  assert.equal(more[0]!.key, `stop:${allStops(japanese)[1]!.id}:0`);
  assert.deepEqual(await app.more(), more, 'asking again does not add the same steps twice');
});

test('steps are answered in order, once', async (t) => {
  const { app, saved } = await locked(t);
  const { steps, pack } = await app.startRide();
  await finishSteps(app, pack, steps.slice(0, 5));
  const before = await saved();
  await assert.rejects(app.answer('stop:nowhere:9', 'a'));
  await assert.rejects(app.answer('constructor', 'a'));
  await assert.rejects(app.answer(steps[6]!.key, rightAnswer(pack, steps[6]!)));
  await assert.rejects(app.traced('nothing', true));
  await assert.rejects(app.traced(steps[5]!.key, true), 'only a trace can be traced');
  assert.deepEqual(await saved(), before);

  const first = await app.answer(steps[5]!.key, 'no such sound');
  const after = await saved();
  assert.deepEqual(await app.answer(steps[5]!.key, rightAnswer(pack, steps[5]!)), first);
  await app.traced(steps[0]!.key, false);
  assert.deepEqual(await saved(), after);
  assert.deepEqual((await app.startRide()).steps.map((step) => step.key), withAgain(steps.slice(6), first).map((step) => step.key), 'a reloaded screen gets what is left');
});

test('a trace is graded only when it was done', async (t) => {
  const { app, saved } = await locked(t);
  const { steps } = await app.startRide();
  await app.traced(steps[0]!.key, true);
  await app.traced(steps[1]!.key, false);
  assert.deepEqual(await app.answer(steps[2]!.key, ''), { correct: true });
  const progress = (await saved()).lines.japanese!;
  assert.deepEqual([Object.keys(progress.cards), progress.step], [[steps[0]!.item], 3]);
});

test('review steps grade the card and leave the stop where it is', async (t) => {
  const state = ready({ lines: { japanese: { cards: {}, stop: 1, step: 0, rides: 3, placed: false } } });
  for (const id of ['あ', 'い']) state.lines.japanese!.cards[id] = { due: '2026-12-01T00:00:00.000Z', lastCorrect: true, data: { stability: 2, difficulty: 5, dueAt: '2026-12-01T00:00:00.000Z', lastReviewAt: '2026-11-29T00:00:00.000Z', state: 2, scheduleStatus: 'review' } };
  const { app, saved } = await locked(t, { state });
  const { steps, pack } = await app.startRide();
  assert.equal(steps[0]!.review, true);
  await finishSteps(app, pack, steps.slice(0, 2));
  const progress = (await saved()).lines.japanese!;
  assert.deepEqual([progress.stop, progress.step], [1, 0]);
  assert.ok(progress.cards['あ']!.due > '2026-12-23');
});

test('when under 90 seconds are left there is no more, and the ride can be ended', async (t) => {
  const { app, pass, saved, opened, calls } = await locked(t);
  const { steps, pack } = await app.startRide();
  await finishSteps(app, pack, steps);
  pass(330);
  assert.ok((await app.more()).length > 0);
  const more = await app.more();
  await finishSteps(app, pack, more);
  pass(1);
  assert.deepEqual(await app.more(), []);
  const snapshot = await app.endRide();
  assert.deepEqual([snapshot.phase, snapshot.locked], ['arrived', false]);
  assert.equal(snapshot.result!.early, false);
  assert.equal(snapshot.result!.opensPc, true);
  assert.deepEqual(snapshot.result!.reached, allStops(japanese).slice(0, 2).map((stop) => stop.id));
  assert.deepEqual([snapshot.result!.complete, snapshot.result!.moved, snapshot.result!.extra], [true, false, false]);
  assert.equal(snapshot.line.rides, 1);
  assert.equal((await saved()).days[TODAY]!.status, 'done');
  assert.ok(!calls.includes('time-up'));
  assert.deepEqual((await app.endRide()).result, snapshot.result);
  assert.equal((await app.snapshot()).line.rides, 1);
  pass(60, false);
  assert.equal(opened(), 1);
});

test('every item practised is told once, and one missed stays missed though answered right later', async (t) => {
  const { app, pass } = await locked(t);
  const { steps, pack } = await app.startRide();
  const first = steps.findIndex((step) => step.type === 'meaning');
  const missed = steps[first]!.item;
  assert.ok(steps.slice(first + 1).some((step) => step.item === missed && step.type !== 'trace'), 'asked again later');
  await finishSteps(app, pack, steps.slice(0, first));
  const wrong = await app.answer(steps[first]!.key, 'no such sound');
  await finishSteps(app, pack, withAgain(steps.slice(first + 1), wrong));
  pass(420);
  const { items } = (await app.snapshot()).result!;
  const graded = [...new Set(steps.map((step) => step.item))];
  assert.ok(graded.length > 8, 'more than the old eight');
  assert.deepEqual(items.map((item) => item.id), graded);
  assert.deepEqual(items.filter((item) => item.missed).map((item) => item.id), [missed]);
  const { kind, text, reading, meaning } = japanese.items[missed]!;
  assert.deepEqual(items.find((item) => item.id === missed), { id: missed, kind, text, reading, meaning, fresh: true, missed: true });
});

test('a missed question comes back a few questions later, twice at most, and moves the stop on only once', async (t) => {
  const { app, saved } = await locked(t);
  const { steps, pack } = await app.startRide();
  await finishSteps(app, pack, steps.slice(0, 5));
  let left = steps.slice(5);
  const missed = left[0]!;
  assert.equal(missed.type, 'recognise');
  const times: number[] = [];
  const keys = new Set<string>();
  for (let at = 0; left.length > 0; at++) {
    const [step, ...rest] = left as [RideStep, ...RideStep[]];
    assert.ok(!keys.has(step.key), step.key);
    keys.add(step.key);
    const asked = step === missed || step.key.startsWith('again:');
    const verdict = await app.answer(step.key, asked ? 'no such sound' : rightAnswer(pack, step));
    if (asked) times.push(at);
    left = verdict.again ? withAgain(rest, verdict) : rest;
    assert.deepEqual((await app.startRide()).steps.map((each) => each.key), left.map((each) => each.key), 'main and the page agree');
  }
  assert.equal(times.length, 3, 'asked, and twice more');
  assert.ok(times.slice(1).every((time, i) => time - times[i]! > 2), times.join());
  const { stop, step } = (await saved()).lines.japanese!;
  assert.deepEqual([stop, step], [1, 0]);
});

test('missed with too little after it, a question waits for the steps that follow', async (t) => {
  const { app } = await locked(t);
  const { steps, pack } = await app.startRide();
  await finishSteps(app, pack, steps.slice(0, -1));
  const wrong = await app.answer(steps.at(-1)!.key, 'zzz');
  assert.deepEqual([wrong.correct, wrong.again], [false, undefined]);
  const more = await app.more();
  assert.equal(more.findIndex((step) => step.key.startsWith('again:')), 3);
  assert.equal(more[3]!.item, steps.at(-1)!.item);
  await finishSteps(app, pack, more);
});

test('a ride tells apart what was new and what was met before', async (t) => {
  const { app, pass } = await locked(t, { state: ready({ lines: { japanese: { cards: { 'あ': markKnown(new Date(2026, 11, 1)) }, stop: 0, step: 0, rides: 1, placed: false } } }) });
  const { steps, pack } = await app.startRide();
  await finishSteps(app, pack, steps);
  pass(420);
  const { items } = (await app.snapshot()).result!;
  assert.deepEqual(items.filter((item) => !item.fresh).map((item) => item.id), ['あ']);
});

test('an item missed before a restart stays missed, though answered right after it', async (t) => {
  const made = await locked(t);
  const { steps, pack } = await made.app.startRide();
  const first = steps.findIndex((step) => step.type === 'meaning');
  const missed = steps[first]!.item;
  await finishSteps(made.app, pack, steps.slice(0, first));
  await made.app.answer(steps[first]!.key, 'no such sound');

  const app = await made.create();
  app.wake();
  const rest = await app.startRide();
  assert.ok(rest.steps.some((step) => step.item === missed && step.type !== 'trace'), 'asked again');
  await finishSteps(app, rest.pack, rest.steps);
  made.pass(420, true, app);
  const { items } = (await app.snapshot()).result!;
  assert.equal(items.find((item) => item.id === missed)!.missed, true);
});

/** Three characters known, あ missed at this time. */
const missedAt = (at: Date): AppState => ready({
  days: { [TODAY]: { status: 'done' } },
  lines: { japanese: { cards: { 'あ': grade(undefined, false, at), 'い': markKnown(new Date(2026, 11, 1)), 'う': markKnown(new Date(2026, 11, 1)) }, stop: 1, step: 0, rides: 3, placed: false } },
});

for (const [when, at, missed] of [
  ['earlier the same day', new Date(MORNING - 3_600_000), true],
  ['on an earlier day', new Date(2026, 11, 1), false],
] as const) {
  test(`an item missed ${when} and right in an extra ride is ${missed ? 'still' : 'not'} missed`, async (t) => {
    const { app } = await setup(t, { state: missedAt(at) });
    const { steps, pack } = await app.startRide();
    const asked = [...steps];
    await finishSteps(app, pack, steps);
    // What is not due yet may come only with a later helping.
    for (let call = 0; call < 5 && !asked.some((step) => step.item === 'あ'); call++) {
      const more = await app.more();
      asked.push(...more);
      await finishSteps(app, pack, more);
    }
    assert.ok(asked.some((step) => step.item === 'あ'), JSON.stringify(asked));
    const { items } = (await app.endRide()).result!;
    assert.equal(items.find((item) => item.id === 'あ')!.missed, missed);
  });
}

test('a long ride tells all of its items, about forty of them', async (t) => {
  const { app, pass, saved } = await locked(t, { state: ready({ settings: { ...newState('japanese').settings, minutes: 10 } }) });
  const { steps, pack } = await app.startRide();
  await finishSteps(app, pack, steps);
  for (let stop = 1; stop < 5; stop++) await finishSteps(app, pack, await app.more());
  const graded = Object.keys((await saved()).lines.japanese!.cards);
  assert.ok(graded.length >= 40, String(graded.length));
  pass(600);
  const { items } = (await app.snapshot()).result!;
  assert.deepEqual(items.map((item) => item.id).sort(), graded.sort());
});

test('a ride that ran out of time or of things to do is complete, one ended early is not', async (t) => {
  const timed = await locked(t);
  const ride = await timed.app.startRide();
  await finishSteps(timed.app, ride.pack, ride.steps);
  await finishSteps(timed.app, ride.pack, (await timed.app.more()).slice(0, 3));
  timed.pass(420);
  const { result, line } = await timed.app.snapshot();
  assert.deepEqual([result!.complete, result!.moved, result!.early, result!.reached], [true, true, true, ['hiragana-a']]);
  assert.deepEqual(line.place, { stop: 'hiragana-ka', done: 3, of: allStops(japanese)[1]!.steps.length });

  const free = await setup(t, { state: ready({ days: { [TODAY]: { status: 'done' } } }) });
  await free.app.startRide();
  const ended = (await free.app.endRide()).result!;
  assert.deepEqual([ended.complete, ended.extra, ended.moved, ended.items], [false, true, false, []]);
});

for (const status of ['welcome', 'left-early'] as const) {
  test(`a complete ride on a ${status} day marks it ridden, and the next one that day is extra`, async (t) => {
    const { app, pass, saved, calls } = await setup(t, { state: ready({ days: { [TODAY]: { status } } }) });
    const { steps, pack } = await app.startRide();
    await finishSteps(app, pack, steps);
    pass(420);
    const first = await app.snapshot();
    assert.deepEqual([first.result!.complete, first.result!.extra, first.result!.opensPc], [true, false, false]);
    assert.deepEqual((await saved()).days, { [TODAY]: { status: 'done' } });
    assert.equal(first.week[2]!.state, 'done');
    // Nothing is locked or opened by it.
    assert.deepEqual(calls, ['time-up']);

    await app.startRide();
    assert.equal((await app.endRide()).result!.extra, true);
  });

  test(`a ride ended early on a ${status} day leaves the day as it was`, async (t) => {
    const { app, saved } = await setup(t, { state: ready({ days: { [TODAY]: { status } } }) });
    const { steps, pack } = await app.startRide();
    await finishSteps(app, pack, steps.slice(0, 2));
    const { result } = await app.endRide();
    assert.deepEqual([result!.complete, result!.extra, result!.moved], [false, false, true]);
    assert.deepEqual((await saved()).days, { [TODAY]: { status } });
    await app.startRide();
    assert.equal((await app.endRide()).result!.extra, false);
  });
}

test('a complete ride taken before any lock came is the ride of its day, and the PC does not lock again', async (t) => {
  const { app, pass, saved, calls } = await setup(t, { state: ready() });
  const { steps, pack } = await app.startRide();
  await finishSteps(app, pack, steps);
  pass(420);
  assert.deepEqual((await saved()).days, { [TODAY]: { status: 'done' } });
  app.wake();
  assert.deepEqual(calls, ['time-up']);
});

test('a ride taken before any lock came and ended early leaves the day due', async (t) => {
  const { app, calls } = await setup(t, { state: ready() });
  await app.startRide();
  await app.endRide();
  app.wake();
  assert.deepEqual(calls, ['lock', 'changed']);
});

test('a free ride over 04:00 is the ride of the day it began, and the new day is still due', async (t) => {
  const made = await setup(t, { state: ready({ days: { [TODAY]: { status: 'welcome' } } }) });
  made.time.ms = new Date(2026, 11, 24, 3, 58).getTime();
  await made.app.startRide();
  made.pass(420);
  assert.equal((await made.app.snapshot()).result!.complete, true);
  assert.deepEqual((await made.saved()).days, { [TODAY]: { status: 'done' } });
  made.app.wake();
  assert.ok(made.calls.includes('lock'));
});

test('each start puts the startup entry right, only when the app is to start with Windows', async (t) => {
  const settings = { ...newState('japanese').settings, startWithWindows: true };
  const on = await setup(t, { state: ready({ settings }) });
  on.app.keepStartup();
  assert.deepEqual(on.calls, ['startup kept']);
  const off = await setup(t, { state: ready() });
  off.app.keepStartup();
  assert.deepEqual(off.calls, []);
  on.host.keepStartup = () => { throw new Error('refused'); };
  assert.doesNotThrow(() => on.app.keepStartup());
});

test('past the last stop there is no place, and a practice ride moves nothing', async (t) => {
  const stops = allStops(japanese);
  const state = ready({ lines: { japanese: { cards: {}, stop: stops.length - 1, step: 0, rides: 40, placed: false } } });
  const { app, pass } = await locked(t, { state });
  const { steps, pack } = await app.startRide();
  await finishSteps(app, pack, steps);
  pass(420);
  const last = await app.snapshot();
  assert.deepEqual(last.line.place, { stop: '', done: 0, of: 0 });
  assert.deepEqual([last.result!.reached, last.result!.moved], [[stops.at(-1)!.id], false]);
  assert.ok(last.line.stops.every((stop) => stop.state === 'did'));

  await app.openPc();
  await app.startRide();
  assert.deepEqual((await app.snapshot()).practice, true);
  const practised = (await app.endRide()).result!;
  assert.deepEqual([practised.reached, practised.moved], [[], false]);
});

test('an old save loads, with its days and rides as they were', async (t) => {
  const days: AppState['days'] = { '2026-12-21': { status: 'left-early' }, '2026-12-22': { status: 'welcome' } };
  const state = ready({ days, lines: { japanese: { cards: {}, stop: 1, step: 4, rides: 3, placed: false } } });
  const { app } = await setup(t, { state });
  const snapshot = await app.snapshot();
  assert.deepEqual([snapshot.phase, snapshot.line.rides, snapshot.line.place], ['free', 3, { stop: 'hiragana-ka', done: 4, of: allStops(japanese)[1]!.steps.length }]);
});

test('a ride taken while free changes no day and opens nothing', async (t) => {
  const { app, pass, calls, saved, time } = await setup(t, { state: ready({ days: { [TODAY]: { status: 'done' } } }) });
  app.wake();
  const { secondsLeft, steps, pack } = await app.startRide();
  assert.deepEqual([secondsLeft, (await app.snapshot()).locked], [420, false]);
  await app.setSettings({ sounds: false });
  await finishSteps(app, pack, steps.slice(0, 2));
  const snapshot = await app.endRide();
  assert.deepEqual([snapshot.phase, snapshot.result!.opensPc, snapshot.result!.early], ['arrived', false, false]);
  await app.openPc();
  assert.equal((await app.snapshot()).phase, 'free');

  await app.startRide();
  pass(420);
  assert.equal((await app.snapshot()).phase, 'arrived');
  pass(30);
  assert.deepEqual(calls, ['time-up']);
  assert.deepEqual((await saved()).days, { [TODAY]: { status: 'done' } });

  // Left running into the next morning, it makes way for the lock.
  await app.startRide();
  time.ms += 86_400_000;
  app.wake();
  assert.equal((await app.snapshot()).phase, 'due');
});

test('a skip opens the PC by main’s own timer, 900 ms later, two a week', async (t) => {
  const { app, calls, time, saved } = await locked(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const snapshot = await app.skip();
  assert.deepEqual([snapshot.phase, snapshot.locked, snapshot.skipsLeft, snapshot.week[2]!.state], ['free', false, 1, 'skipped']);
  t.mock.timers.tick(899);
  assert.deepEqual(calls, ['lock', 'changed']);
  t.mock.timers.tick(1);
  assert.deepEqual(calls, ['lock', 'changed', 'open']);
  await assert.rejects(app.skip());
  time.ms += 86_400_000;
  app.wake();
  await app.skip();
  time.ms += 86_400_000;
  app.wake();
  await assert.rejects(app.skip(), /skips/);
  assert.equal((await app.snapshot()).locked, true);
  assert.equal((await saved()).skipDays.length, 2);
});

/** A locked PC, just skipped, with the timer in the test's hand. */
async function skipping(t: TestContext) {
  const made = await locked(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await made.app.skip();
  assert.equal(made.opened(), 0);
  return made;
}

test('until a skip has opened the PC there is no ride, second skip or other line', async (t) => {
  const { app, opened } = await skipping(t);
  await assert.rejects(app.startRide(), /Open the PC first/);
  await assert.rejects(app.skip());
  await assert.rejects(app.setLine('spanish'), /Open the PC first/);
  t.mock.timers.tick(900);
  assert.equal(opened(), 1);
  await app.setLine('spanish');
  await app.startRide();
});

test('a skip still opens the PC when the save fails', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { app, store, opened } = await locked(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  store.save = () => Promise.reject(new Error('disk full'));
  await app.skip();
  t.mock.timers.tick(900);
  assert.equal(opened(), 1);
});

test('a skip still opens the PC when Windows says it is ending', async (t) => {
  const { app, opened } = await skipping(t);
  await app.systemEnding();
  t.mock.timers.tick(900);
  assert.equal(opened(), 1);
});

test('a skip still opens the PC when a wake comes in between', async (t) => {
  const { app, opened } = await skipping(t);
  await app.systemEnding();
  app.wake();
  t.mock.timers.tick(900);
  assert.equal(opened(), 1);
});

test('Close or Open My PC after a skip opens the PC once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const call of ['close', 'openPc'] as const) {
    const { app, opened } = await locked(t);
    await app.skip();
    await app[call]();
    assert.equal(opened(), 1, call);
    t.mock.timers.tick(1000);
    assert.equal(opened(), 1, call);
  }
});

test('a wake on a new day opens the skipped one first, and never undoes the new lock', async (t) => {
  const { app, calls, time } = await skipping(t);
  calls.length = 0;
  time.ms += 86_400_000;
  app.wake();
  assert.deepEqual(calls, ['open', 'lock', 'changed']);
  t.mock.timers.tick(2000);
  assert.deepEqual(calls, ['open', 'lock', 'changed']);
  assert.equal((await app.snapshot()).locked, true);
});

test('a new line drops the last ride’s result, and is refused while that ride has yet to open the PC', async (t) => {
  const { app, pass, opened } = await locked(t);
  await app.startRide();
  pass(420);
  assert.equal((await app.snapshot()).result!.opensPc, true);
  await assert.rejects(app.setLine('spanish'), /Open the PC first/);
  pass(60, false);
  assert.equal(opened(), 1);
  assert.equal((await app.snapshot()).phase, 'arrived');
  assert.equal((await app.setLine('japanese')).phase, 'arrived', 'the same line again changes nothing');
  const snapshot = await app.setLine('spanish');
  assert.deepEqual([snapshot.phase, snapshot.result], ['free', undefined]);
});

test('a stop named after a single sign is read as that sign is', async (t) => {
  const { app } = await setup(t, { state: ready() });
  const signs = (await app.snapshot()).line;
  assert.deepEqual([signs.stops[0]!.reading, signs.stops[1]!.reading], ['a', 'ka']);
  const names = (await app.setLine('spanish')).line;
  assert.equal(names.stops[0]!.reading, undefined);
});

test('settings are clamped, and the startup entry is touched only when it changes', async (t) => {
  const { app, calls, saved } = await setup(t, { state: ready() });
  assert.equal((await app.setSettings({ minutes: 2 })).settings.minutes, 5);
  assert.equal((await app.setSettings({ minutes: Number.NaN, startWithWindows: false })).settings.minutes, 5);
  assert.deepEqual(calls, []);
  await app.setSettings({ startWithWindows: true });
  await app.setSettings({ startWithWindows: true, sounds: false });
  assert.deepEqual(calls, ['startup true']);
  assert.deepEqual((await saved()).settings, { minutes: 5, startWithWindows: true, sounds: false, ui: 'en' });
});

test('the line can be changed, and progress on a line whose pack is gone is kept', async (t) => {
  const progress = { cards: {}, stop: 2, step: 0, rides: 5, placed: false };
  const state = ready({ line: 'gone', lines: { gone: progress } });
  const { app, saved } = await setup(t, { state });
  assert.equal((await app.snapshot()).line.manifest.id, 'japanese');
  await app.setSettings({ sounds: false });
  assert.deepEqual([(await saved()).line, (await saved()).lines.gone], ['gone', progress]);
  await assert.rejects(app.setLine('gone'));
  assert.equal((await app.setLine('spanish')).line.manifest.id, 'spanish');
  assert.equal((await saved()).line, 'spanish');
});

test('a snapshot shows the week, the lines, the stops, the place and the words met', async (t) => {
  const days: AppState['days'] = { '2026-12-21': { status: 'done' } };
  const { app, pass } = await locked(t, { state: ready({ days }) });
  const { steps, pack } = await app.startRide();
  await finishSteps(app, pack, steps);
  pass(420);
  const snapshot = await app.snapshot();
  assert.deepEqual(snapshot.week.map((day) => day.state), ['done', 'missed', 'done', 'later', 'later', 'later', 'later']);
  assert.deepEqual(snapshot.lines[1], { id: 'spanish', name: 'Spanish Line', glyph: 'ñ', lang: 'es', colour: '#ff8a5c', rides: 0, plannedRides: 40, stops: 22, paper: '#e4eef5', hatch: 'rgba(30,90,140,.11)' });
  assert.equal(snapshot.line.stops.length, allStops(japanese).length);
  assert.deepEqual(snapshot.line.stops[0], { id: 'hiragana-a', unit: japanese.units[0]!.name, name: 'あ', title: 'The five vowels', summary: allStops(japanese)[0]!.summary, state: 'did', reading: 'a', signs: [...'あいうえお'].map((text, i) => ({ text, reading: 'aiueo'[i] })), words: 5 });
  assert.deepEqual(snapshot.line.place, { stop: 'hiragana-ka', done: 0, of: allStops(japanese)[1]!.steps.length });
  assert.equal(snapshot.line.words.length, allStops(japanese)[0]!.items.length);
  assert.deepEqual(snapshot.line.words[0], { id: 'あ', text: 'あ', reading: 'a', meaning: japanese.items['あ']!.meaning, kind: 'character', strength: 1, comesBack: { days: 2, date: '2026-12-25' }, reviewed: false });
});

test('what callers are given is a copy', async (t) => {
  const { app } = await locked(t);
  const first = await app.snapshot();
  first.settings.minutes = 99;
  first.line.manifest.theme.colour = 'red';
  const ride = await app.startRide();
  const key = ride.steps[0]!.key;
  ride.steps[0]!.key = 'other';
  ride.steps.length = 0;
  ride.pack.items = {};
  await app.traced(key, true);
  const second = await app.snapshot();
  assert.equal(second.settings.minutes, 7);
  assert.equal(second.line.manifest.theme.colour, japanese.manifest.theme.colour);
});

test('a failed save throws nothing into the ride, and the next save catches up', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const { app, store, pass, saved, opened } = await locked(t);
  const save = store.save.bind(store);
  store.save = () => Promise.reject(new Error('disk full'));
  const { steps } = await app.startRide();
  await app.traced(steps[0]!.key, true);
  pass(420);
  assert.equal((await app.snapshot()).locked, false);
  pass(60, false);
  assert.equal(opened(), 1);
  assert.ok(errors.mock.callCount() > 0);
  store.save = save;
  await app.setSettings({ sounds: false });
  assert.equal((await saved()).days[TODAY]!.status, 'done');
  assert.equal((await saved()).lines.japanese!.step, 1);
});

test('a skip and a ride unlock even when the disk never answers', async (t) => {
  const skipped = await locked(t);
  skipped.store.save = () => new Promise(() => {});
  t.mock.timers.enable({ apis: ['setTimeout'] });
  void skipped.app.skip();
  t.mock.timers.tick(900);
  assert.equal(skipped.opened(), 1);

  const { app, store, pass, opened } = await locked(t);
  store.save = () => new Promise(() => {});
  const { steps } = await app.startRide();
  void app.traced(steps[0]!.key, true);
  pass(480);
  assert.equal((await app.snapshot()).locked, false);
  assert.equal(opened(), 1);
});

for (const [what, breakIt] of [
  ['the ride cannot be built', async (app: AppService, pack: Pack) => { pack.units = null as never; await assert.rejects(app.startRide()); }],
  ['the screen cannot be given its data', async (app: AppService, pack: Pack) => { pack.units = null as never; await assert.rejects(app.snapshot()); }],
  ['an answer cannot be judged', async (app: AppService, pack: Pack) => {
    const { steps } = await app.startRide();
    for (const step of steps.slice(0, 5)) await app.traced(step.key, true);
    pack.items = {};
    await assert.rejects(app.answer(steps[5]!.key, 'a'));
  }],
] as const) {
  test(`the PC opens when ${what}`, async (t) => {
    t.mock.method(console, 'error', () => {});
    const pack = structuredClone(japanese);
    const { app, opened, saved, calls } = await locked(t, { packs: [pack] });
    await breakIt(app, pack);
    assert.equal(opened(), 1);
    calls.length = 0;
    app.wake();
    assert.deepEqual(calls, [], 'the broken day is not locked again');
    assert.equal((await saved()).days[TODAY]!.status, 'left-early');
  });
}

test('a window that cannot be locked leaves the PC open', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { app, host, opened } = await setup(t, { state: ready() });
  host.showLocked = () => { throw new Error('no window'); };
  app.wake();
  assert.equal(opened(), 1);
  await app.openPc();
});

test('a free ride that fails is dropped, and the screen is told', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { app, calls, pass, opened } = await setup(t, { state: ready() });
  await app.startRide();
  t.mock.method(RideClock.prototype, 'tick', () => { throw new Error('broken clock'); });
  pass(3);
  assert.deepEqual(calls, ['changed']);
  assert.equal((await app.snapshot()).phase, 'free');
  assert.equal(opened(), 0);
});

test('a host that fails does not stop the app', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { app, host, pass } = await locked(t);
  host.send = () => { throw new Error('gone'); };
  host.openPc = () => { throw new Error('gone'); };
  host.setStartup = () => { throw new Error('gone'); };
  await app.startRide();
  pass(480);
  assert.equal((await app.snapshot()).locked, false);
  await app.setSettings({ startWithWindows: true });
});

test('a damaged state file never locks without a way out', async (t) => {
  const { dir } = await setup(t);
  await writeFile(join(dir, 'state.json'), '{"broken');
  const { app, calls } = await setup(t, { dir });
  app.wake();
  assert.deepEqual([calls, (await app.snapshot()).phase], [[], 'welcome']);
});

test('a ride that runs past 04:00 stays the ride of the day it began', async (t) => {
  const { app, time, pass, saved } = await setup(t, { state: ready() });
  time.ms = new Date(2026, 11, 23, 3, 58).getTime();
  app.wake();
  const { steps } = await app.startRide();
  pass(150);
  await assert.rejects(app.skip());
  assert.equal((await app.startRide()).secondsLeft, 270);
  await app.traced(steps[0]!.key, true);
  pass(270);
  const { days, skipDays } = await saved();
  assert.deepEqual([days['2026-12-22']!.status, days[TODAY], skipDays], ['done', undefined, []]);
});

/** A state whose two cards were last reviewed after the day the tests take place, as a clock error leaves them. */
function aheadOfTheClock(): AppState {
  const cards = Object.fromEntries(['あ', 'い'].map((id) => [id, { ...markKnown(new Date(2031, 0, 1)), due: new Date(2026, 11, 1).toISOString() }]));
  return ready({ lines: { japanese: { cards, stop: 1, step: 0, rides: 3, placed: false } } });
}

for (const [what, days] of [['a locked ride', {}], ['a free ride', { [TODAY]: { status: 'done' } }]] as const) {
  test(`cards dated after the clock are answered as usual in ${what}`, async (t) => {
    const { app, saved, opened } = await setup(t, { state: { ...aheadOfTheClock(), days: { ...days } } });
    app.wake();
    const { steps, pack } = await app.startRide();
    assert.deepEqual(steps.slice(0, 2).map((step) => step.review), [true, true]);
    await finishSteps(app, pack, steps.slice(0, 2));
    assert.equal(opened(), 0);
    assert.equal((await app.snapshot()).phase, 'riding');
    const { cards } = (await saved()).lines.japanese!;
    assert.deepEqual([Object.keys(cards), cards['あ']!.lastCorrect], [['あ', 'い'], true]);
  });
}

test('a state file that cannot be read stops the app being made, so nothing locks', async (t) => {
  t.mock.method(console, 'error', () => {});
  const dir = await mkdtemp(join(tmpdir(), 'fl-app-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'state.json'));
  await assert.rejects(setup(t, { dir }), /Cannot read/);
});

for (const [when, ride] of [['before the ride', false], ['in the middle of a ride', true]] as const) {
  test(`when the host has let go of the lock ${when}, the day ends without another open or lock`, async (t) => {
    const { app, calls, saved, opened, pass } = await locked(t);
    const steps = ride ? (await app.startRide()).steps : [];
    calls.length = 0;
    app.released();
    assert.deepEqual(calls, ['changed']);
    const snapshot = await app.snapshot();
    assert.deepEqual([snapshot.phase, snapshot.locked], ['free', false]);
    assert.equal((await saved()).days[TODAY]!.status, 'left-early');
    if (ride) await assert.rejects(app.traced(steps[0]!.key, true));
    app.wake();
    pass(500);
    await app.openPc();
    app.released();
    assert.deepEqual([calls, opened()], [['changed'], 0]);
  });
}

test('a lock from yesterday that the host let go of does not come back today', async (t) => {
  const { app, time, calls, saved } = await locked(t);
  time.ms += 86_400_000;
  app.released();
  app.wake();
  assert.deepEqual(calls, ['lock', 'changed', 'changed']);
  assert.deepEqual(Object.values((await saved()).days).map((day) => day.status), ['left-early', 'left-early']);
});

test('a host that lets go after a finished ride leaves the day done, and is not told to open', async (t) => {
  const { app, pass, saved, opened } = await locked(t);
  await app.startRide();
  pass(420);
  app.released();
  pass(60);
  await app.openPc();
  assert.equal(opened(), 0);
  assert.equal((await saved()).days[TODAY]!.status, 'done');
  assert.equal((await app.snapshot()).line.rides, 1);
});

test('a host that lets go after a skip is not told to open later', async (t) => {
  const { app, opened } = await skipping(t);
  app.released();
  t.mock.timers.tick(900);
  assert.equal(opened(), 0);
});

test('settings that cannot be saved are refused and left as they were', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { app, store, calls, saved } = await setup(t, { state: ready() });
  const save = store.save;
  store.save = () => Promise.reject(new Error('the disk is full'));
  await assert.rejects(app.setSettings({ minutes: 9, startWithWindows: true }), /could not be saved/);
  const { settings } = await app.snapshot();
  assert.deepEqual([settings.minutes, settings.startWithWindows], [7, false]);
  // Windows is told only of what was kept.
  assert.deepEqual(calls, []);
  store.save = save;
  await app.setSettings({ sounds: false });
  assert.deepEqual((await saved()).settings, { minutes: 7, startWithWindows: false, sounds: false, ui: 'en' });
});

/** Holds every save until the test says how it went: written, or refused. */
function gated(store: Store) {
  const write = store.save.bind(store);
  const waiting: ((ok: boolean) => Promise<void>)[] = [];
  store.save = (state) => {
    const copy = structuredClone(state);
    return new Promise<void>((resolve, reject) => {
      waiting.push(async (ok) => (ok ? write(copy).then(resolve, reject) : reject(new Error('the disk is full'))));
    });
  };
  return {
    held: () => waiting.length,
    async answer(ok: boolean) {
      while (waiting.length === 0) await setImmediate();
      await waiting.shift()!(ok);
    },
  };
}

/** What each of these calls came to. */
const outcomes = async (calls: Promise<unknown>[]) => (await Promise.allSettled(calls)).map((each) => each.status === 'fulfilled');

test('overlapping changes that all fail leave what was saved', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { app, store, calls, saved } = await setup(t, { state: ready() });
  const disk = gated(store);
  const asked = [
    app.setSettings({ minutes: 8 }), app.setSettings({ minutes: 9 }),
    app.setSettings({ startWithWindows: true }), app.setSettings({ startWithWindows: false }),
  ];
  const done = outcomes(asked);
  // Switching off what never went on is no change, so it has nothing to fail at but its own save.
  for (let each = 0; each < asked.length; each++) await disk.answer(false);
  assert.deepEqual(await done, [false, false, false, false]);
  const { settings } = await app.snapshot();
  assert.deepEqual([settings.minutes, settings.startWithWindows, calls], [7, false, []]);
  assert.deepEqual((await saved()).settings, { minutes: 7, startWithWindows: false, sounds: true, ui: 'en' });
});

test('overlapping changes start from what the one before left saved', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { app, store, saved } = await setup(t, { state: ready() });
  const disk = gated(store);
  const done = outcomes([app.setSettings({ sounds: false }), app.setSettings({ minutes: 9 })]);
  await setImmediate();
  assert.equal(disk.held(), 1, 'one at a time');
  await disk.answer(false);
  await disk.answer(true);
  assert.deepEqual(await done, [false, true]);
  assert.deepEqual((await saved()).settings, { minutes: 9, startWithWindows: false, sounds: true, ui: 'en' });
});

test('the startup entry is set only once the choice is saved', async (t) => {
  const { app, store, calls } = await setup(t, { state: ready() });
  const disk = gated(store);
  const on = app.setSettings({ startWithWindows: true });
  await setImmediate();
  assert.deepEqual(calls, []);
  await disk.answer(true);
  await on;
  assert.deepEqual(calls, ['startup true']);
});

test('a lock that arrives while a change waits its turn refuses it, and waits for nothing', async (t) => {
  const { app, store, calls, time } = await setup(t, { state: ready() });
  const disk = gated(store);
  const first = app.setSettings({ minutes: 8 });
  const second = app.setSettings({ minutes: 9 });
  const refused = assert.rejects(second, /waits until the ride/);
  await setImmediate();
  time.ms += 86_400_000;
  app.wake();
  assert.deepEqual(calls, ['lock', 'changed']);
  // Both the lock's save and the first change's.
  await disk.answer(true);
  await disk.answer(true);
  await first;
  await refused;
  assert.equal((await app.snapshot()).settings.minutes, 8);
});

test('a release when nothing is locked changes nothing', async (t) => {
  const { app, calls, saved } = await setup(t, { state: ready() });
  app.released();
  assert.deepEqual([calls, (await saved()).days], [[], {}]);
});

test('no ride starts until the PC has been opened after a locked one', async (t) => {
  for (const open of ['by the button', 'by itself']) {
    const { app, pass } = await locked(t);
    await app.startRide();
    pass(420);
    await assert.rejects(app.startRide(), /open/i, open);
    if (open === 'by the button') await app.openPc();
    else pass(60);
    // The result stays on screen after the PC has opened by itself.
    assert.equal((await app.snapshot()).phase, open === 'by itself' ? 'arrived' : 'free');
    assert.equal((await app.startRide()).secondsLeft, 420);
  }
});

test('a shutdown that was called off does not linger', async (t) => {
  for (const ride of [false, true]) {
    const first = await locked(t);
    if (ride) {
      await first.app.startRide();
      first.pass(3);
    }
    await first.app.systemEnding();
    first.app.wake();
    assert.equal((await first.saved()).days[TODAY]!.endedBySystem, undefined);
    if (ride) first.pass(10);
    assert.equal((await first.saved()).days[TODAY]!.endedBySystem, undefined);
    // So closing by force afterwards ends the day.
    const again = await first.create();
    assert.equal((await again.snapshot()).phase, 'free');
    assert.equal((await first.saved()).days[TODAY]!.status, 'left-early');
  }
});

test('a tick that fails opens the PC and throws nothing', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const free of [false, true]) {
    const pack = structuredClone(japanese);
    const state = ready(free ? { days: { [TODAY]: { status: 'done' } } } : {});
    const { app, pass, opened } = await setup(t, { state, packs: [pack] });
    app.wake();
    const { steps } = await app.startRide();
    await app.traced(steps[0]!.key, true);
    pack.items = {};
    pass(425);
    assert.equal(opened(), free ? 0 : 1);
    app.tick();
  }
});

/** Three characters' worth of progress, part way through the second stop. */
const partWay = (days: AppState['days']): AppState =>
  ready({ days, lines: { japanese: { cards: Object.fromEntries(['あ', 'い', 'う'].map((id) => [id, markKnown(new Date(2026, 11, 1))])), stop: 1, step: 2, rides: 3, placed: false } } });
const place = (state: AppState) => [state.lines.japanese!.stop, state.lines.japanese!.step];

for (const status of ['done', 'skipped'] as const) {
  test(`an extra ride on a ${status} day grades reviews and practice, and never moves the course on`, async (t) => {
    const { app, time, saved } = await setup(t, { state: partWay({ [TODAY]: { status } }) });
    const before = (await saved()).lines.japanese!.cards['あ'];
    const { steps, pack } = await app.startRide();
    assert.ok(steps.length > 0 && steps.every((step) => step.review), JSON.stringify(steps));
    assert.equal((await app.snapshot()).practice, true);
    await finishSteps(app, pack, steps);
    for (let call = 0; call < 3; call++) {
      const more = await app.more();
      assert.ok(more.length > 0 && more.every((step) => step.review), JSON.stringify(more));
      await finishSteps(app, pack, more);
      time.ms += 1000;
    }
    const snapshot = await app.endRide();
    assert.deepEqual([snapshot.result!.reached, snapshot.result!.extra], [[], true]);
    const extra = await saved();
    assert.deepEqual(place(extra), [1, 2]);
    assert.notDeepEqual(extra.lines.japanese!.cards['あ'], before);

    // The next morning's locked ride starts where the course was.
    time.ms += 86_400_000;
    app.wake();
    const next = await app.startRide();
    assert.equal(next.steps.find((step) => !step.review)!.key, `stop:${allStops(japanese)[1]!.id}:2`);
    assert.equal((await app.snapshot()).practice, undefined);
  });
}

test('an extra ride after a skip taken today leaves the course where it was', async (t) => {
  const { app, saved } = await locked(t, { state: partWay({}) });
  await app.skip();
  await app.openPc();
  const { steps, pack } = await app.startRide();
  assert.ok(steps.every((step) => step.review));
  await finishSteps(app, pack, steps);
  await finishSteps(app, pack, await app.more());
  assert.deepEqual(place(await saved()), [1, 2]);
});

for (const status of ['welcome', 'left-early'] as const) {
  test(`a free ride on a ${status} day still moves on`, async (t) => {
    const { app, saved } = await setup(t, { state: partWay({ [TODAY]: { status } }) });
    const { steps, pack } = await app.startRide();
    assert.equal((await app.snapshot()).practice, undefined);
    await finishSteps(app, pack, steps);
    assert.deepEqual(place(await saved()), [2, 0]);
  });
}

test('with nothing to practise yet, an extra ride gives the stop rather than nothing', async (t) => {
  const { app } = await setup(t, { state: ready({ days: { [TODAY]: { status: 'skipped' } } }) });
  const { steps } = await app.startRide();
  assert.equal(steps.length, allStops(japanese)[0]!.steps.length);
  assert.equal((await app.snapshot()).practice, undefined);
});

/** A locked ride begun at this hour and minute of 23 December, or of the small hours before it. */
async function rideAt(t: TestContext, hours: number, minutes: number) {
  const made = await setup(t, { state: ready() });
  made.time.ms = new Date(2026, 11, 23, hours, minutes).getTime();
  made.app.wake();
  await made.app.startRide();
  made.pass(60);
  made.calls.length = 0;
  return made;
}

test('a locked ride someone is at stays when the PC is unlocked just after 04:00', async (t) => {
  const { app, time, pass, saved, calls } = await rideAt(t, 3, 57);
  time.ms = new Date(2026, 11, 23, 4, 1).getTime();
  app.wake();
  app.activity();
  app.wake();
  assert.deepEqual(calls, []);
  assert.equal((await app.snapshot()).phase, 'riding');
  pass(361);
  const { days } = await saved();
  assert.deepEqual([days['2026-12-22']!.status, days[TODAY]], ['done', undefined]);
});

test('a ride left alone for hours and taken up again before 04:00 is still in use after it', async (t) => {
  const { app, time, calls } = await rideAt(t, 1, 0);
  time.ms = new Date(2026, 11, 23, 3, 55).getTime();
  app.activity();
  time.ms = new Date(2026, 11, 23, 4, 1).getTime();
  app.wake();
  assert.deepEqual(calls, []);
});

for (const [what, inputFirst] of [['the wake comes first', false], ['input comes before the wake', true]] as const) {
  test(`a locked ride left overnight makes way for the new day’s lock, also when ${what}`, async (t) => {
    const { app, time, saved, calls } = await rideAt(t, 23, 0);
    time.ms = new Date(2026, 11, 24, 8).getTime();
    if (inputFirst) app.activity();
    app.wake();
    assert.deepEqual(calls, ['lock', 'changed']);
    assert.equal((await app.snapshot()).phase, 'due');
    assert.equal((await saved()).days['2026-12-24']!.status, 'partial');
  });
}

test('a welcome that cannot be saved is refused, sets no startup entry, and can be finished again', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { app, store, calls, saved } = await setup(t);
  let { step, pack } = await app.placementStart('spanish');
  for (let asked = 0; step; asked++) ({ step } = await app.placementAnswer(asked < 2 ? (rightAnswer(pack, step) as string) : null));
  const save = store.save;
  store.save = () => Promise.reject(new Error('the disk is full'));
  const choices = { minutes: 9, startWithWindows: true, place: true };
  await assert.rejects(app.finishWelcome(choices), /could not be saved/);
  const snapshot = await app.snapshot();
  assert.deepEqual([snapshot.phase, snapshot.settings.minutes, snapshot.settings.startWithWindows], ['welcome', 7, false]);
  assert.deepEqual(calls, []);

  store.save = save;
  await app.finishWelcome(choices);
  assert.deepEqual(calls, ['startup true']);
  const state = await saved();
  assert.deepEqual([state.line, state.lines.spanish!.stop, state.settings.minutes, state.days], ['spanish', 1, 9, { [TODAY]: { status: 'welcome' } }]);
});

test('the welcome sets the startup entry only once it is saved', async (t) => {
  const { app, store, calls } = await setup(t);
  const disk = gated(store);
  const done = app.finishWelcome({ minutes: 7, startWithWindows: true, place: false });
  await setImmediate();
  assert.deepEqual(calls, []);
  await disk.answer(true);
  await done;
  assert.deepEqual(calls, ['startup true']);
});

// The interface language

const courses = await Promise.all(['japanese', 'spanish'].map((name) => readCoursePack(join(import.meta.dirname, '..', 'packs', name), () => {})));
const turkish = courses[0]!.texts.tr!;

test('a new install takes Turkish from a Turkish system, and an existing one stays English', async (t) => {
  const fresh = await setup(t, { courses, locale: 'tr-TR' });
  const first = await fresh.app.snapshot();
  assert.deepEqual([first.settings.ui, first.line.manifest.lineName, first.lines.map((line) => line.name)], ['tr', 'Japonca Hattı', ['Japonca Hattı', courses[1]!.texts.tr!.manifest.lineName]]);
  const other = await setup(t, { courses, locale: 'de-DE' });
  assert.equal((await other.app.snapshot()).settings.ui, 'en');
  const state = ready();
  delete (state.settings as { ui?: string }).ui;
  const old = await setup(t, { courses, locale: 'tr-TR', state });
  assert.equal((await old.app.snapshot()).settings.ui, 'en');
});

test('a course for speakers of one language comes last, and is offered in that language or while it is the line', async (t) => {
  const some = await readCoursePack(join(import.meta.dirname, '..', 'packs', 'english'), () => {});
  const { app } = await setup(t, { courses: [some, ...courses], state: ready() });
  const ids = async (snapshot: ReturnType<typeof app.snapshot>) => (await snapshot).lines.map((line) => line.id);
  assert.deepEqual(await ids(app.snapshot()), ['japanese', 'spanish']);
  assert.deepEqual(await ids(app.setSettings({ ui: 'tr' })), ['japanese', 'spanish', 'english']);
  await app.setLine('english');
  assert.deepEqual(await ids(app.setSettings({ ui: 'en' })), ['japanese', 'spanish', 'english']);
  assert.deepEqual(await ids(app.setLine('japanese')), ['japanese', 'spanish']);
  // A new install never starts on it.
  const fresh = await setup(t, { courses: [some, ...courses], locale: 'tr-TR' });
  assert.equal((await fresh.app.snapshot()).line.manifest.id, 'japanese');
});

test('changing the interface language changes every text at once and keeps the progress', async (t) => {
  const { app, saved } = await setup(t, { courses, state: ready() });
  const english = await app.snapshot();
  assert.equal(english.line.manifest.lineName, japanese.manifest.lineName);
  const snapshot = await app.setSettings({ ui: 'tr' });
  assert.equal((await saved()).settings.ui, 'tr');
  assert.deepEqual([snapshot.line.manifest.lineName, snapshot.line.stops[0]!.title, snapshot.lines[0]!.name], ['Japonca Hattı', 'Beş ünlü', 'Japonca Hattı']);
  assert.deepEqual(snapshot.line.stops.map((stop) => stop.id), english.line.stops.map((stop) => stop.id));
  assert.equal((await app.placementStart('japanese')).pack.manifest.lineName, 'Japonca Hattı');
  assert.equal((await app.startRide()).pack.items['あ']!.meaning, turkish.items['あ']!.meaning);
});

test('a course without a text in that language stays English', async (t) => {
  const { app } = await setup(t, { locale: 'tr' });
  const snapshot = await app.snapshot();
  assert.deepEqual([snapshot.settings.ui, snapshot.line.manifest.lineName], ['tr', japanese.manifest.lineName]);
});

test('a ride under way keeps the pack it began with, and its arrival is told in the language now chosen', async (t) => {
  const { app } = await setup(t, { courses, state: ready({ days: { [TODAY]: { status: 'done' } } }) });
  const { steps, pack } = await app.startRide();
  await app.setSettings({ ui: 'tr' });
  const again = await app.startRide();
  assert.equal(again.pack.manifest.lineName, japanese.manifest.lineName);
  await finishSteps(app, pack, steps);
  await app.endRide();
  const inTurkish = (await app.snapshot()).result!;
  assert.ok(inTurkish.items.length > 0);
  for (const item of inTurkish.items) assert.equal(item.meaning, turkish.items[item.id]!.meaning);
  const inEnglish = (await app.setSettings({ ui: 'en' })).result!;
  for (const item of inEnglish.items) assert.equal(item.meaning, japanese.items[item.id]!.meaning);
});

test('an arrival after a change of language, and a restart between, show no crash and no mixture', async (t) => {
  const first = await locked(t, { courses });
  const { steps, pack } = await first.app.startRide();
  await first.app.traced(steps[0]!.key, true);
  first.pass(3);
  const second = await setup(t, { courses, dir: first.dir, state: { ...(await first.saved()), settings: { ...(await first.saved()).settings, ui: 'tr' } } });
  second.app.wake();
  const ride = await second.app.startRide();
  assert.equal(ride.pack.manifest.lineName, 'Japonca Hattı');
  assert.equal(pack.manifest.lineName, japanese.manifest.lineName);
  await finishSteps(second.app, ride.pack, ride.steps);
  second.pass(420);
  const snapshot = await second.app.snapshot();
  assert.equal(snapshot.line.manifest.lineName, 'Japonca Hattı');
  assert.deepEqual(snapshot.result!.reached, [allStops(turkish)[0]!.id]);
});
