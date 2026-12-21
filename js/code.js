// Roversa Code Quest: a mode for programming with counts, loops, waits, sounds,
// pictures, tunes and sensors, in four levels (issues #138 and #142).
// This is a web-only prototype: Roversa drives on the screen, sounds play
// through the device's speaker, pictures show on an on-screen copy of the
// robot's 5x5 lights, and on-screen buttons stand in for the clap and shadow
// sensors (the microphone can listen for claps too). The map grows as Roversa
// drives past its edges, unless it has walls; Roversa bumps into walls and
// obstacles.
(function () {
  'use strict';

  const SP = globalThis.RoversaSprites;
  const AUDIO = globalThis.RoversaAudio;
  const I18N = globalThis.RoversaI18n;
  const G = globalThis.RoversaGame;
  const E = globalThis.RoversaEngine;
  const ROBOT = globalThis.RoversaRobot;
  const tr = I18N.tr;
  const $ = (sel) => document.querySelector(sel);
  const screen = $('#screen-code');
  if (!screen || !G) return;

  // ---------- Limits (the same as on the robot) ----------
  const MAX_MOVES = 100; // moves in one run
  const MAX_PIECES = 64; // puzzle pieces in a program (the robot's 64 slots)
  const ALMOST = 10; // "Almost full" shows with this many moves left
  const MOVE_MS = 380;
  const TURN_MS = 300;
  const PAUSE_MS = 160;

  // ---------- The puzzle pieces ----------

  const LEVELS = [1, 2, 3, 4];
  const LEVEL_PIECES = {
    1: ['F', 'B', 'L', 'R', 'BEEP'],
    2: ['LOOP', 'END', 'WAIT', 'SOUND', 'LOOK'],
    3: ['CLAP', 'SHADOW', 'MUSIC', 'DRAW'],
    4: ['BUMP', 'IF', 'STOP'],
  };
  // Beep is one of the sounds once Play a sound comes in (Level 2).
  const piecesFor = (lv) => [].concat(...LEVELS.filter((n) => n <= lv).map((n) => LEVEL_PIECES[n]))
    .filter((t) => !(t === 'BEEP' && lv >= 2));
  const levelOf = (t) => Number(Object.keys(LEVEL_PIECES).find((n) => LEVEL_PIECES[n].includes(t)));
  const MOVES = ['F', 'B', 'L', 'R'];
  // Pieces that count up when tapped again.
  const COUNT_UP = ['F', 'B', 'L', 'R', 'BEEP', 'SOUND', 'WAIT'];
  // Pieces that can go in the bump rule: one simple action each.
  const SIMPLE = ['F', 'B', 'L', 'R', 'BEEP', 'SOUND', 'LOOK', 'DRAW', 'MUSIC', 'WAIT', 'STOP'];
  // Pieces that can go in an If's branches (#148): the simple ones and the
  // sensor waits. No loops and no If inside an If.
  const BRANCH = SIMPLE.concat(['CLAP', 'SHADOW']);

  // ---------- A real Roversa (Bluetooth, js/robot.js) ----------
  // A connected robot runs the algorithm and the screen follows it. Which
  // pieces it can run comes from the capabilities in its HELLO reply
  // (roversa-firmware #43): "steps" covers Levels 1 and 2; the rest need a
  // capability of their own. A robot without "steps" (firmware 3.2) can
  // only drive moves.
  const linked = () => Boolean(ROBOT && ROBOT.connected && ROBOT.info);
  const NEEDS = { MUSIC: 'tune', CLAP: 'clap', SHADOW: 'shadow', IF: 'choice', BUMP: 'bumprule' };
  function robotCan(p) {
    if (!p || !linked()) return true;
    const caps = ROBOT.info.caps;
    if (!caps.includes('steps')) return MOVES.includes(p.t);
    if (NEEDS[p.t] && !caps.includes(NEEDS[p.t])) return false;
    if (p.t === 'IF') {
      if (!caps.includes(p.sensor === 'SHADOW' ? 'shadow' : 'clap')) return false;
      const all = (p.then || []).concat(p.else || []);
      if (!all.every(robotCan)) return false;
      // Firmware before If / Else ("ifelse") runs one simple piece per branch.
      return caps.includes('ifelse') || ((p.then || []).length <= 1 && (p.else || []).length <= 1 && all.every((q) => SIMPLE.includes(q.t)));
    }
    return true;
  }

  const TEAL = ['#1f9d8a', '#0b5449'];
  const PINK = ['#e0457b', '#8a1f45'];
  const SKY = ['#2c9be0', '#145a87'];
  const GRAY = ['#a19f9f', '#575555'];
  const COLORS = Object.assign({}, G.PIECE_COLORS, {
    BEEP: PINK, SOUND: PINK, MUSIC: PINK,
    LOOK: SKY, DRAW: SKY,
    LOOP: GRAY, END: GRAY,
    WAIT: TEAL, CLAP: TEAL, SHADOW: TEAL, BUMP: TEAL, IF: TEAL,
    STOP: ['#d43a32', '#7e1d18'],
  });

  // Each piece's setting that shows as a number in its dot, and its slider:
  // the values it can take and the one it starts with.
  const NINE = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const SETTINGS = {
    F: { key: 'n', values: NINE, start: 1 },
    B: { key: 'n', values: NINE, start: 1 },
    L: { key: 'n', values: NINE, start: 1 },
    R: { key: 'n', values: NINE, start: 1 },
    BEEP: { key: 'n', values: NINE, start: 1 },
    SOUND: { key: 'n', values: NINE, start: 1 },
    LOOP: { key: 'n', values: [2, 3, 4, 5, 6, 7, 8, 9], start: 2 },
    WAIT: { key: 'n', values: NINE, start: 1 },
    // Sensors give up after this many seconds (at most 30, as on the robot).
    CLAP: { key: 'limit', values: [5, 10, 15, 20, 25, 30], start: 20 },
    SHADOW: { key: 'limit', values: [5, 10, 15, 20, 25, 30], start: 20 },
    // A yes/no choice listens this many seconds.
    IF: { key: 'limit', values: [5, 10, 15, 20, 25, 30], start: 20 },
  };

  // The robot's 5x5 pictures. '#' is a light that is on. Some come in pairs
  // that make an animation in a loop, like the two hearts for a heartbeat.
  const PICTURES = {
    blank: ['.....', '.....', '.....', '.....', '.....'],
    heart: ['.#.#.', '#####', '#####', '.###.', '..#..'],
    heartSmall: ['.....', '.#.#.', '.###.', '..#..', '.....'],
    smile: ['.....', '.#.#.', '.....', '#...#', '.###.'],
    wink: ['.....', '##.#.', '.....', '#...#', '.###.'],
    wow: ['.#.#.', '.....', '.###.', '#...#', '.###.'],
    star: ['..#..', '.###.', '#####', '.###.', '.#.#.'],
    sparkle: ['.....', '..#..', '.###.', '..#..', '.....'],
    up: ['..#..', '.###.', '#.#.#', '..#..', '..#..'],
    right: ['..#..', '...#.', '#####', '...#.', '..#..'],
    down: ['..#..', '..#..', '#.#.#', '.###.', '..#..'],
    left: ['..#..', '.#...', '#####', '.#...', '..#..'],
    checkA: ['#.#.#', '.#.#.', '#.#.#', '.#.#.', '#.#.#'],
    checkB: ['.#.#.', '#.#.#', '.#.#.', '#.#.#', '.#.#.'],
    walkA: ['..#..', '.###.', '..#..', '.#.#.', '#...#'],
    walkB: ['..#..', '.###.', '..#..', '..#..', '.##..'],
    duck: ['.##..', '###..', '.####', '.###.', '.....'],
    flower: ['.#.#.', '#####', '.###.', '..#..', '.##..'],
    house: ['..#..', '.###.', '#####', '.#.#.', '.###.'],
    ghost: ['.###.', '#.#.#', '#####', '#####', '#.#.#'],
    note: ['..##.', '..#.#', '..#..', '###..', '###..'],
  };
  const PICTURE_IDS = Object.keys(PICTURES);
  const BLANK = ['.....', '.....', '.....', '.....', '.....'];
  // Sensor animations, three frames each, as on the robot (issue #138).
  const SUN = ['#.#.#', '.###.', '#####', '.###.', '#.#.#'];
  const FRAMES = {
    CLAP: [Array(5).fill('#...#'), Array(5).fill('.#.#.'), Array(5).fill('..#..')],
    SHADOW: [SUN, SUN.map((row, y) => [...row].map((c, x) => (x + y <= 2 ? '.' : c)).join('')), ['.....', '.....', '.....', '.....', '....#']],
    BUMP: [['....#', '....#', '##..#', '##..#', '....#'], ['....#', '....#', '.##.#', '.##.#', '....#'], ['....#', '....#', '..###', '..###', '....#']],
  };

  // Sounds: the micro:bit V2's built-in sounds (giggle, happy, hello,
  // mysterious, sad, slide, soaring, spring, twinkle, yawn) plus a beep, so
  // what plays here can play on the robot too. js/microbit-sounds.js makes the
  // built-in ones the way the micro:bit does; the beep is the robot's plain
  // 880 Hz beep. Emoji stand in for 8-bit icons for now.
  const NOTE = [523, 587, 659, 698, 784, 880, 988, 1047]; // C D E F G A B C
  const SOUNDS = {
    beep: { icon: '\u{1F514}', notes: [[880, 0.3]], type: 'square', vol: 0.09 },
    giggle: { icon: '\u{1F606}' },
    happy: { icon: '\u{1F60A}' },
    hello: { icon: '\u{1F44B}' },
    mysterious: { icon: '\u{1F52E}' },
    sad: { icon: '\u{1F622}' },
    slide: { icon: '\u{1F3A2}' },
    soaring: { icon: '\u{1F680}' },
    spring: { icon: '\u{1F998}' },
    twinkle: { icon: '\u2728' },
    yawn: { icon: '\u{1F971}' },
  };
  const MB_VOL = 0.2; // loudness of the built-in sounds next to the beep
  // Sounds of the first prototype, before they matched the micro:bit.
  const OLD_SOUNDS = { party: 'happy', siren: 'soaring', dog: 'giggle', sleep: 'yawn', curious: 'mysterious' };
  const SOUND_IDS = Object.keys(SOUNDS);
  const BELLS = ['#e8473f', '#f28b2c', '#f5c92e', '#5dbb4a', '#2fb4c6', '#466fc4', '#8e5ac8', '#e0457b'];
  const HMM = [[262, 0.16], [330, 0.28]]; // the curious "hmm" for bugs

  function playNotes(notes, type, vol) {
    AUDIO.play(notes, type || 'square', vol || 0.08);
    return notes.reduce((t, n) => t + n[1], 0) * 1000;
  }
  const sfx = AUDIO.sfx;

  // Plays one of SOUNDS once; gives its length in ms. A new sound cuts off
  // one still playing (stopSound does too).
  let soundOff = () => {};
  function stopSound() { soundOff(); soundOff = () => {}; }
  function playOne(id) {
    const s = SOUNDS[id] || SOUNDS.happy;
    stopSound();
    if (s.notes) return playNotes(s.notes, s.type, s.vol);
    const r = globalThis.MicrobitSounds && globalThis.MicrobitSounds.render(SOUNDS[id] ? id : 'happy');
    if (!r) return 0;
    soundOff = AUDIO.playSamples(r.samples, r.rate, MB_VOL);
    return (r.samples.length / r.rate) * 1000;
  }

  // Pictures on the pieces.
  const spk = '<polygon points="29,18 35,18 44,9 44,39 35,30 29,30"/>';
  const wave = (x, h) => '<path d="M' + x + ',' + (24 - h) + ' Q' + (x + h * 0.6) + ',24 ' + x + ',' + (24 + h) + '" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"/>';
  const grid = (p) => p.map((r, y) => [...r].map((c, x) => '<rect x="' + (31 + x * 6) + '" y="' + (8 + y * 6) + '" width="4.8" height="4.8" rx="1"' + (c === '#' ? '' : ' opacity="0.3"') + '/>').join('')).join('');
  const ICONS = {
    // A stop sign: an octagon with a bar, like the robot's red Stop button.
    STOP: '<polygon points="37,5 53,5 64,16 64,32 53,43 37,43 26,32 26,16"/><rect x="33" y="21" width="24" height="6" rx="1.5" fill="#d43a32" stroke="none"/>',
    BEEP: spk + wave(50, 6),
    SOUND: spk + wave(50, 6) + wave(56, 11),
    MUSIC: '<ellipse cx="35" cy="37" rx="6" ry="4.6"/><ellipse cx="55" cy="33" rx="6" ry="4.6"/><rect x="39" y="11" width="3.4" height="26"/><rect x="59" y="7" width="3.4" height="26"/><polygon points="39,11 62.4,6 62.4,12 39,17"/>',
    LOOP: '<path d="M55.4,18 A12,12 0 1 1 45,12" fill="none" stroke="currentColor" stroke-width="7"/><polygon points="55,12 43,3 43,21"/>',
    END: '<path d="M57,8 V27 H40" fill="none" stroke="currentColor" stroke-width="7"/><polygon points="26,27 40,15 40,39"/>',
    WAIT: '<circle cx="45" cy="23" r="14" fill="none" stroke="currentColor" stroke-width="4.5"/><path d="M45,23 V14 M45,23 H52" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>',
    IF: '<path d="M45,46 V27 L33,13 M45,27 L57,13" fill="none" stroke="currentColor" stroke-width="5.5" stroke-linejoin="round"/><polygon points="27,7 38,9 31,18"/><polygon points="63,7 52,9 59,18"/>',
    CLAP: '<path d="M44.2,3 C41,3 39.5,6 39,10 L37.5,22 C35.5,24.5 33.5,28 32.5,32 L30.5,40.5 L44.2,40.5 Z"/><path d="M45.8,3 C49,3 50.5,6 51,10 L52.5,22 C54.5,24.5 56.5,28 57.5,32 L59.5,40.5 L45.8,40.5 Z"/><g stroke="currentColor" stroke-width="3" stroke-linecap="round"><line x1="31" y1="9" x2="26" y2="6"/><line x1="30" y1="17" x2="25" y2="17"/><line x1="59" y1="9" x2="64" y2="6"/><line x1="60" y1="17" x2="65" y2="17"/></g>',
    SHADOW: '<defs><clipPath id="HALFID"><polygon points="70,0 70,50 20,50"/></clipPath></defs><g clip-path="url(#HALFID)"><g stroke="currentColor" stroke-width="3.6" stroke-linecap="round"><line x1="57.0" y1="22.0" x2="63.0" y2="22.0"/><line x1="53.5" y1="30.5" x2="57.7" y2="34.7"/><line x1="45.0" y1="34.0" x2="45.0" y2="40.0"/><line x1="36.5" y1="30.5" x2="32.3" y2="34.7"/><line x1="33.0" y1="22.0" x2="27.0" y2="22.0"/><line x1="36.5" y1="13.5" x2="32.3" y2="9.3"/><line x1="45.0" y1="10.0" x2="45.0" y2="4.0"/><line x1="53.5" y1="13.5" x2="57.7" y2="9.3"/></g><circle cx="45" cy="22" r="8.5"/></g><line x1="64" y1="3" x2="26" y2="41" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>',
    BUMP: '<rect x="28" y="15" width="18" height="18" rx="2.5"/><rect x="50" y="5" width="5" height="38" rx="2"/><g stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><line x1="44" y1="11" x2="40" y2="4"/><line x1="44" y1="37" x2="40" y2="44"/><line x1="36" y1="10" x2="33" y2="6"/><line x1="36" y1="38" x2="33" y2="42"/></g>',
  };

  let uid = 0;
  // A puzzle piece picture. p is a piece, like { t: 'F', n: 3 }. In the tray
  // (tray: true) moves and sounds show no number.
  function pieceSvg(p, tray) {
    const t = p.t;
    const id = 'cp' + (++uid);
    const [color, dark] = COLORS[t];
    let icon;
    if (t === 'LOOK') icon = grid(PICTURES[p.pic] || PICTURES.heart);
    else if (t === 'DRAW') icon = grid(p.draw || BLANK);
    else icon = ICONS[t] || G.iconMarkup(t, id);
    icon = icon.split('HALFID').join(id + 'h');
    // A number in the dot under the picture, like a count written on a paper piece.
    const set = SETTINGS[t];
    let num = set ? p[set.key] : null;
    if (num != null && tray && (MOVES.includes(t) || t === 'BEEP' || t === 'SOUND')) num = null;
    if (num != null) icon = icon.replace(G.DOT, '');
    let badge = '';
    if (num != null) {
      // Counts sit in a circle, times (seconds) in a square.
      const timer = set.key === 'limit' || t === 'WAIT';
      const wide = num > 9 ? 2.4 : 0;
      badge = (timer
        ? '<rect x="' + (36.6 - wide) + '" y="44.9" width="' + (16.8 + 2 * wide) + '" height="16.8" rx="2.5" fill="' + G.ICON_COLOR + '" stroke="' + dark + '" stroke-width="1.6"/>'
        : '<circle cx="45" cy="53.3" r="8.6" fill="' + G.ICON_COLOR + '" stroke="' + dark + '" stroke-width="1.6"/>') +
        '<text x="45" y="' + (num > 9 ? 57.4 : 58) + '" text-anchor="middle" font-family="Open Sans, sans-serif" font-weight="800" font-size="' + (num > 9 ? 10.5 : 13.5) + '" fill="' + dark + '" stroke="none">' + num + '</text>';
    }
    // A yes/no choice shows the sensor it listens to, small, in the corner.
    let corner = '';
    if (t === 'IF') {
      corner = '<g fill="' + G.ICON_COLOR + '" stroke="' + dark + '" stroke-width="3" paint-order="stroke" transform="translate(52,34) scale(0.36)">' +
        ICONS[p.sensor === 'SHADOW' ? 'SHADOW' : 'CLAP'].split('HALFID').join(id + 'c') + '</g>';
    }
    if (t === 'SOUND') {
      corner = '<text x="63" y="60" font-size="14" text-anchor="middle">' + (SOUNDS[p.snd] || SOUNDS.happy).icon + '</text>';
    }
    return '<svg viewBox="0 0 77 64" aria-hidden="true">' +
      '<path d="' + G.PIECE_SHAPE + '" fill="' + color + '" stroke="' + dark + '" stroke-width="2.5" stroke-linejoin="round"/>' +
      '<path d="M20,3.5 H70" stroke="rgba(255,255,255,0.35)" stroke-width="2.5" stroke-linecap="round"/>' +
      '<g style="color:rgba(0,0,0,0.3)" fill="currentColor" transform="translate(-5,2)">' + icon.replace(/id="[^"]*"/g, '') + '</g>' +
      '<g style="color:' + G.ICON_COLOR + '" fill="currentColor" stroke="' + dark + '" stroke-width="1.4" paint-order="stroke" transform="translate(-5,0)">' + icon + badge + '</g>' +
      corner + '</svg>';
  }

  // A fresh piece with its settings.
  function newPiece(t) {
    const p = { t };
    if (SETTINGS[t]) p[SETTINGS[t].key] = SETTINGS[t].start;
    if (t === 'SOUND') p.snd = 'happy';
    if (t === 'LOOK') p.pic = 'heart';
    if (t === 'DRAW') p.draw = BLANK.slice();
    if (t === 'MUSIC') p.notes = [0, 2, 4, 7];
    // An If's branches: lists of pieces, filled in like the bump rule.
    if (t === 'IF') { p.sensor = 'CLAP'; p.then = []; p.else = []; }
    return p;
  }

  // Spoken name, like "Forward, 3 times".
  function pieceName(p) {
    const name = tr('code.p.' + p.t);
    if (MOVES.includes(p.t) || p.t === 'LOOP' || p.t === 'BEEP') return p.n > 1 || p.t === 'LOOP' ? tr('code.times', { name, n: p.n }) : name;
    if (p.t === 'WAIT') return tr('code.secs', { name, n: p.n });
    if (p.t === 'SOUND') return (p.n > 1 ? tr('code.times', { name, n: p.n }) : name) + ': ' + tr('code.snd.' + p.snd);
    if (p.t === 'LOOK') return name + ': ' + tr('code.pic.' + p.pic);
    if (p.t === 'CLAP' || p.t === 'SHADOW') return name + ', ' + tr('code.upTo', { n: p.limit || 20 });
    if (p.t === 'IF') return tr('code.ifSays', { sensor: tr(p.sensor === 'SHADOW' ? 'code.ifShadow' : 'code.ifClap'), a: (p.then || []).length, b: (p.else || []).length });
    return name;
  }

  // ---------- Saved state ----------
  // What is saved carries a version number, so a later version of the game
  // can upgrade older saves (and, one day, saved and shared programs).

  const KEY = 'roversa-code'; // the mode's old name; kept so saves carry over
  const VERSION = 2;
  const MAP_SIZES = { small: [5, 5], medium: [7, 5], large: [9, 7], xl: [11, 9], xxl: [13, 11], huge: [15, 13] };
  const newMap = () => ({ size: 'medium', walls: false, ground: 'grass', obstacles: {} });
  const state = {
    v: VERSION,
    level: 1,
    view: true,
    programs: { 1: [], 2: [], 3: [], 4: [] },
    bump: null, // Level 4: the "When Roversa bumps" rule, a list of pieces, or null
    map: newMap(),
    brush: 'rock', // the obstacle a tap on the map puts down (one of the ground's)
  };
  // Upgrades a save from an older version of Code Quest (Roversa Code).
  function upgrade(saved) {
    if (!saved || typeof saved !== 'object') return null;
    if (!saved.v) {
      // Version 1 (PR #141): three levels and a list of rocks.
      const map = newMap();
      (saved.blocks || []).forEach((k) => { map.obstacles[k] = 'rock'; });
      saved = Object.assign({}, saved, { v: 2, map });
      delete saved.blocks;
      saved.programs = Object.assign({ 4: [] }, saved.programs);
    }
    return saved.v === VERSION ? saved : null;
  }
  try {
    const saved = upgrade(JSON.parse(localStorage.getItem(KEY) || 'null'));
    if (saved) Object.assign(state, saved);
  } catch (e) { /* storage blocked or unreadable */ }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage blocked */ }
  }
  const prog = () => state.programs[state.level];
  let target = 'main'; // the row new pieces go into: 'main', 'bump', 'then' or 'else'
  // The If whose branches are open under the algorithm (#148), or null.
  let openIf = null;
  const ifOpen = () => Boolean(openIf) && state.level >= 4 && prog().includes(openIf);
  const rowList = (row) => (row === 'bump' ? state.bump : row === 'then' ? openIf.then : row === 'else' ? openIf.else : prog());
  const isBranch = (row) => row === 'then' || row === 'else';
  const bumpOn = () => state.level >= 4 && Boolean(state.bump);

  // ---------- Program checks ----------

  // The loop that starts with the Loop at i: end is its Loop end (or -1 when
  // it has none) and stop is where its pieces stop (the end of the program,
  // or the next Loop, when there is no Loop end).
  function loopEnd(list, i) {
    for (let j = i + 1; j < list.length; j++) {
      if (list[j].t === 'END') return { end: j, stop: j };
      if (list[j].t === 'LOOP') return { end: -1, stop: j };
    }
    return { end: -1, stop: list.length };
  }
  // Is position i inside a loop (after a Loop and before its Loop end)?
  function insideLoop(list, i) {
    for (let j = i - 1; j >= 0; j--) {
      if (list[j].t === 'END') return false;
      if (list[j].t === 'LOOP') return true;
    }
    return false;
  }
  function movesOf(p) {
    if (!p) return 0;
    if (MOVES.includes(p.t)) return p.n || 1;
    if (p.t === 'IF') return Math.max(movesIn(p.then), movesIn(p.else));
    return 0;
  }
  const movesIn = (list) => (list || []).reduce((n, q) => n + movesOf(q), 0);
  // Every piece of the level's algorithm, its Ifs' branches and the bump
  // rule: what counts toward the robot's 64 slots.
  function pieceCount() {
    const inIfs = prog().reduce((n, p) => n + (p.t === 'IF' ? (p.then || []).length + (p.else || []).length : 0), 0);
    return prog().length + inIfs + (state.bump ? state.bump.length : 0);
  }
  // The most moves a program can make (an If counts its longer branch).
  function moveTotal(list) {
    let total = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.t === 'LOOP') {
        const { end, stop } = loopEnd(list, i);
        let body = 0;
        for (let j = i + 1; j < stop; j++) body += movesOf(list[j]);
        total += body * p.n;
        i = end >= 0 ? end : stop - 1;
      } else total += movesOf(p);
    }
    return total;
  }

  // ---------- The map ----------
  // The Build anything look: a grid, the start pad, and the route Roversa
  // drove as a dashed line with a dot where each piece ended. Without walls
  // the map grows as Roversa drives past its edges: the view zooms out to
  // keep the whole route in sight. With walls, Roversa bumps into the edges.

  // Grounds and obstacles come from the game's own maps: the Build anything
  // grass and the three Adventures worlds, each with its own obstacles.
  const GROUNDS = {
    grass: { line: 'rgba(0, 0, 0, 0.16)', route: 'rgba(255, 255, 255, 0.85)', obstacles: ['rock', 'tree', 'water'] },
    pond: { line: 'rgba(40, 110, 100, 0.22)', route: 'rgba(30, 80, 90, 0.75)', obstacles: ['lily', 'cattails'] },
    island: { line: 'rgba(40, 60, 40, 0.2)', route: 'rgba(43, 36, 28, 0.75)', obstacles: ['mountain', 'pine', 'ocean'] },
    sea: { line: 'rgba(255, 255, 255, 0.2)', route: 'rgba(255, 255, 255, 0.85)', obstacles: ['coral', 'seastar', 'reef'] },
  };
  const GROUND_IDS = Object.keys(GROUNDS);
  // Each obstacle is a square of its world's map: the world and its map letter.
  const OBSTACLES = {
    rock: ['grass', 'R'], tree: ['grass', 'T'], water: ['grass', 'W'],
    lily: ['pond', 'L'], cattails: ['pond', 'V'],
    mountain: ['island', 'M'], pine: ['island', 'P'], ocean: ['island', 'O'],
    coral: ['sea', '%'], seastar: ['sea', '*'], reef: ['sea', '#'],
  };
  const groundOf = () => GROUNDS[state.map.ground] || GROUNDS.grass;
  const brushFor = () => (groundOf().obstacles.includes(state.brush) ? state.brush : groundOf().obstacles[0]);
  // Older saves had other grounds and obstacles.
  function tidyMap() {
    if (!GROUNDS[state.map.ground]) state.map.ground = 'grass';
    Object.keys(state.map.obstacles).forEach((k) => { if (!OBSTACLES[state.map.obstacles[k]]) state.map.obstacles[k] = 'rock'; });
    // ...and sounds that the micro:bit doesn't have.
    const fix = (p) => {
      if (!p) return;
      if (p.t === 'SOUND' && !SOUNDS[p.snd]) p.snd = OLD_SOUNDS[p.snd] || 'happy';
      // Yes or no had one piece (or nothing) for yes and for no; If / Else
      // has a list of pieces for each branch (#148).
      if (p.t === 'IF' && !Array.isArray(p.then)) {
        p.then = p.yes ? [p.yes] : [];
        p.else = p.no ? [p.no] : [];
        delete p.yes;
        delete p.no;
      }
      if (p.t === 'IF') { p.then.forEach(fix); p.else.forEach(fix); }
      // Yes or no used to listen 2-9 s; it now takes 5-30 s like the waits.
      if (p.t === 'IF' && p.limit < 5) p.limit = 5;
      if (p.t === 'IF' && p.limit % 5) p.limit = Math.round(p.limit / 5) * 5;
    };
    Object.values(state.programs).forEach((list) => (list || []).forEach(fix));
    (state.bump || []).forEach(fix);
  }
  tidyMap();

  // Tiles are drawn once and kept: a few patterns per ground, picked by square.
  const tiles = new Map();
  const seedAt = (x, y) => (((x * 73856093) ^ (y * 19349663)) >>> 0) % 12;
  function tileFor(world, ch, x, y, near) {
    const seed = seedAt(x, y) + 1;
    // Ocean and reef join up with their neighbours, so their key has the sides.
    const sides = ch === 'O' || ch === '#' ? [near(0, -1), near(1, 0), near(0, 1), near(-1, 0)].join('') : '';
    const key = world + ch + seed + sides;
    let c = tiles.get(key);
    if (!c) {
      if (world === 'grass') {
        c = ch === 'S' ? SP.startPad(seed) : ch === 'R' ? SP.rock(seed) : ch === 'T' ? SP.tree(seed) : ch === 'W' ? SP.water(seed, 0) : SP.grass(seed);
      } else c = SP.worldTile(world, ch, seed, near);
      tiles.set(key, c);
    }
    return c;
  }
  // A picture of one obstacle on its own, for the map pop-up.
  const obstacleTile = (id) => tileFor(OBSTACLES[id][0], OBSTACLES[id][1], 3, 5, () => '.');
  const groundTile = (id) => tileFor(id, '.', 2, 3, () => '.');

  const T = SP.SIZE;
  const SCALE = 4;
  const S = T * SCALE;
  const board = $('#code-board');
  const bctx = board.getContext('2d');
  const mapSize = () => MAP_SIZES[state.map.size] || MAP_SIZES.medium;
  const startOf = () => { const [w, h] = mapSize(); return { x: Math.floor((w - 1) / 2), y: Math.floor((h - 1) / 2) }; };
  let START = startOf();
  const robot = { x: START.x, y: START.y, dir: 0, rx: START.x, ry: START.y, ang: 0, bump: 0, sprite: null };
  let route = [{ x: START.x, y: START.y }];
  let dots = [];
  let bubble = null; // '?' over Roversa after a bug: the message saying why
  let cam = null;
  let view = null; // the board's transform, for taps
  // With a real Roversa connected, the robot's own floor counts: the map has
  // no obstacles or walls on the screen and can't be edited (it follows the robot).
  const obstacleAt = (x, y) => (linked() ? undefined : state.map.obstacles[x + ',' + y]);
  const walls = () => state.map.walls && !linked();
  const inMap = (x, y) => { const [w, h] = mapSize(); return x >= 0 && y >= 0 && x < w && y < h; };

  function sizeBoard() {
    const [w, h] = mapSize();
    board.width = w * S;
    board.height = h * S;
    START = startOf();
    cam = null;
  }
  sizeBoard();

  SP.ready.then(() => { robot.sprite = SP.robot(); });

  // The part of the floor to show: the map, plus the route when it goes past
  // the map's edges.
  function camTarget() {
    const [w, h] = mapSize();
    let x0 = 0, y0 = 0, x1 = w, y1 = h;
    if (!walls()) {
      route.concat([{ x: robot.rx, y: robot.ry }]).forEach((p) => {
        x0 = Math.min(x0, p.x - 0.5);
        y0 = Math.min(y0, p.y - 0.5);
        x1 = Math.max(x1, p.x + 1.5);
        y1 = Math.max(y1, p.y + 1.5);
      });
    }
    const span = Math.max(x1 - x0, ((y1 - y0) * board.width) / board.height);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, span };
  }

  function drawBoard(now) {
    requestAnimationFrame(drawBoard);
    if (!screen.classList.contains('active') || !robot.sprite) return;
    const g = bctx;
    const W = board.width, H = board.height;
    const ground = groundOf();
    const world = state.map.ground in GROUNDS ? state.map.ground : 'grass';
    const to = camTarget();
    if (!cam) cam = Object.assign({}, to);
    cam.x += (to.x - cam.x) * 0.08;
    cam.y += (to.y - cam.y) * 0.08;
    cam.span += (to.span - cam.span) * 0.08;
    const k = W / cam.span / S;
    const ox = W / 2 - cam.x * S * k, oy = H / 2 - cam.y * S * k;
    view = { k, ox, oy };
    g.imageSmoothingEnabled = false;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#0e1024';
    g.fillRect(0, 0, W, H);
    g.setTransform(k, 0, 0, k, ox, oy);
    // The ground, square by square, over the part in view, then the start
    // and the obstacles (each drawn as a square of its own world).
    const left = Math.floor(-ox / k / S) - 1, right = Math.ceil((W - ox) / k / S) + 1;
    const top = Math.floor(-oy / k / S) - 1, bottom = Math.ceil((H - oy) / k / S) + 1;
    const obs = linked() ? {} : state.map.obstacles;
    const near = (x, y, w) => (dx, dy) => {
      const o = obs[(x + dx) + ',' + (y + dy)];
      return o && OBSTACLES[o] && OBSTACLES[o][0] === w ? OBSTACLES[o][1] : '.';
    };
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const o = obs[x + ',' + y];
        let t;
        if (o && OBSTACLES[o]) t = tileFor(OBSTACLES[o][0], OBSTACLES[o][1], x, y, near(x, y, OBSTACLES[o][0]));
        else if (x === START.x && y === START.y) t = tileFor(world, 'S', x, y, near(x, y, world));
        else t = tileFor(world, '.', x, y, near(x, y, world));
        g.drawImage(t, x * S, y * S, S, S);
      }
    }
    // Grid lines, so squares are easy to count.
    const line = Math.max(2, 1.5 / k);
    g.fillStyle = ground.line;
    for (let x = left; x <= right; x++) g.fillRect(x * S - line / 2, top * S, line, (bottom - top) * S);
    for (let y = top; y <= bottom; y++) g.fillRect(left * S, y * S - line / 2, (right - left) * S, line);
    // Walls: brick-red edges, with the outside dimmed.
    if (walls()) {
      const [w, h] = mapSize();
      g.fillStyle = 'rgba(14, 16, 36, 0.6)';
      g.fillRect(left * S, top * S, (right - left + 1) * S, -top * S);
      g.fillRect(left * S, h * S, (right - left + 1) * S, (bottom - h + 1) * S);
      g.fillRect(left * S, 0, -left * S, h * S);
      g.fillRect(w * S, 0, (right - w + 1) * S, h * S);
      const t = S * 0.12;
      g.fillStyle = '#a8432f';
      g.fillRect(-t, -t, w * S + 2 * t, t); g.fillRect(-t, h * S, w * S + 2 * t, t);
      g.fillRect(-t, 0, t, h * S); g.fillRect(w * S, 0, t, h * S);
    }
    const c = (v) => (v + 0.5) * S;
    g.save();
    g.strokeStyle = ground.route;
    g.lineWidth = S * 0.08;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.setLineDash([S * 0.16, S * 0.14]);
    g.beginPath();
    route.forEach((p, i) => (i ? g.lineTo(c(p.x), c(p.y)) : g.moveTo(c(p.x), c(p.y))));
    g.lineTo(c(robot.rx), c(robot.ry));
    g.stroke();
    g.restore();
    dots.forEach((p, i) => {
      const last = i === dots.length - 1;
      g.fillStyle = last ? '#fbbd27' : ground.route;
      g.beginPath();
      g.arc(c(p.x), c(p.y), S * (last ? 0.12 : 0.09), 0, Math.PI * 2);
      g.fill();
    });
    g.save();
    g.translate(c(robot.rx) + robot.bump, c(robot.ry));
    g.rotate(robot.ang);
    g.drawImage(robot.sprite, -S / 2, -S / 2, S, S);
    g.restore();
    if (bubble) {
      const bob = Math.sin(now / 250) * SCALE;
      const bx = c(robot.rx) + S * 0.35, by = robot.ry * S - S * 0.15 + bob;
      g.fillStyle = '#0e1024';
      g.beginPath(); g.arc(bx, by, S * 0.3, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fbbd27';
      g.beginPath(); g.arc(bx, by, S * 0.25, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#0e1024';
      g.font = 'bold ' + Math.round(S * 0.36) + 'px "Open Sans", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('?', bx, by + S * 0.02);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
  requestAnimationFrame(drawBoard);

  // The lights sit over the map's corner but let taps through to the
  // squares under them (Tom). While editing, pointing at them fades them so
  // the squares show; while running they stay solid.
  const fadeLeds = (on) => ledsEl.classList.toggle('see-through', on);
  board.addEventListener('pointermove', (e) => {
    const r = ledsEl.getBoundingClientRect();
    fadeLeds(!run && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
  });
  board.addEventListener('pointerleave', () => fadeLeds(false));
  // Tap a square to put an obstacle there, switch it, or take it away (not while running).
  board.addEventListener('click', (e) => {
    if (run || !view) return;
    const r = board.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * board.width, py = ((e.clientY - r.top) / r.height) * board.height;
    // Tapping the ? over Roversa (or Roversa under it) says why it is
    // there (Tom).
    if (typeof bubble === 'string') {
      const wx = (px - view.ox) / view.k, wy = (py - view.oy) / view.k;
      const bx = (robot.rx + 0.5) * S + S * 0.35, by = robot.ry * S - S * 0.15;
      const onBubble = Math.hypot(wx - bx, wy - by) < S * 0.45;
      const onRobot = wx >= robot.rx * S && wx < (robot.rx + 1) * S && wy >= robot.ry * S && wy < (robot.ry + 1) * S;
      if (onBubble || onRobot) { sfx.tap(); whyPopup(bubble); return; }
    }
    if (linked()) return;
    const x = Math.floor((px - view.ox) / view.k / S), y = Math.floor((py - view.oy) / view.k / S);
    if (state.map.walls && !inMap(x, y)) return;
    if ((x === START.x && y === START.y) || (x === robot.x && y === robot.y)) return;
    const key = x + ',' + y;
    // An empty square gets the chosen obstacle. Tapping an obstacle switches
    // it to the ground's next one, and after the last one the square is empty again.
    // The order starts at the chosen obstacle: chosen, the others, empty.
    const all = groundOf().obstacles;
    const at = all.indexOf(brushFor());
    const order = all.slice(at).concat(all.slice(0, at), [null]);
    const now = state.map.obstacles[key];
    const next = now ? order[order.indexOf(now) + 1] : order[0];
    if (next === undefined) state.map.obstacles[key] = order[0]; // from another ground
    else if (next) state.map.obstacles[key] = next;
    else delete state.map.obstacles[key];
    if (next) say(tr('code.ob.' + state.map.obstacles[key]));
    save();
    sfx.tap();
  });

  function tween(to, ms) {
    const from = { rx: robot.rx, ry: robot.ry, ang: robot.ang };
    return new Promise((res) => {
      const t0 = performance.now();
      const step = (now) => {
        const k = Math.min(1, (now - t0) / ms);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        Object.keys(to).forEach((key) => { robot[key] = from[key] + (to[key] - from[key]) * e; });
        if (k < 1 && !(run && run.stop)) requestAnimationFrame(step); else { Object.assign(robot, to); res(); }
      };
      requestAnimationFrame(step);
    });
  }
  async function wiggle() {
    for (const dx of [8, -8, 6, -6, 0]) { robot.bump = dx; await sleep(40); }
  }

  function resetRobot() {
    Object.assign(robot, { x: START.x, y: START.y, dir: 0, rx: START.x, ry: START.y, ang: 0, bump: 0 });
    route = [{ x: START.x, y: START.y }];
    dots = [];
    bubble = null;
    showPicture(BLANK);
  }

  // ---------- The robot's 5x5 lights (red only, like the micro:bit) ----------

  const ledsEl = $('#code-leds');
  ledsEl.innerHTML = Array(25).fill('<i></i>').join('');
  let ledAnim = null;
  function paintLeds(rows) {
    const cells = ledsEl.children;
    rows.join('').split('').forEach((ch, i) => { cells[i].className = ch === '#' ? 'lit' : ''; });
  }
  // Only the screen pieces (Show a picture, Draw a picture) change what the
  // display shows. A sensor prompt plays over it, then the display goes back.
  let screenPic = BLANK;
  function showLeds(rows) {
    if (ledAnim) { clearInterval(ledAnim); ledAnim = null; }
    paintLeds(rows);
  }
  function showPicture(rows) { screenPic = rows; showLeds(rows); }
  const restoreLeds = () => showLeds(screenPic);
  function animateLeds(frames) {
    let k = 0;
    showLeds(frames[0]);
    ledAnim = setInterval(() => { k = (k + 1) % frames.length; paintLeds(frames[k]); }, 380);
  }
  showLeds(BLANK);

  // ---------- Drawing the program ----------

  const programEl = $('#code-program');
  const bumpBox = $('#code-bump');
  const bumpEl = $('#code-bump-row');
  const branchBox = $('#code-branches');
  const thenEl = $('#code-then-row');
  const elseEl = $('#code-else-row');
  const thenLabel = $('#code-then-label');
  // The element that holds a row's pieces.
  const rowEl = (row) => (row === 'bump' ? bumpEl : row === 'then' ? thenEl : row === 'else' ? elseEl : programEl);
  const poolEl = $('#code-pool');
  const noteEl = $('#code-note');

  function pieceEl(p, row, i) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'piece cpiece';
    el.innerHTML = pieceSvg(p, !row);
    el.setAttribute('aria-label', pieceName(p));
    if (row) { el.dataset.row = row; el.dataset.i = i; }
    // A piece the connected robot can't run (it needs a firmware update).
    if (!robotCan(p)) { el.classList.add('nobot'); el.title = tr('code.robot.nobot'); }
    return el;
  }

  function renderProgram() {
    const list = prog();
    programEl.innerHTML = '';
    let band = null;
    list.forEach((p, i) => {
      if (p.t === 'LOOP' && !insideLoop(list, i)) {
        band = document.createElement('span');
        band.className = 'code-band';
        band.dataset.at = i;
        programEl.appendChild(band);
      }
      const el = pieceEl(p, 'main', i);
      if (p.t === 'IF') {
        // An If shows how many pieces each branch has. Tapping the piece
        // sets it up and opens its branches under the algorithm; tapping
        // "If" or "Else" beside it opens that branch without the pop-up
        // (Tom), and tapping the open one again closes the branches.
        const wrap = document.createElement('span');
        wrap.className = 'code-if';
        if (p === openIf) el.classList.add('open');
        wrap.appendChild(el);
        const counts = document.createElement('span');
        counts.className = 'code-if-counts';
        [['then', 'code.if'], ['else', 'code.else']].forEach(([k, key]) => {
          const c = document.createElement('button');
          c.type = 'button';
          c.className = 'code-if-count ' + k;
          const on = p === openIf && target === k;
          c.classList.toggle('on', on);
          c.setAttribute('aria-expanded', String(p === openIf));
          c.innerHTML = '<em></em><b></b><i aria-hidden="true"></i>';
          c.querySelector('em').textContent = tr(key);
          c.querySelector('b').textContent = String((p[k] || []).length);
          c.disabled = Boolean(run);
          c.addEventListener('click', (e) => {
            e.stopPropagation();
            if (run) return;
            sfx.tap();
            if (on) { openIf = null; target = 'main'; } else { openIf = p; target = k; }
            renderProgram();
          });
          counts.appendChild(c);
        });
        wrap.appendChild(counts);
        (band || programEl).appendChild(wrap);
      } else (band || programEl).appendChild(el);
      if (p.t === 'END' && band) band = null;
    });
    // An empty row says where pieces go: a big dashed slot, no words at Level 1.
    if (!list.length) {
      const slot = document.createElement('span');
      slot.className = 'code-slot';
      programEl.appendChild(slot);
    }
    bumpBox.hidden = !bumpOn();
    bumpEl.innerHTML = '';
    if (bumpOn()) {
      const head = pieceEl({ t: 'BUMP' }, 'bumphead', -1);
      head.classList.add('bump-head');
      // An empty rule doesn't stop the robot running the algorithm.
      if (!state.bump.length) head.classList.remove('nobot');
      bumpEl.appendChild(head);
      state.bump.forEach((p, i) => bumpEl.appendChild(pieceEl(p, 'bump', i)));
      if (!state.bump.length) {
        const slot = document.createElement('span');
        slot.className = 'code-slot small';
        bumpEl.appendChild(slot);
      }
    }
    renderBranches();
    programEl.classList.toggle('target', target === 'main' && (bumpOn() || ifOpen()));
    bumpEl.classList.toggle('target', target === 'bump');
    // "Almost full" only near the limit; there is no move counter.
    const left = MAX_MOVES - moveTotal(list);
    noteEl.hidden = left > ALMOST;
    noteEl.textContent = tr('code.almost', { n: Math.max(0, left) });
    markPool();
  }

  // The open If's branches: "If clap" (or "If shadow") and "Else" rows.
  function renderBranches() {
    if (!ifOpen()) { openIf = null; if (isBranch(target)) target = 'main'; }
    branchBox.hidden = !openIf;
    thenEl.innerHTML = '';
    elseEl.innerHTML = '';
    if (!openIf) return;
    thenLabel.textContent = tr(openIf.sensor === 'SHADOW' ? 'code.ifShadow' : 'code.ifClap');
    [['then', thenEl], ['else', elseEl]].forEach(([row, el]) => {
      openIf[row].forEach((p, i) => el.appendChild(pieceEl(p, row, i)));
      if (!openIf[row].length) {
        const slot = document.createElement('span');
        slot.className = 'code-slot small';
        el.appendChild(slot);
      }
      el.classList.toggle('target', target === row);
    });
  }

  function renderPool() {
    poolEl.innerHTML = '';
    piecesFor(state.level).forEach((t) => {
      const el = pieceEl(newPiece(t));
      el.dataset.add = t;
      el.classList.add('lv' + levelOf(t));
      poolEl.appendChild(el);
    });
    markPool();
  }
  // Which row a tap adds to now (a branch only while its If is open).
  const addRow = () => (isBranch(target) && !ifOpen() ? 'main' : target);
  // Can a piece of type t go in this row? The bump rule takes simple
  // pieces, an If's branches simple pieces and sensor waits. (Loop in loop
  // depends on where it lands, so it is checked when dropping.)
  function fitsRow(t, row) {
    if (t === 'BUMP') return true;
    if (row === 'bump') return SIMPLE.includes(t);
    if (isBranch(row)) return BRANCH.includes(t);
    return true;
  }
  const noFitText = (row) => tr(row === 'bump' ? 'code.bug.bumpOnly' : 'code.bug.branchOnly');
  // Tray pieces that can't go where new pieces go now are greyed (Tom).
  // They can still be dragged to another row.
  function markPool() {
    const row = addRow();
    poolEl.querySelectorAll('.cpiece[data-add]').forEach((el) => {
      el.classList.toggle('nothere', !fitsRow(el.dataset.add, row));
    });
  }
  // Clear feedback for a piece that can't go somewhere: the hmm, the
  // message on screen (and read aloud), and the row shakes in red.
  const nopeEl = $('#code-nope');
  const robotNoteEl = $('#code-robot-note');
  let nopeTimer = null;
  function nope(text, row) {
    hmm(text);
    nopeEl.textContent = text;
    nopeEl.hidden = false;
    clearTimeout(nopeTimer);
    nopeTimer = setTimeout(() => { nopeEl.hidden = true; }, 3500);
    const box = row && rowEl(row);
    if (box) {
      box.classList.remove('nope');
      void box.offsetWidth;
      box.classList.add('nope');
      setTimeout(() => box.classList.remove('nope'), 900);
    }
  }

  const icon = {
    camera: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8.5A2 2 0 0 1 5 6.5h2.5L9 4.5h6l1.5 2H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="currentColor"/><circle cx="12" cy="13" r="4" fill="none" stroke="#2f3566" stroke-width="2"/></svg>',
    go: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"/></svg>',
    step: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5l11 7-11 7z" fill="currentColor"/><rect x="17" y="5" width="3.5" height="14" fill="currentColor"/></svg>',
    reset: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12a6.5 6.5 0 1 0 2-4.7" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><path d="M3.5 3.5v5.5h5.5z" fill="currentColor"/></svg>',
    clear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/></svg>',
    eraser: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 3.5l6 6-9.5 9.5H6l-3-3z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><path d="M8.5 9.5l6 6" stroke="currentColor" stroke-width="2.4"/><path d="M11 20h10" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/></svg>',
    eyeOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/><path d="M4 20L20 4" stroke="#ff3638" stroke-width="3" stroke-linecap="round"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.5l5 5 10-11" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    undo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6L4 11l5 5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.5 11H14a5.5 5.5 0 0 1 0 11h-2" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/></svg>',
    map: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l6-2.5 6 2.5 6-2.5v14.5l-6 2.5-6-2.5-6 2.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M9 3.5v14.5M15 6v14.5" stroke="currentColor" stroke-width="2"/></svg>',
  };

  function renderButtons() {
    // While a run goes, editing marks (target outlines, the open If's glow,
    // the pressed branch button) are hidden: they'd read as run progress (Tom).
    screen.classList.toggle('code-running', Boolean(run));
    const go = $('#code-go');
    const busy = Boolean(run && !run.stepping);
    go.innerHTML = busy ? icon.stop : icon.go;
    go.classList.toggle('red', busy);
    go.classList.toggle('green', !busy);
    go.setAttribute('aria-label', tr(busy ? 'code.stop' : 'code.go'));
    $('#code-step').innerHTML = icon.step;
    $('#code-step').setAttribute('aria-label', tr('code.step'));
    $('#code-reset').innerHTML = icon.reset;
    $('#code-reset').setAttribute('aria-label', tr('code.reset'));
    $('#code-clear').innerHTML = icon.clear;
    $('#code-clear').setAttribute('aria-label', tr('code.clear'));
    $('#code-reset').disabled = busy;
    $('#code-clear').disabled = Boolean(run);
    $('#code-map').innerHTML = icon.map;
    $('#code-map').setAttribute('aria-label', tr('code.map'));
    $('#code-map').setAttribute('title', tr('code.map'));
    $('#code-map').disabled = Boolean(run);
    $('#code-map').hidden = linked();
    const micTop = $('#code-mic');
    micTop.hidden = state.level < 3 || !mediaSupported() || linked();
    micTop.innerHTML = icon.mic;
    micTop.setAttribute('aria-label', tr('code.mic'));
    micTop.setAttribute('title', tr('code.mic'));
    const camTop = $('#code-cam');
    camTop.hidden = state.level < 3 || !mediaSupported() || linked();
    camTop.innerHTML = icon.camera;
    camTop.setAttribute('aria-label', tr('code.cam'));
    camTop.setAttribute('title', tr('code.cam'));
    $('#code-eye').innerHTML = state.view ? icon.eye : icon.eyeOff;
    $('#code-eye').setAttribute('aria-pressed', String(state.view));
    document.querySelectorAll('[data-code-level]').forEach((b) => {
      const on = Number(b.dataset.codeLevel) === state.level;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', tr('code.level', { n: b.dataset.codeLevel }));
      // A level the connected robot can't fully run.
      b.classList.toggle('nobot', !piecesFor(Number(b.dataset.codeLevel)).every((t) => robotCan(newPiece(t))));
    });
    board.setAttribute('aria-label', tr('code.board'));
    ledsEl.setAttribute('aria-label', tr('code.leds'));
  }

  function renderAll() {
    screen.classList.remove('code-l1', 'code-l2', 'code-l3', 'code-l4');
    screen.classList.add('code-l' + state.level);
    screen.classList.toggle('code-noview', !state.view);
    // Robot messages go under the map, or under the algorithm when the map
    // is hidden (Robot view off).
    const noteHome = state.view ? $('#code-view') : nopeEl.parentNode;
    if (robotNoteEl.parentNode !== noteHome) {
      if (state.view) noteHome.appendChild(robotNoteEl); else nopeEl.after(robotNoteEl);
    }
    if (!bumpOn() && target === 'bump') target = 'main';
    if (!ifOpen()) openIf = null;
    if (!openIf && isBranch(target)) target = 'main';
    renderProgram();
    renderPool();
    renderButtons();
  }

  // ---------- Editing: tap, long press and drag ----------

  // Words are read only when read aloud is on.
  const say = (text) => G.say(text);
  function hmm(text) {
    playNotes(HMM, 'triangle', 0.16);
    if (text) say(text);
  }

  function addPiece(t, at, row) {
    row = row || target;
    if (t === 'BUMP') {
      if (!state.bump) state.bump = [];
      target = 'bump';
      sfx.drop();
      save();
      renderAll();
      return;
    }
    if (isBranch(row) && !ifOpen()) row = 'main';
    const list = rowList(row);
    if (!fitsRow(t, row)) { nope(noFitText(row), row); return; }
    const pos = at == null ? list.length : at;
    if (pieceCount() >= MAX_PIECES) { hmm(tr('code.bug.full')); return; }
    if (t === 'LOOP' && insideLoop(list, pos)) { nope(tr('code.bug.nest'), row); return; }
    const p = newPiece(t);
    // Tapping the same piece again counts it up, like pressing a robot
    // button again: Forward, Forward, Forward makes one Forward 3.
    const last = list[list.length - 1];
    if (at == null && COUNT_UP.includes(t) && last && last.t === t && last.snd === p.snd && last.n < 9) {
      last.n++;
      if (row !== 'bump' && moveTotal(prog()) > MAX_MOVES) { last.n--; hmm(tr('code.bug.moves')); return; }
      sfx.drop();
      save();
      renderAll();
      say(String(last.n));
      return;
    }
    list.splice(pos, 0, p);
    if (row !== 'bump' && moveTotal(prog()) > MAX_MOVES) { list.splice(pos, 1); hmm(tr('code.bug.moves')); return; }
    // A new If opens its branches, ready to fill.
    if (t === 'IF' && row === 'main') { openIf = p; target = 'then'; }
    sfx.drop();
    save();
    renderAll();
  }

  let press = null; // the pointer on a piece: { el, x, y, timer, long, drag, spots }
  function onDown(e) {
    const el = e.target.closest('.cpiece');
    if (!el || e.button > 0) return;
    e.preventDefault();
    press = { el, x: e.clientX, y: e.clientY, long: false, drag: null };
    press.timer = setTimeout(() => {
      if (!press || press.drag) return;
      press.long = true;
      // Press and hold opens the piece's help card (Tom), on the tray and
      // in the algorithm alike.
      const held = el.dataset.add || (el.dataset.row === 'bumphead' ? 'BUMP'
        : el.dataset.row && (rowList(el.dataset.row)[Number(el.dataset.i)] || {}).t);
      if (held) openHelp(held);
    }, 550);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }
  function onMove(e) {
    if (!press) return;
    if (!press.drag && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10 && !press.long && !run) {
      clearTimeout(press.timer);
      if (press.el.classList.contains('bump-head')) return;
      // Where every piece is now. Drop spots come from this snapshot, and the
      // caret floats over the rows, so nothing moves while dragging (a loop
      // that wrapped to a new line used to jump back and forth).
      press.spots = snapshot();
      const ghost = press.el.cloneNode(true);
      ghost.classList.add('drag-ghost', 'code-ghost');
      ghost.style.width = press.el.offsetWidth + 'px';
      ghost.style.height = press.el.offsetHeight + 'px';
      document.body.appendChild(ghost);
      press.drag = ghost;
      if (press.el.dataset.row) press.el.classList.add('ghost-src');
    }
    if (press.drag) {
      press.drag.style.left = e.clientX + 'px';
      press.drag.style.top = e.clientY + 'px';
      const spot = dropSpot(e, press.spots);
      const why = spot && whyNot(press.el, spot);
      showCaret(spot, why);
      press.drag.classList.toggle('nope', Boolean(why));
      markNoDrop(why ? spot.row : null);
    }
  }
  function endPress() {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    if (press) {
      clearTimeout(press.timer);
      if (press.drag) press.drag.remove();
      press.el.classList.remove('ghost-src');
    }
    showCaret(null);
    markNoDrop(null);
  }
  function onCancel() { endPress(); press = null; }
  function onUp(e) {
    const p = press;
    endPress();
    press = null;
    if (!p || p.long) return;
    const el = p.el;
    if (p.drag) { drop(el, dropSpot(e, p.spots)); return; }
    if (el.dataset.add && helpMode) { openHelp(el.dataset.add); return; }
    if (run) return;
    if (el.dataset.add) { addPiece(el.dataset.add); return; }
    if (el.dataset.row === 'bumphead') { target = 'bump'; sfx.tap(); renderProgram(); openPopup('bumphead', -1); return; }
    if (el.dataset.row) tapPiece(el.dataset.row, Number(el.dataset.i));
  }
  // A tap on a piece in a row sets it up. An If also opens its branches
  // under the algorithm, and new pieces go into its If branch.
  function tapPiece(row, i) {
    const p = rowList(row)[i];
    if (row === 'main' && p && p.t === 'IF') {
      openIf = p;
      target = 'then';
      renderProgram();
    } else target = row;
    openPopup(row, i);
  }
  [programEl, bumpEl, thenEl, elseEl, poolEl].forEach((el) => el.addEventListener('pointerdown', onDown));
  // Tap an empty part of a row to send new pieces there. The algorithm's
  // row also closes an open If.
  [[programEl, 'main'], [bumpEl, 'bump'], [thenEl, 'then'], [elseEl, 'else']].forEach(([el, row]) => el.addEventListener('click', (e) => {
    if (e.target.closest('.cpiece') || run) return;
    if (row === 'main') {
      if (!bumpOn() && !openIf) return;
      openIf = null;
    }
    target = row;
    renderProgram();
  }));
  // Keyboard: Enter or Space on a piece does what a tap does.
  [programEl, bumpEl, thenEl, elseEl, poolEl].forEach((box) => box.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target.closest('.cpiece');
    if (!el) return;
    if (el.dataset.add && helpMode) { e.preventDefault(); openHelp(el.dataset.add); return; }
    if (run) return;
    e.preventDefault();
    if (el.dataset.add) addPiece(el.dataset.add);
    else if (el.dataset.row === 'bumphead') openPopup('bumphead', -1);
    else if (el.dataset.row) tapPiece(el.dataset.row, Number(el.dataset.i));
  }));

  function snapshot() {
    const rows = [];
    for (const [el, row] of [[programEl, 'main'], [thenEl, 'then'], [elseEl, 'else'], [bumpEl, 'bump']]) {
      if (row === 'bump' && bumpBox.hidden) continue;
      if (isBranch(row) && branchBox.hidden) continue;
      rows.push({
        row,
        box: el.getBoundingClientRect(),
        pieces: [...el.querySelectorAll('.cpiece[data-row="' + row + '"]')].map((p) => p.getBoundingClientRect()),
      });
    }
    return rows;
  }
  // Where a dragged piece would land: { row, at, x, y, h } or null (outside the rows).
  function dropSpot(e, rows) {
    for (const { row, box, pieces } of rows || []) {
      if (e.clientX < box.left - 10 || e.clientX > box.right + 10 || e.clientY < box.top - 14 || e.clientY > box.bottom + 14) continue;
      let at = pieces.length;
      for (let k = 0; k < pieces.length; k++) {
        const pr = pieces[k];
        if (e.clientY < pr.top) { at = k; break; }
        if (e.clientY <= pr.bottom && e.clientX < pr.left + pr.width / 2) { at = k; break; }
      }
      const ref = pieces[at];
      const last = pieces[pieces.length - 1];
      const spot = { row, at };
      if (ref) Object.assign(spot, { x: ref.left + ref.width * 0.1, y: ref.top, h: ref.height });
      else if (last) Object.assign(spot, { x: last.right - last.width * 0.05, y: last.top, h: last.height });
      else Object.assign(spot, { x: box.left + 14, y: box.top + 8, h: box.height - 16 });
      return spot;
    }
    return null;
  }
  const caret = document.createElement('span');
  caret.className = 'code-caret';
  caret.hidden = true;
  document.body.appendChild(caret);
  function showCaret(spot, bad) {
    caret.hidden = !spot;
    caret.classList.toggle('bad', Boolean(bad));
    if (!spot) return;
    caret.style.left = spot.x - 3 + 'px';
    caret.style.top = spot.y + 'px';
    caret.style.height = spot.h + 'px';
  }
  // Why the dragged piece can't land at this spot (the message), or null.
  function whyNot(el, spot) {
    const fromRow = el.dataset.row;
    const t = el.dataset.add || (fromRow && rowList(fromRow)[Number(el.dataset.i)] || {}).t;
    if (!t || t === 'BUMP') return null;
    if (!fitsRow(t, spot.row)) return noFitText(spot.row);
    if (t === 'LOOP') {
      const to = rowList(spot.row).slice();
      let at = spot.at;
      if (spot.row === fromRow) { const from = Number(el.dataset.i); to.splice(from, 1); if (at > from) at--; }
      if (insideLoop(to, at)) return tr('code.bug.nest');
    }
    return null;
  }
  // While dragging over a row that won't take the piece, it shows red.
  let noDropRow = null;
  function markNoDrop(row) {
    if (row === noDropRow) return;
    if (noDropRow) rowEl(noDropRow).classList.remove('nodrop');
    noDropRow = row;
    if (row) rowEl(row).classList.add('nodrop');
  }
  function drop(el, spot) {
    const why = spot && whyNot(el, spot);
    if (why) { nope(why, spot.row); renderAll(); return; }
    if (el.dataset.add) { if (spot) addPiece(el.dataset.add, spot.at, spot.row); return; }
    const fromRow = el.dataset.row, from = Number(el.dataset.i);
    const list = rowList(fromRow);
    const [p] = list.splice(from, 1);
    if (!spot) { sfx.remove(); save(); renderAll(); return; } // dragged out: taken out
    const to = rowList(spot.row);
    let at = spot.at;
    if (spot.row === fromRow && at > from) at--;
    const bad = (spot.row === 'bump' && !SIMPLE.includes(p.t)) || (isBranch(spot.row) && !BRANCH.includes(p.t)) ||
      (p.t === 'LOOP' && insideLoop(to, at));
    if (bad) { list.splice(from, 0, p); hmm(); renderAll(); return; }
    to.splice(at, 0, p);
    if (moveTotal(prog()) > MAX_MOVES) { to.splice(at, 1); list.splice(from, 0, p); hmm(tr('code.bug.moves')); renderAll(); return; }
    sfx.drop();
    save();
    renderAll();
  }

  // ---------- Set-up pop-ups ----------
  // Tap a piece in the program to set it up. Sliders, pictures and bells,
  // never a keyboard. At Level 1 the heading isn't shown; it is read aloud
  // instead (with read aloud on).

  const pop = $('#code-pop');
  const popBox = $('#code-pop-box');
  let popClose = null;
  function openPopup(row, i) {
    const list = row === 'bumphead' ? null : rowList(row);
    const p = list ? list[i] : { t: 'BUMP' };
    const draft = JSON.parse(JSON.stringify(p));
    const heading = popupHeading(p.t);
    popBox.innerHTML = '<h3 class="code-pop-h">' + heading + '</h3>' +
      '<div class="code-pop-piece"><span class="piece cpiece big"></span></div>' +
      '<div class="code-pop-body"></div>' +
      '<div class="code-pop-acts">' +
      '<button class="btn gray code-pop-del" type="button" aria-label="' + tr('code.remove') + '">' + icon.clear + '</button>' +
      '<button class="btn green code-pop-ok" type="button" aria-label="' + tr('code.done') + '">' + icon.check + '</button></div>';
    const preview = popBox.querySelector('.code-pop-piece .piece');
    const body = popBox.querySelector('.code-pop-body');
    const refresh = () => { preview.innerHTML = pieceSvg(draft); };
    // Whether a new value fits under the 100-move limit.
    const fits = (q) => {
      if (row === 'bump' || !list) return true;
      const was = list[i];
      list[i] = q;
      const ok = moveTotal(prog()) <= MAX_MOVES;
      list[i] = was;
      return ok;
    };
    refresh();
    fillPopup(body, draft, refresh, fits);
    pop.hidden = false;
    say(state.level === 1 ? heading + ' ' + pieceName(draft) : heading);
    popClose = (keep) => {
      pop.hidden = true;
      popClose = null;
      if (keep === 'del') {
        if (row === 'bumphead') { state.bump = null; target = 'main'; } else list.splice(i, 1);
        sfx.remove();
      } else if (keep && list) {
        // The open If is the same piece after it is set up.
        if (list[i] === openIf) openIf = draft;
        list[i] = draft;
      }
      save();
      renderAll();
    };
    popBox.querySelector('.code-pop-del').addEventListener('click', () => popClose('del'));
    popBox.querySelector('.code-pop-ok').addEventListener('click', () => { sfx.tap(); popClose(true); });
  }
  pop.addEventListener('click', (e) => { if (e.target === pop && popClose) popClose(true); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && popClose) popClose(true); });

  function popupHeading(t) {
    if (MOVES.includes(t) || t === 'LOOP' || t === 'BEEP') return tr('code.howMany');
    if (t === 'WAIT') return tr('code.howLong');
    if (t === 'LOOK') return tr('code.whichPic');
    if (t === 'SOUND') return tr('code.whichSound');
    if (t === 'MUSIC') return tr('code.makeTune');
    if (t === 'DRAW') return tr('code.drawPic');
    if (t === 'IF') return tr('code.ifTitle');
    if (t === 'CLAP' || t === 'SHADOW') return tr('code.giveUp');
    return tr('code.p.' + t);
  }

  // A slider with big − and + buttons, and dots (or seconds) that match it.
  function slider(box, d, fits, refresh, label) {
    const set = SETTINGS[d.t];
    const vals = set.values;
    const wrap = document.createElement('div');
    wrap.className = 'code-slider-wrap';
    if (label) wrap.innerHTML = '<p class="code-pop-sub">' + label + '</p>';
    wrap.insertAdjacentHTML('beforeend', '<div class="code-slider">' +
      '<button class="btn code-pm" type="button" data-d="-1" aria-label="' + tr('code.less') + '">−</button>' +
      '<input type="range" min="0" max="' + (vals.length - 1) + '" step="1" aria-label="' + (label || popupHeading(d.t)) + '">' +
      '<button class="btn code-pm" type="button" data-d="1" aria-label="' + tr('code.more') + '">+</button></div>' +
      '<div class="code-dots" aria-hidden="true"></div>');
    box.appendChild(wrap);
    wrap.style.setProperty('--pc', COLORS[d.t][0]);
    const range = wrap.querySelector('input');
    const dotsEl = wrap.querySelector('.code-dots');
    const seconds = set.key === 'limit' || d.t === 'WAIT';
    const show = () => {
      const k = vals.indexOf(d[set.key]);
      range.value = k;
      range.style.setProperty('--fill', (k / (vals.length - 1)) * 100 + '%');
      dotsEl.innerHTML = seconds ? '<b>' + tr('code.nSecs', { n: d[set.key] }) + '</b>' : '<i></i>'.repeat(d[set.key]);
      refresh();
    };
    const pick = (k) => {
      k = Math.max(0, Math.min(vals.length - 1, k));
      const q = Object.assign({}, d, { [set.key]: vals[k] });
      if (vals[k] > d[set.key] && !fits(q)) { hmm(tr('code.bug.moves')); show(); return; }
      d[set.key] = vals[k];
      show();
    };
    range.addEventListener('input', () => { pick(Number(range.value)); sfx.tap(); });
    range.addEventListener('change', () => say(String(d[set.key])));
    wrap.querySelectorAll('.code-pm').forEach((b) => b.addEventListener('click', () => {
      pick(vals.indexOf(d[set.key]) + Number(b.dataset.d)); sfx.tap(); say(String(d[set.key]));
    }));
    show();
  }

  function fillPopup(body, d, refresh, fits) {
    const t = d.t;
    body.innerHTML = '';
    if (t === 'SOUND') {
      body.insertAdjacentHTML('beforeend', '<div class="code-choices">' + SOUND_IDS.map((id) =>
        '<button class="code-opt snd" type="button" data-id="' + id + '" aria-label="' + tr('code.snd.' + id) + '">' + SOUNDS[id].icon + '</button>').join('') + '</div>');
      const sync = () => body.querySelectorAll('.snd').forEach((b) => b.classList.toggle('on', b.dataset.id === d.snd));
      body.querySelectorAll('.snd').forEach((b) => b.addEventListener('click', () => {
        d.snd = b.dataset.id; sync(); refresh();
        playOne(d.snd);
      }));
      sync();
      slider(body, d, fits, refresh, tr('code.howMany'));
    } else if (t === 'IF') {
      // Which sensor and how long to listen. The branches' pieces are
      // filled in on the rows under the algorithm (#148).
      body.insertAdjacentHTML('beforeend', '<div class="code-choices sensors">' + ['CLAP', 'SHADOW'].map((s) =>
        '<button class="code-opt sensor" type="button" data-s="' + s + '" aria-label="' + tr('code.p.' + s) + '">' + pieceSvg({ t: s }) + '</button>').join('') + '</div>');
      slider(body, d, fits, refresh, tr('code.listenFor'));
      const sync = () => body.querySelectorAll('.sensor').forEach((b) => b.classList.toggle('on', b.dataset.s === d.sensor));
      body.querySelectorAll('.sensor').forEach((b) => b.addEventListener('click', () => { d.sensor = b.dataset.s; sync(); refresh(); sfx.tap(); say(tr('code.p.' + d.sensor)); }));
      sync();
    } else if (SETTINGS[t]) {
      slider(body, d, fits, refresh);
    } else if (t === 'LOOK') {
      body.innerHTML = '<div class="code-choices pics">' + PICTURE_IDS.map((id) =>
        '<button class="code-opt pic" type="button" data-id="' + id + '" aria-label="' + tr('code.pic.' + id) + '">' + ledGrid(PICTURES[id]) + '</button>').join('') + '</div>';
      const sync = () => body.querySelectorAll('.pic').forEach((b) => b.classList.toggle('on', b.dataset.id === d.pic));
      body.querySelectorAll('.pic').forEach((b) => b.addEventListener('click', () => { d.pic = b.dataset.id; sync(); refresh(); sfx.tap(); say(tr('code.pic.' + d.pic)); }));
      sync();
    } else if (t === 'MUSIC') {
      body.innerHTML = '<div class="code-bells">' + BELLS.map((c, k) =>
        '<button class="code-bell" type="button" data-k="' + k + '" style="--bell:' + c + ';height:' + (130 - k * 9) + 'px" aria-label="' + tr('code.note', { n: k + 1 }) + '"></button>').join('') + '</div>' +
        '<div class="code-tune"><div class="code-notes"></div><button class="btn gray code-undo" type="button" aria-label="' + tr('code.undo') + '">' + icon.undo + '</button>' +
        '<button class="btn pink code-play" type="button" aria-label="' + tr('code.listen') + '">' + icon.go + '</button>' +
        '<button class="btn gray code-wipe" type="button">' + icon.eraser + '<span class="code-wipe-word">' + tr('code.wipe') + '</span></button></div>';
      const notesEl = body.querySelector('.code-notes');
      const sync = () => {
        notesEl.innerHTML = d.notes.map((k) => '<i style="background:' + BELLS[k] + '"></i>').join('') + '<i class="empty"></i>'.repeat(8 - d.notes.length);
      };
      body.querySelectorAll('.code-bell').forEach((b) => b.addEventListener('click', () => {
        const k = Number(b.dataset.k);
        playNotes([[NOTE[k], 0.3]], 'triangle', 0.2);
        if (d.notes.length >= 8) { hmm(); return; }
        d.notes.push(k);
        sync();
      }));
      body.querySelector('.code-undo').addEventListener('click', () => { d.notes.pop(); sync(); sfx.remove(); });
      // Like the drawing's eraser: takes out every note to start over.
      body.querySelector('.code-wipe').addEventListener('click', () => { d.notes = []; sync(); sfx.remove(); });
      body.querySelector('.code-play').addEventListener('click', () => playNotes(d.notes.map((k) => [NOTE[k], 0.3]), 'triangle', 0.2));
      sync();
    } else if (t === 'DRAW') {
      // Starts blank; the eraser turns every light off to start over.
      body.innerHTML = '<div class="code-draw-wrap"><div class="code-draw">' + d.draw.join('').split('').map((c, k) =>
        '<button class="code-cell' + (c === '#' ? ' on' : '') + '" type="button" data-k="' + k + '" aria-label="' + tr('code.light', { x: (k % 5) + 1, y: Math.floor(k / 5) + 1 }) + '" aria-pressed="' + (c === '#') + '"></button>').join('') +
        '</div><button class="btn gray code-wipe" type="button">' + icon.eraser + '<span class="code-wipe-word">' + tr('code.wipe') + '</span></button></div>';
      body.querySelectorAll('.code-cell').forEach((b) => b.addEventListener('click', () => {
        const k = Number(b.dataset.k), y = Math.floor(k / 5), x = k % 5;
        const r = [...d.draw[y]];
        r[x] = r[x] === '#' ? '.' : '#';
        d.draw[y] = r.join('');
        b.classList.toggle('on', r[x] === '#');
        b.setAttribute('aria-pressed', String(r[x] === '#'));
        refresh();
        sfx.tap();
      }));
      body.querySelector('.code-wipe').addEventListener('click', () => {
        d.draw = BLANK.slice();
        body.querySelectorAll('.code-cell').forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); });
        refresh();
        sfx.remove();
      });
    }
  }
  function ledGrid(rows) {
    return '<span class="code-ledgrid">' + rows.join('').split('').map((c) => '<i class="' + (c === '#' ? 'lit' : '') + '"></i>').join('') + '</span>';
  }

  // ---------- The map pop-up ----------
  // Every level can clear the obstacles. From Level 3 the map can also change
  // size, get walls, a new ground and other obstacles.

  function mapPopup() {
    if (run) return;
    const full = state.level >= 3;
    const swatch = (id) => '<canvas class="code-obst" width="16" height="16" data-g="' + id + '"></canvas>';
    const obst = (id) => '<canvas class="code-obst" width="16" height="16" data-o="' + id + '"></canvas>';
    const sizeIcon = (id) => { const [w, h] = MAP_SIZES[id]; return '<span class="code-size" style="--w:' + w + ';--h:' + h + '"></span><b>' + w + '×' + h + '</b>'; };
    const row = (cls, label, ids, inner, aria) => '<p class="code-pop-sub">' + label + '</p><div class="code-choices ' + cls + '">' +
      ids.map((id) => '<button class="code-opt" type="button" data-v="' + id + '" aria-label="' + aria(id) + '">' + inner(id) + '</button>').join('') + '</div>';
    popBox.innerHTML = '<h3 class="code-pop-h">' + tr('code.map') + '</h3>' +
      (full
        ? row('map-size', tr('code.mapSize'), Object.keys(MAP_SIZES), sizeIcon, (id) => tr('code.size.' + id)) +
          row('map-walls', tr('code.edges'), ['open', 'walls'], (id) => '<span class="code-edge ' + id + '"></span>', (id) => tr('code.edge.' + id)) +
          row('map-ground', tr('code.ground'), GROUND_IDS, swatch, (id) => tr('code.gr.' + id)) +
          row('map-brush', tr('code.obstacle'), groundOf().obstacles, obst, (id) => tr('code.ob.' + id))
        : '') +
      '<div class="code-pop-acts">' +
      '<button class="btn red code-map-clear" type="button">' + icon.eraser + '<span class="code-wipe-word">' + tr('code.clearMap') + '</span></button>' +
      '<button class="btn green code-pop-ok" type="button" aria-label="' + tr('code.done') + '">' + icon.check + '</button></div>';
    popBox.querySelectorAll('canvas.code-obst').forEach((c) => {
      c.getContext('2d').drawImage(c.dataset.g ? groundTile(c.dataset.g) : obstacleTile(c.dataset.o), 0, 0);
    });
    const sync = () => {
      const on = { 'map-size': state.map.size, 'map-walls': state.map.walls ? 'walls' : 'open', 'map-ground': state.map.ground, 'map-brush': brushFor() };
      Object.keys(on).forEach((cls) => popBox.querySelectorAll('.' + cls + ' .code-opt').forEach((b) => b.classList.toggle('on', b.dataset.v === on[cls])));
    };
    const changed = (resize) => {
      if (resize) { sizeBoard(); resetRobot(); }
      save();
      sfx.tap();
      mapPopup();
    };
    popBox.querySelectorAll('.map-size .code-opt').forEach((b) => b.addEventListener('click', () => { state.map.size = b.dataset.v; changed(true); }));
    popBox.querySelectorAll('.map-walls .code-opt').forEach((b) => b.addEventListener('click', () => { state.map.walls = b.dataset.v === 'walls'; changed(true); }));
    popBox.querySelectorAll('.map-ground .code-opt').forEach((b) => b.addEventListener('click', () => { state.map.ground = b.dataset.v; changed(false); }));
    popBox.querySelectorAll('.map-brush .code-opt').forEach((b) => b.addEventListener('click', () => { state.brush = b.dataset.v; save(); sync(); sfx.tap(); }));
    popBox.querySelector('.code-map-clear').addEventListener('click', () => {
      // A fresh map: no obstacles, and Roversa back on its start square.
      state.map.obstacles = {};
      resetRobot();
      clearMarks();
      save();
      sfx.remove();
      say(tr('code.clearMap'));
    });
    popBox.querySelector('.code-pop-ok').addEventListener('click', () => { sfx.tap(); popClose(true); });
    sync();
    pop.hidden = false;
    popClose = () => { pop.hidden = true; popClose = null; renderAll(); };
  }
  $('#code-map').addEventListener('click', () => { sfx.tap(); mapPopup(); });

  // Why the ? is over Roversa: the bug's message, in a pop-up.
  function whyPopup(text) {
    const esc = (x) => x.replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
    popBox.innerHTML = '<h3 class="code-pop-h">' + esc(tr('code.whyQ')) + '</h3>' +
      '<div class="code-why-q" aria-hidden="true">?</div>' +
      '<div class="code-help-text"><p>' + esc(text) + '</p></div>' +
      '<div class="code-pop-acts"><button class="btn green code-pop-ok" type="button" aria-label="' + tr('code.done') + '">' + icon.check + '</button></div>';
    popBox.querySelector('.code-pop-ok').addEventListener('click', () => { sfx.tap(); popClose(); });
    pop.hidden = false;
    say(text);
    popClose = () => { pop.hidden = true; popClose = null; };
    popBox.querySelector('.code-pop-ok').focus();
  }

  // ---------- Piece help (Tom) ----------
  // The ? on the tray turns on help mode: tapping a tray piece then opens
  // its card instead of adding it. Pressing and holding any piece (tray or
  // algorithm) opens the card any time. The card: the piece, its name, what
  // it does, how to set off a sensor on a connected robot, and why it is
  // greyed or badged now. With read aloud on, the whole card is read.
  let helpMode = false;
  const helpBtn = $('#code-help');
  function setHelpMode(on) {
    helpMode = on;
    helpBtn.classList.toggle('on', on);
    helpBtn.setAttribute('aria-pressed', String(on));
    helpBtn.setAttribute('aria-label', tr('code.help'));
    helpBtn.title = tr('code.help');
    poolEl.classList.toggle('helping', on);
    $('#code-pool-label').textContent = tr(on ? 'code.helpHint' : 'puzzlePieces');
  }
  helpBtn.addEventListener('click', () => { sfx.tap(); setHelpMode(!helpMode); if (helpMode) say(tr('code.helpHint')); });
  setHelpMode(false);
  function helpText(t) {
    const p = newPiece(t);
    const lines = [tr('code.h.' + t)];
    if (linked() && ['CLAP', 'SHADOW', 'IF', 'BUMP'].includes(t)) lines.push(tr('code.hr.' + t));
    return { p, lines };
  }
  function openHelp(t) {
    const { p, lines } = helpText(t);
    const name = tr('code.p.' + t);
    const why = [];
    if (!fitsRow(t, addRow())) why.push(noFitText(addRow()));
    if (linked() && !robotCan(p)) why.push(tr('code.robot.nobot') + '.');
    const esc = (x) => x.replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
    popBox.innerHTML = '<h3 class="code-pop-h">' + esc(name) + '</h3>' +
      '<div class="code-pop-piece"><span class="piece cpiece big"></span></div>' +
      '<div class="code-help-text">' + lines.map((l) => '<p>' + esc(l) + '</p>').join('') +
      why.map((w) => '<p class="code-help-why">' + esc(w) + '</p>').join('') + '</div>' +
      '<div class="code-pop-acts">' +
      '<button class="btn green code-pop-ok" type="button" aria-label="' + tr('code.done') + '">' + icon.check + '</button></div>';
    popBox.querySelector('.code-pop-piece .piece').innerHTML = pieceSvg(p);
    const all = [name].concat(lines, why).join(' ');
    popBox.querySelector('.code-pop-ok').addEventListener('click', () => { sfx.tap(); popClose(); });
    pop.hidden = false;
    say(all); // only with read aloud on
    popClose = () => { pop.hidden = true; popClose = null; };
    popBox.querySelector('.code-pop-ok').focus();
  }

  // ---------- Sensors on the screen ----------
  // On-screen buttons stand in for the robot's clap and shadow sensors. The
  // microphone can listen for real claps too, once the player turns it on.

  const sensorEl = $('#code-sensor');
  let listening = null; // { kind, done }
  let mic = null;

  function waitSensor(kind, ms) {
    return new Promise((resolve) => {
      const done = (heard) => {
        if (!listening) return;
        clearTimeout(listening.timer);
        clearInterval(listening.tick);
        listening = null;
        sensorEl.hidden = true;
        resolve(heard);
      };
      const t0 = Date.now();
      listening = { kind, done, timer: setTimeout(() => done(false), ms) };
      const isClap = kind === 'CLAP';
      sensorEl.innerHTML = '<div class="code-sensor-box">' +
        '<button class="btn code-sense" type="button"><span class="piece big">' + pieceSvg({ t: kind }) + '</span>' +
        '<span class="code-sense-word">' + tr(isClap ? 'code.clapNow' : 'code.shadowNow') + '</span></button>' +
        '<div class="code-sense-side"><span class="code-timer"><i></i></span>' +
        (mediaSupported()
          ? (isClap
            ? '<button class="icon-btn code-mic' + (mic ? ' on' : '') + '" type="button" aria-pressed="' + Boolean(mic) + '" aria-label="' + tr('code.mic') + '" title="' + tr('code.mic') + '">' + icon.mic + '</button>'
            : '<button class="icon-btn code-cam' + (eye ? ' on' : '') + '" type="button" aria-pressed="' + Boolean(eye) + '" aria-label="' + tr('code.cam') + '" title="' + tr('code.cam') + '">' + icon.camera + '</button>')
          : '') +
        '</div></div>';
      sensorEl.hidden = false;
      const bar = sensorEl.querySelector('.code-timer i');
      listening.tick = setInterval(() => { bar.style.width = Math.max(0, 100 - ((Date.now() - t0) / ms) * 100) + '%'; }, 100);
      sensorEl.querySelector('.code-sense').addEventListener('click', () => done(true));
      const micBtn = sensorEl.querySelector('.code-mic');
      if (micBtn) micBtn.addEventListener('click', () => toggleMic());
      const camBtn = sensorEl.querySelector('.code-cam');
      if (camBtn) camBtn.addEventListener('click', () => toggleCamera());
      if (eye && !isClap) sensorEl.querySelector('.code-sense-side').insertAdjacentHTML('beforeend', meterHtml);
      say(tr(isClap ? 'code.clapNow' : 'code.shadowNow'));
    });
  }
  function stopListening() { if (listening) listening.done(false); }

  // The microphone hears claps, and the camera sees a shadow (a hand over
  // it). Both are worked out on this device: nothing is sent anywhere.
  const mediaSupported = () => Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  async function toggleMic() {
    if (mic) {
      mic.stream.getTracks().forEach((tk) => tk.stop());
      cancelAnimationFrame(mic.raf);
      mic = null;
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } });
        const AC = window.AudioContext || window.webkitAudioContext;
        const ac = new AC();
        const analyser = ac.createAnalyser();
        analyser.fftSize = 1024;
        ac.createMediaStreamSource(stream).connect(analyser);
        mic = { stream, analyser, buf: new Float32Array(analyser.fftSize), quiet: 0.02, last: 0 };
        const listen = () => {
          if (!mic) return;
          mic.analyser.getFloatTimeDomainData(mic.buf);
          let peak = 0, sum = 0;
          for (const v of mic.buf) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
          const rms = Math.sqrt(sum / mic.buf.length);
          // A clap is a sudden loud spike well above the room's usual noise.
          if (peak > 0.5 && rms > mic.quiet * 6 && Date.now() - mic.last > 400) {
            mic.last = Date.now();
            if (listening && listening.kind === 'CLAP') listening.done(true);
          }
          mic.quiet = mic.quiet * 0.98 + Math.min(rms, 0.1) * 0.02;
          mic.raf = requestAnimationFrame(listen);
        };
        listen();
      } catch (e) {
        hmm(tr('code.micNo'));
      }
    }
    document.querySelectorAll('.code-mic').forEach((b) => {
      b.classList.toggle('on', Boolean(mic));
      b.setAttribute('aria-pressed', String(Boolean(mic)));
    });
  }
  $('#code-mic').addEventListener('click', () => { sfx.tap(); toggleMic(); });

  // The camera as a light sensor, like the robot's lights measuring light.
  // The picture is never shown or kept: a few times a second it is shrunk to
  // a tiny grid, and only two numbers are read from it, how bright it is and
  // how much detail it has. A hand over the camera makes it darker, or (when
  // the camera brightens itself) flat and blurry, so either counts as a shadow.
  // The prompt shows a light meter instead of the picture.
  let eye = null;
  const meterHtml = '<span class="code-light" aria-hidden="true"><i></i><b></b></span>';
  const SHADOW_AT = 0.65; // darker than this share of the usual light
  async function toggleCamera() {
    if (eye) {
      eye.stream.getTracks().forEach((tk) => tk.stop());
      clearInterval(eye.tick);
      eye.video.remove();
      eye = null;
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 160, height: 120 } });
        const video = document.createElement('video');
        video.className = 'code-cam-hidden';
        video.muted = true;
        video.playsInline = true;
        video.setAttribute('playsinline', '');
        video.srcObject = stream;
        document.body.appendChild(video);
        await video.play().catch(() => {});
        const c = document.createElement('canvas');
        c.width = 16; c.height = 12;
        const g = c.getContext('2d', { willReadFrequently: true });
        eye = { stream, video, usual: null, usualDetail: null, dark: 0, frames: 0 };
        eye.tick = setInterval(() => {
          if (!eye || video.readyState < 2) return;
          g.drawImage(video, 0, 0, c.width, c.height);
          const px = g.getImageData(0, 0, c.width, c.height).data;
          const n = px.length / 4;
          let sum = 0, sq = 0;
          for (let k = 0; k < px.length; k += 4) {
            const v = px[k] * 0.3 + px[k + 1] * 0.59 + px[k + 2] * 0.11;
            sum += v; sq += v * v;
          }
          const light = sum / n;
          const detail = Math.sqrt(Math.max(0, sq / n - light * light));
          eye.frames++;
          if (eye.usual == null) { eye.usual = light; eye.usualDetail = detail; }
          const ratio = light / Math.max(eye.usual, 1);
          const flat = detail / Math.max(eye.usualDetail, 1);
          const shadow = eye.frames > 3 && (light < 20 || ratio < SHADOW_AT || (flat < 0.45 && ratio < 0.95));
          eye.dark = shadow ? eye.dark + 1 : 0;
          // The usual level follows slow changes in the room, but not a shadow.
          if (!shadow) {
            eye.usual = eye.usual * 0.9 + light * 0.1;
            eye.usualDetail = eye.usualDetail * 0.9 + detail * 0.1;
          }
          // The meter: how much light gets in, with a mark where shadow starts.
          const level = shadow ? Math.min(ratio, flat, SHADOW_AT) * 0.8 : Math.min(1, ratio);
          sensorEl.querySelectorAll('.code-light i').forEach((el) => { el.style.width = Math.round(level * 100) + '%'; });
          sensorEl.querySelectorAll('.code-light').forEach((el) => el.classList.toggle('dark', shadow));
          if (eye.dark >= 2 && listening && listening.kind === 'SHADOW') listening.done(true);
        }, 120);
        const side = sensorEl.querySelector('.code-sense-side');
        if (listening && listening.kind === 'SHADOW' && side && !side.querySelector('.code-light')) side.insertAdjacentHTML('beforeend', meterHtml);
      } catch (e) {
        hmm(tr('code.camNo'));
      }
    }
    sensorEl.querySelectorAll('.code-light').forEach((el) => { if (!eye) el.remove(); });
    document.querySelectorAll('.code-cam').forEach((b) => {
      b.classList.toggle('on', Boolean(eye));
      b.setAttribute('aria-pressed', String(Boolean(eye)));
    });
  }
  $('#code-cam').addEventListener('click', () => { sfx.tap(); toggleCamera(); });
  // Leaving the screen turns both off.
  function sensorsOff() {
    if (mic) toggleMic();
    if (eye) toggleCamera();
  }

  // ---------- Running a program ----------

  let run = null; // { stop, stepping, gate, moves, bumping, at }
  const sleep = (ms) => new Promise((res) => {
    const t = setTimeout(res, ms);
    if (run) run.wake = () => { clearTimeout(t); res(); };
  });

  // Every piece to run, in order: loops are unrolled, one item per piece.
  function* plan(list) {
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.t === 'LOOP') {
        const { end, stop } = loopEnd(list, i);
        for (let round = 1; round <= p.n; round++) {
          yield { i, p, loop: { at: i, round, of: p.n }, mark: true };
          for (let j = i + 1; j < stop; j++) yield { i: j, p: list[j], loop: { at: i, round, of: p.n } };
          if (end >= 0) yield { i: end, p: list[end], loop: { at: i, round, of: p.n }, mark: true };
        }
        i = end >= 0 ? end : stop - 1;
      } else if (p.t === 'END') yield { i, p, bug: 'end' };
      else yield { i, p };
    }
  }

  // Lights up the piece running now (and the loop's round, like "2/4").
  function mark(i, row, loop) {
    const box = row ? rowEl(row) : screen;
    box.querySelectorAll('.cpiece.running').forEach((el) => el.classList.remove('running'));
    if (!row || row === 'main') programEl.querySelectorAll('.code-band .round').forEach((el) => el.remove());
    if (i == null) return;
    const el = rowEl(row).querySelector('.cpiece[data-row="' + row + '"][data-i="' + i + '"]');
    if (el) {
      el.classList.add('running');
      el.classList.remove('done');
    }
    if (loop) {
      const band = programEl.querySelector('.code-band[data-at="' + loop.at + '"]');
      if (band) {
        const tag = document.createElement('span');
        tag.className = 'round';
        tag.textContent = loop.round + '/' + loop.of;
        band.appendChild(tag);
      }
    }
  }
  function markDone(i, row) {
    const el = rowEl(row).querySelector('.cpiece[data-row="' + row + '"][data-i="' + i + '"]');
    if (el) el.classList.add('done');
  }
  function clearMarks() {
    screen.querySelectorAll('.cpiece.done, .code-branch.picked, .code-branch.off').forEach((el) => el.classList.remove('done', 'picked', 'off'));
  }

  // A program problem: one signal, a curious "hmm" and a "?" (never a sad face).
  async function bug(text) {
    bubble = text || true;
    hmm(text);
    if (run) run.stop = true;
  }

  async function oneMove(cmd) {
    if (run.moves >= MAX_MOVES) { await bug(tr('code.bug.moves')); return false; }
    // A real Roversa that reports each move ("moves"): wait until it has
    // done this one, so the screen stays in step, and bump where it bumped.
    const real = run.real;
    if (real && real.moves) {
      const how = await ROBOT.waitMove(run.moves++, 30000);
      if (run.stop || how === null) return false;
      if (how === 'rule') { await followBumps(real); return !run.stop; }
      if (how === 'bump') { run.bumpedOut = true; sfx.bump(); await wiggle(); return !run.stop; }
    } else run.moves++;
    if (cmd === 'L' || cmd === 'R') {
      const d = cmd === 'L' ? -1 : 1;
      robot.dir = (robot.dir + d + 4) % 4;
      sfx.turn();
      await tween({ ang: robot.ang + (d * Math.PI) / 2 }, TURN_MS);
      return true;
    }
    const d = cmd === 'F' ? robot.dir : (robot.dir + 2) % 4;
    const nx = robot.x + E.DX[d], ny = robot.y + E.DY[d];
    if ((walls() && !inMap(nx, ny)) || obstacleAt(nx, ny)) {
      await bumped();
      return !run.stop;
    }
    robot.x = nx; robot.y = ny;
    sfx.move();
    await tween({ rx: nx, ry: ny }, MOVE_MS);
    route.push({ x: nx, y: ny });
    return true;
  }

  // Roversa bumps into a wall or an obstacle: it stays put, and at Level 4
  // the "When Roversa bumps" rule runs, then the program carries on.
  async function bumped() {
    sfx.bump();
    await wiggle();
    if (!bumpOn() || !state.bump.length || run.bumping) return;
    run.bumping = true;
    animateLeds(FRAMES.BUMP);
    await sleep(700);
    restoreLeds();
    for (let k = 0; k < state.bump.length && !run.stop; k++) {
      mark(k, 'bump');
      await doPiece(state.bump[k]);
      markDone(k, 'bump');
      await sleep(PAUSE_MS);
    }
    mark(null, 'bump');
    bumpEl.querySelectorAll('.cpiece.done').forEach((el) => el.classList.remove('done'));
    run.bumping = false;
  }

  // With a real Roversa connected, the robot plays the sounds and tunes, so
  // the screen stays quiet (it waits for the robot instead).
  async function playSound(id, times) {
    if (run && run.real) return;
    for (let k = 0; k < (times || 1) && !run.stop; k++) await sleep(playOne(id) + 120);
    if (run.stop) stopSound();
  }

  async function doPiece(p) {
    switch (p.t) {
      case 'F': case 'B': case 'L': case 'R':
        for (let k = 0; k < (p.n || 1) && !run.stop; k++) {
          if (!(await oneMove(p.t))) break;
          if (k < p.n - 1) await sleep(PAUSE_MS / 2);
        }
        return;
      case 'BEEP': await playSound('beep', p.n); return;
      // Stop ends the whole program here, like pressing Stop on the robot:
      // in the bump rule it means "after a bump, stop" instead of carrying on.
      case 'STOP': run.stop = true; run.finished = true; return;
      case 'SOUND': await playSound(p.snd, p.n); return;
      // A tune plays without changing the lights.
      case 'MUSIC':
        if (run.real) return;
        for (const k of p.notes || []) {
          if (run.stop) return;
          await sleep(playNotes([[NOTE[k], 0.32]], 'triangle', 0.2));
        }
        return;
      case 'LOOK': showPicture(PICTURES[p.pic] || PICTURES.heart); await sleep(500); return;
      case 'DRAW': showPicture(p.draw || BLANK); await sleep(500); return;
      // Waiting leaves the display alone: a picture may be showing.
      case 'WAIT': await sleep(p.n * 1000); return;
      case 'CLAP': case 'SHADOW': {
        animateLeds(FRAMES[p.t]);
        // A real Roversa listens with its own sensors: wait until it has.
        if (run.real) {
          run.sensor = p.t;
          run.limit = p.limit || 20;
          await ROBOT.waitItemDone(run.ri, run.limit * 1000 + 15000);
          restoreLeds();
          return;
        }
        const heard = await waitSensor(p.t, (p.limit || 20) * 1000);
        restoreLeds();
        if (!heard && !run.stop) await bug(tr(p.t === 'SHADOW' ? 'code.bug.noShadow' : 'code.bug.noClap'));
        return;
      }
      case 'IF': {
        animateLeds(FRAMES[p.sensor]);
        const real = run.real;
        // A real Roversa listens and says which branch it runs (PICK).
        const heard = real
          ? await ROBOT.waitPick(real.picks++, (p.limit || 20) * 1000 + 15000)
          : await waitSensor(p.sensor, (p.limit || 20) * 1000);
        restoreLeds();
        if (run.stop || heard === null) return;
        // This If's branches show under the algorithm: the one that runs
        // lights up piece by piece, the other is dimmed.
        const row = heard ? 'then' : 'else';
        openIf = p;
        renderBranches();
        branchBox.querySelectorAll('.code-branch').forEach((b, k) => {
          b.classList.toggle('picked', (k === 0) === heard);
          b.classList.toggle('off', (k === 0) !== heard);
        });
        say(tr(heard ? 'code.if' : 'code.else'));
        const list = p[row] || [];
        for (let j = 0; j < list.length && !run.stop; j++) {
          await branchStep(real);
          if (run.stop) break;
          mark(j, row);
          say(pieceName(list[j]));
          await doPiece(list[j]);
          if (!run.stop || run.finished) markDone(j, row);
          await sleep(PAUSE_MS);
        }
        mark(null, row);
        return;
      }
      default:
    }
  }

  // Before each piece of an If's branch: in step mode a step of its own,
  // and with a real Roversa that runs If / Else ("ifelse"), the robot's
  // next piece (its own STEP line, and its PAUSE in step mode). Firmware
  // before If / Else runs a one-piece branch inside the If, with no line.
  async function branchStep(real) {
    if (real && !real.ifelse) return;
    if (run.stepping) {
      await new Promise((res) => { run.gate = res; });
      run.gate = null;
      if (run.stop) return;
    }
    if (!real) return;
    run.extra++;
    run.ri++;
    if (real.stepMode) {
      do await ROBOT.waitPause(run.ri - 1, 30000, real.bumpsShown);
      while (await followBumps(real) && !run.stop);
      if (run.stop) return;
      if (run.stepping) ROBOT.next();
      else { ROBOT.resume(); real.stepMode = false; }
    }
    do await ROBOT.waitItem(run.ri, 30000, real.bumpsShown);
    while (await followBumps(real) && !run.stop);
  }

  // ---------- Running on a real Roversa ----------

  // A piece as the robot's step (roversa-firmware BleLink.h), or null.
  const lightsHex = (rows) => parseInt(rows.join('').replace(/#/g, '1').replace(/\./g, '0'), 2).toString(16).toUpperCase().padStart(7, '0');
  function robotStep(p) {
    switch (p.t) {
      case 'F': case 'B': case 'L': case 'R': return p.t + (p.n || 1);
      case 'BEEP': return 'E' + (p.n || 1);
      case 'LOOP': return 'O' + p.n;
      case 'END': return 'N';
      case 'WAIT': return 'W' + p.n;
      case 'SOUND': return 'S' + p.snd + ',' + (p.n || 1);
      case 'LOOK': return 'P' + lightsHex(PICTURES[p.pic] || PICTURES.heart);
      case 'DRAW': return 'P' + lightsHex(p.draw || BLANK);
      case 'STOP': return 'X';
      case 'MUSIC': return p.notes && p.notes.length ? 'T' + p.notes.slice(0, 8).join('') : 'Z';
      case 'CLAP': return 'C' + (p.limit || 20);
      case 'SHADOW': return 'H' + (p.limit || 20);
      default: return null;
    }
  }
  // A piece as its robot steps: a yes or no is three (itself, its yes side
  // and its no side, Z for nothing).
  function robotSteps(p) {
    if (p.t !== 'IF') return [robotStep(p)];
    const q = 'Q' + (p.sensor === 'SHADOW' ? 'H' : 'C') + (p.limit || 20);
    const a = p.then || [], b = p.else || [];
    // If / Else (#148): the branch lengths, then the branches' steps.
    if (ROBOT && ROBOT.info && ROBOT.info.caps.includes('ifelse')) return [q + ',' + a.length + ',' + b.length].concat(a.map(robotStep), b.map(robotStep));
    // Older firmware: one step for each branch, Z for nothing.
    return [q, a[0] ? robotStep(a[0]) : 'Z', b[0] ? robotStep(b[0]) : 'Z'];
  }

  // ---------- Algorithms as text (the ?test panel, js/code-tests.js) ----------
  // One line in the robot's step codes (roversa-firmware #46), with names
  // for pictures and sounds, and drawings as MakeCode's grid: "F3 R1 F1", "O3 Pheart W1 PheartSmall W1 N",
  // "QC20 (F2 Pheart) (B1 Ssad)" (If / Else: clap, then the if branch and
  // the else branch in brackets, () for nothing; "QC20 F1 E1", one piece
  // each with Z for nothing, also works).
  // Everything after "|" is the bump rule: "F3 E1 | B1 Sgiggle".
  // A count of 1 can be left out, and so can a sound's ",1".
  const findId = (ids, name) => ids.find((id) => id.toLowerCase() === name.toLowerCase());
  const hexRows = (h) => parseInt(h, 16).toString(2).padStart(25, '0').replace(/1/g, '#').replace(/0/g, '.').match(/.{5}/g);
  function pieceFromText(tok, level) {
    const m = /^([A-Z])(.*)$/i.exec(tok);
    if (!m) return null;
    const op = m[1].toUpperCase(), rest = m[2];
    const num = (lo, hi, dflt) => {
      if (rest === '' && dflt != null) return dflt;
      const n = /^\d{1,2}$/.test(rest) ? Number(rest) : NaN;
      return n >= lo && n <= hi ? n : null;
    };
    const need = (v) => { if (v == null) throw new Error(tr('code.test.bad', { tok })); return v; };
    if (MOVES.includes(op)) return { t: op, n: need(num(1, 9, 1)) };
    // Beep is its own piece at Level 1 and one of the sounds after that.
    if (op === 'E') return level === 1 ? { t: 'BEEP', n: need(num(1, 9, 1)) } : { t: 'SOUND', snd: 'beep', n: need(num(1, 9, 1)) };
    if (op === 'O') return { t: 'LOOP', n: need(num(2, 9)) };
    if (op === 'N' && !rest) return { t: 'END' };
    if (op === 'W') return { t: 'WAIT', n: need(num(1, 9)) };
    if (op === 'X' && !rest) return { t: 'STOP' };
    if (op === 'Z' && !rest) return { t: 'Z' };
    if (op === 'S') {
      const [name, times] = rest.split(',');
      const snd = need(findId(SOUND_IDS, name || ''));
      const n = need(times == null ? 1 : /^[1-9]$/.test(times) ? Number(times) : null);
      return level === 1 && snd === 'beep' ? { t: 'BEEP', n } : { t: 'SOUND', snd, n };
    }
    if (op === 'P') {
      // A drawing as MakeCode's show leds grid, rows split by "/"
      // (P.#.#./#####/#####/.###./..#..), or as 7 hex digits (the robot's code).
      const rows = rest.split('/');
      if (rows.length === 5 && rows.every((r) => /^[#.]{5}$/.test(r))) return { t: 'DRAW', draw: rows };
      if (/^[0-9A-F]{7}$/i.test(rest) && parseInt(rest, 16) < 1 << 25) return { t: 'DRAW', draw: hexRows(rest) };
      return { t: 'LOOK', pic: need(findId(PICTURE_IDS.filter((id) => !/^(CLAP|SHADOW|BUMP)$/.test(id)), rest)) };
    }
    if (op === 'T') return { t: 'MUSIC', notes: need(/^[0-7]{1,8}$/.test(rest) ? rest.split('').map(Number) : null) };
    if (op === 'C' || op === 'H') return { t: op === 'C' ? 'CLAP' : 'SHADOW', limit: need(num(1, 30)) };
    if (op === 'Q') {
      const q = /^([CH])(\d{1,2})$/i.exec(rest);
      const limit = q && Number(q[2]) >= 1 && Number(q[2]) <= 30 ? Number(q[2]) : null;
      need(limit);
      return { t: 'IF', sensor: q[1].toUpperCase() === 'H' ? 'SHADOW' : 'CLAP', limit };
    }
    throw new Error(tr('code.test.bad', { tok }));
  }
  // Text -> { level, main, bump }. The level is the lowest one that has
  // every piece used. Throws an Error with a message to show.
  function fromText(text) {
    const [mainText, ruleText] = String(text).split('|');
    const toks = (t) => (t || '').replace(/[()]/g, ' $& ').trim().split(/[\s;]+/).filter(Boolean);
    const levelFor = (list) => list.reduce((lv, p) => Math.max(lv, levelOf(p.t === 'SOUND' && p.snd === 'beep' ? 'BEEP' : p.t) || 1), 1);
    const read = (tokList, lv) => {
      const out = [];
      for (let i = 0; i < tokList.length; i++) {
        if (tokList[i] === '(' || tokList[i] === ')') throw new Error(tr('code.test.bad', { tok: tokList[i] }));
        const p = pieceFromText(tokList[i], lv);
        if (p.t === 'Z') throw new Error(tr('code.test.bad', { tok: tokList[i] }));
        if (p.t === 'IF') {
          // A branch: pieces in brackets, or one piece (Z for nothing).
          const branch = () => {
            const tok = tokList[++i];
            if (tok == null) throw new Error(tr('code.test.sides'));
            const one = (t) => {
              const q = pieceFromText(t, lv);
              if (q.t !== 'Z' && !BRANCH.includes(q.t)) throw new Error(tr('code.test.sides'));
              return q;
            };
            if (tok !== '(') { const q = one(tok); return q.t === 'Z' ? [] : [q]; }
            const list = [];
            while (tokList[++i] !== ')') {
              if (tokList[i] == null || tokList[i] === '(') throw new Error(tr('code.test.sides'));
              const q = one(tokList[i]);
              if (q.t !== 'Z') list.push(q);
            }
            return list;
          };
          p.then = branch();
          p.else = branch();
        }
        out.push(p);
      }
      return out;
    };
    // Read once to find the level, then again so Beep comes out right.
    const rule = ruleText == null ? null : toks(ruleText);
    const level = rule ? 4 : levelFor(read(toks(mainText), 2));
    const main = read(toks(mainText), level);
    const bump = rule ? read(rule, level) : null;
    if (bump && bump.some((p) => !SIMPLE.includes(p.t))) throw new Error(tr('code.bug.bumpOnly'));
    const inIfs = main.reduce((n, p) => n + (p.t === 'IF' ? p.then.length + p.else.length : 0), 0);
    if (main.length + inIfs + (bump ? bump.length : 0) > MAX_PIECES) throw new Error(tr('code.bug.full'));
    return { level, main, bump };
  }
  function pieceText(p) {
    if (!p) return 'Z';
    if (p.t === 'LOOK') return 'P' + p.pic;
    if (p.t === 'DRAW') return 'P' + (p.draw || BLANK).join('/');
    if (p.t === 'SOUND' && p.snd === 'beep') return 'E' + (p.n || 1);
    if (p.t === 'SOUND') return 'S' + p.snd + ((p.n || 1) > 1 ? ',' + p.n : '');
    return robotStep(p);
  }
  // The level's algorithm (and bump rule) as text.
  function toText() {
    const branch = (list) => '(' + (list || []).map(pieceText).join(' ') + ')';
    const main = prog().map((p) => (p.t === 'IF' ? ['Q' + (p.sensor === 'SHADOW' ? 'H' : 'C') + (p.limit || 20), branch(p.then), branch(p.else)].join(' ') : pieceText(p))).join(' ');
    return bumpOn() ? main + ' | ' + state.bump.map(pieceText).join(' ') : main;
  }
  // Puts an algorithm from text on the screen, at its level.
  function loadText(text) {
    if (run) throw new Error(tr('code.test.busy'));
    const got = fromText(text);
    state.level = got.level;
    state.programs[got.level] = got.main;
    if (got.level >= 4) state.bump = got.bump;
    target = 'main';
    save();
    resetRobot();
    clearMarks();
    renderAll();
    return got;
  }

  // The pieces in the algorithm (and bump rule) that the robot can't run.
  function unsupported() {
    const bad = [];
    prog().forEach((p, i) => { if (!robotCan(p)) bad.push({ row: 'main', i }); });
    if (bumpOn() && state.bump.length) {
      if (!robotCan({ t: 'BUMP' })) bad.push({ row: 'bumphead', i: -1 });
      else state.bump.forEach((p, i) => { if (!robotCan(p)) bad.push({ row: 'bump', i }); });
    }
    return bad;
  }

  // How many of the robot's program slots (cmdmax in its HELLO) the
  // algorithm and bump rule take. Firmware 3.2 keeps one letter per move,
  // so F9 takes 9; newer firmware one slot per step, and a yes/no piece 3.
  function robotSize(list) {
    if (!ROBOT.info.caps.includes('steps')) return list.reduce((n, p) => n + (p.n || 1), 0);
    return list.flatMap(robotSteps).length + (bumpOn() && state.bump.length ? state.bump.length : 0);
  }

  function robotNote(text, kind) {
    robotNoteEl.hidden = !text;
    robotNoteEl.textContent = text || '';
    robotNoteEl.classList.toggle('bad', kind === 'bad');
    robotNoteEl.classList.toggle('good', kind === 'good');
  }

  // The robot can't run some pieces: the bug signal over them, and a
  // pop-up for the teacher: run on the screen only, or take them out.
  function refuse(bad, stepping, why) {
    hmm();
    renderAll();
    bad.forEach(({ row, i }) => {
      const el = screen.querySelector('.cpiece[data-row="' + row + '"][data-i="' + i + '"]');
      if (el) el.classList.add('nobot-flash');
    });
    const name = ROBOT.info.name;
    popBox.innerHTML = '<h3 class="code-pop-h">?</h3><p class="code-pop-text"></p><div class="code-pop-acts code-pop-wide">' +
      '<button class="btn blue code-screen-only" type="button"></button>' +
      (bad.length ? '<button class="btn gray code-take-out" type="button"></button>' : '') + '</div>';
    popBox.querySelector('.code-pop-text').textContent = tr(why || (bad.length ? 'code.robot.update' : 'code.robot.stepUpdate'), { name });
    popBox.querySelector('.code-screen-only').textContent = tr('code.robot.screenOnly');
    pop.hidden = false;
    popClose = () => { pop.hidden = true; popClose = null; renderAll(); };
    popBox.querySelector('.code-screen-only').addEventListener('click', () => { sfx.tap(); popClose(); start(stepping, true); });
    const out = popBox.querySelector('.code-take-out');
    if (out) {
      out.textContent = tr('code.robot.takeOut');
      out.addEventListener('click', () => {
        sfx.remove();
        if (bad.some((b) => b.row === 'bumphead')) { state.bump = null; target = 'main'; }
        bad.filter((b) => b.row === 'bump' && state.bump).reverse().forEach((b) => state.bump.splice(b.i, 1));
        bad.filter((b) => b.row === 'main').reverse().forEach((b) => prog().splice(b.i, 1));
        save();
        popClose();
      });
    }
  }

  // Sends the algorithm to the robot and starts it. Returns how the screen
  // follows it, or null (the screen then drives on its own).
  async function sendToRobot(list, stepping) {
    try {
      if (ROBOT.info.caps.includes('steps')) {
        const rule = bumpOn() && state.bump.length ? state.bump.map(robotStep) : [];
        await ROBOT.runSteps(list.flatMap(robotSteps), { step: stepping, rule });
        robotNote(null);   // a too-dark note from the last run
        return { steps: true, stepMode: stepping, picks: 0, bumpsShown: 0, moves: ROBOT.info.caps.includes('moves'), ifelse: ROBOT.info.caps.includes('ifelse') };
      }
      // Firmware 3.2: moves only, one letter per move.
      const first = [];
      const letters = [];
      list.forEach((p, i) => { first[i] = letters.length; for (let k = 0; k < (p.n || 1); k++) letters.push(p.t); });
      await ROBOT.start(letters);
      return { first };
    } catch (e) {
      console.warn('Roversa robot', e);
      robotNote(tr('robot.failed'), 'bad');
      return null;
    }
  }

  // Holds the screen until the robot has started the same piece (the k-th
  // piece of the run), so the robot leads and the screen follows.
  async function keepUp(real, k, it) {
    if (!real.steps) { await ROBOT.waitStep(real.first[it.i], 30000); return; }
    do await ROBOT.waitItem(k, 30000, real.bumpsShown);
    while (await followBumps(real) && !run.stop);
  }

  // The robot reported a bump (BUMP): the screen shows it and runs the bump
  // rule along with the robot, one rule piece per BSTEP, until BACK. Gives
  // true if it showed any.
  async function followBumps(real) {
    if (!real.steps || ROBOT.bumps <= real.bumpsShown) return false;
    while (ROBOT.bumps > real.bumpsShown && !run.stop) {
      const e = real.bumpsShown++;
      sfx.bump();
      await wiggle();
      run.bumping = true;
      animateLeds(FRAMES.BUMP);
      await sleep(700);
      restoreLeds();
      const rule = state.bump || [];
      for (let k = 0; k < rule.length && !run.stop; k++) {
        if (!(await ROBOT.waitBumpStep(e, k, 60000))) break;
        mark(k, 'bump');
        await doPiece(rule[k]);
        markDone(k, 'bump');
      }
      if (!run.stop) await ROBOT.waitBack(e, 60000);
      mark(null, 'bump');
      bumpEl.querySelectorAll('.cpiece.done').forEach((el) => el.classList.remove('done'));
      run.bumping = false;
    }
    return true;
  }

  if (ROBOT) {
    ROBOT.on('message', (ev) => {
      const real = run && run.real;
      if (!real) return;
      if (ev.kind === 'BUG') { real.bug = ev.arg; real.dark = ev.args[2] === 'DARK'; }
      // A shadow If that saw no light at all (PICK,N,DARK): say why it ran
      // its Else branch.
      if (ev.kind === 'PICK' && ev.args[2] === 'DARK') robotNote(tr('code.robot.darkIf'));
      if (ev.kind === 'STOPPED') {
        real.stopped = true;
        // The robot stopped by itself (its Stop button, a bump, a bug):
        // the screen stops there too.
        if (!run.stop) {
          // Neither a bug nor a bump: the robot's own Stop button.
          if (!real.bug && !run.bumpedOut) run.userStop = true;
          if (real.bug && !bubble) {
            // TIMEOUT,DARK: a shadow wait that read no light at all.
            bug(real.bug === 'TIMEOUT' ? tr(real.dark ? 'code.bug.tooDark' : run.sensor === 'SHADOW' ? 'code.bug.noShadow' : 'code.bug.noClap')
              : tr(real.bug === 'MOVES' ? 'code.bug.moves' : 'code.bug.end'));
          }
          stop();
        }
      }
    });
    ROBOT.on('change', (on) => {
      if (!on && run && run.real) { stop(); robotNote(tr('robot.disconnected'), 'bad'); }
      if (on) robotNote(null);
      if (on) sensorsOff();
      if (screen.classList.contains('active')) { resetRobot(); renderAll(); }
    });
    ROBOT.on('lock', (ev) => {
      if (ev.state === 'wait') robotNote(tr('robot.lock.press', { name: ev.name }));
      else if (ev.state === 'ok') robotNote(null);
    });
    document.addEventListener('roversa:robot-note', (e) => {
      const res = e.detail;
      robotNote(res && res.text, res && (res.ok ? 'good' : 'bad'));
    });
  }

  async function start(stepping, screenOnly) {
    if (run) return;
    const list = prog();
    if (!list.length) { hmm(); return; }
    let real = null;
    if (linked() && !screenOnly) {
      const bad = unsupported();
      // Step mode needs firmware that can pause after each piece.
      if (bad.length || (stepping && !ROBOT.info.caps.includes('steps'))) { refuse(bad, stepping); return; }
      if (robotSize(list) > ROBOT.info.maxSteps) { refuse([], stepping, 'code.robot.tooLong'); return; }
      run = { starting: true };
      real = await sendToRobot(list, stepping);
      run = null;
    }
    bubble = null;
    resetRobot();
    clearMarks();
    run = { stop: false, stepping, gate: null, moves: 0, bumping: false, at: -1, real, extra: 0, ri: 0 };
    if (!state.view) screen.classList.add('code-peek');
    renderButtons();
    const items = [...plan(list)];
    for (let k = 0; k < items.length && !run.stop; k++) {
      const it = items[k];
      // The robot's piece number: Ifs' branch pieces come in between.
      const ri = run.ri = k + run.extra;
      if (run.stepping && k > 0) {
        await new Promise((res) => { run.gate = res; });
        run.gate = null;
        if (run.stop) break;
      }
      // Step mode on the robot: it waits after each piece. Once it has,
      // run the next one, or (Go pressed while stepping) carry on without
      // pausing. (NEXT before the robot is waiting would be refused.)
      if (k > 0 && real && real.stepMode) {
        do await ROBOT.waitPause(ri - 1, 30000, real.bumpsShown);
        while (await followBumps(real) && !run.stop);
        if (run.stop) break;
        if (run.stepping) ROBOT.next();
        else { ROBOT.resume(); real.stepMode = false; }
      }
      if (real) {
        await keepUp(real, ri, it);
        if (run.stop) break;
      }
      run.at = it.i;
      mark(it.i, 'main', it.loop);
      if (it.bug === 'end') { await bug(tr('code.bug.end')); break; }
      if (!it.mark) {
        say(pieceName(it.p));
        await doPiece(it.p);
        if (MOVES.includes(it.p.t) && !run.stop) dots.push({ x: robot.x, y: robot.y });
      } else {
        // A new round of a loop starts with its pieces lit again.
        if (it.p.t === 'LOOP') {
          const band = programEl.querySelector('.code-band[data-at="' + it.i + '"]');
          if (band) band.querySelectorAll('.cpiece.done').forEach((el) => el.classList.remove('done'));
        }
        await sleep(250);
      }
      if (!run.stop || run.finished) markDone(it.i, 'main');
      await sleep(PAUSE_MS);
    }
    // The robot is slower than the screen: wait for it to finish.
    if (real && linked()) {
      if (run.stop && !run.finished && !real.stopped) ROBOT.stop();
      do await ROBOT.waitDone(60000, real.bumpsShown);
      while (await followBumps(real) && !run.stop && !ROBOT.ended);
    }
    const stopped = run.stop && !run.finished;
    const userStop = run.userStop;
    const resetAfter = run.resetAfter;
    mark(null);
    stopListening();
    run = null;
    renderButtons();
    // The lights keep what the algorithm left on them (a picture, or blank),
    // also after a bug or a bump, like on the robot. Stopping it (here or
    // with the robot's Stop button) brings the robot's happy face back
    // (Kim and Tom, 2026-12-20).
    if (userStop) showPicture(PICTURES.smile);
    if (!stopped) sfx.goal();
    if (resetAfter) startOver();
    if (!state.view) setTimeout(() => { if (!run) screen.classList.remove('code-peek'); }, 1500);
  }

  function stop() {
    if (!run || run.starting) return;
    if (run.real && !run.real.stopped && linked()) ROBOT.stop();
    run.stop = true;
    if (run.gate) run.gate();
    if (run.wake) run.wake();
    stopListening();
  }

  $('#code-go').addEventListener('click', () => {
    if (run && !run.stepping) { run.userStop = true; stop(); return; }
    if (run && run.stepping) { run.stepping = false; renderButtons(); if (run.gate) run.gate(); return; }
    sfx.tap();
    start(false);
  });
  $('#code-step').addEventListener('click', () => {
    if (run && run.gate) { run.gate(); return; }
    if (run) return;
    start(true);
  });
  // Back to start puts Roversa back on the start square (trail, dots and
  // lights cleared) and keeps the algorithm; Clear only empties the
  // algorithm (Tom: the two used to overlap, since Go always starts from the
  // start square anyway).
  function emptyAlgorithm() {
    state.programs[state.level] = [];
    if (state.level >= 4) { state.bump = null; target = 'main'; }
    save();
    renderAll();
  }
  function startOver() {
    resetRobot();
    clearMarks();
    renderAll();
  }
  $('#code-reset').addEventListener('click', () => {
    if (run && run.stepping) { run.resetAfter = true; stop(); return; }
    if (run) return;
    sfx.remove();
    startOver();
  });
  $('#code-clear').addEventListener('click', () => {
    if (run) return;
    sfx.remove();
    clearMarks();
    emptyAlgorithm();
  });
  $('#code-eye').addEventListener('click', () => {
    state.view = !state.view;
    save();
    sfx.tap();
    renderAll();
  });
  document.querySelectorAll('[data-code-level]').forEach((b) => b.addEventListener('click', () => {
    if (run) return;
    state.level = Number(b.dataset.codeLevel);
    target = 'main';
    save();
    sfx.tap();
    resetRobot();
    renderAll();
    say(tr('code.level', { n: state.level }));
  }));

  // The Roversa Robot screen's button picture: a Loop puzzle piece.
  const menuIcon = $('#menu-code');
  if (menuIcon) menuIcon.innerHTML = pieceSvg({ t: 'LOOP', n: 3 });

  document.addEventListener('roversa:screen', (e) => {
    if (e.detail === 'code') { resetRobot(); renderAll(); } else { stop(); sensorsOff(); if (popClose) popClose(true); }
  });
  I18N.onChange(() => { if (screen.classList.contains('active')) renderAll(); });
  // A link to #code-quest (or the old #roversa-code) can open this screen
  // before this file has loaded.
  if (screen.classList.contains('active')) { resetRobot(); renderAll(); }

  // For tests.
  globalThis.RoversaCode = { plan, moveTotal, loopEnd, insideLoop, newPiece, upgrade, state, robot, fromText, toText, loadText };
})();
