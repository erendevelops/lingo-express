# Course packs

To add a language step by step, start with [Add a language](adding-a-language.md). This page has every field and rule.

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
- The Line Map shows each stop by its `title`, so write that in the language of the learner. The sign at the foot of the map shows the `name`, or the whole row when a stop has more than one `character` item.
- `kind` is `character`, `word` or `phrase`.
- A step has a `type` (`recognise`, `meaning`, `recall`, `trace`, `build`, `listen`, `read` or `order`) and an `item`. The item must be listed in that stop or an earlier one.
- An item can have `say`, for what the voice says when `text` alone would be said wrongly. An empty `say` keeps it silent, and such an item cannot have a `listen` step.
- `build` and `order` steps need `tiles` and an `answer`. In a `build` step, the answer must spell the item's `text`.
- `trace` steps need `features.tracing` to be `true` and strokes for the item.

Check every pack with:

```
npm run validate
```

A good pack prints a line such as `spanish: ok (200 items, 22 stops)`. A bad one prints a list of what to fix. Then run `npm run dev` to try the pack in the app. Only add content that you are allowed to share.

## A pack in another language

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
