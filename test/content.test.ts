import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { allStops, checkPack, readPack } from '../src/engine/pack.ts';
import type { Item, Pack, Step } from '../src/shared/types.ts';

const packDir = (name: string) => join(import.meta.dirname, '..', 'packs', name);
const load = (name: string) => readPack(packDir(name));
const json = async (...path: string[]) => JSON.parse(await readFile(join(...path), 'utf8'));

// Hepburn, written out here independently of the pack.
const table = (kana: string, romaji: string): [string, string][] => {
  const names = romaji.split(' ');
  return kana.split(' ').map((text, index) => [text, names[index]!]);
};
const BASE = table(
  'あ い う え お か き く け こ さ し す せ そ た ち つ て と な に ぬ ね の は ひ ふ へ ほ ま み む め も や ゆ よ ら り る れ ろ わ を ん',
  'a i u e o ka ki ku ke ko sa shi su se so ta chi tsu te to na ni nu ne no ha hi fu he ho ma mi mu me mo ya yu yo ra ri ru re ro wa o n',
);
const VOICED = table(
  'が ぎ ぐ げ ご ざ じ ず ぜ ぞ だ ぢ づ で ど ば び ぶ べ ぼ ぱ ぴ ぷ ぺ ぽ',
  'ga gi gu ge go za ji zu ze zo da ji zu de do ba bi bu be bo pa pi pu pe po',
);
const JOINED = table(
  'きゃ きゅ きょ しゃ しゅ しょ ちゃ ちゅ ちょ にゃ にゅ にょ ひゃ ひゅ ひょ みゃ みゅ みょ りゃ りゅ りょ ぎゃ ぎゅ ぎょ じゃ じゅ じょ びゃ びゅ びょ ぴゃ ぴゅ ぴょ',
  'kya kyu kyo sha shu sho cha chu cho nya nyu nyo hya hyu hyo mya myu myo rya ryu ryo gya gyu gyo ja ju jo bya byu byo pya pyu pyo',
);
const ROMAJI = new Map([...BASE, ...VOICED, ...JOINED]);

/** The sounds of a word: a small ya, yu or yo belongs to the character before it. */
const sounds = (word: string) => word.match(/.[ゃゅょ]?/gu) ?? [];

function romanise(word: string): string {
  let out = '';
  let double = false;
  for (const sound of sounds(word)) {
    if (sound === 'っ') {
      double = true;
      continue;
    }
    const romaji = ROMAJI.get(sound);
    assert.ok(romaji, `no romaji for ${sound}`);
    out += double ? romaji[0] + romaji : romaji;
    double = false;
  }
  return out;
}

const items = (pack: Pack, kind?: string): Item[] => Object.values(pack.items).filter((item) => !kind || item.kind === kind);
const steps = (pack: Pack): Step[] => allStops(pack).flatMap((stop) => stop.steps);

for (const name of ['japanese', 'spanish']) {
  test(`${name}: passes checkPack with no problems`, async () => {
    const dir = packDir(name);
    const manifest = await json(dir, 'pack.json');
    const units = await Promise.all(manifest.units.map((unit: string) => json(dir, 'units', `${unit}.json`)));
    const strokes = manifest.features.tracing ? await json(dir, 'strokes.json') : undefined;
    assert.deepEqual(checkPack({ manifest, units, items: await json(dir, 'items.json'), strokes }), []);
  });

  test(`${name}: nothing is marked reviewed, and every item is stepped on`, async () => {
    const pack = await load(name);
    assert.ok(items(pack).every((item) => item.reviewed === false && item.id === item.text));
    const used = new Set(steps(pack).map((step) => step.item));
    assert.deepEqual(items(pack).filter((item) => !used.has(item.id)).map((item) => item.id), name === 'japanese' ? ['っ'] : []);
  });
}

test('japanese: hiragana has all base, voiced and joined characters and the small tsu', async () => {
  const pack = await load('japanese');
  assert.equal(BASE.length, 46);
  assert.equal(VOICED.length, 25);
  assert.equal(JOINED.length, 33);
  const characters = new Map(items(pack, 'character').map((item) => [item.text, item.reading]));
  assert.equal(characters.get('っ'), 'tsu');
  characters.delete('っ');
  assert.deepEqual([...characters].sort(), [...ROMAJI].sort());
});

test('japanese: other common spellings of characters are accepted', async () => {
  const pack = await load('japanese');
  const expected: [string, string][] = [['し', 'si'], ['ち', 'ti'], ['つ', 'tu'], ['ふ', 'hu'], ['じ', 'zi'], ['ぢ', 'di'], ['づ', 'du'], ['を', 'wo'], ['ん', 'nn']];
  for (const [text, romaji] of expected) assert.ok(pack.items[text]?.accept?.includes(romaji), `${text} accepts ${romaji}`);
});

test('japanese: single characters have strokes and are traced, joined sounds are only recognised', async () => {
  const pack = await load('japanese');
  for (const [text] of [...BASE, ...VOICED]) {
    assert.ok((pack.strokes[text]?.length ?? 0) > 0, `strokes for ${text}`);
    assert.deepEqual(steps(pack).filter((step) => step.item === text && step.type !== 'build').map((step) => step.type), ['trace', 'recognise'], text);
  }
  for (const [text] of JOINED) assert.deepEqual(steps(pack).filter((step) => step.item === text).map((step) => step.type), ['recognise'], text);
  assert.deepEqual(steps(pack).filter((step) => step.item === 'っ'), []);
  for (const [text, count] of [['い', 2], ['か', 3], ['あ', 3], ['き', 4], ['が', 5], ['ん', 1]] as const) {
    assert.equal(pack.strokes[text]?.length, count, `stroke count of ${text}`);
  }
});

test('japanese: no word uses a character that has not been taught yet', async () => {
  const pack = await load('japanese');
  const taught = new Set<string>();
  for (const stop of allStops(pack)) {
    const here = stop.items.map((id) => pack.items[id]!);
    for (const item of here) if (item.kind === 'character') taught.add(item.text);
    for (const item of here.filter((item) => item.kind === 'word')) {
      for (const sound of sounds(item.text)) assert.ok(taught.has(sound), `${item.text} uses ${sound} too early`);
    }
  }
});

test('japanese: every word reading matches its kana', async () => {
  const pack = await load('japanese');
  assert.ok(items(pack, 'word').length > 80);
  for (const item of items(pack, 'word')) assert.equal(item.reading, romanise(item.text), item.text);
});

test('japanese: long vowels may be typed in full or with a macron, never shortened', async () => {
  const pack = await load('japanese');
  const macrons: Record<string, string> = {
    いい: 'ī', きょう: 'kyō', りょこう: 'ryokō', ぎゅうにゅう: 'gyūnyū', びょういん: 'byōin', じゅう: 'jū', がっこう: 'gakkō',
  };
  const extra: Record<string, string> = { えんぴつ: 'empitsu', さんぽ: 'sampo' };
  for (const item of items(pack, 'word')) {
    const other = macrons[item.text] ?? extra[item.text];
    assert.deepEqual(item.accept, other ? [other] : undefined, item.text);
  }
});

test('japanese: each word gets a meaning step, then build or read in turn', async () => {
  const pack = await load('japanese');
  for (const stop of allStops(pack)) {
    const words = stop.items.filter((id) => pack.items[id]!.kind === 'word');
    const asked = stop.steps.filter((step) => words.includes(step.item));
    assert.deepEqual(
      asked.map((step) => [step.item, step.type, step.ask]),
      words.flatMap((word, index) => [[word, 'meaning', undefined], index % 2 ? [word, 'read', 'reading'] : [word, 'build', undefined]]),
      stop.id,
    );
  }
});

test('japanese: every build answer rebuilds its word, from taught tiles that sound different', async () => {
  const pack = await load('japanese');
  const taught = new Set<string>();
  for (const stop of allStops(pack)) {
    for (const id of stop.items) if (pack.items[id]!.kind === 'character') taught.add(id);
    for (const step of stop.steps.filter((step) => step.type === 'build')) {
      const answer = step.answer!;
      assert.deepEqual([...answer], sounds(step.item));
      assert.equal(step.tiles!.length, answer.length > 4 ? answer.length + 1 : 5, step.item);
      for (const tile of step.tiles!) {
        assert.ok(taught.has(tile), `${step.item}: tile ${tile} not taught`);
        if (answer.includes(tile)) continue;
        const reading = pack.items[tile]!.reading;
        assert.ok(answer.every((part) => pack.items[part]!.reading !== reading), `${step.item}: ${tile} sounds like the answer`);
      }
    }
  }
});

test('japanese: look-alike characters explain each other in both directions', async () => {
  const pack = await load('japanese');
  const pairs = 'いり いこ さき さち はほ ぬめ ねれ れわ るろ しつ けは あお まも うら'.split(' ');
  const expected = pairs.flatMap(([a, b]) => [`${a}>${ROMAJI.get(b!)}`, `${b}>${ROMAJI.get(a!)}`]);
  const found = items(pack).flatMap((item) => Object.keys(item.confuse ?? {}).map((key) => `${item.text}>${key}`));
  assert.deepEqual(found.sort(), expected.sort());
  // Each sentence shows both shapes it compares.
  for (const item of items(pack)) {
    for (const [key, sentence] of Object.entries(item.confuse ?? {})) {
      const other = BASE.find(([, reading]) => reading === key)![0];
      assert.ok(sentence.includes(other), `${item.text}>${key} names ${other}`);
    }
  }
});

test('spanish: each item has a meaning step and a typed read step', async () => {
  const pack = await load('spanish');
  assert.equal(items(pack).length, 28);
  for (const item of items(pack)) {
    const asked = steps(pack).filter((step) => step.item === item.id && step.type !== 'order');
    assert.deepEqual(asked.map((step) => [step.type, step.ask]), [['meaning', undefined], ['read', 'text']], item.text);
  }
});

test('spanish: every order answer spells its item', async () => {
  const pack = await load('spanish');
  const order = steps(pack).filter((step) => step.type === 'order');
  assert.equal(order.length, 7);
  for (const step of order) {
    assert.equal(step.answer!.join(' ').toLowerCase(), pack.items[step.item]!.text.toLowerCase(), step.item);
    assert.ok(step.hint && step.otherwise, step.item);
  }
});

test('spanish: order steps offer the planned wrong tiles, each explained where it would go', async () => {
  const pack = await load('spanish');
  const wrong = Object.fromEntries(steps(pack).filter((step) => step.type === 'order').map((step) => {
    const extra = [...step.tiles!];
    for (const word of step.answer!) extra.splice(extra.indexOf(word), 1);
    assert.deepEqual(step.why!.map((why) => why.tile).sort(), [...extra].sort(), step.item);
    return [step.item, step.why!.map((why) => `${why.tile}@${why.slot}`).sort()];
  }));
  assert.deepEqual(wrong, {
    'buenos días': ['buenas@0'],
    'Me llamo Ana': ['Te@0'],
    '¿cómo te llamas?': ['me@1'],
    'la casa roja': ['el@0', 'rojo@2'],
    'el gato negro': ['la@0', 'negra@2'],
    'el libro rojo': ['la@0', 'roja@2'],
    'la mesa negra': ['el@0', 'negro@2'],
  });
});

test('spanish: the words for red say how r and j sound', async () => {
  const pack = await load('spanish');
  for (const id of ['la casa roja', 'el libro rojo']) assert.match(pack.items[id]!.note ?? '', /rolled.*strong h/);
});
