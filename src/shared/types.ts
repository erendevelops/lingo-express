/** `welcome` is the day the app was set up: nothing is due, and nothing was ridden or missed. */
export type DayStatus = 'partial' | 'done' | 'skipped' | 'left-early' | 'welcome';
export interface DayRecord { status: DayStatus; secondsLeft?: number; bootTime?: number; /** How long Windows had been running, in milliseconds, when this was written. */ uptime?: number; endedBySystem?: boolean }
/** The language of the interface. */
export type Ui = 'en' | 'tr';
export interface Settings { minutes: number; startWithWindows: boolean; sounds: boolean; ui: Ui }
export interface CardState { due: string; data: unknown; lastCorrect: boolean }
export interface LineProgress { cards: Record<string, CardState>; stop: number; step: number; rides: number; placed: boolean }
export interface AppState { version: 1; firstRunDone: boolean; line: string; settings: Settings; skipDays: string[]; days: Record<string, DayRecord>; lines: Record<string, LineProgress> }

export type ItemKind = 'character' | 'word' | 'phrase';
export interface Item { id: string; kind: ItemKind; text: string; /** What the voice says when `text` alone would be said wrongly, or `''` for nothing. */ say?: string; reading: string; accept?: string[]; meaning: string; note?: string; confuse?: Record<string, string>; source: string; reviewed: boolean }
export type StepType = 'recognise' | 'meaning' | 'recall' | 'listen' | 'trace' | 'build' | 'read' | 'order';
export interface Step { type: StepType; item: string; ask?: 'reading' | 'text'; tiles?: string[]; answer?: string[]; hint?: string; why?: { tile: string; slot: number; text: string }[]; otherwise?: string }
export interface Stop { id: string; name: string; title: string; summary: string; items: string[]; steps: Step[] }
export interface Unit { id: string; name: string; stops: Stop[] }
export interface PackManifest { id: string; lineName: string; language: string; lang: string; glyph: string; version: string; license: string; /** The interface languages that the course is offered in. Without this, in all. */ speakers?: Ui[]; plannedRides: number; units: string[]; comingLater: { unit: string; stops: string[] }[]; features: { tracing: boolean }; theme: { colour: string; press: string; paper: string; paper2: string; hatch: string; radius: number; scenery: 'paddies' | 'olives' | 'meadows' } }
export interface Pack { manifest: PackManifest; units: Unit[]; items: Record<string, Item>; strokes: Record<string, string[]> }
/** `introduce` lists the items to show and explain before the step is asked. */
export interface RideStep extends Step { key: string; group: StepType | 'review'; review: boolean; introduce: string[]; options?: string[] }

/** The verdict gives facts, which the screen puts into words. */
export interface Verdict {
  correct: boolean;
  wrongAt?: number;
  /** Only words from the pack. */
  reason?: string;
  /** How a typed answer compares with `text`, the spelling asked for. */
  spelling?: { kind: 'full' | 'nearly' | 'written'; text: string };
  /** The right order, when the pack gives no reason. */
  order?: string;
  /** The question comes back in this ride, once this many more steps have been asked. */
  again?: { step: RideStep; after: number };
}

export interface WordRow { id: string; text: string; reading: string; meaning: string; kind: ItemKind; strength: 1 | 2 | 3; comesBack: { days: number; date: string /* YYYY-MM-DD */ }; reviewed: boolean }
export interface LineInfo { manifest: PackManifest; stops: { id: string; unit: string; name: string; title: string; summary: string; state: 'did' | 'next' | 'later'; /** When the stop is named after a single sign. */ reading?: string; /** When the stop teaches a whole row of signs. */ signs?: { text: string; reading: string }[]; /** How many words and phrases it teaches. */ words: number }[]; /** The id of the current stop, `''` past the end, and how many of its steps are done. */ place: { stop: string; done: number; of: number }; words: WordRow[]; rides: number; unreviewed: boolean }
export type Phase = 'welcome' | 'due' | 'riding' | 'arrived' | 'free';
export interface RideResult {
  /** The time ran out with a lesson half done. */
  early: boolean;
  opensPc: boolean;
  /** Begun after the day's ride or skip. */
  extra: boolean;
  /** The time ran out or nothing was left to do: not ended with End Ride. */
  complete: boolean;
  /** The ids of the stops finished. */
  reached: string[];
  /** Whether steps of the stop that is now current were done in this ride. */
  moved: boolean;
  /** Everything answered, each once: whether it was new, and whether it was ever missed. */
  items: { id: string; kind: ItemKind; text: string; reading: string; meaning: string; fresh: boolean; missed: boolean }[];
}
export interface Snapshot { phase: Phase; locked: boolean; settings: Settings; skipsLeft: number; week: { state: 'done' | 'skipped' | 'missed' | 'today' | 'later' }[]; /** Which of the week's days is today. */ today: number; line: LineInfo; lines: { id: string; name: string; glyph: string; lang: string; colour: string; rides: number; plannedRides: number; /** How many stops are built. */ stops: number; paper: string; hatch: string }[]; /** The ride now running only practises, with no new stop ahead. */ practice?: boolean; result?: RideResult }

/** What the screens can ask of the app. */
export interface AppBridge {
  snapshot(): Promise<Snapshot>;
  startRide(): Promise<{ steps: RideStep[]; pack: Pack; secondsLeft: number }>;
  answer(key: string, answer: string | string[]): Promise<Verdict>;
  traced(key: string, done: boolean): Promise<void>;
  /** An empty list means: arrive now. */
  more(): Promise<RideStep[]>;
  endRide(): Promise<Snapshot>;
  skip(): Promise<Snapshot>;
  openPc(): Promise<void>;
  /** Puts the app out of the way. Refused while locked. */
  close(): Promise<void>;
  setSettings(s: Partial<Settings>): Promise<Snapshot>;
  setLine(id: string): Promise<Snapshot>;
  placementStart(line: string): Promise<{ step: RideStep | null; pack: Pack }>;
  placementAnswer(answer: string | null): Promise<{ step: RideStep | null; knownStops: number }>;
  finishWelcome(s: { minutes: number; startWithWindows: boolean; place: boolean }): Promise<Snapshot>;
  activity(): void;
  alive(): void;
  on(event: 'tick' | 'time-up' | 'changed', fn: (data: { secondsLeft: number; held: boolean }) => void): void;
  /** Whether the window can be seen at all. */
  on(event: 'shown', fn: (data: { shown: boolean }) => void): void;
}
