import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { judge, typedIndex } from '../src/engine/answers.ts';
import { allStops, readPack } from '../src/engine/pack.ts';
import type { Pack, RideStep, StepType } from '../src/shared/types.ts';

const load = (name: string) => readPack(join(import.meta.dirname, '..', 'packs', name));
const japanese = await load('japanese');
const spanish = await load('spanish');

const ride = (type: StepType, item: string, more: Partial<RideStep> = {}): RideStep =>
  ({ type, item, key: 'k', group: 'read', review: false, introduce: [], ...more });
/** The pack's own step, so that hints and reasons are the real ones. */
function packStep(pack: Pack, type: StepType, item: string): RideStep {
  const step = allStops(pack).flatMap((stop) => stop.steps).find((each) => each.type === type && each.item === item);
  assert.ok(step, `${type} ${item}`);
  return ride(type, item, step);
}
const reading = (item: string, answer: string) => judge(ride('read', item, { ask: 'reading' }), japanese, answer);
const text = (item: string, answer: string) => judge(ride('read', item, { ask: 'text' }), spanish, answer);

test('a typed reading ignores case, spaces, hyphens and apostrophes', () => {
  for (const answer of ['KYOU', ' kyou ', 'kyō', 'kyō'.normalize('NFD'), 'ky ou', 'kyo-u', 'kyo’u', "kyo'u"]) {
    assert.deepEqual(reading('きょう', answer), { correct: true }, answer);
  }
});

test('a wrong reading names the full spelling and where it went wrong', () => {
  assert.deepEqual(reading('きょう', 'kyo'), { correct: false, wrongAt: 3, spelling: { kind: 'full', text: 'kyou' } });
  assert.deepEqual(reading('きょう', ''), { correct: false, wrongAt: 0 });
  assert.equal(reading('きょう', 'kyuu').wrongAt, 2);
});

test('the full spelling is given only for a reading with letters left out', () => {
  assert.deepEqual(reading('いい', 'i').spelling, { kind: 'full', text: 'ii' });
  assert.deepEqual(reading('かお', 'kae'), { correct: false, wrongAt: 2 });
  assert.deepEqual(reading('きょう', 'kyuu'), { correct: false, wrongAt: 2 });
});

test('other accepted spellings are right', () => {
  assert.equal(reading('し', 'si').correct, true);
  assert.equal(reading('を', 'wo').correct, true);
  assert.equal(reading('を', 'o').correct, true);
});

test('typed text ignores case, extra spaces and punctuation', () => {
  assert.deepEqual(text('¿y tú?', '  Y   TÚ '), { correct: true });
  assert.deepEqual(text('¿cómo te llamas?', '¡cómo te llamas!.'), { correct: true });
  assert.deepEqual(text('por favor', 'por, favor'), { correct: true });
  assert.deepEqual(text('adiós', 'adiós'.normalize('NFD')), { correct: true });
});

test('a missing accent is right, with the proper spelling given', () => {
  assert.deepEqual(text('adiós', 'adios'), { correct: true, spelling: { kind: 'nearly', text: 'adiós' } });
  assert.deepEqual(text('¿cómo te llamas?', 'como te llamas'), { correct: true, spelling: { kind: 'nearly', text: '¿cómo te llamas?' } });
});

test('a tilde on n makes a different letter, not an accent', () => {
  assert.deepEqual(text('niño', 'nino'), { correct: false, wrongAt: 2, spelling: { kind: 'written', text: 'niño' } });
  assert.deepEqual(text('niño', 'niño'.normalize('NFD')), { correct: true });
  assert.equal(text('luna', 'luña').correct, false);
  assert.equal(text('España', 'espana').correct, false);
});

test('marks that are part of a letter in other scripts are not ignored', () => {
  assert.equal(judge(ride('read', 'かぎ', { ask: 'text' }), japanese, 'かき').correct, false);
});

test('wrong typed text gives the first wrong letter', () => {
  assert.equal(text('la casa roja', 'el casa roja').wrongAt, 0);
  assert.equal(text('la casa roja', 'el casa roja').correct, false);
  assert.equal(text('la casa roja', 'la casa rojo').wrongAt, 11);
  assert.equal(text('la casa roja', 'la casa rojo').correct, false);
  assert.equal(text('la casa roja', 'la roja casa').wrongAt, 3);
  assert.equal(text('la casa roja', 'la roja casa').correct, false);
  assert.deepEqual(text('casa', ''), { correct: false, wrongAt: 0, spelling: { kind: 'written', text: 'casa' } });
});

test('order: the first wrong slot is explained by why, then otherwise', () => {
  const step = packStep(spanish, 'order', 'la casa roja');
  assert.deepEqual(judge(step, spanish, ['la', 'casa', 'roja']), { correct: true });
  assert.deepEqual(judge(step, spanish, ['el', 'casa', 'roja']), { correct: false, wrongAt: 0, reason: 'Casa is a “la” word, so “el” can’t pull it.' });
  assert.deepEqual(judge(step, spanish, ['la', 'casa', 'rojo']), { correct: false, wrongAt: 2, reason: 'Casa is a “la” word, so “rojo” has to become “roja” to couple.' });
  assert.deepEqual(judge(step, spanish, ['la', 'roja', 'casa']), { correct: false, wrongAt: 1, reason: 'The order is “the”, then the noun, then its colour.' });
  assert.equal(judge(step, spanish, ['la', 'casa']).wrongAt, 2);
  assert.equal(judge(step, spanish, []).wrongAt, 0);
});

test('order and build without any reason show the right answer', () => {
  const order = { ...packStep(spanish, 'order', 'la casa roja'), why: undefined, otherwise: undefined };
  assert.deepEqual(judge(order, spanish, ['casa', 'la', 'roja']), { correct: false, wrongAt: 0, order: 'la casa roja' });
  const build = packStep(japanese, 'build', 'あお');
  assert.deepEqual(judge(build, japanese, ['あ', 'お']), { correct: true });
  assert.deepEqual(judge(build, japanese, ['お', 'あ']), { correct: false, wrongAt: 0, order: 'あお' });
});

test('recognise takes the chosen reading and explains a confusion', () => {
  const step = ride('recognise', 'あ');
  assert.deepEqual(judge(step, japanese, 'a'), { correct: true });
  assert.deepEqual(judge(step, japanese, 'o'), { correct: false, reason: japanese.items['あ']!.confuse!.o });
  assert.deepEqual(judge(step, japanese, 'e'), { correct: false });
  assert.deepEqual(judge(step, japanese, 'constructor'), { correct: false });
});

test('meaning takes the chosen meaning', () => {
  const step = ride('meaning', 'casa');
  assert.deepEqual(judge(step, spanish, 'house'), { correct: true });
  assert.deepEqual(judge(step, spanish, 'table'), { correct: false });
});

test('a trace is checked on screen, so a finished one is right', () => {
  assert.deepEqual(judge(ride('trace', 'あ'), japanese, 'あ'), { correct: true });
});

test('a place in the cleaned answer is found again in what was typed', () => {
  assert.equal(typedIndex('k-a o', 'reading', 2), 4);
  assert.equal(typedIndex('  kab', 'reading', 2), 4);
  assert.equal(typedIndex('¿Buenos  dias xx', 'text', 11), 14);
  assert.equal(typedIndex('la  cosa', 'text', 4), 5);
  // Too short: there is no letter to mark.
  assert.equal(typedIndex('ka', 'reading', 2), undefined);
});

test('a written answer takes the Turkish ı as i and a curly apostrophe as a straight one', async () => {
  const english = await load('english');
  const written = (item: string, answer: string) => judge({ type: 'read', item, ask: 'text', key: 'k', group: 'read', review: false, introduce: [] }, english, answer);
  assert.equal(written('think', 'thınk').correct, true);
  assert.equal(written("I don't know", 'ı don’t know').correct, true);
  assert.equal(written("I don't know", 'I dont know').correct, false);
});

test('a reading takes the Turkish ı and İ as i, and the wrong letter is still found', () => {
  for (const answer of ['ıı', 'İİ', 'İİ'.normalize('NFD'), 'Iİ']) assert.deepEqual(reading('いい', answer), { correct: true }, answer);
  const wrong = reading('きょう', 'KİYOU');
  assert.equal(wrong.wrongAt, 1);
  assert.equal(typedIndex('KİYOU', 'reading', 1), 1);
  assert.equal(typedIndex('İ İz', 'reading', 2), 3);
  assert.deepEqual(text('niño', 'NİÑO'), { correct: true });
});
