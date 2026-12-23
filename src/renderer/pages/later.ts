// PLACEHOLDER pages: Task 8 builds the Line Map, Words and Settings. For now each has its heading only.
import type { Snapshot } from '../../shared/types.ts';
import { h } from '../dom.ts';
import type { Page } from '../shell.ts';

function page(title: string, ...more: HTMLElement[]): Page {
  return { content: [h('div', { class: 'head' }, h('div', {}, h('h1', { tabindex: -1 }, title), ...more))] };
}

export function mapPage(s: Snapshot): Page {
  const note = s.line.unreviewed ? [h('p', {}, 'This course hasn’t been checked by a fluent speaker yet.')] : [];
  return page('Line Map', ...note);
}

export const wordsPage = (): Page => page('Words');
export const settingsPage = (): Page => page('Settings');
