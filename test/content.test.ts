import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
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

for (const name of ['japanese', 'spanish', 'english']) {
  test(`${name}: passes checkPack with no problems`, async () => {
    const dir = packDir(name);
    const manifest = await json(dir, 'pack.json');
    const units = await Promise.all(manifest.units.map((unit: string) => json(dir, 'units', `${unit}.json`)));
    const strokes = manifest.features.tracing ? await json(dir, 'strokes.json') : undefined;
    assert.deepEqual(checkPack({ manifest, units, items: await json(dir, 'items.json'), strokes }), []);
  });

  test(`${name}: the steps of each stop are grouped by exercise`, async () => {
    const order = ['trace', 'recognise', 'meaning', 'build', 'read', 'order'];
    for (const stop of allStops(await load(name))) {
      // Building and recalling are asked of different words, and may take turns.
      const found = stop.steps.map((step) => order.indexOf(step.type === 'recall' ? 'build' : step.type));
      assert.deepEqual(found, [...found].sort((a, b) => a - b), stop.id);
    }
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

// Strokes per character: a voiced mark adds two, a half-voiced circle one.
const STROKE_COUNTS = Object.fromEntries(
  ('あ3 い2 う2 え2 お3 か3 き4 く1 け3 こ2 さ3 し1 す2 せ3 そ1 た4 ち2 つ1 て1 と2 な4 に3 ぬ2 ね2 の1 は3 ひ1 ふ4 へ1 ほ4 ま3 み2 む3 め2 も3 や3 ゆ2 よ2 ら2 り2 る1 れ2 ろ1 わ2 を3 ん1 ' +
    'が5 ぎ6 ぐ3 げ5 ご4 ざ5 じ3 ず4 ぜ5 ぞ3 だ6 ぢ4 づ3 で3 ど4 ば5 び3 ぶ6 べ3 ぼ6 ぱ4 ぴ2 ぷ5 ぺ2 ぽ5')
    .split(' ')
    .map((entry) => [entry[0]!, Number(entry.slice(1))]),
);

test('japanese: single characters have strokes and are traced, joined sounds are only recognised', async () => {
  const pack = await load('japanese');
  for (const [text] of [...BASE, ...VOICED]) {
    assert.ok((pack.strokes[text]?.length ?? 0) > 0, `strokes for ${text}`);
    assert.deepEqual(steps(pack).filter((step) => step.item === text && step.type !== 'build').map((step) => step.type), ['trace', 'recognise'], text);
  }
  for (const [text] of JOINED) assert.deepEqual(steps(pack).filter((step) => step.item === text).map((step) => step.type), ['recognise'], text);
  assert.deepEqual(steps(pack).filter((step) => step.item === 'っ'), []);
  assert.deepEqual(Object.fromEntries(Object.entries(pack.strokes).map(([text, paths]) => [text, paths.length])), STROKE_COUNTS);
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

// Other common spellings of single sounds, and the long vowels written with a macron.
const ALTERNATIVES: Record<string, string[]> = {
  し: ['si'], ち: ['ti'], つ: ['tu'], ふ: ['hu'], じ: ['zi'], ぢ: ['di'], づ: ['du'], を: ['wo'], ん: ['nn'],
  しゃ: ['sya'], しゅ: ['syu'], しょ: ['syo'], ちゃ: ['tya'], ちゅ: ['tyu'], ちょ: ['tyo'],
  じゃ: ['jya', 'zya'], じゅ: ['jyu', 'zyu'], じょ: ['jyo', 'zyo'],
};
const LONG: Record<string, [string, string][]> = {
  いい: [['ii', 'ī']], きょう: [['ou', 'ō']], りょこう: [['ou', 'ō']], ぎゅうにゅう: [['uu', 'ū']], びょういん: [['ou', 'ō']], じゅう: [['uu', 'ū']], がっこう: [['ou', 'ō']],
};

/** Every way to type a word, built sound by sound. A small tsu doubles the first letter of what follows it. */
function spellings(word: string): Set<string> {
  let out = [''];
  let double = false;
  for (const sound of sounds(word)) {
    if (sound === 'っ') {
      double = true;
      continue;
    }
    const options = [ROMAJI.get(sound)!, ...(ALTERNATIVES[sound] ?? [])];
    out = out.flatMap((start) => options.map((option) => start + (double ? option[0] : '') + option));
    double = false;
  }
  // Long vowels are either all written out or all with a macron, never shortened.
  const macron = out.map((spelling) => (LONG[word] ?? []).reduce((text, [full, short]) => text.replaceAll(full, short), spelling));
  return new Set([...out, ...macron]);
}

test('japanese: every common spelling of a word is accepted, and nothing else', async () => {
  const pack = await load('japanese');
  for (const item of items(pack, 'word')) {
    const expected = spellings(item.text);
    // Traditional Hepburn writes ん as m before p, as in empitsu.
    if (item.text === 'えんぴつ') expected.add('empitsu').add('empitu');
    if (item.text === 'さんぽ') expected.add('sampo');
    expected.delete(item.reading);
    assert.deepEqual([...(item.accept ?? [])].sort(), [...expected].sort(), item.text);
  }
  assert.ok(pack.items['ざっし']!.accept!.includes('zassi'));
  assert.ok(pack.items['じゅう']!.accept!.includes('zyū'));
  assert.ok(!pack.items['じゅう']!.accept!.includes('ju'));
});

test('japanese: each word gets a meaning step, and build or both recall and read in turn', async () => {
  const pack = await load('japanese');
  for (const stop of allStops(pack)) {
    const words = stop.items.filter((id) => pack.items[id]!.kind === 'word');
    const asked = stop.steps.filter((step) => words.includes(step.item) && step.type !== 'recall');
    assert.deepEqual(
      asked.map((step) => [step.item, step.type, step.ask]),
      [
        ...words.map((word) => [word, 'meaning', undefined]),
        ...words.filter((_, index) => index % 2 === 0).map((word) => [word, 'build', undefined]),
        ...words.filter((_, index) => index % 2 === 1).map((word) => [word, 'read', 'reading']),
      ],
      stop.id,
    );
    // Picked out by its meaning before it is read, where another word can come between.
    const recalled = stop.steps.filter((step) => step.type === 'recall').map((step) => step.item);
    assert.deepEqual(recalled.sort(), words.filter((id, index) => index % 2 === 1 && id !== 'ひゃく').sort(), stop.id);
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
  // Each sentence shows the shape of the wrong answer it explains.
  for (const item of items(pack)) {
    for (const [key, sentence] of Object.entries(item.confuse ?? {})) {
      const other = BASE.find(([, reading]) => reading === key)![0];
      assert.ok(sentence.includes(other), `${item.text}>${key} names ${other}`);
    }
  }
});

test('spanish: each item has a meaning step, a recall step unless it is put in order, and a typed read step', async () => {
  const pack = await load('spanish');
  assert.equal(items(pack).length, 28);
  for (const item of items(pack)) {
    const asked = steps(pack).filter((step) => step.item === item.id && step.type !== 'order');
    const ordered = steps(pack).some((step) => step.item === item.id && step.type === 'order');
    const recall = ordered ? [] : [['recall', undefined]];
    assert.deepEqual(asked.map((step) => [step.type, step.ask]), [['meaning', undefined], ...recall, ['read', 'text']], item.text);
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

test('english: each item has a meaning step, then is recalled or put in order, and typed when it is short', async () => {
  const pack = await load('english');
  assert.deepEqual(pack.manifest.speakers, ['tr']);
  assert.equal(items(pack).length, 46);
  for (const item of items(pack)) {
    const asked = steps(pack).filter((step) => step.item === item.id).map((step) => step.type);
    assert.equal(asked[0], 'meaning', item.text);
    assert.equal(asked.filter((type) => type === 'recall' || type === 'order').length, 1, item.text);
    assert.equal(asked.includes('read'), item.text.length <= 14, item.text);
  }
});

test('english: each sentence put in order offers wrong tiles, each explained, and is not there ready', async () => {
  const pack = await load('english');
  const order = steps(pack).filter((step) => step.type === 'order');
  assert.equal(order.length, 24);
  for (const step of order) {
    assert.equal(step.answer!.join(' '), pack.items[step.item]!.text);
    const extra = [...step.tiles!];
    for (const word of step.answer!) extra.splice(extra.indexOf(word), 1);
    assert.ok(extra.length > 0 && step.hint && step.otherwise, step.item);
    assert.deepEqual(step.why!.map((why) => why.tile).sort(), extra.sort(), step.item);
    assert.notDeepEqual(step.tiles!.slice(0, step.answer!.length), step.answer, step.item);
  }
});

test('english: no two items mean the same, so that a meaning has one right answer', async () => {
  const meanings = items(await load('english')).map((item) => item.meaning);
  assert.equal(new Set(meanings).size, meanings.length);
});

// What each word and phrase must say, so that no reading or meaning can change unnoticed.
const WORDS: [string, string, string][] = [
  ['あお', 'ao', 'blue'],
  ['いえ', 'ie', 'house'],
  ['うえ', 'ue', 'up, above'],
  ['あう', 'au', 'to meet'],
  ['いい', 'ii', 'good'],
  ['あか', 'aka', 'red'],
  ['かお', 'kao', 'face'],
  ['えき', 'eki', 'station'],
  ['いけ', 'ike', 'pond'],
  ['ここ', 'koko', 'here'],
  ['かく', 'kaku', 'to write'],
  ['すし', 'sushi', 'sushi'],
  ['あさ', 'asa', 'morning'],
  ['かさ', 'kasa', 'umbrella'],
  ['いす', 'isu', 'chair'],
  ['せき', 'seki', 'seat'],
  ['しお', 'shio', 'salt'],
  ['した', 'shita', 'below, under'],
  ['くち', 'kuchi', 'mouth'],
  ['つくえ', 'tsukue', 'desk'],
  ['そと', 'soto', 'outside'],
  ['たかい', 'takai', 'tall, expensive'],
  ['とけい', 'tokei', 'clock, watch'],
  ['ねこ', 'neko', 'cat'],
  ['いぬ', 'inu', 'dog'],
  ['なつ', 'natsu', 'summer'],
  ['にく', 'niku', 'meat'],
  ['おかね', 'okane', 'money'],
  ['なに', 'nani', 'what'],
  ['はな', 'hana', 'flower'],
  ['ひと', 'hito', 'person'],
  ['ふね', 'fune', 'boat, ship'],
  ['はこ', 'hako', 'box'],
  ['ほし', 'hoshi', 'star'],
  ['まち', 'machi', 'town'],
  ['みみ', 'mimi', 'ear'],
  ['むし', 'mushi', 'insect'],
  ['うみ', 'umi', 'sea'],
  ['もの', 'mono', 'thing'],
  ['やま', 'yama', 'mountain'],
  ['ゆき', 'yuki', 'snow'],
  ['よむ', 'yomu', 'to read'],
  ['ふゆ', 'fuyu', 'winter'],
  ['やすみ', 'yasumi', 'rest, holiday'],
  ['そら', 'sora', 'sky'],
  ['とり', 'tori', 'bird'],
  ['はる', 'haru', 'spring'],
  ['これ', 'kore', 'this'],
  ['いろ', 'iro', 'colour'],
  ['くるま', 'kuruma', 'car'],
  ['あめ', 'ame', 'rain'],
  ['わたし', 'watashi', 'I, me'],
  ['かわ', 'kawa', 'river'],
  ['にわ', 'niwa', 'garden'],
  ['ほん', 'hon', 'book'],
  ['てんき', 'tenki', 'weather'],
  ['みかん', 'mikan', 'mandarin orange'],
  ['かぎ', 'kagi', 'key'],
  ['ごご', 'gogo', 'afternoon'],
  ['げんき', 'genki', 'healthy, well'],
  ['みぎ', 'migi', 'right (side)'],
  ['かぜ', 'kaze', 'wind'],
  ['みず', 'mizu', 'water'],
  ['かぞく', 'kazoku', 'family'],
  ['ひざ', 'hiza', 'knee'],
  ['じかん', 'jikan', 'time'],
  ['だれ', 'dare', 'who'],
  ['でんわ', 'denwa', 'telephone'],
  ['まど', 'mado', 'window'],
  ['ともだち', 'tomodachi', 'friend'],
  ['たべる', 'taberu', 'to eat'],
  ['かばん', 'kaban', 'bag'],
  ['えんぴつ', 'enpitsu', 'pencil'],
  ['さんぽ', 'sanpo', 'a walk'],
  ['おちゃ', 'ocha', 'tea'],
  ['きょう', 'kyou', 'today'],
  ['しゃしん', 'shashin', 'photo'],
  ['りょこう', 'ryokou', 'travel'],
  ['ひゃく', 'hyaku', 'hundred'],
  ['ぎゅうにゅう', 'gyuunyuu', 'milk'],
  ['びょういん', 'byouin', 'hospital'],
  ['じゅう', 'juu', 'ten'],
  ['きって', 'kitte', 'stamp'],
  ['がっこう', 'gakkou', 'school'],
  ['ざっし', 'zasshi', 'magazine'],
];
const SPANISH: [string, string, string][] = [
  ['casa', 'KA-sa', 'house'],
  ['mesa', 'ME-sa', 'table'],
  ['libro', 'LEE-bro', 'book'],
  ['sol', 'sol', 'sun'],
  ['luna', 'LOO-na', 'moon'],
  ['niño', 'NEE-nyo', 'boy'],
  ['año', 'AH-nyo', 'year'],
  ['calle', 'KA-yeh', 'street'],
  ['llave', 'YA-beh', 'key'],
  ['España', 'es-PAH-nya', 'Spain'],
  ['hola', 'O-la', 'hello'],
  ['adiós', 'a-DYOS', 'goodbye'],
  ['por favor', 'por fa-VOR', 'please'],
  ['gracias', 'GRA-syas', 'thank you'],
  ['buenos días', 'BWE-nos DEE-as', 'good morning'],
  ['me llamo', 'meh YA-mo', 'my name is'],
  ['Me llamo Ana', 'meh YA-mo A-na', 'my name is Ana'],
  ['mucho gusto', 'MOO-cho GOOS-to', 'nice to meet you'],
  ['¿y tú?', 'ee TOO', 'and you?'],
  ['¿cómo te llamas?', 'KO-mo teh YA-mas', 'what’s your name?'],
  ['la casa', 'la KA-sa', 'the house'],
  ['el libro', 'el LEE-bro', 'the book'],
  ['el gato', 'el GA-to', 'the cat'],
  ['la mesa', 'la ME-sa', 'the table'],
  ['la casa roja', 'la KA-sa RO-ha', 'the red house'],
  ['el gato negro', 'el GA-to NE-gro', 'the black cat'],
  ['el libro rojo', 'el LEE-bro RO-ho', 'the red book'],
  ['la mesa negra', 'la ME-sa NE-gra', 'the black table'],
];

const said = (list: Item[]) => list.map((item) => [item.text, item.reading, item.meaning]).sort();

test('japanese: every item has the planned reading and meaning', async () => {
  const pack = await load('japanese');
  const characters = [...ROMAJI].map(([text, reading]): [string, string, string] => [
    text, reading, text === 'を' ? 'the sound o, which marks the object of a verb' : `the sound ${reading}`,
  ]);
  // Before a vowel sound, を is read o.
  characters.find(([text]) => text === 'を')![1] = 'o';
  characters.push(['っ', 'tsu', 'a small tsu, which doubles the next sound']);
  assert.deepEqual(said(items(pack)), [...characters, ...WORDS].sort());
});

test('japanese: characters that sound like another say so', async () => {
  const pack = await load('japanese');
  assert.equal(pack.items['ぢ']!.note, 'Sounds the same as じ, and is rare.');
  assert.equal(pack.items['づ']!.note, 'Sounds the same as ず, and is rare.');
  assert.equal(pack.items['を']!.note, 'Sounds like お, and is used to mark the object of a verb.');
});

test('spanish: every item has the planned reading guide and meaning', async () => {
  const pack = await load('spanish');
  assert.deepEqual(said(items(pack)), [...SPANISH].sort());
});

test('spanish: me is explained as myself and te as yourself', async () => {
  const pack = await load('spanish');
  for (const id of ['Me llamo Ana', '¿cómo te llamas?']) {
    const step = steps(pack).find((each) => each.type === 'order' && each.item === id)!;
    const text = `${step.hint} ${step.why![0]!.text}`;
    assert.match(text, /myself/, id);
    assert.match(text, /yourself/, id);
    assert.doesNotMatch(text, /is for “(I|you)”/, id);
  }
});

test('spanish: the article stop does not claim that every noun takes el or la', async () => {
  const pack = await load('spanish');
  const stop = allStops(pack).find((each) => each.id === 'el-la')!;
  assert.match(stop.summary, /^Most nouns take one of them/);
});

async function makeStrokes(svg: string, unit = 'one') {
  const root = await mkdtemp(join(tmpdir(), 'strokes-'));
  const pack = join(root, 'packs', 'sample');
  await mkdir(join(pack, 'units'), { recursive: true });
  await mkdir(join(root, 'kanji'));
  await writeFile(join(pack, 'pack.json'), JSON.stringify({ units: [unit], features: { tracing: true } }));
  await writeFile(join(pack, 'items.json'), JSON.stringify([{ id: 'a', text: 'a' }]));
  await writeFile(join(pack, 'units', 'one.json'), JSON.stringify({ stops: [{ steps: [{ type: 'trace', item: 'a' }] }] }));
  await writeFile(join(root, 'kanji', '00061.svg'), svg);
  const tool = join(import.meta.dirname, '..', 'tools', 'make-strokes.ts');
  const run = spawnSync(process.execPath, [tool, root, join(root, 'packs')], { encoding: 'utf8' });
  const strokes = await json(pack, 'strokes.json').catch(() => undefined);
  await rm(root, { recursive: true, force: true });
  return { status: run.status, output: run.stderr, strokes };
}

test('make-strokes: takes every path in order', async () => {
  const result = await makeStrokes('<svg><path id="1" d="M1,2c3,4"/>\n<path id="2" d="M5,6"/></svg>');
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(result.strokes, { a: ['M1,2c3,4', 'M5,6'] });
});

test('make-strokes: fails when a path cannot be read, or a unit name is unsafe', async () => {
  const lost = await makeStrokes('<svg><path d="M1,2"/><path id="no-data"/></svg>');
  assert.notEqual(lost.status, 0);
  assert.match(lost.output, /2 path elements/);
  assert.equal(lost.strokes, undefined);
  const unsafe = await makeStrokes('<svg><path d="M1,2"/></svg>', '../units/one');
  assert.notEqual(unsafe.status, 0);
  assert.match(unsafe.output, /unit name/);
  assert.equal(unsafe.strokes, undefined);
});
