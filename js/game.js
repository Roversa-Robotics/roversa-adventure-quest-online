// Screens, drawing, puzzle piece drag-and-drop and running programs.
(function () {
  'use strict';

  const E = globalThis.RoversaEngine;
  const SP = globalThis.RoversaSprites;
  const AI = globalThis.RoversaAI;
  const AUDIO = globalThis.RoversaAudio;
  // Silent while a device catches up on moves it missed (see "Playing on several devices").
  const SND = new Proxy(AUDIO.sfx, { get: (o, k) => (game.fast ? () => {} : o[k]) });
  const LEVELS = globalThis.ROVERSA_LEVELS;
  const RANDOM = globalThis.RoversaRandom;
  const I18N = globalThis.RoversaI18n;
  const ROBOT = globalThis.RoversaRobot;
  const tr = I18N.tr;
  // Name tables that always answer in the current language, e.g. PIECE_NAMES.F.
  const named = (prefix) => new Proxy({}, { get: (o, k) => tr(prefix + String(k)) });

  const T = SP.SIZE; // tile size in sprite pixels
  const SCALE = 4; // board canvas pixels per sprite pixel
  const MOVE_MS = 380;
  const TURN_MS = 300;
  const PAUSE_MS = 140;
  const REPLAY_PAUSE_MS = 650; // Find the Square: the pause between pieces on Watch again
  const STOP_SHOW_MS = 2000; // how long Roversa waits where it stopped before going back
  const HOME_MS = 110; // per square when Roversa slides back to the start
  const DICE_FACES = ['F', 'B', 'L', 'R', 'W', 'P'];
  const GOAL_NAMES = named('goal.');
  const TILE_NAMES = named('tile.');

  // The Adventure world being played ('pond', 'island' or 'sea'), or null in Dice Quest.
  const world = () => (game.mode === 'level' && game.level && game.level.world) || null;
  // Destination pictures and names depend on the world: ducks in the pond, treasure on the island...
  const goalArt = (id, w = world()) => (w ? SP.WORLDS[w].goals[id] : SP.goals[id]);
  const goalName = (id) => (world() ? tr('goal.' + world() + '.' + id) : GOAL_NAMES[id]);
  const goalTo = (id) => tr((world() ? 'goalTo.' + world() + '.' : 'goalTo.') + id);

  const $ = (sel) => document.querySelector(sel);
  const sleep = (ms) => new Promise((r) => setTimeout(r, game.fast ? 0 : ms));
  let uidCounter = 0;
  const uid = () => ++uidCounter;

  // ---------- Saved progress (best stars per level) ----------

  function loadStars() {
    try { return JSON.parse(localStorage.getItem('roversa-stars') || '{}'); } catch (e) { return {}; }
  }
  // The costume picked for Adventures, remembered between visits.
  function loadCostume() {
    try { return SP.CHARACTERS.find((ch) => ch.id === localStorage.getItem('roversa-costume')) || null; } catch (e) { return null; }
  }
  function saveCostume(ch) {
    try { localStorage.setItem('roversa-costume', ch.id); } catch (e) { /* storage blocked */ }
  }

  function saveStars(name, stars) {
    const all = loadStars();
    if ((all[name] || 0) >= stars) return;
    all[name] = stars;
    try { localStorage.setItem('roversa-stars', JSON.stringify(all)); } catch (e) { /* storage blocked */ }
  }

  // ---------- Puzzle piece pictures ----------

  // Colors and icons follow the 3D-printed pieces in Roversa-Robotics/roversa-quest:
  // orange Turn Left, blue Turn Right, purple Forward, yellow Backward,
  // red "Roversa" word (repeat) and green Roversa logo (wild).
  const PIECE_COLORS = {
    F: ['#b665c7', '#6f347d'],
    B: ['#e3dc38', '#8f8a14'],
    L: ['#ff8529', '#a84f0c'],
    R: ['#466fc4', '#273f7a'],
    P: ['#d43a32', '#7e1d18'],
    W: ['#488f3f', '#264f20'],
  };
  const PIECE_NAMES = named('piece.');
  const ICON_COLOR = '#efe8d6';

  // The direction dot under each arrow, as on the printed pieces.
  const DOT = '<circle cx="45" cy="54" r="3.6"/>';

  function iconMarkup(t, id) {
    // A thick half-circle hook with the arrowhead on top, like the printed turn pieces.
    const turn = '<path d="M40,17.5 H47 A12,12 0 0 1 47,41.5" fill="none" stroke="currentColor" stroke-width="10.5"/>' +
      '<polygon points="25,17.5 41,3.5 41,31.5"/>';
    switch (t) {
      case 'F': return '<polygon points="45,6 60,23 51,23 51,44 39,44 39,23 30,23"/>' + DOT;
      case 'B': return '<polygon points="45,46 60,29 51,29 51,8 39,8 39,29 30,29"/>' + DOT;
      case 'L': return turn + DOT;
      case 'R': return '<g transform="translate(90,0) scale(-1,1)">' + turn + '</g>' + DOT;
      case 'P': return '<text font-family="\'Arial Rounded MT Bold\', \'Trebuchet MS\', system-ui, sans-serif" font-weight="700" font-size="12.5">' +
        '<textPath href="#' + id + '" textLength="68" lengthAdjust="spacing">Roversa</textPath></text>';
      // The Roversa logo's six squares, centered on the piece.
      case 'W': return [[45, 15], [33, 26], [57, 26], [45, 37], [33, 48], [57, 48]]
        .map(([x, y]) => '<rect x="' + (x - 5) + '" y="' + (y - 5) + '" width="10" height="10" rx="2.5"/>').join('');
      default: return '';
    }
  }

  // Puzzle outline: a flat dovetail tab sticks out on the left and a matching
  // socket is cut into the right, so pieces in a row lock together like the real ones.
  const PIECE_SHAPE = 'M20,0 H70 Q77,0 77,7 V20.5 L69,18.6 Q67,18.2 67,20.2 V43.8 Q67,45.8 69,45.4 L77,43.5 ' +
    'V57 Q77,64 70,64 H20 Q13,64 13,57 V43 L5,45.4 Q3,45.8 3,43.8 V20.2 Q3,18.2 5,18.6 L13,21 V7 Q13,0 20,0 Z';

  // A Repeat puzzle piece in the program shows the piece it copies (copies is that
  // piece's type, or 'W' for a Wild piece not set yet), with a small curved Roversa
  // stamp in the corner, the same way a set Wild piece shows its direction.
  function pieceSvg(t, chosen, copies) {
    const repeatOf = t === 'P' && copies ? copies : null;
    const shown = t === 'W' && chosen ? chosen : repeatOf || t;
    const [color, dark] = PIECE_COLORS[shown];
    const id = 'arc' + uid();
    // A wild piece that has been set takes the color and arrow of the piece it
    // stands for, with a small Roversa logo in the corner to show it is wild.
    // The socket eats into the right side, so the picture sits a little left of the
    // outline's middle to look centered on the solid part of the piece.
    const icon = '<g transform="translate(-5,0)">' + iconMarkup(shown, id) + '</g>';
    return '<svg viewBox="0 0 77 64" aria-hidden="true">' +
      (t === 'P' ? '<defs><path id="' + id + '" d="M33.5,42.6 A15,15 0 1 1 56.5,42.6"/></defs>' : '') +
      '<path d="' + PIECE_SHAPE + '" fill="' + color + '" stroke="' + dark + '" stroke-width="2.5" stroke-linejoin="round"/>' +
      '<path d="M20,3.5 H70" stroke="rgba(255,255,255,0.35)" stroke-width="2.5" stroke-linecap="round"/>' +
      '<g style="color:rgba(0,0,0,0.3)" fill="currentColor" transform="translate(0,2)">' + icon + '</g>' +
      '<g style="color:' + ICON_COLOR + '" fill="currentColor" stroke="' + dark + '" stroke-width="1.4" paint-order="stroke">' + icon + '</g>' +
      (t === 'W' && chosen ? '<g fill="' + ICON_COLOR + '" stroke="' + dark + '" stroke-width="3" paint-order="stroke" transform="translate(41,41) scale(0.32)">' + iconMarkup('W') + '</g>' : '') +
      (repeatOf ? '<g fill="' + ICON_COLOR + '" stroke="' + dark + '" stroke-width="4" paint-order="stroke" transform="translate(35.5,37.5) scale(0.42)">' + iconMarkup('P', id) + '</g>' : '') +
      '</svg>';
  }

  // The Roversa die, drawn as a rounded cube showing three of its faces: the
  // Roversa word on top, Forward on the left and Turn Right on the right. Each
  // face of the printed die has one puzzle piece's picture cut into it. The dice
  // come in the puzzle piece colors; orange stands out best on the dark
  // background and on the green New challenge button.
  const DIE_COLORS = { top: '#ffa461', left: '#ff8529', right: '#d9681a', seam: '#b4520f', cut: '#6e2c04' };
  function dieSvg(cls) {
    const id = 'die' + uid();
    // Maps a piece picture (about 74 units square around 45,30) onto a face whose
    // corners are a (top left), b (top right) and d (bottom left).
    const face = (a, b, d, t) => {
      const k = 74, x0 = 8, y0 = -7;
      const m = [(b[0] - a[0]) / k, (b[1] - a[1]) / k, (d[0] - a[0]) / k, (d[1] - a[1]) / k];
      const e = a[0] - x0 * m[0] - y0 * m[2], f = a[1] - x0 * m[1] - y0 * m[3];
      return '<g transform="matrix(' + m.concat(e, f).map((n) => +n.toFixed(4)).join(' ') + ')">' + iconMarkup(t, id) + '</g>';
    };
    const L = [12, 27], T = [50, 7], R = [88, 27], C = [50, 47], BL = [12, 73], BR = [88, 73], B = [50, 93];
    const poly = (pts, fill) => '<polygon points="' + pts.map((p) => p.join(',')).join(' ') + '" fill="' + fill + '"/>';
    // The outline with its six corners rounded off, like the printed die.
    const r = 0.3;
    const outline = [T, R, BR, B, BL, L].map((p, i, all) => {
      const prev = all[(i + 5) % 6], next = all[(i + 1) % 6];
      const at = (q, k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k].map((n) => +n.toFixed(2)).join(',');
      return (i ? 'L' : 'M') + at(prev, r) + ' Q' + p.join(',') + ' ' + at(next, r);
    }).join(' ') + 'Z';
    // Thin seams where the faces meet, stopping short of the rounded corners.
    const seam = (p, q) => '<line x1="' + p[0] + '" y1="' + p[1] + '" x2="' + (p[0] + (q[0] - p[0]) * 0.8) + '" y2="' + (p[1] + (q[1] - p[1]) * 0.8) + '"/>';
    return '<svg class="' + (cls || 'die-icon') + '" viewBox="0 0 100 100" aria-hidden="true">' +
      '<defs><path id="' + id + '" d="M33.5,42.6 A15,15 0 1 1 56.5,42.6"/><clipPath id="' + id + 'c"><path d="' + outline + '"/></clipPath></defs>' +
      '<g clip-path="url(#' + id + 'c)">' +
      poly([L, T, R, C], DIE_COLORS.top) + poly([L, C, B, BL], DIE_COLORS.left) + poly([C, R, BR, B], DIE_COLORS.right) + '</g>' +
      '<g stroke="' + DIE_COLORS.seam + '" stroke-width="1.5" stroke-linecap="round">' + seam(C, L) + seam(C, R) + seam(C, B) + '</g>' +
      '<g fill="' + DIE_COLORS.cut + '" style="color:' + DIE_COLORS.cut + '">' + face(L, T, C, 'P') + face(L, C, BL, 'F') + face(C, R, B, 'R') + '</g>' +
      '</svg>';
  }

  // The same picture as an image the map can draw, cached per piece and wild choice.
  const pieceImages = {};
  function pieceImage(t, chosen, copies) {
    const key = t + (chosen || '') + (t === 'P' && copies ? '>' + copies : '');
    if (!pieceImages[key]) {
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent(pieceSvg(t, chosen, copies).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="154" height="128" '));
      pieceImages[key] = img;
    }
    return pieceImages[key];
  }

  // The special puzzle pieces pictured in the Dice Quest rules.
  document.querySelectorAll('.piece-pic[data-piece]').forEach((el) => { el.innerHTML = pieceSvg(el.dataset.piece); });

  // What the Repeat puzzle piece at index i of a program copies: the piece just
  // before it (a set Wild piece counts as its direction, an unset one as 'W'),
  // or null when there is nothing before it.
  function repeatCopies(program, i) {
    for (let j = i - 1; j >= 0; j--) {
      const p = program[j];
      if (p.t === 'P') continue;
      return p.t === 'W' ? p.chosen || 'W' : p.t;
    }
    return null;
  }

  function pieceEl(t, chosen, copies) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'piece';
    el.dataset.t = t;
    el.innerHTML = pieceSvg(t, chosen, copies);
    el.setAttribute('aria-label', t === 'W' && chosen ? tr('wildAs', { name: PIECE_NAMES[chosen] }) :
      t === 'P' && copies ? tr('repeatAs', { name: PIECE_NAMES[copies] }) : PIECE_NAMES[t]);
    return el;
  }

  // ---------- Game state ----------

  const game = {
    mode: null, // 'level', 'quest' or 'robot' (Roversa Robot, driving a real Roversa)
    robotPlay: null, // robot mode: 'roll' (5 rolled pieces) or 'free' (any basic pieces)
    floor: null, // robot mode: the open floor, see "Roversa Robot: the open floor"
    resumeAt: 0, // Build anything: the piece GO and STEP start from (the marker in the row)
    aiLevel: null, // 'easy', 'medium' or 'hard' when playing the Dice Quest AI Opponent
    aiToken: 0, // changes whenever an AI Opponent turn should stop
    levelIndex: 0,
    level: null,
    map: null,
    view: null,
    robots: [],
    active: 0,
    program: [], // [{ id, t, chosen }]
    limits: {}, // level mode: how many of each piece
    tray: [], // quest mode: rolled pieces not yet placed [{ id, t }]
    slots: 5,
    running: false,
    rolling: false,
    trail: [],
    particles: [],
    runIndex: -1,
    shownPiece: null, // the piece being run, drawn on the map by the robot
    doneUpTo: -1,
    stepping: null, // a program being run one piece at a time: { r, steps, i }
    quest: null,
    guide: null, // the hand guiding the player, see "Guided tutorial" below
    hideGoals: false, // the tutorial's first duck pops up after Roversa is tapped
    stopMark: null, // Adventures: where Roversa stopped on a run that missed { x, y, ang, left }
    guess: null, // a Find the Square level, see "Find the Square" below
    homing: null, // changes when Roversa going back to the start should stop
    net: null, // a Dice Quest played on several devices, see "Playing on several devices"
    fast: false, // true while catching up on missed moves: no animation or sound
  };

  function makeRobot(start, dir, team, teamWheels) {
    const flagColor = SP.TEAM_COLORS[team % SP.TEAM_COLORS.length].flag;
    return {
      team, flagColor, css: SP.FLAG_COLORS[flagColor].css,
      flag: SP.flag(flagColor),
      charId: null, // set in Dice Quest to the costume the player picked
      ai: null, // the skill level when this robot is the Dice Quest AI Opponent
      // Players are named after their costume, like "Elephant", else "Red Roversa".
      get baseName() { return this.charId ? tr('char.' + this.charId) : tr('robot', { team: tr('team.' + this.team) }); },
      // The AI Opponent always says so in its name, like "Tiger (AI Opponent)".
      get name() { return this.ai ? tr('aiName', { name: this.baseName }) : this.baseName; },
      sprite: SP.robot(teamWheels ? flagColor : undefined),
      sx: start.x, sy: start.y, sdir: dir,
      x: start.x, y: start.y, dir,
      rx: start.x, ry: start.y, ang: (dir * Math.PI) / 2, scale: 1, alpha: 1, bump: 0,
      visited: new Set(),
      turns: 0,
      stay: 0, stayAt: null, // Dice Quest: turns in a row ended on the same square (E.countStay)
    };
  }

  function resetRobot(r) {
    Object.assign(r, { x: r.sx, y: r.sy, dir: r.sdir, rx: r.sx, ry: r.sy, ang: (r.sdir * Math.PI) / 2, scale: 1, alpha: 1 });
    r.visited = new Set();
    r.stay = 0;
    r.stayAt = null;
    renderGoalBar();
  }

  // ---------- Board drawing ----------

  const board = $('#board');
  const bctx = board.getContext('2d');

  // `w` is the Adventure world the map belongs to; Dice Quest maps have none.
  function buildView(map, seedBase, w) {
    const bg = document.createElement('canvas');
    bg.width = map.cols * T;
    bg.height = map.rows * T;
    const g = bg.getContext('2d');
    const water = [];
    const props = [];
    const start = map.starts['1'];
    for (let y = 0; y < map.rows; y++) {
      for (let x = 0; x < map.cols; x++) {
        const seed = seedBase * 1000 + y * 37 + x * 11 + 1;
        const ch = map.grid[y][x];
        let tile;
        if (w) {
          // parseMap turns S and A-C into '.', so put them back for the tile's neighbours.
          const charAt = (xx, yy) => {
            if (!E.inBounds(map.grid, xx, yy)) return undefined;
            if (start && start.x === xx && start.y === yy) return 'S';
            const goal = map.goals.find((gl) => gl.x === xx && gl.y === yy);
            return goal ? goal.id : map.grid[yy][xx];
          };
          tile = SP.worldTile(w, charAt(x, y), seed, (dx, dy) => charAt(x + dx, y + dy));
          if (SP.WORLDS[w].props[ch]) props.push({ x, y, img: SP.WORLDS[w].props[ch] });
        } else if (ch === 'T') tile = SP.tree(seed);
        else if (ch === 'R') tile = SP.rock(seed);
        else if (ch === 'f') tile = SP.flowers(seed);
        else if (ch === '=') tile = SP.sand(seed);
        else if (ch === 'W') {
          water.push({ x, y, frames: [SP.water(seed, 0), SP.water(seed, 1)] });
          tile = water[water.length - 1].frames[0];
        } else tile = SP.grass(seed);
        g.drawImage(tile, x * T, y * T);
      }
    }
    if (!w) Object.values(map.starts).forEach((s) => g.drawImage(SP.startPad(seedBase + s.x), s.x * T, s.y * T));
    return { bg, water, props, cols: map.cols, rows: map.rows };
  }

  function sizeBoard() {
    const v = game.view;
    board.width = v.cols * T * SCALE;
    board.height = v.rows * T * SCALE;
    // Keep the whole board on screen on short, wide displays.
    $('.board-frame').style.maxWidth = 'max(300px, calc((100vh - 230px) * ' + (v.cols / v.rows).toFixed(3) + '))';
  }

  function drawFrame(now) {
    requestAnimationFrame(drawFrame);
    const v = game.view;
    if (!v || !$('#screen-game').classList.contains('active')) return;
    const S = T * SCALE;
    const g = bctx;
    g.imageSmoothingEnabled = false;
    if (game.mode === 'robot') { drawFloor(g, now, S); return; }
    g.drawImage(v.bg, 0, 0, board.width, board.height);
    const frame = Math.floor(now / 600) % 2;
    v.water.forEach((w) => g.drawImage(w.frames[frame], w.x * S, w.y * S, S, S));

    // Faint grid: each square is one Forward or Backward step.
    g.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let c = 1; c < v.cols; c++) g.fillRect(c * S - 1, 0, 2, board.height);
    for (let r = 1; r < v.rows; r++) g.fillRect(0, r * S - 1, board.width, 2);

    // Characters that stand in the way, like the Pirate.
    v.props.forEach((p) => g.drawImage(p.img, p.x * S, p.y * S, S, S));

    // Path the robot drove on this run.
    g.fillStyle = 'rgba(255,255,255,0.55)';
    game.trail.forEach((p) => g.fillRect((p.x + 0.5) * S - SCALE * 1.5, (p.y + 0.5) * S - SCALE * 1.5, SCALE * 3, SCALE * 3));

    // Destinations.
    if (!game.hideGoals) game.map.goals.forEach((goal, i) => {
      const bob = Math.round(Math.sin(now / 300 + i) * 1.5) * SCALE;
      const who = game.robots.filter((r) => r.visited.has(goal.id));
      g.globalAlpha = game.mode === 'level' && who.length ? 0.6 : 1;
      g.drawImage(goalArt(goal.id), goal.x * S, goal.y * S + bob, S, S);
      g.globalAlpha = 1;
      if (game.mode === 'level' && who.length) drawCheck(g, goal.x * S + S * 0.62, goal.y * S + S * 0.05, S * 0.36);
      // In Dice Quest each player who found this treasure plants a small flag on it.
      if (game.mode === 'quest') {
        who.forEach((r, k) => {
          const fw = r.flag.width * SCALE / 2, fh = r.flag.height * SCALE / 2;
          const fx = k === 0 ? goal.x * S - SCALE : (goal.x + 1) * S - fw + SCALE;
          g.drawImage(r.flag, fx, (goal.y + 1) * S - fh, fw, fh);
        });
      }
    });

    if (game.stopMark) drawStopMark(g, S, false);
    if (isGuess()) drawGuessSquares(g, S);

    // Robots.
    game.robots.forEach((r, i) => {
      if (r.gone) return;
      g.save();
      g.translate((r.rx + 0.5) * S + r.bump, (r.ry + 0.5) * S);
      g.rotate(r.ang);
      g.scale(r.scale, r.scale);
      g.globalAlpha = r.alpha;
      g.drawImage(r.sprite, -S / 2, -S / 2, S, S);
      g.restore();
      drawRobotFlag(g, r, S);
      if (game.mode === 'quest' && game.robots.length > 1 && i === game.active && r.alpha > 0.5) {
        const bob = Math.round(Math.sin(now / 200) * 1.5) * SCALE;
        const cx = (r.rx + 0.5) * S;
        // The arrow sits on top of the costume tag when the tag is above the robot.
        const lift = costumeTags() && placeTag(r) === 0 ? TAG + TAG_GAP : 0;
        const top = r.ry * S - SCALE * 2 + bob - lift;
        g.fillStyle = '#0e1024';
        g.beginPath(); g.moveTo(cx - SCALE * 4, top - SCALE * 4); g.lineTo(cx + SCALE * 4, top - SCALE * 4); g.lineTo(cx, top + SCALE); g.fill();
        g.fillStyle = '#f2c230';
        g.beginPath(); g.moveTo(cx - SCALE * 3, top - SCALE * 3.5); g.lineTo(cx + SCALE * 3, top - SCALE * 3.5); g.lineTo(cx, top); g.fill();
      }
    });

    if (costumeTags()) game.robots.forEach((r) => drawCostumeTag(g, r, S));
    if (game.mode === 'quest') game.robots.forEach((r) => drawStayDots(g, r, S));

    if (isGuess()) drawGuessMarks(g, S);
    if (game.stopMark) drawStopMark(g, S, true);
    if (game.guide && !game.running) drawGuide(g, S, now);
    if (game.shownPiece) drawShownPiece(g, now, S);
    placeHand();

    // Sparkles.
    game.particles = game.particles.filter((p) => p.life > 0);
    game.particles.forEach((p) => {
      p.x += p.vx; p.y += p.vy; p.vy += 0.15; p.life--;
      g.fillStyle = p.color;
      g.fillRect(p.x, p.y, SCALE * 2, SCALE * 2);
    });
  }

  // ---------- Roversa Robot: the open floor ----------
  // The real robot may be driving down a hallway, so the screen shows no map:
  // an endless grid (one square for each Forward or Backward), the route
  // Roversa has driven since Start over with a dot where each piece ended,
  // and a camera that zooms out to keep the whole route in view.

  const FLOOR_MIN = 7; // squares across the view at its closest
  const FLOOR_PAD = 1.5; // squares kept around the route

  function newFloor() {
    return { path: [{ x: 0, y: 0 }], dots: [], cam: { x: 0.5, y: 0.5, span: FLOOR_MIN } };
  }

  // Like E.step, but nothing blocks the robot and there is no edge.
  function fieldStep(pos, cmd, occupied) {
    if (game.mode !== 'robot') return E.step(game.map.grid, pos, cmd, occupied);
    if (cmd !== 'F' && cmd !== 'B') return E.step([['.']], pos, cmd);
    const d = cmd === 'F' ? pos.dir : (pos.dir + 2) % 4;
    return { x: pos.x + E.DX[d], y: pos.y + E.DY[d], dir: pos.dir, result: 'move' };
  }

  // Where the camera wants to be: the route and Roversa, with some room around.
  function floorTarget(r) {
    const pts = game.floor.path.concat([{ x: r.rx, y: r.ry }]);
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    // One extra square on top leaves room for the step counter.
    const x0 = Math.min(...xs), x1 = Math.max(...xs) + 1, y0 = Math.min(...ys) - 1, y1 = Math.max(...ys) + 1;
    const span = Math.max(FLOOR_MIN, x1 - x0 + FLOOR_PAD * 2, y1 - y0 + FLOOR_PAD * 2);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, span };
  }

  function drawFloor(g, now, S) {
    const f = game.floor;
    const r = game.robots[0];
    if (!f || !r) return;
    const W = board.width, H = board.height;
    // Ease the camera toward its target, so zooming out is smooth.
    const to = floorTarget(r), cam = f.cam;
    const ease = game.fast ? 1 : 0.08;
    cam.x += (to.x - cam.x) * ease;
    cam.y += (to.y - cam.y) * ease;
    cam.span += (to.span - cam.span) * ease;
    const k = W / cam.span / S; // board pixels per sprite-scaled pixel
    const ox = W / 2 - cam.x * S * k, oy = H / 2 - cam.y * S * k;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#3d8b3d';
    g.fillRect(0, 0, W, H);
    g.setTransform(k, 0, 0, k, ox, oy);

    // Grid lines over the part of the floor in view.
    const left = Math.floor(-ox / k / S) - 1, right = Math.ceil((W - ox) / k / S) + 1;
    const top = Math.floor(-oy / k / S) - 1, bottom = Math.ceil((H - oy) / k / S) + 1;
    const line = Math.max(2, 1.5 / k);
    g.fillStyle = 'rgba(0, 0, 0, 0.2)';
    for (let x = left; x <= right; x++) g.fillRect(x * S - line / 2, top * S, line, (bottom - top) * S);
    for (let y = top; y <= bottom; y++) g.fillRect(left * S, y * S - line / 2, (right - left) * S, line);

    // The start square.
    g.drawImage(f.startPad, 0, 0, S, S);

    // The route: a dashed line through every square driven, out to where Roversa is now.
    const c = (v) => (v + 0.5) * S;
    g.save();
    g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    g.lineWidth = S * 0.08;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.setLineDash([S * 0.16, S * 0.14]);
    g.beginPath();
    f.path.forEach((p, i) => (i ? g.lineTo(c(p.x), c(p.y)) : g.moveTo(c(p.x), c(p.y))));
    g.lineTo(c(r.rx), c(r.ry));
    g.stroke();
    g.restore();
    f.dots.forEach((p, i) => {
      const last = i === f.dots.length - 1;
      g.fillStyle = last ? '#fbbd27' : '#ffffff';
      g.beginPath();
      g.arc(c(p.x), c(p.y), S * (last ? 0.12 : 0.09), 0, Math.PI * 2);
      g.fill();
    });

    g.save();
    g.translate(c(r.rx) + r.bump, c(r.ry));
    g.rotate(r.ang);
    g.scale(r.scale, r.scale);
    g.drawImage(r.sprite, -S / 2, -S / 2, S, S);
    g.restore();
    if (game.shownPiece) drawShownPiece(g, now, S);

    // Sparkles, in the same floor coordinates as the robot.
    game.particles = game.particles.filter((p) => p.life > 0);
    game.particles.forEach((p) => {
      p.x += p.vx; p.y += p.vy; p.vy += 0.15; p.life--;
      g.fillStyle = p.color;
      g.fillRect(p.x, p.y, SCALE * 2, SCALE * 2);
    });

    g.setTransform(1, 0, 0, 1, 0, 0);
    drawFloorReadouts(g, W);
  }

  // A step counter at the top left of the board.
  function drawFloorReadouts(g, W) {
    const u = W / 144; // the board is 144 sprite pixels across
    const n = game.program.length;
    const at = game.runIndex >= 0 ? game.runIndex + 1 : game.doneUpTo >= 0 ? game.doneUpTo + 1 : 0;
    if (n && at) {
      const text = tr('rplay.stepOf', { n: at, total: n });
      g.font = (6 * u) + 'px "Press Start 2P", monospace';
      const w = g.measureText(text).width;
      g.fillStyle = 'rgba(14, 16, 36, 0.75)';
      g.fillRect(4 * u, 4 * u, w + 8 * u, 14 * u);
      g.fillStyle = '#f4f1e6';
      g.textBaseline = 'middle';
      g.fillText(text, 8 * u, 11.5 * u);
    }
  }

  // Where the robot is on the open floor, for screen readers: "2 up and 1 right of the start".
  function floorWhere(x, y) {
    const parts = [];
    if (y) parts.push(tr(y < 0 ? 'floor.up' : 'floor.down', { n: Math.abs(y) }));
    if (x) parts.push(tr(x > 0 ? 'floor.right' : 'floor.left', { n: Math.abs(x) }));
    return parts.length ? tr('floor.from', { list: parts.join(tr('and')) }) : tr('floor.start');
  }

  // Where Roversa stopped on a run that missed: a dashed yellow square with a
  // "Stopped here" tag, and a faint Roversa there once the real one has gone back.
  function drawStopMark(g, S, tagOnly) {
    const m = game.stopMark;
    const r = game.robots[0];
    if (!tagOnly) {
      if (m.left && (m.x !== r.sx || m.y !== r.sy)) {
        g.save();
        g.translate((m.x + 0.5) * S, (m.y + 0.5) * S);
        g.rotate(m.ang);
        g.globalAlpha = 0.38;
        g.drawImage(r.sprite, -S / 2, -S / 2, S, S);
        g.restore();
      }
      g.save();
      g.strokeStyle = '#f2c230';
      g.lineWidth = SCALE * 1.5;
      g.setLineDash([SCALE * 3.5, SCALE * 2]);
      g.strokeRect(m.x * S + SCALE, m.y * S + SCALE, S - SCALE * 2, S - SCALE * 2);
      g.restore();
      return;
    }
    g.save();
    g.font = 'bold ' + Math.round(S * 0.24) + 'px ' + getComputedStyle(document.body).getPropertyValue('--body');
    g.textBaseline = 'middle';
    const text = tr('stoppedHere');
    const pad = S * 0.1, h = S * 0.34, w = g.measureText(text).width + pad * 2;
    const left = Math.max(SCALE, Math.min(board.width - w - SCALE, (m.x + 0.5) * S - w / 2));
    // Above the square, or below it on the top row.
    const top = m.y > 0 ? m.y * S - h - SCALE : (m.y + 1) * S + SCALE;
    g.fillStyle = '#0e1024';
    g.fillRect(left - SCALE, top - SCALE, w + SCALE * 2, h + SCALE * 2);
    g.fillStyle = '#f2c230';
    g.fillRect(left, top, w, h);
    g.fillStyle = '#0e1024';
    g.fillText(text, left + pad, top + h / 2 + 1);
    g.restore();
  }

  // ---------- Costume tags ----------
  // In a Dice Quest with several players, a small tag with each player's costume
  // sits next to their robot, so players can match the robot to its card on top
  // without relying on color. The tag never covers the robot, so its front stays
  // easy to see. It goes above the robot when that square is empty, else below,
  // left or right. When every side is taken it covers a rock or treasure rather
  // than another robot. It only changes sides while the robot stands still.
  const TAG = 7 * SCALE, TAG_GAP = SCALE; // board canvas pixels
  const TAG_SIDES = [[0, -1], [0, 1], [-1, 0], [1, 0]]; // above, below, left, right

  const costumeTags = () => game.mode === 'quest' && game.robots.length > 1;

  // Which side the robot's tag goes on: an index into TAG_SIDES.
  function placeTag(r) {
    if (r.tagSide != null && (Math.abs(r.rx - r.x) > 0.01 || Math.abs(r.ry - r.y) > 0.01)) return r.tagSide;
    const sides = TAG_SIDES.map(([dx, dy], side) => ({ side, x: r.x + dx, y: r.y + dy }))
      .filter((p) => E.inBounds(game.map.grid, p.x, p.y));
    const robotAt = (p) => game.robots.some((o) => o !== r && !o.gone && o.x === p.x && o.y === p.y);
    const thingAt = (p) => E.isBlocked(game.map.grid, p.x, p.y) || game.map.goals.some((q) => q.x === p.x && q.y === p.y);
    const pick = sides.find((p) => !robotAt(p) && !thingAt(p)) || sides.find((p) => !robotAt(p)) || sides[0];
    r.tagSide = pick ? pick.side : 0;
    return r.tagSide;
  }

  function drawCostumeTag(g, r, S) {
    if (r.gone || !r.character || r.alpha < 0.05) return;
    const [dx, dy] = TAG_SIDES[placeTag(r)];
    const cx = (r.rx + 0.5) * S + r.bump, cy = (r.ry + 0.5) * S;
    const reach = S / 2 + TAG_GAP + TAG / 2; // from the robot's middle to the tag's middle
    const x = Math.round(cx + dx * reach - TAG / 2), y = Math.round(cy + dy * reach - TAG / 2);
    const edge = SCALE / 2;
    g.save();
    g.globalAlpha = r.alpha;
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#0e1024';
    g.fillRect(x - edge, y - edge, TAG + edge * 2, TAG + edge * 2);
    g.fillStyle = r.css;
    g.fillRect(x, y, TAG, TAG);
    g.drawImage(r.character, x + SCALE / 4, y + SCALE / 4, TAG - SCALE / 2, TAG - SCALE / 2);
    g.restore();
  }

  // From the second turn in a row a robot ends on the same square, three dots
  // beside its costume tag count the turns (filled orange) toward going back
  // to the start. Without tags (one player) they sit above the robot.
  function drawStayDots(g, r, S) {
    if (r.gone || r.stay < 2 || r.alpha < 0.5 || r.x !== r.rx || r.y !== r.ry) return;
    const [dx, dy] = costumeTags() ? TAG_SIDES[placeTag(r)] : r.y === 0 ? TAG_SIDES[1] : TAG_SIDES[0];
    const reach = S / 2 + TAG_GAP + TAG / 2;
    const tx = Math.round((r.rx + 0.5) * S + dx * reach - TAG / 2);
    const ty = Math.round((r.ry + 0.5) * S + dy * reach - TAG / 2);
    const dot = 2 * SCALE, gap = SCALE;
    const w = E.STAY_LIMIT * dot + (E.STAY_LIMIT + 1) * gap, h = dot + 2 * gap;
    let x = costumeTags() ? tx + TAG + SCALE * 1.5 : Math.round((r.rx + 0.5) * S - w / 2);
    if (x + w > game.map.cols * S - SCALE) x = tx - w - SCALE * 1.5;
    const y = Math.round(ty + TAG / 2 - h / 2);
    g.save();
    g.fillStyle = '#0e1024';
    g.fillRect(x - SCALE / 2, y - SCALE / 2, w + SCALE, h + SCALE);
    g.fillStyle = '#ffffff';
    g.fillRect(x, y, w, h);
    for (let i = 0; i < E.STAY_LIMIT; i++) {
      g.fillStyle = i < r.stay ? '#e8590c' : '#c9ccd6';
      g.fillRect(x + gap + i * (dot + gap), y + gap, dot, dot);
    }
    g.restore();
  }

  // Roversa's flag stands up from its back right corner, like on the real robot.
  // It is drawn upright whichever way the robot faces, so it always reads as a flag.
  function drawRobotFlag(g, r, S) {
    if (!r.flag || r.alpha < 0.05) return;
    const px = SCALE * 0.5 * r.scale;
    const dx = 0.3 * S, dy = 0.36 * S;
    const c = Math.cos(r.ang), s = Math.sin(r.ang);
    const bx = (r.rx + 0.5) * S + r.bump + (dx * c - dy * s) * r.scale;
    // Keep the whole flag on the map when the robot is on the top row.
    const by = Math.max((r.ry + 0.5) * S + (dx * s + dy * c) * r.scale, r.flag.height * px);
    g.save();
    g.globalAlpha = r.alpha;
    g.drawImage(r.flag, bx - 12.5 * px, by - r.flag.height * px, r.flag.width * px, r.flag.height * px);
    g.restore();
  }

  // The running puzzle piece pops up just above the robot (below it on the top row)
  // and gently pulses while it runs, so players can match the move to the piece.
  function drawShownPiece(g, now, S) {
    const sp = game.shownPiece;
    const r = game.robots[game.active];
    const img = pieceImage(sp.t, sp.chosen, sp.copies);
    if (!r || !img.complete || r.alpha < 0.5) return;
    const age = now - sp.at;
    const pop = Math.min(1, age / 160);
    const pulse = game.running ? 1 + 0.06 * Math.sin(age / 90) : 1;
    const k = (0.6 + 0.4 * pop) * pulse;
    const w = S * 0.8 * k, h = w * 64 / 77;
    const cx = (r.rx + 0.5) * S;
    const above = r.ry >= 0.75;
    const cy = above ? r.ry * S - h / 2 + S * 0.05 : (r.ry + 1) * S + h / 2 - S * 0.05;
    g.save();
    g.globalAlpha = 0.25 + 0.75 * pop;
    g.fillStyle = 'rgba(14, 16, 36, 0.55)';
    g.fillRect(cx - w / 2 + SCALE, cy - h / 2 + SCALE * 2, w - SCALE * 2, h);
    g.imageSmoothingEnabled = true;
    g.drawImage(img, cx - w / 2, cy - h / 2, w, h);
    g.restore();
  }

  function drawCheck(g, x, y, size) {
    g.fillStyle = '#0e1024';
    g.beginPath(); g.arc(x + size / 2, y + size / 2, size / 2 + SCALE, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2fa84f';
    g.beginPath(); g.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = SCALE * 1.5;
    g.beginPath();
    g.moveTo(x + size * 0.25, y + size * 0.52);
    g.lineTo(x + size * 0.43, y + size * 0.7);
    g.lineTo(x + size * 0.76, y + size * 0.32);
    g.stroke();
  }

  function sparkle(x, y) {
    const S = T * SCALE;
    const colors = ['#fff59d', '#ffffff', '#ffd23f', '#7cf0a0', '#9fd4ff'];
    for (let i = 0; i < 26; i++) {
      game.particles.push({
        x: (x + 0.5) * S, y: (y + 0.4) * S,
        vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 8 - 2,
        life: 30 + Math.random() * 20, color: colors[i % colors.length],
      });
    }
  }

  // `alive` (optional) is checked every frame; once it says no, the tween stops where it is.
  function tween(obj, to, ms, alive) {
    return new Promise((resolve) => {
      const from = {};
      Object.keys(to).forEach((k) => { from[k] = obj[k]; });
      const t0 = performance.now();
      function tick(now) {
        if (alive && !alive()) { resolve(); return; }
        const p = game.fast ? 1 : Math.min(1, (now - t0) / ms);
        const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        Object.keys(to).forEach((k) => { obj[k] = from[k] + (to[k] - from[k]) * e; });
        if (p < 1) requestAnimationFrame(tick); else resolve();
      }
      requestAnimationFrame(tick);
    });
  }

  // ---------- Screens ----------

  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + id));
    window.scrollTo(0, 0);
    if (id === 'levels') { renderCostumeBar(); renderLevelGrid(); }
    if (id === 'robot' || id === 'dice-robot') renderRobotSetup();
    $('#code-promo').hidden = !(id === 'game' && game.mode === 'robot');
    setScreenAddress(id);
    document.dispatchEvent(new CustomEvent('roversa:screen', { detail: id }));
  }

  // Each screen gets its own address (for example .../level-3), so Reload and
  // the browser's Back button work, and Cloudflare Web Analytics counts each
  // screen as a page view. On the real site (quest.roversa.com, the old
  // github.io address) and the Cloudflare preview builds (*.pages.dev), where
  // 404.html turns a reloaded or shared screen address into a #link that
  // openFromHash opens again.
  const SITE_BASE = (['quest.roversa.com', 'roversa-robotics.github.io'].indexOf(location.hostname) >= 0 ||
    /\.pages\.dev$/.test(location.hostname)) ? location.pathname.replace(/[^/]*$/, '') : null;
  function screenAddress(id) {
    if (id === 'levels') return 'adventures';
    if (id === 'quest-setup') return 'dice-quest';
    if (id === 'net') return 'dice-quest-devices';
    if (id === 'robot') return 'enter-code-quest';
    if (id === 'dice-robot') return 'dice-quest-robot';
    if (id === 'code') return 'code-quest';
    if (id === 'game' && game.mode === 'robot') return game.robotPlay === 'roll' ? 'roversa-robot-roll-5' : 'roversa-robot-build-anything';
    if (id === 'game' && game.mode === 'level') {
      return game.level && game.level.stages ? 'tutorial' : 'level-' + (game.levelIndex + FIRST_NUM);
    }
    if (id === 'game') return game.net ? 'dice-quest-devices-play' : 'dice-quest-play';
    return '';
  }
  function setScreenAddress(id) {
    if (!SITE_BASE) return;
    const path = SITE_BASE + screenAddress(id);
    if (path === location.pathname) return;
    // A #link that opened the game is done with: each screen has its own address.
    try { history.pushState({ screen: id }, '', path + location.search); } catch (e) { /* not allowed here */ }
  }
  // The browser's Back button does what the game's own back or Home button does.
  window.addEventListener('popstate', () => {
    if (!SITE_BASE) return;
    const now = document.querySelector('.screen.active');
    const id = now ? now.id.replace('screen-', '') : 'title';
    if (id === 'game') $('#btn-back').click();
    else if (id === 'levels' || id === 'quest-setup' || id === 'robot' || id === 'code') show('title');
    else if (id === 'dice-robot') show('quest-setup');
  });

  document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => {
    SND.tap();
    // A new player's first tap on Adventures opens the Meet Roversa tutorial.
    if (b.dataset.go === 'levels' && firstVisit()) startLevel(0);
    // Code Quest's start page is for connecting: with a robot already
    // connected, go straight to the editor (Tom).
    else if (b.dataset.go === 'robot' && ROBOT && ROBOT.connected) show('code');
    else show(b.dataset.go);
  }));
  document.querySelectorAll('[data-players]').forEach((b) => b.addEventListener('click', () => { SND.tap(); chooseCharacters(Number(b.dataset.players)); }));
  $('#btn-ai').addEventListener('click', () => { SND.tap(); chooseAiLevel(); });

  $('#btn-back').addEventListener('click', () => {
    if (game.running) return;
    SND.tap();
    if (game.net) { netConfirmLeave(); return; }
    closeModal();
    game.guide = null;
    hand.hidden = true;
    // Roll 5 on a robot lives under Dice Quest now (Tom).
    show(game.mode === 'level' ? 'levels' : 'quest-setup');
  });

  // Sound and read-aloud buttons sit on every screen and share one setting each.
  const soundBtns = document.querySelectorAll('.btn-sound');
  function syncSoundBtn() { soundBtns.forEach((b) => b.classList.toggle('off', AUDIO.isMuted())); }
  soundBtns.forEach((b) => b.addEventListener('click', () => { AUDIO.setMuted(!AUDIO.isMuted()); syncSoundBtn(); SND.tap(); }));
  syncSoundBtn();

  // Read aloud: speaks messages and piece names for children who are still learning to read.
  let voiceOn = false;
  try { voiceOn = localStorage.getItem('roversa-voice') === '1'; } catch (e) { /* storage blocked */ }
  const voiceBtns = document.querySelectorAll('.btn-voice');
  function syncVoiceBtn() {
    voiceBtns.forEach((b) => {
      b.classList.toggle('off', !voiceOn);
      b.setAttribute('aria-pressed', String(voiceOn));
    });
  }
  // The most natural-sounding voice this device has for the current language.
  // Browsers default to a basic voice, but many devices also have much better
  // ones (Natural voices in Edge, Enhanced and Premium
  // voices on Apple devices). Novelty voices on Macs are skipped.
  const NOVELTY = /albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|superstar|trinoids|whisper|wobble|zarvox|ralph|fred|junior|kathy|grandpa|grandma|rocko|shelley|flo|eddy|reed|sandy/i;
  let voiceCache = { lang: null, voice: null };
  const badVoices = new Set();
  function bestVoice() {
    if (!('speechSynthesis' in window)) return null;
    const want = I18N.speechLang;
    if (voiceCache.lang === want && voiceCache.voice) return voiceCache.voice;
    const base = want.split('-')[0];
    let best = null, bestScore = -Infinity;
    speechSynthesis.getVoices().forEach((v) => {
      const lang = (v.lang || '').replace('_', '-');
      if (lang.split('-')[0].toLowerCase() !== base || badVoices.has(v.name)) return;
      let score = 0;
      if (lang.toLowerCase() === want.toLowerCase()) score += 2;
      if (/natural|neural/i.test(v.name)) score += 10;
      if (/premium/i.test(v.name)) score += 8;
      if (/enhanced/i.test(v.name)) score += 6;
      // Voices built into the device beat Chrome's online Google voices, which
      // say ROversa and stop working offline.
      if (v.localService) score += 3;
      if (/samantha|ava|allison|susan|zoe|evan|nathan|monica|mónica|paulina|marisol|jorge|lucia|lucía/i.test(v.name)) score += 2;
      if (/compact|espeak/i.test(v.name)) score -= 4;
      if (NOVELTY.test(v.name)) score -= 20;
      if (score > bestScore) { best = v; bestScore = score; }
    });
    voiceCache = { lang: want, voice: best };
    return best;
  }
  if ('speechSynthesis' in window) {
    speechSynthesis.addEventListener('voiceschanged', () => { voiceCache = { lang: null, voice: null }; });
  }

  // Chrome on a Mac stops speaking for good (until it restarts) when speech is
  // cancelled while the next line is still starting, which happened whenever
  // two lines came in the same moment ("Forward", then "Now press GO!"). So
  // lines never interrupt each other: each one finishes, then only the newest
  // waiting line is said. cancel() is used only to stop speech on purpose.
  // If a line hasn't started after a few seconds, it is tried once more and
  // then with the browser's default voice; if it never ends, we move on.
  let current = null;
  let waiting = null;
  let cancelledAt = 0;
  function cancelSpeech() {
    cancelledAt = Date.now();
    speechSynthesis.cancel();
  }
  function speakUtterance(u) {
    if (current) { waiting = u; return; }
    startUtterance(u, 0);
  }
  function startUtterance(u, attempt) {
    current = u;
    let started = false;
    let finished = false;
    const mark = () => { started = true; };
    const done = () => {
      if (finished || current !== u) return;
      finished = true;
      current = null;
      const next = waiting;
      waiting = null;
      if (next) startUtterance(next, 0);
    };
    u.addEventListener('start', mark);
    u.addEventListener('boundary', mark);
    u.addEventListener('end', done);
    u.addEventListener('error', (e) => {
      if (e.error === 'interrupted' || e.error === 'canceled') return;
      if (!started) retry(); else done();
    });
    const retry = () => {
      if (current !== u || started || finished) return;
      if (attempt >= 2) { done(); return; }
      finished = true;
      const again = new SpeechSynthesisUtterance(u.text);
      again.rate = u.rate;
      again.lang = u.lang;
      if (attempt === 0 && u.voice) again.voice = u.voice;
      else if (u.voice) { badVoices.add(u.voice.name); voiceCache = { lang: null, voice: null }; }
      again.onboundary = u.onboundary;
      again.onend = u.onend;
      cancelSpeech();
      current = null;
      startUtterance(again, attempt + 1);
    };
    // Give a cancel a moment to settle before speaking again.
    setTimeout(() => {
      if (current !== u || finished) return;
      if (speechSynthesis.paused) speechSynthesis.resume();
      speechSynthesis.speak(u);
      setTimeout(retry, 3000);
      // Some browsers never send 'end', so also move on as soon as the browser
      // says it has stopped talking; otherwise the AI Opponent would wait for
      // the timeout below before starting its turn.
      let heard = false;
      const watch = setInterval(() => {
        if (current !== u || finished) { clearInterval(watch); return; }
        if (speechSynthesis.speaking) heard = true;
        else if ((heard || started) && !speechSynthesis.pending) { clearInterval(watch); done(); }
      }, 200);
      // Don't let one line block the rest.
      setTimeout(() => { if (current === u && !finished) { cancelSpeech(); done(); } }, 4000 + u.text.length * 120);
    }, Math.max(0, cancelledAt + 300 - Date.now()));
  }
  function stopSpeech() {
    const busy = current || waiting;
    current = null;
    waiting = null;
    if (busy && 'speechSynthesis' in window) cancelSpeech();
  }
  function speaking() {
    return Boolean(current || waiting);
  }

  // `force` speaks even with read-aloud off: Code Quest reads a puzzle piece's
  // name on a long press.
  function say(text, force) {
    if ((!voiceOn && !force) || !('speechSynthesis' in window)) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 0.95;
      u.lang = I18N.speechLang;
      const v = bestVoice();
      if (v) u.voice = v;
      speakUtterance(u);
    } catch (e) { /* speech unavailable */ }
  }
  voiceBtns.forEach((b) => {
    b.hidden = !('speechSynthesis' in window);
    b.addEventListener('click', () => {
      voiceOn = !voiceOn;
      try { localStorage.setItem('roversa-voice', voiceOn ? '1' : '0'); } catch (e) { /* storage blocked */ }
      syncVoiceBtn();
      SND.tap();
      if (voiceOn) say(tr('msg.readAloudOn'));
      else stopSpeech();
    });
  });
  syncVoiceBtn();

  // Small action buttons show an icon with a short word under it.
  function labelButton(sel, label, aria) {
    const b = $(sel);
    b.querySelector('.btn-label').textContent = label;
    b.setAttribute('aria-label', aria);
  }

  const levelHint = () => (game.level.random ? tr('rand.hint.' + game.level.random) : I18N.levelText(game.levelIndex, game.level).hint);
  // Level numbers start at 1 after the Meet Roversa tutorial, which has a star instead.
  const FIRST_NUM = LEVELS[0] && LEVELS[0].stages ? 0 : 1;

  // Titles and button words on the game screen that depend on the mode and language.
  function syncGameText() {
    $('#btn-quest-help').hidden = game.mode !== 'quest';
    if (game.mode === 'level') {
      $('#game-title').textContent = game.level.random ? tr('rand.title.' + game.level.random)
        : (game.level.stages ? '\u2605' : (game.levelIndex + FIRST_NUM) + '.') + ' ' + I18N.levelText(game.levelIndex, game.level).name;
      if (game.level.random) $('#game-title').insertAdjacentHTML('afterbegin', dieSvg());
      $('#pool-label').textContent = tr(game.level.algorithms ? 'guess.label' : 'puzzlePieces');
      labelButton('#btn-reset', tr('startOver'), tr('startOver'));
      labelButton('#btn-clear', tr('clear'), tr('clearProgram'));
    } else if (game.mode === 'quest') {
      $('#game-title').textContent = tr('menu.quest');
      $('#pool-label').textContent = tr('yourRoll');
      labelButton('#btn-reset', tr('newGame'), tr('newGame'));
      labelButton('#btn-clear', tr('resetShort'), tr('resetPieces'));
    } else if (game.mode === 'robot') {
      $('#game-title').textContent = tr(game.robotPlay === 'roll' ? 'rplay.roll' : 'rplay.free');
      $('#pool-label').textContent = tr(game.robotPlay === 'roll' ? 'yourRoll' : 'puzzlePieces');
      labelButton('#btn-reset', tr('startOver'), tr('startOver'));
      labelButton('#btn-clear', tr(game.robotPlay === 'roll' ? 'resetShort' : 'clear'), tr(game.robotPlay === 'roll' ? 'resetPieces' : 'clearProgram'));
    }
  }

  function setMessage(text, kind) {
    const m = $('#message');
    m.textContent = text;
    m.className = 'message' + (kind ? ' ' + kind : '');
    if (!game.fast) say(text);
  }

  // Screen reader updates for things that only show on the map.
  function announce(text) {
    const sr = $('#sr-status');
    sr.textContent = '';
    setTimeout(() => { sr.textContent = text; }, 30);
  }

  const DIR_WORDS = named('dir.');
  const where = (x, y) => (game.mode === 'robot' ? floorWhere(x, y) : tr('where', { x: x + 1, y: y + 1 }));

  // Text version of the map for screen readers.
  function describeBoard() {
    if (!game.map) return;
    if (game.mode === 'robot') {
      const r = game.robots[0];
      board.setAttribute('aria-label', tr('sr.floor') + ' ' + tr('sr.robot', { who: 'Roversa', where: where(r.x, r.y), dir: DIR_WORDS[r.dir] }));
      return;
    }
    const parts = [tr('sr.map', { cols: game.map.cols, rows: game.map.rows })];
    game.robots.forEach((r) => {
      if (r.gone) return;
      parts.push(tr('sr.robot', { who: game.robots.length > 1 ? r.name : 'Roversa', where: where(r.x, r.y), dir: DIR_WORDS[r.dir] }));
    });
    game.map.goals.forEach((g) => {
      const done = game.robots.filter((r) => r.visited.has(g.id)).map((r) => r.name);
      const name = goalName(g.id);
      parts.push(tr('sr.goal', { goal: name.charAt(0).toUpperCase() + name.slice(1), where: where(g.x, g.y) }) +
        (done.length ? (game.robots.length > 1 ? tr('sr.visitedBy', { who: done.join(tr('and')) }) : tr('sr.visited')) : '') + '.');
    });
    // Obstacles inside the map (the tree border around most levels is left out).
    const blocked = [];
    game.map.grid.forEach((row, y) => row.forEach((ch, x) => {
      const edge = x === 0 || y === 0 || x === game.map.cols - 1 || y === game.map.rows - 1;
      if (E.isBlocked(game.map.grid, x, y) && !(edge && ch === 'T')) blocked.push(tr('sr.goal', { goal: tr('tileShort.' + ch), where: where(x, y) }));
    }));
    if (blocked.length) parts.push(tr('sr.blocked', { list: blocked.join('; ') }));
    if (game.guess && game.guess.flag) parts.push(tr('sr.flag', { where: where(game.guess.flag.x, game.guess.flag.y) }));
    board.setAttribute('aria-label', parts.join(' '));
  }

  // ---------- Level picker ----------

  const parCache = {};
  function par(i) {
    if (!(i in parCache)) {
      const sol = E.solve(LEVELS[i], LEVELS[i].slots);
      parCache[i] = sol ? sol.length : LEVELS[i].slots;
    }
    return parCache[i];
  }

  // The costume row above the levels: who is driving, and a button to change it.
  function renderCostumeBar() {
    const bar = $('#costume-bar');
    const ch = loadCostume();
    bar.innerHTML = '';
    const look = document.createElement('canvas');
    look.width = 32; look.height = 32;
    look.className = 'look';
    look.getContext('2d').drawImage(ch ? ch.sprite : SP.robot(), 0, 0);
    bar.appendChild(look);
    const label = document.createElement('span');
    label.className = 'who';
    if (ch) {
      const f = SP.flag(ch.flag);
      f.className = 'flag';
      label.append(f, tr('char.' + ch.id));
    } else label.textContent = 'Roversa';
    bar.appendChild(label);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn blue';
    btn.textContent = tr(ch ? 'costume.change' : 'costume.pick');
    btn.addEventListener('click', async () => {
      SND.tap();
      const pick = await pickCostume(tr('costume.title'), '', [], ch);
      if (pick) { saveCostume(pick); renderCostumeBar(); renderLevelGrid(); }
      $('#costume-bar .btn').focus();
    });
    bar.appendChild(btn);
  }

  function renderLevelGrid() {
    const grid = $('#level-grid');
    grid.innerHTML = '';
    const stars = loadStars();
    const costume = loadCostume();
    const thumbRobot = SP.robot(costume ? costume.flag : undefined);
    LEVELS.forEach((level, i) => {
      // A heading with the world's name before its first level.
      if (level.world && (i === 0 || LEVELS[i - 1].world !== level.world)) {
        const head = document.createElement('h3');
        head.className = 'level-world';
        head.textContent = tr('world.' + level.world);
        grid.appendChild(head);
      }
      const card = document.createElement('button');
      card.className = 'level-card';
      // The tutorial's card shows its last map.
      const src = level.stages ? level.stages[level.stages.length - 1] : level;
      const map = E.parseMap(src.map);
      const v = buildView(map, i + 1, level.world);
      const c = document.createElement('canvas');
      c.width = v.bg.width;
      c.height = v.bg.height;
      const g = c.getContext('2d');
      g.drawImage(v.bg, 0, 0);
      v.props.forEach((p) => g.drawImage(p.img, p.x * T, p.y * T, T, T));
      map.goals.forEach((goal) => g.drawImage(goalArt(goal.id, level.world), goal.x * T, goal.y * T, T, T));
      const st = map.starts['1'];
      g.save();
      g.translate(st.x * T + T / 2, st.y * T + T / 2);
      g.rotate((E.DIR_NAMES[src.startDir || 'N'] * Math.PI) / 2);
      g.drawImage(thumbRobot, -T / 2, -T / 2, T, T);
      g.restore();
      const n = stars[level.name] || 0;
      card.innerHTML = '<div class="num">' + (level.stages ? tr('tut.label') : tr('levelNum', { n: i + FIRST_NUM })) + '</div><div class="name"></div>' +
        '<div class="stars" aria-label="' + tr('sr.stars', { n }) + '">' +
        [0, 1, 2].map((k) => '<span class="' + (k < n ? 'on' : '') + '">&#9733;</span>').join('') + '</div>';
      card.querySelector('.name').textContent = I18N.levelText(i, level).name;
      card.prepend(c);
      card.addEventListener('click', () => { SND.tap(); startLevel(i); });
      grid.appendChild(card);
    });
    renderRandomCards(grid);
  }

  // ---------- Random Challenges ----------
  //
  // After the last world, one card per difficulty makes a fresh map from that
  // world's tiles (see js/random.js). The card's picture is a blurred made-up
  // map with a ? on it, so it never gives away the challenge.

  const RANDOM_KEY = 'roversa-random-solved';
  function loadSolved() {
    try { return JSON.parse(localStorage.getItem(RANDOM_KEY)) || {}; } catch (e) { return {}; }
  }
  function addSolved(diff) {
    const all = loadSolved();
    all[diff] = (all[diff] || 0) + 1;
    try { localStorage.setItem(RANDOM_KEY, JSON.stringify(all)); } catch (e) { /* storage blocked */ }
    return all[diff];
  }

  function renderRandomCards(grid) {
    const head = document.createElement('h3');
    head.className = 'level-world random-heading';
    head.textContent = tr('rand.heading');
    head.insertAdjacentHTML('afterbegin', dieSvg());
    grid.appendChild(head);
    const solved = loadSolved();
    RANDOM.ORDER.forEach((diff) => {
      const d = RANDOM.DIFFICULTIES[diff];
      let rows = null;
      while (!rows) rows = RANDOM.layout(diff, Math.random);
      const map = E.parseMap(rows);
      const v = buildView(map, 7, d.world);
      const c = document.createElement('canvas');
      c.width = v.bg.width;
      c.height = v.bg.height;
      const g = c.getContext('2d');
      g.drawImage(v.bg, 0, 0);
      v.props.forEach((p) => g.drawImage(p.img, p.x * T, p.y * T, T, T));
      map.goals.forEach((goal) => g.drawImage(goalArt(goal.id, d.world), goal.x * T, goal.y * T, T, T));
      const card = document.createElement('button');
      card.className = 'level-card random-card';
      card.innerHTML = '<div class="random-pic"><span class="random-q" aria-hidden="true">?</span></div>' +
        '<div class="num">' + tr('rand.' + diff) + '</div><div class="name"></div>' +
        '<div class="random-solved">&#9733; ' + tr('rand.solved', { n: solved[diff] || 0 }) + '</div>';
      card.querySelector('.name').textContent = tr('world.' + d.world);
      card.querySelector('.random-pic').prepend(c);
      card.addEventListener('click', () => {
        if (card.classList.contains('busy')) return;
        SND.tap();
        card.classList.add('busy');
        newChallenge(diff, () => card.classList.remove('busy'));
      });
      grid.appendChild(card);
    });
  }

  // Makes a new challenge, calls ready(), then starts it (if one could be made).
  function newChallenge(diff, ready) {
    RANDOM.generateSoon(diff, (level) => {
      ready();
      if (level) startRandom(level);
    });
  }

  function startRandom(level) {
    game.mode = 'level';
    game.floor = null;
    game.levelIndex = -1;
    game.level = level;
    game.quest = null;
    $('#btn-roll').hidden = true;
    syncGameText();
    setUpMap(level, Math.floor(Math.random() * 1000));
    setMessage(levelHint());
  }

  function finishRandomRun() {
    const level = game.level;
    const diff = level.random;
    const used = game.program.length;
    const best = level.best;
    const stars = used <= best ? 3 : used <= best + 2 ? 2 : 1;
    const solved = addSolved(diff);
    setMessage(tr('msg.didIt'), 'good');
    setTimeout(() => {
      SND.win();
      confetti();
      const harder = RANDOM.ORDER[RANDOM.ORDER.indexOf(diff) + 1];
      openModal(
        '<h3>' + tr('rand.done') + '</h3>' +
        '<div class="big-stars">' + [0, 1, 2].map((k) => '<span class="' + (k < stars ? 'on' : '') + '">&#9733;</span>').join('') + '</div>' +
        '<p>' + tr('modal.used', { n: used }) +
        (stars < 3 ? tr('modal.canYou', { n: best }) : tr('modal.fewest')) + '</p>' +
        '<p class="small random-count">' + dieSvg() + tr('rand.count.' + diff, { n: solved }) + '</p>' +
        '<div class="choices">' +
        '<button class="btn gray" data-act="again">' + tr('modal.tryAgain') + '</button>' +
        (harder ? '<button class="btn blue" data-act="harder">' + tr('rand.try.' + harder) + ' &#9654;</button>' : '') +
        '<button class="btn big green random-new" data-act="new">' + dieSvg() + tr('rand.new') + '</button>' +
        '</div>'
      );
      modal.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
        const act = b.dataset.act;
        if (act === 'again') { SND.tap(); closeModal(); return; }
        if (b.disabled) return;
        SND.tap();
        modal.querySelectorAll('[data-act]').forEach((x) => { x.disabled = true; });
        newChallenge(act === 'harder' ? harder : diff, closeModal);
      }));
      modal.querySelector('.btn.green').focus();
    }, 600);
  }

  // ---------- Starting a level or a quest ----------

  function enterGame() {
    game.guide = null;
    game.hideGoals = false;
    show('game');
    $('#screen-game').classList.toggle('quest-mode', usesTray());
    syncRobotBtn();
    $('#screen-game').classList.toggle('guess-mode', isGuess());
    game.guess = null;
    sizeBoard();
    clearStopMark();
    game.trail = [];
    game.particles = [];
    game.runIndex = -1;
    game.doneUpTo = -1;
    game.shownPiece = null;
    game.program = [];
    renderAll();
  }

  function startLevel(i) {
    const level = LEVELS[i];
    game.floor = null;
    game.mode = 'level';
    game.levelIndex = i;
    game.level = level;
    game.quest = null;
    $('#btn-roll').hidden = true;
    syncGameText();
    if (level.stages) {
      markSeen(TUTORIAL_KEY);
      loadStage(0);
      return;
    }
    setUpMap(level, i + 1);
    if (level.algorithms) { shuffleGuesses(); loadGuess(1); return; }
    setMessage(levelHint());
    const piece = () => { if (level.newPiece && !seen(NEW_PIECE_KEY + level.newPiece)) showNewPiece(); };
    if (missionIsNew(level)) showMission(piece);
    else piece();
  }

  // Puts a level's map (or one stage of the tutorial) on the board, with Roversa on its start.
  function setUpMap(src, seed) {
    game.map = E.parseMap(src.map);
    game.view = buildView(game.map, seed, game.level.world);
    game.robots = [makeRobot(game.map.starts['1'], E.DIR_NAMES[src.startDir || 'N'], 0)];
    const costume = loadCostume();
    if (costume) wearCostume(game.robots[0], costume);
    game.active = 0;
    game.limits = Object.assign({}, src.pieces);
    game.slots = src.slots;
    $('#scoreboard').hidden = !costume;
    enterGame();
  }

  // The costume picker: a pop-up with every costume. Costumes in taken can't be
  // picked. Resolves to the picked costume, or undefined if the pop-up was closed.
  function pickCostume(title, sub, taken, current) {
    return new Promise((resolve) => {
      openModal('<h3>' + title + '</h3>' + (sub ? '<p>' + sub + '</p>' : '') + '<div class="choices characters"></div>', resolve);
      const box = modal.querySelector('.characters');
      SP.CHARACTERS.forEach((ch) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'character';
        b.style.setProperty('--team', SP.FLAG_COLORS[ch.flag].css);
        b.setAttribute('aria-label', tr('char.' + ch.id));
        b.disabled = taken.includes(ch);
        if (ch === current) b.setAttribute('aria-pressed', 'true');
        const c = document.createElement('canvas');
        c.width = 32; c.height = 32;
        c.getContext('2d').drawImage(ch.sprite, 0, 0);
        b.appendChild(c);
        b.insertAdjacentHTML('beforeend', '<span></span>');
        const f = SP.flag(ch.flag);
        f.className = 'flag';
        b.querySelector('span').append(f, tr('char.' + ch.id));
        b.addEventListener('click', () => { SND.tap(); closeModal(ch); });
        box.appendChild(b);
      });
      const first = box.querySelector('[aria-pressed="true"]') || box.querySelector('button:not(:disabled)');
      if (first) first.focus();
    });
  }

  // Playing the AI Opponent starts with choosing how strong it is.
  function chooseAiLevel() {
    openModal('<h3>' + tr('ai.title') + '</h3><p>' + tr('ai.pick') + '</p><div class="choices ai-levels"></div>', (level) => {
      if (level) chooseCharacters(1, level);
    });
    const box = modal.querySelector('.ai-levels');
    AI.LEVELS.forEach((level) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ai-level ' + { easy: 'green', medium: 'blue', hard: 'red' }[level];
      b.innerHTML = '<span class="ai-level-name"></span><span class="ai-level-desc"></span>';
      b.querySelector('.ai-level-name').textContent = tr('ai.level.' + level);
      b.querySelector('.ai-level-desc').textContent = tr('ai.desc.' + level);
      b.addEventListener('click', () => { SND.tap(); closeModal(level); });
      box.appendChild(b);
    });
    box.querySelector('button').focus();
  }

  // Each player picks a robot costume before a new Dice Quest. Against the AI
  // Opponent only the player picks; the AI Opponent takes another costume.
  async function chooseCharacters(players, aiLevel) {
    netEnd();
    game.aiLevel = aiLevel || null;
    const picks = [];
    for (let i = 0; i < players; i++) {
      const pick = await pickCostume(players > 1 ? tr('modal.player', { n: i + 1 }) : tr('modal.pickRobot'),
        players > 1 ? tr('modal.pickRobotBang') : '', picks);
      const left = SP.CHARACTERS.filter((ch) => !picks.includes(ch));
      picks.push(pick || left[Math.floor(Math.random() * left.length)]);
      // Player 1's costume carries over to Adventures if none was picked there yet.
      if (i === 0 && pick && !loadCostume()) saveCostume(pick);
    }
    if (aiLevel) {
      const left = SP.CHARACTERS.filter((ch) => !picks.includes(ch));
      picks.push(left[Math.floor(Math.random() * left.length)]);
    }
    game.characters = picks;
    startQuest(picks.length);
  }

  // Dresses a robot in a costume: its flag, wheel color and name.
  function wearCostume(r, ch) {
    Object.assign(r, {
      character: ch.sprite, charId: ch.id,
      flagColor: ch.flag, css: SP.FLAG_COLORS[ch.flag].css,
      flag: SP.flag(ch.flag), sprite: SP.robot(ch.flag),
    });
  }

  // `rows` is the map when it comes from another device; otherwise a new one is made.
  function startQuest(players, rows) {
    game.mode = 'quest';
    game.floor = null;
    game.level = null;
    game.map = E.parseMap(rows || RANDOM.questMap(players));
    // Every device draws the same grass and flowers for a shared map.
    const seed = rows ? rows.join('').split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) : Math.floor(Math.random() * 1000);
    game.view = buildView(game.map, seed);
    game.robots = [];
    for (let i = 0; i < players; i++) game.robots.push(makeRobot(game.map.starts[String(i + 1)], RANDOM.QUEST_STARTS[i].dir, i, true));
    (game.characters || []).forEach((ch, i) => { if (game.robots[i]) wearCostume(game.robots[i], ch); });
    if (game.aiLevel && game.robots[1]) game.robots[1].ai = game.aiLevel;
    game.aiToken++;
    game.active = 0;
    game.tray = [];
    game.slots = 5;
    game.quest = { phase: 'roll', round: 1, winner: null };
    $('#scoreboard').hidden = false;
    $('#btn-roll').hidden = false;
    syncGameText();
    enterGame();
    promptRoll();
  }

  function promptRoll() {
    const r = game.robots[game.active];
    if (game.net) {
      setMessage(myTurn() ? tr('net.yourTurn', { robot: r.name }) : tr('net.waitRoll', { robot: r.name }), myTurn() ? '' : 'wait');
      return;
    }
    const who = game.robots.length > 1 ? tr('msg.whoPrefix', { robot: r.name }) : '';
    setMessage(tr('msg.pressRoll', { who }));
  }

  // `play` is 'roll' (roll 5 pieces, like Dice Quest) or 'free' (as many
  // Forward, Backward, Left and Right pieces as the robot can hold).
  function startRobot(play) {
    game.mode = 'robot';
    game.robotPlay = play;
    game.level = null;
    // The open floor has no map; Roversa starts at square 0,0 facing up.
    game.map = E.parseMap(['S']);
    game.view = { cols: 9, rows: 9 };
    game.floor = newFloor();
    game.resumeAt = 0;
    game.floor.startPad = SP.startPad(Math.floor(Math.random() * 1000));
    game.robots = [makeRobot(game.map.starts['1'], 0, 0)];
    game.active = 0;
    game.tray = [];
    if (play === 'roll') {
      game.limits = {};
      game.slots = 5;
      game.quest = { phase: 'roll' };
    } else {
      game.limits = { F: Infinity, B: Infinity, L: Infinity, R: Infinity };
      game.slots = (ROBOT && ROBOT.info && ROBOT.info.maxSteps) || 64;
      game.quest = null;
    }
    $('#scoreboard').hidden = true;
    $('#btn-roll').hidden = play !== 'roll';
    syncGameText();
    enterGame();
    robotHint();
  }

  function robotHint() {
    const real = ROBOT && ROBOT.connected;
    setMessage(tr('rplay.hint.' + game.robotPlay) + (real ? '' : ' ' + tr('rplay.screenOnly')));
  }

  function finishRobotRun() {
    const text = tr('rplay.done.' + game.robotPlay);
    if (game.quest) {
      game.quest.phase = 'roll';
      game.tray = [];
    }
    setMessage(text);
    renderAll();
  }

  // ---------- Program and pieces ----------

  const programEl = $('#program');
  const poolEl = $('#pool');

  // Pointer taps and drags are handled in startDrag. Keyboard users press Enter
  // or Space. Click events are not used here, because after a tap re-renders
  // the row, the browser can send the click to the new piece under the finger
  // and add it twice.
  function onActivate(el, fn) {
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      fn();
    });
  }

  // Re-rendering replaces the piece buttons, so keyboard focus is put back afterwards.
  let pendingFocus = null;
  function restoreFocus(area) {
    if (!pendingFocus || pendingFocus.area !== area) return;
    const f = pendingFocus;
    pendingFocus = null;
    const els = [...(area === 'program' ? programEl : poolEl).querySelectorAll('.piece')];
    let el = area === 'program' ? els[Math.min(f.index, els.length - 1)] : els.find((e) => e.dataset.t === f.t) || els[0];
    if (!el && area === 'program') el = poolEl.querySelector('.piece');
    if (!el) el = $('#btn-go');
    el.focus();
  }

  function usedCount(t) { return game.program.filter((p) => p.t === t).length; }

  function renderProgram(caretAt, hideIndex) {
    programEl.innerHTML = '';
    let shown = 0;
    game.program.forEach((p, i) => {
      if (i === game.resumeAt && showMarker()) addMarker();
      if (caretAt != null && shown === caretAt && i !== hideIndex) addCaret();
      const el = pieceEl(p.t, p.chosen, p.t === 'P' ? repeatCopies(game.program, i) : null);
      el.dataset.index = i;
      if (i === hideIndex) el.classList.add('ghost-src');
      else shown++;
      if (i === game.runIndex) el.classList.add('running');
      else if (i <= game.doneUpTo) el.classList.add('done');
      // After a wrong guess, numbers match the pieces to the numbers on the map.
      if (game.guess && game.guess.numbered) el.insertAdjacentHTML('beforeend', '<span class="step-num">' + (i + 1) + '</span>');
      el.setAttribute('aria-label', tr('sr.programPiece', { name: el.getAttribute('aria-label'), n: i + 1, total: game.program.length }));
      el.addEventListener('pointerdown', (e) => startDrag(e, 'program', i, el));
      onActivate(el, () => { pendingFocus = { area: 'program', index: i }; tapProgram(i); });
      el.addEventListener('keydown', (e) => {
        if (!editable()) return;
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          pendingFocus = { area: 'program', index: i };
          removePiece(i);
        } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowUp') && i > 0) {
          e.preventDefault();
          pendingFocus = { area: 'program', index: i - 1 };
          movePiece(i, i - 1);
        } else if ((e.key === 'ArrowRight' || e.key === 'ArrowDown') && i < game.program.length - 1) {
          e.preventDefault();
          pendingFocus = { area: 'program', index: i + 1 };
          movePiece(i, i + 1);
        }
      });
      programEl.appendChild(el);
    });
    if (caretAt != null && shown === caretAt) addCaret();
    if (game.resumeAt >= game.program.length && showMarker()) addMarker();
    // Building freely, the row shows a few empty slots rather than all of them.
    const slots = freeBuild() ? Math.min(game.slots, Math.max(10, game.program.length + 1)) : game.slots;
    for (let i = game.program.length; i < slots; i++) {
      const s = document.createElement('div');
      s.className = 'slot';
      programEl.appendChild(s);
    }
    programEl.setAttribute('aria-label', tr('sr.program', { n: game.program.length, total: game.slots }));
    restoreFocus('program');
  }

  function addCaret() {
    const c = document.createElement('div');
    c.className = 'caret';
    programEl.appendChild(c);
  }

  // ---------- Build anything: the marker ----------
  // The real robot stays where a run stopped, so GO and STEP carry on from
  // there: from the green play marker, which sits after the last piece that ran.
  // Pieces added after it run next. Dragging it back (or the arrow keys)
  // replays pieces from that point, starting where Roversa is now.

  const showMarker = () => freeBuild() && game.program.length > 0;

  function addMarker() {
    const m = document.createElement('div');
    m.className = 'resume';
    m.tabIndex = 0;
    m.setAttribute('role', 'slider');
    m.setAttribute('aria-valuemin', '0');
    m.setAttribute('aria-valuemax', String(game.program.length));
    m.setAttribute('aria-valuenow', String(game.resumeAt));
    m.setAttribute('aria-label', tr('marker.label'));
    m.title = tr('marker.label');
    m.addEventListener('pointerdown', startMarkerDrag);
    m.addEventListener('keydown', (e) => {
      if (!editable()) return;
      const by = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
      if (!by && e.key !== 'Home') return;
      e.preventDefault();
      moveMarker(e.key === 'Home' ? 0 : game.resumeAt + by);
      const again = programEl.querySelector('.resume');
      if (again) again.focus();
    });
    programEl.appendChild(m);
  }

  function moveMarker(at) {
    at = Math.max(0, Math.min(game.program.length, at));
    if (at === game.resumeAt) return;
    game.resumeAt = at;
    clearRunMarks();
    renderAll();
  }

  function startMarkerDrag(e) {
    if (!editable() || (e.button != null && e.button > 0)) return;
    e.preventDefault();
    const onMove = (ev) => {
      const at = insertionIndex(ev);
      if (at !== game.resumeAt) moveMarker(at);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      programEl.classList.remove('marker-drag');
      if (game.resumeAt < game.program.length) setMessage(tr('marker.moved', { n: game.resumeAt + 1 }));
    };
    programEl.classList.add('marker-drag');
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function renderPool() {
    poolEl.innerHTML = '';
    if (isGuess()) {
      renderGuessCard();
    } else if (game.mode === 'level' || freeBuild()) {
      E.COMMANDS.forEach((t) => {
        if (!(t in game.limits)) return;
        const left = game.limits[t] - usedCount(t);
        const el = pieceEl(t);
        if (left !== Infinity) el.insertAdjacentHTML('beforeend', '<span class="count">' + left + '</span>');
        el.setAttribute('aria-label', left === Infinity ? PIECE_NAMES[t] : tr('sr.poolPiece', { name: PIECE_NAMES[t], n: left }));
        if (left <= 0) el.classList.add('empty');
        el.addEventListener('pointerdown', (e) => startDrag(e, 'pool', t, el));
        onActivate(el, () => { pendingFocus = { area: 'pool', t }; addPiece(t); });
        poolEl.appendChild(el);
      });
    } else {
      game.tray.forEach((p) => {
        const el = pieceEl(p.t);
        el.addEventListener('pointerdown', (e) => startDrag(e, 'pool', p.id, el));
        onActivate(el, () => { pendingFocus = { area: 'pool', t: p.t }; addPiece(p.id); });
        poolEl.appendChild(el);
      });
      if (!game.tray.length && game.quest.phase === 'arrange' && !othersTurn()) {
        poolEl.innerHTML = '<span class="tip"></span>';
        poolEl.firstChild.textContent = tr('msg.allPlaced');
      }
    }
    restoreFocus('pool');
  }

  function renderScoreboard() {
    const sb = $('#scoreboard');
    if (game.mode !== 'quest' && !(game.robots[0] && game.robots[0].charId)) return;
    sb.innerHTML = '';
    // Three or four players share a compact 2x2 board.
    sb.classList.toggle('many', game.robots.length > 2);
    game.robots.forEach((r, i) => {
      const box = document.createElement('div');
      box.className = 'score' + (i === game.active && game.robots.length > 1 ? ' turn' : '');
      // In Dice Quest each card is the color of its robot's flag and wheels.
      if (game.mode === 'quest') { box.classList.add('team'); box.style.setProperty('--team', r.css); }
      const icon = document.createElement('canvas');
      const look = r.character || r.sprite;
      icon.width = look.width; icon.height = look.height;
      icon.getContext('2d').drawImage(look, 0, 0);
      box.appendChild(icon);
      // A Dice Quest card's color already shows the robot's flag.
      if (game.mode !== 'quest') {
        const flagIcon = document.createElement('canvas');
        flagIcon.className = 'flag';
        flagIcon.width = r.flag.width; flagIcon.height = r.flag.height;
        flagIcon.getContext('2d').drawImage(r.flag, 0, 0);
        box.appendChild(flagIcon);
      }
      const label = document.createElement('span');
      label.className = 'name';
      label.textContent = r.ai ? r.baseName : r.name;
      if (game.robots.length > 1 && i === game.active) box.setAttribute('aria-label', tr('sr.turn', { team: r.name }));
      box.appendChild(label);
      // On several devices: this device's robot, and players who dropped or left.
      if (game.net) {
        if (r.seat === game.net.seat) {
          const you = document.createElement('span');
          you.className = 'you-tag';
          you.textContent = tr('net.you');
          box.appendChild(you);
        }
        const away = r.gone ? tr('net.left') : netAway(r.seat) ? tr('net.offline') : '';
        if (away) {
          box.classList.add('away');
          const note = document.createElement('span');
          note.className = 'net-note';
          note.textContent = away;
          box.appendChild(note);
          label.setAttribute('aria-label', r.name + ', ' + away);
        }
      }
      // In Adventures the costume is shown on its own; the treasures are on the map.
      if (game.mode !== 'quest') { sb.appendChild(box); return; }
      const goals = document.createElement('div');
      goals.className = 'goal-icons';
      ['A', 'B', 'C'].forEach((id) => {
        const gc = document.createElement('canvas');
        gc.width = 32; gc.height = 32;
        gc.getContext('2d').drawImage(SP.goals[id], 0, 0);
        if (r.visited.has(id)) gc.classList.add('got');
        gc.setAttribute('aria-label', tr(r.visited.has(id) ? 'sr.goalVisited' : 'sr.goalNotYet', { goal: GOAL_NAMES[id] }));
        goals.appendChild(gc);
      });
      box.appendChild(goals);
      // The AI Opponent gets a small AI tag by its name; screen readers also hear its level.
      if (r.ai) {
        const badge = document.createElement('span');
        badge.className = 'ai-badge';
        badge.textContent = tr('ai.short');
        badge.setAttribute('aria-label', tr('ai.badge', { level: tr('ai.level.' + r.ai) }));
        box.appendChild(badge);
      }
      sb.appendChild(box);
    });
  }

  // True while it is the AI Opponent's turn, when the player's controls are locked.
  function isAiTurn() {
    return game.mode === 'quest' && !!game.robots[game.active] && !!game.robots[game.active].ai;
  }

  // In a game on several devices: is it this device's turn?
  function myTurn() {
    return !!game.net && !!game.robots[game.active] && game.robots[game.active].seat === game.net.seat;
  }

  // Someone else is playing this turn (the AI Opponent, or another device), so this player's controls are locked.
  function othersTurn() {
    return isAiTurn() || (game.mode === 'quest' && !!game.net && !myTurn());
  }

  // Roversa Robot: building with any basic pieces, or with 5 rolled ones like Dice Quest.
  function freeBuild() { return game.mode === 'robot' && game.robotPlay === 'free'; }
  function usesTray() { return game.mode === 'quest' || (game.mode === 'robot' && game.robotPlay === 'roll'); }

  function renderButtons() {
    const busy = game.running || game.rolling || othersTurn();
    const quest = game.quest;
    const goReady = game.program.length > 0 && (!quest || (quest.phase === 'arrange' && game.tray.length === 0)) &&
      (!freeBuild() || game.resumeAt < game.program.length);
    const gs = game.guess;
    $('#btn-go').disabled = busy || !goReady || (!!gs && (gs.phase !== 'pick' || !gs.flag));
    // After a wrong guess the same algorithm cannot be guessed again: Watch again or Try another.
    $('#btn-go').hidden = !!gs && gs.phase === 'wrong';
    $('#btn-step').disabled = busy || !goReady;
    $('#btn-reset').disabled = game.running || game.rolling;
    $('#btn-clear').disabled = busy || !game.program.length || (quest && (quest.phase !== 'arrange' || !!game.stepping));
    // While the die rolls, the rolled pieces take the button's place.
    $('#btn-roll').hidden = !quest || quest.phase !== 'roll' || game.rolling || othersTurn();
    // On a game with several devices, "New game" is the host's, at the end; leaving is the back button.
    $('#btn-reset').hidden = !!game.net;
    $('#screen-game .controls-col').classList.toggle('watching', !!game.net && othersTurn());
    $('#btn-roll').disabled = busy;
  }

  function renderAll() {
    describeBoard();
    renderPool();
    renderProgram();
    renderScoreboard();
    renderGoalBar();
    renderButtons();
    syncGuide();
    netShowArranging();
  }

  function editable() {
    if (game.running || game.rolling || othersTurn() || isGuess()) return false;
    // Once a Dice Quest program starts stepping, the robot has moved, so the turn is locked in.
    return !game.quest || (game.quest.phase === 'arrange' && !game.stepping);
  }

  // After a run, editing the program clears the old run's marks.
  function clearRunMarks() {
    game.runIndex = -1;
    // Building freely, the pieces before the marker have already run.
    game.doneUpTo = freeBuild() ? game.resumeAt - 1 : -1;
    game.stepping = null;
    game.shownPiece = null;
    if (game.guide) game.guide.bad = null;
  }

  async function addPiece(key, at) {
    if (!editable() || guideBlocks('add', key)) return;
    if (game.program.length >= game.slots) {
      setMessage(tr('msg.full'), 'bad');
      SND.bump();
      return;
    }
    let piece;
    if (game.mode === 'level' || freeBuild()) {
      if (game.limits[key] - usedCount(key) <= 0) { SND.bump(); return; }
      piece = { id: uid(), t: key };
      if (key === 'W') {
        piece.chosen = await pickWild();
        if (!piece.chosen || game.limits[key] - usedCount(key) <= 0 || game.program.length >= game.slots) return;
      }
    } else {
      const idx = game.tray.findIndex((p) => p.id === key);
      if (idx < 0) return;
      piece = { id: key, t: game.tray[idx].t };
      if (piece.t === 'W') {
        piece.chosen = await pickWild();
        if (!piece.chosen) return;
      }
      game.tray.splice(game.tray.findIndex((p) => p.id === key), 1);
    }
    if (at == null || at > game.program.length) at = game.program.length;
    // A piece put in before the marker joins the pieces that already ran.
    if (freeBuild() && at < game.resumeAt) game.resumeAt++;
    clearRunMarks();
    game.program.splice(at, 0, piece);
    SND.drop();
    say(PIECE_NAMES[piece.chosen || piece.t]);
    guideAfterAdd();
    renderAll();
  }

  function removePiece(i) {
    if (!editable() || guideBlocks('remove')) return;
    const [p] = game.program.splice(i, 1);
    if (usesTray()) game.tray.push({ id: p.id, t: p.t });
    if (freeBuild() && i < game.resumeAt) game.resumeAt--;
    clearRunMarks();
    SND.remove();
    renderAll();
  }

  function tapProgram(i) { removePiece(i); }

  function movePiece(from, to) {
    if (guideBlocks('move')) { renderAll(); return; }
    const [p] = game.program.splice(from, 1);
    game.program.splice(to, 0, p);
    clearRunMarks();
    SND.drop();
    renderAll();
  }

  // ---------- Drag and drop (mouse and touch) ----------

  let drag = null;

  function startDrag(e, src, key, el) {
    if (!editable() || (e.button != null && e.button > 0)) return;
    if (src === 'pool' && el.classList.contains('empty')) { SND.bump(); return; }
    if (src === 'pool' ? guideBlocks('add', key) : guideBlocks('remove')) return;
    e.preventDefault();
    drag = { src, key, el, x0: e.clientX, y0: e.clientY, moved: false, ghost: null, insert: null };
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragEnd);
    window.addEventListener('pointercancel', onDragCancel);
  }

  function overProgram(e) {
    const r = programEl.getBoundingClientRect();
    const pad = 24;
    return e.clientX > r.left - pad && e.clientX < r.right + pad && e.clientY > r.top - pad && e.clientY < r.bottom + pad;
  }

  function insertionIndex(e) {
    const els = [...programEl.querySelectorAll('.piece')].filter((el) => !el.classList.contains('ghost-src'));
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect();
      if (e.clientY < r.top) return i;
      if (e.clientY <= r.bottom && e.clientX < r.left + r.width / 2) return i;
    }
    return els.length;
  }

  function onDragMove(e) {
    if (!drag) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8) return;
      drag.moved = true;
      const g = drag.el.cloneNode(true);
      g.classList.add('drag-ghost');
      g.classList.remove('running', 'done');
      g.style.width = drag.el.offsetWidth + 'px';
      g.style.height = drag.el.offsetHeight + 'px';
      document.body.appendChild(g);
      drag.ghost = g;
      if (drag.src === 'program') renderProgram(null, drag.key);
    }
    drag.ghost.style.left = e.clientX + 'px';
    drag.ghost.style.top = e.clientY + 'px';
    const over = overProgram(e);
    programEl.classList.toggle('drop-target', over);
    const fits = drag.src === 'program' || game.program.length < game.slots;
    const idx = over && fits ? insertionIndex(e) : null;
    if (idx !== drag.insert) {
      drag.insert = idx;
      renderProgram(idx, drag.src === 'program' ? drag.key : null);
    }
  }

  function endDragListeners() {
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragEnd);
    window.removeEventListener('pointercancel', onDragCancel);
    programEl.classList.remove('drop-target');
    if (drag && drag.ghost) drag.ghost.remove();
  }

  function onDragCancel() {
    endDragListeners();
    drag = null;
    renderAll();
  }

  function onDragEnd() {
    const d = drag;
    endDragListeners();
    drag = null;
    if (!d) return;
    if (!d.moved) {
      if (d.src === 'pool') addPiece(d.key);
      else removePiece(d.key);
    } else if (d.insert != null) {
      if (d.src === 'pool') addPiece(d.key, d.insert);
      else movePiece(d.key, d.insert);
    } else if (d.src === 'program') {
      removePiece(d.key);
    } else {
      renderAll();
    }
  }

  // ---------- Pop-ups ----------

  const modal = $('#modal');
  let modalClose = null;

  let modalOpenedAt = 0;

  let modalReturnFocus = null;

  function openModal(html, onClose) {
    modalOpenedAt = performance.now();
    if (modal.hidden) modalReturnFocus = document.activeElement;
    $('#modal-body').innerHTML = html;
    modal.hidden = false;
    modalClose = onClose || null;
    const first = modal.querySelector('button');
    if (first) first.focus();
  }

  function closeModal(value) {
    if (modal.hidden) return;
    modal.hidden = true;
    const cb = modalClose;
    modalClose = null;
    if (cb) cb(value);
    if (modal.hidden) {
      const back = modalReturnFocus && modalReturnFocus !== document.body && document.contains(modalReturnFocus) ? modalReturnFocus : null;
      if (back) back.focus();
      else if ($('#screen-game').classList.contains('active')) $('#btn-go').focus();
    }
    modalReturnFocus = null;
  }

  // The tap that opened a pop-up can also land on it; ignore clicks right after it opens.
  modal.addEventListener('click', (e) => {
    if (performance.now() - modalOpenedAt < 400) { e.stopPropagation(); return; }
    if (e.target === modal) closeModal(null);
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(null); });

  function pickWild() {
    return new Promise((resolve) => {
      openModal('<h3>' + tr('modal.wild') + '</h3><p>' + tr('modal.wildWhich') + '</p><div class="choices"></div>', resolve);
      const box = modal.querySelector('.choices');
      ['F', 'B', 'L', 'R'].forEach((t) => {
        const el = pieceEl(t);
        el.addEventListener('click', () => { SND.tap(); closeModal(t); });
        box.appendChild(el);
      });
      box.querySelector('button').focus();
    });
  }

  function confetti() {
    const box = $('#confetti');
    const colors = ['#8e43c6', '#124eaf', '#f56a00', '#fbbd27', '#ff3638', '#37c563'];
    for (let i = 0; i < 70; i++) {
      const c = document.createElement('div');
      c.className = 'confetto';
      c.style.left = Math.random() * 100 + 'vw';
      c.style.background = colors[i % colors.length];
      c.style.animationDuration = 1.8 + Math.random() * 1.6 + 's';
      c.style.animationDelay = Math.random() * 0.4 + 's';
      box.appendChild(c);
      setTimeout(() => c.remove(), 4000);
    }
  }

  // ---------- Guided tutorial and new puzzle pieces ----------

  // game.guide is null, or, in the Meet Roversa tutorial (see js/levels.js),
  //   { stage, step, need, bad, wait }
  //       need: how many of the step's piece the algorithm must hold to move on,
  //       bad: the piece that bumped, wait: between steps, nothing works
  // While the hand guides, only the thing it points at works, and the rest dims.

  const TUTORIAL_KEY = 'roversa-tutorial-seen';
  const NEW_PIECE_KEY = 'roversa-new-seen-';
  function seen(key) {
    try { return localStorage.getItem(key) === '1'; } catch (e) { return false; }
  }
  function markSeen(key) {
    try { localStorage.setItem(key, '1'); } catch (e) { /* storage blocked */ }
  }
  // A player who has never opened the tutorial or finished a level.
  function firstVisit() {
    return !!(LEVELS[0] && LEVELS[0].stages) && !seen(TUTORIAL_KEY) && !Object.keys(loadStars()).length;
  }

  // A pixel-art pointing hand.
  const hand = document.createElement('div');
  hand.className = 'guide-hand';
  hand.hidden = true;
  hand.setAttribute('aria-hidden', 'true');
  hand.innerHTML = '<svg viewBox="0 0 12 14" shape-rendering="crispEdges">' +
    '<path fill="#14172e" d="M3 0h2v1h1v4h2v1h2v1h1v1h1v5h-1v1h-1v1H4v-1H3v-1H2v-1H1V9H0V7h1V6h2V1z"/>' +
    '<path fill="#fff" d="M4 1h1v5h1v-1h2v1h-1v1h1v-1h2v1h-1v1h1v-1h1v4h-1v1h-1v1H5v-1H4v-1H3v-1H2V9H1V8h1v1h1v1h1z"/></svg>';
  document.body.appendChild(hand);
  let handAt = null; // { el } or { robot }

  function guideStep() {
    const gd = game.guide;
    if (!gd || !game.level || !game.level.stages) return null;
    return game.level.stages[gd.stage].guide[gd.step] || null;
  }

  function loadStage(k) {
    setUpMap(game.level.stages[k], game.levelIndex + 1 + k);
    game.guide = { stage: k, step: -1 };
    nextGuideStep();
  }

  function nextGuideStep() {
    const gd = game.guide;
    gd.step++;
    gd.bad = null;
    gd.wait = false;
    const spec = guideStep();
    gd.need = spec.do === 'add' ? usedCount(spec.t) + (spec.n || 1) : 0;
    game.hideGoals = spec.do === 'robot';
    setMessage(tr(spec.say), 'guide');
    renderAll();
  }

  // The "Your mission" pop-up: the level's destinations to visit and the obstacles
  // to drive around. It opens by itself when the map has a destination or obstacle
  // the player has not met yet, before the New puzzle piece pop-up.
  const MISSION_KEY = 'roversa-mission-seen-';
  const OBSTACLES = 'LVOMPKY*%#';

  function missionParts(level) {
    const goals = E.parseMap(level.map).goals.map((g) => g.id);
    const obstacles = [...new Set(level.map.join(''))].filter((ch) => OBSTACLES.includes(ch));
    const keys = goals.map((id) => 'goal-' + level.world + '-' + id).concat(obstacles.map((ch) => 'tile-' + ch));
    return { goals, obstacles, keys };
  }

  function missionIsNew(level) {
    if (!level.world || level.algorithms || level.stages || level.random) return false;
    return missionParts(level).keys.some((k) => !seen(MISSION_KEY + k));
  }

  // One map square for the pop-up: a destination or an obstacle on its world's ground.
  function missionTile(w, ch, isGoal) {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    const g = c.getContext('2d');
    const prop = SP.WORLDS[w].props[ch];
    g.drawImage(SP.worldTile(w, isGoal || prop ? '.' : ch, 7, () => '.'), 0, 0, 32, 32);
    if (isGoal) g.drawImage(goalArt(ch, w), 0, 0, 32, 32);
    else if (prop) g.drawImage(prop, 0, 0, 32, 32);
    return c;
  }

  // `then` runs once the pop-up closes (the New puzzle piece pop-up, when there is one).
  function showMission(then) {
    const level = game.level;
    const w = level.world;
    const { goals, obstacles, keys } = missionParts(level);
    keys.forEach((k) => markSeen(MISSION_KEY + k));
    const visit = goals.length === 1 ? tr('mission.visit1') : goals.length === 2 ? tr('mission.visit2') : tr('mission.visitN', { n: goals.length });
    openModal(
      '<h3>' + tr('mission.title') + '</h3>' +
      '<div class="mission-sec"><div class="mission-row goals"></div><p>' + visit + '</p></div>' +
      (obstacles.length ? '<div class="mission-sec avoid"><div class="mission-row obstacles"></div><p>' + tr('mission.avoid') + '</p></div>' : '') +
      '<div class="choices"><button class="btn big green" data-act="ok">' + tr('mission.ok') + '</button></div>',
      () => { if (then) setTimeout(then, 150); }
    );
    const goalRow = modal.querySelector('.mission-row.goals');
    goals.forEach((id, i) => {
      const c = missionTile(w, id, true);
      c.style.animationDelay = i * 0.3 + 's';
      c.setAttribute('role', 'img');
      c.setAttribute('aria-label', goalName(id));
      goalRow.appendChild(c);
    });
    const obstacleRow = modal.querySelector('.mission-row.obstacles');
    obstacles.forEach((ch) => {
      const item = document.createElement('div');
      item.className = 'obstacle';
      item.appendChild(missionTile(w, ch, false));
      const label = document.createElement('span');
      label.textContent = tr('tileShort.' + ch);
      item.appendChild(label);
      obstacleRow.appendChild(item);
    });
    say(tr('mission.title') + '. ' + visit + (obstacles.length ? ' ' + tr('mission.avoid') : ''));
    modal.querySelector('[data-act="ok"]').addEventListener('click', () => { SND.tap(); closeModal(); });
  }

  // Adventures: the destinations to visit, above the map, ticked off as Roversa reaches them.
  function renderGoalBar() {
    const bar = $('#goal-bar');
    const level = game.mode === 'level' ? game.level : null;
    const on = !!(level && level.world && !level.algorithms && !level.stages && game.map);
    bar.hidden = !on;
    if (!on) return;
    const box = bar.querySelector('.goal-bar-icons');
    box.innerHTML = '';
    const r = game.robots[0];
    game.map.goals.forEach((goal) => {
      const got = !!(r && r.visited.has(goal.id));
      const chip = document.createElement('span');
      chip.className = 'goal-chip' + (got ? ' got' : '');
      chip.setAttribute('role', 'img');
      chip.setAttribute('aria-label', tr(got ? 'sr.goalVisited' : 'sr.goalNotYet', { goal: goalName(goal.id) }));
      const c = document.createElement('canvas');
      c.width = 32;
      c.height = 32;
      c.getContext('2d').drawImage(goalArt(goal.id), 0, 0);
      chip.appendChild(c);
      box.appendChild(chip);
    });
  }

  // A level's new puzzle piece gets a pop-up the first time the level opens.
  // The ? button next to the hint shows it again.
  function showNewPiece() {
    const t = game.level.newPiece;
    markSeen(NEW_PIECE_KEY + t);
    openModal(
      '<h3>' + tr('new.title') + '</h3>' +
      '<div class="new-piece" role="img" aria-label="' + PIECE_NAMES[t] + '">' + pieceSvg(t) + '</div>' +
      '<p>' + tr('new.' + t) + '</p>' +
      '<div class="choices"><button class="btn big green" data-act="ok">' + tr('new.ok') + '</button></div>'
    );
    say(tr('new.title') + ' ' + tr('new.' + t));
    modal.querySelector('[data-act="ok"]').addEventListener('click', () => { SND.tap(); closeModal(); });
  }

  // True when the hand is guiding and this action isn't the one it points at.
  function guideBlocks(action, key) {
    const gd = game.guide;
    if (!gd) return false;
    const spec = guideStep();
    if (gd.wait || !spec) return true;
    if (spec.do === 'free') return false;
    if (spec.do === 'add') return !(action === 'add' && key === spec.t);
    if (spec.do === 'go') return action !== 'go';
    return true;
  }

  function guideAfterAdd() {
    const gd = game.guide;
    if (!gd) return;
    const spec = guideStep();
    if (spec && spec.do === 'add' && usedCount(spec.t) >= gd.need) nextGuideStep();
  }

  // "Tap Roversa": it nudges forward, so the front is easy to see, and the duck pops up.
  function tapRobot() {
    const gd = game.guide;
    const spec = guideStep();
    if (!spec || spec.do !== 'robot' || gd.wait || game.running) return;
    gd.wait = true;
    renderAll();
    const r = game.robots[0];
    SND.move();
    tween(r, { rx: r.x + E.DX[r.dir] * 0.3, ry: r.y + E.DY[r.dir] * 0.3 }, 200)
      .then(() => tween(r, { rx: r.x, ry: r.y }, 200))
      .then(() => {
        if (game.guide !== gd) return;
        game.hideGoals = false;
        game.map.goals.forEach((goal) => sparkle(goal.x, goal.y));
        SND.goal();
        setTimeout(() => { if (game.guide === gd) nextGuideStep(); }, 700);
      });
  }
  board.addEventListener('click', (e) => (isGuess() ? tapSquare(e) : tapRobot()));
  board.addEventListener('keydown', (e) => {
    if (isGuess() && guessKey(e)) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    tapRobot();
  });

  function finishTutorialRun(r, outcome) {
    const gd = game.guide;
    if (game.map.goals.every((g) => r.visited.has(g.id))) {
      gd.wait = true;
      setMessage(tr('tut.yay'), 'good');
      renderAll();
      const last = gd.stage + 1 >= game.level.stages.length;
      const still = () => game.guide === gd && $('#screen-game').classList.contains('active');
      if (!last) {
        setTimeout(() => { if (still()) loadStage(gd.stage + 1); }, 1600);
        return;
      }
      saveStars(game.level.name, 3);
      setTimeout(() => {
        if (!still()) return;
        SND.win();
        confetti();
        openModal(
          '<h3>' + tr('tut.doneTitle') + '</h3>' +
          '<div class="big-stars">' + [0, 1, 2].map(() => '<span class="on">&#9733;</span>').join('') + '</div>' +
          '<p>' + tr('tut.doneText') + '</p>' +
          '<div class="choices">' +
          '<button class="btn gray" data-act="again">' + tr('modal.tryAgain') + '</button>' +
          '<button class="btn big green" data-act="next">' + tr('modal.next') + ' &#9654;</button>' +
          '</div>'
        );
        say(tr('tut.doneTitle') + ' ' + tr('tut.doneText'));
        modal.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
          SND.tap();
          closeModal();
          startLevel(game.levelIndex + (b.dataset.act === 'next' ? 1 : 0));
        }));
        modal.querySelector('.btn.green').focus();
      }, 600);
      return;
    }
    if (outcome.result === 'bump') {
      gd.bad = outcome.index;
      setMessage(tr('tut.oops', { what: outcome.what }), 'bad');
    } else {
      setMessage(tr('tut.notYet'), 'bad');
    }
    renderAll();
    driveBack(r);
  }

  // Dims and locks everything but what the hand points at.
  function syncGuide() {
    document.querySelectorAll('.guide-dim, .guide-lock, .guide-focus, .guide-bad, .guide-num').forEach((el) => {
      el.classList.remove('guide-dim', 'guide-lock', 'guide-focus', 'guide-bad', 'guide-num');
    });
    const gd = game.guide;
    const level = game.mode === 'level' ? game.level : null;
    $('#btn-new-piece').hidden = !(level && level.world && !level.algorithms && !level.stages && !gd);
    handAt = null;
    hand.hidden = true;
    if (!gd || !level) return;
    const spec = guideStep();
    const dim = (els) => els.forEach((el) => el && el.classList.add('guide-dim'));
    const poolPanel = poolEl.closest('.panel');
    const others = ['#btn-step', '#btn-reset', '#btn-clear'].map($);
    if (gd.wait || !spec) {
      programEl.classList.add('guide-lock');
      poolEl.classList.add('guide-lock');
      return;
    }
    if (spec.do === 'robot') {
      dim([programEl.closest('.panel'), poolPanel, $('#btn-go')].concat(others));
      handAt = { robot: game.robots[0] };
    } else if (spec.do === 'add') {
      const target = poolEl.querySelector('.piece[data-t="' + spec.t + '"]');
      dim([...poolEl.querySelectorAll('.piece')].filter((el) => el !== target).concat($('#btn-go'), others));
      programEl.classList.add('guide-lock');
      if (spec.show === 'count') {
        programEl.querySelectorAll('.slot').forEach((el, j) => {
          el.classList.add('guide-num');
          el.dataset.n = game.program.length + j + 1;
        });
      }
      if (target) {
        target.classList.add('guide-focus');
        handAt = { el: target };
      }
    } else if (spec.do === 'go') {
      dim([poolPanel].concat(others));
      programEl.classList.add('guide-lock');
      $('#btn-go').classList.add('guide-focus');
      handAt = { el: $('#btn-go') };
    } else if (spec.do === 'free' && gd.bad != null) {
      const el = programEl.querySelector('.piece[data-index="' + gd.bad + '"]');
      if (el) {
        el.classList.add('guide-bad');
        handAt = { el };
      }
    }
    hand.hidden = !handAt;
    placeHand();
  }

  // Keeps the hand's fingertip on its target, even as the page scrolls or resizes.
  function placeHand() {
    if (!handAt || hand.hidden) return;
    let rect, ax = 0.55, ay = 0.55;
    if (handAt.el) {
      if (!handAt.el.isConnected) return;
      rect = handAt.el.getBoundingClientRect();
    } else {
      const b = board.getBoundingClientRect();
      const s = b.width / game.view.cols;
      rect = { left: b.left + handAt.robot.rx * s, top: b.top + handAt.robot.ry * s, width: s, height: s };
      ay = 0.85;
    }
    hand.style.left = Math.round(rect.left + window.scrollX + rect.width * ax - hand.offsetWidth * 0.33) + 'px';
    hand.style.top = Math.round(rect.top + window.scrollY + rect.height * ay) + 'px';
  }

  // Where Roversa ends up after these commands, from its start square.
  function endOf(cmds) {
    const r = game.robots[0];
    let pos = { x: r.sx, y: r.sy, dir: r.sdir };
    cmds.forEach((c) => {
      const res = E.step(game.map.grid, pos, c);
      if (res.result === 'move' || res.result === 'turn') pos = res;
    });
    return pos;
  }

  function drawGhost(g, S, x, y, ang, alpha) {
    const r = game.robots[0];
    g.save();
    g.globalAlpha = alpha;
    g.translate((x + 0.5) * S, (y + 0.5) * S);
    g.rotate(ang);
    g.drawImage(r.sprite, -S / 2, -S / 2, S, S);
    g.restore();
  }

  // Yellow chevrons pointing up, drawn in a frame already turned to face a direction.
  function drawChevrons(g, S, from, n, alpha) {
    g.fillStyle = 'rgba(255, 216, 74,' + alpha + ')';
    for (let k = 0; k < n; k++) {
      const y = -S * (from + k * 0.24);
      g.beginPath();
      g.moveTo(-S * 0.2, y + S * 0.1);
      g.lineTo(0, y - S * 0.08);
      g.lineTo(S * 0.2, y + S * 0.1);
      g.lineTo(0, y + S * 0.02);
      g.fill();
    }
  }

  // What the map draws to help: arrows off Roversa's front, the square it will end
  // up on, numbered squares ahead, or an arc for a turn.
  function drawGuide(g, S, now) {
    const gd = game.guide;
    if (gd.wait) return;
    const spec = guideStep();
    const show = spec && spec.show;
    if (!show) return;
    const r = game.robots[0];
    const pulse = 0.6 + 0.4 * Math.sin(now / 200);
    const loop = Math.min(1, (now % 1800) / 1200);
    const ease = loop < 0.5 ? 2 * loop * loop : 1 - Math.pow(-2 * loop + 2, 2) / 2;
    const cx = (r.rx + 0.5) * S, cy = (r.ry + 0.5) * S;
    const dx = E.DX[r.dir], dy = E.DY[r.dir];
    const yellow = (a) => 'rgba(255, 216, 74,' + a + ')';
    g.save();
    if (show === 'front') {
      g.translate(cx, cy);
      g.rotate(r.ang);
      g.fillStyle = yellow(pulse);
      g.fillRect(-S * 0.42, -S * 0.5, S * 0.84, SCALE * 2);
      drawChevrons(g, S, 0.68, 3, pulse);
    } else if (show === 'target') {
      const cmds = E.resolve(game.program);
      if (spec && spec.do === 'add') cmds.push(spec.t);
      const end = endOf(cmds);
      drawGhost(g, S, end.x, end.y, (end.dir * Math.PI) / 2, 0.3 + 0.15 * pulse);
      g.setLineDash([SCALE * 3, SCALE * 2]);
      g.strokeStyle = yellow(pulse);
      g.lineWidth = SCALE * 1.5;
      g.strokeRect(end.x * S + SCALE * 2, end.y * S + SCALE * 2, S - SCALE * 4, S - SCALE * 4);
    } else if (show === 'count') {
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = S * 0.2 + 'px "Press Start 2P", monospace';
      for (let k = 1; k <= spec.n; k++) {
        const x = r.x + dx * k, y = r.y + dy * k;
        if (!E.inBounds(game.map.grid, x, y)) break;
        const on = k <= usedCount(spec.t) - (gd.need - spec.n);
        g.fillStyle = yellow(on ? 1 : 0.55 + 0.3 * pulse);
        g.beginPath();
        g.arc((x + 0.5) * S, (y + 0.78) * S, S * 0.17, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#1b1f3b';
        g.fillText(String(k), (x + 0.5) * S, (y + 0.79) * S);
      }
    } else if (show === 'turn') {
      const sign = spec.t === 'L' ? -1 : 1;
      drawGhost(g, S, r.rx, r.ry, r.ang + sign * (Math.PI / 2) * ease, 0.45);
      g.translate(cx, cy);
      g.rotate(r.ang);
      const R = S * 0.62, a0 = -Math.PI / 2 + sign * 0.2, a1 = -Math.PI / 2 + sign * (Math.PI / 2 - 0.25);
      g.strokeStyle = yellow(pulse);
      g.lineWidth = SCALE * 2;
      g.beginPath();
      g.arc(0, 0, R, a0, a1, sign < 0);
      g.stroke();
      // Arrowhead along the arc at its end.
      const ex = R * Math.cos(a1), ey = R * Math.sin(a1);
      const tx = -Math.sin(a1) * sign, ty = Math.cos(a1) * sign;
      const h = S * 0.16;
      g.fillStyle = yellow(pulse);
      g.beginPath();
      g.moveTo(ex + tx * h, ey + ty * h);
      g.lineTo(ex - ty * h * 0.7, ey + tx * h * 0.7);
      g.lineTo(ex + ty * h * 0.7, ey - tx * h * 0.7);
      g.fill();
    }
    g.restore();
  }

  $('#btn-new-piece').addEventListener('click', () => {
    if (!editable() || game.guide || !game.level) return;
    SND.tap();
    showMission(game.level.newPiece ? showNewPiece : null);
  });

  // ---------- Running the program ----------

  async function doStep(r, cmd) {
    const occupied = (x, y) => game.robots.some((o) => o !== r && o.x === x && o.y === y);
    const res = fieldStep(r, cmd, occupied);
    if (res.result === 'turn') {
      SND.turn();
      await tween(r, { ang: r.ang + (cmd === 'L' ? -1 : 1) * (Math.PI / 2) }, TURN_MS);
      r.dir = res.dir;
    } else if (res.result === 'noop') {
      SND.noop();
      await tween(r, { scale: 1.2 }, 150);
      await tween(r, { scale: 1 }, 150);
    } else if (res.result === 'move') {
      SND.move();
      await tween(r, { rx: res.x, ry: res.y }, MOVE_MS);
      r.x = res.x;
      r.y = res.y;
      game.trail.push({ x: r.x, y: r.y });
      if (game.floor) game.floor.path.push({ x: r.x, y: r.y });
      const goal = game.map.goals.find((g) => g.x === r.x && g.y === r.y);
      if (goal && !r.visited.has(goal.id)) {
        r.visited.add(goal.id);
        renderGoalBar();
        SND.goal();
        sparkle(r.x, r.y);
        setMessage(tr('msg.reached', { goal: goalTo(goal.id) }), 'good');
        renderScoreboard();
      }
    } else if (res.result === 'bump' || (res.result === 'off' && game.mode !== 'quest')) {
      SND.bump();
      const dx = (res.tx - r.x) * 0.3, dy = (res.ty - r.y) * 0.3;
      await tween(r, { rx: r.x + dx, ry: r.y + dy }, 130);
      await tween(r, { rx: r.x, ry: r.y }, 130);
      for (let i = 0; i < 4; i++) { r.bump = (i % 2 ? -1 : 1) * SCALE * 1.5; await sleep(40); }
      r.bump = 0;
      return { result: 'bump', what: res.result === 'off' ? tr('edge') : occupied(res.tx, res.ty) ? tr('otherRobot') : TILE_NAMES[game.map.grid[res.ty][res.tx]] };
    } else if (res.result === 'off') {
      SND.off();
      await tween(r, { rx: r.x + (res.tx - r.x) * 0.7, ry: r.y + (res.ty - r.y) * 0.7, scale: 0.3, alpha: 0 }, 500);
      await sleep(250);
      const blocked = game.robots.some((o) => o !== r && o.x === r.sx && o.y === r.sy);
      if (!blocked) {
        Object.assign(r, { x: r.sx, y: r.sy, dir: r.sdir, rx: r.sx, ry: r.sy, ang: (r.sdir * Math.PI) / 2 });
      } else {
        Object.assign(r, { rx: r.x, ry: r.y });
      }
      sparkle(r.x, r.y);
      await tween(r, { scale: 1, alpha: 1 }, 300);
      return { result: 'off' };
    }
    return { result: res.result };
  }

  // Dice Quest: a robot that ended too many turns on one square shrinks away and
  // pops up on its start square. Returns false (and stays put) when another
  // robot is on the start square.
  async function stayGoHome(r) {
    if (game.robots.some((o) => o !== r && o.x === r.sx && o.y === r.sy)) return false;
    SND.off();
    await tween(r, { scale: 0.3, alpha: 0 }, 500);
    await sleep(250);
    Object.assign(r, { x: r.sx, y: r.sy, dir: r.sdir, rx: r.sx, ry: r.sy, ang: (r.sdir * Math.PI) / 2 });
    r.stay = 0;
    r.stayAt = null;
    r.tagSide = null;
    sparkle(r.x, r.y);
    await tween(r, { scale: 1, alpha: 1 }, 300);
    return true;
  }

  // Starts a program from the beginning: in Adventures the robot goes back to its start first.
  function beginRun() {
    const r = game.robots[game.active];
    clearStopMark();
    if (game.mode === 'level') resetRobot(r);
    game.trail = [{ x: r.x, y: r.y }];
    clearRunMarks();
    if (game.guess && game.guess.phase === 'pick') game.guess.phase = 'run';
    return { r, steps: E.resolve(game.program), i: freeBuild() ? game.resumeAt : 0 };
  }

  async function runOne(st) {
    game.runIndex = st.i;
    const piece = game.program[st.i];
    game.shownPiece = piece ? { t: piece.t, chosen: piece.chosen, copies: piece.t === 'P' ? repeatCopies(game.program, st.i) : null, at: performance.now() } : null;
    renderProgram();
    const cmd = st.steps[st.i];
    const res = await doStep(st.r, cmd);
    const what = cmd ? PIECE_NAMES[cmd] : tr('sr.repeatNothing');
    const told = tr('told.' + res.result, { where: where(st.r.x, st.r.y), dir: DIR_WORDS[st.r.dir], what: res.what });
    announce(tr('sr.ran', { n: st.i + 1, what, told }));
    describeBoard();
    game.doneUpTo = st.i;
    if (game.floor) game.floor.dots.push({ x: st.r.x, y: st.r.y });
    res.index = st.i;
    st.i++;
    if (freeBuild()) game.resumeAt = st.i;
    return res;
  }

  function endRun(st, outcome) {
    game.runIndex = -1;
    game.shownPiece = null;
    game.running = false;
    game.stepping = null;
    renderProgram();
    if (game.mode === 'level' && game.level.stages) finishTutorialRun(st.r, outcome);
    else if (game.mode === 'level') finishLevelRun(st.r, outcome);
    else if (game.mode === 'robot') finishRobotRun();
    else finishQuestTurn(st.r, outcome);
  }

  // ---------- A real Roversa over Bluetooth ----------

  // Sends the pieces from st.i up to (not including) end to a connected Roversa and starts it.
  // The real robot stops before any piece that bumps or drives off the map on the screen,
  // so it never drives into an obstacle that is only on the screen.
  // Returns stepOf(i): the robot's step number for piece i (or -1), or null when no robot drives.
  async function robotStart(st, end) {
    if (game.mode !== 'robot' || !ROBOT || !ROBOT.connected || game.fast) return null;
    const r = st.r;
    const occupied = (x, y) => game.robots.some((o) => o !== r && o.x === x && o.y === y);
    let pos = { x: r.x, y: r.y, dir: r.dir };
    const pieces = [];
    for (let i = st.i; i < end; i++) {
      const res = fieldStep(pos, st.steps[i], occupied);
      if (res.result === 'bump' || res.result === 'off') break;
      if (st.steps[i]) pieces.push(i);
      pos = res;
    }
    if (!pieces.length) return null;
    try {
      await ROBOT.start(pieces.map((i) => st.steps[i]));
    } catch (e) {
      console.warn('Roversa robot', e);
      setMessage(tr('robot.failed'));
      return null;
    }
    return (i) => pieces.indexOf(i);
  }

  // Holds the screen robot until the real one starts the same piece, so both move together.
  async function robotKeepUp(stepOf, i) {
    if (!stepOf) return;
    const k = stepOf(i);
    if (k >= 0) await ROBOT.waitStep(k);
  }

  // The Bluetooth button in the header of the game and of the Roversa Robot
  // screen. It turns green with a dot while a robot is connected.
  function syncRobotBtn() {
    const on = !!ROBOT && ROBOT.connected;
    const label = on ? tr('robot.disconnect', { name: ROBOT.info.name }) : (ROBOT && ROBOT.waiting) ? tr('rsetup.lock.cancel') : tr('robot.connect');
    [['#btn-robot', game.mode === 'robot'], ['#btn-robot-setup', true], ['#btn-robot-code', true]].forEach(([sel, show]) => {
      const btn = $(sel);
      btn.hidden = !ROBOT || !ROBOT.supported || !show;
      btn.classList.toggle('linked', on);
      btn.setAttribute('aria-label', label);
      btn.title = label;
    });
  }

  // Opens the browser's device chooser. Resolves to the text to show: the
  // robot it connected to, why it couldn't, or null when the chooser was closed.
  async function connectRobot() {
    try {
      const info = await ROBOT.connect();
      if (freeBuild()) { game.slots = info.maxSteps; renderProgram(); }
      return { ok: true, text: tr('robot.connected', { name: info.name }) };
    } catch (e) {
      // Closing the device chooser, or Cancel while a Locked robot waited, is not an error worth showing.
      if (e && (e.name === 'NotFoundError' || e.code === 'cancelled')) return null;
      // A Locked robot that didn't get its Play press.
      if (e && (e.code === 'refused' || e.code === 'timeout' || e.code === 'lost')) {
        return { ok: false, text: tr('robot.lock.' + e.code) };
      }
      return { ok: false, text: tr('robot.noFirmware') };
    }
  }

  async function toggleRobot() {
    SND.tap();
    if (ROBOT.waiting) { ROBOT.cancel(); return; }
    if (ROBOT.connected) { ROBOT.disconnect(); return; }
    if (game.running) return;
    const res = await connectRobot();
    if (res) setMessage(res.text, res.ok ? 'good' : 'bad');
    syncRobotBtn();
  }

  // ---------- Roversa Robot setup screen ----------
  // How to connect, worded for the device in use, and the two ways to play.

  function deviceKind() {
    const ua = navigator.userAgent || '';
    if (/iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Android/.test(ua)) return 'android';
    if (/CrOS/.test(ua)) return 'chromebook';
    if (/Macintosh|Mac OS X/.test(ua)) return 'mac';
    if (/Windows/.test(ua)) return 'windows';
    return 'other';
  }

  // The robot's 5x5 lights, for showing what it displays. Rows of 0/1.
  function ledsHtml(rows) {
    return '<span class="leds" aria-hidden="true">' + rows.join('').split('').map((c) => '<i' + (c === '1' ? ' class="on"' : '') + '></i>').join('') + '</span>';
  }
  const LEDS_BT = ['00110', '10101', '01110', '10101', '00110'];
  const LEDS_PLAY = ['01000', '01100', '01110', '01100', '01000'];

  const BT_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style="vertical-align:middle"><path d="M7 7l10 10-5 5V2l5 5L7 17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  let robotSetupNote = null; // { ok, text } from the last connect attempt
  // Two screens connect a robot: Code Quest's start page and Dice Quest's
  // "Play on a Roversa Robot". Each says where to go once connected
  // (data-next): the Code Quest editor, or Roll 5.
  const connectScreen = () => document.querySelector('.robot-connect-screen.active');
  function afterConnect() {
    const s = connectScreen();
    if (!s || !ROBOT || !ROBOT.connected) return;
    if (s.dataset.next === 'roll') startRobot('roll'); else show('code');
  }
  async function connectFromSetup() {
    robotSetupNote = await connectRobot();
    if (robotSetupNote && robotSetupNote.ok) { afterConnect(); return; }
    if (connectScreen()) renderRobotSetup();
  }
  function renderRobotSetup() {
    const kind = deviceKind();
    const scr = connectScreen();
    if (!scr) return;
    document.querySelectorAll('.robot-connect').forEach((b) => { if (!scr.contains(b)) b.innerHTML = ''; });
    const box = scr.querySelector('.robot-connect');
    const on = !!ROBOT && ROBOT.connected;
    box.innerHTML = '';
    if (!ROBOT || !ROBOT.supported) {
      const p = document.createElement('p');
      p.className = 'robot-warn';
      p.innerHTML = tr(kind === 'ios' ? 'rsetup.noBt.ios' : !window.isSecureContext ? 'rsetup.noBt.https' : 'rsetup.noBt.browser');
      box.appendChild(p);
    } else if (ROBOT.waiting) {
      // A Locked robot: someone at it presses Play to accept this device.
      box.innerHTML = '<div class="robot-lock"><h4></h4><p class="robot-lock-body"></p>' +
        '<p class="robot-lock-leds">' + ledsHtml(LEDS_BT) + '<span class="arr">→</span>' + ledsHtml(LEDS_PLAY) + '<span class="arr">×3</span></p></div>' +
        '<button class="btn gray" type="button" id="btn-robot-cancel"></button>';
      box.querySelector('h4').textContent = tr('rsetup.lock.title', { name: ROBOT.waiting.name });
      box.querySelector('.robot-lock-body').innerHTML = tr('rsetup.lock.body');
      box.querySelector('#btn-robot-cancel').textContent = tr('rsetup.lock.cancel');
      box.querySelector('#btn-robot-cancel').addEventListener('click', () => { SND.tap(); ROBOT.cancel(); });
    } else if (on) {
      box.innerHTML = '<p class="robot-linked"><span class="dot" aria-hidden="true"></span></p>' +
        '<button class="btn gray" type="button" id="btn-robot-off"></button>';
      box.querySelector('.robot-linked').append(tr('rsetup.linked', { name: ROBOT.info.name }));
      box.querySelector('#btn-robot-off').textContent = tr('rsetup.disconnect');
      box.querySelector('#btn-robot-off').addEventListener('click', () => { SND.tap(); robotSetupNote = null; ROBOT.disconnect(); });
    } else {
      box.innerHTML = '<button class="btn big blue" type="button" id="btn-robot-on"></button>';
      const b = box.querySelector('#btn-robot-on');
      b.innerHTML = BT_ICON + ' <span></span>';
      b.lastChild.textContent = tr('rsetup.connect');
      b.addEventListener('click', async () => {
        SND.tap();
        b.disabled = true;
        await connectFromSetup();
      });
      if (robotSetupNote && !robotSetupNote.ok) {
        const p = document.createElement('p');
        p.className = 'robot-warn';
        p.textContent = robotSetupNote.text;
        box.appendChild(p);
      }
    }
    // The connection steps are in a help pop-up, opened by a link (a video
    // tutorial can go there later).
    scr.querySelector('.btn-robot-help').hidden = !(ROBOT && ROBOT.supported && !on && !ROBOT.waiting);
  }
  document.querySelectorAll('.btn-robot-help').forEach((hb) => hb.addEventListener('click', () => {
    SND.tap();
    const kind = deviceKind();
    const keys = ['rsetup.step.on', 'rsetup.step.bt.' + (['android', 'mac', 'windows', 'chromebook', 'ios'].includes(kind) ? kind : 'other'), 'rsetup.step.pick', 'rsetup.step.locked'];
    openModal('<h3>' + tr('rsetup.stepsTitle') + '</h3><ol class="robot-steps">' + keys.map((k) => '<li>' + tr(k) + '</li>').join('') + '</ol>' +
      '<p class="robot-firmware">' + tr('rsetup.firmware') + '</p>' +
      '<div class="choices"><button class="btn green" type="button" id="btn-help-ok">' + tr('rsetup.helpOk') + '</button></div>');
    $('#btn-help-ok').addEventListener('click', () => { SND.tap(); closeModal(); });
  }));

  // Dice Quest's rules, in a pop-up (Tom): from the setup page's "How to
  // play" link and the ? in the game's top bar. Read aloud reads all of it.
  document.querySelectorAll('.btn-quest-help').forEach((hb) => hb.addEventListener('click', () => {
    SND.tap();
    const rules = $('#quest-rules');
    openModal('<div class="quest-rules"><h3>' + tr('quest.howTo') + '</h3>' + rules.innerHTML + '</div>' +
      '<div class="choices"><button class="btn green" type="button" id="btn-quest-help-ok">' + tr('rsetup.helpOk') + '</button></div>');
    $('#btn-quest-help-ok').addEventListener('click', () => { SND.tap(); closeModal(); });
    say(tr('quest.howTo') + '. ' + rules.textContent.replace(/\s+/g, ' ').trim());
  }));

  // Dice Quest's "Play on a Roversa Robot": straight to Roll 5 with a robot
  // connected, otherwise the connect page first.
  $('#btn-dice-robot').addEventListener('click', () => {
    SND.tap();
    if (ROBOT && ROBOT.connected) startRobot('roll'); else show('dice-robot');
  });

  document.querySelectorAll('[data-robot-play]').forEach((b) => b.addEventListener('click', () => { SND.tap(); startRobot(b.dataset.robotPlay); }));

  if (ROBOT) {
    $('#btn-robot').addEventListener('click', toggleRobot);
    $('#btn-robot-setup').addEventListener('click', async () => {
      SND.tap();
      if (ROBOT.waiting) { ROBOT.cancel(); return; }
      robotSetupNote = null;
      if (ROBOT.connected) { ROBOT.disconnect(); return; }
      await connectFromSetup();
      syncRobotBtn();
    });
    // The same button on the Code Quest screen (js/code.js shows the note).
    $('#btn-robot-code').addEventListener('click', async () => {
      SND.tap();
      if (ROBOT.waiting) { ROBOT.cancel(); return; }
      if (ROBOT.connected) { ROBOT.disconnect(); return; }
      const res = await connectRobot();
      document.dispatchEvent(new CustomEvent('roversa:robot-note', { detail: res }));
      syncRobotBtn();
    });
    ROBOT.on('lock', (ev) => {
      if (connectScreen()) renderRobotSetup();
      syncRobotBtn();
      if (ev.state === 'wait' && $('#screen-game').classList.contains('active')) setMessage(tr('robot.lock.press', { name: ev.name }));
    });
    ROBOT.on('change', (on) => {
      syncRobotBtn();
      if (connectScreen()) renderRobotSetup();
      if (!on && game.mode === 'robot' && $('#screen-game').classList.contains('active')) setMessage(tr('robot.disconnected'), 'bad');
    });
    I18N.onChange(() => { syncRobotBtn(); if (connectScreen()) renderRobotSetup(); });
    syncRobotBtn();
  }

  // GO runs the whole program, or the rest of it after some Steps.
  async function run(byAi) {
    if (game.running || !game.program.length || (othersTurn() && byAi !== true) || guideBlocks('go')) return;
    if (freeBuild() && game.resumeAt >= game.program.length) return;
    if (byAi !== true && !game.stepping && !netSendGo()) return;
    closeModal();
    const st = game.stepping || beginRun();
    game.running = true;
    game.stepping = null;
    renderAll();
    setMessage(othersTurn() ? tr('msg.drivingNamed', { robot: st.r.name }) : tr('msg.driving'));
    const stepOf = await robotStart(st, st.steps.length);
    let outcome = { result: 'done' };
    while (st.i < st.steps.length) {
      await robotKeepUp(stepOf, st.i);
      const res = await runOne(st);
      if (res.result === 'bump' || res.result === 'off') { outcome = res; break; }
      await sleep(PAUSE_MS);
    }
    if (stepOf) await ROBOT.waitDone();
    endRun(st, outcome);
  }

  // Step runs just the next piece, so players can watch where the program goes wrong.
  async function step() {
    if (game.running || !game.program.length || othersTurn() || guideBlocks('step')) return;
    if (freeBuild() && game.resumeAt >= game.program.length) return;
    if (!game.stepping && !netSendGo()) return;
    closeModal();
    const st = game.stepping || beginRun();
    game.running = true;
    renderAll();
    const stepOf = await robotStart(st, st.i + 1);
    await robotKeepUp(stepOf, st.i);
    const res = await runOne(st);
    if (stepOf) await ROBOT.waitDone();
    if (res.result === 'bump' || res.result === 'off' || st.i >= st.steps.length) {
      endRun(st, res.result === 'move' || res.result === 'turn' || res.result === 'noop' ? { result: 'done' } : res);
      return;
    }
    game.stepping = st;
    game.runIndex = -1;
    game.running = false;
    renderAll();
    if (!$('#message').classList.contains('good')) {
      setMessage(tr('msg.stepDone', { n: st.i, total: st.steps.length }));
    }
  }

  function finishLevelRun(r, outcome) {
    if (game.guess) { finishGuessRun(r); return; }
    const allDone = game.map.goals.every((g) => r.visited.has(g.id));
    if (allDone && game.level.random) {
      finishRandomRun();
    } else if (allDone) {
      const used = game.program.length;
      const best = par(game.levelIndex);
      const stars = used <= best ? 3 : used <= best + 2 ? 2 : 1;
      saveStars(game.level.name, stars);
      setMessage(tr('msg.didIt'), 'good');
      setTimeout(() => {
        SND.win();
        confetti();
        const next = game.levelIndex + 1 < LEVELS.length;
        openModal(
          '<h3>' + tr('modal.levelDone') + '</h3>' +
          '<div class="big-stars">' + [0, 1, 2].map((k) => '<span class="' + (k < stars ? 'on' : '') + '">&#9733;</span>').join('') + '</div>' +
          '<p>' + tr('modal.used', { n: used }) +
          (stars < 3 ? tr('modal.canYou', { n: best }) : tr('modal.fewest')) + '</p>' +
          '<div class="choices">' +
          '<button class="btn gray" data-act="again">' + tr('modal.tryAgain') + '</button>' +
          (next ? '<button class="btn big green" data-act="next">' + tr('modal.next') + ' &#9654;</button>' : '<button class="btn big green" data-act="levels">' + tr('modal.allLevels') + '</button>') +
          '</div>'
        );
        modal.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
          SND.tap();
          const act = b.dataset.act;
          closeModal();
          if (act === 'next') startLevel(game.levelIndex + 1);
          else if (act === 'levels') show('levels');
        }));
        const nextBtn = modal.querySelector('.btn.green');
        if (nextBtn) nextBtn.focus();
      }, 600);
    } else if (outcome.result === 'bump') {
      setMessage(tr('msg.bumpStop', { what: outcome.what }), 'bad');
      driveBack(r, () => setMessage(tr('msg.bumpBack', { what: outcome.what }), 'bad'));
    } else {
      // Some destinations but not all: say how many, so it is clear every one counts.
      const got = game.map.goals.filter((g) => r.visited.has(g.id)).length;
      const some = got > 0 && tr('msg.someLeft', { got, n: game.map.goals.length });
      setMessage(some || tr('msg.missed'), 'bad');
      driveBack(r, () => setMessage(some || tr('msg.backStart'), 'bad'));
    }
    renderButtons();
  }

  // After a run that missed, Roversa waits where it stopped so the player can see
  // it, then slides back along its trail to the start, where the next GO begins.
  // A faint Roversa stays on the stop square until the next run.
  async function driveBack(r, then) {
    const token = {};
    game.homing = token;
    game.stopMark = { x: r.x, y: r.y, ang: r.ang, left: false };
    const alive = () => game.homing === token && game.robots[0] === r && !game.running;
    await sleep(STOP_SHOW_MS);
    if (!alive()) return;
    game.stopMark.left = true;
    const path = game.trail.slice(0, -1).reverse();
    const ms = Math.min(HOME_MS, 1500 / Math.max(1, path.length));
    for (const p of path) {
      await tween(r, { rx: p.x, ry: p.y }, ms, alive);
      if (!alive()) return;
    }
    await tween(r, { rx: r.sx, ry: r.sy }, ms, alive);
    // Turn back to the start direction the short way round.
    const home = (r.sdir * Math.PI) / 2;
    const ang = home + Math.round((r.ang - home) / (2 * Math.PI)) * 2 * Math.PI;
    if (Math.abs(ang - r.ang) > 0.01) await tween(r, { ang }, TURN_MS, alive);
    if (!alive()) return;
    resetRobot(r);
    game.homing = null;
    sparkle(r.x, r.y);
    renderAll();
    if (then) then();
  }

  // ---------- Find the Square ----------
  // The last level of each world gives a ready-made algorithm that cannot be
  // changed. The player taps the square where they think Roversa will stop,
  // which plants a flag, then presses GO. A wrong guess shows where Roversa
  // really stopped, with numbers for where it was after each puzzle piece.
  // Guessing the same algorithm again would be too easy, so "Try another"
  // loads the next one. Stars: 3 for the first algorithm, 2 for the second, 1 after.

  function isGuess() {
    return game.mode === 'level' && !!game.level && !!game.level.algorithms;
  }

  // Each time the level starts its algorithms come in a new shuffled order, and
  // the first one is never the one shown first last time, so the level changes
  // every time it is played.
  function shuffleGuesses() {
    const level = game.level;
    const key = 'roversa-guess-first-' + level.name;
    let last = null;
    try { last = localStorage.getItem(key); } catch (e) { /* storage blocked */ }
    const order = level.algorithms.map((a, k) => k);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    if (String(order[0]) === last) order.push(order.shift());
    try { localStorage.setItem(key, String(order[0])); } catch (e) { /* storage blocked */ }
    game.guessOrder = order;
  }

  // tries: how many algorithms the player has seen, counting this one.
  function loadGuess(tries) {
    const level = game.level;
    const order = game.guessOrder;
    const k = order[(tries - 1) % order.length];
    const program = E.parseAlgorithm(level.algorithms[k]).map((p) => Object.assign({ id: uid() }, p));
    game.guess = { k, tries, flag: null, phase: 'pick', numbered: false, after: E.trace(level, program).after };
    game.program = program;
    game.slots = program.length;
    const r = game.robots[0];
    resetRobot(r);
    clearStopMark();
    game.trail = [];
    clearRunMarks();
    renderAll();
    setMessage(tries === 1 ? levelHint() : tr('guess.newOne'));
  }

  function plantFlag(x, y) {
    game.guess.flag = { x, y };
    SND.tap();
    setMessage(tr('guess.planted'));
    announce(tr('sr.flag', { where: where(x, y) }));
    describeBoard();
    renderButtons();
  }

  const canPlant = (x, y) => E.inBounds(game.map.grid, x, y) && !E.isBlocked(game.map.grid, x, y);

  function tapSquare(e) {
    const gs = game.guess;
    if (!gs || gs.phase !== 'pick' || game.running) return;
    const box = board.getBoundingClientRect();
    const x = Math.floor(((e.clientX - box.left) / box.width) * game.map.cols);
    const y = Math.floor(((e.clientY - box.top) / box.height) * game.map.rows);
    if (canPlant(x, y)) plantFlag(x, y);
    else SND.bump();
  }

  // Keyboard: arrow keys move the flag to the next open square, Enter presses GO.
  function guessKey(e) {
    const gs = game.guess;
    if (!gs || gs.phase !== 'pick' || game.running) return false;
    const d = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 }[e.key];
    if (d != null) {
      e.preventDefault();
      const r = game.robots[0];
      let { x, y } = gs.flag || r;
      if (!gs.flag) { if (canPlant(x, y)) plantFlag(x, y); return true; }
      for (x += E.DX[d], y += E.DY[d]; E.inBounds(game.map.grid, x, y); x += E.DX[d], y += E.DY[d]) {
        if (canPlant(x, y)) { plantFlag(x, y); return true; }
      }
      SND.bump();
      return true;
    }
    if ((e.key === 'Enter' || e.key === ' ') && gs.flag) {
      e.preventDefault();
      run();
      return true;
    }
    return false;
  }

  function finishGuessRun(r) {
    const gs = game.guess;
    if (gs.flag && r.x === gs.flag.x && r.y === gs.flag.y) {
      gs.phase = 'right';
      const stars = Math.max(1, 4 - gs.tries);
      saveStars(game.level.name, stars);
      setMessage(tr('guess.right'), 'good');
      renderAll();
      sparkle(r.x, r.y);
      setTimeout(() => {
        SND.win();
        confetti();
        const next = game.levelIndex + 1 < LEVELS.length;
        openModal(
          '<h3>' + tr('guess.found') + '</h3>' +
          '<div class="big-stars">' + [0, 1, 2].map((k) => '<span class="' + (k < stars ? 'on' : '') + '">&#9733;</span>').join('') + '</div>' +
          '<p>' + (gs.tries === 1 ? tr('guess.first') : tr('guess.took', { n: gs.tries })) + '</p>' +
          '<div class="choices">' +
          '<button class="btn gray" data-act="again">' + tr('guess.playAgain') + '</button>' +
          (next ? '<button class="btn big green" data-act="next">' + tr('modal.next') + ' &#9654;</button>' : '<button class="btn big green" data-act="levels">' + tr('modal.allLevels') + '</button>') +
          '</div>'
        );
        modal.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
          SND.tap();
          const act = b.dataset.act;
          closeModal();
          if (act === 'next') startLevel(game.levelIndex + 1);
          else if (act === 'levels') show('levels');
          else startLevel(game.levelIndex);
        }));
        const nextBtn = modal.querySelector('.btn.green');
        if (nextBtn) nextBtn.focus();
      }, 600);
      return;
    }
    // Roversa stays where it stopped, so the player can compare it with the flag.
    gs.phase = 'wrong';
    gs.numbered = true;
    game.doneUpTo = -1;
    game.stopMark = { x: r.x, y: r.y, ang: r.ang, left: false };
    setMessage(tr('guess.wrong'), 'bad');
    renderAll();
  }

  // Watch again: the same algorithm, one puzzle piece at a time, with a longer pause.
  async function replayGuess() {
    const gs = game.guess;
    if (!gs || gs.phase !== 'wrong' || game.running) return;
    gs.phase = 'replay';
    const st = beginRun();
    game.running = true;
    renderAll();
    setMessage(tr('guess.watching'));
    while (st.i < st.steps.length) {
      await runOne(st);
      await sleep(REPLAY_PAUSE_MS);
      if (game.guess !== gs) return;
    }
    game.runIndex = -1;
    game.shownPiece = null;
    game.running = false;
    game.doneUpTo = -1;
    gs.phase = 'wrong';
    game.stopMark = { x: st.r.x, y: st.r.y, ang: st.r.ang, left: false };
    renderAll();
    setMessage(tr('guess.wrong'), 'bad');
  }

  function renderGuessCard() {
    const gs = game.guess;
    if (!gs) return;
    const total = game.level.algorithms.length;
    const card = document.createElement('div');
    card.className = 'guess-card';
    const chip = '<span class="guess-count">' + tr('guess.count', { n: (gs.tries - 1) % total + 1, total }) + '</span>';
    if (gs.phase === 'wrong' || gs.phase === 'replay') {
      const next = Math.max(1, 3 - gs.tries);
      card.innerHTML = chip + '<p class="guess-ask"></p><div class="guess-acts">' +
        '<button class="btn blue" type="button" data-act="watch"><span aria-hidden="true">&#8634;</span> ' + tr('guess.watch') + '</button>' +
        '<button class="btn green" type="button" data-act="another">' + tr('guess.another') + ' &#9654;</button></div>' +
        '<p class="guess-note"></p>';
      card.querySelector('.guess-ask').textContent = tr('guess.explain');
      card.querySelector('.guess-note').textContent = tr(next === 1 ? 'guess.nextOne' : 'guess.next', { n: next });
      const busy = game.running;
      card.querySelectorAll('[data-act]').forEach((b) => {
        b.disabled = busy;
        b.addEventListener('click', () => {
          SND.tap();
          if (b.dataset.act === 'watch') replayGuess();
          else loadGuess(gs.tries + 1);
        });
      });
    } else {
      card.innerHTML = chip + '<p class="guess-ask"></p><p class="guess-note"><span aria-hidden="true">&#128274;</span> </p>';
      card.querySelector('.guess-ask').textContent = tr('guess.ask');
      card.querySelector('.guess-note').append(tr('guess.locked'));
    }
    poolEl.appendChild(card);
  }

  // While the player is choosing, open squares are outlined so they look tappable.
  function drawGuessSquares(g, S) {
    const gs = game.guess;
    if (!gs || gs.phase !== 'pick' || game.running) return;
    g.save();
    g.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    g.lineWidth = SCALE;
    g.setLineDash([SCALE * 2.5, SCALE * 2]);
    game.map.grid.forEach((row, y) => row.forEach((ch, x) => {
      if (canPlant(x, y)) g.strokeRect(x * S + SCALE * 2, y * S + SCALE * 2, S - SCALE * 4, S - SCALE * 4);
    }));
    g.restore();
  }

  let guessFlag = null;
  // The player's flag, and after a wrong guess, numbered squares showing where
  // Roversa was after each puzzle piece (several numbers when it turned in place).
  function drawGuessMarks(g, S) {
    const gs = game.guess;
    if (!gs) return;
    if (gs.flag) {
      if (!guessFlag) guessFlag = SP.flag('yellow');
      const px = (S * 0.8) / guessFlag.height;
      const w = guessFlag.width * px, h = guessFlag.height * px;
      g.drawImage(guessFlag, gs.flag.x * S + (S - w) / 2, gs.flag.y * S + (S - h) / 2, w, h);
    }
    if (!gs.numbered) return;
    const upTo = gs.phase === 'replay' ? game.doneUpTo : gs.after.length - 1;
    const spots = new Map();
    gs.after.forEach((p, i) => {
      if (i > upTo) return;
      const k = p.x + ',' + p.y;
      if (!spots.has(k)) spots.set(k, { x: p.x, y: p.y, n: [] });
      spots.get(k).n.push(i + 1);
    });
    // Numbers go in the top corner, or the bottom one when the "Stopped here" tag hangs below the top row.
    const low = game.stopMark && game.stopMark.y === 0;
    g.save();
    g.font = 'bold ' + Math.round(S * 0.2) + 'px ' + getComputedStyle(document.body).getPropertyValue('--body');
    g.textBaseline = 'middle';
    const h = S * 0.26;
    spots.forEach((sp) => {
      const text = sp.n.join(' ');
      const w = g.measureText(text).width + S * 0.14;
      const left = sp.x * S + SCALE * 1.5;
      const top = low ? (sp.y + 1) * S - h - SCALE * 1.5 : sp.y * S + SCALE * 1.5;
      g.fillStyle = '#0e1024';
      g.fillRect(left - SCALE * 0.5, top - SCALE * 0.5, w + SCALE, h + SCALE);
      g.fillStyle = '#ffffff';
      g.fillRect(left, top, w, h);
      g.fillStyle = '#0e1024';
      g.fillText(text, left + S * 0.07, top + h / 2 + 1);
    });
    g.restore();
  }

  function clearStopMark() {
    game.stopMark = null;
    game.homing = null;
  }

  async function finishQuestTurn(r, outcome) {
    r.turns++;
    const q = game.quest;
    if (game.net) game.net.turn++;
    if (r.visited.size === 3) {
      q.phase = 'over';
      q.winner = r;
      renderAll();
      setMessage(tr('msg.visitedAll', { robot: r.name }), 'good');
      if (game.net) { setTimeout(() => netGameOver(r), game.fast ? 0 : 600); return; }
      setTimeout(() => {
        SND.win();
        confetti();
        openModal(
          '<h3>' + (game.robots.length > 1 ? tr('modal.wins', { team: r.name }) : tr('modal.questDone')) + '</h3>' +
          '<canvas class="winner" width="32" height="32" aria-hidden="true"></canvas>' +
          '<p>' + tr('modal.foundAll', { robot: r.name, n: r.turns }) + '</p>' +
          '<div class="choices"><button class="btn gray" data-act="home">' + tr('home') + '</button>' +
          '<button class="btn big green" data-act="again">' + tr('modal.playAgain') + '</button></div>'
        );
        modal.querySelector('.winner').getContext('2d').drawImage(r.character || r.sprite, 0, 0);
        modal.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
          SND.tap();
          closeModal();
          if (b.dataset.act === 'again') startQuest(game.robots.length);
          else show('title');
        }));
      }, 600);
      return;
    }
    let text = '';
    if (outcome.result === 'bump') text = tr('msg.bumpQuest', { robot: r.name, what: outcome.what });
    else if (outcome.result === 'off') text = tr('msg.offQuest', { robot: r.name });
    else text = tr('msg.stopped', { robot: r.name });
    let kind = outcome.result === 'done' ? '' : 'bad';
    if (E.countStay(r)) {
      game.running = true;
      const home = await stayGoHome(r);
      game.running = false;
      if (game.quest !== q || !$('#screen-game').classList.contains('active')) return;
      // The trip home is the news, so it replaces the usual "stopped" message.
      text = tr(home ? 'msg.stayHome' : 'msg.stayBlocked', { robot: r.name }).trim();
      kind = 'bad';
    }
    nextTurn(text, kind);
  }

  // Passes the dice to the next robot still in the game.
  function nextTurn(text, kind) {
    game.quest.phase = 'roll';
    game.tray = [];
    game.program = [];
    const playing = game.robots.filter((o) => !o.gone);
    if (playing.length > 1) {
      do { game.active = (game.active + 1) % game.robots.length; } while (game.robots[game.active].gone);
      const next = game.robots[game.active];
      if (next.ai || (game.net && !myTurn())) text += tr('ai.nextTurn', { robot: next.name });
      else if (game.net) text += tr('net.yourTurnNext', { robot: next.name });
      else text += tr('msg.nextTurn', { team: next.name });
    } else {
      if (game.robots[game.active].gone) game.active = game.robots.indexOf(playing[0]);
      text += tr('msg.rollAgain');
    }
    const up = game.robots[game.active];
    if (up.stay >= E.STAY_LIMIT - 1) {
      text += tr('msg.stayWarn', { robot: up.name, n: up.stay });
      kind = 'bad';
    }
    setMessage(text, kind);
    renderAll();
    netTurnActivity();
    if (isAiTurn()) aiTurn();
  }

  // How long to leave a message up before the AI Opponent moves on: about half
  // a second, plus a fifth of a second per word (3 seconds for a typical turn
  // message). With Read aloud on, it also waits for the voice to finish.
  function readingTime(text) {
    return Math.max(1500, 600 + text.trim().split(/\s+/).length * 200);
  }

  // The AI Opponent's turn: it rolls, lays out its puzzle pieces one at a time and
  // presses GO, slowly enough for kids to watch. Leaving the game or starting a
  // new one stops it.
  async function aiTurn() {
    const r = game.robots[game.active];
    const token = ++game.aiToken;
    const still = () => token === game.aiToken && game.robots[game.active] === r && game.quest && game.quest.phase !== 'over' &&
      $('#screen-game').classList.contains('active');
    // Leave the last turn's message (like a bump) up long enough to read, and
    // let the voice finish saying it, before the AI Opponent starts talking.
    await sleep(readingTime($('#message').textContent));
    for (let waited = 0; voiceOn && speaking() && waited < 15000; waited += 200) await sleep(200);
    if (!still()) return;
    setMessage(tr('ai.rolling', { robot: r.name }));
    await roll(true);
    if (!still()) return;
    setMessage(tr('ai.thinking', { robot: r.name }));
    await sleep(900);
    if (!still()) return;
    const occupied = (x, y) => game.robots.some((o) => o !== r && o.x === x && o.y === y);
    const program = AI.plan(game.map, r, game.tray, r.ai, occupied);
    for (const p of program) {
      const i = game.tray.findIndex((t) => t.t === p.t);
      const [piece] = game.tray.splice(i, 1);
      game.program.push({ id: piece.id, t: p.t, chosen: p.chosen });
      SND.drop();
      renderAll();
      await sleep(500);
      if (!still()) return;
    }
    setMessage(tr('ai.go', { robot: r.name }));
    await sleep(700);
    if (!still()) return;
    run(true);
  }

  // `faces` are the dice another device rolled, in a game on several devices.
  async function roll(byAi, faces) {
    const q = game.quest;
    if (!q || q.phase !== 'roll' || game.rolling || (othersTurn() && byAi !== true)) return;
    const final = faces || [0, 1, 2, 3, 4].map(() => DICE_FACES[Math.floor(Math.random() * DICE_FACES.length)]);
    if (byAi !== true && !netSend('roll', { faces: final })) return;
    game.rolling = true;
    game.program = [];
    game.trail = [];
    clearRunMarks();
    renderAll();
    for (let k = 0; k < 10; k++) {
      game.tray = final.map((t, i) => ({ id: uid(), t: k < 9 - (4 - i) ? DICE_FACES[Math.floor(Math.random() * 6)] : t }));
      renderPool();
      SND.dice();
      await sleep(70 + k * 12);
    }
    game.tray = final.map((t) => ({ id: uid(), t }));
    q.phase = 'arrange';
    game.rolling = false;
    renderAll();
    if (game.net && !myTurn()) setMessage(tr('net.arranging', { robot: game.robots[game.active].name }), 'wait');
    else if (!isAiTurn()) setMessage(tr('msg.arrange'));
    netTurnActivity();
  }

  $('#btn-go').addEventListener('click', run);
  $('#btn-step').addEventListener('click', step);

  $('#btn-roll').addEventListener('click', roll);

  $('#btn-clear').addEventListener('click', () => {
    if (!editable() || !game.program.length || guideBlocks('clear')) return;
    if (usesTray()) game.program.forEach((p) => game.tray.push({ id: p.id, t: p.t }));
    game.program = [];
    game.resumeAt = 0;
    clearRunMarks();
    if (game.mode === 'level') clearStopMark();
    SND.remove();
    renderAll();
  });

  $('#btn-reset').addEventListener('click', () => {
    if (game.running || game.rolling || guideBlocks('reset')) return;
    SND.tap();
    if (game.mode === 'robot') {
      // Roversa goes back to the middle of the field: the player puts the real
      // robot back on its start too.
      const r = game.robots[0];
      if (ROBOT && ROBOT.connected) ROBOT.stop();
      resetRobot(r);
      game.floor = Object.assign(newFloor(), { startPad: game.floor.startPad });
      game.resumeAt = 0;
      if (usesTray()) { game.quest.phase = 'roll'; game.tray = []; }
      game.program = [];
      game.trail = [];
      clearRunMarks();
      renderAll();
      sparkle(r.x, r.y);
      setMessage(tr('rplay.restart'));
      return;
    }
    if (game.mode === 'level') {
      // Start the level fresh: Roversa back on the start, an empty program row
      // and a clean map, with a sparkle so the restart is easy to see.
      const r = game.robots[0];
      clearStopMark();
      resetRobot(r);
      game.program = [];
      game.trail = [];
      clearRunMarks();
      renderAll();
      sparkle(r.x, r.y);
      if (game.guide) setMessage(tr(guideStep().say), 'guide');
      else setMessage(levelHint());
      return;
    }
    openModal(
      '<h3>' + tr('modal.newGameQ') + '</h3><p>' + tr('modal.newGameText') + '</p>' +
      '<div class="choices"><button class="btn gray" data-act="no">' + tr('modal.keepPlaying') + '</button>' +
      '<button class="btn big red" data-act="yes">' + tr('newGame') + '</button></div>'
    );
    modal.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
      SND.tap();
      closeModal();
      if (b.dataset.act === 'yes') startQuest(game.robots.length);
    }));
  });

  // ---------- Start fresh ----------
  // For demos: forget everything this game saved on the device and reload, so
  // it opens just like a first visit.

  $('#btn-fresh').addEventListener('click', () => {
    SND.tap();
    openModal(
      '<h3>' + tr('fresh.title') + '</h3><p>' + tr('fresh.text') + '</p>' +
      '<div class="choices"><button class="btn gray" data-act="no">' + tr('fresh.keep') + '</button>' +
      '<button class="btn big red" data-act="yes">' + tr('fresh.button') + '</button></div>'
    );
    modal.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
      SND.tap();
      closeModal();
      if (b.dataset.act !== 'yes') return;
      try {
        Object.keys(localStorage).filter((k) => k.startsWith('roversa-')).forEach((k) => localStorage.removeItem(k));
      } catch (e) { /* storage blocked: nothing was saved */ }
      location.reload();
    }));
  });

  // ---------- Language ----------

  document.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
    SND.tap();
    I18N.setLang(b.dataset.lang);
  }));
  I18N.onChange(() => {
    syncGameText();
    if ($('#screen-levels').classList.contains('active')) { renderCostumeBar(); renderLevelGrid(); }
    if (game.map) { renderAll(); describeBoard(); }
    if (guideStep() && !game.guide.wait && !game.running) setMessage(tr(guideStep().say), 'guide');
  });
  I18N.applyStatic();

  // ---------- Playing on several devices ----------
  //
  // Dice Quest for 2-4 players, each on their own device. js/net.js talks to
  // the relay; relay/room.js is what the relay keeps. Every device plays the
  // same game: the moves arrive in order (the start with its map, each roll,
  // each algorithm that runs, skipped turns, players who leave) and each
  // device plays them out with the same rules, so all the maps match. Players
  // act only on their own turn; everyone else watches.
  //
  // game.net, while in such a game:
  //   conn       the connection (js/net.js), code (the 4 pictures), seat (this device's)
  //   seats      who is in the game, from the relay
  //   started    false in the lobby; turn: turns finished so far (the relay checks it)
  //   applied    moves played out so far; pending: this device's moves not yet confirmed
  //   queue      moves waiting to be played out (one at a time, after any animation)

  const NET = globalThis.RoversaNet;
  const PIC_FILES = ['treasure-chest', 'treasure-bags', 'treasure-coins', 'goal-duck', 'char-toothie', 'char-byteclaw', 'char-captain', 'robot'];
  const AWAY_SKIP_MS = 60 * 1000; // a player who dropped is skipped after this
  const IDLE_ASK_MS = 2 * 60 * 1000; // then "Are you still there?"
  const IDLE_GRACE_S = 30; // and their turn is skipped after this
  const NOBODY_MS = 5 * 60 * 1000; // "Nobody joined yet"
  const RESTART_RETRY_MS = 5000; // "Play again" is sent again if no new game starts
  const netId = () => Math.random().toString(36).slice(2, 10);
  const clock = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  const costumeOf = (id) => SP.CHARACTERS.find((ch) => ch.id === id) || null;
  const charName = (id) => (id ? tr('char.' + id) : tr('net.newPlayer'));

  function picHtml(n, tag) {
    const el = tag || 'div';
    return '<' + el + ' class="pic"' + (el === 'button' ? ' type="button" data-pic="' + n + '" aria-label="' + tr('pic.' + n) + '"' : '') + '>' +
      '<img src="assets/sprites/' + PIC_FILES[n] + '.png?v=__BUILD__" alt="">' +
      '<small>' + tr('pic.' + n) + '</small></' + el + '>';
  }
  function codeHtml(code, bad) {
    const pics = [0, 1, 2, 3].map((i) => (code[i] != null ? picHtml(Number(code[i])) : '<div class="pic empty"></div>')).join('');
    const list = String(code).split('').map((n) => tr('pic.' + n)).join(', ');
    return '<div class="pic-code' + (bad ? ' bad' : '') + '" role="img" aria-label="' + tr('net.code', { list }) + '">' + pics + '</div>';
  }

  function faceCanvas(id) {
    const c = document.createElement('canvas');
    c.width = 32; c.height = 32;
    const ch = costumeOf(id);
    if (ch) c.getContext('2d').drawImage(ch.sprite, 0, 0);
    return c;
  }

  function modalButtons(buttons) {
    return '<div class="choices col">' + buttons.map((b) => '<button class="btn big ' + b.color + '" data-act="' + b.act + '">' +
      (b.icon ? '<span class="btn-icon" aria-hidden="true">' + b.icon + '</span> ' : '') + b.label + '</button>').join('') + '</div>';
  }

  // A pop-up with a title, some text and buttons; `acts` maps each button to what it does.
  function netModal(o, acts) {
    openModal((o.icon ? '<div class="big-icon" aria-hidden="true">' + o.icon + '</div>' : '') +
      '<h3>' + o.title + '</h3>' + (o.html || '') + (o.text ? '<p>' + o.text + '</p>' : '') +
      (o.buttons ? modalButtons(o.buttons) : '') + (o.note ? '<p class="note">' + o.note + '</p>' : ''), o.onClose);
    say(o.title + '. ' + (o.text || '').replace(/<[^>]+>/g, ''));
    modal.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
      SND.tap();
      const fn = acts && acts[b.dataset.act];
      closeModal();
      if (fn) fn();
    }));
  }

  // ---------- Getting into a game ----------

  function netChoice() {
    netModal({
      title: tr('net.button'), text: tr('net.each'), note: tr('net.needsNet'),
      buttons: [
        { act: 'start', color: 'green', icon: '&#9733;', label: tr('net.start') },
        { act: 'join', color: 'blue', icon: '&#10148;', label: tr('net.join') },
      ],
    }, { start: netCreate, join: () => netJoinScreen([]) });
  }

  async function netCreate() {
    const pick = await pickCostume(tr('modal.pickRobot'), '', []);
    if (!pick) return;
    saveCostume(pick);
    netConnect({ create: true, costume: pick.id });
  }

  function randomCode() {
    return [0, 1, 2, 3].map(() => Math.floor(Math.random() * 8)).join('');
  }

  // opts: { create, code, token, costume, quiet (rejoining after a refresh), tries }
  function netConnect(opts) {
    netEnd();
    const code = opts.code || randomCode();
    const net = game.net = {
      code, opts, seat: null, seats: [], started: false, host: !!opts.create, status: 'connecting',
      turn: 0, applied: 0, pending: [], queue: [], working: false, startKey: null,
      awaySince: {}, skipSent: -1, lastAct: Date.now(), asked: false, liveSent: '', pendingLive: null,
      lobbySince: Date.now(), nobodyAsked: false, droppedShown: null,
    };
    if (!opts.quiet) openModal('<h3>' + tr('net.connecting') + '</h3>');
    net.conn = NET.join({
      code, create: opts.create, token: opts.token,
      on: {
        welcome: (w) => { if (game.net === net) netWelcome(net, w); },
        msg: (m) => { if (game.net === net) netMessage(net, m); },
        status: (s) => { if (game.net === net) netStatus(net, s); },
        fail: (why, v) => { if (game.net === net) netFail(net, why, v); },
        closed: (why) => { if (game.net === net) netClosed(net, why); },
      },
    });
    net.timer = setInterval(() => netTick(net), 1000);
  }

  // Stops this device's game (without telling anyone; see netLeave).
  function netEnd() {
    const net = game.net;
    if (!net) return;
    clearInterval(net.timer);
    if (net.conn) net.conn.close();
    game.net = null;
    game.fast = false;
    $('#net-banner').hidden = true;
  }

  // Leaves the game for good: the others are told and keep playing.
  function netLeave() {
    const net = game.net;
    if (net && net.conn) net.conn.leave();
    NET.forget();
    netEnd();
  }

  async function netFail(net, why, v) {
    const opts = net.opts;
    netEnd();
    if (opts.quiet) { NET.forget(); return; }
    closeModal();
    const again = () => (opts.create ? netConnect({ create: true, costume: opts.costume }) : netConnect({ code: opts.code }));
    const home = () => show('quest-setup');
    if (why === 'taken' && (opts.tries || 0) < 5) { netConnect(Object.assign({}, opts, { code: null, tries: (opts.tries || 0) + 1 })); return; }
    if ((why === 'nogame' || why === 'closed') && opts.fromLink) {
      netModal({ icon: '&#9203;', title: tr('net.expiredTitle'), text: tr('net.expiredText'),
        buttons: [{ act: 'start', color: 'green', icon: '&#9733;', label: tr('net.start') }, { act: 'back', color: 'gray', label: tr('net.back') }] },
      { start: netCreate, back: home });
      return;
    }
    if (why === 'nogame' || why === 'closed') { netJoinScreen([], opts.code); return; }
    if (why === 'full' || why === 'started') {
      netModal({ icon: '&#128101;', title: tr('net.fullTitle'), text: tr('net.fullText'),
        buttons: [{ act: 'start', color: 'green', icon: '&#9733;', label: tr('net.start') }, { act: 'back', color: 'gray', label: tr('net.back') }] },
      { start: netCreate, back: home });
      return;
    }
    if (why === 'version') {
      if (v > NET.VERSION) {
        netModal({ icon: '&#9733;', title: tr('net.updateTitle'), text: tr('net.updateText'),
          buttons: [{ act: 'update', color: 'green', icon: '&#8635;', label: tr('net.update') }] }, { update: () => location.reload() });
      } else {
        netModal({ title: tr('net.olderTitle'), text: tr('net.olderText'), buttons: [{ act: 'ok', color: 'blue', label: tr('net.ok') }] }, { ok: home });
      }
      return;
    }
    // Couldn't connect: is the relay there at all, or just too busy?
    const state = await NET.check();
    const busy = state === 'busy';
    netModal({
      icon: busy ? '&#9203;' : '&#128225;', title: tr(busy ? 'net.busyTitle' : 'net.cantTitle'), text: tr(busy ? 'net.busyText' : 'net.cantText'),
      buttons: [{ act: 'again', color: 'blue', icon: '&#8634;', label: tr('net.tryAgain') }, { act: 'one', color: 'gray', label: tr('net.oneDevice') }],
    }, { again, one: home });
  }

  // The relay ended the game.
  function netClosed(net, why) {
    const host = net.seats.find((p) => p.host);
    netEnd();
    NET.forget();
    closeModal();
    const toSetup = () => show('quest-setup');
    if (why === 'hostLeft') {
      netModal({ title: tr('net.stoppedTitle'), text: tr('net.stoppedText', { robot: charName(host && host.costume) }),
        buttons: [{ act: 'ok', color: 'blue', label: tr('net.ok') }] }, { ok: toSetup });
    } else if (why === 'lobby') {
      netModal({ icon: '&#8987;', title: tr('net.lobbyClosedTitle'), text: tr('net.lobbyClosedText'),
        buttons: [{ act: 'ok', color: 'blue', label: tr('net.ok') }] }, { ok: toSetup });
    } else {
      netModal({ icon: '&#128164;', title: tr('net.endedTitle'), text: tr('net.endedText'),
        buttons: [{ act: 'new', color: 'green', icon: '&#9733;', label: tr('newGame') }, { act: 'home', color: 'gray', icon: '&#8962;', label: tr('home') }] },
      { new: () => { show('quest-setup'); netChoice(); }, home: () => show('title') });
    }
  }

  function netStatus(net, s) {
    net.status = s;
    const banner = $('#net-banner');
    banner.hidden = s !== 'reconnecting';
    banner.textContent = '\u{1F4E1} ' + tr('net.reconnecting');
    if (s === 'online' && net.lostShown) { net.lostShown = false; closeModal(); }
    if (s === 'lost') {
      net.lostShown = true;
      netModal({ icon: '&#128268;', title: tr('net.lostTitle'), text: tr('net.lostText'),
        buttons: [{ act: 'again', color: 'blue', icon: '&#8634;', label: tr('net.tryAgain') }, { act: 'leave', color: 'gray', label: tr('net.leaveGame') }] },
      { again: () => { net.lostShown = false; net.conn.retry(); }, leave: () => { netLeave(); show('quest-setup'); } });
    }
  }

  // Joined (or rejoined after a dropped connection, or caught up after a refused move).
  function netWelcome(net, w) {
    const first = net.seat == null;
    net.seat = w.seat;
    net.code = w.code;
    net.host = w.seat === 0;
    netSeats(net, w.seats);
    if (first && !net.opts.quiet) closeModal();
    if (!w.started) {
      net.started = false;
      const me = net.seats.find((p) => p.seat === net.seat);
      if (me && !me.costume && net.opts.costume) net.conn.send({ t: 'costume', id: net.opts.costume });
      netLobby(net);
      return;
    }
    netCatchUp(net, w.log);
  }

  function netPickCostume(net) {
    const taken = net.seats.filter((p) => p.seat !== net.seat && p.costume).map((p) => costumeOf(p.costume));
    pickCostume(tr('net.pickRobot'), tr('net.grayTaken'), taken).then((pick) => {
      if (game.net !== net || net.started) return;
      const left = SP.CHARACTERS.filter((ch) => !net.seats.some((p) => p.seat !== net.seat && p.costume === ch.id));
      const ch = pick && !taken.includes(pick) ? pick : left[0];
      if (pick) saveCostume(pick);
      net.opts.costume = ch.id;
      net.conn.send({ t: 'costume', id: ch.id });
    });
  }

  function netSeats(net, seats) {
    net.seats = seats;
    const now = Date.now();
    seats.forEach((p) => {
      if (!p.connected && !p.left) { if (!net.awaySince[p.seat]) net.awaySince[p.seat] = now; } else delete net.awaySince[p.seat];
    });
  }

  function netAway(seat) {
    const net = game.net;
    const p = net && net.seats.find((s) => s.seat === seat);
    return !!p && !p.connected && !p.left && seat !== net.seat;
  }

  function netMessage(net, m) {
    if (m.t === 'welcome') { netWelcome(net, m); return; }
    if (m.t === 'seats') {
      const wasAway = game.robots[game.active] && netAway(game.robots[game.active].seat);
      netSeats(net, m.seats);
      if (!net.started) { netLobby(net); return; }
      renderScoreboard();
      const r = game.robots[game.active];
      if (wasAway && r && !netAway(r.seat)) { net.droppedShown = null; netPromptCurrent(); }
      return;
    }
    if (m.t === 'costumeTaken') { net.opts.costume = null; netPickCostume(net); return; }
    if (m.t === 'live') { net.pendingLive = m; netApplyLive(net); return; }
    if (m.t !== 'ev') return;
    const ev = m.ev;
    if (ev.t === 'start') {
      // A new game (also "Play again"): start over from this move.
      net.applied = 0;
      net.pending = [];
      net.queue = [];
    }
    if (ev.n < net.applied) return;
    if (ev.n > net.applied) { net.conn.send({ t: 'sync' }); return; }
    net.applied++;
    const mine = net.pending.indexOf(ev.id);
    if (mine >= 0 && ev.seat === net.seat) { net.pending.splice(mine, 1); return; }
    net.queue.push({ ev });
    netWork(net);
  }

  // After a (re)join: play out the moves this device missed, or, if what it
  // did doesn't match what the relay kept, rebuild the game from the start.
  function netCatchUp(net, log) {
    const sameGame = log.length && net.startKey === JSON.stringify(log[0].map) && log.length >= net.applied;
    if (sameGame) {
      log.slice(net.applied).forEach((ev) => {
        net.applied++;
        const mine = net.pending.indexOf(ev.id);
        if (mine >= 0 && ev.seat === net.seat) net.pending.splice(mine, 1);
        else net.queue.push({ ev });
      });
      if (!net.pending.length) { netWork(net); return; }
    }
    net.pending = [];
    net.applied = log.length;
    net.queue = [{ rebuild: log }];
    game.fast = true; // finishes any animation right away
    netWork(net);
  }

  async function netWork(net) {
    if (net.working) return;
    net.working = true;
    while (game.net === net && net.queue.length) {
      const next = net.queue[0];
      // Wait for this device's own roll or run (or Step-by-Step) to finish.
      while (game.net === net && (game.running || game.rolling || (game.stepping && !next.rebuild))) await sleep(100);
      if (game.net !== net) break;
      net.queue.shift();
      try {
        if (next.rebuild) await netRebuild(net, next.rebuild);
        else await netApply(net, next.ev);
      } catch (e) {
        console.error(e); // eslint-disable-line no-console
      }
    }
    net.working = false;
    if (game.net === net) netApplyLive(net);
  }

  async function netRebuild(net, log) {
    game.fast = true;
    game.stepping = null;
    if (!net.lostShown) closeModal();
    for (const ev of log) {
      if (game.net !== net) return;
      await netApply(net, ev);
    }
    game.fast = false;
    renderAll();
    netPromptCurrent();
  }

  function robotOfSeat(seat) {
    return game.robots.find((r) => r.seat === seat) || null;
  }

  async function netApply(net, ev) {
    if (ev.t === 'start') {
      net.restart = null;
      net.started = true;
      net.startKey = JSON.stringify(ev.map);
      net.turn = 0;
      net.skipSent = -1;
      net.liveSent = '';
      net.pendingLive = null;
      game.aiLevel = null;
      game.characters = ev.players.map((p) => costumeOf(p.costume));
      closeModal();
      startQuest(ev.players.length, ev.map);
      game.robots.forEach((r, i) => { r.seat = ev.players[i].seat; });
      renderAll();
      promptRoll();
      netTurnActivity();
      return;
    }
    if (!game.quest || game.quest.phase === 'over') return;
    if (ev.t === 'roll') {
      const i = game.robots.indexOf(robotOfSeat(ev.seat));
      if (i >= 0) game.active = i;
      game.quest.phase = 'roll';
      await roll(true, ev.faces);
    } else if (ev.t === 'go') {
      game.tray = [];
      game.program = ev.program.map((p) => ({ id: uid(), t: p.t, chosen: p.chosen }));
      game.quest.phase = 'arrange';
      game.stepping = null;
      await run(true);
    } else if (ev.t === 'skip') {
      net.turn++;
      const r = robotOfSeat(ev.who);
      if (r === game.robots[game.active]) {
        if (net.stillShown) { net.stillShown = false; closeModal(); }
        game.stepping = null;
        clearRunMarks();
        nextTurn(tr('net.skipped', { robot: r.name }), 'wait');
      }
    } else if (ev.t === 'leave') {
      const r = robotOfSeat(ev.seat);
      if (!r) return;
      r.gone = true;
      Object.assign(r, { x: -99, y: -99, rx: -99, ry: -99 });
      setMessage(tr('net.playerLeft', { robot: r.name }), 'wait');
      renderAll();
      const playing = game.robots.filter((o) => !o.gone);
      if (!game.fast && playing.length === 1 && playing[0].seat === net.seat) netAlone();
    }
  }

  // Tells the player what is happening now, after catching up.
  function netPromptCurrent() {
    const q = game.quest;
    const r = game.robots[game.active];
    if (!q || !r || q.phase === 'over' || game.running || game.rolling) return;
    if (q.phase === 'roll') promptRoll();
    else if (myTurn()) setMessage(tr('msg.arrange'));
    else setMessage(tr('net.arranging', { robot: r.name }), 'wait');
  }

  // ---------- This device's moves ----------

  // Sends a roll or an algorithm on this device's turn. False if it can't
  // right now (offline, or still catching up), so the move doesn't happen.
  // Outside a game on several devices it always says yes.
  function netSend(type, data) {
    const net = game.net;
    if (!net || game.mode !== 'quest') return true;
    if (!myTurn() || net.queue.length || game.fast) return false;
    const id = netId();
    const sent = net.conn.send({ t: 'ev', ev: Object.assign({ t: type, turn: net.turn, id }, data) });
    if (!sent) {
      SND.bump();
      setMessage(tr('net.notOnline'), 'bad');
      return false;
    }
    net.pending.push(id);
    netTurnActivity();
    return true;
  }

  function netSendGo() {
    return netSend('go', { program: game.program.map((p) => ({ t: p.t, chosen: p.chosen })) });
  }

  // While a player arranges their pieces, the others see them move.
  function netShowArranging() {
    const net = game.net;
    if (!net || !net.started || game.fast || game.mode !== 'quest') return;
    $('#pool-label').textContent = othersTurn() ? tr('net.theirRoll', { robot: game.robots[game.active].name }) : tr('yourRoll');
    if (!myTurn() || !game.quest || game.quest.phase !== 'arrange' || game.running || game.stepping) return;
    const program = game.program.map((p) => ({ t: p.t, chosen: p.chosen }));
    const tray = game.tray.map((p) => ({ t: p.t }));
    const text = JSON.stringify([program, tray]);
    if (text === net.liveSent) return;
    net.liveSent = text;
    netTurnActivity();
    net.conn.send({ t: 'live', program, tray });
  }

  function netApplyLive(net) {
    const m = net.pendingLive;
    if (!m || game.running || game.rolling || net.queue.length || game.fast) return;
    const r = game.robots[game.active];
    if (m.turn !== net.turn || !r || r.seat !== m.seat || r.seat === net.seat || !game.quest || game.quest.phase !== 'arrange') return;
    net.pendingLive = null;
    game.program = m.program.map((p) => ({ id: uid(), t: p.t, chosen: p.chosen }));
    game.tray = m.tray.map((p) => ({ id: uid(), t: p.t }));
    renderAll();
  }

  // Something happened on this device's turn (or a new turn started).
  function netTurnActivity() {
    const net = game.net;
    if (!net) return;
    net.lastAct = Date.now();
    net.asked = false;
  }

  // The lowest seat still connected looks after skipping players who dropped or left.
  function netLeader() {
    const net = game.net;
    const playing = game.robots.filter((r) => !r.gone && (r.seat === net.seat || !netAway(r.seat))).map((r) => r.seat);
    return playing.length && Math.min.apply(null, playing) === net.seat;
  }

  function netSkip(net, seat) {
    if (net.skipSent === net.turn) return;
    if (net.conn.send({ t: 'ev', ev: { t: 'skip', who: seat, turn: net.turn, id: netId() } })) net.skipSent = net.turn;
  }

  // Every second during a game on several devices.
  function netTick(net) {
    if (game.net !== net) { clearInterval(net.timer); return; }
    const now = Date.now();
    // "Play again" didn't get through: send it again once connected.
    if (net.restart && net.status === 'online' && now - net.restart.at > RESTART_RETRY_MS) netSendRestart(net);
    if (!net.started) {
      const alone = net.seat === 0 && net.seats.filter((p) => !p.left).length <= 1;
      if (!alone) net.lobbySince = now;
      if (alone && !net.nobodyAsked && now - net.lobbySince > NOBODY_MS && $('#screen-net').classList.contains('active')) {
        net.nobodyAsked = true;
        netModal({
          icon: '&#8987;', title: tr('net.nobodyTitle'), text: tr('net.nobodyText'), html: codeHtml(net.code), note: tr('net.closesIn'),
          buttons: [{ act: 'wait', color: 'green', label: tr('net.keepWaiting') }, { act: 'stop', color: 'gray', label: tr('net.stop') }],
        }, { wait: () => { net.lobbySince = Date.now(); net.nobodyAsked = false; }, stop: () => { netLeave(); show('quest-setup'); } });
      }
      return;
    }
    if (game.fast || net.queue.length || !game.quest || game.quest.phase === 'over' || net.status !== 'online') return;
    const r = game.robots[game.active];
    if (!r) return;
    // A player who left, or dropped for a minute, is skipped.
    if (r.gone) {
      if (netLeader()) netSkip(net, r.seat);
    } else if (r.seat !== net.seat && netAway(r.seat) && !game.running && !game.rolling) {
      const left = Math.ceil((AWAY_SKIP_MS - (now - net.awaySince[r.seat])) / 1000);
      if (left > 0) {
        const text = tr('net.dropped', { robot: r.name, time: clock(left) });
        if (net.droppedShown === r.seat) $('#message').textContent = text;
        else { net.droppedShown = r.seat; setMessage(text, 'wait'); }
      } else if (netLeader()) {
        netSkip(net, r.seat);
      }
    }
    // This player's own turn, with nothing happening for a while.
    if (myTurn() && !game.running && !game.rolling && !net.asked && now - net.lastAct > IDLE_ASK_MS) {
      net.asked = true;
      netStillThere(net);
    }
  }

  function netStillThere(net) {
    const turn = net.turn;
    let left = IDLE_GRACE_S;
    net.stillShown = true;
    netModal({
      title: tr('net.stillTitle'), text: tr('net.stillText'), html: '', note: tr('net.skipNote'),
      buttons: [{ act: 'here', color: 'green', label: tr('net.here') }],
    }, { here: () => { net.stillShown = false; netTurnActivity(); } });
    modal.querySelector('h3').insertAdjacentHTML('afterend', '<div class="timer">' + clock(left) + '</div>');
    const timer = setInterval(() => {
      if (game.net !== net || !net.stillShown || net.turn !== turn) { clearInterval(timer); return; }
      left--;
      const el = modal.querySelector('.timer');
      if (el) el.textContent = clock(Math.max(0, left));
      if (left <= 0) {
        clearInterval(timer);
        net.stillShown = false;
        closeModal();
        if (myTurn()) netSkip(net, net.seat);
      }
    }, 1000);
  }

  function netAlone() {
    const me = robotOfSeat(game.net.seat);
    netModal({
      title: tr('net.aloneTitle'), text: tr('net.aloneText', { robot: me.name }),
      html: '<canvas class="winner" width="32" height="32" aria-hidden="true"></canvas>',
      buttons: [
        { act: 'keep', color: 'green', label: tr('net.keepAlone') },
        { act: 'new', color: 'blue', label: tr('newGame') },
        { act: 'home', color: 'gray', icon: '&#8962;', label: tr('home') },
      ],
    }, { new: () => { netLeave(); show('quest-setup'); netChoice(); }, home: () => { netLeave(); show('title'); } });
    const c = modal.querySelector('.winner');
    if (c) c.getContext('2d').drawImage(me.character || me.sprite, 0, 0);
  }

  function netGameOver(r) {
    const net = game.net;
    if (!net || game.fast) return;
    SND.win();
    confetti();
    const host = net.seats.find((p) => p.host && !p.left);
    const players = net.seats.filter((p) => !p.left && p.costume).length;
    const canRestart = net.seat === 0 && players >= 2;
    netModal({
      title: tr('modal.wins', { team: r.name }),
      html: '<canvas class="winner" width="32" height="32" aria-hidden="true"></canvas>',
      text: tr('modal.foundAll', { robot: r.name, n: r.turns }),
      note: !canRestart && host && net.seat !== 0 ? tr('net.waitRematch', { robot: charName(host.costume) }) : '',
      buttons: (canRestart ? [{ act: 'again', color: 'green', label: tr('modal.playAgain') }] : [])
        .concat([{ act: 'home', color: 'gray', icon: '&#8962;', label: tr('home') }]),
    }, { again: () => netRestart(net), home: () => { netLeave(); show('title'); } });
    modal.querySelector('.winner').getContext('2d').drawImage(r.character || r.sprite, 0, 0);
  }

  // "Play again" on the host's device. If the connection is down for a
  // moment (say the phone slept), it keeps trying until the new game starts.
  function netRestart(net) {
    net.restart = { at: 0 };
    openModal('<h3>' + tr('net.newGame') + '</h3>');
    netSendRestart(net);
  }

  function netSendRestart(net) {
    if (!net.restart || game.net !== net) return;
    const players = net.seats.filter((p) => !p.left && p.costume).length;
    if (players < 2) { net.restart = null; closeModal(); netAlone(); return; }
    net.restart.at = Date.now();
    net.conn.send({ t: 'start', map: RANDOM.questMap(players) });
  }

  function netConfirmLeave() {
    netModal({
      title: tr('net.leaveTitle'), text: tr('net.leaveText'),
      buttons: [{ act: 'leave', color: 'red', label: tr('net.leave') }, { act: 'stay', color: 'green', label: tr('modal.keepPlaying') }],
    }, { leave: () => { netLeave(); show('quest-setup'); } });
  }

  // ---------- Lobby and join screens ----------

  function netScreen(title, html) {
    $('#net-title').textContent = title;
    $('#net-body').innerHTML = html;
    if (!$('#screen-net').classList.contains('active')) show('net');
  }

  function netLobby(net) {
    const me = net.seats.find((p) => p.seat === net.seat);
    const host = net.seats.find((p) => p.host);
    const present = net.seats.filter((p) => !p.left);
    const ready = present.filter((p) => p.costume);
    const rows = present.map((p) => {
      let st = p.costume ? tr('net.ready') : tr('net.picking');
      let cls = p.costume ? 'ok' : 'warn';
      if (!p.connected) { st = tr('net.away'); cls = 'warn'; }
      else if (p.host && !net.host) st = tr('net.startedIt');
      else if (net.host && p.seat !== net.seat && p.costume) st = tr('net.joined');
      return '<li data-seat="' + p.seat + '"><span class="face"></span><span>' + charName(p.costume) + '</span>' +
        (p.seat === net.seat ? '<span class="you-tag">' + tr('net.you') + '</span>' : '') +
        '<span class="st ' + cls + '">' + st + '</span></li>';
    });
    while (rows.length < 4) rows.push('<li class="waiting">' + tr('net.waitPlayer') + '</li>');
    let foot;
    if (net.host) {
      const canStart = ready.length >= 2 && ready.length === present.length;
      foot = '<div class="menu"><button class="btn big green" id="btn-net-start"' + (canStart ? '' : ' disabled') + '>' +
        '<span class="btn-icon" aria-hidden="true">&#9654;</span> ' + tr('net.startWith', { n: Math.max(2, ready.length) }) + '</button></div>' +
        '<p class="note">' + tr('net.upTo') + '</p>';
    } else {
      foot = '<p class="message wait">' + tr('net.waitStart', { robot: charName(host && host.costume) }) + '</p>';
    }
    if (present.length < 4) foot += inviteHtml();
    netScreen(net.host ? tr('net.yourGame') : tr('net.inTitle'),
      (net.host ? '<p>' + tr('net.tapThese') + '</p>' : '') + codeHtml(net.code) + '<ul class="lobby">' + rows.join('') + '</ul>' + foot);
    netInviteButtons(net);
    $('#net-body').querySelectorAll('li[data-seat]').forEach((li) => {
      const p = present.find((s) => String(s.seat) === li.dataset.seat);
      li.querySelector('.face').appendChild(faceCanvas(p && p.costume));
    });
    const start = $('#btn-net-start');
    if (start) start.addEventListener('click', () => {
      SND.tap();
      const n = net.seats.filter((p) => !p.left && p.costume).length;
      if (n >= 2) net.conn.send({ t: 'start', map: RANDOM.questMap(n) });
    });
    if (me && !me.costume && !net.opts.costume && modal.hidden) netPickCostume(net);
  }

  // ---------- Invites ----------
  // A link that opens the game and joins this game (index.html#join-0123),
  // plus the pictures for anyone who already has the game open.

  function inviteLink(code) {
    const relay = NET.override();
    return location.origin + (SITE_BASE || location.pathname) + (relay ? '?relay=' + encodeURIComponent(relay) : '') + '#join-' + code;
  }

  function inviteText(code) {
    return tr('net.inviteText', {
      game: tr('menu.quest'),
      url: inviteLink(code),
      path: [tr('menu.quest'), tr('net.button'), tr('net.join')].join(' > '),
      list: String(code).split('').map((n) => tr('pic.' + n)).join(', '),
    });
  }

  function inviteHtml() {
    return '<div class="invite"><p class="note">' + tr('net.inviteHint') + '</p>' +
      '<div class="menu row"><button class="btn blue" id="btn-net-copy" type="button">' +
      '<span class="btn-icon" aria-hidden="true">&#128203;</span> <span>' + tr('net.copyInvite') + '</span></button>' +
      (navigator.share ? '<button class="btn purple" id="btn-net-share" type="button">' +
        '<span class="btn-icon" aria-hidden="true">&#128228;</span> <span>' + tr('net.shareInvite') + '</span></button>' : '') +
      (window.qrcode ? '<button class="btn gray" id="btn-net-qr" type="button">' +
        '<span class="btn-icon" aria-hidden="true">&#9638;</span> <span>' + tr('net.showQr') + '</span></button>' : '') +
      '</div><p class="note invite-done" role="status" aria-live="polite"></p>' +
      '<textarea class="invite-text" readonly hidden rows="5" aria-label="' + tr('net.copyInvite') + '"></textarea></div>';
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fall back below */ }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed'; area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    area.remove();
    return ok;
  }

  function netInviteButtons(net) {
    const copy = $('#btn-net-copy');
    if (!copy) return;
    const done = $('#net-body .invite-done');
    const copyInvite = async () => {
      const text = inviteText(net.code);
      if (await copyText(text)) {
        done.textContent = tr('net.copied');
        say(tr('net.copied'));
      } else {
        // No clipboard here: show the invite so it can be copied by hand.
        const area = $('#net-body .invite-text');
        area.value = text;
        area.hidden = false;
        area.focus();
        area.select();
        done.textContent = tr('net.copyFailed');
      }
    };
    copy.addEventListener('click', () => { SND.tap(); copyInvite(); });
    const share = $('#btn-net-share');
    if (share) share.addEventListener('click', () => {
      SND.tap();
      // Closing the share sheet is fine; a browser that refuses to share copies instead.
      navigator.share({ text: inviteText(net.code) }).catch((e) => { if (!e || e.name !== 'AbortError') copyInvite(); });
    });
    const qr = $('#btn-net-qr');
    if (qr) qr.addEventListener('click', () => { SND.tap(); netShowQr(net); });
  }

  // The invite link as a QR code, drawn with one canvas pixel per square so it
  // stays sharp at any size. A camera that reads it opens the invite link.
  function qrCanvas(text) {
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount(), quiet = 4;
    const c = document.createElement('canvas');
    c.width = c.height = n + quiet * 2;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000000';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) g.fillRect(x + quiet, y + quiet, 1, 1);
    c.className = 'qr';
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', tr('net.qrLabel'));
    return c;
  }

  function netShowQr(net) {
    netModal({
      title: tr('net.qrTitle'),
      html: '<p>' + tr('net.qrText') + '</p><div class="qr-box"></div>' + '<p class="note">' + tr('net.qrPics') + '</p>' + codeHtml(net.code),
      buttons: [{ act: 'ok', color: 'blue', label: tr('net.qrDone') }],
    });
    $('#modal-body .qr-box').appendChild(qrCanvas(inviteLink(net.code)));
  }

  // Opened from an invite link: join that game.
  function netJoinFromLink(code) {
    if (game.net) return; // already in a game on this device
    if (!NET.available()) {
      netModal({ icon: '&#128225;', title: tr('net.cantTitle'), text: tr('net.cantText'),
        buttons: [{ act: 'ok', color: 'blue', label: tr('net.ok') }] }, { ok: () => show('quest-setup') });
      return;
    }
    netJoinScreen(code.split(''));
    netConnect({ code, fromLink: true });
  }

  // The picture keypad. `wrong` is a code that matched no game.
  function netJoinScreen(code, wrong) {
    netEnd();
    const bad = wrong != null;
    netScreen(tr('net.joinTitle'),
      '<p>' + tr('net.tapPics') + '</p>' + codeHtml(bad ? wrong : code.join(''), bad) +
      (bad ? '<p class="message bad">' + tr('net.wrongCode') + '</p>' : '') +
      '<div class="keypad">' + PIC_FILES.map((f, n) => picHtml(n, 'button')).join('') + '</div>' +
      '<div class="menu row"><button class="btn gray labeled" id="btn-net-undo"' + (code.length ? '' : ' disabled') + '>' +
      '<span class="btn-sym" aria-hidden="true">&#9003;</span> ' + tr('net.undo') + '</button></div>');
    if (bad) say(tr('net.wrongCode'));
    $('#net-body').querySelectorAll('[data-pic]').forEach((b) => b.addEventListener('click', () => {
      SND.tap();
      const next = code.concat(b.dataset.pic);
      if (next.length < 4) { netJoinScreen(next); return; }
      netJoinScreen(next);
      netConnect({ code: next.join('') });
    }));
    $('#btn-net-undo').addEventListener('click', () => { SND.remove(); netJoinScreen(code.slice(0, -1)); });
    const first = $('#net-body [data-pic]');
    if (first && document.activeElement === document.body) first.focus();
  }

  $('#btn-net').addEventListener('click', () => { SND.tap(); netChoice(); });
  $('#btn-net-home').addEventListener('click', () => {
    SND.tap();
    if (game.net) netLeave();
    show('quest-setup');
  });
  $('#net-menu').hidden = !NET.available();

  // ---------- Start ----------

  const titleRobot = $('#title-robot');
  // The home screen buttons show the game's own art: the duck, the die and Roversa.
  $('#menu-die').innerHTML = dieSvg('die-icon');
  requestAnimationFrame(drawFrame);

  // Handy for testing: index.html#level=3 or #quest=2 jumps straight in (#level=0 is the tutorial).
  // An invite link (#join-0123) joins that game. Returns true for one.
  // Links from roversa.com: #adventures, #dice-quest and #enter-code-quest open
  // those three screens (#roversa-robot is Code Quest's old start page address), the same as tapping their buttons on the title screen.
  // 404.html turns the screen addresses (.../adventures etc.) into these.
  function openFromHash() {
    const join = /^#join-([0-7]{4})$/.exec(location.hash);
    if (join) {
      // Drop it from the address, so a refresh rejoins the same seat instead.
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* sandboxed */ }
      if (game.running || game.rolling) return true;
      closeModal();
      netJoinFromLink(join[1]);
      return true;
    }
    const hash = new URLSearchParams(location.hash.slice(1));
    if (game.running || game.rolling) return false;
    // A screen address that was reloaded or shared (see 404.html), like
    // #roversa-robot-roll-5 or #level-3: take the # off, so the address is
    // the screen's own again, then open it.
    // roversa-code is Code Quest's old address and roversa-robot its start
    // page's, so old links still work.
    const screenLink = /^#([a-z0-9-]+)$/.exec(location.hash.replace(/^#roversa-code$/, '#code-quest').replace(/^#roversa-robot$/, '#enter-code-quest'));
    if (screenLink && SITE_BASE) {
      try { history.replaceState(null, '', SITE_BASE + screenLink[1] + location.search); } catch (e) { /* sandboxed */ }
    }
    const lvl = screenLink && /^level-(\d+)$/.exec(screenLink[1]);
    if (lvl) hash.set('level', lvl[1]);
    if (screenLink && screenLink[1] === 'tutorial') hash.set('level', String(FIRST_NUM));
    closeModal();
    if (hash.has('level')) startLevel(Math.max(0, Math.min(LEVELS.length - 1, Number(hash.get('level')) - FIRST_NUM)));
    else if (hash.has('quest')) startQuest(hash.get('quest') === '2' ? 2 : 1);
    else if (hash.has('adventures')) { if (firstVisit()) startLevel(0); else show('levels'); }
    else if (hash.has('dice-quest')) show('quest-setup');
    else if (hash.has('roversa-robot-roll-5')) startRobot('roll');
    // Build anything is gone (Tom): its old links open the Code Quest editor.
    else if (hash.has('roversa-robot-build-anything')) show('code');
    else if (hash.has('dice-quest-robot')) show('dice-robot');
    else if (hash.has('enter-code-quest') || hash.has('roversa-robot')) show('robot');
    else if (hash.has('code-quest') || hash.has('roversa-code')) show('code');
  }
  window.addEventListener('hashchange', openFromHash);

  // Shared with the Code Quest mode (js/code.js).
  globalThis.RoversaGame = { PIECE_SHAPE, PIECE_COLORS, ICON_COLOR, DOT, iconMarkup, say, show, speaking };
  SP.ready.then(() => {
    titleRobot.getContext('2d').drawImage(SP.smileyRobot(), 0, 0);
    $('#menu-robot').getContext('2d').drawImage(SP.smileyRobot(), 0, 0);
    $('#menu-robot-dice').getContext('2d').drawImage(SP.smileyRobot(), 0, 0);
    const linked = openFromHash();
    // A page refreshed during a game on several devices rejoins it.
    const saved = !linked && NET.available() && !location.hash && NET.saved();
    if (saved) netConnect({ code: saved.code, token: saved.token, quiet: true });
  });
})();
