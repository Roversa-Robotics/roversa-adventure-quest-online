// Checks js/microbit-sounds.js, the copy of the micro:bit's sound synthesizer:
// node tools/check-sounds.js
'use strict';
const M = require('../js/microbit-sounds.js');

let bad = 0;
const check = (ok, what) => { if (!ok) { bad++; console.log('FAIL', what); } };

const NAMES = ['giggle', 'happy', 'hello', 'mysterious', 'sad', 'slide', 'soaring', 'spring', 'twinkle', 'yawn'];
check(M.names.join() === NAMES.join(), 'the ten built-in names, in the robot\'s order');

// With the random part at its middle, each part lasts exactly its duration.
const mid = () => 0.5;
for (const name of NAMES) {
  const r = M.render(name, mid);
  check(r && r.rate === 44100, name + ' renders at 44100 Hz');
  if (!r) continue;
  const want = M.BUILT_IN[name].split(',').reduce((t, p) => t + Math.floor(44100 * +p.substr(9, 4) / 1000), 0);
  check(r.samples.length === want, name + ' lasts ' + want + ' samples (got ' + r.samples.length + ')');
  let peak = 0;
  for (const v of r.samples) peak = Math.max(peak, Math.abs(v));
  check(peak > 0.3 && peak <= 1, name + ' peak ' + peak.toFixed(2) + ' is within -1..1 and not silent');
}

// A plain square tone at 441 Hz repeats every 100 samples.
const tone = '3' + '1023' + '0441' + '0100' + '00' + '0'.repeat(57);
const sq = M.render(tone, mid).samples;
check(sq.length === 4410, 'a 100 ms tone has 4410 samples');
let rises = 0;
for (let i = 1; i < sq.length; i++) if (sq[i - 1] < 0 && sq[i] >= 0) rises++;
check(Math.abs(rises - 44) <= 1, '441 Hz square rises 44 times in 100 ms (got ' + rises + ')');

check(M.render('nonsense') === null, 'an unknown sound gives nothing');

if (bad) { console.log(bad + ' sound check(s) failed.'); process.exit(1); }
console.log('All sound checks passed.');
