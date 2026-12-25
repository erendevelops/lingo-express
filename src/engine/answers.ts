// Decides whether an answer is right and, if not, what to tell the learner.
import type { Pack, RideStep, Verdict } from '../shared/types.ts';

export type { Verdict };

/** A Turkish keyboard's capital I is İ, which would otherwise become an i with a second dot. */
const tidy = (text: string) => text.normalize('NFC').replace(/İ/g, 'i').trim().toLowerCase().replace(/\s+/g, ' ');
/** For readings, how the letters are grouped does not matter, and neither does the dot of an i. */
const asReading = (text: string) => tidy(text).replace(/ı/g, 'i').replace(/[ \-'’]/g, '');
/** For written answers, punctuation is not asked for, and a dotless ı is an i from a Turkish keyboard. */
const asText = (text: string) => tidy(tidy(text).replace(/ı/g, 'i').replace(/[‘’]/g, "'").replace(/[¿?¡!.,]/g, ''));
/**
 * Drops accents from Latin letters. The tilde of ñ stays, because ñ is a letter of its own,
 * and so do the marks of other scripts.
 */
const withoutAccents = (text: string) =>
  text
    .normalize('NFD')
    .replace(/(\p{Script=Latin})([\u0300-\u036f]+)/gu, (_, letter: string, marks: string) =>
      letter + (letter === 'n' && marks.includes('\u0303') ? '\u0303' : ''))
    .normalize('NFC');

/**
 * `Verdict.wrongAt` counts in the answer as it was compared. This finds that place among the characters
 * typed, so that the screen can mark it. Nothing is marked when the answer was only too short.
 */
export function typedIndex(typed: string, ask: 'reading' | 'text', wrongAt: number): number | undefined {
  const chars = [...typed.normalize('NFC')];
  const compared = (text: string) => (ask === 'reading' ? asReading(text) : withoutAccents(asText(text)));
  for (let i = 0; i < chars.length; i++) {
    // A letter after the prefix keeps a space at its end from being trimmed away.
    if (compared(`${chars.slice(0, i + 1).join('')}x`).length - 1 <= wrongAt) continue;
    while (i < chars.length - 1 && /\s/.test(chars[i]!)) i++;
    return i;
  }
  return undefined;
}

/** Where two texts or lists first differ. */
function firstDifference(given: ArrayLike<string>, right: ArrayLike<string>): number {
  let at = 0;
  while (at < given.length && given[at] === right[at]) at++;
  return at;
}

function judgeOrder(step: RideStep, placed: string[]): Verdict {
  const answer = step.answer!;
  const wrongAt = firstDifference(placed, answer);
  if (wrongAt === answer.length && placed.length === answer.length) return { correct: true };
  const why = step.why?.find((each) => each.slot === wrongAt && each.tile === placed[wrongAt]);
  const reason = why?.text ?? step.otherwise;
  if (reason !== undefined) return { correct: false, wrongAt, reason };
  return { correct: false, wrongAt, order: answer.join(step.type === 'order' ? ' ' : '') };
}

/** Whether this is that spelling with some letters left out, and nothing else changed. */
function isCutShort(typed: string, spelling: string): boolean {
  let at = 0;
  for (const letter of spelling) if (letter === typed[at]) at++;
  return typed.length > 0 && at === typed.length;
}

export function judge(step: RideStep, pack: Pack, answer: string | string[]): Verdict {
  if (step.type === 'order' || step.type === 'build') return judgeOrder(step, [answer].flat());
  // The strokes are checked on screen, and only a finished trace is graded here.
  if (step.type === 'trace') return { correct: true };

  const item = pack.items[step.item]!;
  const given = [answer].flat().join('');
  if (step.type === 'meaning') return { correct: given === item.meaning };
  if (step.type === 'recall' || step.type === 'listen') return { correct: given === item.text };
  if (step.type === 'recognise') {
    if (given === item.reading) return { correct: true };
    const reason = item.confuse && Object.hasOwn(item.confuse, given) ? item.confuse[given] : undefined;
    return reason === undefined ? { correct: false } : { correct: false, reason };
  }

  if (step.ask === 'reading') {
    const typed = asReading(given);
    const spellings = [item.reading, ...(item.accept ?? [])].map(asReading);
    if (spellings.includes(typed)) return { correct: true };
    const wrongAt = Math.max(...spellings.map((spelling) => firstDifference(typed, spelling)));
    // The headline gives the right reading already. It is worth saying again when letters were only left out.
    return spellings.some((spelling) => isCutShort(typed, spelling))
      ? { correct: false, wrongAt, spelling: { kind: 'full', text: item.reading } }
      : { correct: false, wrongAt };
  }

  const typed = asText(given);
  const right = asText(item.text);
  if (typed === right) return { correct: true };
  if (withoutAccents(typed) === withoutAccents(right)) return { correct: true, spelling: { kind: 'nearly', text: item.text } };
  return { correct: false, wrongAt: firstDifference(withoutAccents(typed), withoutAccents(right)), spelling: { kind: 'written', text: item.text } };
}
