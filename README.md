# Lingo Express

**English** | [Türkçe](README.tr.md)

A free Windows app that makes time for language practice. The first time you use your PC each day, it covers the screen until you have done a short lesson. A lesson is called a ride, and takes 5 to 10 minutes.

[![Download for Windows](docs/download.svg)](../../releases/latest/download/Lingo-Express-Setup.exe)

![The Today page: a train window with a station sign that names the next stop](docs/today.png)

- **Japanese and Spanish,** explained in English or Turkish, and **English** for speakers of Turkish.
- **Two skips a week,** and an emergency exit that always works.
- **Offline.** No account, no network requests, and your progress stays on your PC.

## Read this first

**This is an early version.** The lock has been used on only one real PC so far.

**Your way out is Ctrl+Alt+Del.** It always works, and from there you can open Task Manager. Lingo Express is a tool for keeping a promise to yourself. It is not a security lock, and you can always get past it.

Before you start, check that Ctrl+Alt+Del lets you open Task Manager on your PC. If it does not (some work PCs block it), do not use this app.

## Install

You need 64-bit Windows 10 or 11.

1. **[Download Lingo Express](../../releases/latest/download/Lingo-Express-Setup.exe)** and open `Lingo-Express-Setup.exe`. It needs no administrator rights.
2. The installer is not signed, so Windows may say “Windows protected your PC”. If you trust where you got the file, choose **More info**, then **Run anyway**.
3. The app opens by itself and asks what you want to learn and for how long.

Nothing is locked on the day you set it up. **Turn on Start with Windows if you want the lock to come by itself.** With it off, the lock only comes while the app is already running.

To update, open a newer installer. Your progress stays. To make the installer yourself, see [CONTRIBUTING.md](CONTRIBUTING.md#make-the-installer).

The Close button puts the app out of the way, but it keeps running. There is no tray icon. To see it again, click it on the taskbar, or open Lingo Express from the Start menu.

## How the lock works

**When it comes.** Once a day, if the app is running, at the first of these:

- the app starts (for example when you sign in, with Start with Windows on),
- you unlock your PC,
- your PC wakes from sleep,
- you come back after an hour or more without touching it.

A new day starts at 04:00, not at midnight. If you are already working at 04:00, it does not interrupt you until one of the things above happens. A ride you are in the middle of then is not thrown away: you can finish it.

**What it does.** It fills the screen, stays on top, and covers your other monitors. The Windows key does nothing while it is locked, so shortcuts such as Win+Tab and Win+L do not work. The app looks at keys pressed in other programs only for this, only while it is locked, and keeps none of them. It steps out of the way while Task Manager is open, and comes back a few seconds after you close it. It looks for Task Manager every few seconds, so give it a moment to notice. If Task Manager is already open, the lock stays out of the way until you close it. If Windows cannot say whether it is still open, the lock comes back after about half a minute.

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
3. Select **Lingo Express** and choose **End task**.

Your PC is then yours. The app will not lock it again that day, with one exception: if you restart the PC before the app has been started again, it will lock again with the time you had left.

Signing out or restarting from the Ctrl+Alt+Del screen also gets you out, but only for the moment. The lock comes back when the app next runs that day.

## If something goes wrong

- **You are stuck on the lock screen.** Use the emergency exit above.
- **You cannot see Task Manager.** Press Ctrl+Alt+Del and choose Sign out, or restart the PC. If the app starts again and locks, press Ctrl+Alt+Del and try Task Manager again.
- **You want it to stop coming.** End the app, then open Task Manager, go to **Startup apps**, and disable the entry for it.
- **To find out what happened,** read `main.log` in the data folder (see below).

## Turn it off or remove it

To stop the lock from coming, open **Settings** in the app and turn **Start with Windows** off. Settings are closed while the PC is locked. You can also disable the entry in Task Manager under **Startup apps**.

To remove an installed app, open Windows Settings, **Apps**, **Installed apps**, and uninstall Lingo Express. It no longer starts with Windows then.

Your progress stays until you delete the data folder. Paste this into the address bar of File Explorer:

```
%APPDATA%\lingo-express
```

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
| The program | [MIT](LICENSE) | Lingo Express contributors |
| Japanese course | [CC BY-SA 4.0](packs/japanese/LICENSE) | Most sentences from [Tatoeba](https://tatoeba.org) ([CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/)). Words checked against [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) by the EDRDG. The rest written for Lingo Express. |
| Japanese stroke shapes | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | [KanjiVG](http://kanjivg.tagaini.net) by Ulrich Apel |
| Spanish course | [CC BY-NC-SA 4.0](packs/spanish/LICENSE) (no commercial use) | Most sentences from [Tatoeba](https://tatoeba.org) ([CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/)). The rest written for Lingo Express. |
| English course | [CC BY-NC-SA 4.0](packs/english/LICENSE) (no commercial use) | Most sentences from [Tatoeba](https://tatoeba.org) ([CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/)). The rest written for Lingo Express. |

Details are in the `SOURCES.md` of each pack: [Japanese](packs/japanese/SOURCES.md), [Spanish](packs/spanish/SOURCES.md) and [English](packs/english/SOURCES.md).

The app also uses [Electron](https://www.electronjs.org), [ts-fsrs](https://www.npmjs.com/package/ts-fsrs) (which schedules your reviews) and [koffi](https://www.npmjs.com/package/koffi) (which holds back the Windows key). All three are under the MIT licence.

## Contributing

Corrections from fluent speakers are the most useful help of all. [CONTRIBUTING.md](CONTRIBUTING.md) says how to report a problem, correct a course, or work on the app.

**Your language is not here?** You can add it without writing code, by hand or with an AI coding agent: see [Add a language](docs/adding-a-language.md).

[CHANGELOG.md](CHANGELOG.md) lists what has changed.
