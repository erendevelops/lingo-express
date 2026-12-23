// Everything the app does, without Electron. The host shows the window and locks or opens the PC.
// The rule throughout: whatever goes wrong, the PC ends up open.
import { judge } from '../engine/answers.ts';
import { allStops, checkPack } from '../engine/pack.ts';
import { answerPlacement, applyPlacement, startPlacement, type PlacementState } from '../engine/placement.ts';
import { comesBack, grade, strength } from '../engine/reviews.ts';
import { firstSteps, moreSteps, newProgress } from '../engine/ride.ts';
import { dayKey, daysAway, isRideDue, newState, settleDay, skipsLeft, skipToday, weekKey } from '../engine/schedule.ts';
import type { AppBridge, AppState, LineInfo, LineProgress, Pack, Phase, RideResult, RideStep, Settings, Snapshot, Verdict } from '../shared/types.ts';
import { RideClock } from './clock.ts';
import { clampMinutes, type Store } from './store.ts';

export interface Host { showLocked(): void; openPc(): void; setStartup(on: boolean): void; send(event: 'tick' | 'time-up' | 'changed', data?: unknown): void }

/** How long after a locked ride the PC opens by itself. */
const OPEN_AFTER_MS = 20_000;
/** With less time than this left, no more steps are handed out. */
const MORE_SECONDS = 90;
/** Two boot times this close are the same boot. */
const SAME_BOOT_MS = 60_000;
/** The time left is written down whenever this much more of it has gone. */
const SAVE_EVERY_SECONDS = 5;
const STRIP_LENGTH = 10;
const TICKETS = 8;
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface Ride {
  locked: boolean;
  lineId: string;
  pack: Pack;
  clock: RideClock;
  secondsLeft: number;
  /** The time left as it was last written down. */
  savedSeconds: number;
  daysAway: number;
  /** Every step handed out, of which the first `next` are answered. */
  steps: RideStep[];
  next: number;
  verdicts: Map<string, Verdict>;
  reached: string[];
  /** Whether each item answered was right the last time. */
  tickets: Map<string, boolean>;
  noMore: boolean;
  over: boolean;
}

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
  #packs: Map<string, Pack>;
  #host: Host;
  #now: () => Date;
  #bootTime: number;
  #state: AppState;
  /** When the lock went on; its day is the one that the lock's ride or skip settles. */
  #lockedAt: Date | undefined;
  /** The running ride, or the last one, so that a repeated answer gets the same verdict. */
  #ride: Ride | undefined;
  #result: RideResult | undefined;
  /** Set from the end of a locked ride until the host has been told to open the PC. */
  #opening: { since: number } | undefined;
  #placement: { lineId: string; pack: Pack; state: PlacementState } | undefined;
  #ending = false;

  private constructor(o: { store: Store; packs: Map<string, Pack>; host: Host; now: () => Date; bootTime: number }, state: AppState) {
    this.#store = o.store;
    this.#packs = o.packs;
    this.#host = o.host;
    this.#now = o.now;
    this.#bootTime = o.bootTime;
    this.#state = state;
  }

  static async create(o: { store: Store; packs: Pack[]; host: Host; now: () => Date; bootTime: number }): Promise<AppService> {
    const packs = new Map(o.packs.filter(usable).map((pack) => [pack.manifest.id, pack]));
    const first = packs.keys().next().value;
    if (first === undefined) throw new Error('No course pack could be loaded');
    const app = new AppService({ ...o, packs }, await o.store.load(() => newState(first)));
    await app.#settleForcedClose();
    return app;
  }

  /** A ride left unfinished in this same boot, with Windows not ending it, was closed by force. */
  async #settleForcedClose() {
    const now = this.#now();
    const today = this.#state.days[dayKey(now)];
    if (today?.status !== 'partial' || today.endedBySystem || today.bootTime === undefined) return;
    if (Math.abs(today.bootTime - this.#bootTime) > SAME_BOOT_MS) return;
    this.#state = settleDay(this.#state, now, { status: 'left-early' });
    await this.#save();
  }

  // The lock

  wake(): void {
    const now = this.#now();
    if (!isRideDue(this.#state, now)) return;
    if (this.#lockedAt && dayKey(this.#lockedAt) === dayKey(now)) return;
    this.#lock(now);
  }

  #lock(now: Date) {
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
    const record = { status: 'partial' as const, secondsLeft, bootTime: this.#bootTime, ...(this.#ending && { endedBySystem: true }) };
    this.#state = settleDay(this.#state, this.#lockedAt!, record);
  }

  #writeRideTime(ride: Ride) {
    ride.savedSeconds = ride.secondsLeft;
    this.#writePartial(ride.secondsLeft);
  }

  /** Lets go of the lock and tells the host, at once. */
  #open() {
    this.#lockedAt = undefined;
    this.#opening = undefined;
    attempt(() => this.#host.openPc());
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
    this.#open();
    await this.#save();
    return this.snapshot();
  }

  async openPc(): Promise<void> {
    this.#requireUnlocked();
    this.#result = undefined;
    if (this.#opening) this.#open();
  }

  async systemEnding(): Promise<void> {
    this.#ending = true;
    const at = this.#lockedAt ?? this.#now();
    const record = this.#state.days[dayKey(at)];
    if (record?.status !== 'partial') return;
    const secondsLeft = this.#running()?.locked ? this.#ride!.secondsLeft : record.secondsLeft;
    this.#state = settleDay(this.#state, at, { ...record, secondsLeft, endedBySystem: true });
    await this.#save();
  }

  // The ride

  #running(): Ride | undefined {
    return this.#ride && !this.#ride.over ? this.#ride : undefined;
  }

  #rideContext(ride: Ride) {
    const { minutes } = this.#state.settings;
    return { pack: ride.pack, progress: this.#progress(ride.lineId), minutes, daysAway: ride.daysAway, at: this.#now() };
  }

  async startRide(): Promise<{ steps: RideStep[]; pack: Pack; secondsLeft: number }> {
    if (!this.#state.firstRunDone) throw new Error('Set the app up first');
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
    const ride: Ride = {
      locked, lineId, pack: this.#packs.get(lineId)!, clock, secondsLeft: seconds, savedSeconds: seconds, daysAway: daysAway(this.#state, now),
      steps: [], next: 0, verdicts: new Map(), reached: [], tickets: new Map(), noMore: false, over: false,
    };
    ride.steps = firstSteps(this.#rideContext(ride));
    this.#result = undefined;
    this.#ride = ride;
    return ride;
  }

  activity(): void {
    this.#running()?.clock.activity(this.#now().getTime());
  }

  tick(): void {
    const now = this.#now().getTime();
    // A clock set back would put the moment of opening far in the future.
    if (this.#opening && (now - this.#opening.since >= OPEN_AFTER_MS || now < this.#opening.since)) {
      this.#open();
      this.#send('changed');
    }
    const ride = this.#running();
    if (!ride) return;
    this.#guard(() => {
      const { secondsLeft, held, ended } = ride.clock.tick(now);
      ride.secondsLeft = secondsLeft;
      this.#send('tick', { secondsLeft, held });
      if (ended) {
        this.#finish(ride, true);
        void this.#save();
        this.#send('time-up', { secondsLeft, held });
      } else if (ride.locked && ride.savedSeconds - secondsLeft >= SAVE_EVERY_SECONDS) {
        this.#writeRideTime(ride);
        void this.#save();
      }
    });
  }

  #finish(ride: Ride, timeUp: boolean) {
    ride.over = true;
    const progress = this.#progress(ride.lineId);
    this.#setProgress(ride.lineId, { ...progress, rides: progress.rides + 1 });
    this.#result = {
      early: timeUp && ride.steps.slice(ride.next).some((step) => !step.review),
      reached: ride.reached,
      // The missed ones are the ones to see again, so they are never the ones left out.
      tickets: [...ride.tickets]
        .sort(([, a], [, b]) => Number(a) - Number(b))
        .slice(0, TICKETS)
        .map(([id, correct]) => ({ text: ride.pack.items[id]!.text, meaning: ride.pack.items[id]!.meaning, correct })),
      opensPc: ride.locked,
    };
    if (ride.locked) {
      this.#state = settleDay(this.#state, this.#lockedAt!, { status: 'done' });
      this.#lockedAt = undefined;
      this.#opening = { since: this.#now().getTime() };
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
      progress = { ...progress, cards: { ...progress.cards, [step.item]: grade(card, correct, this.#now()) } };
      ride.tickets.set(step.item, correct);
    }
    if (!step.review) {
      // The key of a stop's step is `stop:<id of the stop>:<place of the step>`.
      const colon = step.key.lastIndexOf(':');
      const stops = allStops(ride.pack);
      const at = stops.findIndex((stop) => stop.id === step.key.slice('stop:'.length, colon));
      const place = Number(step.key.slice(colon + 1)) + 1;
      const done = place === stops[at]!.steps.length;
      if (done) ride.reached.push(stops[at]!.name);
      progress = { ...progress, stop: done ? at + 1 : at, step: done ? 0 : place };
    }
    this.#setProgress(ride.lineId, progress);
    ride.next++;
    if (ride.locked) this.#writeRideTime(ride);
  }

  async answer(key: string, answer: string | string[]): Promise<Verdict> {
    const step = this.#turn(key);
    const ride = this.#ride!;
    if (!step) return { ...ride.verdicts.get(key)! };
    const verdict = this.#guard(() => {
      const judged = judge(step, ride.pack, answer);
      this.#completeStep(ride, step, step.type === 'trace' ? undefined : judged.correct);
      return judged;
    });
    ride.verdicts.set(key, verdict);
    await this.#save();
    return { ...verdict };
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
    }
    return structuredClone(ride.steps.slice(ride.next));
  }

  async endRide(): Promise<Snapshot> {
    const ride = this.#running();
    const ranOut = ride !== undefined && ride.next === ride.steps.length && (ride.noMore || ride.secondsLeft < MORE_SECONDS);
    if (this.#lockedAt && !ranOut) throw new Error('The ride is not over yet');
    if (ride) {
      this.#guard(() => this.#finish(ride, false));
      await this.#save();
    }
    return this.snapshot();
  }

  // Settings, lines and the welcome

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
    this.#state = { ...this.#state, settings };
  }

  async setSettings(s: Partial<Settings>): Promise<Snapshot> {
    this.#requireUnlocked();
    const before = this.#state.settings.startWithWindows;
    this.#applySettings(s);
    const { startWithWindows } = this.#state.settings;
    if (startWithWindows !== before) attempt(() => this.#host.setStartup(startWithWindows));
    await this.#save();
    return this.snapshot();
  }

  async setLine(id: string): Promise<Snapshot> {
    this.#requireUnlocked();
    if (!this.#packs.has(id)) throw new Error(`Unknown line: ${id}`);
    this.#state = { ...this.#state, line: id };
    await this.#save();
    return this.snapshot();
  }

  async placementStart(line: string): Promise<{ step: RideStep | null; pack: Pack }> {
    const pack = this.#packs.get(line);
    if (!pack) throw new Error(`Unknown line: ${line}`);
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

  async finishWelcome(s: { minutes: number; startWithWindows: boolean; place: boolean }): Promise<Snapshot> {
    if (this.#state.firstRunDone) throw new Error('The app is already set up');
    const now = this.#now();
    this.#applySettings(s);
    attempt(() => this.#host.setStartup(this.#state.settings.startWithWindows));
    if (s.place && this.#placement) {
      const { lineId, pack, state } = this.#placement;
      this.#state = { ...this.#state, line: lineId };
      // Progress that survived a damaged state file is worth more than a new check.
      if (Object.keys(this.#progress(lineId).cards).length === 0) this.#setProgress(lineId, applyPlacement(state, pack, now));
    }
    this.#placement = undefined;
    // Today is neither due nor done: the first locked ride comes tomorrow.
    if (isRideDue({ ...this.#state, firstRunDone: true }, now)) this.#state = settleDay(this.#state, now, { status: 'welcome' });
    this.#state = { ...this.#state, firstRunDone: true };
    await this.#save();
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
      const lines = [...this.#packs.values()].map(({ manifest }) => ({
        id: manifest.id, name: manifest.lineName, glyph: manifest.glyph, lang: manifest.lang,
        colour: manifest.theme.colour, rides: this.#progress(manifest.id).rides, plannedRides: manifest.plannedRides,
      }));
      return structuredClone({
        phase,
        locked: this.#lockedAt !== undefined,
        settings: this.#state.settings,
        skipsLeft: skipsLeft(this.#state, now),
        week: this.#week(now),
        line: this.#lineInfo(now),
        lines,
        ...(phase === 'arrived' && { result: this.#result }),
      });
    });
  }

  #week(now: Date): Snapshot['week'] {
    const today = dayKey(now);
    const [year, month, monday] = weekKey(now).split('-').map(Number) as [number, number, number];
    const firstUse = Object.keys(this.#state.days).sort()[0];
    return WEEK.map((label, index) => {
      const key = dayKey(new Date(year, month - 1, monday + index, 12));
      const status = this.#state.days[key]?.status;
      if (status === 'done' || status === 'skipped') return { label, state: status };
      if (key === today && status !== 'left-early') return { label, state: 'today' as const };
      const unused = status === undefined && firstUse !== undefined && key > firstUse;
      const missed = key <= today && (status === 'partial' || status === 'left-early' || unused);
      return { label, state: missed ? ('missed' as const) : ('later' as const) };
    });
  }

  #lineInfo(now: Date): LineInfo {
    const lineId = this.#lineId();
    const pack = this.#packs.get(lineId)!;
    const progress = this.#progress(lineId);
    const state = (stop: number): 'did' | 'next' | 'later' => (stop < progress.stop ? 'did' : stop === progress.stop ? 'next' : 'later');
    const stops = pack.units.flatMap((unit) => unit.stops.map((stop) => ({ unit: unit.name, stop })));

    // A stop is pictured by its characters, or by all its items when it teaches none.
    const strip = stops.flatMap(({ stop }, at) => {
      const characters = stop.items.filter((id) => pack.items[id]!.kind === 'character');
      return (characters.length > 0 ? characters : stop.items).map((id) => ({ at, text: pack.items[id]!.text, state: state(at) }));
    });
    // The current stop sits in the middle, with its neighbours either side.
    const current = Math.min(progress.stop, stops.length - 1);
    const first = strip.findIndex((each) => each.at === current);
    const size = strip.filter((each) => each.at === current).length;
    const from = Math.max(0, Math.min(first - Math.max(0, Math.floor((STRIP_LENGTH - size) / 2)), strip.length - STRIP_LENGTH));

    const words = Object.values(pack.items).filter((item) => Object.hasOwn(progress.cards, item.id)).map((item) => {
      const card = progress.cards[item.id]!;
      const { id, text, reading, meaning, kind, reviewed } = item;
      return { id, text, reading, meaning, kind, strength: strength(card, now), comesBack: comesBack(card, now), reviewed };
    });

    return {
      manifest: pack.manifest,
      stops: stops.map(({ unit, stop: { id, name, title, summary } }, at) => ({ id, unit, name, title, summary, state: state(at) })),
      strip: strip.slice(from, from + STRIP_LENGTH).map(({ text, state }) => ({ text, state })),
      words,
      rides: progress.rides,
    };
  }

  #send(event: 'tick' | 'time-up' | 'changed', data?: unknown) {
    attempt(() => this.#host.send(event, data));
  }

  /** A failed save loses nothing: the state stays here and goes out with the next one. */
  async #save(): Promise<void> {
    try {
      await this.#store.save(this.#state);
    } catch (error) {
      console.error('Could not save:', error);
    }
  }
}
