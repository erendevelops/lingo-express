// Every word of the interface in English, grouped by screen. tr.ts has the same keys, and each text there
// is written with nothing but its own entry here. A function is given what the sentence has to say: names,
// numbers and meanings, which come from the course in the language of the interface. Where it answers with
// a list, a `Node` in it is a word of the course on the page, and can be moved to where the language wants it.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NUMBERS: Record<number, string> = { 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten' };
const STRENGTHS = ['All', 'Fading', 'Holding', 'Strong'];
const skipsLeft = (left: number) => `${left} ${left === 1 ? 'skip' : 'skips'} left`;
const list = (names: Node[]): (string | Node)[] => names.flatMap((name, i) => (i ? [i === names.length - 1 ? ' and ' : ', ', name] : [name]));

export const en = {
  // Used on several screens.
  common: {
    back: 'Back',
    continue: 'Continue',
    reading: (reading: string): string => `Reading: “${reading}”.`,
  },

  // What went wrong, said in place of the app's own error.
  errors: {
    openFirst: 'Open your PC first, then ride again.',
    noSkips: 'No skips left until Monday.',
    noRide: 'There is no ride to skip any more.',
    setupNotSaved: 'That couldn’t be saved. Press Finish again in a moment.',
    otherwise: 'That didn’t work. Try once more, and if it still doesn’t, restart the app. Ctrl+Alt+Del always works.',
    lockedSoKept: 'Your PC has locked, so that stays as it was. Settings open again after your ride.',
    notSaved: 'That couldn’t be saved, so it is as it was before. Try again in a moment.',
  },

  // The sidebar: the pages, the line menu, and what it holds during a ride and the welcome.
  shell: {
    pages: { today: 'Today', map: 'Line Map', words: 'Words', settings: 'Settings' },
    /** Read after “Settings” while the PC is locked. */
    openAfterRide: ', open after your ride',
    close: 'Close',
    endRide: 'End Ride',
    // Names of the sidebar, for screen readers.
    main: 'Main',
    todaysRide: 'Today’s ride',
    settingUp: 'Setting up',
    /** The number of a ride, in the line menu and on the commuter pass. */
    ride: (n: number): string => `Ride ${n}`,
    timeLeft: 'Time left',
    muteSounds: 'Mute sounds',
    // Under the clock of a ride. `time` is a clock time.
    waiting: 'Waiting for you',
    pcOpens: (time: string): string => `PC opens ${time}`,
    arrives: (time: string): string => `Arrives ${time}`,
    arriving: 'Arriving',
  },

  // The ride length lever and the switches.
  controls: {
    rideLength: 'Ride length',
    minutes: (n: number): string => `${n} minutes`,
    on: 'On',
    off: 'Off',
  },

  // When a word comes back, on Today and Words.
  days: {
    today: 'Today',
    tomorrow: 'Tomorrow',
    /** Sunday first. */
    weekdays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    /** A date further off than a week. `month` counts from 0. */
    date: (day: number, month: number): string => `${day} ${MONTHS[month]}`,
  },

  today: {
    // The heading and the line under it.
    endOfLine: 'You’ve reached the end of the line.',
    nextStop: (name: Node): (string | Node)[] => ['Next stop: ', name],
    /** The PC is locked. Rides last 5 to 10 minutes. */
    due: (minutes: number): string => `Your PC opens after a ${NUMBERS[minutes]}-minute ride.`,
    /** `extra` is true when there is something to practise, and so the second sentence belongs. */
    skipped: (extra: boolean): string => `You skipped today.${extra ? ' Extra rides don’t use up tomorrow’s.' : ''}`,
    tomorrow: (next: Node, extra: boolean): (string | Node)[] => ['Tomorrow: ', next, `.${extra ? ' Extra rides don’t use up tomorrow’s.' : ''}`],
    rideAhead: (ride: number): string => `Ride ${ride}.`,
    rideAfter: (ride: number, last: Node): (string | Node)[] => [`Ride ${ride}. You last stopped at `, last, '.'],
    // The same after a ride: the day's own, or an extra one or one ended early.
    doneToday: 'Done for today.',
    rideOver: 'Ride over.',
    // What was done, by the names of the stops: those finished, and how far into the current one.
    finished: (names: Node[]): (string | Node)[] => ['finished ', ...list(names)],
    started: (name: Node): (string | Node)[] => ['started ', name],
    halfway: (name: Node): (string | Node)[] => ['got past halfway in ', name],
    nearly: (name: Node): (string | Node)[] => ['nearly finished ', name],
    /** One sentence of the four above. `many` is true when the first names more than one stop. */
    did: (parts: (string | Node)[][], many: boolean): (string | Node)[] =>
      ['You ', ...parts.flatMap((part, i) => (i ? [many ? ', and ' : ' and ', ...part] : part)), '.'],
    /** When no stop was finished or moved in. Phrases count as words. */
    practised: (signs: number, words: number): string => {
      const counts = [signs && `${signs} ${signs === 1 ? 'sign' : 'signs'}`, words && `${words} ${words === 1 ? 'word' : 'words'}`];
      return `You practised ${counts.filter(Boolean).join(' and ')}.`;
    },
    placeSaved: 'Your place is saved.',
    lastStop: 'That was the last stop on the line.',
    // Buttons.
    openPc: 'Open My PC',
    depart: 'Depart',
    rideAgain: 'Ride Again',
    /** Beside “Open My PC”, counting down. */
    opensIn: (seconds: number): string => `or it opens in ${seconds}`,
    notOpened: 'Your PC didn’t open from here. It opens by itself in a few seconds. If it doesn’t, press Ctrl+Alt+Del.',
    // For screen readers: the picture.
    view: (lineName: string): string => `The view from the ${lineName}`,
    // The weekly ticket.
    thisWeek: 'This Week',
    pass: (lineName: string): string => `Commuter pass, ${lineName}`,
    /** Monday first. */
    weekLabels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    /** Read after each day of the week. */
    dayStates: { done: 'ridden', skipped: 'skipped', missed: 'missed', today: 'today', later: 'to come' },
    skipsLeft: (left: number): string => (left ? skipsLeft(left) : 'No skips until Monday'),
    skipToday: 'Skip Today',
    skipQuestion: 'Skip today’s ride?',
    /** `after` is how many skips are left once this one is used: 1 or none. */
    skipWarning: (after: number): string => `It won’t be made up later. You’ll have ${after ? `${after} skip` : 'no skips'} left until Monday.`,
    keepRide: 'Keep My Ride',
    // The words coming back, and after a ride what it asked about. `extra` marks a ride after the day's own.
    comingBack: 'Coming Back Next',
    nothingYet: 'Nothing yet. What you meet on a ride comes back here.',
    whatYouDid: (extra: boolean): string => (extra ? 'What You Did on This Ride' : 'What You Did Today'),
    rightFirst: (n: number): string => `${n} right first time`,
    comeBack: (n: number): string => `${n} ${n === 1 ? 'comes' : 'come'} back tomorrow`,
    emergency: 'Emergency? Ctrl+Alt+Del always works, even mid-ride.',
  },

  // The line of stops, on Today and after a ride.
  line: {
    count: (done: number, stops: number): string => `${done} of ${stops} stops done`,
    // Under a stop.
    doneToday: 'done today',
    here: 'you’re here',
    // Read after each stop's name. `percent` is how much of the stop is done.
    done: 'done',
    hereState: (percent: number): string => `you’re here, ${percent}% done`,
    toCome: 'to come',
    /** What the list of stops is called for screen readers. */
    stops: 'Stops',
  },

  // The Line Map.
  map: {
    // Read after a stop's name.
    passed: ', passed',
    here: ', you are here',
    coming: ', not built yet',
    // The sign under the map, which says what the picked stop teaches.
    notBuilt: 'Not built yet',
    comingLater: (unit: string): string => `${unit}. This stop comes in a later version.`,
    didAbout: (summary: (string | Node)[]): (string | Node)[] => ['Passed. ', ...summary],
    nextAbout: (summary: (string | Node)[]): (string | Node)[] => ['You are here. ', ...summary],
    /** Under the heading. `more` is true when the course is to get more stops. */
    ready: (stops: number, more: boolean): string =>
      `${stops} ${stops === 1 ? 'stop' : 'stops'} ready${more ? ', more to come' : ''}. Pick a stop to see what it teaches.`,
    unchecked: 'This course hasn’t been checked by a fluent speaker yet.',
    stopsOnLine: 'Stops on the line',
  },

  words: {
    title: 'Words',
    intro: 'Everything you’ve met on this line, and when it comes back.',
    none: 'Your words will appear here after your first ride.',
    goToday: 'Go to Today',
    columns: ['Word', 'Sounds like', 'Means', 'Memory', 'Comes back'],
    /** The tabs, and the word beside the lamps: all, then weakest to strongest. */
    strengths: STRENGTHS,
    memory: 'Memory strength',
    find: 'Find a word',
    found: (n: number): string => (n === 1 ? '1 word' : `${n} words`),
    /** `strength` is a place in `strengths`; 0 is All. */
    noMatch: (asked: string, strength: number): string =>
      `No words match “${asked}”${strength ? ` under ${STRENGTHS[strength]}` : ''}.`,
    /** `strength` is 1 to 3. */
    noneNow: (strength: number): string => `No words are ${STRENGTHS[strength]?.toLowerCase()} right now.`,
    clearSearch: 'Clear Search',
    showAll: 'Show All Words',
  },

  settings: {
    title: 'Settings',
    closedWhileLocked: 'These are closed while your PC is locked.',
    language: 'The language of the app. Your progress stays as it is.',
    rideLength: 'Ride length',
    rideLengthDoes: 'The train always arrives on time, even mid-lesson.',
    startWithWindows: 'Start with Windows',
    startWithWindowsDoes: 'Starts ForceLanguage when you sign in to Windows, so that the daily lock comes by itself. Off, it comes only while the app is already running.',
    sounds: 'Sounds',
    soundsDoes: 'Chimes, punches and the rails.',
    skips: 'Skips',
    skipsDoes: 'Two full skips a week, back every Monday.',
    leftThisWeek: (n: number): string => `${n} left this week`,
    // Where each course came from.
    credits: 'Sources and Licences',
    sources: 'Sources',
    licence: 'Licence',
    // Names of the opened texts, for screen readers. `course` is a course's name.
    sourcesOf: (course: string): string => `Sources, ${course}`,
    licenceOf: (course: string): string => `Licence, ${course}`,
    noSources: 'This course pack came without a list of sources.',
    noLicence: 'This course pack came without a licence text.',
  },

  // The first run.
  welcome: {
    /** The steps in the sidebar. */
    steps: { line: 'Line', length: 'Ride Length', check: 'What You Know', rules: 'Skips', start: 'Start' },
    view: 'The view from the train',
    // Choosing a course.
    lineTitle: 'Choose Your Line',
    lineText: 'Each language is its own line. You can change later, and each keeps its own progress.',
    lines: 'Line',
    stopsReady: (n: number): string => `${n} ${n === 1 ? 'stop' : 'stops'} ready`,
    chosen: 'Chosen',
    // Ride length.
    lengthTitle: 'How Long Is a Ride?',
    lengthText: 'Minutes of practice each day. The train always arrives on time, even mid-lesson.',
    // The check of what is already known.
    checkTitle: 'Do you know some already?',
    checkText: (lineName: string): string => `A short check finds your place on the ${lineName}. It stops at your first miss.`,
    checkNow: 'Check What I Know',
    fromStart: 'Start From the Beginning',
    dontKnow: 'I Don’t Know This',
    checkStopped: 'The check stopped',
    placeTitle: 'Your Place Is Marked',
    /** `stop` is the name of the stop to start at. */
    placeKnown: (known: number, stop: string): string => `You know ${known} ${known === 1 ? 'stop' : 'stops'} already. You’ll start at ${stop}.`,
    placeStart: 'You’ll start at the beginning of the line.',
    // The rules.
    rulesTitle: 'Skips and Emergencies',
    rulesText: 'How a morning goes, in plain words.',
    morning: 'Each morning',
    morningText: 'Your PC stays on this screen until your ride is done.',
    twoSkips: 'Two skips a week',
    twoSkipsText: 'Back every Monday. A skipped day isn’t made up later.',
    exit: 'The emergency exit',
    exitText: 'Ctrl+Alt+Del always works, even mid-ride. Ending the app from Task Manager frees your PC. If you then restart the PC, it can lock again that day.',
    plainly: 'This is a commitment tool, not security. Ctrl+Alt+Del always works.',
    // The last step.
    startTitle: 'Before You Go',
    startText: 'Your first morning ride is tomorrow. You can take one today whenever you like.',
    startWithWindows: 'Start with Windows',
    startWithWindowsDoes: 'Appears the first time you use your PC each day.',
    finish: 'Finish',
  },

  // A ride: what every lesson has in common.
  lesson: {
    /** The names of the runs of steps, in the sidebar. */
    groups: { review: 'Review', recognise: 'Recognise', trace: 'Write', build: 'Build', read: 'Read', meaning: 'Meaning', order: 'Word Order' },
    /** Under the sign of an item not seen before, by its kind. */
    newItem: { character: 'New sign', word: 'New word', phrase: 'New phrase' },
    sayAloud: 'Say it aloud, then go on. You’ll be asked in a moment.',
    gotIt: 'Got It',
    rideStuck: 'The ride didn’t go on.',
    answerStuck: 'Your answer didn’t get through.',
    tryAgain: 'Try Again',
    // Verdicts.
    /** Read by screen readers before a right answer, where the lamp says it to the eye. */
    correct: 'Correct. ',
    backTomorrow: 'It’s back tomorrow.',
    fullSpelling: (text: string): string => `The full spelling is “${text}”.`,
    nearly: (text: string): string => `Nearly: it’s written “${text}”.`,
    written: (text: string): string => `It’s written “${text}”.`,
    order: (text: string): string => `The order is “${text}”.`,
    /** What a station sign is called for screen readers. */
    sign: (text: string): string => `A station sign reading ${text}`,
  },

  // The end of a ride, as the train pulls in.
  arrival: {
    timeToStop: 'Time to stop.',
    placeSaved: 'Your place is saved.',
    arrivingAt: (name: Node): (string | Node)[] => ['Arriving at ', name, '.'],
    stopNext: 'Your stop is next.',
    pullingIn: 'Pulling in.',
  },

  // A sign, or a word, answered by picking a ticket.
  choice: {
    whichStation: 'Which station is this?',
    pickSound: 'Pick the ticket with the matching sound.',
    signSays: 'What does this sign say?',
    pickMeaning: 'Pick the ticket with the matching meaning.',
    /** Right, when the sound was asked for. */
    rightSound: (word: Node, reading: string): (string | Node)[] => ['Correct. This is ', word, `, “${reading}”.`],
    rightMeaning: (word: Node, meaning: string): (string | Node)[] => ['Correct. ', word, ` is “${meaning}”.`],
    /** Wrong. `right` is the sound or the meaning that was asked for. */
    wrong: (word: Node, right: string): (string | Node)[] => ['Not this stop. ', word, ` is “${right}”.`],
    /** A meaning on its own, under a right answer. It arrives with a capital. */
    meaningAlone: (meaning: string): string => `${meaning}.`,
  },

  // Building a word on the split-flap board.
  build: {
    put: (meaning: string): string => `Put “${meaning}” on the board.`,
    soundsLike: (reading: string): string => `It sounds like “${reading}”.`,
    board: 'Board',
    // A place on the board, for screen readers.
    space: (n: number, tile: string): string => `Space ${n}, ${tile}`,
    emptySpace: (n: number): string => `Space ${n}, empty`,
    /** The meaning arrives with a capital. */
    right: (word: Node, meaning: string): (string | Node)[] => [word, `. ${meaning}.`],
    wrong: (word: Node, meaning: string): (string | Node)[] => [`Not quite. “${meaning}” is `, word, '.'],
    everyFlap: 'Every flap is in its place.',
    youSet: (tiles: string): string => `You set ${tiles}.`,
  },

  // Putting carriages (words) in order.
  order: {
    couple: (meaning: string): string => `Couple “${meaning}”.`,
    inOrder: 'Put the carriages in order.',
    train: 'Train',
    carriage: (n: number, word: string): string => `Carriage ${n}, ${word}. Uncouple`,
    right: (phrase: Node): (string | Node)[] => [phrase, '. Fully coupled.'],
    wrong: (phrase: Node): (string | Node)[] => ['It won’t latch. It’s “', phrase, '”.'],
    everyLink: 'Every link holds.',
  },

  // Typing, in the tunnel. `language` is the name of the course's language.
  read: {
    howWritten: (language: string): string => `How is this written in ${language}?`,
    accents: 'Accents are welcome. Press Check when you’re done.',
    howSounds: 'How does this sound?',
    typeIt: 'Type it in English letters.',
    // Names of the box typed in, for screen readers.
    writtenBox: (meaning: string, language: string): string => `“${meaning}” in ${language}`,
    soundBox: (text: string): string => `How ${text} sounds, in English letters`,
    /** Over the letter boxes when a sound is typed. */
    reading: 'Reading',
    check: 'Check',
    rightWritten: (word: Node, meaning: string): (string | Node)[] => ['“', word, `”. It means “${meaning}”.`],
    wrongWritten: (word: Node): (string | Node)[] => ['Not quite. It’s “', word, '”.'],
    rightSound: (reading: string, meaning: string): string => `“${reading}”. It means ${meaning}.`,
    wrongSound: (word: Node, reading: string, meaning: string): (string | Node)[] => ['Not quite. ', word, ` is “${reading}”, ${meaning}.`],
    youTyped: (typed: string): string => `You typed “${typed}”.`,
  },

  // Writing a character with a finger on the fogged window.
  trace: {
    window: (reading: string, strokes: number): string => `Fogged window for tracing ${reading}, ${strokes} ${strokes === 1 ? 'stroke' : 'strokes'}`,
    write: (character: Node): (string | Node)[] => ['Write ', character, ' on the fogged window.'],
    watchFirst: (reading: string): string => `It sounds like “${reading}”. Watch how it’s written first.`,
    stroke: (n: number, total: number): string => `Stroke ${n} of ${total}. Start at the dot and drag.`,
    watch: 'Watch how it’s written.',
    again: 'Show Me Again',
    skip: 'Skip Tracing',
    skipped: 'Skipped. Nothing is marked against you.',
    backwards: 'Right shape, other direction. Start at the dot.',
    longer: 'A little longer. Keep dragging to the end of the stroke.',
    notQuite: 'Not quite. Follow the faint stroke from the dot.',
    thatIs: (character: Node, reading: string): (string | Node)[] => ['That’s ', character, `, “${reading}”.`],
    inOrder: (strokes: number): string => `${strokes} ${strokes === 1 ? 'stroke' : 'strokes'}, in the right order.`,
  },
};
