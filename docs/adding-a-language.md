# Add a language

**English** | [Türkçe](adding-a-language.tr.md)

You can add a course for the language you want and send it as a pull request. A course is a folder of text files, so you do not have to write any code. You can write it by hand, or with an AI coding agent such as Claude Code, Codex or Cursor.

A small course is welcome. One unit with four or five good stops is enough for a first pull request.

## Before you start

- **Open an issue** that names the language, so that two people do not make the same course.
- **Know the language, or find someone who does.** An AI makes mistakes that sound right. Somebody has to read every sentence.
- **Use only what you may share.** Write it yourself, or take sentences from [Tatoeba](https://tatoeba.org) and note their numbers. Do not copy from textbooks, other apps or websites.
- **Languages written from right to left**, such as Arabic and Hebrew, have not been tried in the app. Ask in the issue first, because they may need changes to the program.

You need 64-bit Windows and [Node.js](https://nodejs.org) 22.18 or newer. Fork the repository, clone your fork, and run `npm install` in it.

> **Do not run `npm start` or `npm run lock-test` for this.** They lock your screen. `npm run dev` never does.

## With an AI coding agent

Open the project folder in your agent and paste this. Change the parts in capitals.

```text
Add a course for LANGUAGE to this app, for people who speak English.

Read docs/adding-a-language.md and docs/course-packs.md first, then look at
packs/spanish as an example. Work only in packs/NEW-ID, apart from the few lines
in other files that the guide asks for. Do not change the program.

Make one unit with 5 stops: SOUNDS, GREETINGS, INTRODUCING YOURSELF, FOOD, NUMBERS.
Before you write any files, show me the list of stops with their words and
sentences and wait for my answer.

Rules:
- Never run "npm start" or "npm run lock-test": they lock my screen.
- Everyday words and natural sentences only. If you are not sure about one,
  leave it out and tell me.
- Never invent a source. Give a Tatoeba number only if you opened that sentence
  and it matches. Mark everything else as "Written for Lingo Express".
- Keep "reviewed": false on every item.
- Run "npm run validate" and fix what it reports until the pack is ok.

At the end, list what a fluent speaker should check first.
```

Then read all of it yourself, and try it in the app as described below. `npm run validate` checks the form of the files. It cannot tell whether a sentence is correct.

## By hand

### 1. Make the folder

Copy `packs/spanish` to a new folder, for example `packs/italian`. Keep the `LICENSE` file if you keep the same licence in `pack.json`. Empty the rest as you go, so that nothing Spanish is left.

### 2. Fill in `pack.json`

| Field | What to write |
| --- | --- |
| `id` | The name of the folder, such as `italian` |
| `lineName`, `language` | `Italian Line`, `Italian` |
| `lang` | The language code, such as `it`. It also chooses the Windows voice |
| `glyph` | One letter that stands for the language |
| `version` | `0.1.0` |
| `plannedRides` | About how many days the course takes. Count one or two for each stop |
| `units` | The names of the files in `units`, in order |
| `comingLater` | `[]`, unless you plan more |
| `features` | `{"tracing": false}`. Tracing needs stroke drawings, which only Japanese has so far |
| `theme` | The colours of the line. Choose a light `colour` that no other line has, because dark text stands on it |

### 3. Write the words in `items.json`

```json
{
  "id": "grazie",
  "kind": "word",
  "text": "grazie",
  "reading": "GRA-tsyeh",
  "meaning": "thank you",
  "source": "Written for Lingo Express",
  "reviewed": false
}
```

- `id` is the same as `text`.
- `reading` shows an English speaker how it sounds.
- Two items never have the same `meaning`. Otherwise a question would have two right answers.
- For a sentence from Tatoeba, `source` is its number and who added it: `Tatoeba 574254 by Shishir`.
- `reviewed` stays `false`. If you are fluent, say so in the pull request.

### 4. Write the stops

A stop has 5 to 12 items and about 15 to 30 steps. Here is a short one:

```json
{
  "id": "ciao",
  "name": "Ciao",
  "title": "Greetings",
  "summary": "Hello, please and thank you.",
  "items": ["ciao", "grazie", "la casa è rossa"],
  "steps": [
    {"type": "meaning", "item": "ciao"},
    {"type": "meaning", "item": "grazie"},
    {"type": "meaning", "item": "la casa è rossa"},
    {"type": "recall", "item": "grazie"},
    {"type": "recall", "item": "ciao"},
    {"type": "listen", "item": "ciao"},
    {"type": "read", "item": "grazie", "ask": "text"},
    {
      "type": "order",
      "item": "la casa è rossa",
      "tiles": ["è", "rosso", "casa", "la", "rossa"],
      "answer": ["la", "casa", "è", "rossa"],
      "hint": "Casa takes la.",
      "why": [{"tile": "rosso", "slot": 3, "text": "Casa takes la, so the colour ends in a."}],
      "otherwise": "The order is the same as in English."
    }
  ]
}
```

| Step | What the learner does |
| --- | --- |
| `recognise` | Sees a letter and picks its sound |
| `meaning` | Sees a word and picks its meaning |
| `recall` | Sees a meaning and picks the word |
| `build` | Puts the letters of a word in place |
| `listen` | Hears a word and picks it. Without a Windows voice for the language, its meaning is asked instead |
| `read` | Types the word (`"ask": "text"`) or how it sounds (`"ask": "reading"`) |
| `order` | Puts the words of a sentence in order |

What makes a stop work well:

- Group the steps by type, in this order: `recognise`, `meaning`, `recall` or `build`, `listen`, `read`, `order`.
- Ask every word and sentence in at least two ways, with `meaning` first.
- Do not ask words in the order they were shown.
- In an `order` step, add one wrong tile that people really mix up, and say in `why` what is wrong with it. `slot` is the place where they would put it, counted from 0.
- Give each stop a `title` that says what it teaches. That is what the Line Map shows.
- **For another alphabet**, teach the letters first as `character` items, and use no letter in a word before it has been taught. Use `"ask": "reading"`, because most learners have no keyboard for it.

[Course packs](course-packs.md) has every field and rule.

### 5. Say where it came from

Write `SOURCES.md` for your course: what came from Tatoeba, what you wrote, and whether an AI helped. The app shows this file in Settings.

### 6. Turkish, if you can

The app is in English and in Turkish. The Turkish texts of a course are in `text/tr.json`. If you do not know Turkish, delete that file from your folder and say so in the pull request. The course is then shown in English.

For a course that is only for speakers of Turkish, look at `packs/english`.

## Try it

```
npm run validate
npm run dev
```

`npm run validate` prints a line such as `italian: ok (40 items, 5 stops)`, or a list of what to fix. `npm run dev` opens the app in a normal window with its own progress. Choose your line at the top left. Take a few rides, give some wrong answers on purpose, and look at the Line Map and Words.

## Send the pull request

Besides your folder in `packs`, change these:

- [README.md](../README.md) and [README.tr.md](../README.tr.md): the new course in the list of courses and in the table of sources. If you do not know Turkish, leave the second one to us.
- [CHANGELOG.md](../CHANGELOG.md): one line.
- `test/content.test.ts`: add your course's `id` to the first list of course names, just above the test called `passes checkPack with no problems`.

Then check everything:

```
npm run check
npm run validate
node tools/test.ts content pack
```

In the pull request, say:

- which language it is, and how many stops and items it has
- who checked it, and how well they speak the language
- where the sentences came from
- whether an AI wrote any of it, and which parts

It is fine if nobody fluent has checked it yet. Say so, and the app will tell learners too.
