import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { allStops, checkPack, checkTranslation, readCoursePack, readPack, readTranslation, toPack, translate, type RawPack, type Translation } from '../src/engine/pack.ts';
import { judge } from '../src/engine/answers.ts';
import { startPlacement } from '../src/engine/placement.ts';
import { firstSteps, newProgress } from '../src/engine/ride.ts';
import { packCredits } from '../tools/credits.ts';

/** A small pack with every step type. Loosely typed so that tests can break it. */
function goodPack(): any {
  const item = (id: string, kind: string, text: string) =>
    ({ id, kind, text, reading: text, meaning: `meaning of ${id}`, source: 'written for the test', reviewed: false });
  return {
    manifest: {
      id: 'sample', lineName: 'Sample Line', language: 'Sample', lang: 'en', glyph: 's', version: '1.0.0',
      license: 'CC BY-SA 4.0', plannedRides: 10, units: ['basics', 'more'],
      comingLater: [{ unit: 'Later', stops: ['x', 'y'] }],
      features: { tracing: true },
      theme: {
        colour: '#f6b90a', press: '#dfa500', paper: '#fdf4d2', paper2: '#F6E6AC',
        hatch: 'rgba(190,140,0,.13)', radius: 26, scenery: 'paddies',
      },
    },
    units: [
      {
        id: 'basics', name: 'Basics', stops: [
          {
            id: 'stop-one', name: 'A', title: 'First', summary: 'a and b', items: ['item-a', 'item-b'],
            steps: [{ type: 'recognise', item: 'item-a' }, { type: 'trace', item: 'item-a' }],
          },
        ],
      },
      {
        id: 'more', name: 'More', stops: [
          {
            id: 'stop-two', name: 'B', title: 'Second', summary: 'words', items: ['word-ab', 'phrase-abab'],
            steps: [
              { type: 'meaning', item: 'item-b' },
              { type: 'build', item: 'word-ab', tiles: ['b', 'c', 'a'], answer: ['a', 'b'] },
              { type: 'read', item: 'word-ab', ask: 'reading' },
              {
                type: 'order', item: 'phrase-abab', tiles: ['ab', 'ba', 'ab'], answer: ['ab', 'ab'],
                hint: 'twice', why: [{ tile: 'ba', slot: 1, text: 'backwards' }], otherwise: 'say it twice',
              },
            ],
          },
        ],
      },
    ],
    items: [
      { ...item('item-a', 'character', 'a'), accept: ['aa'], note: 'first', confuse: { b: 'rounder' } },
      item('item-b', 'character', 'b'),
      item('word-ab', 'word', 'ab'),
      item('phrase-abab', 'phrase', 'ab ab'),
    ],
    strokes: { a: ['M10,20c1.5-2 3,4 5,6z', 'M1 2L3 4'] },
  };
}

const stopOne = (p: any) => p.units[0].stops[0];
const stopTwo = (p: any) => p.units[1].stops[0];
const step = (p: any, type: string) => stopTwo(p).steps.find((s: any) => s.type === type);

/** Breaks a good pack and expects one problem that contains every given fragment. */
function reports(name: string, mutate: (p: any) => void, ...fragments: string[]) {
  test(`reports ${name}`, () => {
    const pack = goodPack();
    mutate(pack);
    const problems = checkPack(pack);
    assert.ok(problems.some((line) => fragments.every((f) => line.includes(f))), `got ${JSON.stringify(problems)}`);
  });
}

function accepts(name: string, mutate: (p: any) => void) {
  test(`accepts ${name}`, () => {
    const pack = goodPack();
    mutate(pack);
    assert.deepEqual(checkPack(pack), []);
  });
}

accepts('a good pack', () => {});
accepts('a tile made of more than one character', (p) => {
  p.items[2].text = 'kya';
  step(p, 'build').tiles = ['kya', 'c'];
  step(p, 'build').answer = ['kya'];
});
accepts('tracing joined sounds that have strokes for the whole text', (p) => {
  p.items[2].text = 'ab';
  p.strokes.ab = ['M1 1'];
  stopTwo(p).steps.push({ type: 'trace', item: 'word-ab' });
});
accepts('no strokes when nothing is traced', (p) => {
  delete p.strokes;
  stopOne(p).steps.pop();
});
accepts('a hex hatch colour', (p) => { p.manifest.theme.hatch = '#000000'; });
for (const license of ['CC BY-SA 4.0', 'CC BY-NC-SA 4.0', 'CC BY 4.0', 'CC0-1.0']) {
  accepts(`the licence ${license}`, (p) => { p.manifest.license = license; });
}

reports('a missing manifest field', (p) => { delete p.manifest.lineName; }, 'lineName');
reports('a wrong-typed manifest field', (p) => { p.manifest.plannedRides = '10'; }, 'plannedRides');
reports('a missing theme field', (p) => { delete p.manifest.theme.paper; }, 'theme.paper');
reports('a wrong-typed say', (p) => { p.items[0].say = 1; }, 'say');
reports('an unknown scenery', (p) => { p.manifest.theme.scenery = 'moon'; }, 'scenery');
accepts('a course for some interface languages', (p) => { p.manifest.speakers = ['tr']; });
reports('an unknown interface language', (p) => { p.manifest.speakers = ['xx']; }, 'speakers');
reports('a course for nobody', (p) => { p.manifest.speakers = []; }, 'speakers');
reports('a wrong-typed feature', (p) => { p.manifest.features.tracing = 'yes'; }, 'tracing');
reports('a wrong-typed coming-later entry', (p) => { p.manifest.comingLater[0].stops = 'x'; }, 'comingLater', 'stops');
reports('a missing unit name', (p) => { delete p.units[0].name; }, 'basics', 'name');
reports('a missing stop title', (p) => { delete stopOne(p).title; }, 'stop-one', 'title');
reports('a missing item meaning', (p) => { delete p.items[1].meaning; }, 'item-b', 'meaning');
reports('an unknown item kind', (p) => { p.items[1].kind = 'letter'; }, 'item-b', 'kind');
reports('a wrong-typed accept list', (p) => { p.items[0].accept = 'aa'; }, 'item-a', 'accept');
reports('a wrong-typed confuse note', (p) => { p.items[0].confuse = { b: 1 }; }, 'item-a', 'confuse');
reports('an unknown step type', (p) => { step(p, 'read').type = 'sing'; }, 'stop-two', 'type');
reports('an unknown ask', (p) => { step(p, 'read').ask = 'sound'; }, 'word-ab', 'ask');
reports('a wrong-typed hint', (p) => { step(p, 'order').hint = 3; }, 'phrase-abab', 'hint');
reports('a unit listed in the manifest but not loaded', (p) => { p.units.pop(); }, 'more');
reports('a unit that the manifest does not list', (p) => { p.manifest.units.pop(); }, 'more', 'not listed');

reports('a duplicate item id', (p) => { p.items[1].id = 'item-a'; }, 'duplicate', 'item-a');
reports('a duplicate stop id across units', (p) => { stopTwo(p).id = 'stop-one'; }, 'duplicate', 'stop-one');
reports('a duplicate unit id', (p) => { p.units[1].id = 'basics'; }, 'duplicate', 'basics');
reports('a reserved id', (p) => { p.items[1].id = '__proto__'; }, '__proto__');

reports('a stop naming an unknown item', (p) => { stopOne(p).items.push('ghost'); }, 'stop-one', 'ghost');
reports('a step naming an unknown item', (p) => { step(p, 'read').item = 'ghost'; }, 'stop-two', 'ghost');
reports('a step using an item of a later stop', (p) => { stopOne(p).steps[0].item = 'word-ab'; }, 'word-ab', 'before');

reports('trace without strokes', (p) => { stopOne(p).steps[1].item = 'item-b'; }, 'item-b', 'strokes');
reports('trace with an empty stroke list', (p) => { p.strokes.a = []; }, 'item-a', 'strokes');
reports('trace when tracing is off', (p) => { p.manifest.features.tracing = false; }, 'item-a', 'tracing');

reports('a build answer that is not the text', (p) => { step(p, 'build').answer = ['b', 'a']; }, 'word-ab', 'spell');
reports('build tiles missing an answer entry', (p) => { step(p, 'build').tiles = ['a', 'c']; }, 'word-ab', 'tiles');
reports('build tiles with too few copies', (p) => {
  p.items[2].text = 'aa';
  step(p, 'build').answer = ['a', 'a'];
}, 'word-ab', 'tiles');
reports('build without tiles', (p) => { delete step(p, 'build').tiles; }, 'word-ab', 'tiles');
reports('build without an answer', (p) => { delete step(p, 'build').answer; }, 'word-ab', 'answer');
reports('order tiles with too few copies', (p) => { step(p, 'order').tiles = ['ab', 'ba']; }, 'phrase-abab', 'tiles');
reports('order without tiles', (p) => { delete step(p, 'order').tiles; }, 'phrase-abab', 'tiles');
reports('order without an answer', (p) => { delete step(p, 'order').answer; }, 'phrase-abab', 'answer');
reports('why naming no tile', (p) => { step(p, 'order').why[0].tile = 'zz'; }, 'phrase-abab', 'zz');
reports('why with a slot past the answer', (p) => { step(p, 'order').why[0].slot = 2; }, 'phrase-abab', 'slot');
reports('why with a negative slot', (p) => { step(p, 'order').why[0].slot = -1; }, 'phrase-abab', 'slot');
reports('why without text', (p) => { delete step(p, 'order').why[0].text; }, 'phrase-abab', 'why');
for (const type of ['build', 'order']) {
  for (const tiles of [[], ['ab']]) {
    reports(`${type} with an empty answer and ${tiles.length} tiles`, (p) => {
      Object.assign(step(p, type), { tiles, answer: [], why: undefined });
    }, 'stop-two', `(item "${type === 'build' ? 'word-ab' : 'phrase-abab'}")`, 'answer is empty');
  }
}

reports('a pack without units', (p) => { p.manifest.units = []; p.units = []; }, 'pack "sample"', 'at least one unit');
reports('a unit without stops', (p) => { p.units[1].stops = []; }, 'unit "more"', 'at least one stop');
reports('a stop without steps', (p) => { stopOne(p).steps = []; }, 'stop "stop-one"', 'at least one step');
reports('a stop without items', (p) => { stopOne(p).items = []; }, 'stop "stop-one"', 'at least one item');

reports('an item with no source', (p) => { delete p.items[1].source; }, 'item-b', 'source');
reports('an item with an empty source', (p) => { p.items[1].source = ''; }, 'item-b', 'source');
reports('a licence that does not allow sharing', (p) => { p.manifest.license = 'All rights reserved'; }, 'license');
reports('a colour that is not hex', (p) => { p.manifest.theme.colour = 'red'; }, 'colour');
reports('a short hex colour', (p) => { p.manifest.theme.press = '#fff'; }, 'press');
reports('rgba outside hatch', (p) => { p.manifest.theme.paper2 = 'rgba(0,0,0,1)'; }, 'paper2');
reports('rgba with something other than numbers', (p) => { p.manifest.theme.hatch = 'rgba(0,0,0,var(--x))'; }, 'hatch');
reports('text after an rgba colour', (p) => { p.manifest.theme.hatch = 'rgba(0,0,0,1);x'; }, 'hatch');

reports('a unit name that leaves the folder', (p) => { p.manifest.units[0] = '../x'; }, '../x');
reports('a stroke path with unexpected characters', (p) => { p.strokes.a = ['M1 1"/><script>']; }, 'strokes', '"a"');
reports('strokes of the wrong type', (p) => { p.strokes = ['M1 1']; }, 'strokes');

test('never throws, whatever replaces any part of a pack', () => {
  const junk = [null, undefined, 0, -1.5, true, '', '__proto__', 'constructor', [], [null], {}, { toString: 1 },
    JSON.parse('{"__proto__": {"a": 1}}'), [[]]];
  const paths: (string | number)[][] = [[]];
  const walk = (value: unknown, path: (string | number)[]) => {
    if (typeof value !== 'object' || value === null) return;
    for (const [key, child] of Object.entries(value)) {
      paths.push([...path, key]);
      walk(child, [...path, key]);
    }
  };
  walk(goodPack(), []);
  assert.ok(paths.length > 100);

  for (const path of paths) {
    for (const bad of junk) {
      let pack = goodPack();
      if (path.length === 0) pack = bad;
      else path.slice(0, -1).reduce((node, key) => node[key], pack)[path.at(-1)!] = bad;
      assert.ok(Array.isArray(checkPack(pack)), `${path.join('.')} = ${JSON.stringify(bad)}`);
    }
  }
});

test('treats __proto__ as a problem when it arrives from JSON', () => {
  const pack = goodPack();
  pack.items.push(JSON.parse('{"id": "__proto__"}'));
  pack.strokes = JSON.parse('{"__proto__": 5}');
  assert.ok(checkPack(pack).some((line) => line.includes('__proto__')));
});

test('toPack keys the items by id', () => {
  const pack = toPack(goodPack());
  assert.equal(pack.items['word-ab']?.text, 'ab');
  assert.equal(Object.keys(pack.items).length, 4);
  assert.deepEqual(pack.strokes, goodPack().strokes);
});

test('toPack throws an error that lists every problem', () => {
  const raw = goodPack();
  raw.manifest.license = 'none';
  delete raw.items[1].source;
  assert.throws(() => toPack(raw), (error: Error) => error.message.includes('license') && error.message.includes('item-b'));
});

test('allStops lists the stops of every unit in order', () => {
  assert.deepEqual(allStops(toPack(goodPack())).map((stop) => stop.id), ['stop-one', 'stop-two']);
});

const temporary: string[] = [];
after(() => Promise.all(temporary.map((dir) => rm(dir, { recursive: true, force: true }))));

async function freshFolder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'lingo-express-pack-'));
  temporary.push(dir);
  return dir;
}

async function writePack(dir: string, raw: RawPack) {
  const manifest = raw.manifest as { units: string[] };
  const save = (name: string, value: unknown) => writeFile(join(dir, name), JSON.stringify(value));
  await mkdir(join(dir, 'units'), { recursive: true });
  await save('pack.json', manifest);
  await save('items.json', raw.items);
  if (raw.strokes) await save('strokes.json', raw.strokes);
  for (const [index, unit] of raw.units.entries()) await save(join('units', `${manifest.units[index]}.json`), unit);
}

test('readPack reads a folder, with units in manifest order', async () => {
  const dir = await freshFolder();
  const raw = goodPack();
  await writePack(dir, raw);
  assert.deepEqual(await readPack(dir), toPack(raw));
});

test('readPack does not need strokes.json', async () => {
  const dir = await freshFolder();
  const raw = goodPack();
  delete raw.strokes;
  stopOne(raw).steps.pop();
  await writePack(dir, raw);
  assert.deepEqual((await readPack(dir)).strokes, {});
});

test('readPack rejects a unit name that leaves the folder, without reading it', async () => {
  const dir = await freshFolder();
  const folder = join(dir, 'pack');
  const raw = goodPack();
  await writePack(folder, raw);
  // Valid JSON where the name points: were it read, the only problem would be the name.
  await writeFile(join(folder, 'x.json'), JSON.stringify(raw.units[0]));
  await writeFile(join(folder, 'pack.json'), JSON.stringify({ ...raw.manifest, units: ['../x', 'more'] }));
  await assert.rejects(readPack(folder), (error: Error) => error.message.includes('../x') && error.message.includes('not loaded'));
});

test('readPack ignores a byte order mark at the start of a file', async () => {
  const dir = await freshFolder();
  const raw = goodPack();
  await writePack(dir, raw);
  for (const file of ['pack.json', 'items.json', 'strokes.json', join('units', 'basics.json')]) {
    const path = join(dir, file);
    await writeFile(path, `\uFEFF${await readFile(path, 'utf8')}`);
    assert.deepEqual([...(await readFile(path)).subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  }
  assert.deepEqual(await readPack(dir), toPack(raw));
});

test('readPack names the file that is missing or not JSON', async () => {
  const dir = await freshFolder();
  await writePack(dir, goodPack());
  await writeFile(join(dir, 'items.json'), '[');
  await assert.rejects(readPack(dir), /items\.json/);
  await writeFile(join(dir, 'items.json'), '[]');
  await rm(join(dir, 'units', 'more.json'));
  await assert.rejects(readPack(dir), /more\.json/);
});

function validate(folder: string) {
  const tool = join(import.meta.dirname, '..', 'tools', 'validate-packs.ts');
  return spawnSync(process.execPath, [tool, folder], { encoding: 'utf8' });
}

test('validate-packs reports each good pack with its counts', async () => {
  const dir = await freshFolder();
  await writePack(join(dir, 'sample'), goodPack());
  const run = validate(dir);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^sample: ok \(4 items, 2 stops\)$/m);
});

test('validate-packs exits 1 and prints the problems of a bad pack, still checking the others', async () => {
  const dir = await freshFolder();
  const bad = goodPack();
  delete bad.items[1].source;
  await writePack(join(dir, 'broken'), bad);
  await writePack(join(dir, 'sample'), goodPack());
  const run = validate(dir);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /broken: [\s\S]*item-b.*source/);
  assert.match(run.stdout, /sample: ok/);
});

test('validate-packs fails clearly when there are no packs', async () => {
  const dir = await freshFolder();
  for (const folder of [dir, join(dir, 'absent')]) {
    const run = validate(folder);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /No packs found/);
  }
});

test('the credits are read from a pack that starts with a byte order mark', async (t) => {
  const packs = await mkdtemp(join(tmpdir(), 'fl-credits-'));
  t.after(() => rm(packs, { recursive: true, force: true }));
  await mkdir(join(packs, 'marked'));
  await writeFile(join(packs, 'marked', 'pack.json'), '\uFEFF{"lineName":"Marked Line","license":"CC0-1.0"}');
  await writeFile(join(packs, 'marked', 'SOURCES.md'), '\uFEFFOwn words.\n');
  assert.deepEqual(await packCredits(packs), [{ name: 'Marked Line', license: 'CC0-1.0', sources: 'Own words.', text: null }]);
});

// Translations

/** A complete translation of the good pack. Loosely typed so that tests can break it. */
function goodTranslation(): any {
  return {
    lineName: 'Örnek Hattı',
    language: 'Örnekçe',
    comingLater: [{ unit: 'Sonra', stops: ['x2', 'y2'] }],
    typing: { sh: 'ş', ssh: 'şş', j: 'c' },
    units: { basics: 'Temel', more: 'Devam' },
    stops: {
      'stop-one': { name: 'A2', title: 'İlk', summary: 'a ve b' },
      'stop-two': { name: 'B2', title: 'İkinci', summary: 'kelimeler' },
    },
    items: {
      'item-a': { meaning: 'a anlamı', note: 'ilk', confuse: { b: 'daha yuvarlak' } },
      'item-b': { meaning: 'b anlamı', reading: 'bé' },
      'word-ab': { meaning: 'ab anlamı' },
      'phrase-abab': { meaning: 'abab anlamı' },
    },
    steps: { 'stop-two:3': { hint: 'iki kere', why: ['ters'], otherwise: 'iki kez söyle' } },
  };
}

test('a complete translation checks, and every text is replaced while ids, texts, steps and answers stay', () => {
  const base = toPack(goodPack());
  const before = structuredClone(base);
  assert.deepEqual(checkTranslation(base, goodTranslation()), []);
  const made = translate(base, goodTranslation() as Translation);
  assert.deepEqual(base, before, 'the pack is not changed');

  const { manifest, units, items } = made;
  assert.deepEqual([manifest.lineName, manifest.language, manifest.comingLater], ['Örnek Hattı', 'Örnekçe', [{ unit: 'Sonra', stops: ['x2', 'y2'] }]]);
  assert.deepEqual([manifest.id, manifest.lang, manifest.glyph, manifest.units], ['sample', 'en', 's', ['basics', 'more']]);
  assert.deepEqual(units.map((unit) => [unit.id, unit.name]), [['basics', 'Temel'], ['more', 'Devam']]);
  assert.deepEqual(allStops(made).map(({ id, name, title, summary, items }) => ({ id, name, title, summary, items })), [
    { id: 'stop-one', name: 'A2', title: 'İlk', summary: 'a ve b', items: ['item-a', 'item-b'] },
    { id: 'stop-two', name: 'B2', title: 'İkinci', summary: 'kelimeler', items: ['word-ab', 'phrase-abab'] },
  ]);
  assert.deepEqual([items['item-a']!.meaning, items['item-a']!.note, items['item-a']!.confuse, items['item-a']!.text, items['item-a']!.source], ['a anlamı', 'ilk', { bé: 'daha yuvarlak' }, 'a', 'written for the test']);
  assert.equal(items['item-b']!.reading, 'bé');
  // Above, the sentence about a mistaken reading has followed that reading to its new spelling.
  const order = allStops(made)[1]!.steps[3]!;
  assert.deepEqual([order.hint, order.why, order.otherwise], ['iki kere', [{ tile: 'ba', slot: 1, text: 'ters' }], 'iki kez söyle']);
  assert.deepEqual([order.tiles, order.answer], [['ab', 'ba', 'ab'], ['ab', 'ab']]);
});

test('a translated pack places, offers options and explains a confusion as before', () => {
  const made = translate(toPack(goodPack()), goodTranslation() as Translation);
  assert.ok(startPlacement(made).asked.length > 0);
  const context = { pack: made, progress: newProgress(), minutes: 7, daysAway: 0, at: new Date(2026, 11, 23, 8) };
  const first = firstSteps(context)[0]!;
  assert.deepEqual([...first.options!].sort(), ['a', 'bé']);
  assert.deepEqual(judge(first, made, 'bé'), { correct: false, reason: 'daha yuvarlak' });
  const base = toPack(goodPack());
  const unchanged = translate(base, { ...goodTranslation(), items: { ...goodTranslation().items, 'item-b': { meaning: 'b' } } });
  assert.deepEqual(judge(first, unchanged, 'b'), { correct: false, reason: 'daha yuvarlak' });
});

test('typing spellings are accepted as well as the romaji, longest pattern first', () => {
  const base = toPack(goodPack());
  Object.assign(base.items['item-a']!, { reading: 'shi', accept: ['si'] });
  Object.assign(base.items['item-b']!, { reading: 'zasshi', accept: ['jasshi'] });
  const translation = goodTranslation();
  delete translation.items['item-b'].reading;
  const made = translate(base, translation);
  assert.deepEqual(made.items['item-a']!.accept, ['si', 'şi']);
  assert.deepEqual(made.items['item-b']!.accept, ['jasshi', 'zaşşi', 'caşşi']);
  assert.equal(made.items['item-a']!.reading, 'shi');
  assert.equal('accept' in made.items['word-ab']!, false, 'nothing to respell, nothing added');
  assert.deepEqual(base.items['item-a']!.accept, ['si']);
});

test('each kind of gap in a translation is reported', () => {
  const pack = toPack(goodPack());
  const gaps: [(t: any) => void, ...string[]][] = [
    [(t) => delete t.lineName, 'lineName'],
    [(t) => (t.language = ''), 'language'],
    [(t) => (t.comingLater = []), 'comingLater'],
    [(t) => t.comingLater[0].stops.pop(), 'comingLater 1', 'stops'],
    [(t) => delete t.comingLater[0].unit, 'comingLater 1', 'unit'],
    [(t) => (t.typing = { sh: 1 }), 'typing'],
    [(t) => delete t.units.more, 'unit "more"'],
    [(t) => (t.units.gone = 'x'), 'unknown unit "gone"'],
    [(t) => delete t.stops['stop-two'], 'stop "stop-two"'],
    [(t) => delete t.stops['stop-one'].summary, 'stop "stop-one"', 'summary'],
    [(t) => (t.stops.gone = { name: 'x', title: 'x', summary: 'x' }), 'unknown stop "gone"'],
    [(t) => delete t.items['word-ab'], 'item "word-ab"'],
    [(t) => delete t.items['item-b'].meaning, 'item "item-b"', 'meaning'],
    [(t) => (t.items['item-b'].reading = 7), 'item "item-b"', 'reading'],
    [(t) => (t.items.gone = { meaning: 'x' }), 'unknown item "gone"'],
    [(t) => delete t.items['item-a'].note, 'item "item-a"', 'note'],
    [(t) => delete t.items['item-a'].confuse, 'item "item-a"', 'confuse'],
    [(t) => (t.items['item-a'].confuse = { z: 'x' }), 'item "item-a"', 'confuse "b"'],
    [(t) => (t.items['item-a'].confuse.z = 'x'), 'item "item-a"', 'unknown confuse "z"'],
    [(t) => delete t.steps['stop-two:3'], 'step "stop-two:3"'],
    [(t) => delete t.steps['stop-two:3'].hint, 'step "stop-two:3"', 'hint'],
    [(t) => (t.steps['stop-two:3'].why = []), 'step "stop-two:3"', 'why'],
    [(t) => delete t.steps['stop-two:3'].otherwise, 'step "stop-two:3"', 'otherwise'],
    [(t) => (t.steps['stop-two:9'] = { hint: 'x' }), 'unknown step "stop-two:9"'],
    [(t) => (t.steps.constructor = { hint: 'x' }), 'unknown step "constructor"'],
  ];
  for (const [mutate, ...fragments] of gaps) {
    const translation = goodTranslation();
    mutate(translation);
    const problems = checkTranslation(pack, translation);
    assert.ok(problems.some((problem) => fragments.every((each) => problem.includes(each))), `${fragments}: ${problems.join(' | ') || 'no problem'}`);
  }
  for (const broken of [null, 'text', [], {}]) assert.ok(checkTranslation(pack, broken).length > 0, JSON.stringify(broken));
});

test('a translation brings words only: it cannot replace an id, the items or the steps', () => {
  const base = toPack(goodPack());
  const translation = goodTranslation();
  const intruding = { id: 'other', items: null, steps: [], tiles: ['x'], answer: ['x'], text: 'x', kind: 'x', source: 'x', tile: 'x', slot: 9 };
  Object.assign(translation.stops['stop-two'], intruding);
  Object.assign(translation.items['item-a'], intruding);
  Object.assign(translation.steps['stop-two:3'], intruding, { item: 'item-a', type: 'trace' });
  Object.assign(translation.comingLater[0], intruding);
  const made = translate(base, translation);
  const stop = allStops(made)[1]!;
  const before = allStops(base)[1]!;
  assert.deepEqual([stop.id, stop.items, stop.name], [before.id, before.items, 'B2']);
  assert.deepEqual(stop.steps.map(({ hint, why, otherwise, ...rest }) => rest), before.steps.map(({ hint, why, otherwise, ...rest }) => rest));
  assert.deepEqual(stop.steps[3]!.why, [{ tile: 'ba', slot: 1, text: 'ters' }]);
  const { id, text, kind, source } = made.items['item-a']!;
  assert.deepEqual({ id, text, kind, source }, { id: 'item-a', text: 'a', kind: 'character', source: 'written for the test' });
  assert.deepEqual(made.manifest.comingLater, [{ unit: 'Sonra', stops: ['x2', 'y2'] }]);
});

test('a translated field the pack has nothing for is reported', () => {
  const extras: [field: string, where: string, add: (t: any) => void, strip?: (p: any) => void][] = [
    ['note', 'item "item-b"', (t) => (t.items['item-b'].note = 'x')],
    ['confuse', 'item "item-b"', (t) => (t.items['item-b'].confuse = { a: 'x' })],
    ['hint', 'step "stop-two:3"', () => {}, (p) => delete step(p, 'order').hint],
    ['why', 'step "stop-two:3"', () => {}, (p) => delete step(p, 'order').why],
    ['otherwise', 'step "stop-two:3"', () => {}, (p) => delete step(p, 'order').otherwise],
  ];
  for (const [field, where, add, strip] of extras) {
    const raw = goodPack();
    strip?.(raw);
    const translation = goodTranslation();
    add(translation);
    const problems = checkTranslation(toPack(raw), translation);
    assert.deepEqual(problems, [`${where}: ${field} is translated, but the pack has none`]);
  }
});

test('all shipped Turkish texts are complete', async () => {
  for (const name of ['japanese', 'spanish', 'english']) {
    const dir = join(import.meta.dirname, '..', 'packs', name);
    assert.deepEqual(checkTranslation(await readPack(dir), await readTranslation(dir, 'tr')), [], name);
  }
});

async function translated(translation: unknown) {
  const dir = await freshFolder();
  await writePack(dir, goodPack());
  if (translation !== undefined) {
    await mkdir(join(dir, 'text'), { recursive: true });
    await writeFile(join(dir, 'text', 'tr.json'), typeof translation === 'string' ? translation : JSON.stringify(translation));
  }
  return dir;
}

test('a course is read with its translations', async () => {
  const problems: string[] = [];
  const course = await readCoursePack(await translated(goodTranslation()), (problem) => void problems.push(problem));
  assert.deepEqual([course.base.manifest.lineName, course.texts.tr?.manifest.lineName, course.texts.en, problems], ['Sample Line', 'Örnek Hattı', undefined, []]);
});

test('a missing, broken or incomplete translation leaves the course in English', async () => {
  const none = await translated(undefined);
  assert.equal(await readTranslation(none, 'tr'), undefined);
  for (const [translation, said] of [[undefined, undefined], ['{ nonsense', /text\/tr\.json/], [{ ...goodTranslation(), units: {} }, /unit "basics"/], ['null', /text\/tr\.json/]] as const) {
    const problems: string[] = [];
    const course = await readCoursePack(await translated(translation), (problem) => void problems.push(problem));
    assert.deepEqual([course.base.manifest.id, course.texts], ['sample', {}]);
    if (said) assert.match(problems.join('\n'), said);
    else assert.deepEqual(problems, []);
  }
});

test('validate-packs checks translations', async () => {
  const dir = await freshFolder();
  await writePack(join(dir, 'sample'), goodPack());
  await mkdir(join(dir, 'sample', 'text'));
  await writeFile(join(dir, 'sample', 'text', 'tr.json'), JSON.stringify({ ...goodTranslation(), units: {} }));
  const run = validate(dir);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /sample: [\s\S]*text\/tr\.json[\s\S]*unit "basics"/);
});
