// Sends algorithms to a real Roversa robot over Bluetooth (Web Bluetooth),
// so it drives the same puzzle pieces as the robot on the screen.
//
// The robot listens on the Bluetooth UART service. Each message is one line.
// Lines the app sends are at most 20 bytes; the robot's HELLO reply is longer
// and arrives in pieces, which onData joins up to the newline.
//   app -> robot   HELLO, CLR, ADD,<letters>, END,<count>, RUN, STOP
//                  and with the "steps" capability (firmware 3.3.0, proto 2):
//                  S,<step>, RUN,STEP (pause after each step), NEXT
//   robot -> app   ROVERSA,fw=<version>,proto=<n>,cmdmax=<max steps>,movemax=<n>,
//                    caps=<a>+<b>,name=<XXX>,mode=open|locked,lock=wait|ok
//                  OK,<n>  ERR,...  RUN,<n>  STEP,<i>[,<round>]  PAUSE,<i>
//                  MOVE,<n>[,BUMP]  PICK,Y|N[,DARK]  BUMP  BSTEP,<k>  BACK
//                  BUG,MOVES|END|TIMEOUT[,DARK]  DONE  STOPPED
//                  LOCK,OK  LOCK,NO  LOCK,TIMEOUT
// Steps (one puzzle piece each, see firmware-cpp/source/BleLink.h): F3 B1 L2 R9,
// E2 (Beep), O4 / N (Loop / Loop end), W5 (Wait seconds), Sgiggle,3 (a sound by
// name), P0AFFDC4 (a picture: 25 lights as 7 hex digits, top-left first), X (Stop).
// With the "tune", "clap", "shadow" and "choice" capabilities too: T0247 (a tune,
// bells 0-7), C30 / H15 (wait for clap / shadow, giving up after 1-30 s), QC4
// (yes or no: clap or shadow for 1-30 s, followed by its yes step and its no step,
// Z for nothing). A yes or no sends PICK,Y or PICK,N, and its sides no STEP lines.
// With "bumprule": BUMP,<step> lines load the bump rule (after the S lines; END
// counts both). On a bump the robot sends BUMP, BSTEP,<k> as each rule step
// starts, and BACK when the program carries on.
// The robot runs loops the same way Code Quest does, so the n-th STEP line it
// sends is the n-th piece Code Quest runs (waitItem).
// A robot whose Bluetooth menu is set to Locked answers HELLO with lock=wait:
// someone at the robot must press Play before it takes any other command
// (they get ERR,LOCKED). It then sends LOCK,OK (Play), LOCK,NO (Stop) or
// LOCK,TIMEOUT (nobody pressed anything) and drops the link after the last two.
// HELLO fields after ROVERSA are key=value in any order (firmware 3.2.0 on).
// Fields and capabilities we don't know are ignored, so newer firmware can add them.
// Letters are the engine's commands: F Forward, B Backward, L Turn Left, R Turn Right.
// See "Driving a real Roversa" in the README.
(function (root) {
  'use strict';

  const UART_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
  // Named from the micro:bit's side: it notifies on TX and the app writes to RX.
  const UART_TX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
  const UART_RX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
  // Letters per ADD line, so "ADD," + letters + newline fits in one 20-byte write.
  const ADD_CHUNK = 15;
  const STEP_LETTERS = 'FBLR';

  let device = null;
  let rx = null;
  let info = null;
  let writes = Promise.resolve();
  let buffer = '';
  let waiters = [];
  // Progress of the run started last: the highest STEP seen, and whether it ended.
  // count is how many STEP lines have come (for runs of steps).
  let progress = { step: -1, count: 0, pauses: 0, picks: [], bumps: [], moves: [], ended: false };
  // While a Locked robot waits for its Play press: { name } of that robot.
  let waiting = null;
  // The last ERR line, so an upload can tell a step the robot refused.
  let lastErr = null;
  const listeners = { change: [], message: [], lock: [] };
  // How long to wait for the Play press. The robot gives up after 15 s once
  // it shows the prompt, but holds the prompt while a menu is open, so this
  // only catches a robot that never answers.
  const LOCK_WAIT_MS = 120000;

  function emit(type, detail) {
    listeners[type].forEach((fn) => { try { fn(detail); } catch (e) { console.error(e); } });
  }

  function connected() {
    return !!(device && device.gatt.connected && rx && info);
  }

  function onData(view) {
    buffer += new TextDecoder().decode(view);
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      console.debug('Roversa robot <-', line);
      const args = line.split(',');
      const [kind, arg] = args;
      if (kind === 'STEP') { progress.step = Math.max(progress.step, Number(arg)); progress.count++; }
      if (kind === 'PAUSE') progress.pauses++;
      if (kind === 'PICK') progress.picks.push(arg === 'Y');
      if (kind === 'BUMP') progress.bumps.push({ steps: 0, back: false });
      // "moves" capability: how each move of the run ended, in order. A bump
      // that starts the bump rule (BUMP) ends its move too.
      if (kind === 'MOVE') progress.moves.push(args[2] === 'BUMP' ? 'bump' : 'ok');
      if (kind === 'BUMP') progress.moves.push('rule');
      const bump = progress.bumps[progress.bumps.length - 1];
      if (kind === 'BSTEP' && bump) bump.steps++;
      if (kind === 'BACK' && bump) bump.back = true;
      if (kind === 'ERR') lastErr = line;
      // An error (such as ERR,BUSY when a settings menu is open) means nothing will run.
      if (kind === 'DONE' || kind === 'STOPPED' || kind === 'ERR') progress.ended = true;
      const w = waiters.find((x) => x.match(line));
      if (w) {
        waiters = waiters.filter((x) => x !== w);
        clearTimeout(w.timer);
        w.resolve(line);
      }
      emit('message', { line, kind, arg, args });
    }
  }

  // GATT takes one write at a time, so writes queue up behind each other.
  function send(line) {
    console.debug('Roversa robot ->', line);
    const bytes = new TextEncoder().encode(line + '\n');
    writes = writes.catch(() => {}).then(() => (rx ? (rx.writeValueWithResponse ? rx.writeValueWithResponse(bytes) : rx.writeValue(bytes)) : Promise.reject(new Error('not connected'))));
    return writes;
  }

  // Resolves with the first line that matches, or null after timeoutMs.
  function waitFor(match, timeoutMs) {
    return new Promise((resolve) => {
      const w = { match, resolve };
      w.timer = setTimeout(() => { waiters = waiters.filter((x) => x !== w); resolve(null); }, timeoutMs);
      waiters.push(w);
    });
  }

  async function request(line, match, timeoutMs = 3000) {
    const reply = waitFor(match, timeoutMs);
    await send(line);
    const got = await reply;
    if (!got) throw new Error('no reply to ' + line);
    return got;
  }

  function dropped() {
    rx = null;
    info = null;
    waiters.forEach((w) => { clearTimeout(w.timer); w.resolve(null); });
    waiters = [];
    emit('change', false);
  }

  // "ROVERSA,fw=3.2.0,proto=1,cmdmax=64,caps=prog" -> what the app needs to know.
  function parseHello(line, name) {
    const fields = {};
    line.split(',').slice(1).forEach((f) => {
      const eq = f.indexOf('=');
      if (eq > 0) fields[f.slice(0, eq)] = f.slice(eq + 1);
    });
    return {
      name,
      version: fields.fw || '',
      proto: Number(fields.proto) || 0,
      maxSteps: Number(fields.cmdmax) || 64,
      maxMoves: Number(fields.movemax) || 0,
      caps: fields.caps ? fields.caps.split('+') : [],
      // Firmware before the Bluetooth menu has none of these: it acts as Open.
      mode: fields.mode || 'open',
      lock: fields.lock || 'ok',
    };
  }

  function lockError(code) {
    const e = new Error('lock ' + code);
    e.code = code;
    return e;
  }

  // Locked robot: waits for the Play press. Throws with code 'refused'
  // (Stop pressed), 'timeout' (nobody answered), 'lost' (the link dropped
  // first) or 'cancelled' (cancel() was called).
  async function waitForPlay(name) {
    waiting = { name, cancelled: false };
    const w = waiting;
    emit('lock', { state: 'wait', name });
    let got = null;
    try {
      got = await waitFor((l) => l.startsWith('LOCK,'), LOCK_WAIT_MS);
    } finally {
      waiting = null;
    }
    let result;
    if (got === 'LOCK,OK') result = 'ok';
    else if (got === 'LOCK,NO') result = 'refused';
    else if (w.cancelled) result = 'cancelled';
    else if (got === 'LOCK,TIMEOUT' || (device && device.gatt.connected)) result = 'timeout';
    else result = 'lost';
    emit('lock', { state: result, name });
    if (result !== 'ok') throw lockError(result);
  }

  async function connect() {
    device = await navigator.bluetooth.requestDevice({
      // Roversa firmware advertises as "Roversa [XXX]" (XXX is the robot's
      // 3-letter name); older builds still show up as "BBC micro:bit [xxxxx]".
      filters: [{ namePrefix: 'Roversa' }, { namePrefix: 'BBC micro:bit' }],
      optionalServices: [UART_SERVICE],
    });
    device.addEventListener('gattserverdisconnected', dropped);
    try {
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(UART_SERVICE);
      rx = await service.getCharacteristic(UART_RX);
      const tx = await service.getCharacteristic(UART_TX);
      tx.addEventListener('characteristicvaluechanged', (e) => onData(e.target.value));
      await tx.startNotifications();
      // A robot that is still starting up can miss the first HELLO, so ask a few times.
      let hello = null;
      for (let tries = 0; tries < 3 && !hello; tries++) {
        const reply = waitFor((l) => l.startsWith('ROVERSA,'), 1500);
        await send('HELLO');
        hello = await reply;
      }
      if (!hello) throw new Error('no reply to HELLO');
      const got = parseHello(hello, device.name || 'Roversa');
      // This app only uploads programs; a robot without that capability can't play.
      if (!got.caps.includes('prog')) throw new Error('robot has no program upload');
      if (got.lock === 'wait') {
        await waitForPlay(got.name);
        got.lock = 'ok';
      }
      info = got;
    } catch (e) {
      console.warn('Roversa robot: connect failed', e);
      // A micro:bit without the Roversa Bluetooth firmware has no UART service or never says hello.
      if (device.gatt.connected) device.gatt.disconnect();
      rx = null;
      info = null;
      throw e;
    }
    emit('change', true);
    return info;
  }

  function disconnect() {
    if (device && device.gatt.connected) device.gatt.disconnect();
  }

  // Gives up waiting for the Play press (the robot then times out by itself).
  function cancel() {
    if (!waiting) return;
    waiting.cancelled = true;
    disconnect();
  }

  // Loads a list of commands into the robot and starts it.
  async function start(cmds) {
    const letters = cmds.filter((c) => STEP_LETTERS.includes(c)).join('');
    if (!letters.length) return 0;
    if (letters.length > info.maxSteps) throw new Error('too many steps');
    const cleared = await request('CLR', (l) => l === 'OK,0' || l.startsWith('ERR'));
    if (cleared.startsWith('ERR')) throw new Error(cleared);
    for (let i = 0; i < letters.length; i += ADD_CHUNK) await send('ADD,' + letters.slice(i, i + ADD_CHUNK));
    const ok = await request('END,' + letters.length, (l) => l.startsWith('OK,') || l.startsWith('ERR'));
    if (ok.startsWith('ERR')) throw new Error(ok);
    progress = { step: -1, count: 0, pauses: 0, picks: [], bumps: [], moves: [], ended: false };
    await send('RUN');
    return letters.length;
  }

  // Resolves once the robot has started step i (counting from 0) of the run, or ended,
  // or after timeoutMs, so a robot that drops out never holds up the game.
  // Loads steps (strings such as 'F3' or 'Sgiggle,2', one per puzzle piece)
  // into a robot with the "steps" capability and starts it. With step: true
  // the robot pauses after each piece until next() (or resume()).
  // rule: the bump rule's steps (needs the "bumprule" capability).
  async function runSteps(steps, { step = false, rule = [] } = {}) {
    if (!info.caps.includes('steps')) throw new Error('robot has no steps');
    if (rule.length && !info.caps.includes('bumprule')) throw new Error('robot has no bump rule');
    if (steps.length + rule.length > info.maxSteps) throw new Error('too many steps');
    const cleared = await request('CLR', (l) => l === 'OK,0' || l.startsWith('ERR'));
    if (cleared.startsWith('ERR')) throw new Error(cleared);
    lastErr = null;
    for (const s of steps) await send('S,' + s);
    for (const s of rule) await send('BUMP,' + s);
    // A step the robot can't read gets ERR,BAD,<i> straight away, and then
    // the robot ignores END, so the ERR is the answer (it may come first).
    if (lastErr) throw new Error(lastErr);
    let ok;
    try {
      ok = await request('END,' + (steps.length + rule.length), (l) => l.startsWith('OK,') || l.startsWith('ERR'));
    } catch (e) {
      throw lastErr ? new Error(lastErr) : e;
    }
    if (ok.startsWith('ERR')) throw new Error(ok);
    progress = { step: -1, count: 0, pauses: 0, picks: [], bumps: [], moves: [], ended: false };
    await send(step ? 'RUN,STEP' : 'RUN');
    return steps.length + rule.length;
  }

  // Waits until done() or the run ends, or after timeoutMs. With bumpsSeen,
  // also stops waiting once there are more bumps than that.
  function waitUntil(done, timeoutMs, bumpsSeen) {
    const ready = () => done() || progress.ended || !connected() || (bumpsSeen != null && progress.bumps.length > bumpsSeen);
    return ready() ? Promise.resolve() : waitFor(ready, timeoutMs);
  }

  // Resolves once the robot has started the k-th piece of the run (counting
  // from 0, loops counted round by round), or ended, or after timeoutMs.
  function waitItem(k, timeoutMs = 8000, bumpsSeen) {
    return waitUntil(() => progress.count > k, timeoutMs, bumpsSeen);
  }

  // Step mode: resolves once the robot has paused after the k-th piece.
  function waitPause(k, timeoutMs = 8000, bumpsSeen) {
    return waitUntil(() => progress.pauses > k, timeoutMs, bumpsSeen);
  }

  // How move m of the run (from 0) ended: 'ok', 'bump', 'rule' (a bump that
  // starts the bump rule), or null if the run ended (or timeoutMs passed) first.
  async function waitMove(m, timeoutMs = 8000) {
    await waitUntil(() => progress.moves.length > m, timeoutMs);
    return progress.moves.length > m ? progress.moves[m] : null;
  }

  // The e-th bump of the run (from 0): resolves true once it has started rule
  // step k, false if it went BACK (or the run ended) first.
  async function waitBumpStep(e, k, timeoutMs = 8000) {
    const b = () => progress.bumps[e];
    await waitUntil(() => b() && (b().steps > k || b().back), timeoutMs);
    return !!(b() && b().steps > k);
  }
  function waitBack(e, timeoutMs = 8000) {
    return waitUntil(() => progress.bumps[e] && progress.bumps[e].back, timeoutMs);
  }

  // Resolves once the robot is done with the k-th piece (it started the
  // next one, paused after it in step mode, or ended), or after timeoutMs.
  function waitItemDone(k, timeoutMs = 8000) {
    const done = () => progress.count > k + 1 || progress.pauses > k || progress.ended || !connected();
    return done() ? Promise.resolve() : waitFor(done, timeoutMs);
  }

  // The n-th yes or no of the run (counting from 0): true (yes), false (no),
  // or null if the run ended (or timeoutMs passed) before it picked.
  async function waitPick(n, timeoutMs = 8000) {
    if (progress.picks.length <= n && !progress.ended && connected()) {
      await waitFor(() => progress.picks.length > n || progress.ended || !connected(), timeoutMs).catch(() => {});
    }
    return progress.picks.length > n ? progress.picks[n] : null;
  }

  function waitStep(i, timeoutMs = 8000) {
    if (!connected() || progress.step >= i || progress.ended) return Promise.resolve();
    return waitFor(() => progress.step >= i || progress.ended || !connected(), timeoutMs);
  }

  function waitDone(timeoutMs = 8000, bumpsSeen) {
    return waitUntil(() => false, timeoutMs, bumpsSeen);
  }

  function stop() {
    if (connected()) send('STOP').catch(() => {});
  }
  // Step mode: run the next piece, or carry on without pausing.
  function next() {
    if (connected()) send('NEXT').catch(() => {});
  }
  function resume() {
    if (connected()) send('RUN').catch(() => {});
  }

  root.RoversaRobot = {
    get supported() { return !!(root.navigator && root.navigator.bluetooth); },
    get connected() { return connected(); },
    get info() { return info; },
    // { name } while a Locked robot waits for its Play press, else null.
    get waiting() { return waiting && { name: waiting.name }; },
    connect,
    disconnect,
    cancel,
    start,
    runSteps,
    stop,
    next,
    resume,
    waitStep,
    waitItem,
    waitPause,
    waitItemDone,
    waitPick,
    waitBumpStep,
    waitMove,
    waitBack,
    get bumps() { return progress.bumps.length; },
    get ended() { return progress.ended; },
    waitDone,
    on(type, fn) { listeners[type].push(fn); },
    parseHello,
  };
})(globalThis);
