# Turkish, New-Word and Finish Screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use checkboxes.

**Goal:** Turkish or English interface over either course, a new-word screen that cannot be misread, and a finish screen and line that say truthfully what was done.

**Architecture:** Packs carry optional translation overlays; the service keeps one localised Pack per interface language and hands out structured facts, never sentences. The renderer turns facts into words through one typed text table per language.

**Tech Stack:** Electron, TypeScript, esbuild, node:test. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-23-turkish-and-finish-design.md`

## Global Constraints
- **Never lock or disturb this computer.** Never run `npm start`, `npm run dev`, `npm run lock-test`. Start the app only through `tools/drive.ts` (off-screen). Never touch the main checkout or `%APPDATA%/forcelanguage`: that is the learner's real app.
- Nothing about a translation may stop a ride, an unlock or the start of the app.
- `src/` names no course language or pack id (`test/no-language-names.test.ts`). Interface languages `en` and `tr` may be named.
- Text from packs reaches the DOM through `textContent` only. No network. No new dependencies.
- Text contrast at least 4.5:1, everything by keyboard, screen-reader text kept, `prefers-reduced-motion` makes changes instant. Nothing scrolls sideways at 760x760, 1440x860, 1920x1080 in either language.
- No default-looking controls: reuse the app's own parts, tokens and springs.
- English: British spelling, button labels in Title Case, no emoji. Turkish: only what this plan or the controller supplies; where a Turkish text is missing, write the English one prefixed `TODO ` and list it in the report.
- Strict TypeScript, erasable syntax only, relative imports with `.ts`. Comments as sparse and plain as those around them.
- Existing saved states load unchanged.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Never push.
- Tests: while working run single files (`node --test test/x.test.ts`), once at the end `npm test` (builds once, runs files side by side; about 5 minutes, so run it in the background or with a 10-minute timeout). Also `npm run check` and `npm run validate`.

## Review Focus
- A `tr.json` that is missing, malformed, partial or names unknown ids: English course, a log line, ride and lock still work.
- A ride or an arrival under way when the interface language changes, or a restart between: no crash, no mixed-language result.
- An item missed and then answered right in the same ride: listed under "comes back tomorrow", not under "right first time".
- Turkish letter case: I/ı/İ/i in typed answers, in `capital()` and in the Words search.
- Long Turkish labels at 760 px wide: no overflow or clipped buttons.

### Task 1: Translated packs and facts instead of sentences
**Files:** `src/shared/types.ts`, `src/engine/{pack,answers,reviews,ride,schedule}.ts`, `src/main/{service,view,ipc,store,main}.ts`, `tools/validate-packs.ts`, their tests; the renderer only as far as it must compile and still show today's English.
`packs/*/text/tr.json` are written already. Do not change their wording; report anything that does not fit.

**Produces:**
```ts
export type Ui = 'en' | 'tr';
Settings.ui: Ui                              // ipc and setSettings accept it
// engine/pack.ts
export interface Translation { lineName: string; language: string; comingLater: {unit: string; stops: string[]}[]; typing?: Record<string, string>; units: Record<string, string>; stops: Record<string, {name: string; title: string; summary: string}>; items: Record<string, {meaning: string; reading?: string; note?: string; confuse?: Record<string, string>}>; steps: Record<string /* `${stopId}:${stepIndex}` */, {hint?: string; why?: string[]; otherwise?: string}> }
export function checkTranslation(pack: Pack, raw: unknown): string[]   // complete: every unit, stop, item; note/confuse/hint/why/otherwise wherever the pack has one; no unknown ids
export function translate(pack: Pack, t: Translation): Pack            // a new Pack; ids, texts, steps, answers unchanged
export function readTranslation(dir: string, ui: Ui): Promise<unknown | undefined>  // undefined when there is no file
export interface CoursePack { base: Pack; texts: Partial<Record<Ui, Pack>> }
WordRow.comesBack: { days: number; date: string /* YYYY-MM-DD */ }
Snapshot.week[].label removed (the place in the week says it)
RideStep.group: StepType | 'review'
Verdict.reason?: string        // only words from the pack
Verdict.spelling?: { kind: 'full' | 'nearly' | 'written'; text: string }   // in place of the three English sentences
Verdict.order?: string         // the right order, when the pack has no `why` or `otherwise`
```
- [ ] Failing tests first, then code: `translate` replaces every text and adds typing spellings (`shi` also accepts `şi`, `zasshi` accepts `zaşşi`, from each reading and each `accept`, longest pattern first); placement, options and confuse still work on a translated pack; the base pack is not mutated.
- [ ] `asReading` takes `ı` and `İ` as `i`. `typedIndex` still points at the right character.
- [ ] `checkTranslation` finds each kind of gap; both shipped files pass; `npm run validate` checks them.
- [ ] Main loads translations: a broken or incomplete one is logged and left out, and the pack loads in English.
- [ ] `Settings.ui`: a new state takes `tr` when the system locale (passed in from `app.getLocale()`; tests use env `FORCELANGUAGE_LOCALE`, default `en`) starts with `tr`; a saved state without it, or with a bad value, gets `en`. Every pack handed to the renderer, and every text in a snapshot, is in the current `ui`; a ride under way keeps the pack it began with.
- [ ] The two pages main.ts can show when the app cannot start use the system locale. Turkish: title "ForceLanguage açılamadı". List other fixed sentences there in the report.
- [ ] Check, commit.

### Task 2: One text table per language
**Files:** create `src/renderer/text/{en,tr,index}.ts`; change every renderer file with words in it; `test/text.test.ts`, UI tests.
**Produces:** `export type Texts = typeof en` (deep, with strings widened); `tr: Texts` so a missing key fails `npm run check`; `t(): Texts`; `setUi(ui)` which also sets `document.documentElement.lang`; `capital(text)` using the current locale. Plain strings, or functions where a sentence takes a value; a function that takes an element returns `(string | Node)[]`, because Turkish order differs. Never join sentence parts outside the table. Plurals live inside the functions.
- [ ] Move every visible and screen-reader word out of the renderer into `en.ts`, unchanged. Weekdays, months, groups, strengths, "comes back" and spelling reasons are built from Task 1's facts here.
- [ ] `tr.ts`: every value `TODO ` + English; the controller writes the Turkish.
- [ ] Welcome, first step: a segmented control "Language / Dil" with `Türkçe` and `English`, each named in its own language, above the courses; choosing redraws the step at once in that language, keeps focus on the control and the chosen course. Settings: the same control as first row; it saves through `setSettings`, redraws page and sidebar in place, keeps focus.
- [ ] Words search folds I/ı/İ/i so that "ISTASYON", "istasyon" and "ıstasyon" all find "istasyon".
- [ ] Tests: both tables have the same shape and no value is empty; a UI run through welcome, Today, a lesson of each type, Words, Map and Settings in `tr` with `assertSound` at all three sizes; switching in Settings changes page, sidebar and meanings without a reload.
- [ ] Check, commit.

### Task 3: New-word screen
**Files:** `src/renderer/lessons/{lesson,parts}.ts`, `src/renderer/styles.css`, text tables, `test/ui-ride.test.ts`.
- [ ] Failing UI test: on an introduction `#sill` holds no button; the sign shows text, reading and, unless a character, the meaning; the button reads "Got It" and sits in `#msg`.
- [ ] Build it as in the mockup: plate over the window with item, reading and meaning band in `var(--line)`. The moving scene stays visible around it; the scene's own sign is not doubled behind it. It springs in, and the band slides out from under the reading 150 ms later. Long phrases shrink to fit at 760 px.
- [ ] Texts: en `New word` / `New sign` / `New phrase`, `Say it aloud, then go on. You’ll be asked in a moment.`, `Got It`; tr `Yeni kelime` / `Yeni harf` / `Yeni ifade`, `Sesli oku, sonra devam et. Birazdan soracağım.`, `Anladım`. A note follows the sentence. The screen reader hears item, reading and meaning.
- [ ] Screenshots in both languages at 1440x860 and 760x760. Check, commit.

### Task 4: Finish screen and the line
**Files:** `src/main/{service,view}.ts`, `src/shared/types.ts`, `src/renderer/pages/{today,ride}.ts`, `src/renderer/styles.css`, text tables, tests. New file `src/renderer/line.ts` for the line.
**Produces:**
```ts
RideResult: { early: boolean; opensPc: boolean; extra: boolean; complete: boolean; reached: string[] /* stop ids */; moved: boolean /* steps done in the current stop during this ride */; items: { id: string; kind: ItemKind; text: string; reading: string; meaning: string; missed: boolean }[] }
LineInfo.place: { stop: string /* id of the current stop, '' past the end */; done: number; of: number }
LineInfo.strip removed
```
- [ ] Failing service tests: `missed` stays true when the item is answered right later; all items are there, not eight; texts follow the `ui` in force when the snapshot is taken; `complete` is true when time ran out or nothing was left, false after End Ride; a complete ride on a `welcome` or `left-early` day settles it as `done`, and the next ride that day is extra; an incomplete one does not.
- [ ] Heading: `complete && !extra` gives "Done for today." / "Bugünlük bu kadar.", else "Ride over." / "Yolculuk bitti.". Sentence from `reached`, `moved` and `place`: finished stops (joined with commas and "and"/"ve"), then for the current stop under half "started", from half "got past halfway in", from 85% "nearly finished". Neither: "You practised N signs and words." The end of the line has its own sentence.
- [ ] Ride number: after a ride its own, before one the next. Main button after an unlocked ride: "Ride Again".
- [ ] The line as in the mockup, on Today and the finish screen, for the unit of the current stop. Screen readers get each stop's state in words. Where 18 names do not fit, show as many whole stops as do, the current one in sight, the track running off the cut side; "2 of 18" stays.
- [ ] `arrivalStation` and "Arriving at" name the same stop as "you're here". Past the end of the line: the last stop, no "you're here".
- [ ] What you did, beside the week, as in the mockup and spec. Motion as in the spec.
- [ ] Screenshots, both languages, all three sizes: arrival after a finished stop, after a partial one, extra ride, end of the line, the five-stop course. Check, commit.

### Task 5: README
- [ ] README: interface language, how to add `text/<ui>.json` to a pack, `npm test`, and the extra-ride sentence ("once you have learnt something"). `mockups/` and the older spec stay as they are. Commit.
