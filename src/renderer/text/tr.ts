// Every word of the interface in Turkish, in the same shape as en.ts, which says where each is shown.
import type { Texts } from './index.ts';

const MONTHS = ['TODO Jan', 'TODO Feb', 'TODO Mar', 'TODO Apr', 'TODO May', 'TODO Jun', 'TODO Jul', 'TODO Aug', 'TODO Sep', 'TODO Oct', 'TODO Nov', 'TODO Dec'];
const NUMBERS: Record<number, string> = { 5: 'TODO five', 6: 'TODO six', 7: 'TODO seven', 8: 'TODO eight', 9: 'TODO nine', 10: 'TODO ten' };
const skipsLeft = (left: number) => `TODO ${left} ${left === 1 ? 'TODO skip' : 'TODO skips'} left`;

export const tr: Texts = {
  // Used on several screens.
  common: {
    back: 'TODO Back',
    continue: 'TODO Continue',
    reading: (reading: string): string => `TODO Reading: “${reading}”.`,
  },

  // What went wrong, said in place of the app's own error.
  errors: {
    openFirst: 'TODO Open your PC first, then ride again.',
    noSkips: 'TODO No skips left until Monday.',
    noRide: 'TODO There is no ride to skip any more.',
    setupNotSaved: 'TODO That couldn’t be saved. Press Finish again in a moment.',
    otherwise: 'TODO That didn’t work. Try once more, and if it still doesn’t, restart the app. Ctrl+Alt+Del always works.',
    lockedSoKept: 'TODO Your PC has locked, so that stays as it was. Settings open again after your ride.',
    notSaved: 'TODO That couldn’t be saved, so it is as it was before. Try again in a moment.',
  },

  // The sidebar: the pages, the line menu, and what it holds during a ride and the welcome.
  shell: {
    pages: { today: 'TODO Today', map: 'TODO Line Map', words: 'TODO Words', settings: 'TODO Settings' },
    /** Read after “Settings” while the PC is locked. */
    openAfterRide: 'TODO , open after your ride',
    close: 'TODO Close',
    endRide: 'TODO End Ride',
    // Names of the sidebar, for screen readers.
    main: 'TODO Main',
    todaysRide: 'TODO Today’s ride',
    settingUp: 'TODO Setting up',
    /** The number of a ride, in the line menu and on the commuter pass. */
    ride: (n: number): string => `TODO Ride ${n}`,
    timeLeft: 'TODO Time left',
    muteSounds: 'TODO Mute sounds',
    // Under the clock of a ride. `time` is a clock time.
    waiting: 'TODO Waiting for you',
    pcOpens: (time: string): string => `TODO PC opens ${time}`,
    arrives: (time: string): string => `TODO Arrives ${time}`,
    arriving: 'TODO Arriving',
  },

  // The ride length lever and the switches.
  controls: {
    rideLength: 'TODO Ride length',
    minutes: (n: number): string => `TODO ${n} minutes`,
    on: 'TODO On',
    off: 'TODO Off',
  },

  // When a word comes back, on Today and Words.
  days: {
    today: 'TODO Today',
    tomorrow: 'TODO Tomorrow',
    /** Sunday first. */
    weekdays: ['TODO Sunday', 'TODO Monday', 'TODO Tuesday', 'TODO Wednesday', 'TODO Thursday', 'TODO Friday', 'TODO Saturday'],
    /** A date further off than a week. `month` counts from 0. */
    date: (day: number, month: number): string => `${day} ${MONTHS[month]}`,
  },

  today: {
    // The heading and the line under it.
    endOfLine: 'TODO You’ve reached the end of the line.',
    nextStop: (name: Node): (string | Node)[] => ['TODO Next stop: ', name],
    /** The PC is locked. Rides last 5 to 10 minutes. */
    due: (minutes: number): string => `TODO Your PC opens after a ${NUMBERS[minutes]}-minute ride.`,
    /** `extra` is true when there is something to practise, and so the second sentence belongs. */
    skipped: (extra: boolean): string => `TODO You skipped today.${extra ? ' TODO Extra rides don’t use up tomorrow’s.' : ''}`,
    tomorrow: (next: Node, extra: boolean): (string | Node)[] => ['TODO Tomorrow: ', next, `.${extra ? ' TODO Extra rides don’t use up tomorrow’s.' : ''}`],
    rideAhead: (ride: number): string => `TODO Ride ${ride}.`,
    rideAfter: (ride: number, last: Node): (string | Node)[] => [`TODO Ride ${ride}. You last stopped at `, last, '.'],
    // The same after a ride.
    onTime: 'TODO Right on time.',
    placeSavedEarly: 'TODO Your place is saved. Tomorrow picks up where you stopped.',
    arrived: 'TODO You’ve arrived.',
    rideOver: 'TODO Ride over.',
    placeSaved: 'TODO Your place is saved.',
    youAreHere: (name: Node): (string | Node)[] => ['TODO You’re here: ', name],
    /** Under `youAreHere`, when the PC is about to open. */
    tomorrowStop: (next: Node): (string | Node)[] => ['TODO Tomorrow: ', next, '.'],
    nextStopSentence: (next: Node): (string | Node)[] => ['TODO Next stop: ', next, '.'],
    lastStop: 'TODO That was the last stop on the line.',
    // Buttons.
    openPc: 'TODO Open My PC',
    depart: 'TODO Depart',
    rideAgain: 'TODO Ride Again',
    /** Beside “Open My PC”, counting down. */
    opensIn: (seconds: number): string => `TODO or it opens in ${seconds}`,
    notOpened: 'TODO Your PC didn’t open from here. It opens by itself in a few seconds. If it doesn’t, press Ctrl+Alt+Del.',
    // For screen readers: the picture, and the strip of stops under it.
    view: (lineName: string): string => `TODO The view from the ${lineName}`,
    stops: 'TODO Stops',
    // The weekly ticket.
    thisWeek: 'TODO This Week',
    pass: (lineName: string): string => `TODO Commuter pass, ${lineName}`,
    /** Monday first. */
    weekLabels: ['TODO Mon', 'TODO Tue', 'TODO Wed', 'TODO Thu', 'TODO Fri', 'TODO Sat', 'TODO Sun'],
    /** Read after each day of the week. */
    dayStates: { done: 'TODO ridden', skipped: 'TODO skipped', missed: 'TODO missed', today: 'TODO today', later: 'TODO to come' },
    skipsLeft: (left: number): string => (left ? skipsLeft(left) : 'TODO No skips until Monday'),
    skipToday: 'TODO Skip Today',
    skipQuestion: 'TODO Skip today’s ride?',
    /** `after` is how many skips are left once this one is used: 1 or none. */
    skipWarning: (after: number): string => `TODO It won’t be made up later. You’ll have ${after ? `${after} TODO skip` : 'TODO no skips'} left until Monday.`,
    keepRide: 'TODO Keep My Ride',
    // The words coming back, and after a ride the words it asked about.
    comingBack: 'TODO Coming Back Next',
    nothingYet: 'TODO Nothing yet. What you meet on a ride comes back here.',
    tickets: 'TODO Today’s Tickets',
    againTomorrow: 'TODO again tomorrow',
    emergency: 'TODO Emergency? Ctrl+Alt+Del always works, even mid-ride.',
  },

  // The Line Map.
  map: {
    // Read after a stop's name.
    passed: 'TODO , passed',
    here: 'TODO , you are here',
    coming: 'TODO , not built yet',
    // The sign under the map, which says what the picked stop teaches.
    notBuilt: 'TODO Not built yet',
    comingLater: (unit: string): string => `TODO ${unit}. This stop comes in a later version.`,
    didAbout: (summary: (string | Node)[]): (string | Node)[] => ['TODO Passed. ', ...summary],
    nextAbout: (summary: (string | Node)[]): (string | Node)[] => ['TODO You are here. ', ...summary],
    /** Under the heading. `more` is true when the course is to get more stops. */
    ready: (stops: number, more: boolean): string =>
      `TODO ${stops} ${stops === 1 ? 'TODO stop' : 'TODO stops'} ready${more ? ', TODO more to come' : ''}. Pick a stop to see what it teaches.`,
    unchecked: 'TODO This course hasn’t been checked by a fluent speaker yet.',
    stopsOnLine: 'TODO Stops on the line',
  },

  words: {
    title: 'TODO Words',
    intro: 'TODO Everything you’ve met on this line, and when it comes back.',
    none: 'TODO Your words will appear here after your first ride.',
    goToday: 'TODO Go to Today',
    columns: ['TODO Word', 'TODO Sounds like', 'TODO Means', 'TODO Memory', 'TODO Comes back'],
    /** The tabs, and the word beside the lamps: all, then weakest to strongest. */
    strengths: ['TODO All', 'TODO Fading', 'TODO Holding', 'TODO Strong'],
    memory: 'TODO Memory strength',
    find: 'TODO Find a word',
    found: (n: number): string => (n === 1 ? 'TODO 1 word' : `TODO ${n} words`),
    /** `strength` is a place in `strengths`; 0 is All. */
    noMatch: (asked: string, strength: number): string =>
      `TODO No words match “${asked}”${strength ? ` TODO under ${['TODO All', 'TODO Fading', 'TODO Holding', 'TODO Strong'][strength]}` : ''}.`,
    /** `strength` is 1 to 3. */
    noneNow: (strength: number): string => `TODO No words are ${['', 'TODO fading', 'TODO holding', 'TODO strong'][strength]} right now.`,
    clearSearch: 'TODO Clear Search',
    showAll: 'TODO Show All Words',
  },

  settings: {
    title: 'TODO Settings',
    closedWhileLocked: 'TODO These are closed while your PC is locked.',
    language: 'TODO The language of the app. Your progress stays as it is.',
    rideLength: 'TODO Ride length',
    rideLengthDoes: 'TODO The train always arrives on time, even mid-lesson.',
    startWithWindows: 'TODO Start with Windows',
    startWithWindowsDoes: 'TODO Starts ForceLanguage when you sign in to Windows, so that the daily lock comes by itself. Off, it comes only while the app is already running.',
    sounds: 'TODO Sounds',
    soundsDoes: 'TODO Chimes, punches and the rails.',
    skips: 'TODO Skips',
    skipsDoes: 'TODO Two full skips a week, back every Monday.',
    leftThisWeek: (n: number): string => `TODO ${n} left this week`,
    // Where each course came from.
    credits: 'TODO Sources and Licences',
    sources: 'TODO Sources',
    licence: 'TODO Licence',
    // Names of the opened texts, for screen readers. `course` is a course's name.
    sourcesOf: (course: string): string => `TODO Sources, ${course}`,
    licenceOf: (course: string): string => `TODO Licence, ${course}`,
    noSources: 'TODO This course pack came without a list of sources.',
    noLicence: 'TODO This course pack came without a licence text.',
  },

  // The first run.
  welcome: {
    /** The steps in the sidebar. */
    steps: { line: 'TODO Line', length: 'TODO Ride Length', check: 'TODO What You Know', rules: 'TODO Skips', start: 'TODO Start' },
    view: 'TODO The view from the train',
    // Choosing a course.
    lineTitle: 'TODO Choose Your Line',
    lineText: 'TODO Each language is its own line. You can change later, and each keeps its own progress.',
    lines: 'TODO Line',
    stopsReady: (n: number): string => `TODO ${n} ${n === 1 ? 'TODO stop' : 'TODO stops'} ready`,
    chosen: 'TODO Chosen',
    // Ride length.
    lengthTitle: 'TODO How Long Is a Ride?',
    lengthText: 'TODO Minutes of practice each day. The train always arrives on time, even mid-lesson.',
    // The check of what is already known.
    checkTitle: 'TODO Do you know some already?',
    checkText: (lineName: string): string => `TODO A short check finds your place on the ${lineName}. It stops at your first miss.`,
    checkNow: 'TODO Check What I Know',
    fromStart: 'TODO Start From the Beginning',
    dontKnow: 'TODO I Don’t Know This',
    checkStopped: 'TODO The check stopped',
    placeTitle: 'TODO Your Place Is Marked',
    /** `stop` is the name of the stop to start at. */
    placeKnown: (known: number, stop: string): string => `TODO You know ${known} ${known === 1 ? 'TODO stop' : 'TODO stops'} already. You’ll start at ${stop}.`,
    placeStart: 'TODO You’ll start at the beginning of the line.',
    // The rules.
    rulesTitle: 'TODO Skips and Emergencies',
    rulesText: 'TODO How a morning goes, in plain words.',
    morning: 'TODO Each morning',
    morningText: 'TODO Your PC stays on this screen until your ride is done.',
    twoSkips: 'TODO Two skips a week',
    twoSkipsText: 'TODO Back every Monday. A skipped day isn’t made up later.',
    exit: 'TODO The emergency exit',
    exitText: 'TODO Ctrl+Alt+Del always works, even mid-ride. Ending the app from Task Manager frees your PC. If you then restart the PC, it can lock again that day.',
    plainly: 'TODO This is a commitment tool, not security. Ctrl+Alt+Del always works.',
    // The last step.
    startTitle: 'TODO Before You Go',
    startText: 'TODO Your first morning ride is tomorrow. You can take one today whenever you like.',
    startWithWindows: 'TODO Start with Windows',
    startWithWindowsDoes: 'TODO Appears the first time you use your PC each day.',
    finish: 'TODO Finish',
  },

  // A ride: what every lesson has in common.
  lesson: {
    /** The names of the runs of steps, in the sidebar. */
    groups: { review: 'TODO Review', recognise: 'TODO Recognise', trace: 'TODO Write', build: 'TODO Build', read: 'TODO Read', meaning: 'TODO Meaning', order: 'TODO Word Order' },
    /** Over an item not seen before. */
    meet: (word: Node): (string | Node)[] => ['TODO Meet ', word, '.'],
    itMeans: (meaning: string): string => `TODO It means ${meaning}.`,
    rideStuck: 'TODO The ride didn’t go on.',
    answerStuck: 'TODO Your answer didn’t get through.',
    tryAgain: 'TODO Try Again',
    // Verdicts.
    /** Read by screen readers before a right answer, where the lamp says it to the eye. */
    correct: 'TODO Correct. ',
    backTomorrow: 'TODO It’s back tomorrow.',
    fullSpelling: (text: string): string => `TODO The full spelling is “${text}”.`,
    nearly: (text: string): string => `TODO Nearly: it’s written “${text}”.`,
    written: (text: string): string => `TODO It’s written “${text}”.`,
    order: (text: string): string => `TODO The order is “${text}”.`,
    /** What a station sign is called for screen readers. */
    sign: (text: string): string => `TODO A station sign reading ${text}`,
  },

  // The end of a ride, as the train pulls in.
  arrival: {
    timeToStop: 'TODO Time to stop.',
    placeSaved: 'TODO Your place is saved.',
    arrivingAt: (name: Node): (string | Node)[] => ['TODO Arriving at ', name, '.'],
    stopNext: 'TODO Your stop is next.',
    pullingIn: 'TODO Pulling in.',
  },

  // A sign, or a word, answered by picking a ticket.
  choice: {
    whichStation: 'TODO Which station is this?',
    pickSound: 'TODO Pick the ticket with the matching sound.',
    signSays: 'TODO What does this sign say?',
    pickMeaning: 'TODO Pick the ticket with the matching meaning.',
    /** Right, when the sound was asked for. */
    rightSound: (word: Node, reading: string): (string | Node)[] => ['TODO Correct. This is ', word, `, “${reading}”.`],
    rightMeaning: (word: Node, meaning: string): (string | Node)[] => ['TODO Correct. ', word, `TODO  is “${meaning}”.`],
    /** Wrong. `right` is the sound or the meaning that was asked for. */
    wrong: (word: Node, right: string): (string | Node)[] => ['TODO Not this stop. ', word, `TODO  is “${right}”.`],
    /** A meaning on its own, under a right answer. It arrives with a capital. */
    meaningAlone: (meaning: string): string => `${meaning}.`,
  },

  // Building a word on the split-flap board.
  build: {
    put: (meaning: string): string => `TODO Put “${meaning}” on the board.`,
    soundsLike: (reading: string): string => `TODO It sounds like “${reading}”.`,
    board: 'TODO Board',
    // A place on the board, for screen readers.
    space: (n: number, tile: string): string => `TODO Space ${n}, ${tile}`,
    emptySpace: (n: number): string => `TODO Space ${n}, empty`,
    /** The meaning arrives with a capital. */
    right: (word: Node, meaning: string): (string | Node)[] => [word, `. ${meaning}.`],
    wrong: (word: Node, meaning: string): (string | Node)[] => [`TODO Not quite. “${meaning}” is `, word, '.'],
    everyFlap: 'TODO Every flap is in its place.',
    youSet: (tiles: string): string => `TODO You set ${tiles}.`,
  },

  // Putting carriages (words) in order.
  order: {
    couple: (meaning: string): string => `TODO Couple “${meaning}”.`,
    inOrder: 'TODO Put the carriages in order.',
    train: 'TODO Train',
    carriage: (n: number, word: string): string => `TODO Carriage ${n}, ${word}. Uncouple`,
    right: (phrase: Node): (string | Node)[] => [phrase, 'TODO . Fully coupled.'],
    wrong: (phrase: Node): (string | Node)[] => ['TODO It won’t latch. It’s “', phrase, '”.'],
    everyLink: 'TODO Every link holds.',
  },

  // Typing, in the tunnel. `language` is the name of the course's language.
  read: {
    howWritten: (language: string): string => `TODO How is this written in ${language}?`,
    accents: 'TODO Accents are welcome. Press Check when you’re done.',
    howSounds: 'TODO How does this sound?',
    typeIt: 'TODO Type it in English letters.',
    // Names of the box typed in, for screen readers.
    writtenBox: (meaning: string, language: string): string => `TODO “${meaning}” in ${language}`,
    soundBox: (text: string): string => `TODO How ${text} sounds, in English letters`,
    /** Over the letter boxes when a sound is typed. */
    reading: 'TODO Reading',
    check: 'TODO Check',
    rightWritten: (word: Node, meaning: string): (string | Node)[] => ['“', word, `TODO ”. It means “${meaning}”.`],
    wrongWritten: (word: Node): (string | Node)[] => ['TODO Not quite. It’s “', word, '”.'],
    rightSound: (reading: string, meaning: string): string => `TODO “${reading}”. It means ${meaning}.`,
    wrongSound: (word: Node, reading: string, meaning: string): (string | Node)[] => ['TODO Not quite. ', word, `TODO  is “${reading}”, ${meaning}.`],
    youTyped: (typed: string): string => `TODO You typed “${typed}”.`,
  },

  // Writing a character with a finger on the fogged window.
  trace: {
    window: (reading: string, strokes: number): string => `TODO Fogged window for tracing ${reading}, ${strokes} ${strokes === 1 ? 'TODO stroke' : 'TODO strokes'}`,
    write: (character: Node): (string | Node)[] => ['TODO Write ', character, 'TODO  on the fogged window.'],
    watchFirst: (reading: string): string => `TODO It sounds like “${reading}”. Watch how it’s written first.`,
    stroke: (n: number, total: number): string => `TODO Stroke ${n} of ${total}. Start at the dot and drag.`,
    watch: 'TODO Watch how it’s written.',
    again: 'TODO Show Me Again',
    skip: 'TODO Skip Tracing',
    skipped: 'TODO Skipped. Nothing is marked against you.',
    backwards: 'TODO Right shape, other direction. Start at the dot.',
    longer: 'TODO A little longer. Keep dragging to the end of the stroke.',
    notQuite: 'TODO Not quite. Follow the faint stroke from the dot.',
    thatIs: (character: Node, reading: string): (string | Node)[] => ['TODO That’s ', character, `, “${reading}”.`],
    inOrder: (strokes: number): string => `TODO ${strokes} ${strokes === 1 ? 'TODO stroke' : 'TODO strokes'}, in the right order.`,
  },
};
