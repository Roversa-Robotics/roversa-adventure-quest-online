#!/usr/bin/env node
// Checks js/robot.js against a pretend Roversa that speaks the Bluetooth
// protocol: reading HELLO, and connecting to a robot whose Bluetooth menu is
// Open, or Locked (Play pressed, Stop pressed, timed out, cancelled, link lost),
// and (firmware 3.3.0, "steps") sending Code Quest steps, in step mode too.
// No real robot or browser needed. Usage: node tools/check-robot.js
const path = require('path');

// Keep the output to the checks (robot.js logs every line it sends and gets).
console.debug = () => {};
console.warn = () => {};

const UART_RX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';

// A pretend robot. `mode` is its Bluetooth setting; `answer` is what happens
// at the Play prompt: 'play', 'stop', 'timeout', 'drop' or 'none'.
function fakeRobot({ mode = 'open', answer = 'play', firmware = 'new' } = {}) {
  // firmware: 'old' (3.1, no Bluetooth menu), 'new' (3.2) or 'steps' (3.3.0).
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const robot = { mode, answer, waiting: false, sent: [], got: [], steps: [], rule: [], bumpAt: -1, mv: 0, paused: false, stepMode: false, at: 0 };
  const handlers = { notify: [], disconnected: [] };
  const gatt = { connected: false };
  const say = (line) => {
    robot.sent.push(line);
    // Send in 20-byte pieces, as the real robot does.
    const bytes = enc.encode(line + '\n');
    for (let i = 0; i < bytes.length; i += 20) {
      const value = new DataView(bytes.slice(i, i + 20).buffer);
      setTimeout(() => handlers.notify.forEach((fn) => fn({ target: { value } })), 1);
    }
  };
  const drop = () => {
    if (!gatt.connected) return;
    gatt.connected = false;
    setTimeout(() => handlers.disconnected.forEach((fn) => fn()), 1);
  };
  robot.drop = drop;
  robot.next = () => {
    if (robot.at >= robot.steps.length) { say('DONE'); return; }
    const i = robot.at++;
    say('STEP,' + i);
    // A yes or no: its two sides run inside it (this one always hears).
    if (robot.steps[i][0] === 'Q') { robot.at += 2; say('PICK,' + (robot.pick || 'Y')); }
    // A bump during step bumpAt: the rule runs (a Stop in it ends the run).
    if (i === robot.bumpAt) {
      robot.mv++;
      say('BUMP');
      for (let k = 0; k < robot.rule.length; k++) {
        say('BSTEP,' + k);
        if (robot.rule[k] === 'X') { robot.at = 1e9; say('DONE'); return; }
      }
      say('BACK');
    } else if (/^[FBLR]/.test(robot.steps[i])) {
      for (let k = 0; k < Number(robot.steps[i][1] || 1); k++) say('MOVE,' + robot.mv++);
    }
    if (robot.stepMode && robot.at < robot.steps.length) setTimeout(() => { robot.paused = true; say('PAUSE,' + i); }, 5);
    else setTimeout(robot.next, 5);
  };
  const onLine = (line) => {
    robot.got.push(line);
    const cmd = line.split(',')[0];
    if (cmd === 'HELLO') {
      let hello = firmware === 'steps' ? 'ROVERSA,fw=3.3.0,proto=2,cmdmax=64,movemax=100,caps=prog+steps+moves+tune+clap+shadow+choice+bumprule' : 'ROVERSA,fw=3.2.0,proto=1,cmdmax=64,caps=prog';
      if (firmware !== 'old') hello += '+lock,name=KAT,mode=' + (robot.mode === 'locked' ? 'locked' : 'open') + ',lock=' + (robot.waiting ? 'wait' : 'ok');
      say(hello);
    } else if (cmd === 'STOP') say('STOPPED');
    else if (robot.waiting) say('ERR,LOCKED');
    else if (cmd === 'CLR') { robot.steps = []; robot.rule = []; robot.bad = false; say('OK,0'); }
    else if (cmd === 'BUMP' && firmware === 'steps') robot.rule.push(line.slice(5));
    else if (cmd === 'S' && firmware === 'steps') {
      const step = line.slice(2);
      if (robot.bad) return;
      if (!/^([FBLRE][1-9]?|O[2-9]?|N|X|W[1-9]?|S(beep|giggle|happy|hello|mysterious|sad|slide|soaring|spring|twinkle|yawn)(,[1-9])?|P[0-9A-F]{7}|T[0-7]{1,8}|[CH][0-9]{1,2}|Q[CH][1-9]|Z)$/.test(step)) { robot.bad = true; say('ERR,BAD,' + robot.steps.length); return; }
      robot.steps.push(step);
    } else if (cmd === 'END') { if (!robot.bad) say('OK,' + line.split(',')[1]); }
    else if (cmd === 'RUN' && robot.paused) { robot.stepMode = false; robot.paused = false; robot.next(); }
    else if (cmd === 'NEXT') { if (robot.paused) { robot.paused = false; robot.next(); } else say('ERR,BUSY'); }
    else if (cmd === 'RUN' && firmware === 'steps') {
      // Runs the steps one after another (no loops here), pausing after each in step mode.
      robot.stepMode = line === 'RUN,STEP';
      robot.at = 0;
      say('RUN,' + robot.steps.length);
      robot.next();
    } else if (cmd === 'RUN') { say('RUN,1'); say('STEP,0'); say('DONE'); }
  };
  gatt.connect = async () => {
    gatt.connected = true;
    robot.waiting = robot.mode === 'locked';
    if (robot.waiting) {
      // Someone at the robot answers the prompt a little later.
      setTimeout(() => {
        if (!gatt.connected) return;
        if (robot.answer === 'play') { robot.waiting = false; say('LOCK,OK'); }
        else if (robot.answer === 'stop') { say('LOCK,NO'); setTimeout(drop, 5); }
        else if (robot.answer === 'timeout') { say('LOCK,TIMEOUT'); setTimeout(drop, 5); }
        else if (robot.answer === 'drop') drop();
      }, 30);
    }
    return {
      getPrimaryService: async () => ({
        getCharacteristic: async (uuid) => uuid === UART_RX
          ? { writeValueWithResponse: async (bytes) => { dec.decode(bytes).split('\n').filter(Boolean).forEach(onLine); } }
          : { addEventListener: (t, fn) => handlers.notify.push(fn), startNotifications: async () => {} },
      }),
    };
  };
  gatt.disconnect = drop;
  robot.device = {
    name: 'Roversa [KAT]',
    gatt,
    addEventListener: (t, fn) => { if (t === 'gattserverdisconnected') handlers.disconnected.push(fn); },
  };
  return robot;
}

// robot.js keeps its state in a closure, so load a fresh copy for each case.
function loadRobotJs(robot) {
  Object.defineProperty(globalThis, 'navigator', {
    value: { bluetooth: { requestDevice: async () => robot.device } },
    configurable: true,
  });
  const file = path.join(__dirname, '..', 'js', 'robot.js');
  delete require.cache[require.resolve(file)];
  require(file);
  return globalThis.RoversaRobot;
}

let failed = false;
function check(ok, what) {
  console.log((ok ? 'ok   ' : 'FAIL ') + what);
  if (!ok) failed = true;
}

async function connectCase(opts, during) {
  const robot = fakeRobot(opts);
  const R = loadRobotJs(robot);
  const events = [];
  R.on('lock', (e) => events.push(e.state));
  let error = null;
  let info = null;
  const p = R.connect().then((i) => { info = i; }, (e) => { error = e; });
  if (during) await during(R, robot);
  await p;
  return { R, robot, events, error, info };
}

(async () => {
  const R0 = loadRobotJs(fakeRobot());
  const h = R0.parseHello('ROVERSA,fw=3.2.0,proto=1,cmdmax=64,caps=prog+lock,name=KAT,mode=locked,lock=wait', 'Roversa [KAT]');
  check(h.mode === 'locked' && h.lock === 'wait' && h.caps.includes('lock'), 'HELLO: reads mode and lock');
  const old = R0.parseHello('ROVERSA,fw=3.2.0,proto=1,cmdmax=64,caps=prog', 'x');
  check(old.mode === 'open' && old.lock === 'ok', 'HELLO: firmware without the Bluetooth menu counts as Open');

  let c = await connectCase({ mode: 'open' });
  check(!c.error && c.R.connected && c.events.length === 0, 'Open: connects straight away, no Play prompt');
  check(await c.R.start(['F']) === 1 && c.robot.got.includes('RUN'), 'Open: a program uploads and runs');

  c = await connectCase({ mode: 'open', firmware: 'old' });
  check(!c.error && c.R.connected, 'Firmware without the Bluetooth menu: connects as before');

  c = await connectCase({ mode: 'locked', answer: 'play' }, async (R) => {
    await new Promise((r) => setTimeout(r, 10));
    check(R.waiting && R.waiting.name === 'Roversa [KAT]' && !R.connected, 'Locked: waits for Play, not yet connected');
  });
  check(!c.error && c.R.connected && c.info.lock === 'ok', 'Locked + Play: connected');
  check(c.events.join() === 'wait,ok' && c.R.waiting === null, 'Locked + Play: lock events wait then ok');
  check(await c.R.start(['F', 'L']) === 2, 'Locked + Play: a program uploads and runs');

  c = await connectCase({ mode: 'locked', answer: 'stop' });
  check(c.error && c.error.code === 'refused' && !c.R.connected, 'Locked + Stop: refused, not connected');

  c = await connectCase({ mode: 'locked', answer: 'timeout' });
  check(c.error && c.error.code === 'timeout' && !c.R.connected, 'Locked + no answer: timed out');

  c = await connectCase({ mode: 'locked', answer: 'drop' });
  check(c.error && c.error.code === 'lost' && !c.R.connected, 'Locked + link lost while waiting: lost');

  c = await connectCase({ mode: 'locked', answer: 'none' }, async (R) => {
    await new Promise((r) => setTimeout(r, 10));
    R.cancel();
  });
  check(c.error && c.error.code === 'cancelled' && !c.robot.device.gatt.connected, 'Locked + Cancel in the app: cancelled and disconnected');

  const hs = R0.parseHello('ROVERSA,fw=3.3.0,proto=2,cmdmax=64,movemax=100,caps=prog+lock+steps,name=KAT,mode=open,lock=ok', 'x');
  check(hs.proto === 2 && hs.maxMoves === 100 && hs.caps.includes('steps'), 'HELLO: reads proto 2, movemax and the steps capability');

  c = await connectCase({ firmware: 'steps' });
  await c.R.runSteps(['F3', 'Sgiggle,2', 'P0AFFDC4', 'X']);
  check(c.robot.got.filter((l) => l.startsWith('S,')).join(' ') === 'S,F3 S,Sgiggle,2 S,P0AFFDC4 S,X' && c.robot.got.includes('END,4') && c.robot.got.includes('RUN'), 'Steps: one S line per piece, then END and RUN');
  await c.R.waitItem(3, 500);
  await c.R.waitDone(500);
  check(c.R.ended, 'Steps: waitItem follows the STEP lines to DONE');

  let failedRun = null;
  try { await c.R.runSteps(['F1', 'Sbark']); } catch (e) { failedRun = e; }
  check(failedRun && /ERR,BAD,1/.test(failedRun.message), 'Steps: a step the robot can\'t read fails with ERR,BAD');

  c = await connectCase({ firmware: 'steps' });
  await c.R.runSteps(['F1', 'E1', 'L1'], { step: true });
  check(c.robot.got.includes('RUN,STEP'), 'Step mode: starts with RUN,STEP');
  await c.R.waitPause(0, 500);
  check(c.robot.paused && !c.R.ended, 'Step mode: the robot pauses after the first piece');
  c.R.next();
  await c.R.waitPause(1, 500);
  check(c.robot.got.includes('NEXT') && c.robot.sent.includes('STEP,1'), 'Step mode: NEXT runs the next piece');
  c.R.resume();
  await c.R.waitDone(500);
  check(c.R.ended && c.robot.sent.includes('STEP,2'), 'Step mode: RUN while paused carries on to the end');

  c = await connectCase({ firmware: 'steps' });
  const hb = R0.parseHello(c.robot.sent.find((l) => l.startsWith('ROVERSA')), 'x');
  check(['tune', 'clap', 'shadow', 'choice'].every((k) => hb.caps.includes(k)), 'Stage B: HELLO lists tune, clap, shadow and choice');
  await c.R.runSteps(['T0247', 'C30', 'QH4', 'F1', 'Z', 'X']);
  check(c.robot.got.filter((l) => l.startsWith('S,')).join(' ') === 'S,T0247 S,C30 S,QH4 S,F1 S,Z S,X', 'Stage B: tune, clap wait and a yes or no with its two sides go up as steps');
  check(await c.R.waitPick(0, 1000) === true, 'Stage B: waitPick reads PICK,Y');
  await c.R.waitDone(1000);
  check(c.R.ended && !c.robot.sent.includes('STEP,3') && c.robot.sent.includes('STEP,5'), 'Stage B: a yes or no\'s sides get no STEP lines of their own');
  check(await c.R.waitPick(1, 200) === null, 'Stage B: waitPick gives null when the run ends without another pick');

  c = await connectCase({ firmware: 'steps' });
  c.robot.bumpAt = 0;
  await c.R.runSteps(['F2', 'E1'], { rule: ['B1', 'Sgiggle,1'] });
  check(c.robot.got.filter((l) => /^(S|BUMP),/.test(l)).join(' ') === 'S,F2 S,E1 BUMP,B1 BUMP,Sgiggle,1' && c.robot.got.includes('END,4'), 'Stage C: the bump rule goes up as BUMP lines after the steps, and END counts both');
  check(await c.R.waitBumpStep(0, 1, 1000) === true && c.R.bumps === 1, 'Stage C: waitBumpStep follows BUMP and BSTEP');
  await c.R.waitBack(0, 1000);
  await c.R.waitDone(1000);
  check(c.R.ended && c.robot.sent.indexOf('BACK') < c.robot.sent.indexOf('STEP,1'), 'Stage C: BACK, then the program carries on');
  check(await c.R.waitBumpStep(0, 2, 200) === false, 'Stage C: waitBumpStep gives false past the end of the rule');

  c = await connectCase({ firmware: 'steps' });
  await c.R.runSteps(['F2', 'E1']);
  check(await c.R.waitMove(0, 1000) === 'ok' && await c.R.waitMove(1, 1000) === 'ok', 'Moves: waitMove follows MOVE lines');
  await c.R.waitDone(1000);
  check(await c.R.waitMove(2, 200) === null, 'Moves: waitMove gives null once the run has ended');
  c = await connectCase({ firmware: 'steps' });
  c.robot.bumpAt = 0;
  await c.R.runSteps(['F2'], { rule: ['B1'] });
  check(await c.R.waitMove(0, 1000) === 'rule', 'Moves: a bump that starts the rule counts as that move');

  let noSteps = null;
  c = await connectCase({ firmware: 'new' });
  try { await c.R.runSteps(['F1']); } catch (e) { noSteps = e; }
  check(noSteps && !c.robot.got.includes('CLR'), 'Firmware 3.2: runSteps refuses before sending anything');

  if (failed) process.exit(1);
  console.log('All robot checks passed.');
})();
