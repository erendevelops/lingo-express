// The ticket: an answer to pick, and what happens to it. The welcome's check and lessons share it.
import { h } from './dom.ts';
import { calm, kick, spring } from './motion.ts';
import { snd } from './sound.ts';

/** A row of answers, also picked with the number keys. */
export function choiceTickets(options: string[], onpick: (option: string, ticket: HTMLElement) => void): HTMLButtonElement[] {
  return options.map((option, index) => {
    const number = h('small', {}, h('span', { 'aria-hidden': true }, String(index + 1)));
    const ticket = h('button', { type: 'button', class: 'tk choice', 'data-press': true, 'data-key': index + 1 }, number, h('strong', {}, option));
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
 * of the question are set smaller together. The word on a new item's sign is fitted the same way. Call it
 * once they are on the page.
 */
export function fitTickets(): void {
  for (const kind of ['.choice strong', '.coupler strong', '.plate b']) {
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

/** Punches a hole in the ticket, and lets the piece fall. */
export function punch(ticket: HTMLElement): void {
  snd.punch();
  const box = ticket.getBoundingClientRect();
  ticket.classList.add('punched');
  kick(ticket, 's', -2.4, 500, 15);
  kick(ticket, 'r', 40, 300, 12);
  if (calm.matches) return;
  const chad = h('i', { class: 'chad', 'aria-hidden': true });
  chad.style.left = `${box.right - 38.5}px`;
  chad.style.top = `${box.top + box.height * 0.62 - 10.5}px`;
  document.body.append(chad);
  chad.animate(
    [
      { transform: 'none' },
      { transform: 'translate(10px,-34px) rotateX(200deg)', easing: 'cubic-bezier(.5,0,1,.6)', offset: 0.28 },
      { transform: 'translate(34px,420px) rotateX(900deg)' },
    ],
    { duration: 950, easing: 'cubic-bezier(0,.5,.6,1)' },
  );
  setTimeout(() => chad.remove(), 1000);
}

/** A wrong ticket wobbles and falls off the ledge. */
export function dropTicket(ticket: HTMLElement, later: (fn: () => void, ms: number) => void = setTimeout): void {
  kick(ticket, 'x', 340, 200, 9);
  ticket.style.zIndex = '3';
  ticket.style.pointerEvents = 'none';
  later(() => spring(ticket, { y: innerHeight, r: 34 }, 16, 3), calm.matches ? 0 : 330);
}
