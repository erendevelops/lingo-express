// A word on the station sign, answered with the ticket that says what it means.
import type { Lesson } from './lesson.ts';
import { choice } from './recognise.ts';

export const meaning: Lesson = (step, pack, ui, answer) => choice('meaning', step, pack, ui, answer);
