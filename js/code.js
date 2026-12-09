// Roversa Code: a mode for programming with counts, loops, waits, sounds,
// pictures, tunes and sensors, in three levels (issue #138, design v2).
// This is a web-only prototype: Roversa drives on the screen, sounds play
// through the device's speaker, pictures show on an on-screen copy of the
// robot's 5x5 lights, and on-screen buttons stand in for the clap and shadow
// sensors (the microphone can listen for claps too). Roversa bumps when it
// tries to drive off the board or into a block.
(function () {
  'use strict';

  const SP = globalThis.RoversaSprites;
  const AUDIO = globalThis.RoversaAudio;
  const I18N = globalThis.RoversaI18n;
  const G = globalThis.RoversaGame;
  const E = globalThis.RoversaEngine;
  const tr = I18N.tr;
  const $ = (sel) => document.querySelector(sel);
  const screen = $('#screen-code');
  if (!screen || !G) return;

  // ---------- Limits (the same as on the robot) ----------
  const MAX_MOVES = 100; // moves in one run
  const MAX_PIECES = 64; // puzzle pieces in a program (the robot's 64 slots)
  const ALMOST = 10; // "Almost full" shows with this many moves left
  const WAIT_GIVE_UP = 30000; // a wait gives up after 30 seconds
  const CHOICE_MS = 4000; // a yes/no choice listens this long
  const MOVE_MS = 380;
  const TURN_MS = 300;
  const PAUSE_MS = 160;

  // ---------- The puzzle pieces ----------

  const LEVEL_PIECES = {
    1: ['F', 'B', 'L', 'R', 'BEEP'],
    2: ['LOOP', 'END', 'WAIT', 'SOUND', 'LOOK'],
    3: ['CLAP', 'SHADOW', 'BUMP', 'IF', 'MUSIC', 'DRAW'],
  };
  const piecesFor = (lv) => [].concat(...[1, 2, 3].filter((n) => n <= lv).map((n) => LEVEL_PIECES[n]));
  const MOVES = ['F', 'B', 'L', 'R'];
  // Pieces that can go in a yes/no choice or the bump rule: one simple action each.
  const SIMPLE = ['F', 'B', 'L', 'R', 'BEEP', 'SOUND', 'LOOK', 'DRAW', 'MUSIC', 'WAIT'];

  const TEAL = ['#1f9d8a', '#0b5449'];
  const PINK = ['#e0457b', '#8a1f45'];
  const SKY = ['#2c9be0', '#145a87'];
  const GRAY = ['#a19f9f', '#575555'];
  const COLORS = Object.assign({}, G.PIECE_COLORS, {
    BEEP: PINK, SOUND: PINK, MUSIC: PINK,
    LOOK: SKY, DRAW: SKY,
    LOOP: GRAY, END: GRAY,
    WAIT: TEAL, CLAP: TEAL, SHADOW: TEAL, BUMP: TEAL, IF: TEAL,
  });

  // The robot's 5x5 pictures. '#' is a light that is on.
  const PICTURES = {
    heart: ['.#.#.', '#####', '#####', '.###.', '..#..'],
    smile: ['.....', '.#.#.', '.....', '#...#', '.###.'],
    star: ['..#..', '.###.', '#####', '.###.', '.#.#.'],
    arrow: ['..#..', '.###.', '#.#.#', '..#..', '..#..'],
    ghost: ['.###.', '#.#.#', '#####', '#####', '#.#.#'],
    flower: ['.#.#.', '#####', '.###.', '..#..', '.##..'],
  };
  const PICTURE_IDS = Object.keys(PICTURES);
  const BLANK = ['.....', '.....', '.....', '.....', '.....'];
  const BUG_PIC = ['.###.', '#...#', '..##.', '.....', '..#..'];
  // Sensor animations, three frames each, as on the robot (issue #138).
  const SUN = ['#.#.#', '.###.', '#####', '.###.', '#.#.#'];
  const FRAMES = {
    CLAP: [Array(5).fill('#...#'), Array(5).fill('.#.#.'), Array(5).fill('..#..')],
    SHADOW: [SUN, SUN.map((row, y) => [...row].map((c, x) => (x + y <= 2 ? '.' : c)).join('')), ['.....', '.....', '.....', '.....', '....#']],
    BUMP: [['....#', '....#', '##..#', '##..#', '....#'], ['....#', '....#', '.##.#', '.##.#', '....#'], ['....#', '....#', '..###', '..###', '....#']],
  };

  // Sounds: emoji stand in for 8-bit icons for now (as in the mockups).
  const NOTE = [523, 587, 659, 698, 784, 880, 988, 1047]; // C D E F G A B C
  const SOUNDS = {
    party: { icon: '\u{1F389}', notes: [[523, 0.07], [659, 0.07], [784, 0.07], [1047, 0.07], [1319, 0.18]], type: 'square' },
    siren: { icon: '\u{1F6A8}', notes: [[700, 0.18], [950, 0.18], [700, 0.18], [950, 0.18]], type: 'sawtooth', vol: 0.05 },
    dog: { icon: '\u{1F436}', notes: [[420, 0.06], [260, 0.12], [0, 0.1], [420, 0.06], [260, 0.14]], type: 'square' },
    sleep: { icon: '\u{1F4A4}', notes: [[330, 0.3], [277, 0.3], [220, 0.45]], type: 'triangle', vol: 0.14 },
    hello: { icon: '\u{1F44B}', notes: [[523, 0.1], [0, 0.04], [784, 0.24]], type: 'triangle', vol: 0.14 },
    curious: { icon: '❓', notes: [[262, 0.16], [330, 0.28]], type: 'triangle', vol: 0.16 },
  };
  const SOUND_IDS = Object.keys(SOUNDS);
  const BELLS = ['#e8473f', '#f28b2c', '#f5c92e', '#5dbb4a', '#2fb4c6', '#466fc4', '#8e5ac8', '#e0457b'];
  const HMM = [[262, 0.16], [330, 0.28]]; // the curious "hmm" for bugs

  function playNotes(notes, type, vol) {
    AUDIO.play(notes, type || 'square', vol || 0.08);
    return notes.reduce((t, n) => t + n[1], 0) * 1000;
  }
  const sfx = AUDIO.sfx;

  // Pictures on the pieces.
  const spk = '<polygon points="29,18 35,18 44,9 44,39 35,30 29,30"/>';
  const wave = (x, h) => '<path d="M' + x + ',' + (24 - h) + ' Q' + (x + h * 0.6) + ',24 ' + x + ',' + (24 + h) + '" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"/>';
  const grid = (p) => p.map((r, y) => [...r].map((c, x) => '<rect x="' + (31 + x * 6) + '" y="' + (9 + y * 6) + '" width="4.8" height="4.8" rx="1"' + (c === '#' ? '' : ' opacity="0.3"') + '/>').join('')).join('');
  const ICONS = {
    BEEP: spk + wave(50, 6),
    SOUND: spk + wave(50, 6) + wave(56, 11),
    MUSIC: '<ellipse cx="35" cy="37" rx="6" ry="4.6"/><ellipse cx="55" cy="33" rx="6" ry="4.6"/><rect x="39" y="11" width="3.4" height="26"/><rect x="59" y="7" width="3.4" height="26"/><polygon points="39,11 62.4,6 62.4,12 39,17"/>',
    LOOP: '<path d="M55.4,18 A12,12 0 1 1 45,12" fill="none" stroke="currentColor" stroke-width="7"/><polygon points="55,12 43,3 43,21"/>',
    END: '<path d="M57,8 V27 H40" fill="none" stroke="currentColor" stroke-width="7"/><polygon points="26,27 40,15 40,39"/>',
    WAIT: '<circle cx="45" cy="25" r="15" fill="none" stroke="currentColor" stroke-width="4.5"/><path d="M45,25 V15 M45,25 H53" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>',
    IF: '<path d="M45,46 V27 L33,13 M45,27 L57,13" fill="none" stroke="currentColor" stroke-width="5.5" stroke-linejoin="round"/><polygon points="27,7 38,9 31,18"/><polygon points="63,7 52,9 59,18"/>',
    CLAP: '<path d="M44.2,3 C41,3 39.5,6 39,10 L37.5,22 C35.5,24.5 33.5,28 32.5,32 L30.5,40.5 L44.2,40.5 Z"/><path d="M45.8,3 C49,3 50.5,6 51,10 L52.5,22 C54.5,24.5 56.5,28 57.5,32 L59.5,40.5 L45.8,40.5 Z"/><rect x="29" y="40" width="15.5" height="6" rx="2"/><rect x="45.5" y="40" width="15.5" height="6" rx="2"/><g stroke="currentColor" stroke-width="3" stroke-linecap="round"><line x1="31" y1="9" x2="26" y2="6"/><line x1="30" y1="17" x2="25" y2="17"/><line x1="59" y1="9" x2="64" y2="6"/><line x1="60" y1="17" x2="65" y2="17"/></g>',
    SHADOW: '<defs><clipPath id="HALFID"><polygon points="70,0 70,50 20,50"/></clipPath></defs><g clip-path="url(#HALFID)"><g stroke="currentColor" stroke-width="3.6" stroke-linecap="round"><line x1="57.0" y1="24.0" x2="63.0" y2="24.0"/><line x1="53.5" y1="32.5" x2="57.7" y2="36.7"/><line x1="45.0" y1="36.0" x2="45.0" y2="42.0"/><line x1="36.5" y1="32.5" x2="32.3" y2="36.7"/><line x1="33.0" y1="24.0" x2="27.0" y2="24.0"/><line x1="36.5" y1="15.5" x2="32.3" y2="11.3"/><line x1="45.0" y1="12.0" x2="45.0" y2="6.0"/><line x1="53.5" y1="15.5" x2="57.7" y2="11.3"/></g><circle cx="45" cy="24" r="8.5"/></g><line x1="64" y1="5" x2="26" y2="43" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>',
    BUMP: '<rect x="28" y="15" width="18" height="18" rx="2.5"/><rect x="50" y="5" width="5" height="38" rx="2"/><g stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><line x1="44" y1="11" x2="40" y2="4"/><line x1="44" y1="37" x2="40" y2="44"/><line x1="36" y1="10" x2="33" y2="6"/><line x1="36" y1="38" x2="33" y2="42"/></g>',
    DRAW: grid(['#...#', '.#.#.', '..#..', '.#.#.', '#...#']) + '<path d="M56,44 L64,36 L67,39 L59,47 L55,48 Z" stroke="currentColor"/>',
  };

  let uid = 0;
  // A puzzle piece picture. p is { t, n, pic, snd, sensor, draw }.
  function pieceSvg(p) {
    const t = p.t;
    const id = 'cp' + (++uid);
    const [color, dark] = COLORS[t];
    let icon;
    if (t === 'LOOK') icon = grid(PICTURES[p.pic] || PICTURES.heart);
    else if (t === 'DRAW' && p.draw) icon = grid(p.draw);
    else icon = ICONS[t] || G.iconMarkup(t, id);
    icon = icon.split('HALFID').join(id + 'h');
    // A number in the dot under the picture, like a count written on a paper piece.
    const num = (MOVES.includes(t) && p.n > 1) || t === 'LOOP' || t === 'WAIT' ? p.n : null;
    if (num != null) icon = icon.replace(G.DOT, '');
    let badge = '';
    if (num != null) {
      badge = '<circle cx="45" cy="53.3" r="8.6" fill="' + G.ICON_COLOR + '" stroke="' + dark + '" stroke-width="1.6"/>' +
        '<text x="45" y="58" text-anchor="middle" font-family="Open Sans, sans-serif" font-weight="800" font-size="13.5" fill="' + dark + '" stroke="none">' + num + '</text>';
    }
    // A yes/no choice shows the sensor it listens to, small, in the corner.
    let corner = '';
    if (t === 'IF') {
      corner = '<g fill="' + G.ICON_COLOR + '" stroke="' + dark + '" stroke-width="3" paint-order="stroke" transform="translate(41,36) scale(0.4)">' +
        ICONS[p.sensor === 'SHADOW' ? 'SHADOW' : 'CLAP'].split('HALFID').join(id + 'c') + '</g>';
    }
    if (t === 'SOUND') {
      corner = '<text x="62" y="58" font-size="15" text-anchor="middle">' + SOUNDS[p.snd || 'party'].icon + '</text>';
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
    if (MOVES.includes(t)) p.n = 1;
    if (t === 'LOOP') p.n = 2;
    if (t === 'WAIT') p.n = 1;
    if (t === 'SOUND') p.snd = 'party';
    if (t === 'LOOK') p.pic = 'heart';
    if (t === 'DRAW') p.draw = PICTURES.smile.slice();
    if (t === 'MUSIC') p.notes = [0, 2, 4, 7];
    if (t === 'IF') { p.sensor = 'CLAP'; p.yes = { t: 'F', n: 1 }; p.no = { t: 'BEEP' }; }
    return p;
  }

  // Spoken name, like "Forward, 3 times".
  function pieceName(p) {
    const name = tr('code.p.' + p.t);
    if (MOVES.includes(p.t) || p.t === 'LOOP') return p.n > 1 || p.t === 'LOOP' ? tr('code.times', { name, n: p.n }) : name;
    if (p.t === 'WAIT') return tr('code.secs', { name, n: p.n });
    if (p.t === 'SOUND') return name + ': ' + tr('code.snd.' + p.snd);
    if (p.t === 'LOOK') return name + ': ' + tr('code.pic.' + p.pic);
    if (p.t === 'IF') return tr('code.ifSays', { sensor: tr('code.p.' + p.sensor), yes: p.yes ? pieceName(p.yes) : tr('code.nothing'), no: p.no ? pieceName(p.no) : tr('code.nothing') });
    return name;
  }

  // ---------- Saved state ----------

  const KEY = 'roversa-code';
  const state = {
    level: 1,
    view: true,
    programs: { 1: [], 2: [], 3: [] },
    bump: null, // Level 3: the "When Roversa bumps" rule, a list of pieces, or null
    blocks: [], // squares with a block on the board, "x,y"
  };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved) Object.assign(state, saved);
  } catch (e) { /* storage blocked */ }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage blocked */ }
  }
  const prog = () => state.programs[state.level];
  let target = 'main'; // the row new pieces go into: 'main' or 'bump'
  const rowList = (row) => (row === 'bump' ? state.bump : prog());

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
    if (p.t === 'IF') return Math.max(movesOf(p.yes), movesOf(p.no));
    return 0;
  }
  // The most moves a program can make (a yes/no choice counts its longer side).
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

  // ---------- Board ----------
  // The Build anything board: grass with grid lines, the route Roversa drove
  // as a dashed line with a dot where each piece ended. It has edges and
  // blocks here, so Roversa can bump into something.

  const COLS = 7, ROWS = 5;
  const START = { x: 3, y: 2, dir: 0 };
  const T = SP.SIZE;
  const SCALE = 4;
  const S = T * SCALE;
  const board = $('#code-board');
  const bctx = board.getContext('2d');
  board.width = COLS * S;
  board.height = ROWS * S;
  let startPad = null, rocks = {};
  const robot = { x: START.x, y: START.y, dir: START.dir, rx: START.x, ry: START.y, ang: 0, bump: 0, sprite: null };
  let route = [{ x: START.x, y: START.y }];
  let dots = [];
  let bubble = null; // '?' over Roversa after a bug
  const hasBlock = (x, y) => state.blocks.includes(x + ',' + y);

  SP.ready.then(() => {
    robot.sprite = SP.robot();
    startPad = SP.startPad(7);
  });

  function drawBoard(now) {
    requestAnimationFrame(drawBoard);
    if (!screen.classList.contains('active') || !robot.sprite) return;
    const g = bctx;
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#3d8b3d';
    g.fillRect(0, 0, board.width, board.height);
    g.fillStyle = 'rgba(0, 0, 0, 0.2)';
    for (let x = 1; x < COLS; x++) g.fillRect(x * S - 1, 0, 2, board.height);
    for (let y = 1; y < ROWS; y++) g.fillRect(0, y * S - 1, board.width, 2);
    g.drawImage(startPad, START.x * S, START.y * S, S, S);
    state.blocks.forEach((k) => {
      const [x, y] = k.split(',').map(Number);
      if (!rocks[k]) rocks[k] = SP.rock(x * 7 + y * 13 + 3);
      g.drawImage(rocks[k], x * S, y * S, S, S);
    });
    const c = (v) => (v + 0.5) * S;
    g.save();
    g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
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
      g.fillStyle = last ? '#fbbd27' : '#ffffff';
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
  }
  requestAnimationFrame(drawBoard);

  // Tap a square to put a block there or take it away (not while running).
  board.addEventListener('click', (e) => {
    if (run) return;
    const rect = board.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * COLS);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * ROWS);
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return;
    if ((x === START.x && y === START.y) || (x === robot.x && y === robot.y)) return;
    const k = x + ',' + y;
    state.blocks = hasBlock(x, y) ? state.blocks.filter((b) => b !== k) : state.blocks.concat([k]);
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
    Object.assign(robot, { x: START.x, y: START.y, dir: START.dir, rx: START.x, ry: START.y, ang: 0, bump: 0 });
    route = [{ x: START.x, y: START.y }];
    dots = [];
    bubble = null;
    showLeds(SMILE);
  }

  // ---------- The robot's 5x5 lights ----------

  const ledsEl = $('#code-leds');
  ledsEl.innerHTML = Array(25).fill('<i></i>').join('');
  const SMILE = PICTURES.smile;
  let ledAnim = null;
  function showLeds(rows, color) {
    if (ledAnim) { clearInterval(ledAnim); ledAnim = null; }
    const cells = ledsEl.children;
    rows.join('').split('').forEach((ch, i) => { cells[i].className = ch === '#' ? 'lit' : ''; });
    ledsEl.style.setProperty('--lit', color || '#ff4a3a');
  }
  function animateLeds(frames) {
    let k = 0;
    showLeds(frames[0]);
    ledAnim = setInterval(() => {
      k = (k + 1) % frames.length;
      const cells = ledsEl.children;
      frames[k].join('').split('').forEach((ch, i) => { cells[i].className = ch === '#' ? 'lit' : ''; });
    }, 380);
  }
  showLeds(SMILE);

  // ---------- Drawing the program ----------

  const programEl = $('#code-program');
  const bumpBox = $('#code-bump');
  const bumpEl = $('#code-bump-row');
  const poolEl = $('#code-pool');
  const noteEl = $('#code-note');

  function pieceEl(p, row, i) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'piece cpiece';
    el.innerHTML = pieceSvg(p);
    el.setAttribute('aria-label', pieceName(p));
    if (row) { el.dataset.row = row; el.dataset.i = i; }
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
        const wrap = document.createElement('span');
        wrap.className = 'code-if';
        wrap.appendChild(el);
        const sides = document.createElement('span');
        sides.className = 'code-if-sides';
        [['yes', p.yes], ['no', p.no]].forEach(([k, q]) => {
          const s = document.createElement('span');
          s.className = 'code-if-side ' + k;
          s.innerHTML = '<em>' + tr('code.' + k) + '</em>' + (q ? '<span class="mini">' + pieceSvg(q) + '</span>' : '<span class="mini none"></span>');
          sides.appendChild(s);
        });
        wrap.appendChild(sides);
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
    bumpBox.hidden = state.level < 3 || !state.bump;
    bumpEl.innerHTML = '';
    if (state.bump) {
      const head = pieceEl({ t: 'BUMP' }, 'bumphead', -1);
      head.classList.add('bump-head');
      bumpEl.appendChild(head);
      state.bump.forEach((p, i) => bumpEl.appendChild(pieceEl(p, 'bump', i)));
      if (!state.bump.length) {
        const slot = document.createElement('span');
        slot.className = 'code-slot small';
        bumpEl.appendChild(slot);
      }
    }
    programEl.classList.toggle('target', target === 'main' && Boolean(state.bump) && state.level >= 3);
    bumpEl.classList.toggle('target', target === 'bump');
    // "Almost full" only near the limit; there is no move counter.
    const left = MAX_MOVES - moveTotal(list);
    noteEl.hidden = left > ALMOST;
    noteEl.textContent = tr('code.almost', { n: Math.max(0, left) });
  }

  function renderPool() {
    poolEl.innerHTML = '';
    piecesFor(state.level).forEach((t) => {
      const el = pieceEl(newPiece(t));
      el.dataset.add = t;
      el.classList.add('lv' + Object.keys(LEVEL_PIECES).find((n) => LEVEL_PIECES[n].includes(t)));
      poolEl.appendChild(el);
    });
  }

  const icon = {
    go: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"/></svg>',
    step: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5l11 7-11 7z" fill="currentColor"/><rect x="17" y="5" width="3.5" height="14" fill="currentColor"/></svg>',
    reset: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12a6.5 6.5 0 1 0 2-4.7" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><path d="M3.5 3.5v5.5h5.5z" fill="currentColor"/></svg>',
    clear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/></svg>',
    eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/></svg>',
    eyeOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/><path d="M4 20L20 4" stroke="#ff3638" stroke-width="3" stroke-linecap="round"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.5l5 5 10-11" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    undo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6L4 11l5 5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.5 11H14a5.5 5.5 0 0 1 0 11h-2" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/></svg>',
  };

  function renderButtons() {
    const go = $('#code-go');
    go.innerHTML = run && !run.stepping ? icon.stop : icon.go;
    go.classList.toggle('red', Boolean(run && !run.stepping));
    go.classList.toggle('green', !(run && !run.stepping));
    go.setAttribute('aria-label', tr(run && !run.stepping ? 'code.stop' : 'code.go'));
    $('#code-step').innerHTML = icon.step;
    $('#code-step').setAttribute('aria-label', tr('code.step'));
    $('#code-reset').innerHTML = icon.reset;
    $('#code-reset').setAttribute('aria-label', tr('code.reset'));
    $('#code-clear').innerHTML = icon.clear;
    $('#code-clear').setAttribute('aria-label', tr('code.clear'));
    $('#code-reset').disabled = Boolean(run && !run.stepping);
    $('#code-clear').disabled = Boolean(run);
    $('#code-eye').innerHTML = state.view ? icon.eye : icon.eyeOff;
    $('#code-eye').setAttribute('aria-pressed', String(state.view));
    document.querySelectorAll('[data-code-level]').forEach((b) => {
      const on = Number(b.dataset.codeLevel) === state.level;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', tr('code.level', { n: b.dataset.codeLevel }));
    });
    board.setAttribute('aria-label', tr('code.board'));
    ledsEl.setAttribute('aria-label', tr('code.leds'));
  }

  function renderAll() {
    screen.classList.remove('code-l1', 'code-l2', 'code-l3');
    screen.classList.add('code-l' + state.level);
    screen.classList.toggle('code-noview', !state.view);
    if (state.level < 3 && target === 'bump') target = 'main';
    renderProgram();
    renderPool();
    renderButtons();
  }

  // ---------- Editing: tap, long press and drag ----------

  // Speak, even when read-aloud is off (a long press asks for it).
  const speak = (text) => G.say(text, true);
  function hmm(text) {
    playNotes(HMM, 'triangle', 0.16);
    if (text) G.say(text);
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
    const list = rowList(row);
    if (row === 'bump' && !SIMPLE.includes(t)) { hmm(tr('code.bug.bumpOnly')); return; }
    const pos = at == null ? list.length : at;
    const total = prog().length + (state.bump ? state.bump.length : 0);
    if (total >= MAX_PIECES) { hmm(tr('code.bug.full')); return; }
    if (t === 'LOOP' && insideLoop(list, pos)) { hmm(tr('code.bug.nest')); return; }
    const p = newPiece(t);
    const next = list.slice(0, pos).concat([p], list.slice(pos));
    if (row === 'main' && moveTotal(next) > MAX_MOVES) { hmm(tr('code.bug.moves')); return; }
    list.splice(pos, 0, p);
    sfx.drop();
    save();
    renderAll();
  }

  let press = null; // the pointer on a piece: { el, x, y, timer, long, drag }
  function onDown(e) {
    const el = e.target.closest('.cpiece');
    if (!el || e.button > 0) return;
    e.preventDefault();
    press = { el, x: e.clientX, y: e.clientY, long: false, drag: null, id: e.pointerId };
    press.timer = setTimeout(() => {
      if (!press || press.drag) return;
      press.long = true;
      el.classList.add('said');
      setTimeout(() => el.classList.remove('said'), 600);
      speak(el.getAttribute('aria-label'));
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
      showCaret(dropSpot(e));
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
  }
  function onCancel() { endPress(); press = null; }
  function onUp(e) {
    const p = press;
    endPress();
    press = null;
    if (!p || p.long) return;
    const el = p.el;
    if (p.drag) { drop(el, dropSpot(e)); return; }
    if (run) return;
    if (el.dataset.add) { addPiece(el.dataset.add); return; }
    if (el.dataset.row === 'bumphead') { target = 'bump'; sfx.tap(); renderProgram(); openPopup('bumphead', -1); return; }
    if (el.dataset.row) { target = el.dataset.row; openPopup(el.dataset.row, Number(el.dataset.i)); }
  }
  [programEl, bumpEl, poolEl].forEach((el) => el.addEventListener('pointerdown', onDown));
  // Tap an empty part of a row to send new pieces there.
  [[programEl, 'main'], [bumpEl, 'bump']].forEach(([el, row]) => el.addEventListener('click', (e) => {
    if (e.target.closest('.cpiece') || run || state.level < 3) return;
    target = row;
    renderProgram();
  }));
  // Keyboard: Enter or Space on a piece does what a tap does.
  [programEl, bumpEl, poolEl].forEach((box) => box.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target.closest('.cpiece');
    if (!el || run) return;
    e.preventDefault();
    if (el.dataset.add) addPiece(el.dataset.add);
    else if (el.dataset.row === 'bumphead') openPopup('bumphead', -1);
    else if (el.dataset.row) openPopup(el.dataset.row, Number(el.dataset.i));
  }));

  // Where a dragged piece would land: { row, at } or null (outside the rows).
  function dropSpot(e) {
    for (const [el, row] of [[programEl, 'main'], [bumpEl, 'bump']]) {
      if (row === 'bump' && bumpBox.hidden) continue;
      const r = el.getBoundingClientRect();
      if (e.clientX < r.left - 10 || e.clientX > r.right + 10 || e.clientY < r.top - 14 || e.clientY > r.bottom + 14) continue;
      const pieces = [...el.querySelectorAll('.cpiece[data-row="' + row + '"]')];
      let at = pieces.length;
      for (let k = 0; k < pieces.length; k++) {
        const pr = pieces[k].getBoundingClientRect();
        if (e.clientY < pr.top) { at = k; break; }
        if (e.clientY <= pr.bottom && e.clientX < pr.left + pr.width / 2) { at = k; break; }
      }
      return { row, at, el: pieces[at] || null, box: el };
    }
    return null;
  }
  let caret = null;
  function showCaret(spot) {
    if (caret) { caret.remove(); caret = null; }
    if (!spot) return;
    caret = document.createElement('span');
    caret.className = 'caret code-caret';
    const ref = spot.el ? (spot.el.parentElement.classList.contains('code-if') ? spot.el.parentElement : spot.el) : null;
    if (ref) ref.parentElement.insertBefore(caret, ref);
    else spot.box.appendChild(caret);
  }
  function drop(el, spot) {
    if (el.dataset.add) { if (spot) addPiece(el.dataset.add, spot.at, spot.row); return; }
    const fromRow = el.dataset.row, from = Number(el.dataset.i);
    const list = rowList(fromRow);
    const [p] = list.splice(from, 1);
    if (!spot) { sfx.remove(); save(); renderAll(); return; } // dragged out: taken out
    const to = rowList(spot.row);
    let at = spot.at;
    if (spot.row === fromRow && at > from) at--;
    const bad = (spot.row === 'bump' && !SIMPLE.includes(p.t)) || (p.t === 'LOOP' && insideLoop(to, at)) ||
      (moveTotal(spot.row === 'main' ? to.slice(0, at).concat([p], to.slice(at)) : prog()) > MAX_MOVES);
    if (bad) { list.splice(from, 0, p); hmm(); renderAll(); return; }
    to.splice(at, 0, p);
    sfx.drop();
    save();
    renderAll();
  }

  // ---------- Set-up pop-ups ----------
  // Tap a piece in the program to set it up. Sliders, clocks, pictures and
  // bells, never a keyboard. At Level 1 the heading isn't shown; it is read
  // aloud instead.

  const pop = $('#code-pop');
  const popBox = $('#code-pop-box');
  let popClose = null;
  function openPopup(row, i) {
    const list = row === 'bumphead' ? null : rowList(row);
    const p = list ? list[i] : { t: 'BUMP' };
    const draft = JSON.parse(JSON.stringify(p));
    const heading = popupHeading(p.t);
    let html = '<h3 class="code-pop-h">' + heading + '</h3>' +
      '<div class="code-pop-piece">' + '<span class="piece cpiece big"></span>' + '</div>' +
      '<div class="code-pop-body"></div>' +
      '<div class="code-pop-acts">' +
      '<button class="btn gray code-pop-del" type="button" aria-label="' + tr('code.remove') + '">' + icon.clear + '</button>' +
      '<button class="btn green code-pop-ok" type="button" aria-label="' + tr('code.done') + '">' + icon.check + '</button></div>';
    popBox.innerHTML = html;
    const preview = popBox.querySelector('.code-pop-piece .piece');
    const body = popBox.querySelector('.code-pop-body');
    const refresh = () => { preview.innerHTML = pieceSvg(draft); };
    refresh();
    fillPopup(body, draft, refresh);
    pop.hidden = false;
    // At Level 1 the heading isn't shown, so it is read aloud (with read-aloud on).
    G.say(state.level === 1 ? heading + ' ' + pieceName(draft) : heading);
    const close = (keep) => {
      pop.hidden = true;
      popClose = null;
      stopListening();
      if (keep === 'del') {
        if (row === 'bumphead') { state.bump = null; target = 'main'; } else list.splice(i, 1);
        sfx.remove();
      } else if (keep && list) {
        // Counts are checked against the 100-move limit as they change.
        delete draft._fits;
        list[i] = draft;
      }
      save();
      renderAll();
    };
    popClose = close;
    popBox.querySelector('.code-pop-del').addEventListener('click', () => close('del'));
    popBox.querySelector('.code-pop-ok').addEventListener('click', () => { sfx.tap(); close(true); });
    // Whether a new value fits under the 100-move limit.
    draft._fits = (q) => {
      if (row !== 'main') return true;
      const test = list.slice();
      test[i] = q;
      return moveTotal(test) <= MAX_MOVES;
    };
  }
  pop.addEventListener('click', (e) => { if (e.target === pop && popClose) popClose(true); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && popClose) popClose(true); });

  function popupHeading(t) {
    if (MOVES.includes(t) || t === 'LOOP') return tr('code.howMany');
    if (t === 'WAIT') return tr('code.howLong');
    if (t === 'LOOK') return tr('code.whichPic');
    if (t === 'SOUND') return tr('code.whichSound');
    if (t === 'MUSIC') return tr('code.makeTune');
    if (t === 'DRAW') return tr('code.drawPic');
    if (t === 'IF') return tr('code.ifTitle');
    return tr('code.p.' + t);
  }

  function fillPopup(body, d, refresh) {
    const t = d.t;
    if (MOVES.includes(t) || t === 'LOOP') {
      const min = t === 'LOOP' ? 2 : 1;
      body.innerHTML = '<div class="code-slider">' +
        '<button class="btn code-pm" type="button" data-d="-1" aria-label="' + tr('code.less') + '">−</button>' +
        '<input type="range" min="' + min + '" max="9" step="1" value="' + d.n + '" aria-label="' + tr('code.howMany') + '">' +
        '<button class="btn code-pm" type="button" data-d="1" aria-label="' + tr('code.more') + '">+</button></div>' +
        '<div class="code-dots" aria-hidden="true"></div>';
      const range = body.querySelector('input');
      body.style.setProperty('--pc', COLORS[t][0]);
      const dotsEl = body.querySelector('.code-dots');
      const set = (n) => {
        n = Math.max(min, Math.min(9, n));
        const q = Object.assign({}, d, { n });
        if (n > d.n && !d._fits(q)) { hmm(tr('code.bug.moves')); range.value = d.n; return; }
        d.n = n;
        range.value = n;
        range.style.setProperty('--fill', ((n - min) / (9 - min)) * 100 + '%');
        dotsEl.innerHTML = '<i></i>'.repeat(n);
        refresh();
      };
      range.addEventListener('input', () => { set(Number(range.value)); sfx.tap(); });
      range.addEventListener('change', () => speak(String(d.n)));
      body.querySelectorAll('.code-pm').forEach((b) => b.addEventListener('click', () => {
        set(d.n + Number(b.dataset.d)); sfx.tap(); speak(String(d.n));
      }));
      set(d.n);
    } else if (t === 'WAIT') {
      body.innerHTML = '<div class="code-choices clocks">' + [1, 2, 3, 4, 5].map((n) =>
        '<button class="code-opt clock" type="button" data-n="' + n + '" aria-label="' + tr('code.secs', { name: '', n }).replace(/^,\s*/, '') + '">' + svgClock() + '<b>' + n + '</b></button>').join('') + '</div>';
      const sync = () => body.querySelectorAll('.clock').forEach((b) => b.classList.toggle('on', Number(b.dataset.n) <= d.n));
      body.querySelectorAll('.clock').forEach((b) => b.addEventListener('click', () => { d.n = Number(b.dataset.n); sync(); refresh(); sfx.tap(); speak(String(d.n)); }));
      sync();
    } else if (t === 'LOOK') {
      body.innerHTML = '<div class="code-choices">' + PICTURE_IDS.map((id) =>
        '<button class="code-opt pic" type="button" data-id="' + id + '" aria-label="' + tr('code.pic.' + id) + '">' + ledGrid(PICTURES[id]) + '</button>').join('') + '</div>';
      const sync = () => body.querySelectorAll('.pic').forEach((b) => b.classList.toggle('on', b.dataset.id === d.pic));
      body.querySelectorAll('.pic').forEach((b) => b.addEventListener('click', () => { d.pic = b.dataset.id; sync(); refresh(); sfx.tap(); speak(tr('code.pic.' + d.pic)); }));
      sync();
    } else if (t === 'SOUND') {
      body.innerHTML = '<div class="code-choices">' + SOUND_IDS.map((id) =>
        '<button class="code-opt snd" type="button" data-id="' + id + '" aria-label="' + tr('code.snd.' + id) + '">' + SOUNDS[id].icon + '</button>').join('') + '</div>';
      const sync = () => body.querySelectorAll('.snd').forEach((b) => b.classList.toggle('on', b.dataset.id === d.snd));
      body.querySelectorAll('.snd').forEach((b) => b.addEventListener('click', () => {
        d.snd = b.dataset.id; sync(); refresh();
        const s = SOUNDS[d.snd];
        playNotes(s.notes, s.type, s.vol);
      }));
      sync();
    } else if (t === 'MUSIC') {
      body.innerHTML = '<div class="code-bells">' + BELLS.map((c, k) =>
        '<button class="code-bell" type="button" data-k="' + k + '" style="--bell:' + c + ';height:' + (130 - k * 9) + 'px" aria-label="' + tr('code.note', { n: k + 1 }) + '"></button>').join('') + '</div>' +
        '<div class="code-tune"><div class="code-notes"></div><button class="btn gray code-undo" type="button" aria-label="' + tr('code.undo') + '">' + icon.undo + '</button>' +
        '<button class="btn pink code-play" type="button" aria-label="' + tr('code.listen') + '">' + icon.go + '</button></div>';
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
      body.querySelector('.code-play').addEventListener('click', () => playNotes(d.notes.map((k) => [NOTE[k], 0.3]), 'triangle', 0.2));
      sync();
    } else if (t === 'DRAW') {
      body.innerHTML = '<div class="code-draw">' + d.draw.join('').split('').map((c, k) =>
        '<button class="code-cell' + (c === '#' ? ' on' : '') + '" type="button" data-k="' + k + '" aria-label="' + tr('code.light', { x: (k % 5) + 1, y: Math.floor(k / 5) + 1 }) + '" aria-pressed="' + (c === '#') + '"></button>').join('') +
        '</div><button class="btn gray code-wipe" type="button" aria-label="' + tr('code.wipe') + '">' + icon.reset + '</button>';
      body.querySelectorAll('.code-cell').forEach((b) => b.addEventListener('click', () => {
        const k = Number(b.dataset.k), y = Math.floor(k / 5), x = k % 5;
        const row = [...d.draw[y]];
        row[x] = row[x] === '#' ? '.' : '#';
        d.draw[y] = row.join('');
        b.classList.toggle('on', row[x] === '#');
        b.setAttribute('aria-pressed', String(row[x] === '#'));
        refresh();
        sfx.tap();
      }));
      body.querySelector('.code-wipe').addEventListener('click', () => {
        d.draw = BLANK.slice();
        body.querySelectorAll('.code-cell').forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); });
        refresh();
        sfx.remove();
      });
    } else if (t === 'IF') {
      // Which sensor, then one piece for "yes" and one for "no".
      const opts = ['F', 'B', 'L', 'R', 'BEEP', 'SOUND', 'LOOK'];
      const row = (k) => '<div class="code-if-pick" data-side="' + k + '"><em>' + tr('code.' + k) + '</em>' +
        opts.map((t2) => '<button class="code-opt small" type="button" data-t="' + t2 + '" aria-label="' + tr('code.p.' + t2) + '">' + pieceSvg(newPiece(t2)) + '</button>').join('') +
        '<button class="code-opt small none" type="button" data-t="" aria-label="' + tr('code.nothing') + '"></button></div>';
      body.innerHTML = '<div class="code-choices sensors">' + ['CLAP', 'SHADOW'].map((s) =>
        '<button class="code-opt sensor" type="button" data-s="' + s + '" aria-label="' + tr('code.p.' + s) + '">' + pieceSvg({ t: s }) + '</button>').join('') + '</div>' +
        row('yes') + row('no');
      const sync = () => {
        body.querySelectorAll('.sensor').forEach((b) => b.classList.toggle('on', b.dataset.s === d.sensor));
        ['yes', 'no'].forEach((k) => body.querySelectorAll('[data-side="' + k + '"] .code-opt').forEach((b) =>
          b.classList.toggle('on', (d[k] ? d[k].t : '') === b.dataset.t)));
      };
      body.querySelectorAll('.sensor').forEach((b) => b.addEventListener('click', () => { d.sensor = b.dataset.s; sync(); refresh(); sfx.tap(); speak(tr('code.p.' + d.sensor)); }));
      ['yes', 'no'].forEach((k) => body.querySelectorAll('[data-side="' + k + '"] .code-opt').forEach((b) => b.addEventListener('click', () => {
        const q = b.dataset.t ? newPiece(b.dataset.t) : null;
        const test = Object.assign({}, d, { [k]: q });
        if (!d._fits(test)) { hmm(tr('code.bug.moves')); return; }
        d[k] = q; sync(); refresh(); sfx.tap();
        speak(tr('code.' + k) + ': ' + (q ? pieceName(q) : tr('code.nothing')));
      })));
      sync();
    } else {
      body.innerHTML = '';
    }
  }
  function svgClock() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M12 12V7.5M12 12h4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  }
  function ledGrid(rows) {
    return '<span class="code-ledgrid">' + rows.join('').split('').map((c) => '<i class="' + (c === '#' ? 'lit' : '') + '"></i>').join('') + '</span>';
  }

  // ---------- Sensors on the screen ----------
  // On-screen buttons stand in for the robot's clap and shadow sensors. The
  // microphone can listen for real claps too, once the player turns it on.

  const sensorEl = $('#code-sensor');
  let listening = null; // { kind, resolve, timer }
  let mic = null; // { stream, analyser, buf, raf }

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
        '<button class="btn code-sense" type="button">' + '<span class="piece big">' + pieceSvg({ t: kind }) + '</span>' +
        '<span class="code-sense-word">' + tr(isClap ? 'code.clapNow' : 'code.shadowNow') + '</span></button>' +
        '<div class="code-sense-side"><span class="code-timer"><i></i></span>' +
        (isClap && navigator.mediaDevices && navigator.mediaDevices.getUserMedia
          ? '<button class="icon-btn code-mic' + (mic ? ' on' : '') + '" type="button" aria-pressed="' + Boolean(mic) + '" aria-label="' + tr('code.mic') + '" title="' + tr('code.mic') + '">' + icon.mic + '</button>' : '') +
        '</div></div>';
      sensorEl.hidden = false;
      const bar = sensorEl.querySelector('.code-timer i');
      listening.tick = setInterval(() => { bar.style.width = Math.max(0, 100 - ((Date.now() - t0) / ms) * 100) + '%'; }, 100);
      sensorEl.querySelector('.code-sense').addEventListener('click', () => done(true));
      const micBtn = sensorEl.querySelector('.code-mic');
      if (micBtn) micBtn.addEventListener('click', () => toggleMic(micBtn));
      G.say(tr(isClap ? 'code.clapNow' : 'code.shadowNow'));
    });
  }
  function stopListening() { if (listening) listening.done(false); }

  async function toggleMic(btn) {
    if (mic) {
      mic.stream.getTracks().forEach((tk) => tk.stop());
      cancelAnimationFrame(mic.raf);
      mic = null;
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } });
        const AC = window.AudioContext || window.webkitAudioContext;
        const ac = new AC();
        const src = ac.createMediaStreamSource(stream);
        const analyser = ac.createAnalyser();
        analyser.fftSize = 1024;
        src.connect(analyser);
        mic = { stream, analyser, ac, buf: new Float32Array(analyser.fftSize), quiet: 0.02, last: 0 };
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
    btn.classList.toggle('on', Boolean(mic));
    btn.setAttribute('aria-pressed', String(Boolean(mic)));
  }

  // ---------- Running a program ----------

  let run = null; // { stop, stepping, gate, moves, bumping }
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
    const box = row === 'bump' ? bumpEl : row ? programEl : screen;
    box.querySelectorAll('.cpiece.running').forEach((el) => el.classList.remove('running'));
    if (row !== 'bump') programEl.querySelectorAll('.code-band .round').forEach((el) => el.remove());
    if (i == null) return;
    const el = (row === 'bump' ? bumpEl : programEl).querySelector('.cpiece[data-row="' + row + '"][data-i="' + i + '"]');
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
    const el = (row === 'bump' ? bumpEl : programEl).querySelector('.cpiece[data-row="' + row + '"][data-i="' + i + '"]');
    if (el) el.classList.add('done');
  }

  // A program problem: one signal, a curious "hmm" and a "?" (never a sad face).
  async function bug(text) {
    bubble = true;
    showLeds(BUG_PIC, '#fbbd27');
    hmm(text);
    if (run) run.stop = true;
  }

  async function oneMove(cmd) {
    if (run.moves >= MAX_MOVES) { await bug(tr('code.bug.moves')); return false; }
    run.moves++;
    if (cmd === 'L' || cmd === 'R') {
      const d = cmd === 'L' ? -1 : 1;
      robot.dir = (robot.dir + d + 4) % 4;
      sfx.turn();
      await tween({ ang: robot.ang + (d * Math.PI) / 2 }, TURN_MS);
      return true;
    }
    const d = cmd === 'F' ? robot.dir : (robot.dir + 2) % 4;
    const nx = robot.x + E.DX[d], ny = robot.y + E.DY[d];
    if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || hasBlock(nx, ny)) {
      await bumped();
      return !run.stop;
    }
    robot.x = nx; robot.y = ny;
    sfx.move();
    await tween({ rx: nx, ry: ny }, MOVE_MS);
    route.push({ x: nx, y: ny });
    return true;
  }

  // Roversa bumps into the edge or a block: it stays put, and at Level 3 the
  // "When Roversa bumps" rule runs, then the program carries on.
  async function bumped() {
    sfx.bump();
    await wiggle();
    if (state.level < 3 || !state.bump || !state.bump.length || run.bumping) return;
    run.bumping = true;
    animateLeds(FRAMES.BUMP);
    await sleep(700);
    for (let k = 0; k < state.bump.length && !run.stop; k++) {
      mark(k, 'bump');
      await doPiece(state.bump[k]);
      markDone(k, 'bump');
      await sleep(PAUSE_MS);
    }
    mark(null, 'bump');
    bumpEl.querySelectorAll('.cpiece.done').forEach((el) => el.classList.remove('done'));
    showLeds(BLANK);
    run.bumping = false;
  }

  async function doPiece(p) {
    switch (p.t) {
      case 'F': case 'B': case 'L': case 'R':
        for (let k = 0; k < (p.n || 1) && !run.stop; k++) {
          if (!(await oneMove(p.t))) break;
          if (k < p.n - 1) await sleep(PAUSE_MS / 2);
        }
        return;
      case 'BEEP':
        await sleep(playNotes([[880, 0.3]], 'square', 0.09));
        return;
      case 'SOUND': {
        const s = SOUNDS[p.snd] || SOUNDS.party;
        await sleep(playNotes(s.notes, s.type, s.vol) + 100);
        return;
      }
      case 'MUSIC': {
        for (const k of p.notes || []) {
          if (run.stop) return;
          showLeds(BLANK.map((row, y) => (y >= 4 - Math.floor(k / 2) ? '#####' : '.....')), BELLS[k]);
          await sleep(playNotes([[NOTE[k], 0.32]], 'triangle', 0.2));
        }
        return;
      }
      case 'LOOK': showLeds(PICTURES[p.pic] || PICTURES.heart); await sleep(500); return;
      case 'DRAW': showLeds(p.draw || BLANK, '#2c9be0'); await sleep(500); return;
      case 'WAIT': {
        for (let s = p.n; s > 0 && !run.stop; s--) {
          showLeds(DIGITS[s]);
          await sleep(1000);
        }
        showLeds(BLANK);
        return;
      }
      case 'CLAP': case 'SHADOW': {
        animateLeds(FRAMES[p.t]);
        const heard = await waitSensor(p.t, WAIT_GIVE_UP);
        showLeds(BLANK);
        if (!heard && !run.stop) await bug(tr('code.bug.timeout'));
        return;
      }
      case 'IF': {
        animateLeds(FRAMES[p.sensor]);
        const heard = await waitSensor(p.sensor, CHOICE_MS);
        showLeds(BLANK);
        if (run.stop) return;
        const q = heard ? p.yes : p.no;
        const side = programEl.querySelector('.cpiece[data-row="main"][data-i="' + run.at + '"]');
        const wrap = side && side.parentElement.classList.contains('code-if') ? side.parentElement : null;
        if (wrap) wrap.querySelectorAll('.code-if-side').forEach((s) => s.classList.toggle('picked', s.classList.contains(heard ? 'yes' : 'no')));
        G.say(tr(heard ? 'code.yes' : 'code.no'));
        if (q) await doPiece(q);
        return;
      }
      default:
    }
  }
  const DIGITS = {
    1: ['..#..', '.##..', '..#..', '..#..', '.###.'],
    2: ['.###.', '....#', '..##.', '.#...', '#####'],
    3: ['####.', '....#', '..##.', '....#', '####.'],
    4: ['..##.', '.#.#.', '#..#.', '#####', '...#.'],
    5: ['#####', '#....', '####.', '....#', '####.'],
  };

  async function start(stepping) {
    if (run) return;
    const list = prog();
    if (!list.length) { hmm(); return; }
    bubble = null;
    resetRobot();
    dots = [];
    document.querySelectorAll('#screen-code .cpiece.done, #screen-code .code-if-side.picked').forEach((el) => el.classList.remove('done', 'picked'));
    run = { stop: false, stepping, gate: null, moves: 0, bumping: false, at: -1 };
    if (!state.view) screen.classList.add('code-peek');
    renderButtons();
    const items = [...plan(list)];
    for (let k = 0; k < items.length && !run.stop; k++) {
      const it = items[k];
      if (run.stepping && k > 0) {
        await new Promise((res) => { run.gate = res; });
        run.gate = null;
        if (run.stop) break;
      }
      run.at = it.i;
      mark(it.i, 'main', it.loop);
      if (it.bug === 'end') { await bug(tr('code.bug.end')); break; }
      if (!it.mark) {
        G.say(pieceName(it.p));
        await doPiece(it.p);
        if (MOVES.includes(it.p.t) && !run.stop) dots.push({ x: robot.x, y: robot.y });
      } else {
        // A new round of a loop starts with its pieces lit again.
        if (it.p.t === 'LOOP') {
          const band = programEl.querySelector('.code-band[data-at="' + it.i + '"]');
          if (band) band.querySelectorAll('.cpiece.done, .code-if-side.picked').forEach((el) => el.classList.remove('done', 'picked'));
        }
        await sleep(250);
      }
      if (!run.stop) markDone(it.i, 'main');
      await sleep(PAUSE_MS);
    }
    const stopped = run.stop;
    const resetAfter = run.resetAfter;
    mark(null);
    stopListening();
    run = null;
    renderButtons();
    // The lights keep the last picture, like on the robot.
    if (!stopped) sfx.goal();
    if (resetAfter) {
      resetRobot();
      document.querySelectorAll('#screen-code .cpiece.done, #screen-code .code-if-side.picked').forEach((el) => el.classList.remove('done', 'picked'));
    }
    if (!state.view) setTimeout(() => { if (!run) screen.classList.remove('code-peek'); }, 1500);
  }

  function stop() {
    if (!run) return;
    run.stop = true;
    if (run.gate) run.gate();
    if (run.wake) run.wake();
    stopListening();
  }

  $('#code-go').addEventListener('click', () => {
    if (run && !run.stepping) { stop(); return; }
    if (run && run.stepping) { run.stepping = false; renderButtons(); if (run.gate) run.gate(); return; }
    sfx.tap();
    start(false);
  });
  $('#code-step').addEventListener('click', () => {
    if (run && run.gate) { run.gate(); return; }
    if (run) return;
    start(true);
  });
  $('#code-reset').addEventListener('click', () => {
    if (run && run.stepping) { run.resetAfter = true; stop(); return; }
    if (run) return;
    sfx.tap();
    resetRobot();
    document.querySelectorAll('#screen-code .cpiece.done, #screen-code .code-if-side.picked').forEach((el) => el.classList.remove('done', 'picked'));
  });
  $('#code-clear').addEventListener('click', () => {
    if (run) return;
    sfx.remove();
    state.programs[state.level] = [];
    if (state.level === 3) { state.bump = null; target = 'main'; }
    save();
    resetRobot();
    renderAll();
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
    speak(tr('code.level', { n: state.level }));
  }));

  // The home-screen button's picture: a Loop puzzle piece.
  const menuIcon = $('#menu-code');
  if (menuIcon) menuIcon.innerHTML = pieceSvg({ t: 'LOOP', n: 3 });

  document.addEventListener('roversa:screen', (e) => {
    if (e.detail === 'code') { resetRobot(); renderAll(); } else { stop(); if (popClose) popClose(true); }
  });
  I18N.onChange(() => { if (screen.classList.contains('active')) renderAll(); });

  // For tests (tools/check-code.js).
  globalThis.RoversaCode = { plan, moveTotal, loopEnd, insideLoop, newPiece, state };
})();
