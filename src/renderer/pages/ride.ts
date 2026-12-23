// The ride's screen: the window grown large, the steps in the sidebar, and the arrival.
import type { RideStep, Snapshot } from '../../shared/types.ts';
import { courseText } from '../dom.ts';
import { message, part, phrase } from '../lessons/parts.ts';
import { calm, set, spring } from '../motion.ts';
import type { Scene } from '../scene.ts';
import { showRide, type RideSidebar } from '../shell.ts';
import { snd } from '../sound.ts';
import { t } from '../text/index.ts';
import { arrivalStation, nextStop } from './today.ts';

export const CRUISE = 620;
const FIRST_LIGHT = 0.2;
const ARRIVED_PAUSE_MS = 500;

let ride: { sidebar: RideSidebar; groups: string[]; total: number } | undefined;

const lightAt = (secondsLeft: number, total: number) => FIRST_LIGHT + (1 - FIRST_LIGHT) * (1 - secondsLeft / total);

export interface Start { steps: RideStep[]; secondsLeft: number }

/** Today's parts make way. Its window is hidden at once: the large one starts in the same place. */
function leavePage() {
  const hero = document.querySelector<HTMLElement>('.page .hero');
  if (hero) hero.style.visibility = 'hidden';
  document.querySelectorAll<HTMLElement>('.page > *').forEach((el, i) => spring(el, { o: 0, y: i ? 40 : -30 }, 200, 24));
}

/** Shows the ride's screen, for the lessons to fill. `from` is the small window on Today, which grows into the large one. */
export function enterRide(s: Snapshot, start: Start, o: { scene: Scene; endRide(): void; from?: DOMRect }): { at(groups: string[], place: number): void } {
  const { scene, from } = o;
  // A ride of practice arrives where the line was last left.
  const destination = s.practice ? arrivalStation(s).text : (nextStop(s.line)?.name ?? s.line.stops.at(-1)!.name);
  const total = s.settings.minutes * 60;
  const sidebar = showRide(destination, s.locked);
  ride = { sidebar, groups: [], total };
  sidebar.time(start.secondsLeft, false);

  const win = part('#win');
  for (const each of ['#win', '#msg', '#sill']) part(each).replaceChildren();
  scene.hold(false);
  if (from) {
    leavePage();
    snd.depart();
    scene.settle(0.36, 150);
    scene.show(part('#scene') as HTMLCanvasElement, win);
    scene.growFrom(from);
    scene.light(lightAt(start.secondsLeft, total));
    set(win, { o: 0 });
    setTimeout(() => spring(win, { o: 1 }, 120, 20), calm.matches ? 0 : 380);
  } else {
    scene.settle(lightAt(start.secondsLeft, total), CRUISE);
    scene.show(part('#scene') as HTMLCanvasElement, win);
    set(win, { o: 1 });
  }
  scene.cruise(CRUISE);
  return {
    at(groups, place) {
      ride!.groups = [...groups];
      sidebar.at(groups, place);
    },
  };
}

export function tickRide(scene: Scene, secondsLeft: number, held: boolean): void {
  if (!ride) return;
  ride.sidebar.time(secondsLeft, held);
  scene.light(lightAt(secondsLeft, ride.total));
  scene.hold(held);
}

function say(title: Node | string, text: string, lang: string) {
  message(title, text, { lang });
  part('#msg h1').focus({ preventScroll: true });
}

/** Slows into the station, and says where the large window was, for Today's to grow out of. */
export async function arrive(s: Snapshot, scene: Scene): Promise<DOMRect> {
  const station = arrivalStation(s);
  const win = part('#win');
  ride?.sidebar.at(ride.groups, ride.groups.length);
  ride?.sidebar.time(0, false);
  ride?.sidebar.arriving();
  win.replaceChildren();
  part('#sill').replaceChildren();
  const name = courseText('span', station.text, s.line.manifest.lang);
  const { lang } = s.line.manifest;
  const words = t().arrival;
  if (s.result!.early) say(words.timeToStop, words.placeSaved, lang);
  else if (s.result!.reached.length) say(phrase(...words.arrivingAt(name)), words.stopNext, lang);
  else say(words.pullingIn, words.placeSaved, lang);
  scene.light(1);
  const stopped = scene.arriveAt(station);
  scene.revealReading();
  await stopped;
  await new Promise((resolve) => setTimeout(resolve, calm.matches ? 0 : ARRIVED_PAUSE_MS));
  ride = undefined;
  return win.getBoundingClientRect();
}
