# Turkish, new-word screen and finish screen: design

Status: approved 2026-12-23 ("Build it all: new-word screen, finish screen, Today line and full Turkish, as in the mockup").
Look: `mockups/finish-and-turkish.html` (buttons at its bottom switch screen and language). Adds to `2026-12-23-forcelanguage-design.md`.
Items marked **(call)** are Claude's choices.

## Why
After the first real ride the learner took the "Continue" button for the meaning of いけ, and could not read the finish screen: it hid most of the ride, hid a missed word, said "Ride 2" after ride 1 and did not mark the day.

## Interface language
- Turkish or English, with either course. Asked on the first welcome step, changed in Settings at once. Progress is kept.
- A new install starts in Turkish when Windows is in Turkish, else in English. An existing install stays English until changed **(call)**.
- Everything is translated: labels, sentences, screen-reader text, errors, the page shown when the app cannot start, days and dates, course and stop names, meanings, notes, reasons. Source credits and licence texts stay as written; their labels are translated.
- Course texts come from `packs/<id>/text/<ui>.json`, laid over the pack. Without that file, or with a broken one, the course shows in English and the log says why: a translation can never stop a ride or a lock.
- Spanish pronunciation hints use Turkish spelling. Japanese readings stay in standard romaji, and Turkish spellings (ş, ç, c) are accepted too, as is ı for i **(call)**.
- Claude writes the Turkish. Subagents never invent it.

## New-word screen
- The sign shows the item large, its reading, and on a line-coloured band its meaning. A character has reading and no meaning band.
- Below: "New word" / "New sign" / "New phrase" and one sentence, any note, and the button **Got It** on the right, where a verdict's Continue sits. The ticket row stays empty, so nothing there can pass for an answer.

## Finish screen
- Heading "Done for today." (own ride of the day) or "Ride over." (extra or ended early), then what was done, by stop name: "You finished か and got past halfway in さ."
- Order: heading and Open My PC; the window, lower than on Today; the line; then what you did today beside the week.
- **The line** (Today too): every stop of the current unit with its name, "2 of 18 stops done", ticks on finished stops, "done today" under stops finished in this ride, "you're here" under the current one with a ring filled by its share of steps done. Replaces the strip of ten.
- The sign in the window names the stop marked "you're here".
- **What you did**: all items practised, each once. "18 right first time": characters as small signs, then words with meanings. "1 comes back tomorrow": every item missed at least once in the ride, even if right later, with reading and meaning. An empty group is left out.
- The ride number is the ride just taken. The day is marked ridden.
- A full ride taken on the setup day, or later on a day left early, marks that day ridden; rides after it are extra **(call)**. One ended early with End Ride does not.
- Motion: the line runs on to the new stop, ticks and ring land after it, signs arrive one after another. Instant with reduced motion.
