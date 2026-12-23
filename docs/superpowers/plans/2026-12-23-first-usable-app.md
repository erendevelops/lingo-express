# First Usable App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Windows app that opens a locked dashboard once a day, runs a 5-10 minute ride through a real course (all hiragana; first Spanish unit), then opens the PC.

**Architecture:** Pure TypeScript engine (schedule, reviews, ride building, answer checking) with no Electron or DOM. A thin Electron main process owns state, the ride clock, the lock and a separate watchdog process. A renderer ported from the approved mockup draws everything and talks to main only through a typed preload bridge.

**Tech Stack:** Electron 45, TypeScript 7, esbuild, ts-fsrs 6, Node 22 built-in test runner. No UI framework.

**Spec:** `docs/superpowers/specs/2026-12-23-forcelanguage-design.md` and `visual-identity.md`. Visual authority: `mockups/dashboard.html`.

**Later plans (not here):** audio and listening, katakana onward, rest of Spanish, passages and conversation, installer.

## Global Constraints

- **Development must never lock this computer.** With env `FORCELANGUAGE_DEV=1` the window is a normal 1440x860 window: no kiosk, no always-on-top, no focus grabbing, no startup entry, no second-monitor covers. `npm run dev` and every test set it. Agents never run `npm start` or `npm run lock-test`; those are for the user.
- Data folder comes from env `FORCELANGUAGE_DATA` if set, else Electron `userData`. Tests always set it to a fresh temporary folder.
- Dependencies: runtime `ts-fsrs` only; dev `electron`, `typescript`, `esbuild`, `@types/node`. Nothing else.
- No code outside `packs/` may name or test for a specific language or pack id. Behaviour comes from pack data.
- Packs are JSON and Markdown only, never code. Text from packs or users reaches the DOM through `textContent`, never `innerHTML`.
- Day starts 04:00 local time. Week starts Monday 04:00. Two skips a week, no carry-over.
- Ride length 5-10 minutes, default 7. Clock pauses after 45 s without input. Hard end: the PC opens when time is up.
- No admin rights, no system policy changes. Ctrl+Alt+Del and Task Manager keep working. Failure always unlocks.
- No network requests at run time. Renderer: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, CSP `default-src 'self'; style-src 'self' 'unsafe-inline'`.
- No default browser controls visible. Text contrast at least 4.5:1. All features usable by keyboard. `prefers-reduced-motion` makes changes instant.
- Interface text in English, British spelling as in the mockup ("Recognise", "colours"). Button labels in Title Case. No emoji.
- ES modules, `strict` TypeScript, erasable syntax only (no enums, namespaces or parameter properties) so Node runs `.ts` directly. Relative imports carry the `.ts` extension.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Never push.

## Review Focus

1. The saved state file is damaged or half-written: the app starts with the last good backup, or fresh, and never locks without a way out. (Task 5)
2. The clock changes, or the date jumps backwards (travel, daylight saving): no second ride on a day already done, no crash, skips never go above 2. (Task 1)
3. The renderer freezes or crashes while locked: PC opens within 10 seconds. (Task 6)
4. The user types with capitals, spaces, accents, or another valid spelling (`KYOU`, `kyō`, `shi`/`si`): judged fairly. (Task 4)
5. Every review and stop is finished: rides still have content and never crash or repeat one item back to back. (Task 4)

## File Structure

```
package.json  tsconfig.json  build.mjs  .gitignore  LICENSE  README.md
src/shared/types.ts            all shared types
src/engine/schedule.ts         days, weeks, skips, when a ride is due
src/engine/pack.ts             turn raw JSON into a checked Pack
src/engine/reviews.ts          FSRS wrapper
src/engine/ride.ts             build ride steps
src/engine/answers.ts          judge answers
src/engine/placement.ts        placement check
src/main/store.ts              load/save state safely
src/main/service.ts            AppService: all app behaviour, no Electron
src/main/clock.ts              ride clock with idle pause
src/main/main.ts lock.ts watchdog.ts triggers.ts preload.cts
src/renderer/index.html styles.css app.ts motion.ts sound.ts scene.ts shell.ts dom.ts
src/renderer/pages/{today,map,words,settings,welcome}.ts
src/renderer/lessons/{recognise,meaning,trace,build,read,order}.ts  (+ lesson.ts runner)
packs/japanese/  packs/spanish/
tools/validate-packs.ts  tools/make-strokes.ts  tools/lock-test.ts  tools/drive.ts
test/*.test.ts
```

---

### Task 1: Project setup and schedule

**Files:** Create `package.json`, `tsconfig.json`, `build.mjs`, `.gitignore`, `LICENSE` (MIT, "ForceLanguage contributors"), `src/shared/types.ts`, `src/engine/schedule.ts`; Test `test/schedule.test.ts`

**Interfaces — Produces** (`src/shared/types.ts`, copy exactly; later tasks import these):

```ts
export type DayStatus = 'partial' | 'done' | 'skipped' | 'left-early';
export interface DayRecord { status: DayStatus; secondsLeft?: number; bootTime?: number; endedBySystem?: boolean }
export interface Settings { minutes: number; startWithWindows: boolean; sounds: boolean }
export interface CardState { due: string; data: unknown; lastCorrect: boolean }
export interface LineProgress { cards: Record<string, CardState>; stop: number; step: number; rides: number; placed: boolean }
export interface AppState { version: 1; firstRunDone: boolean; line: string; settings: Settings; skipDays: string[]; days: Record<string, DayRecord>; lines: Record<string, LineProgress> }

export type ItemKind = 'character' | 'word' | 'phrase';
export interface Item { id: string; kind: ItemKind; text: string; reading: string; accept?: string[]; meaning: string; note?: string; confuse?: Record<string, string>; source: string; reviewed: boolean }
export type StepType = 'recognise' | 'meaning' | 'trace' | 'build' | 'read' | 'order';
export interface Step { type: StepType; item: string; ask?: 'reading' | 'text'; tiles?: string[]; answer?: string[]; hint?: string; why?: { tile: string; slot: number; text: string }[]; otherwise?: string }
export interface Stop { id: string; name: string; title: string; summary: string; items: string[]; steps: Step[] }
export interface Unit { id: string; name: string; stops: Stop[] }
export interface PackManifest { id: string; lineName: string; language: string; lang: string; glyph: string; version: string; license: string; plannedRides: number; units: string[]; comingLater: { unit: string; stops: string[] }[]; features: { tracing: boolean }; theme: { colour: string; press: string; paper: string; paper2: string; hatch: string; radius: number; scenery: 'paddies' | 'olives' } }
export interface Pack { manifest: PackManifest; units: Unit[]; items: Record<string, Item>; strokes: Record<string, string[]> }
export interface RideStep extends Step { key: string; group: string; review: boolean; options?: string[] }
```

`src/engine/schedule.ts`:
```ts
export function dayKey(at: Date): string            // 'YYYY-MM-DD' of local time minus 4 h
export function weekKey(at: Date): string           // dayKey of that week's Monday
export function newState(line: string): AppState    // minutes 7, startWithWindows false, sounds true
export function skipsLeft(s: AppState, at: Date): number
export function isRideDue(s: AppState, at: Date): boolean
export function skipToday(s: AppState, at: Date): AppState     // throws Error('No skips left') / Error('Today is already settled')
export function settleDay(s: AppState, at: Date, rec: DayRecord): AppState
export function daysAway(s: AppState, at: Date): number        // full days since last 'done'; 0 if never
```
All return new state and never mutate. Build dates from local calendar parts (`new Date(y, m, d - 1)`), never by subtracting 24 h, so daylight saving is safe.

- [ ] **Step 1:** Create the project files. Scripts: `test` = `node --test "test/**/*.test.ts"`, `check` = `tsc --noEmit`, `build` = `node build.mjs`, `dev` = build then Electron with `FORCELANGUAGE_DEV=1` (set inside a small Node launcher in `build.mjs --dev`, no cross-env), `start` = build then `electron .`, `validate` = `node tools/validate-packs.ts`, `lock-test` = `node tools/lock-test.ts`. `build.mjs` bundles main (cjs or esm for Electron), preload (cjs), watchdog and renderer into `dist/` and copies html, css and `packs/`; missing entry files are skipped until later tasks create them. `.gitignore`: `node_modules`, `dist`, `.superpowers`, `.claude`. Run `npm install`.
- [ ] **Step 2: Write failing tests** in `test/schedule.test.ts`:

```ts
const at = (s: string) => new Date(s); // local time strings, no zone
dayKey(at('2026-12-23T03:59')) === '2026-12-22'; dayKey(at('2026-12-23T04:00')) === '2026-12-23'
dayKey(at('2027-01-01T01:00')) === '2026-12-31'
weekKey(at('2026-12-27T23:00')) === '2026-12-21'; weekKey(at('2026-12-28T03:59')) === '2026-12-21'; weekKey(at('2026-12-28T04:00')) === '2026-12-28'
// skips: 2 at start; after two skips on different days 0; third throws 'No skips left'; next Monday 04:00 gives 2
// skipping a day already done or skipped throws 'Today is already settled'
// isRideDue: false before firstRunDone; true on a new day; true when 'partial'; false for done, skipped, left-early
// date jumps back to a day already 'done': isRideDue false; skipsLeft always within 0..2 even with 5 skipDays in one week
// daysAway: done on the 18th, now the 23rd -> 5; never done -> 0; last done in the future -> 0
// settleDay does not mutate its input (deep-equal to a structuredClone taken before)
```
- [ ] **Step 3:** Run `npm test`; expect failure because `schedule.ts` does not exist.
- [ ] **Step 4:** Implement `schedule.ts`.
- [ ] **Step 5:** Run `npm test` and `npm run check`; expect all pass with no warnings.
- [ ] **Step 6:** Commit `feat: project setup and daily schedule`.

### Task 2: Pack loading and validation

**Files:** Create `src/engine/pack.ts`, `tools/validate-packs.ts`; Test `test/pack.test.ts`

**Interfaces — Consumes:** types from Task 1. **Produces:**
```ts
export interface RawPack { manifest: unknown; units: unknown[]; items: unknown; strokes?: unknown }
export function checkPack(raw: RawPack): string[]   // human-readable problems, [] when good
export function toPack(raw: RawPack): Pack          // throws Error listing problems
export async function readPack(dir: string): Promise<Pack>  // reads pack.json, units/*.json in manifest order, items.json, strokes.json
export function allStops(p: Pack): Stop[]
```
Pack folder: `pack.json`, `units/<unit>.json`, `items.json` (array of Item), `strokes.json` (optional, character to SVG path list), `SOURCES.md`, `LICENSE`.

`checkPack` reports: missing or wrong-typed fields; duplicate ids; a step or stop naming an unknown item; a step using an item not introduced in the same or an earlier stop; `trace` on an item whose text has no strokes, or when `features.tracing` is false; `build` whose `answer` joined is not the item text, or whose tiles do not contain the answer; `order` whose tiles do not contain its answer; an item with no source; license not one of `CC BY-SA 4.0`, `CC BY-NC-SA 4.0`, `CC BY 4.0`, `CC0-1.0`; colours not `#rrggbb`; a unit name or stroke path containing anything but its expected characters (`[a-z0-9-]+`; path `[MmCcSsLlHhVvZz0-9 ,.\-]+`), which also prevents reading outside the pack folder.

- [ ] **Step 1:** Write failing tests: a minimal good pack (helper `goodPack()`) gives `[]`; one test per rule above mutating one field and asserting the message includes the offending id; `readPack` on a pack with unit name `../x` rejects.
- [ ] **Step 2:** Run, see failures. **Step 3:** Implement. `validate-packs.ts` checks each folder in `packs/`, prints problems or `japanese: ok (N items, M stops)`, exits 1 on any problem.
- [ ] **Step 4:** `npm test`, `npm run check` pass. **Step 5:** Commit `feat: course pack loading and validation`.

### Task 3: Course content: hiragana and first Spanish

**Files:** Create `packs/japanese/**`, `packs/spanish/**`, `tools/make-strokes.ts`; Test `test/content.test.ts`

**Consumes:** `readPack`, `checkPack`. All items `"reviewed": false`.

**Japanese manifest:** id `japanese`, lineName `Japanese Line`, language `Japanese`, lang `ja`, glyph `あ`, license `CC BY-SA 4.0`, plannedRides 90, tracing true, theme colour `#f6b90a`, press `#dfa500`, paper `#fdf4d2`, paper2 `#f6e6ac`, hatch `rgba(190,140,0,.13)` (allow `rgba(...)` for hatch only), radius 26, scenery `paddies`; comingLater: Katakana (`ア カ サ タ ナ ハ マ ラ`), `First Sentences and Everyday Life` (`です の を に Food Travel`).

**Spanish manifest:** id `spanish`, lineName `Spanish Line`, language `Spanish`, lang `es`, glyph `ñ`, license `CC BY-NC-SA 4.0`, plannedRides 30, tracing false, colour `#ff8a5c`, press `#ee7747`, paper `#e4eef5`, paper2 `#c4d7e4`, hatch `rgba(30,90,140,.11)`, radius 8, scenery `olives`; comingLater: `People and Food` (`Ser Estar Family Food`), `Getting Around` (`Streets Tickets Days`).

**Japanese unit `hiragana`,** one stop per row. Characters: standard Hepburn reading, `accept` holding other common romaji (`si ti tu hu zi`, `di`/`du` for ぢ/づ, `wo` for を whose reading is `o`, `nn` for ん). Words use only characters taught so far:

| Stop | Characters | Words (kana, reading, meaning) |
|---|---|---|
| あ | あいうえお | あお ao blue; いえ ie house; うえ ue up, above; あう au to meet; いい ii good |
| か | かきくけこ | あか aka red; かお kao face; えき eki station; いけ ike pond; ここ koko here; かく kaku to write |
| さ | さしすせそ | すし sushi sushi; あさ asa morning; かさ kasa umbrella; いす isu chair; せき seki seat; しお shio salt |
| た | たちつてと | した shita below, under; くち kuchi mouth; つくえ tsukue desk; そと soto outside; たかい takai tall, expensive; とけい tokei clock, watch |
| な | なにぬねの | ねこ neko cat; いぬ inu dog; なつ natsu summer; にく niku meat; おかね okane money; なに nani what |
| は | はひふへほ | はな hana flower; ひと hito person; ふね fune boat, ship; はこ hako box; ほし hoshi star |
| ま | まみむめも | まち machi town; みみ mimi ear; むし mushi insect; うみ umi sea; もの mono thing |
| や | やゆよ | やま yama mountain; ゆき yuki snow; よむ yomu to read; ふゆ fuyu winter; やすみ yasumi rest, holiday |
| ら | らりるれろ | そら sora sky; とり tori bird; はる haru spring; これ kore this; いろ iro colour; くるま kuruma car; あめ ame rain |
| わ | わをん | わたし watashi I, me; かわ kawa river; にわ niwa garden; ほん hon book; てんき tenki weather; みかん mikan mandarin orange |
| が | がぎぐげご | かぎ kagi key; ごご gogo afternoon; げんき genki healthy, well; みぎ migi right (side) |
| ざ | ざじずぜぞ | かぜ kaze wind; みず mizu water; かぞく kazoku family; ひざ hiza knee; じかん jikan time |
| だ | だぢづでど | だれ dare who; でんわ denwa telephone; まど mado window; ともだち tomodachi friend |
| ば | ばびぶべぼぱぴぷぺぽ | たべる taberu to eat; かばん kaban bag; えんぴつ enpitsu pencil; さんぽ sanpo a walk |
| きゃ | きゃきゅきょ しゃしゅしょ ちゃちゅちょ | おちゃ ocha tea; きょう kyou today; しゃしん shashin photo; じゅう: do not include |
| にゃ | にゃにゅにょ ひゃひゅひょ みゃみゅみょ りゃりゅりょ | りょこう ryokou travel; ひゃく hyaku hundred |
| ぎゃ | ぎゃぎゅぎょ じゃじゅじょ びゃびゅびょ ぴゃぴゅぴょ | ぎゅうにゅう gyuunyuu milk; びょういん byouin hospital; じゅう juu ten |
| っ | っ (reading `tsu`, note: a small っ is silent and doubles the next sound; no recognise or trace step) | きって kitte stamp; がっこう gakkou school; ざっし zasshi magazine |

Stop titles: `The five vowels`, `The K row`, `The S row`, … `Voiced: G`, `Voiced: Z`, `Voiced: D`, `B and P`, `Joined sounds 1`-`3`, `The small tsu`. Summary lists the characters with readings, as in the mockup's Line Map.

Steps per stop, generated by hand-run logic in your own scratch script but committed as JSON: for each single character `trace` then `recognise`; for joined sounds `recognise` only; then for each word alternate `build` (tiles = its characters plus enough other taught characters to make 5, or answer length + 1 if longer than 4; joined sounds are one tile) and `read` (`ask: "reading"`), with one `meaning` for every word before its other step. For long vowels, `accept` includes the macron spelling (`kyō`) but never a shortened one (`kyo`), because vowel length changes meaning.
`confuse` notes for these pairs, both directions, one plain sentence on how the shapes differ: い/り, い/こ, さ/き, さ/ち, は/ほ, ぬ/め, ね/れ, れ/わ, る/ろ, し/つ, け/は, あ/お, ま/も, う/ら. Keys are the wrong option's reading. The mockup's sentences for い are the model.

**Spanish unit `first-words`:**

| Stop | Title | Items (text, reading guide, meaning) | Order steps |
|---|---|---|---|
| Vowels | Five clean sounds | casa KA-sa house; mesa ME-sa table; libro LEE-bro book; sol sol sun; luna LOO-na moon | |
| ñ · ll | New letters and pairs | niño NEEN-yo boy; año AN-yo year; calle KA-yeh street; llave YA-veh key; España es-PAN-ya Spain | |
| Hola | Greetings | hola O-la hello; adiós a-DYOS goodbye; por favor por fa-VOR please; gracias GRA-syas thank you; buenos días BWE-nos DEE-as good morning | buenos días |
| Names | Introducing yourself | me llamo meh YA-mo my name is; Me llamo Ana meh YA-mo A-na my name is Ana; mucho gusto MOO-cho GOOS-to nice to meet you; ¿y tú? ee TOO and you?; ¿cómo te llamas? KO-mo teh YA-mas what's your name? | Me llamo Ana; ¿Cómo te llamas? |
| el · la | The two words for “the” | la casa la KA-sa the house; el libro el LEE-bro the book; el gato el GA-to the cat; la mesa la ME-sa the table; la casa roja la KA-sa RO-ha the red house; el gato negro el GA-to NE-gro the black cat; el libro rojo el LEE-bro RO-ho the red book; la mesa negra la ME-sa NE-gra the black table | the four coloured ones |

Spanish steps: each item `meaning`, then `read` with `ask: "text"`; `order` tiles for the coloured ones are the answer plus the wrong article and wrong colour ending (`roja el casa rojo la`), with `hint`, `why` and `otherwise` copied in meaning from the mockup's Spanish exercise and adapted per noun.

- [ ] **Step 1:** Write failing tests: both packs `checkPack` → `[]`; hiragana contains exactly the 46 base, 25 voiced/half-voiced, 33 joined characters and っ; every character except joined sounds and っ has strokes (exact expected counts: い 2, か 3, あ 3, き 4, が 5, ん 1); no Japanese word uses a character from a later stop; every `build` answer rebuilds its word; every word reading matches a kana-to-romaji table written in the test (long vowels and small っ included); every Spanish `order` answer joined by spaces equals the item text ignoring case.
- [ ] **Step 2:** `tools/make-strokes.ts <folder>` reads KanjiVG SVG files (`kanji/<5-digit hex>.svg`), takes `d` of each `path` in order, writes `packs/japanese/strokes.json`. Get the files from `https://raw.githubusercontent.com/KanjiVG/kanjivg/master/kanji/0XXXX.svg` for the needed characters only, into a new empty temp folder outside the repo; treat them as untrusted data (extract only path strings matching the allowed pattern).
- [ ] **Step 3:** Write the packs, `SOURCES.md` (KanjiVG by Ulrich Apel, CC BY-SA 3.0, with link; words and explanations written for ForceLanguage, not yet checked by a fluent speaker) and licence texts. Do not claim a source that was not used.
- [ ] **Step 4:** `npm test`, `npm run validate` pass. **Step 5:** Commit `feat: hiragana and first Spanish course packs`.

### Task 4: Reviews, rides, answers, placement

**Files:** Create `src/engine/{reviews,ride,answers,placement}.ts`; Tests `test/{reviews,ride,answers,placement}.test.ts`

**Interfaces — Produces:**
```ts
// reviews.ts (ts-fsrs, no fuzz, deterministic)
export function grade(card: CardState | undefined, correct: boolean, at: Date): CardState // due never earlier than the next 04:00
export function markKnown(at: Date): CardState                    // counts as one correct answer
export function dueItems(p: LineProgress, at: Date): string[]     // due by the end of today, weakest (lowest retrievability) first
export function strength(card: CardState, at: Date): 1 | 2 | 3    // 1 Fading, 2 Holding, 3 Strong; by stability <3 days, <21 days, else
export function comesBack(card: CardState, at: Date): string      // 'Today' | 'Tomorrow' | weekday within 6 days | '23 Jan'
// ride.ts
export interface RideContext { pack: Pack; progress: LineProgress; minutes: number; daysAway: number; at: Date }
export function newProgress(): LineProgress
export function firstSteps(c: RideContext): RideStep[]   // reviews, then the current stop from its saved step
export function moreSteps(c: RideContext, last?: string): RideStep[]  // next stop, or practice when the course is finished
export function reviewCap(minutes: number): number       // floor(minutes * 60 / 2 / 15)
// answers.ts
export interface Verdict { correct: boolean; wrongAt?: number; reason?: string }
export function judge(step: RideStep, pack: Pack, answer: string | string[]): Verdict
// placement.ts
export interface PlacementState { stop: number; asked: RideStep[]; missed: number; done: boolean; knownStops: number }
export function startPlacement(pack: Pack): PlacementState
export function answerPlacement(s: PlacementState, pack: Pack, correct: boolean): PlacementState
export function applyPlacement(s: PlacementState, pack: Pack, at: Date): LineProgress
```
Rules:
- Nothing is asked before it is taught (spec: "explained then practised"). Add `introduce: string[]` to `RideStep` in `shared/types.ts`: the item ids to show before this step. It holds the step's item when that item has no card and has not appeared earlier in the ride, preceded by any items listed before it in the stop that have no step of their own and were not introduced yet (this is how っ is taught). Empty for reviews and placement.
- Review steps: characters → `recognise`, words → `meaning` or `read` alternating by position, phrases → `meaning`. `group` is `Review`; for stop steps it is by type: recognise `Recognise`, trace `Write`, build `Build`, read `Read`, meaning `Meaning`, order `Word Order`. `key` is unique within a ride.
- `options`: 4, the right one plus 3 others of the same kind already introduced, preferring `confuse` keys; before 4 exist, fill from the same stop. Order is shuffled by a small seeded function of `key`, not `Math.random`. No duplicate option text.
- `judge` receives the chosen option text: the reading for `recognise`, the meaning for `meaning`.
- `daysAway >= 4`: reviews only, no new stop; cap doubled. If nothing is due, the weakest 10 known items.
- Course finished: practice = 8 weakest items. Never the same item twice in a row, including across batches (`last` is the previous item id).
- `judge`: typed text is NFC-normalised, trimmed, lower-cased, inner spaces collapsed. For `ask: "reading"` also remove spaces, hyphens and apostrophes; right if it equals `reading` or an `accept`. For `ask: "text"`, ignore `¿?¡!.,`; right if equal; if equal only after removing accents, correct with reason `Nearly: it’s written “<text>”.` — but `ñ` and `n` stay different. `wrongAt` is the first differing letter (or 0). `order`/`build`: first wrong slot; reason from `why`, else `otherwise`, else `The order is “…”.` `recognise`: reason from `confuse`.
- Placement: per stop asks 2 characters (or 2 items if none); both right → next stop is tested; one or more wrong → done. `applyPlacement` marks every item of known stops with `markKnown` and starts at the next stop. It ends when stops run out.

- [ ] **Step 0:** Reorder the steps of every stop in both packs with a stable sort by type: `trace`, `recognise`, `meaning`, `build`, `read`, `order`. This spaces practice apart and gives the sidebar one run per group, as in the mockup. Nothing else in a step changes. Update the content test to require this order. Also change the を note to `Sounds like お, and is used to mark the object of a verb.` Commit separately as `fix: group each stop's steps by exercise`.
- [ ] **Step 1:** Write failing tests covering each rule above with real packs loaded by `readPack`, including: a wrong answer comes back tomorrow, not today; 14 reviews at most for 7 minutes; resuming at `step: 3` starts there; a finished course still returns steps for 50 consecutive `moreSteps` calls with no back-to-back repeat; `judge` for `KYOU`, ` kyou `, `kyō`, `kyo` (wrong: vowel length matters, reason names the full spelling), `si` for し, `wo` for を, `adios`, `nino` (wrong), empty string (wrong, `wrongAt` 0), `el casa roja`, `la casa rojo`, `la roja casa`.
- [ ] **Step 2:** Run, see failures. **Step 3:** Implement. **Step 4:** `npm test`, `npm run check` pass. **Step 5:** Commit `feat: reviews, ride building, answer checking and placement`.

### Task 5: Saved state, ride clock and app service

**Files:** Create `src/main/{store,clock,service}.ts`; add bridge types to `src/shared/types.ts`; Tests `test/{store,clock,service}.test.ts`

**Interfaces — Produces:**
```ts
// store.ts
export class Store { constructor(dir: string); load(fallback: () => AppState): Promise<AppState>; save(s: AppState): Promise<void> }
// clock.ts
export class RideClock { constructor(seconds: number); activity(nowMs: number): void; tick(nowMs: number): { secondsLeft: number; held: boolean; ended: boolean } }
// shared/types.ts
export interface WordRow { id: string; text: string; reading: string; meaning: string; kind: ItemKind; strength: 1 | 2 | 3; comesBack: string; reviewed: boolean }
export interface LineInfo { manifest: PackManifest; stops: { id: string; unit: string; name: string; title: string; summary: string; state: 'did' | 'next' | 'later' }[]; strip: { text: string; state: 'did' | 'next' | 'later' }[]; words: WordRow[]; rides: number }
export type Phase = 'welcome' | 'due' | 'riding' | 'arrived' | 'free';
export interface RideResult { early: boolean; reached: string[]; tickets: { text: string; meaning: string; correct: boolean }[]; opensPc: boolean }
export interface Snapshot { phase: Phase; locked: boolean; settings: Settings; skipsLeft: number; week: { label: string; state: 'done' | 'skipped' | 'missed' | 'today' | 'later' }[]; line: LineInfo; lines: { id: string; name: string; glyph: string; lang: string; colour: string; rides: number; plannedRides: number }[]; result?: RideResult }
export interface AppBridge {
  snapshot(): Promise<Snapshot>
  startRide(): Promise<{ steps: RideStep[]; pack: Pack; secondsLeft: number }>
  answer(key: string, answer: string | string[]): Promise<Verdict>
  traced(key: string, done: boolean): Promise<void>
  more(): Promise<RideStep[]>          // [] means: arrive now
  endRide(): Promise<Snapshot>
  skip(): Promise<Snapshot>
  openPc(): Promise<void>
  setSettings(s: Partial<Settings>): Promise<Snapshot>
  setLine(id: string): Promise<Snapshot>
  placementStart(line: string): Promise<{ step: RideStep | null; pack: Pack }>
  placementAnswer(answer: string | null): Promise<{ step: RideStep | null; knownStops: number }>
  finishWelcome(s: { minutes: number; startWithWindows: boolean; place: boolean }): Promise<Snapshot>
  activity(): void; alive(): void
  on(event: 'tick' | 'time-up' | 'changed', fn: (data: { secondsLeft: number; held: boolean }) => void): void
}
// service.ts
export interface Host { showLocked(): void; openPc(): void; setStartup(on: boolean): void; send(event: 'tick' | 'time-up' | 'changed', data?: unknown): void }
export class AppService implements Omit<AppBridge, 'on' | 'alive'> { static create(o: { store: Store; packs: Pack[]; host: Host; now: () => Date; bootTime: number }): Promise<AppService>; tick(): void; wake(): void; systemEnding(): Promise<void> }
```
(`Verdict` moves to `shared/types.ts`; `answers.ts` re-exports it.)

Rules:
- `Store.save` writes a temp file, copies the current file to `state.bak.json`, then renames. Saves are serialised. `load` tries `state.json`, then the backup, then fallback; a damaged file is kept as `state.damaged.json`. Every field is checked and repaired to its default (minutes clamped 5-10).
- Clock: activity more than 45 s old holds it. A gap between ticks over 5 s (sleep) counts as 0 s.
- `wake()` (called on start, sign-in, unlock, resume): if a ride is due, phase `due`, `locked` true, `host.showLocked()`; the day becomes `partial` with `secondsLeft` and `bootTime`. On `create`, a `partial` today with the same `bootTime` (±60 s) and no `endedBySystem` was closed by force: settle `left-early`. Otherwise it resumes with its remaining seconds.
- A ride started while locked uses today's clock; when it ends: day `done`, `result.opensPc` true. At time-up: send `time-up`, settle the day at once, set `locked` false, and call `host.openPc()` 20 s later if nobody has.
- `more()` returns `[]` when under 90 s are left.
- Progress is saved after each answer. A stop is reached only when its last step is answered. `rides` rises once per finished ride.
- Rides while unlocked never change `days`, and `endRide` may be called at any time; while locked it rejects unless steps have run out or time is up.
- While locked: `setSettings`, `setLine` and `openPc` reject. `skip` works only in phase `due`, settles the day, then `host.openPc()`.
- `traced(key, false)` (skipped) finishes the step but grades nothing.
- `create` ignores a pack that fails to load or check, as long as one is left; with none, it reports an error and the app must never lock.
- `week`: Monday to Sunday labels; `missed` for past days with no record since first use, otherwise `later`.
- `strip`: characters or items of the current stop, padded with neighbouring stops to at most 10.

- [ ] **Step 0:** Engine follow-ups, tests first, committed separately as `fix: engine edge cases from review`:
  - `daysAway` ignores `done` days later than today, so a clock error cannot hide the real last ride.
  - `grade`: after a wrong answer, a right answer on the same day (04:00 day) leaves the card unchanged, so the item still comes back tomorrow. A wrong answer always counts.
  - `firstSteps`/`moreSteps`: a long absence means reviews only when at least 2 items are known; otherwise the stop is taught, so one item never repeats back to back.
  - Spanish `hola` stop: put the `read` step of `buenos días` first among the reads, so it is not asked twice running. The simulation test checks that no item is asked twice running anywhere.
- [ ] **Step 1:** Write failing tests with a fake host and controllable `now`, one per rule above, plus: damaged JSON loads the backup; both damaged gives fresh state; two `save` calls at once leave valid JSON; 7-minute ride with constant activity ends at 420 s; answering with an unknown key rejects and changes nothing; answering the same key twice counts once.
- [ ] **Step 2:** Run, see failures. **Step 3:** Implement. **Step 4:** `npm test`, `npm run check` pass. **Step 5:** Commit `feat: saved state, ride clock and app service`.

### Task 6: Windows shell: window, lock, triggers, watchdog

**Files:** Create `src/main/{main,lock,watchdog,triggers}.ts`, `src/main/preload.cts`, `src/renderer/index.html` (minimal placeholder showing the phase), `src/renderer/app.ts` (calls `alive()` each second), `tools/{lock-test,drive}.ts`; Tests `test/{triggers,watchdog,app}.test.ts`

**Interfaces — Consumes:** `AppService`, `Host`, `AppBridge`. **Produces:** `window.app: AppBridge`;
```ts
// triggers.ts (pure)
export function overnightReturn(prevIdle: number, idle: number, due: boolean): boolean // true when due, prevIdle >= 3600 and idle < 5
// watchdog.ts: child process started with ELECTRON_RUN_AS_NODE; args: parentPid, timeoutMs
//   stdin lines: 'arm' | 'beat' | 'disarm'. Armed with no 'beat' for timeoutMs: kill parentPid's tree with taskkill, then exit.
//   stdin closing: exit.
// tools/drive.ts
export async function launch(o: { data: string; size?: [number, number]; reducedMotion?: boolean }): Promise<Driver>
export interface Driver { js<T>(code: string): Promise<T>; click(sel: string): Promise<void>; key(k: string): Promise<void>; type(s: string): Promise<void>; drag(points: [number, number][]): Promise<void>; shot(file: string): Promise<void>; wait(code: string, ms?: number): Promise<void>; errors: string[]; close(): Promise<void> }
```
Rules:
- Single instance. Main window: security options from Global Constraints; new windows and navigation denied; no menu; IPC handlers accept calls only from the main window's own `file:` page and check argument types.
- Locked (not dev): kiosk, always on top at `screen-saver` level, focus taken back on blur, close and Alt+F4 ignored, plain `#edf2ee` covers on other monitors, updated when monitors change. Opening the PC reverses all of it and minimises.
- Renderer `alive()` beats are forwarded to the watchdog. If the renderer sends none for 8 s, crashes (`render-process-gone`) or the page fails to load, main releases the lock itself; the watchdog (10 s) covers main hanging.
- Triggers: start, `powerMonitor` `unlock-screen` and `resume`, and `getSystemIdleTime` polled every 30 s through `overnightReturn`. `session-end` calls `systemEnding()`.
- Startup entry via `app.setLoginItemSettings` with args `[appPath, '--background']`; `--background` with nothing due stays hidden. Closing the window while unlocked hides it; launching the app again shows it.
- In dev: env `FORCELANGUAGE_NOW` (ISO time) offsets `now`; `FORCELANGUAGE_SPEED` multiplies the ride clock; `FORCELANGUAGE_BOOT` (ms) replaces the boot time. All ignored outside dev.
- Tests must not disturb the person using this computer: `drive.ts` sets `FORCELANGUAGE_OFFSCREEN=1` (dev only), which places the window outside every display, shows it without taking focus, keeps it out of the taskbar, mutes sound and turns off background throttling.
- `drive.ts` starts Electron in dev mode with `--remote-debugging-port` on a free port and speaks the DevTools protocol over Node's `WebSocket`; it stops only the process it started.
- `lock-test.ts` prints what will happen, then runs the real lock with a hard 20-second release enforced by both the app and the watchdog. It is written, not run, by agents.

- [ ] **Step 1:** Write failing tests: `overnightReturn` truth table; the watchdog kills a dummy Node child 1 s after beats stop, does nothing when disarmed, exits when stdin closes; the app launched through `drive.ts` reports phase `welcome`, exposes no `require` or `process` in the page, denies `window.open`, and survives a page reload; a renderer blocked with `while(true){}` while armed in dev makes main call release within 10 s (assert through a line in the main log).
- [ ] **Step 2:** Run, see failures. **Step 3:** Implement. **Step 4:** `npm test`, `npm run check`, `npm run build` pass. **Step 5:** Commit `feat: app window, lock, triggers and watchdog`.

### Task 7: Renderer base, Today and Welcome

**Files:** Create `src/renderer/{styles.css,motion.ts,sound.ts,scene.ts,shell.ts,dom.ts}`, `src/renderer/pages/{today,welcome}.ts`; replace `index.html` and `app.ts`; Test `test/ui-today.test.ts`

Port from `mockups/dashboard.html`; keep its exact look, springs, sounds and copy. Read the mockup in ranges, not all at once. Leave out the mockup strip, the fake desktop and dead code from earlier versions.

**Interfaces — Produces:**
```ts
// motion.ts
export type Channel = 'x' | 'y' | 's' | 'r' | 'o'
export function set(el: HTMLElement, v: Partial<Record<Channel, number>>): void
export function spring(el: HTMLElement, v: Partial<Record<Channel, number>>, k?: number, c?: number): void
export function kick(el: HTMLElement, ch: Channel, velocity: number, k?: number, c?: number): void
export const calm: { readonly matches: boolean }
export function onFrame(fn: (dt: number) => void): () => void
// sound.ts
export const snd: Record<'tap' | 'good' | 'bad' | 'punch' | 'clack' | 'flap' | 'depart' | 'open', () => void> & { rub(n: number): void }; export function setMuted(m: boolean): void
// scene.ts: one landscape for the Today window and lessons
export interface Station { text: string; reading?: string; before?: string; after?: string }
export class Scene { constructor(canvas: HTMLCanvasElement); setTheme(t: PackManifest['theme']): void; light(goal: number): void; cruise(speed: number): void; arriveAt(s: Station): Promise<void>; revealReading(): void; tunnel(on: boolean): void; brake(): void; jolt(power: number): void; growFrom(r: DOMRect): void; fog(on: boolean): void; readonly fogLayer: FogLayer; destroy(): void }
export interface FogLayer { ideal: [number, number][][]; done: [number, number][][]; live: [number, number][] | null; demo: { stroke: number; part: number } | null; dot: [number, number] | null; fade(p: [number, number][]): void; toStroke(clientX: number, clientY: number): [number, number] }
// dom.ts
export function h(tag: string, props?: object, ...children: (Node | string | null)[]): HTMLElement   // text always as text nodes
export function button(label: string, o: { main?: boolean; glyph?: 'forward' | 'door' | 'check'; onclick: () => void }): HTMLButtonElement
// shell.ts
export function showPages(s: Snapshot, page?: PageId): void; export function showRide(groups: string[], destination: string, locked: boolean): RideSidebar
export interface RideSidebar { at(group: number): void; time(secondsLeft: number, held: boolean): void }
export type PageId = 'today' | 'map' | 'words' | 'settings'
```
Any tunnel must be fully out of view before the scene stops: `arriveAt` and `tunnel(false)` guarantee it.

The page beats only while it works: `alive()` once a second, stopped for good by an uncaught error, an unhandled rejection or a failed render, so that main lets go of the PC and reloads the page. Every pointer, key or wheel input calls `activity()`, at most once a second. `Ride Again` is offered only after the PC has been opened.

Welcome (phase `welcome`, unlocked, same visual language): choose a line; ride length lever; for a new line, `Do you know some already?` with `Check What I Know` or `Start From the Beginning`; how skips and the emergency exit work in plain words; a `Start with Windows` switch (off by default) and `Finish`. State clearly: `This is a commitment tool, not security. Ctrl+Alt+Del always works.`

Today follows the mockup for phases `due`, `free` and `arrived`, including the skip question inside the weekly ticket, `Today’s Tickets`, `Open My PC` with the 12-second countdown, and the emergency note while locked. If the pack has unreviewed items, show `This course hasn’t been checked by a fluent speaker yet.` on the Line Map page, not on Today.

- [ ] **Step 1:** Write failing driver tests: welcome to Today by keyboard only; Today shows next stop, week and skips; skip asks first, `Keep My Ride` restores, `Skip Today` uses one skip; Settings and Close absent or disabled while locked; no console errors; no horizontal overflow at 760x760, 1440x860, 1920x1080; all text at least 4.5:1 (computed in page).
- [ ] **Step 2:** Implement. **Step 3:** Save screenshots of every phase at 1440x860 to the report folder, look at them beside the mockup, and fix differences. **Step 4:** All checks pass. **Step 5:** Commit `feat: dashboard shell, Today and Welcome`.

### Task 8: Line Map, Words, Settings

**Files:** Create `src/renderer/pages/{map,words,settings}.ts`, extend `styles.css`; Test `test/ui-pages.test.ts`

Port from the mockup. The Line Map lays out any number of units and stops: rows of at most 8 stops joined by curves, unit names clear of the track, `comingLater` stops drawn faint with `Not built yet` in the panel. Words lists `snapshot.line.words` with tabs, search over text, reading and meaning, and an empty state for a new learner (`Your words will appear here after your first ride.`). Settings: lever, Start with Windows, Sounds, skips, a `Sources and Licences` section showing each pack's licence and source text (bundled at build).

- [ ] **Step 1:** Write failing driver tests: 18 hiragana stops render without overlapping labels (compare rectangles) at all three sizes; picking a stop by mouse and arrow keys updates the panel; tab and search filter rows, and `<b>x` finds nothing and injects nothing; lever by drag, arrows, Home and End persists after relaunch; switches persist; changing line re-themes and keeps each line's progress.
- [ ] **Step 2:** Implement. **Step 3:** Screenshots, compare, fix. **Step 4:** All checks pass. **Step 5:** Commit `feat: line map, words and settings`.

### Task 9: Lessons and the full ride

**Files:** Create `src/renderer/lessons/{lesson,recognise,meaning,trace,build,read,order}.ts`, extend `styles.css`, `app.ts`; Test `test/ui-ride.test.ts`

**Interfaces:**
```ts
export interface LessonUi { scene: Scene; win: HTMLElement; tiles: HTMLElement; say(title: Node | string, text: string): void; verdict(ok: boolean, title: string, text: string): Promise<void>; later(fn: () => void, ms: number): void }
export type Lesson = (step: RideStep, pack: Pack, ui: LessonUi, answer: (a: string | string[]) => Promise<Verdict>) => { destroy(): void }
export async function runRide(): Promise<Snapshot>
```
Port each exercise and its feedback from the mockup, driven by the step data instead of fixed text:
- When `introduce` is not empty, first show each item on the station sign with its reading, meaning (words and phrases) and `note`, and a `Continue` button; nothing is graded. Before a `trace`, the introduction is the sign, then the fog.
- `recognise`: station sign, 4 tickets, keys 1-4. `meaning`: same tickets, word on the sign, options are meanings.
- `trace`: fogged glass; any stroke count; same tolerances; demo first; `Show Me Again`, `Skip Tracing` (skipping grades nothing).
- `build`: split-flap board with as many flaps as the answer, tiles from the step; flaps shrink to fit 6. `read`: tunnel word and letter boxes, box count = longest accepted answer + 2, at least 6; `ask: "text"` shows the meaning in the tunnel and accepts spaces and accents. `order`: coupling carriages, 2-4 slots, scaled to fit the window.
- Correct and wrong copy comes from the item (`meaning`, `note`) and `Verdict.reason`. Wrong answers always show the right one and `It’s back tomorrow.`
- Sidebar groups are runs of equal `group`, at most 6 shown; the time from `tick`. Time-up in the middle of any exercise goes to arrival without an answer being recorded. Arrival, tickets, `Open My PC` and the 12-second countdown as in the mockup.
- Input during the ride sends `activity()` at most once a second.

- [ ] **Step 1:** Write failing driver tests: a whole first Japanese ride answered correctly, with real pointer strokes, reaches arrival with stop あ done; a wrong answer of each type shows its reason and the correct answer; a whole Spanish `el · la` stop including `rojo` failing to latch; time-up during each exercise type arrives cleanly (`FORCELANGUAGE_SPEED`); relaunching with a different boot time (`FORCELANGUAGE_BOOT`) resumes at the same step with the remaining time, and with the same boot time the day is `left-early` and the PC stays open; reload mid-ride recovers; idle shows `Waiting for you`; double clicks and keys mashed during feedback count once; reduced motion completes a ride.
- [ ] **Step 2:** Implement. **Step 3:** Screenshots of each exercise in asking, right and wrong states for both lines; compare; fix. **Step 4:** All checks pass. **Step 5:** Commit `feat: lessons and full ride`.

### Task 10: Finish and document

**Files:** Create `README.md`; Test `test/no-language-names.test.ts`

- [ ] **Step 1:** Test that no file in `src/` contains `japanese`, `spanish`, `hiragana`, `'ja'` or `'es'` (case-insensitive), and that `dist/` renderer output contains no `http://` or `https://` request code beyond XML namespaces.
- [ ] **Step 2:** README for a normal user: what it does; install and run (`npm install`, `npm start`); **run `npm run lock-test` first**; how the lock, skips and emergency exit work; how to turn off startup and remove the data folder; course status (hiragana and first Spanish, not checked by a fluent speaker, no audio yet); sources and licences; how to add a pack.
- [ ] **Step 3:** `npm test`, `npm run check`, `npm run validate`, `npm run build` all pass. **Step 4:** Commit `docs: README and final checks`.
