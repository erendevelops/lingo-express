import { test } from 'node:test';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate, setTimeout } from 'node:timers/promises';
import { newState } from '../src/engine/schedule.ts';
import { grade, markKnown } from '../src/engine/reviews.ts';
import { Store } from '../src/main/store.ts';
import type { AppState } from '../src/shared/types.ts';

const fresh = () => newState('line-a');
/** The parts without which a file is not taken for a saved state. A later field of the same name wins. */
const SHELL = '"version":1,"days":{},"lines":{},"settings":{}';

/** A store in a new folder whose name is not plain ASCII. */
async function folder(t: { after(fn: () => Promise<void>): void }) {
  const root = await mkdtemp(join(tmpdir(), 'fl-store-'));
  const dir = join(root, 'veri klasörü');
  const store = new Store(dir);
  // A save may still be queued when a test ends, and a folder being written to cannot be removed.
  const writes: Promise<void>[] = [];
  const write = store.save.bind(store);
  store.save = (state) => {
    const writing = write(state);
    writes.push(writing);
    return writing;
  };
  t.after(async () => {
    await Promise.allSettled(writes);
    await rm(root, { recursive: true, force: true });
  });
  return { dir, store, read: (name: string) => readFile(join(dir, name), 'utf8') };
}

const sample = (): AppState => ({
  ...fresh(),
  firstRunDone: true,
  settings: { minutes: 9, startWithWindows: true, sounds: false, ui: 'tr' },
  skipDays: ['2026-12-21'],
  days: { '2026-12-22': { status: 'partial', secondsLeft: 100, bootTime: 5, uptime: 7, endedBySystem: true }, '2026-12-21': { status: 'skipped' } },
  lines: { 'line-a': { cards: { one: markKnown(new Date(2026, 11, 1)), two: grade(undefined, false, new Date(2026, 11, 2)) }, stop: 2, step: 3, rides: 4, placed: true } },
});

test('with nothing saved, load gives the fallback', async (t) => {
  const { store } = await folder(t);
  assert.deepEqual(await store.load(fresh), fresh());
});

test('a saved state is loaded unchanged', async (t) => {
  const { store, dir } = await folder(t);
  await store.save(sample());
  assert.deepEqual(await new Store(dir).load(fresh), sample());
});

test('each save keeps the previous state as a backup and leaves no temporary file', async (t) => {
  const { store, dir, read } = await folder(t);
  await store.save(fresh());
  await store.save(sample());
  assert.deepEqual(JSON.parse(await read('state.bak.json')), fresh());
  assert.deepEqual((await readdir(dir)).sort(), ['state.bak.json', 'state.json']);
});

test('a save without waiting is on disk at once, with the backup kept and no temporary file', async (t) => {
  const { store, dir, read } = await folder(t);
  await store.save(fresh());
  store.saveNow(sample());
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')), sample());
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'state.bak.json'), 'utf8')), fresh());
  await store.save(sample());
  assert.deepEqual((await readdir(dir)).sort(), ['state.bak.json', 'state.json']);
  assert.deepEqual(JSON.parse(await read('state.json')), sample());
});

test('a save without waiting is not overtaken by an older one under way', async (t) => {
  const { store, read } = await folder(t);
  await store.save(fresh());
  const older = store.save(fresh());
  // Let the older save get as far as the disk.
  await setTimeout(1);
  store.saveNow(sample());
  await older;
  await store.save(sample());
  assert.deepEqual(JSON.parse(await read('state.json')), sample());

  const another = store.save(fresh());
  store.saveNow(sample());
  await another;
  // saveNow queued its own state again, behind the older one.
  await setTimeout(500);
  assert.deepEqual(JSON.parse(await read('state.json')), sample());
});

test('a save without waiting works before the folder exists', async (t) => {
  const { store, read } = await folder(t);
  store.saveNow(sample());
  assert.deepEqual(JSON.parse(await read('state.json')), sample());
});

/** A store whose first wait between tries is held until the test lets it go. Every later one is over at once. */
async function held(t: { after(fn: () => Promise<void>): void }) {
  const made = await folder(t);
  const waits: (() => void)[] = [];
  let first = true;
  const store = new Store(made.dir, () => {
    if (!first) return Promise.resolve();
    first = false;
    return new Promise<void>((resolve) => void waits.push(resolve));
  });
  await store.save(fresh());
  // A folder where a save wants to write its file: it fails until this is gone.
  const blocker = join(made.dir, 'state.tmp.json');
  await mkdir(blocker);
  return {
    ...made, store,
    free: () => rm(blocker, { recursive: true }),
    async waiting() {
      while (waits.length === 0) await setImmediate();
      return waits[0]!;
    },
  };
}

const older = (): AppState => ({ ...sample(), skipDays: ['2026-12-01'] });

test('a write that another program gets in the way of for a moment still lands', async (t) => {
  const { store, read, free, waiting } = await held(t);
  const saving = store.save(sample());
  const go = await waiting();
  await free();
  go();
  await saving;
  assert.deepEqual(JSON.parse(await read('state.json')), sample());
});

test('a save waiting to try again gives way to saveNow, and never lands on top of it', async (t) => {
  const { store, dir, read, free, waiting } = await held(t);
  const saving = store.save(older());
  const go = await waiting();
  // Written beside the folder that is in the way, so it lands at once.
  store.saveNow(sample());
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')), sample());
  await free();
  const landed: string[] = [];
  go();
  await saving;
  landed.push(await read('state.json'), await read('state.bak.json'));
  for (const each of landed) assert.deepEqual(JSON.parse(each).skipDays, sample().skipDays);
});

test('a save that gave way to a newer one counts as saved when that one lands', async (t) => {
  const { store, read, free, waiting } = await held(t);
  const first = store.save(older());
  const go = await waiting();
  const second = store.save(sample());
  await free();
  go();
  await Promise.all([first, second]);
  assert.deepEqual(JSON.parse(await read('state.json')), sample());
});

test('a save that gave way to a newer one fails when that one does', async (t) => {
  const { store, read, waiting } = await held(t);
  const first = store.save(older());
  const go = await waiting();
  const second = store.save(sample());
  const done = Promise.allSettled([first, second]);
  go();
  assert.deepEqual((await done).map((each) => each.status), ['rejected', 'rejected']);
  assert.deepEqual(JSON.parse(await read('state.json')), fresh());
});

test('two saves at once leave valid JSON, with the last one on top', async (t) => {
  const { store, read } = await folder(t);
  const big = sample();
  for (let day = 0; day < 500; day++) big.days[new Date(Date.UTC(2025, 0, day)).toISOString().slice(0, 10)] = { status: 'done' };
  await Promise.all([store.save(big), store.save(sample()), store.save(fresh())]);
  assert.deepEqual(JSON.parse(await read('state.json')), fresh());
  assert.deepEqual(JSON.parse(await read('state.bak.json')), sample());
});

test('save writes what the state was at the moment of the call', async (t) => {
  const { store, read } = await folder(t);
  const state = fresh();
  const saving = store.save(state);
  state.firstRunDone = true;
  await saving;
  assert.equal(JSON.parse(await read('state.json')).firstRunDone, false);
});

test('a failed save rejects, and the next one still works', async (t) => {
  const { store, dir, read } = await folder(t);
  await writeFile(dir, 'a file where the folder should be');
  await assert.rejects(store.save(fresh()));
  await rm(dir);
  await store.save(sample());
  assert.deepEqual(JSON.parse(await read('state.json')), sample());
});

for (const [what, damage] of [['broken JSON', '{"version":1,"firstRu'], ['not an object', '[1,2]'], ['empty', '']] as const) {
  test(`a state file that is ${what} is kept aside and the backup is loaded`, async (t) => {
    const { store, dir, read } = await folder(t);
    await store.save(sample());
    await store.save(fresh());
    await writeFile(join(dir, 'state.json'), damage);
    assert.deepEqual(await store.load(fresh), sample());
    assert.equal(await read('state.damaged.json'), damage);
    // Saving again must not put the damaged file over the good backup.
    await store.save(sample());
    assert.deepEqual(JSON.parse(await read('state.bak.json')), sample());
  });
}

test('when both files are damaged the state is fresh, and the newer one is kept aside', async (t) => {
  const { store, dir, read } = await folder(t);
  await mkdir(dir);
  await writeFile(join(dir, 'state.json'), 'newer rubbish');
  await writeFile(join(dir, 'state.bak.json'), 'older rubbish');
  assert.deepEqual(await store.load(fresh), fresh());
  assert.equal(await read('state.damaged.json'), 'newer rubbish');
  assert.equal(await read('state.damaged-2.json'), 'older rubbish');
});

test('every field is repaired to its default', async (t) => {
  const { store, dir } = await folder(t);
  await mkdir(dir);
  const load = async (text: string) => {
    await writeFile(join(dir, 'state.json'), `{${[SHELL, text.slice(1, -1)].filter(Boolean).join()}}`);
    return store.load(fresh);
  };
  assert.deepEqual(await load('{}'), fresh());
  assert.deepEqual(await load('{"firstRunDone":"yes","line":7,"settings":{"minutes":"x","sounds":0},"skipDays":"a"}'), fresh());
  assert.deepEqual(await load('{"line":"__proto__"}'), fresh());
  assert.equal((await load('{"line":"gone"}')).line, 'gone');
  const minutes = async (value: unknown) => (await load(JSON.stringify({ settings: { minutes: value } }))).settings.minutes;
  assert.deepEqual([await minutes(1), await minutes(99), await minutes(-3), await minutes(8.4), await minutes('9'), await minutes(null)], [5, 10, 5, 8, 7, 7]);
  assert.deepEqual((await load('{"skipDays":["2026-12-21",5,"soon","2026-13-45","2026-12-21"]}')).skipDays, ['2026-12-21']);

  const days = await load(`{"days":{
    "2026-12-01":{"status":"done","secondsLeft":-4,"bootTime":"x","endedBySystem":"yes"},
    "2026-12-02":{"status":"partial","secondsLeft":99999,"bootTime":12},
    "2026-12-03":{"status":"won"}, "2026-12-04":null, "today":{"status":"done"},
    "__proto__":{"status":"done"}, "constructor":{"status":"done"}}}`);
  assert.deepEqual(days.days, { '2026-12-01': { status: 'done' }, '2026-12-02': { status: 'partial', secondsLeft: 600, bootTime: 12 } });

  const good = markKnown(new Date(2026, 11, 1));
  const lines = await load(JSON.stringify({
    lines: {
      a: {
        stop: -1, step: 'two', rides: 2.5, placed: 1,
        cards: {
          good,
          noData: { due: good.due, lastCorrect: true },
          emptyData: { ...good, data: {} },
          badDue: { ...good, due: 'soon' },
          badStability: { ...good, data: { ...(good.data as object), stability: -1 } },
          badStatus: { ...good, data: { ...(good.data as object), scheduleStatus: 4 } },
          badDate: { ...good, data: { ...(good.data as object), lastReviewAt: 'once' } },
          constructor: good,
          toString: good,
        },
      },
      b: 'nothing',
      constructor: {},
    },
  }));
  assert.deepEqual(lines.lines, { a: { cards: { good }, stop: 0, step: 0, rides: 0, placed: false } });
});

const IMPLAUSIBLE = {
  'another version': { ...sample(), version: 2 },
  'no version': { ...sample(), version: undefined },
  'no lines': { ...sample(), lines: undefined },
  'days as a list': { ...sample(), days: [] },
  'settings of null': { ...sample(), settings: null },
  'an empty object': {},
};

for (const [what, value] of Object.entries(IMPLAUSIBLE)) {
  test(`a state file with ${what} is kept aside and the backup is loaded`, async (t) => {
    t.mock.method(console, 'error', () => {});
    const { store, dir, read } = await folder(t);
    await store.save(sample());
    await store.save(fresh());
    await writeFile(join(dir, 'state.json'), JSON.stringify(value));
    assert.deepEqual(await store.load(fresh), sample());
    assert.equal(await read('state.damaged.json'), JSON.stringify(value));
  });
}

for (const [what, change] of [
  ['a card', { lines: { a: { cards: { x: { due: 'soon' } } } } }],
  ['all the cards of a line', { lines: { a: { cards: [1] } } }],
  ['a line', { lines: { a: 5 } }],
  ['a day', { days: { someday: { status: 'done' } } }],
  ['a skip', { skipDays: ['soon'] }],
  ['a stop', { lines: { a: { stop: -1, cards: {} } } }],
  ['a step', { lines: { a: { step: 'two', cards: {} } } }],
  ['a ride count', { lines: { a: { rides: 2.5, cards: {} } } }],
] as const) {
  test(`when repair drops ${what}, it is logged and the original is kept`, async (t) => {
    const errors = t.mock.method(console, 'error', () => {});
    const { store, dir, read } = await folder(t);
    const original = JSON.stringify({ ...sample(), ...change });
    await mkdir(dir);
    await writeFile(join(dir, 'state.json'), original);
    assert.equal((await store.load(fresh)).firstRunDone, true);
    assert.ok(errors.mock.callCount() > 0);
    assert.equal(await read('state.damaged.json'), original);
    // Loading it again keeps no second copy of the same thing.
    await store.load(fresh);
    assert.deepEqual((await readdir(dir)).sort(), ['state.damaged.json', 'state.json']);
  });
}

test('a line at its start, with nothing ridden, is no loss', async (t) => {
  const { store, dir } = await folder(t);
  await store.save({ ...sample(), lines: { a: { cards: {}, stop: 0, step: 0, rides: 0, placed: false } } });
  await store.load(fresh);
  assert.deepEqual(await readdir(dir), ['state.json']);
});

test('a repair that drops nothing keeps no copy', async (t) => {
  const { store, dir } = await folder(t);
  await store.save({ ...sample(), skipDays: ['2026-12-21', '2026-12-21'] });
  await store.load(fresh);
  assert.deepEqual(await readdir(dir), ['state.json']);
});

test('damaged copies are numbered up to 5 and never overwritten', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { store, dir, read } = await folder(t);
  await store.save(sample());
  await store.save(sample());
  for (let n = 1; n <= 7; n++) {
    await writeFile(join(dir, 'state.json'), `rubbish ${n}`);
    assert.deepEqual(await store.load(fresh), sample());
  }
  const names = ['state.damaged.json', 'state.damaged-2.json', 'state.damaged-3.json', 'state.damaged-4.json', 'state.damaged-5.json'];
  assert.deepEqual(await Promise.all(names.map(read)), [1, 2, 3, 4, 5].map((n) => `rubbish ${n}`));
  assert.deepEqual((await readdir(dir)).sort(), [...names, 'state.bak.json'].sort());
});

test('a card dated after the real clock is kept', async (t) => {
  const { store } = await folder(t);
  const state = sample();
  state.lines['line-a']!.cards = { later: markKnown(new Date(2099, 0, 1)) };
  await store.save(state);
  assert.deepEqual(await store.load(fresh), state);
});

// A folder where the file should be cannot be read, like a file that another program holds.
for (const [what, main] of [['state.json', undefined], ['backup, with state.json missing,', 'missing'], ['backup, with state.json damaged,', 'rubbish']] as const) {
  test(`an unreadable ${what} makes load fail, and nothing is overwritten`, async (t) => {
    t.mock.method(console, 'error', () => {});
    const { store, dir, read } = await folder(t);
    await mkdir(dir);
    if (main === undefined) {
      await mkdir(join(dir, 'state.json'));
      await writeFile(join(dir, 'state.bak.json'), 'the backup');
    } else {
      await mkdir(join(dir, 'state.bak.json'));
      if (main === 'rubbish') await writeFile(join(dir, 'state.json'), main);
    }
    const started = Date.now();
    await assert.rejects(store.load(fresh), /Cannot read/);
    assert.ok(Date.now() - started >= 1500, 'it tried for a while');
    // It fails again rather than starting afresh.
    await assert.rejects(store.load(fresh), /Cannot read/);
    if (main === undefined) assert.equal(await read('state.bak.json'), 'the backup');
    if (main === 'rubbish') assert.equal(await read('state.damaged.json'), main);
  });
}

test('a file that is only held for a moment is read once it is free', async (t) => {
  const { store, dir } = await folder(t);
  await mkdir(join(dir, 'state.json'), { recursive: true });
  const loading = store.load(fresh);
  await setTimeout(300);
  // Without a moment between the two, in which there would be no file at all.
  rmSync(join(dir, 'state.json'), { recursive: true });
  writeFileSync(join(dir, 'state.json'), JSON.stringify(sample()));
  assert.deepEqual(await loading, sample());
});

test('a saved state without an interface language, or with a bad one, is in English, whatever a new one would take', async (t) => {
  for (const settings of [{}, { ui: 'de' }, { ui: null }]) {
    const { store, dir } = await folder(t);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'state.json'), JSON.stringify({ version: 1, days: {}, lines: {}, settings }));
    assert.equal((await store.load(() => newState('line-a', 'tr'))).settings.ui, 'en', JSON.stringify(settings));
  }
});
