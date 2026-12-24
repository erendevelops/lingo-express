// The ticket: an answer to pick, and what happens to it. The welcome's check and lessons share it.
import { h } from './dom.ts';

/** A row of answers, also picked with the number keys. */
export function choiceTickets(options: string[], onpick: (option: string, ticket: HTMLElement) => void, name = 'tk choice'): HTMLButtonElement[] {
  return options.map((option, index) => {
    const number = h('small', {}, h('span', { 'aria-hidden': true }, String(index + 1)));
    const ticket = h('button', { type: 'button', class: name, 'data-press': true, 'data-key': index + 1 }, number, h('strong', {}, option));
    ticket.onclick = () => {
      if (ticket.getAttribute('aria-disabled') !== 'true') onpick(option, ticket);
    };
    return ticket as HTMLButtonElement;
  });
}

addEventListener('keydown', (event) => {
  if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || !/^[1-9]$/.test(event.key)) return;
  if ((event.target as Element).closest?.('input')) return;
  document.querySelector<HTMLElement>(`.choice[data-key="${event.key}"]`)?.click();
});

/**
 * No word is broken on a ticket that is picked as an answer. Where the longest does not fit, all the tickets
 * of the question are set smaller together. The word on a sign is fitted the same way. Call it
 * once they are on the page.
 */
export function fitTickets(): void {
  for (const kind of ['.choice strong', '.coupler strong', '#face .big']) {
    const texts = [...document.querySelectorAll<HTMLElement>(kind)];
    for (const each of texts) each.style.fontSize = '';
    const scale = Math.min(1, ...texts.filter((each) => each.clientWidth > 0).map((each) => each.clientWidth / each.scrollWidth));
    if (scale === 1) continue;
    // Widths are whole pixels, so a little is left over.
    const size = parseFloat(getComputedStyle(texts[0]!).fontSize) * scale * 0.97;
    for (const each of texts) each.style.fontSize = `${size}px`;
  }
}
addEventListener('resize', fitTickets);
