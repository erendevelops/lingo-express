# ForceLanguage

A free Windows app that makes time for language practice. The first time you use your PC each day, it covers the screen until you have done a short lesson. A lesson is called a ride, and takes 5 to 10 minutes.

## Read this first

**This is an early version.** The lock has been used on only one real PC so far.

**Your way out is Ctrl+Alt+Del.** It always works, and from there you can open Task Manager. ForceLanguage is a tool for keeping a promise to yourself. It is not a security lock, and you can always get past it.

Before you start, check that Ctrl+Alt+Del lets you open Task Manager on your PC. If it does not (some work PCs block it), do not use this app.

## Install it

You need 64-bit Windows 10 or 11. The app works offline and makes no network requests.

1. Open the installer, `ForceLanguage-Setup-0.2.0.exe`. It needs no administrator rights.
2. The installer is not signed, so Windows may say “Windows protected your PC”. If you trust where you got the file, choose **More info**, then **Run anyway**.
3. The app opens by itself, and asks the questions under [The first start](#the-first-start).

To update, open a newer installer. Your progress stays.

### Make the installer

With [Node.js](https://nodejs.org) 22.18 or newer, in the project folder:

```
npm install
npm run installer
```

It is written to the `release` folder. The first time, this downloads the tools that it is made with.

## Run it from the project folder

This is for working on the app. You need Node.js 22.18 or newer, and an internet connection for `npm install`. An installed copy and one from the project folder share the same progress, and only one of them runs at a time.

### Try the lock

Open a terminal (for example PowerShell) in the project folder.

1. Install:

   ```
   npm install
   ```

2. Save your work. Then try the lock:

   ```
   npm run lock-test
   ```

#### What the lock test does

It prints what is about to happen and gets ready. The first time, that may include downloading Electron (the program the app runs on). Then it counts down 8 seconds. Press Ctrl+C during that time to stop it.

Then it locks your screen for 30 seconds, as a real morning would. It uses a temporary data folder, so your own progress is not touched, and it does not set the app to start with Windows.

What you should see:

- The app fills your screen. Any other monitors are covered with a plain colour.
- Alt+F4 does not close it.
- After 30 seconds it lets go by itself. If it has not, a second process ends the app after 33 seconds.

While it is locked, try Alt+Tab, the Windows key and Alt+F4. Then press Ctrl+Alt+Del and open Task Manager. The lock should step out of the way: its window is minimised and your other screens are uncovered. Keep Task Manager open for about 10 seconds, then close it. The lock should come back within a few seconds. Try Ctrl+Shift+Esc too.

Afterwards the terminal shows `The lock test is over. What the app noted:` and a log. In a good run the log has a line ending in `locked` and a line ending in `lock released: the lock test is over`.

**Do not go on to `npm start` if** you do not see those lines, if Task Manager could not be seen or used, or if the screen did not let go.

### Start the app

```
npm start
```

`npm start` ends the copy that is running and starts the newest one in its place, so that is also how you see an update. While your PC is locked it leaves the running copy alone, and the lock stays.

Keep the terminal that you ran `npm start` in open. Keep the project folder where it is, too: Start with Windows points at it. If you move the folder, start the app once by hand, which points it at the new place.

## The first start

The app asks you to:

1. Choose the language to learn (each one is called a line). The same screen lets you choose the language of the app.
2. Choose the ride length: 5 to 10 minutes. It is 7 unless you change it.
3. Say what you already know, if you like. A short check finds your starting place.
4. Read the rules about skips and emergencies.
5. Choose whether to **Start with Windows**. This is off unless you turn it on.

Nothing is locked on the day you set it up. You can take a ride straight away if you want to.

Once a day’s ride is done or skipped, and once you have learnt something, extra rides practise what you have met and do not move you along the line, so tomorrow’s lesson stays for tomorrow. Before you have learnt anything, such a ride teaches the next stop instead.

**Turn on Start with Windows if you want the lock to come by itself.** With it off, the lock only comes while the app is already running.

The Close button puts the app out of the way, but it keeps running. There is no tray icon. To see it again, click it on the taskbar. If it is not there, open ForceLanguage from the Start menu, or run `npm start` again.

### The language of the app

The app is in English or Turkish. A new install starts in Turkish if Windows is in Turkish, and in English otherwise. You can change it on the first screen, or later under **Settings**. Your progress stays as it is.

### Looking around without any lock

```
npm run dev
```

This opens the app in a normal window that never locks your PC and never changes what starts with Windows. It keeps its own progress, apart from your real one. Press Ctrl+C in the terminal to end it.

## How the lock works

**When it comes.** Once a day, if the app is running, at the first of these:

- the app starts (for example when you sign in, with Start with Windows on),
- you unlock your PC,
- your PC wakes from sleep,
- you come back after an hour or more without touching it.

A new day starts at 04:00, not at midnight. If you are already working at 04:00, it does not interrupt you until one of the things above happens. A ride you are in the middle of then is not thrown away: you can finish it.

**What it does.** It fills the screen, stays on top, and covers your other monitors. It steps out of the way while Task Manager is open, and comes back a few seconds after you close it. It looks for Task Manager every few seconds, so give it a moment to notice. If Task Manager is already open, the lock stays out of the way until you close it. If Windows cannot say whether it is still open, the lock comes back after about half a minute.

**How it ends.** Press **Depart** and do your ride. When the ride is over, press **Open My PC**, or wait a few seconds and it opens by itself.

**What a ride is like.** The window fills the screen. One sign at a time stands on it: its strip asks the question, and then turns green or red and gives the right answer. New words are shown a few at a time before any of them is asked. A question you miss comes back a little later in the same ride, up to twice, and again on another day. Under the window there is only how far you have got and the time left.

**What you see afterwards.** One line says how many new signs and words you met and how many to practise again. **See the Words** lists them. Today has one sign with your next stop, and under its window the stops of your unit as a line, with the finished ones ticked and a ring that fills as you get through the one you are at.

The ride clock only runs while you are using the app. After 45 seconds with no mouse or keyboard input, it waits for you. So the PC does **not** open just because you walked away.

A ride can finish a little early if there is not enough time left for another part.

**Restarting is not a way round it.** If you shut down, restart or sign out while it is locked, the lock comes back the next time the app runs that day, with the time you had left.

**If the app breaks.** It is built to let go. If its screen crashes or stops responding, it unlocks and does not lock again that day. If the whole app freezes, a separate small process ends it.

## Skips

- You have **two skips a week**. The Line Map shows your week and how many are left.
- They come back on **Monday at 04:00**. Unused skips do not carry over.
- To use one, press **Skip Today** on the locked screen **before** you press Depart. Once a ride has started, you cannot skip it.
- A skip opens your PC right away.

A skipped or missed day is not made up later. Lessons do not pile up: a ride takes only a limited number of the reviews that are waiting. If your last finished ride was four or more days ago, the ride is usually review only, to help you find your feet again.

## Emergency exit

1. Press **Ctrl+Alt+Del**.
2. Choose **Task Manager**. The lock steps out of the way.
3. Select **ForceLanguage** (or **Electron**, if you run it from the project folder) and choose **End task**.

Your PC is then yours. The app will not lock it again that day, with one exception: if you restart the PC before the app has been started again, it will lock again with the time you had left.

Signing out or restarting from the Ctrl+Alt+Del screen also gets you out, but only for the moment. The lock comes back when the app next runs that day.

## If something goes wrong

- **You are stuck on the lock screen.** Use the emergency exit above.
- **You cannot see Task Manager.** Press Ctrl+Alt+Del and choose Sign out, or restart the PC. If the app starts again and locks, press Ctrl+Alt+Del and try Task Manager again.
- **You want it to stop coming.** End the app, then open Task Manager, go to **Startup apps**, and disable the entry for it. If you run it from the project folder, it is listed as Electron.
- **To find out what happened,** read `main.log` in the data folder (see below).

## Turn it off or remove it

To stop the lock from coming, open **Settings** in the app and turn **Start with Windows** off. Settings are closed while the PC is locked. You can also disable the entry in Task Manager under **Startup apps**.

To remove an installed app, open Windows Settings, **Apps**, **Installed apps**, and uninstall ForceLanguage. It no longer starts with Windows then. To remove a copy in a project folder, turn **Start with Windows** off, end **Electron** in Task Manager, and delete the folder.

Your progress stays until you delete the data folder. Paste this into the address bar of File Explorer:

```
%APPDATA%\forcelanguage
```

If you used `npm run dev`, also delete `%APPDATA%\forcelanguage-dev`.

The data folder holds your progress and settings (`state.json`, with a backup) and the log (`main.log`).

## What the course contains today

The courses teach the first steps of a language. The Japanese and Spanish lines can be studied with the meanings and explanations in English or in Turkish.

**Japanese Line.** 48 stops, about 85 rides: hiragana, katakana, then first sentences and daily life. 188 characters and combinations, 220 words and 90 sentences, with the first 48 kanji taught inside words. A sentence shows a kanji only once a word has taught it. You trace most characters, and can skip that.

**Spanish Line.** 22 stops, about 35 rides, with 94 words and 106 phrases: the sounds, greetings, *ser*, *estar* and *tener*, food, asking the way, the time, likes, weather, health, and a first look at the past.

**English Line: for speakers of Turkish.** 24 stops, about 35 rides, with 79 words and 115 phrases: the sounds Turkish does not have, *am*, *is* and *are*, *a*, *an* and *the*, word order, questions, the past, the future, and *have you ever*. It is offered when the app is in Turkish.

In every course you also listen: the app says a word or sentence and you pick what you heard.

Please know:

- **A fluent speaker has not checked any of the courses yet.** There may be mistakes.
- **Words are said aloud by Windows, not by a person.** The app uses the voices installed on your PC, so nothing goes over the network. If Windows has no voice for a course, or **Sounds** is off, that course stays silent, and the listening questions show the meaning instead. You can add one in Windows Settings, under **Speech**.
- There is no speaking practice.

## Sources and licences

The app shows these too, under **Settings**, in **Sources and Licences**.

| Part | Licence | Source |
| --- | --- | --- |
| The program | [MIT](LICENSE) | ForceLanguage contributors |
| Japanese course | [CC BY-SA 4.0](packs/japanese/LICENSE) | Most sentences from [Tatoeba](https://tatoeba.org) ([CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/)). Words checked against [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) by the EDRDG. The rest written for ForceLanguage. |
| Japanese stroke shapes | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | [KanjiVG](http://kanjivg.tagaini.net) by Ulrich Apel |
| Spanish course | [CC BY-NC-SA 4.0](packs/spanish/LICENSE) (no commercial use) | Most sentences from [Tatoeba](https://tatoeba.org) ([CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/)). The rest written for ForceLanguage. |
| English course | [CC BY-NC-SA 4.0](packs/english/LICENSE) (no commercial use) | Most sentences from [Tatoeba](https://tatoeba.org) ([CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/)). The rest written for ForceLanguage. |

Details are in the `SOURCES.md` of each pack: [Japanese](packs/japanese/SOURCES.md), [Spanish](packs/spanish/SOURCES.md) and [English](packs/english/SOURCES.md).

The app also uses [Electron](https://www.electronjs.org) and [ts-fsrs](https://www.npmjs.com/package/ts-fsrs) (which schedules your reviews). Both are under the MIT licence.

## How to add a course pack

A pack is a folder in `packs/`. It holds data only, never code. The easiest way to start is to copy `packs/spanish`, give the copy a new `id`, and change it. Save the files as UTF-8.

| File | What it holds |
| --- | --- |
| `pack.json` | `id`, `lineName`, `language`, `lang`, `glyph`, `version`, `license`, `plannedRides`, `units`, `comingLater`, `features.tracing`, and `theme` (`colour`, `press`, `paper`, `paper2`, `hatch`, `radius`, `scenery`) |
| `units/<name>.json` | `id`, `name` and `stops`. Each stop has `id`, `name`, `title`, `summary`, `items` and `steps` |
| `items.json` | A list. Each item has `id`, `kind`, `text`, `reading`, `meaning`, `source` and `reviewed` |
| `strokes.json` | Only for tracing: the stroke paths for each traced text |
| `SOURCES.md`, `LICENSE` | Where the content came from, and its licence text. Shown in Settings |
| `text/tr.json` | Optional: the pack’s own texts in Turkish |

The main rules:

- `license` is one of `CC BY-SA 4.0`, `CC BY-NC-SA 4.0`, `CC BY 4.0` or `CC0-1.0`.
- `units` lists at least one unit file by name, using only `a-z`, `0-9` and `-`.
- `scenery` is `paddies`, `olives` or `meadows`.
- `speakers` in `pack.json` is optional. With `["tr"]`, the course is offered only while the app is in Turkish. `packs/english` is an example.
- A stop with more than one `character` item is shown on the Line Map as that whole row of characters.
- `kind` is `character`, `word` or `phrase`.
- A step has a `type` (`recognise`, `meaning`, `recall`, `trace`, `build`, `listen`, `read` or `order`) and an `item`. The item must be listed in that stop or an earlier one.
- An item can have `say`, for what the voice says when `text` alone would be said wrongly. An empty `say` keeps it silent, and such an item cannot have a `listen` step.
- `build` and `order` steps need `tiles` and an `answer`. In a `build` step, the answer must spell the item's `text`.
- `trace` steps need `features.tracing` to be `true` and strokes for the item.

Check every pack with:

```
npm run validate
```

A good pack prints a line such as `spanish: ok (200 items, 22 stops)`. A bad one prints a list of what to fix. Then run `npm start` to build the pack into the app. Only add content that you are allowed to share.

### A pack in another language

A pack’s own texts are in English. To add Turkish, put them again in `text/tr.json` in the pack’s folder; `packs/spanish/text/tr.json` is an example. Turkish is the only other language the app has so far.

| Part | What it holds |
| --- | --- |
| `lineName`, `language` | The names of the line and of the language it teaches |
| `comingLater` | The same units and stops as in `pack.json`, as `unit` and `stops` |
| `units` | For each unit id, its name |
| `stops` | For each stop id, its `name`, `title` and `summary` |
| `items` | For each item id, its `meaning`, its `note` and `confuse` if it has them, and a `reading` if it is written differently |
| `steps` | For each step that has a `hint`, `why` or `otherwise`, those texts. The key is the stop id and the step’s place, counted from 0, such as `hola:10` |
| `typing` | Optional: other ways a reading may be typed |

The file has to be complete and hold nothing extra. If it is not, the app leaves it out and shows that pack in English. `npm run validate` says what is wrong.

## Tests

```
npm test
```

This builds the app and runs every test. Many of them start the app with its window off every screen, in development mode and with a temporary data folder, so they do not lock your PC or touch your progress. They take several minutes. `npm run check` checks the types.
