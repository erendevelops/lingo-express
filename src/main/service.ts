// Everything the app does, without Electron. The host shows the window and locks or opens the PC.
// The rule throughout: whatever goes wrong, the PC ends up open.
import { judge } from '../engine/answers.ts';
import { allStops, checkPack, type CoursePack } from '../engine/pack.ts';
import { answerPlacement, applyPlacement, startPlacement, type PlacementState } from '../engine/placement.ts';
import { grade } from '../engine/reviews.ts';
import { againAfter, askAgain, firstSteps, moreSteps, newProgress } from '../engine/ride.ts';
import { dayKey, daysAway, isRideDue, newState, settleDay, skipsLeft, skipToday, uiFor } from '../engine/schedule.ts';
import type { AppBridge, AppState, LineProgress, Pack, Phase, RideResult, RideStep, Settings, Snapshot, Verdict } from '../shared/types.ts';
import { RideClock } from './clock.ts';
import { clampMinutes, type Store } from './store.ts';
import { AWAY_SECONDS } from './triggers.ts';
import { lineView, weekday, weekView } from './view.ts';

export interface Host { showLocked(): void; openPc(): void; setStartup(on: boolean): void; /** Puts right an entry that is there or should be. */ keepStartup(): void; send(event: 'tick' | 'time-up' | 'changed', data?: unknown): void }

/** How long the screen stays after a skip, for the hole to be punched. */
const SKIP_OPEN_MS = 900;
/** How long after a locked ride the PC opens by itself. */
const OPEN_AFTER_MS = 60_000;
/** With less time than this left, no more steps are handed out. */
const MORE_SECONDS = 90;
/** A missed question comes back this often in one ride at most. */
const AGAIN_MOST = 2;
/** Two boot times this close are the same boot. So is an uptime that has grown by more than this: a new boot starts from zero. */
const SAME_BOOT_MS = 60_000;
/** The time left is written down whenever this much more of it has gone. */
const SAVE_EVERY_SECONDS = 5;

interface Ride {
  locked: boolean;
  lineId: string;
  pack: Pack;
  clock: RideClock;
  secondsLeft: number;
  /** The time left as it was last written down. */
  savedSeconds: number;
  daysAway: number;
  begunAt: Date;
  /** Begun after the day's ride or skip. */
  extra: boolean;
  /** When there was last input, and whether a long wait for it ended on a later day than the lock's. */
  usedAt: number;
  leftOvernight: boolean;
  /** Every step handed out, of which the first `next` are answered. */
  steps: RideStep[];
  next: number;
  verdicts: Map<string, Verdict>;
  /** Missed questions that wait for enough steps to come back after. */
  missed: RideStep[];
  /** How many times each item's question has come back. */
  asked: Map<string, number>;
  /** The ids of the stops finished. */
  reached: string[];
  /** The ids of the stops that had a step of theirs done. */
  stepped: Set<string>;
  /** The items answered: whether each was new, and whether it was ever missed. */
  practised: Map<string, { fresh: boolean; missed: boolean }>;
  noMore: boolean;
  over: boolean;
}

/** An ended ride by ids, so that it can be told in whatever language is then chosen. */
interface Ended extends Omit<RideResult, 'items'> { lineId: string; items: [id: string, how: { fresh: boolean; missed: boolean }][] }

/** Calls into the host, which may be losing its window. Says whether the call worked. */
function attempt(call: () => void): boolean {
  try {
    call();
    return true;
  } catch (error) {
    console.error(error);
    return false;
  }
}

function usable(pack: Pack): boolean {
  try {
    const { manifest, units, items, strokes } = pack;
    const problems = checkPack({ manifest, units, items: Object.values(items), strokes });
    if (problems.length > 0) console.error(`Invalid pack:\n${problems.join('\n')}`);
    return problems.length === 0;
  } catch (error) {
    console.error('Invalid pack:', error);
    return false;
  }
}

export class AppService implements Omit<AppBridge, 'on' | 'alive'> {
  #store: Store;
  #packs: Map<string, CoursePack>;
  #host: Host;
  #now: () => Date;
  #bootTime: number;
  #uptime: () => number;
  #state: AppState;
  /** When the lock went on; its day is the one that the lock's ride or skip settles. */
  #lockedAt: Date | undefined;
  /** The running ride, or the last one, so that a repeated answer gets the same verdict. */
  #ride: Ride | undefined;
  #result: Ended | undefined;
  /** Set from the end of a locked ride until the host has been told to open the PC. */
  #opening: { since: number } | undefined;
  /** Set while the opening that a skip promised has still to come. Only opening ends it. */
  #skipTimer: ReturnType<typeof setTimeout> | undefined;
  #placement: { lineId: string; pack: Pack; state: PlacementState } | undefined;
  /** The settings changes in the order asked, each begun only when the one before is over. */
  #choices: Promise<unknown> = Promise.resolve();
  /** How many times a lock has gone on. */
  #locks = 0;
  #ending = false;

  private constructor(o: { store: Store; packs: Map<string, CoursePack>; host: Host; now: () => Date; bootTime: number; uptime: () => number }, state: AppState) {
    this.#store = o.store;
    this.#packs = o.packs;
    this.#host = o.host;
    this.#now = o.now;
    this.#bootTime = o.bootTime;
    this.#uptime = o.uptime;
    this.#state = state;
  }

  /** `locale` is the system's, which a new install takes its language from. */
  static async create(o: { store: Store; packs: CoursePack[]; host: Host; now: () => Date; bootTime: number; uptime: () => number; locale: string }): Promise<AppService> {
    // Courses for everybody come first, so that a new install starts on one of them.
    const some = (course: CoursePack) => Number(course.base.manifest.speakers !== undefined);
    const packs = new Map(o.packs.filter((course) => usable(course.base)).sort((a, b) => some(a) - some(b)).map((course) => [course.base.manifest.id, course]));
    const first = packs.keys().next().value;
    if (first === undefined) throw new Error('No course pack could be loaded');
    const app = new AppService({ ...o, packs }, await o.store.load(() => newState(first, uiFor(o.locale))));
    await app.#settleForcedClose();
    return app;
  }

  /** A ride left unfinished in this same boot, with Windows not ending it, was closed by force. */
  async #settleForcedClose() {
    const now = this.#now();
    const today = this.#state.days[dayKey(now)];
    if (today?.status !== 'partial' || today.endedBySystem || today.bootTime === undefined) return;
    const sameBoot = Math.abs(today.bootTime - this.#bootTime) <= SAME_BOOT_MS
      // The clock may have been put right since, which moves the boot time but not the uptime.
      || (today.uptime !== undefined && this.#uptime() - today.uptime > SAME_BOOT_MS);
    if (!sameBoot) return;
    this.#state = settleDay(this.#state, now, { status: 'left-early' });
    await this.#save();
  }

  /** Whether a start with Windows is wanted. Before the setup is done there is nothing to go by. */
  get startsInBackground(): boolean {
    return !this.#state.firstRunDone || this.#state.settings.startWithWindows;
  }

  /** At each start of the app: an entry that does not work would keep it from ever starting with Windows. */
  keepStartup(): void {
    if (this.#state.firstRunDone && this.#state.settings.startWithWindows) attempt(() => this.#host.keepStartup());
  }

  // The lock

  wake(): void {
    if (this.#ending) this.#carryOn();
    const now = this.#now();
    if (!isRideDue(this.#state, now)) return;
    if (this.#lockedAt && dayKey(this.#lockedAt) === dayKey(now)) return;
    // A locked ride that someone is at stays: the PC may only have been locked for a moment around 04:00.
    const ride = this.#running();
    if (ride?.locked && !ride.leftOvernight && now.getTime() - ride.usedAt < AWAY_SECONDS * 1000) return;
    this.#lock(now);
  }

  /** Waking means that Windows did not end after all. */
  #carryOn() {
    this.#ending = false;
    if (!this.#lockedAt) return;
    const ride = this.#running();
    if (ride) this.#writeRideTime(ride);
    else this.#writePartial(this.#state.days[dayKey(this.#lockedAt)]!.secondsLeft!);
    void this.#save();
  }

  #lock(now: Date) {
    // What a skip has promised happens first, never after the new lock.
    if (this.#skipTimer) this.#open();
    const full = this.#state.settings.minutes * 60;
    const left = Math.min(this.#state.days[dayKey(now)]?.secondsLeft ?? full, full);
    this.#ride = undefined;
    this.#result = undefined;
    if (left <= 0) {
      this.#state = settleDay(this.#state, now, { status: 'done' });
      // A lock from an earlier day may still be on.
      if (this.#lockedAt) this.#open();
    } else {
      // The new lock takes the place of an opening that was still to come.
      this.#opening = undefined;
      this.#lockedAt = now;
      this.#locks++;
      this.#writePartial(left);
      if (!attempt(() => this.#host.showLocked())) return this.#fail();
    }
    void this.#save();
    this.#send('changed');
  }

  /** A lock left standing overnight becomes the new day's, unless its ride is under way. */
  #moveToToday() {
    if (this.#running()) return;
    const now = this.#now();
    if (this.#lockedAt && dayKey(this.#lockedAt) !== dayKey(now) && isRideDue(this.#state, now)) this.#lock(now);
  }

  #writePartial(secondsLeft: number) {
    const record = { status: 'partial' as const, secondsLeft, bootTime: this.#bootTime, uptime: this.#uptime(), ...(this.#ending && { endedBySystem: true }) };
    this.#state = settleDay(this.#state, this.#lockedAt!, record);
  }

  #writeRideTime(ride: Ride) {
    ride.savedSeconds = ride.secondsLeft;
    this.#writePartial(ride.secondsLeft);
  }

  /** Lets go of the lock and tells the host, at once. */
  #open() {
    clearTimeout(this.#skipTimer);
    this.#skipTimer = undefined;
    this.#lockedAt = undefined;
    this.#opening = undefined;
    attempt(() => this.#host.openPc());
  }

  /** The host has let go of the lock by itself, because the screen crashed or froze. */
  released(): void {
    if (!this.#lockedAt && !this.#opening) return;
    if (this.#lockedAt) {
      this.#state = settleDay(this.#state, this.#lockedAt, { status: 'left-early' });
      // The lock may be left from an earlier day, and today must not lock again either.
      const now = this.#now();
      if (isRideDue(this.#state, now)) this.#state = settleDay(this.#state, now, { status: 'left-early' });
      this.#ride = undefined;
      this.#lockedAt = undefined;
    }
    // A skip's opening has nothing left to open.
    clearTimeout(this.#skipTimer);
    this.#skipTimer = undefined;
    this.#opening = undefined;
    void this.#save();
    this.#send('changed');
  }

  /** Something needed for the ride is broken: open the PC and do not lock it again today. */
  #fail() {
    if (!this.#lockedAt) return;
    this.#state = settleDay(this.#state, this.#lockedAt, { status: 'left-early' });
    this.#ride = undefined;
    this.#open();
    void this.#save();
    this.#send('changed');
  }

  #guard<T>(work: () => T): T {
    try {
      return work();
    } catch (error) {
      console.error(error);
      this.#fail();
      throw error;
    }
  }

  #requireUnlocked() {
    if (this.#lockedAt) throw new Error('This waits until the ride is over');
  }

  async skip(): Promise<Snapshot> {
    this.#moveToToday();
    if (!this.#lockedAt || this.#running()) throw new Error('There is no ride waiting to be skipped');
    this.#state = skipToday(this.#state, this.#lockedAt);
    this.#lockedAt = undefined;
    this.#opening = { since: this.#now().getTime() };
    // Set before the save, so that nothing the page or the disk does can hold it back.
    this.#skipTimer = setTimeout(() => this.#open(), SKIP_OPEN_MS);
    await this.#save();
    return this.snapshot();
  }

  async openPc(): Promise<void> {
    this.#requireUnlocked();
    this.#result = undefined;
    if (this.#opening) this.#open();
  }

  /** The dashboard's Close: out of the way, whether or not an opening was still to come. */
  async close(): Promise<void> {
    this.#requireUnlocked();
    this.#result = undefined;
    this.#open();
  }

  /** The record is on disk before this returns: Windows may end the process as soon as it does. */
  async systemEnding(): Promise<void> {
    this.#ending = true;
    const at = this.#lockedAt ?? this.#now();
    const record = this.#state.days[dayKey(at)];
    if (record?.status !== 'partial') return;
    const secondsLeft = this.#running()?.locked ? this.#ride!.secondsLeft : record.secondsLeft;
    this.#state = settleDay(this.#state, at, { ...record, secondsLeft, endedBySystem: true });
    try {
      this.#store.saveNow(this.#state);
    } catch (error) {
      console.error('Could not save:', error);
      await this.#save();
    }
  }

  // The ride

  #running(): Ride | undefined {
    return this.#ride && !this.#ride.over ? this.#ride : undefined;
  }

  #rideContext(ride: Ride) {
    const { minutes } = this.#state.settings;
    return { pack: ride.pack, progress: this.#progress(ride.lineId), minutes, daysAway: ride.daysAway, at: this.#now(), extra: ride.extra };
  }

  async startRide(): Promise<{ steps: RideStep[]; pack: Pack; secondsLeft: number }> {
    if (!this.#state.firstRunDone) throw new Error('Set the app up first');
    // A ride now could be minimised halfway, or leave the window locked.
    if (this.#opening) throw new Error('Open the PC first');
    this.#moveToToday();
    const ride = this.#running() ?? this.#guard(() => this.#newRide());
    return structuredClone({ steps: ride.steps.slice(ride.next), pack: ride.pack, secondsLeft: ride.secondsLeft });
  }

  #newRide(): Ride {
    const now = this.#now();
    const locked = this.#lockedAt !== undefined;
    const seconds = (locked ? this.#state.days[dayKey(this.#lockedAt!)]?.secondsLeft : undefined) ?? this.#state.settings.minutes * 60;
    const clock = new RideClock(seconds);
    clock.activity(now.getTime());
    clock.tick(now.getTime());
    const lineId = this.#lineId();
    const today = this.#state.days[dayKey(now)]?.status;
    const ride: Ride = {
      locked, lineId, pack: this.#pack(lineId), clock, secondsLeft: seconds, savedSeconds: seconds, daysAway: daysAway(this.#state, now), begunAt: now,
      // Extra rides do not use up tomorrow's lesson.
      extra: !locked && (today === 'done' || today === 'skipped'), usedAt: now.getTime(), leftOvernight: false,
      steps: [], next: 0, verdicts: new Map(), missed: [], asked: new Map(), reached: [], stepped: new Set(), practised: new Map(), noMore: false, over: false,
    };
    ride.steps = firstSteps(this.#rideContext(ride));
    this.#result = undefined;
    this.#ride = ride;
    return ride;
  }

  activity(): void {
    const ride = this.#running();
    if (!ride) return;
    const now = this.#now();
    // Noted here because, after a night away, input can come before the wake.
    if (ride.locked && now.getTime() - ride.usedAt >= AWAY_SECONDS * 1000 && dayKey(now) !== dayKey(this.#lockedAt!)) ride.leftOvernight = true;
    ride.usedAt = now.getTime();
    ride.clock.activity(now.getTime());
  }

  tick(): void {
    const now = this.#now().getTime();
    // The phase stays `arrived` after the PC opens by itself, until openPc or a new ride: the
    // result is still there to be read.
    // A clock set back would put the moment of opening far in the future.
    if (this.#opening && (now - this.#opening.since >= OPEN_AFTER_MS || now < this.#opening.since)) {
      this.#open();
      this.#send('changed');
    }
    const ride = this.#running();
    if (!ride) return;
    // The host calls this from a timer, so nothing is thrown back to it.
    try {
      const { secondsLeft, held, ended } = ride.clock.tick(now);
      ride.secondsLeft = secondsLeft;
      this.#send('tick', { secondsLeft, held });
      if (ended) {
        this.#finish(ride, true, true);
        void this.#save();
        this.#send('time-up', { secondsLeft, held });
      } else if (ride.locked && ride.savedSeconds - secondsLeft >= SAVE_EVERY_SECONDS) {
        this.#writeRideTime(ride);
        void this.#save();
      }
    } catch (error) {
      console.error(error);
      // A locked ride that fails is reported by #fail. A free one is only dropped, so the screen is told here.
      const free = !this.#lockedAt;
      this.#fail();
      // A free ride that fails would otherwise fail again every second.
      this.#ride = undefined;
      if (free) this.#send('changed');
    }
  }

  /** `complete` when the time ran out or nothing was left to do. */
  #finish(ride: Ride, timeUp: boolean, complete: boolean) {
    ride.over = true;
    const progress = this.#progress(ride.lineId);
    this.#setProgress(ride.lineId, { ...progress, rides: progress.rides + 1 });
    const current = allStops(ride.pack)[progress.stop];
    const ended: Ended = {
      lineId: ride.lineId,
      early: timeUp && ride.steps.slice(ride.next).some((step) => !step.review),
      opensPc: ride.locked,
      extra: ride.extra,
      complete,
      reached: ride.reached,
      moved: current !== undefined && ride.stepped.has(current.id),
      items: [...ride.practised],
    };
    // Told once now: a result that cannot be told fails the ride here, where that opens the PC.
    this.#told(ended);
    this.#result = ended;
    if (ride.locked) {
      this.#state = settleDay(this.#state, this.#lockedAt!, { status: 'done' });
      this.#lockedAt = undefined;
      this.#opening = { since: this.#now().getTime() };
    } else if (complete) {
      // A whole ride is the ride of the day it began, unless that day has one or was skipped: also on the
      // setup day, on a day that was left early, and before any lock has come.
      const status = this.#state.days[dayKey(ride.begunAt)]?.status;
      if (status !== 'done' && status !== 'skipped') this.#state = settleDay(this.#state, ride.begunAt, { status: 'done' });
    }
  }

  /** The step with this key, when it is the one whose turn it is. */
  #turn(key: string): RideStep | undefined {
    const ride = this.#running();
    const step = ride?.steps[ride.next];
    if (step?.key === key) return step;
    if (this.#ride?.verdicts.has(key)) return undefined;
    throw new Error(`Not the step to answer: ${key}`);
  }

  /** Moves past a step. `correct` is left out when there is nothing to grade. */
  #completeStep(ride: Ride, step: RideStep, correct: boolean | undefined) {
    let progress = this.#progress(ride.lineId);
    if (correct !== undefined) {
      const card = Object.hasOwn(progress.cards, step.item) ? progress.cards[step.item] : undefined;
      const graded = grade(card, correct, this.#now());
      progress = { ...progress, cards: { ...progress.cards, [step.item]: graded } };
      // The card also remembers a miss from before this ride, or before a restart, on the same day.
      const before = ride.practised.get(step.item) ?? { fresh: card === undefined, missed: false };
      ride.practised.set(step.item, { ...before, missed: before.missed || !correct || !graded.lastCorrect });
    }
    if (!step.review) {
      // The key of a stop's step is `stop:<id of the stop>:<place of the step>`.
      const colon = step.key.lastIndexOf(':');
      const stops = allStops(ride.pack);
      const at = stops.findIndex((stop) => stop.id === step.key.slice('stop:'.length, colon));
      const place = Number(step.key.slice(colon + 1)) + 1;
      const done = place === stops[at]!.steps.length;
      ride.stepped.add(stops[at]!.id);
      if (done) ride.reached.push(stops[at]!.id);
      progress = { ...progress, stop: done ? at + 1 : at, step: done ? 0 : place };
    }
    this.#setProgress(ride.lineId, progress);
    ride.next++;
    if (ride.locked) this.#writeRideTime(ride);
  }

  /** Puts a missed question further on in the ride, or keeps it until there are steps to put it after. */
  #comeBack(ride: Ride, step: RideStep): Verdict['again'] {
    const time = (ride.asked.get(step.item) ?? 0) + 1;
    if (time > AGAIN_MOST) return undefined;
    ride.asked.set(step.item, time);
    const again = askAgain(step, time);
    const after = againAfter(ride.steps.slice(ride.next), step.item);
    if (after === undefined) ride.missed.push(again);
    else ride.steps.splice(ride.next + after, 0, again);
    return after === undefined ? undefined : { step: again, after };
  }

  async answer(key: string, answer: string | string[]): Promise<Verdict> {
    const step = this.#turn(key);
    const ride = this.#ride!;
    if (!step) return structuredClone(ride.verdicts.get(key)!);
    const verdict = this.#guard(() => {
      const judged = judge(step, ride.pack, answer);
      this.#completeStep(ride, step, step.type === 'trace' ? undefined : judged.correct);
      const again = judged.correct ? undefined : this.#comeBack(ride, step);
      return again ? { ...judged, again } : judged;
    });
    ride.verdicts.set(key, verdict);
    await this.#save();
    return structuredClone(verdict);
  }

  async traced(key: string, done: boolean): Promise<void> {
    const step = this.#turn(key);
    if (!step) return;
    if (step.type !== 'trace') throw new Error(`Not a step to trace: ${key}`);
    const ride = this.#ride!;
    this.#guard(() => this.#completeStep(ride, step, done ? true : undefined));
    ride.verdicts.set(key, { correct: done });
    await this.#save();
  }

  async more(): Promise<RideStep[]> {
    const ride = this.#running();
    if (!ride) return [];
    if (ride.next === ride.steps.length) {
      if (ride.secondsLeft < MORE_SECONDS) return [];
      const fresh = this.#guard(() => moreSteps(this.#rideContext(ride), ride.steps.at(-1)?.item));
      ride.noMore = fresh.length === 0;
      ride.steps.push(...fresh);
      for (const step of ride.missed.splice(0)) {
        const after = againAfter(ride.steps.slice(ride.next), step.item);
        if (after !== undefined) ride.steps.splice(ride.next + after, 0, step);
      }
    }
    return structuredClone(ride.steps.slice(ride.next));
  }

  async endRide(): Promise<Snapshot> {
    const ride = this.#running();
    const ranOut = ride !== undefined && ride.next === ride.steps.length && (ride.noMore || ride.secondsLeft < MORE_SECONDS);
    if (this.#lockedAt && !ranOut) throw new Error('The ride is not over yet');
    if (ride) {
      this.#guard(() => this.#finish(ride, false, ranOut));
      await this.#save();
    }
    return this.snapshot();
  }

  #told({ lineId, items, ...ended }: Ended): RideResult {
    const pack = this.#pack(lineId);
    return {
      ...ended,
      items: items.map(([id, how]) => {
        const { kind, text, reading, meaning } = pack.items[id]!;
        return { id, kind, text, reading, meaning, ...how };
      }),
    };
  }

  // Settings, lines and the welcome

  /** The course in the language of the interface, or in English when it has no text in it. */
  #pack(lineId: string): Pack {
    const { base, texts } = this.#packs.get(lineId)!;
    return texts[this.#state.settings.ui] ?? base;
  }

  /** Whether a course is offered in the language of the interface. The one being learnt always is. */
  #offered(lineId: string): boolean {
    const { speakers } = this.#packs.get(lineId)!.base.manifest;
    return !speakers || speakers.includes(this.#state.settings.ui) || lineId === this.#lineId();
  }

  /** The saved line, or the first one while its pack is missing. */
  #lineId(): string {
    return this.#packs.has(this.#state.line) ? this.#state.line : this.#packs.keys().next().value!;
  }

  #progress(lineId: string): LineProgress {
    return Object.hasOwn(this.#state.lines, lineId) ? this.#state.lines[lineId]! : newProgress();
  }

  #setProgress(lineId: string, progress: LineProgress) {
    this.#state = { ...this.#state, lines: { ...this.#state.lines, [lineId]: progress } };
  }

  #applySettings(s: Partial<Settings>) {
    const settings = { ...this.#state.settings };
    if (Number.isFinite(s.minutes)) settings.minutes = clampMinutes(s.minutes!);
    if (typeof s.startWithWindows === 'boolean') settings.startWithWindows = s.startWithWindows;
    if (typeof s.sounds === 'boolean') settings.sounds = s.sounds;
    if (s.ui === 'en' || s.ui === 'tr') settings.ui = s.ui;
    this.#state = { ...this.#state, settings };
  }

  /**
   * A choice that cannot be kept is refused, so that the screen never shows what will be forgotten.
   * Changes are made one at a time, so that each starts from what is really saved. Only they wait in
   * that line: a lock, a skip, an opening and the end of Windows never do.
   */
  async setSettings(s: Partial<Settings>): Promise<Snapshot> {
    this.#requireUnlocked();
    const locks = this.#locks;
    const turn = this.#choices.then(() => {
      // A lock that came meanwhile refuses the change, even if it has gone again.
      if (locks !== this.#locks) throw new Error('This waits until the ride is over');
      return this.#keepSettings(s);
    });
    this.#choices = turn.catch(() => {});
    return turn;
  }

  async #keepSettings(s: Partial<Settings>): Promise<Snapshot> {
    const before = this.#state.settings;
    this.#applySettings(s);
    const after = this.#state.settings;
    if (!(await this.#save())) {
      this.#state = { ...this.#state, settings: before };
      throw new Error('The setting could not be saved');
    }
    // Windows is told only of what was kept.
    if (after.startWithWindows !== before.startWithWindows) attempt(() => this.#host.setStartup(after.startWithWindows));
    return this.snapshot();
  }

  async setLine(id: string): Promise<Snapshot> {
    this.#requireUnlocked();
    if (!this.#packs.has(id)) throw new Error(`Unknown line: ${id}`);
    if (this.#opening) throw new Error('Open the PC first');
    // The last ride was on the other line.
    if (id !== this.#lineId()) this.#result = undefined;
    this.#state = { ...this.#state, line: id };
    await this.#save();
    return this.snapshot();
  }

  async placementStart(line: string): Promise<{ step: RideStep | null; pack: Pack }> {
    if (!this.#packs.has(line)) throw new Error(`Unknown line: ${line}`);
    const pack = this.#pack(line);
    this.#placement = { lineId: line, pack, state: startPlacement(pack) };
    return structuredClone({ step: this.#placement.state.asked.at(-1)!, pack });
  }

  async placementAnswer(answer: string | null): Promise<{ step: RideStep | null; knownStops: number }> {
    const placement = this.#placement;
    if (!placement) throw new Error('No placement check is running');
    const { pack } = placement;
    if (!placement.state.done) {
      const correct = answer !== null && judge(placement.state.asked.at(-1)!, pack, answer).correct;
      placement.state = answerPlacement(placement.state, pack, correct);
    }
    const { done, asked, knownStops } = placement.state;
    return structuredClone({ step: done ? null : asked.at(-1)!, knownStops });
  }

  /** Refused, like a setting, when it cannot be saved. It waits in the same line, so that a second try starts clean. */
  async finishWelcome(s: { minutes: number; startWithWindows: boolean; place: boolean }): Promise<Snapshot> {
    const turn = this.#choices.then(() => this.#keepWelcome(s));
    this.#choices = turn.catch(() => {});
    return turn;
  }

  async #keepWelcome(s: { minutes: number; startWithWindows: boolean; place: boolean }): Promise<Snapshot> {
    if (this.#state.firstRunDone) throw new Error('The app is already set up');
    const now = this.#now();
    const before = this.#state;
    this.#applySettings(s);
    if (s.place && this.#placement) {
      const { lineId, pack, state } = this.#placement;
      this.#state = { ...this.#state, line: lineId };
      // Progress that survived a damaged state file is worth more than a new check.
      if (Object.keys(this.#progress(lineId).cards).length === 0) this.#setProgress(lineId, applyPlacement(state, pack, now));
    }
    // Today is neither due nor done: the first locked ride comes tomorrow.
    if (isRideDue({ ...this.#state, firstRunDone: true }, now)) this.#state = settleDay(this.#state, now, { status: 'welcome' });
    this.#state = { ...this.#state, firstRunDone: true };
    if (!(await this.#save())) {
      this.#state = before;
      throw new Error('The setup could not be saved');
    }
    this.#placement = undefined;
    // Windows is told only of what was kept.
    attempt(() => this.#host.setStartup(this.#state.settings.startWithWindows));
    return this.snapshot();
  }

  // What the screens show

  #phase(): Phase {
    if (!this.#state.firstRunDone) return 'welcome';
    if (this.#running()) return 'riding';
    if (this.#lockedAt) return 'due';
    return this.#result ? 'arrived' : 'free';
  }

  async snapshot(): Promise<Snapshot> {
    return this.#guard(() => {
      const now = this.#now();
      const phase = this.#phase();
      const lineId = this.#lineId();
      const lines = [...this.#packs.keys()].filter((key) => this.#offered(key)).map((key) => {
        const pack = this.#pack(key);
        const { id, lineName: name, glyph, lang, plannedRides, theme: { colour, paper, hatch } } = pack.manifest;
        return { id, name, glyph, lang, colour, rides: this.#progress(id).rides, plannedRides, stops: allStops(pack).length, paper, hatch };
      });
      return structuredClone({
        phase,
        locked: this.#lockedAt !== undefined,
        settings: this.#state.settings,
        skipsLeft: skipsLeft(this.#state, now),
        week: weekView(this.#state.days, now),
        today: weekday(now),
        line: lineView(this.#pack(lineId), this.#progress(lineId), now),
        lines,
        // A ride with a stop's steps in it moves on, whenever it was begun.
        ...(phase === 'riding' && this.#ride!.extra && this.#ride!.steps.every((step) => step.review) && { practice: true }),
        ...(phase === 'arrived' && { result: this.#told(this.#result!) }),
      });
    });
  }

  #send(event: 'tick' | 'time-up' | 'changed', data?: unknown) {
    attempt(() => this.#host.send(event, data));
  }

  /** A failed save loses nothing: the state stays here and goes out with the next one. */
  async #save(): Promise<boolean> {
    try {
      await this.#store.save(this.#state);
      return true;
    } catch (error) {
      console.error('Could not save:', error);
      return false;
    }
  }
}
