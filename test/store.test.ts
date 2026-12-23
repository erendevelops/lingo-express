import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newState } from '../src/engine/schedule.ts';
import { grade, markKnown } from '../src/engine/reviews.ts';
import { Store } from '../src/main/store.ts';
import type { AppState } from '../src/shared/types.ts';

const fresh = () => newState('line-a');

/** A store in a new folder whose name is not plain ASCII. */
async function folder(t: { after(fn: () => Promise<void>): void }) {
  const root = await mkdtemp(join(tmpdir(), 'fl-store-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, 'veri klasörü');
  return { dir, store: new Store(dir), read: (name: string) => readFile(join(dir, name), 'utf8') };
}

const sample = (): AppState => ({
  ...fresh(),
  firstRunDone: true,
  settings: { minutes: 9, startWithWindows: true, sounds: false },
  skipDays: ['2026-12-21'],
  days: { '2026-12-22': { status: 'partial', secondsLeft: 100, bootTime: 5, endedBySystem: true }, '2026-12-21': { status: 'skipped' } },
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
});

test('every field is repaired to its default', async (t) => {
  const { store, dir } = await folder(t);
  await mkdir(dir);
  const load = async (text: string) => {
    await writeFile(join(dir, 'state.json'), text);
    return store.load(fresh);
  };
  assert.deepEqual(await load('{}'), fresh());
  assert.deepEqual(await load('{"version":"x","firstRunDone":"yes","line":7,"settings":null,"skipDays":"a","days":[],"lines":3}'), fresh());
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
