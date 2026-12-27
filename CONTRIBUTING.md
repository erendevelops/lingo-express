# Contributing to Lingo Express

**English** | [Türkçe](CONTRIBUTING.tr.md)

Thank you for helping. You can write issues and pull requests in English or Turkish.

## Report a problem

Open an issue and say what you did, what you expected and what happened. If the lock is involved, add your Windows version and the last lines of `%APPDATA%\lingo-express\main.log`. Read them first, and take out anything you do not want to be public.

## Correct or add a course

No fluent speaker has checked the courses yet, so this is the most useful help. Say which course and which sentence, what is wrong, and what it should be. You do not need to touch any code.

**To add a language,** follow [Add a language](docs/adding-a-language.md). You can do it by hand or with an AI coding agent. To correct a course yourself, read [Course packs](docs/course-packs.md). Only add content that you are allowed to share, and name its source.

## Set up

You need 64-bit Windows and [Node.js](https://nodejs.org) 22.18 or newer.

```
npm install
npm run dev
```

`npm run dev` opens the app in a normal window that never locks your PC and never changes what starts with Windows. It keeps its own progress in `%APPDATA%\lingo-express-dev`. Press Ctrl+C in the terminal to end it.

| Command | What it does |
| --- | --- |
| `npm run dev` | Opens the app without any lock |
| `npm run check` | Checks the types |
| `npm run validate` | Checks every course pack |
| `npm test` | Builds the app and runs every test. Takes several minutes |
| `node tools/test.ts service store` | Runs only the test files with these words in their names |
| `npm run lock-test` | **Locks your screen** for 30 seconds |
| `npm start` | **Runs the app for real,** with the lock |
| `npm run installer` | Makes the installer |

Many tests start the app with its window off every screen, in development mode and with a temporary data folder, so they do not lock your PC or touch your progress.

## Where things are

| Folder | What it holds |
| --- | --- |
| `src/engine` | Lessons, reviews, answers and the schedule. Knows nothing about Electron |
| `src/main` | The window, the lock, saved progress, and the watchdog that ends a frozen app |
| `src/renderer` | What you see, with its texts in `text/en.ts` and `text/tr.ts` |
| `packs` | The courses: data only, never code |
| `test`, `tools` | Tests, and the scripts behind the commands above |
| `docs` | [Add a language](docs/adding-a-language.md), [course packs](docs/course-packs.md) and the [visual identity](docs/visual-identity.md) |

## Rules that matter

- **Whatever goes wrong, the PC ends up open.** A change to the lock must keep Ctrl+Alt+Del, Task Manager and the watchdog working. Try it with `npm run lock-test`.
- **The app makes no network requests.**
- **Every text is in English and in Turkish.**
- **One thing at a time on the screen.** The [visual identity](docs/visual-identity.md) says how the app looks and why.

## Send a pull request

1. Make a branch from `main`.
2. Keep each commit to one change, and start its message with `feat:`, `fix:`, `docs:`, `test:`, `refactor:` or `chore:`.
3. Add a test for a change in behaviour, and a line to [CHANGELOG.md](CHANGELOG.md) if people will notice it.
4. Run `npm run check`, `npm run validate` and `npm test`.

What you add to the program is released under the [MIT licence](LICENSE), and what you add to a course under the licence in that pack's folder.

## Work with the real lock

An installed copy and one from the project folder share the same progress, and only one of them runs at a time.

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

While it is locked, try Alt+Tab, Alt+F4, the Windows key and Win+Tab. The Windows key should do nothing. Then press Ctrl+Alt+Del and open Task Manager. The lock should step out of the way: its window is minimised and your other screens are uncovered. Keep Task Manager open for about 10 seconds, then close it. The lock should come back within a few seconds. Try Ctrl+Shift+Esc too. While Task Manager is open, and after the lock ends, the Windows key should work again.

Afterwards the terminal shows `The lock test is over. What the app noted:` and a log. In a good run the log has a line ending in `locked` and a line ending in `lock released: the lock test is over`.

**Do not go on to `npm start` if** you do not see those lines, if Task Manager could not be seen or used, or if the screen did not let go.

### Start the app for real

```
npm start
```

`npm start` ends the copy that is running and starts the newest one in its place, so that is also how you see an update. While your PC is locked it leaves the running copy alone, and the lock stays.

Keep the terminal that you ran `npm start` in open. Keep the project folder where it is, too: Start with Windows points at it. If you move the folder, start the app once by hand, which points it at the new place.

If you run the app this way, Task Manager and its **Startup apps** list it as **Electron**. To remove it, turn **Start with Windows** off in the app, end Electron in Task Manager, and delete the folder.

## Make the installer

```
npm install
npm run installer
```

It is written to the `release` folder. The first time, this downloads the tools that it is made with.

## Make a release

1. Change the version with `npm version <version> --no-git-tag-version`, and give it a heading in [CHANGELOG.md](CHANGELOG.md).
2. Commit it, and merge it into `main`.
3. Tag that commit and push the tag:

   ```
   git tag v<version>
   git push origin v<version>
   ```

GitHub then runs the checks, builds the installer and puts it in a **draft** release with the notes from the changelog. Install that file on a PC and try it before you publish the draft.
