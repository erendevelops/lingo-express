// When each item should be asked again, using the FSRS-6 memory model.
// Nothing here is random, and the time is always passed in.
import { dateChrono, defineScheduler, Rating } from 'ts-fsrs';
import { schedulerDesiredRetentionMiddleware } from 'ts-fsrs/middlewares';
import { FSRS6_DEFAULT_WEIGHTS, FSRS6Model } from 'ts-fsrs/models/fsrs-6';
import type { CardState, LineProgress } from '../shared/types.ts';
import { dayKey } from './schedule.ts';

const scheduler = defineScheduler({ model: FSRS6Model, chrono: dateChrono })
  .use(schedulerDesiredRetentionMiddleware)
  // No short-term steps: the next review is always on a later day.
  .create({ config: { weights: FSRS6_DEFAULT_WEIGHTS, enableShortTerm: false, numRelearningSteps: 0, desiredRetention: 0.9 } });

const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type Card = ReturnType<typeof scheduler.newCard>;
/** What `CardState.data` holds: the scheduler's card with its dates as text, so that it survives JSON. */
type SavedCard = Omit<Card, 'dueAt' | 'lastReviewAt'> & { dueAt: string; lastReviewAt: string };

/** The start of the day after the one `at` belongs to. */
function nextDayStart(at: Date): Date {
  const [year, month, day] = dayKey(at).split('-').map(Number) as [number, number, number];
  return new Date(year, month - 1, day + 1, 4);
}

function restore(card: CardState): Card {
  const saved = card.data as SavedCard;
  return { ...saved, dueAt: new Date(saved.dueAt), lastReviewAt: new Date(saved.lastReviewAt) };
}

/**
 * A right answer is due when the model says, but not before tomorrow. A wrong one is due tomorrow,
 * and getting it right later the same day does not change that.
 *
 * The clock may be earlier than it was at the last review. The wait is then still counted from `at`.
 */
export function grade(card: CardState | undefined, correct: boolean, at: Date): CardState {
  if (card && correct && !card.lastCorrect && dayKey(new Date((card.data as SavedCard).lastReviewAt)) === dayKey(at)) return card;
  const before = card ? restore(card) : scheduler.newCard({ now: at });
  // The scheduler throws when given a time before the last review.
  const reviewAt = before.lastReviewAt && before.lastReviewAt > at ? before.lastReviewAt : at;
  const after = scheduler.review({ card: before, now: reviewAt, grade: correct ? Rating.Good : Rating.Again }).card;
  const dueAt = new Date(at.getTime() + (after.dueAt.getTime() - reviewAt.getTime()));
  const tomorrow = nextDayStart(at);
  const due = correct && dueAt > tomorrow ? dueAt : tomorrow;
  const data: SavedCard = { ...after, dueAt: dueAt.toISOString(), lastReviewAt: at.toISOString() };
  return { due: due.toISOString(), data, lastCorrect: correct };
}

export function markKnown(at: Date): CardState {
  return grade(undefined, true, at);
}

/** The chance, from 0 to 1, that the item is still remembered. */
export function retrievability(card: CardState, at: Date): number {
  const saved = card.data as SavedCard;
  const elapsedDays = Math.max(0, (at.getTime() - Date.parse(saved.lastReviewAt)) / DAY_MS);
  return scheduler.model.forgettingCurve(saved, elapsedDays);
}

export function dueItems(p: LineProgress, at: Date): string[] {
  const end = nextDayStart(at).getTime();
  return Object.entries(p.cards)
    .filter(([, card]) => Date.parse(card.due) < end)
    .map(([id, card]) => ({ id, remembered: retrievability(card, at) }))
    .sort((a, b) => a.remembered - b.remembered)
    .map(({ id }) => id);
}

/** 1 Fading, 2 Holding, 3 Strong. */
export function strength(card: CardState, _at: Date): 1 | 2 | 3 {
  const { stability } = card.data as SavedCard;
  return stability < 3 ? 1 : stability < 21 ? 2 : 3;
}

export function comesBack(card: CardState, at: Date): string {
  const due = new Date(card.due);
  // Day keys parse as midnight UTC, where every day has 24 hours.
  const days = (Date.parse(dayKey(due)) - Date.parse(dayKey(at))) / DAY_MS;
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  const [year, month, day] = dayKey(due).split('-').map(Number) as [number, number, number];
  return days <= 6 ? WEEKDAYS[new Date(year, month - 1, day).getDay()]! : `${day} ${MONTHS[month - 1]}`;
}
