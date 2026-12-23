// The words of the interface, in the language it is now in. Ask for them when they are shown, never
// keep them: the language can change.
import type { Ui } from '../../shared/types.ts';
import { en } from './en.ts';
import { tr } from './tr.ts';

/** The shape of a table: the English one, with any text in place of its own. */
type Widen<T> = T extends string ? string
  : T extends Node ? T
  : T extends (...given: infer A) => infer R ? (...given: A) => Widen<R>
  : { [K in keyof T]: Widen<T[K]> };
export type Texts = Widen<typeof en>;

export const TABLES: Record<Ui, Texts> = { en, tr };
/** Each language by its own name, and what the choice between them is called in both. */
export const UI_NAMES: Record<Ui, string> = { tr: 'Türkçe', en: 'English' };
export const LANGUAGE_CHOICE = 'Language / Dil';
/** For clock times and letter case, which follow the interface. */
const LOCALES: Record<Ui, string> = { en: 'en-GB', tr: 'tr-TR' };

let current: Ui = 'en';

export const t = (): Texts => TABLES[current];
export const ui = (): Ui => current;
export const locale = () => LOCALES[current];
/** Clock times in English keep the system's own form when that is an English one. */
export const clockLocale = () => (current === 'en' && /^en\b/i.test(navigator.language) ? navigator.language : locale());

/** Says whether that was a change, so that what is on screen needs drawing again. */
export function setUi(next: Ui): boolean {
  if (next === current) return false;
  current = next;
  document.documentElement.lang = next;
  return true;
}

export const capital = (text: string) => text.charAt(0).toLocaleUpperCase(locale()) + text.slice(1);
