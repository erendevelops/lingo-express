# ForceLanguage: design

Status: approved 2026-12-23
Date: 2026-12-23

Items marked **(call)** were chosen by Claude, not requested. Correct any of them.

## Why

The user learned almost all of hiragana from videos, then stopped, because practice
kept losing to more important work. The app makes the time: the first use of the PC
each day opens into 5-10 minutes of a real language course.

## Goals

- Practice happens on most days without the user having to decide to do it.
- Each language is a real course (script, sounds, words, grammar, sentences,
  listening, reading), not a word list.
- One app runs many languages. The user chooses which to learn.
- Free to share, with every bundled source licensed for redistribution.

## Not in this version

- Accounts, cloud sync, leaderboards, payments, phone or Mac versions.
- AI-written lessons at run time.
- Speech recognition or graded speaking. Lessons can prompt the user to repeat aloud.
- A course editor. Packs are files.

## What would make it a failure

- It blocks urgent work for longer than the promised time.
- A bug locks someone out of their PC.
- It teaches wrong language that a beginner cannot spot.
- Missed days turn into a backlog that makes the user quit.

## Approaches considered

1. **Built-in course packs (chosen by the user).** Offline, instant, structured.
   Cost: each course must be written and checked.
2. **AI-written daily lessons.** Any language, but needs internet and can teach
   mistakes unnoticed.
3. **A lock around an existing service.** Least work, but no control over lessons,
   placement or progress.

The user asked that packs build on existing open material, and chose free sharing over
personal use. That rules out Irodori, whose terms restrict public reuse.

## Daily behaviour

**When it appears.** The first time each day the user signs in, unlocks the PC, or wakes
it from sleep. Many people rarely restart, so startup alone would miss days **(call)**.
A day begins at 04:00, so working past midnight does not trigger a session **(call)**.
If the PC is left on and unlocked overnight, the session appears at the first input after
at least an hour idle **(call)**.

**Restarting mid-session.** Restarting or signing out does not clear the session: the
remaining minutes are waiting at the next sign-in. Ending the app from Task Manager does
end it for that day **(call)**.

**Length.** The user picks 5-10 minutes; the default is 7 **(call)**.

**Hard end.** When the practice time is reached, the PC unlocks, even mid-lesson. The
current answer is saved. The app never asks for more.

**Idle time.** The clock pauses after 45 seconds without input, so leaving the screen
open does not count as practice **(call)**. Audio playback counts as activity.

**Skips.** Two full skips per week, resetting Monday at 04:00, with no carry-over. A
skipped day is lost: no make-up session and no later lock that day. With no skips
left, the session is required.

    Good morning.  Japanese · Unit 2 · Day 9

              [ Start 7 minutes ]

              Skip today  (2 left this week)

**Missed days.** Reviews due are capped to what fits in about half a session, with the
weakest items first. After 4 or more days away, the next session is a refresher with no
new material **(call)**.

## The lock

- Full screen on every monitor, always on top, and takes focus back if it is lost.
- Blocks Alt+F4, and the Windows key and Alt+Tab as far as Windows permits. Electron
  alone may not stop Alt+Tab, so this needs an early technical test.
- **Ctrl+Alt+Del and Task Manager are deliberately left working** as the emergency exit.
  The app does not restart itself when killed. The day is recorded as "left early".
- The setup screen says plainly that this is a commitment tool, not security.
- **Failure always unlocks.** If the lesson screen crashes, stops responding for 10
  seconds, or its pack cannot load, a separate watchdog closes the lock.
- No administrator rights. It never changes system policy or disables security tools.
- Uninstalling works normally and removes the startup entry.

## A session

    Japanese · Unit 2 · Day 9                    07:12 left
    -------------------------------------------------------
    1. Review      items about to be forgotten
    2. New         one small lesson, explained then practised
    3. Use it      reading, listening or building sentences
    4. Quick check missed items return tomorrow

If a lesson does not fit, it resumes at the same step next time.

**Exercise types:** choose the meaning, choose the sound, listen and choose, type the
answer, order the words, fill the gap, trace a character in stroke order, read a short
passage. Every wrong answer shows the correct one with a short reason.

**Typing Japanese.** The app converts romaji to kana itself, so no Windows Japanese
keyboard is needed **(call)**.

**Review scheduling.** FSRS, an established open spaced-repetition method **(call)**.

**Placement.** On starting a course, a short check marks known items as review instead
of new. For Japanese it covers kana one row at a time and stops when the user struggles.

## The dashboard

The user chose the dashboard as the whole app and dropped the separate train-carriage view.

- **Pages:** Today, Line Map (the course), Words (search and memory strength), Settings.
- **Lessons open inside it.** Depart grows the window on Today into the lesson, and the
  sidebar changes from pages to the day's steps, with the time left below **(call)**.
- **Mornings** open on Today, full screen and locked. Line Map and Words can be read while
  locked, but Settings, language and Close wait until the ride is over **(call)**.
- **Finishing** returns to Today with what was earned and an Open My PC button. The PC
  opens by itself after 12 seconds, by minimising the app to the taskbar **(call)**.
- **If time runs out first,** the PC still opens, and the day's stop stays unfinished.
- **Later in the day** it is a normal app. Extra rides do not use up tomorrow's lesson and
  can be ended at any time **(call)**.

## First run and settings

First run: choose a language, take the placement check, choose the length, see how skips
and the emergency exit work, then opt in to starting with Windows.

Settings: active language, length, volume, start with Windows, progress, sources and
licenses. Each language keeps its own progress. One language is active at a time
**(call)**. Length and language cannot be changed while the lock is showing.

The interface is in English and explanations are for English speakers **(call)**.
Interface text is kept separate so Turkish or others can be added.

## Course packs

A pack is a folder of data, never code, so a shared pack cannot run anything:

    japanese/
      pack.json       name, language, version, license, features (kana, tracing...)
      units/*.json    units, lessons, steps
      items.json      every character, word, grammar point and sentence, with source
      audio/          one file per spoken item
      strokes/        stroke drawings, where the script needs them
      SOURCES.md      credits and licenses
      LICENSE

Every item records its source and whether a fluent speaker has reviewed it. A validator
checks each pack for missing audio, missing sources, broken links between items,
exercises using material not yet taught, and licenses that do not allow sharing.

The app must contain no code that checks for a specific language. Script features such as
tracing or romaji input are switched on by the pack.

### Japanese (complete beginner course)

Target size **(call)**: about 90 daily sessions.

| Part | Content |
|---|---|
| 1 | Hiragana, including voiced and combined sounds, with simple words from the first day |
| 2 | Katakana, through familiar loanwords |
| 3 | First words, greetings, numbers, X は Y です, questions, particles |
| 4 | Verbs, adjectives, past and negative forms, daily-life situations |
| Throughout | About 300 words and 50 common kanji, introduced inside known words |

### Spanish (proves the app is not built only for Japanese)

Target size **(call)**: about 30 sessions: sounds and spelling, introductions, gender and
articles, present tense, food, family, travel.

## Sources

| Source | Use | License |
|---|---|---|
| KanjiVG | Stroke order for kana and kanji | CC BY-SA 3.0 (read in file) |
| JMdict / KANJIDIC2 | Checking and supplying words and readings | CC BY-SA 4.0 (read on EDRDG site) |
| Tatoeba | Example sentences | CC BY 2.0 FR (read on site); audio varies, so not used |
| Step-by-Step Japanese 1, Mimi Yu | Order of grammar after kana, adapted explanations | CC BY 4.0 per search listing; site blocked direct check |
| LibreLingo Spanish | Starting structure and phrases | CC BY-NC-SA 4.0 (read in repository) |
| Kokoro-82M | Generating audio ahead of time | Apache 2.0 (read on model page) |

- The Japanese pack is released as CC BY-SA 4.0 and the Spanish pack as CC BY-NC-SA 4.0.
  They stay separate because LibreLingo forbids commercial use.
- Step-by-Step must have its license page read before any of it is used. If that fails,
  the grammar order and explanations are written from scratch.
- App code is released under the MIT license **(call)**. Its dependencies and the audio
  tools must be checked for compatibility before release.

### Quality risks

- **Language mistakes.** Sentences come from sources where possible and readings are
  checked against JMdict. Anything written or adapted by Claude stays marked "not
  reviewed" until a fluent speaker checks it, and the app shows this on the course page.
- **Japanese audio.** Kokoro's Japanese voices are graded C- to C+ by their authors, and
  single kana may sound poor. Generate a sample first. If it is not clear, use openly
  licensed human recordings for kana before generating the rest.

## How it is built (call)

- Electron and TypeScript: a web-style interface suits lessons and tracing, and it
  covers the needed Windows features apart from the keyboard test noted above.
- Four separate parts: the **lock** (when to show, skips, timer, watchdog), the **course
  engine** (sessions, review, placement; no screen or Windows code), the **lesson
  screens**, and the **packs**.
- Progress is stored locally in the user's app data folder. Nothing is sent anywhere.
- Shared as a Windows installer. It will be unsigned at first, so Windows may show a
  "protected your PC" warning to people who download it.

## Build order

1. **Lock test:** a small throwaway check of keyboard blocking, wake and unlock triggers,
   several monitors, and the watchdog. Always with a short automatic unlock.
2. **Audio test:** a sample of kana, words and sentences for the user to hear.
3. **Course engine and lesson screens,** with a tiny pack for testing.
4. **Hiragana unit,** joined to the lock. The user can use the app daily from here.
5. **Rest of the Japanese course,** then **Spanish**.
6. **Installer** and credits, ready to share.

## Done means

- The lock appears once per day on sign-in, unlock or wake, and never twice.
- It unlocks at the chosen practice time, and within 10 seconds of a forced crash.
- A third skip in one week is refused; Monday restores two.
- Placement lets someone who knows most hiragana begin near what they do not know.
- Both packs pass the validator, and Spanish runs with no app code changes.
- Everything works with the internet off.

## Left to the builder

The look is a railway-line dashboard, chosen by the user (see `visual-identity.md` and
`mockups/dashboard.html`). Left to the
builder: exact lesson wording, file schemas, library choices, and test tools.
