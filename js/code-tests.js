// Code Quest test panel: open Code Quest with ?test in the address
// (…/code-quest?test) to get it under the algorithm. Pick one of the robot
// tests from roversa-firmware #46's "How to test" to put its algorithm on the
// screen in one go, or type or paste your own in the robot's step codes
// (see fromText in js/code.js), then press ▶ as usual.
// Keep TESTS in step with #46's list (same numbers).
(function () {
  'use strict';

  const TESTS = [
    { n: 2, name: 'Counts and turns', text: 'F3 R1 F1', expect: 'Drives 3 squares, turns cleanly, drives 1 more, as straight as keypad F F F R F. Arrows on the lights.' },
    { n: 3, name: 'Beep', text: 'E3', expect: 'Three beeps.' },
    { n: 4, name: 'Step mode', text: 'F2 E1 L1', expect: 'Press ▶| (step): drives 2 and waits; ▶| beeps; ▶| turns. Again, pressing ▶ part way: finishes without pausing.' },
    { n: 5, name: 'Loop + pictures (heartbeat)', text: 'O3 Pheart W1 PheartSmall W1 N', expect: 'The heart beats 3 times; the smiley comes back at the end.' },
    { n: 6, name: 'Arrows, then a picture', text: 'F1 Pheart F1', expect: 'An arrow on the first move; the heart stays up on the second.' },
    { n: 7, name: 'Sounds', text: 'Sgiggle,2 Sbeep,3 Stwinkle', expect: 'Giggle twice, 3 beeps, twinkle, each to the end. Run it 5 times with keypad dings in between. At Volume 0: silent and quick.' },
    { n: 8, name: 'Stop piece', text: 'E1 X F2', expect: 'One beep, then it ends without driving.' },
    { n: 9, name: '100-move cap', text: 'O9 L9 R9 N', expect: 'After 100 turns, ? + hmm on the robot and the screen. (Long run.)' },
    { n: 10, name: 'Keypad Stop during a run', text: 'W9', expect: 'Press Stop on the keypad: stops at once with the Stop sound (no clear-and-target icon); the app stops too.' },
    { n: 11, name: 'Make a tune', text: 'T02457', expect: 'Five rising notes (C E F G A), the same as the editor\u2019s Listen. The lights don\u2019t change.' },
    { n: 12, name: 'Draw a picture', text: 'P#####/..#../..#../.###./##### F1', expect: 'The drawing (a T on a stand) is on the robot\u2019s lights while it drives.' },
    { n: 13, name: 'Wait for clap', text: 'C20 E1', expect: 'Clap animation, mic light on. Clap from ~1 m: beeps, mic light off. Talking or tapping: keeps waiting. Quiet: after 20 s, ? + hmm and "didn\u2019t hear one".' },
    { n: 14, name: 'Wait for shadow', text: 'H20 E1', expect: 'Wait a second, then hold a flat hand a few cm over the robot\u2019s LEDs, covering the top row (the only row that senses light): it beeps. Try bright and dim spots.' },
    { n: 15, name: 'Picture comes back', text: 'Pheart C20', expect: 'Clap: the heart is back after the animation.' },
    { n: 16, name: 'Keypad Stop while listening', text: 'C30', expect: 'Press Stop on the keypad during the wait: stops at once.' },
    { n: 17, name: 'If / Else (clap)', text: 'QC20 (F1) (E1)', expect: 'Clap: the If branch lights, the robot drives. No clap: after 20 s the Else branch lights and it beeps.' },
    { n: 17, name: 'If / Else (shadow)', text: 'QH20 (F1) (E1)', expect: 'Hand over the top row of LEDs: drives. Nothing: after 20 s, beeps.' },
    { n: 17, name: 'If / Else (empty If branch)', text: 'QC20 () (E1)', expect: 'Clap: nothing happens. No clap: beeps.' },
    { n: 17, name: 'If / Else (longer branches)', text: 'F1 QC20 (F1 R1 F1 Pheart) (B1 Ssad) E1', expect: 'Clap: forward, right, forward, heart, then a beep; each branch piece lights in turn and the turn lines up with the moves. No clap: back, sad, beep.' },
    { n: 17, name: 'If / Else (sensor in a branch)', text: 'QC20 (H20 E1) (E2)', expect: 'Clap, then a shadow over the top row: one beep. No clap: two beeps.' },
    { n: 17, name: 'If / Else inside a loop', text: 'O2 QC20 (F1) (L1) N', expect: 'Listens twice. Each time: clap drives forward, no clap turns left.' },
    { n: 18, name: 'Bump rule', text: 'F3 E1 | B1 Sgiggle', expect: 'One square from a wall. On the 2nd move: splat, bump animation, rule pieces light as the robot does them, then the 3rd move (may bump again) and a beep.' },
    { n: 19, name: 'Stop in the rule', text: 'F5 E1 | Shappy X', expect: 'Toward a wall. After the bump: happy, then it ends without beeping.' },
    { n: 20, name: 'Bump during the rule', text: 'F5 | F2', expect: 'The rule drives back into the wall: that move stops, the rule doesn\u2019t start over.' },
    { n: 21, name: 'Bump stop Off + a rule', text: 'F3 E1 | B1 Sgiggle', expect: 'Settings > Bump stop Off: the rule still runs. Then load 22 (no rule): drives into the wall without stopping.' },
    { n: 22, name: 'No rule (Bump stop On)', text: 'F5', expect: 'Into a wall: the program ends, as in #31.' },
    { n: 23, name: 'Step mode with If / Else', text: 'QC20 (F1 R1) () E1', expect: 'Press ▶| (step): it listens and pauses; clap, then ▶| drives, ▶| turns, ▶| beeps (one piece per step, branch pieces included).' },
  ];

  const params = new URLSearchParams(location.search || location.hash.replace(/^[^?]*/, ''));
  if (!params.has('test')) return;
  const CODE = globalThis.RoversaCode;
  const anchor = document.querySelector('#code-nope');
  if (!CODE || !CODE.loadText || !anchor) return;

  const box = document.createElement('div');
  box.className = 'code-test';
  box.innerHTML =
    '<div class="code-test-row"><select class="code-test-pick" aria-label="Test"><option value="">Pick a test\u2026</option></select></div>' +
    '<p class="code-test-expect" hidden></p>' +
    '<div class="code-test-row"><input class="code-test-text" type="text" spellcheck="false" autocomplete="off" placeholder="F3 R1 F1 | B1 Sgiggle" aria-label="Algorithm as text">' +
    '<button class="btn blue code-test-load" type="button">Load</button>' +
    '<button class="btn gray code-test-get" type="button" title="Put the algorithm on the screen into the box">Get</button></div>' +
    '<p class="code-test-err" hidden></p>';
  anchor.after(box);
  const pick = box.querySelector('.code-test-pick');
  const text = box.querySelector('.code-test-text');
  const expect = box.querySelector('.code-test-expect');
  const err = box.querySelector('.code-test-err');
  TESTS.forEach((t, i) => {
    const o = document.createElement('option');
    o.value = String(i);
    o.textContent = t.n + '. ' + t.name;
    pick.appendChild(o);
  });

  function load() {
    err.hidden = true;
    try {
      CODE.loadText(text.value);
      return true;
    } catch (e) {
      err.textContent = e.message;
      err.hidden = false;
      return false;
    }
  }
  pick.addEventListener('change', () => {
    const t = TESTS[Number(pick.value)];
    expect.hidden = !t;
    if (!t) return;
    text.value = t.text;
    expect.textContent = 'Expect: ' + t.expect;
    load();
  });
  box.querySelector('.code-test-load').addEventListener('click', () => {
    // Typed text is no longer the picked test.
    const t = TESTS[Number(pick.value)];
    if (!t || t.text !== text.value.trim()) { pick.value = ''; expect.hidden = true; }
    load();
  });
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter') box.querySelector('.code-test-load').click(); });
  box.querySelector('.code-test-get').addEventListener('click', () => { text.value = CODE.toText(); err.hidden = true; });

  globalThis.RoversaCodeTests = { TESTS };
})();
