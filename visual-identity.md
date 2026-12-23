# Visual identity: the line dashboard

Status: dashboard chosen by the user; the carriage view was dropped. Mockup:
`mockups/dashboard.html`.

## Direction

The course is a railway line and each new character or topic is a stop. The app is one calm,
pale dashboard with a single live window, where the landscape passes and lessons happen.
There is no carriage interior: no straps, curtains, seats or doors.

The railway is shared by all languages; the country is not. Each line has its own look:

| | Japanese Line | Spanish Line |
|---|---|---|
| Window | Rounded | Nearly square |
| Station | White kana sign, vending machine | Arcade with tiled roof, orange trees, blue sign |
| View | Fuji, flooded paddies, curved roofs | Dry hills, olive rows, cypress, farmhouses |
| Ticket paper | Cream | Pale blue |

The ride starts at first light and ends in full daylight, so the light shows progress.

## Rules

1. **One window, one line.** The window holds the exercise; the line in the sidebar shows
   where you are. Nothing else competes, and there are no popups.
2. **Feedback is physical.** Right: the ticket is punched. Wrong: the view brakes, the small
   train shakes, the ticket drops. Always with a lamp icon and a reason in words.
3. **Each language is its own line,** with its own colour, landscape and signs. The controls
   keep the same shape and behaviour everywhere.
4. **Plain words first.** Buttons that matter say what they do: Skip Today, Open My PC.
5. **Screens change into each other.** The window grows into a lesson and shrinks back; the
   app minimises to open the PC.
6. **Motion never delays an answer.** With Windows' reduced motion setting on, changes are
   instant.

## Tokens

**Type** (both ship with Windows; nothing is bundled)
- Everything in Latin letters: Bahnschrift, the German railway and road lettering.
  Stack: `"Bahnschrift", "DIN Alternate", "Segoe UI", sans-serif`
- Japanese: BIZ UDGothic. Stack: `"BIZ UDGothic", "Yu Gothic UI", sans-serif`

**Colour**
- Page: `#edf2ee`
- Ink: `#0d1a16`; secondary ink: `#21322c`
- Japanese Line: `#f6b90a`; Spanish Line: `#ff8a5c`
- Ticket paper: `#fdf4d2`, Spanish `#e4eef5`
- Right: `#0f6b3c`; wrong: `#b3231b`. Used for nothing else in the controls.
- Lowest measured text contrast for active controls: 5.55:1

**Light:** first light, sunrise, then day as the ride goes on.

**Shape:** window 26px, buttons fully round, tickets 3px, signs 4px. Spacing 8/16/24/42px.

## Exercise to object

| Exercise | Object |
|---|---|
| Recognise a character | Station sign, answered by ticket |
| Write a character | A finger on the fogged window |
| Build a word | Split-flap board |
| Read and type | A word lit in the dark of a tunnel, answered in letter boxes |
| Grammar and word order | Coupling carriages: words that don't agree won't latch |
| Listen (not drawn yet) | A station announcement |
| Read a passage (not drawn yet) | A poster on the platform |

## Controls

No browser or Windows default controls appear anywhere in the app.

| Control | Drawn as |
|---|---|
| Main button | Lit round push-button; its symbol moves on hover, and it sinks when pressed |
| Navigation | A stretch of line; a small train drives to the page or lesson step |
| Language menu | Line roundel that opens a dark line list |
| Slider (ride length) | Driver's lever that clicks into each minute |
| Switch | A train running between two stops, with On or Off in words |
| Tabs and search | Dark sliding tab; underlined field in the line colour |
| Memory strength | Three signal lamps, always with a word beside them |
| Text entry | Letter boxes; the wrong letter is the one marked red |
| Scrollbar, focus ring, text selection | Restyled to match |
