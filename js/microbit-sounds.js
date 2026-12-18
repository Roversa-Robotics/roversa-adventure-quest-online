// The micro:bit V2's built-in sounds (giggle, happy, ...), made the same way
// the robot makes them, so a SOUND piece sounds alike on the screen and on a
// real Roversa. This is a JavaScript copy of CODAL's sound synthesizer
// (codal-microbit-v2 v0.3.4: SoundExpressions.cpp, SoundEmojiSynthesizer.cpp,
// SoundSynthesizerEffects.cpp; codal-core Synthesizer.cpp tone shapes and sine
// table), MIT License, Copyright (c) 2017 Lancaster University. It renders a
// sound into samples; js/audio.js plays them.
(function (root) {
  'use strict';

  const RATE = 44100; // EMOJI_SYNTHESIZER_SAMPLE_RATE
  const WIDTH = 1024; // EMOJI_SYNTHESIZER_TONE_WIDTH

  // CODAL's built-in sounds (SoundExpressions.cpp), one 72-digit record per
  // part of the sound.
  const BUILT_IN = {
    giggle: '010230988019008440044008881023001601003300240000000000000000000000000000,110232570087411440044008880352005901003300010000000000000000010000000000,310232729021105440288908880091006300000000240700020000000000003000000000,310232729010205440288908880091006300000000240700020000000000003000000000,310232729011405440288908880091006300000000240700020000000000003000000000',
    happy: '010231992066911440044008880262002800001800020500000000000000010000000000,002322129029508440240408880000000400022400110000000000000000007500000000,000002129029509440240408880145000400022400110000000000000000007500000000',
    hello: '310230673019702440118708881023012800000000240000000000000000000000000000,300001064001602440098108880000012800000100040000000000000000000000000000,310231064029302440098108881023012800000100040000000000000000000000000000',
    mysterious: '400002390033100440240408880477000400022400110400000000000000008000000000,405512845385000440044008880000012803010500160000000000000000085000500015',
    sad: '310232226070801440162408881023012800000100240000000000000000000000000000,310231623093602440093908880000012800000100240000000000000000000000000000',
    slide: '105202325022302440240408881023012801020000110400000000000000010000000000,010232520091002440044008881023012801022400110400000000000000010000000000',
    soaring: '210234009530905440599908881023002202000400020250000000000000020000000000,402233727273014440044008880000003101024400030000000000000000000000000000',
    spring: '306590037116312440058708880807003400000000240000000000000000050000000000,010230037116313440058708881023003100000000240000000000000000050000000000',
    twinkle: '010180007672209440075608880855012800000000240000000000000000000000000000',
    yawn: '200002281133202440150008881023012801024100240400030000000000010000000000,005312520091002440044008880636012801022400110300000000000000010000000000,008220784019008440044008880681001600005500240000000000000000005000000000,004790784019008440044008880298001600000000240000000000000000005000000000,003210784019008440044008880108001600003300080000000000000000005000000000',
  };

  // Tone shapes, each one cycle of WIDTH steps with values 0..1023.
  const SINE = [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9,
    9, 10, 11, 11, 12, 13, 13, 14, 15, 16, 16, 17, 18, 19, 20, 21, 22, 22, 23, 24, 25, 26, 27, 28, 29, 30, 32, 33, 34, 35, 36, 37,
    38, 40, 41, 42, 43, 45, 46, 47, 49, 50, 51, 53, 54, 56, 57, 58, 60, 61, 63, 64, 66, 68, 69, 71, 72, 74, 76, 77, 79, 81, 82, 84,
    86, 87, 89, 91, 93, 95, 96, 98, 100, 102, 104, 106, 108, 110, 112, 114, 116, 118, 120, 122, 124, 126, 128, 130, 132, 134, 136, 138, 141, 143, 145, 147,
    149, 152, 154, 156, 158, 161, 163, 165, 167, 170, 172, 175, 177, 179, 182, 184, 187, 189, 191, 194, 196, 199, 201, 204, 206, 209, 211, 214, 216, 219, 222, 224,
    227, 229, 232, 235, 237, 240, 243, 245, 248, 251, 253, 256, 259, 262, 264, 267, 270, 273, 275, 278, 281, 284, 287, 289, 292, 295, 298, 301, 304, 307, 309, 312,
    315, 318, 321, 324, 327, 330, 333, 336, 339, 342, 345, 348, 351, 354, 357, 360, 363, 366, 369, 372, 375, 378, 381, 384, 387, 390, 393, 396, 399, 402, 405, 408,
    411, 414, 417, 420, 424, 427, 430, 433, 436, 439, 442, 445, 448, 452, 455, 458, 461, 464, 467, 470, 473, 477, 480, 483, 486, 489, 492, 495, 498, 502, 505, 508,
    511, 514, 517, 520, 524, 527, 530, 533, 536, 539, 542, 545, 549, 552, 555, 558, 561, 564, 567, 570, 574, 577, 580, 583, 586, 589, 592, 595, 598, 602, 605, 608,
    611, 614, 617, 620, 623, 626, 629, 632, 635, 638, 641, 644, 647, 650, 653, 656, 659, 662, 665, 668, 671, 674, 677, 680, 683, 686, 689, 692, 695, 698, 701, 704,
    707, 710, 713, 715, 718, 721, 724, 727, 730, 733, 735, 738, 741, 744, 747, 749, 752, 755, 758, 760, 763, 766, 769, 771, 774, 777, 779, 782, 785, 787, 790, 793,
    795, 798, 800, 803, 806, 808, 811, 813, 816, 818, 821, 823, 826, 828, 831, 833, 835, 838, 840, 843, 845, 847, 850, 852, 855, 857, 859, 861, 864, 866, 868, 870,
    873, 875, 877, 879, 881, 884, 886, 888, 890, 892, 894, 896, 898, 900, 902, 904, 906, 908, 910, 912, 914, 916, 918, 920, 922, 924, 926, 927, 929, 931, 933, 935,
    936, 938, 940, 941, 943, 945, 946, 948, 950, 951, 953, 954, 956, 958, 959, 961, 962, 964, 965, 966, 968, 969, 971, 972, 973, 975, 976, 977, 979, 980, 981, 982,
    984, 985, 986, 987, 988, 989, 990, 992, 993, 994, 995, 996, 997, 998, 999, 1000, 1000, 1001, 1002, 1003, 1004, 1005, 1006, 1006, 1007, 1008, 1009, 1009, 1010, 1011, 1011, 1012,
    1013, 1013, 1014, 1014, 1015, 1015, 1016, 1016, 1017, 1017, 1018, 1018, 1019, 1019, 1019, 1020, 1020, 1020, 1021, 1021, 1021, 1021, 1022, 1022, 1022, 1022, 1022, 1022, 1022, 1022, 1022, 1022,
    1023, 1022
  ];
  const TONES = [
    (p) => SINE[WIDTH - p < WIDTH / 2 ? WIDTH - p : p], // 0 sine
    (p) => p, // 1 sawtooth
    (p) => (p < 512 ? p * 2 : (1023 - p) * 2), // 2 triangle
    (p) => (p < 512 ? 1023 : 0), // 3 square
    (p) => Math.imul(p, 7919) & 1023, // 4 noise (CODAL's fixed pattern)
  ];

  // Note steps for the arpeggio shapes (CODAL's default, not JUST_SCALE).
  const CHROMATIC = [1.0, 1.0417, 1.125, 1.2, 1.25, 1.3333, 1.4063, 1.5, 1.6, 1.6667, 1.8, 1.875];
  const pick = (idx) => idx.map((i) => CHROMATIC[i]);
  const SCALES = {
    8: pick([0, 2, 4, 5, 7, 9, 11]), // major
    10: pick([0, 2, 3, 5, 7, 8, 10]), // minor
    12: pick([0, 3, 6, 9]), // diminished
    14: CHROMATIC,
    16: pick([0, 2, 4, 6, 8, 10]), // whole tone
  };
  const fromScale = (root, scale, k) => root * Math.pow(2, Math.floor(k / scale.length)) * scale[k % scale.length];

  // How the pitch moves (effect 0), by shape number.
  const SHAPES = {
    0: null,
    1: (s, e) => { s.frequency = s.fx.frequency + ((e.param - s.fx.frequency) / e.steps) * e.step; },
    2: (s, e) => { s.frequency = Math.sin(e.step * 3.14159 / 180) * (e.param - s.fx.frequency) + s.fx.frequency; },
    5: (s, e) => { s.frequency = s.fx.frequency + Math.sin(0.01745329 * e.step) * e.param; },
    6: (s, e) => { s.frequency = s.fx.frequency + Math.cos(0.01745329 * e.step) * e.param; },
    18: (s, e) => {
      s.frequency = s.fx.frequency + Math.log10(e.step === 0 ? 1 : e.step) * (e.param - s.fx.frequency) / 1.95;
      if (s.frequency < 0) s.frequency = 0;
    },
  };
  for (const up of [8, 10, 12, 14, 16]) {
    SHAPES[up] = (s, e) => { s.frequency = fromScale(s.fx.frequency, e.scale, e.step); };
    SHAPES[up + 1] = (s, e) => { s.frequency = fromScale(s.fx.frequency, e.scale, e.steps - e.step - 1); };
  }
  // Extra wobble (effect 2), by effect number.
  const WOBBLES = {
    1: (s, e) => { if (e.step) { if (e.step % 2 === 0) s.frequency /= e.param; else s.frequency *= e.param; } },
    2: (s, e) => { if (e.step) { if (e.step % 2 === 0) s.volume /= e.param; else s.volume *= e.param; } },
    3: (s, e) => { s.frequency = Math.sin(e.step) * (e.param - s.fx.frequency) + s.fx.frequency; },
  };
  // Volume slide (effect 1).
  const ramp = (s, e) => { s.volume = s.fx.volume + e.step * ((e.param - s.fx.volume) / e.steps); };

  // CODAL random(n) gives 0..n-1.
  const wiggle = (value, r, rnd) => Math.abs(value + Math.floor(rnd() * (r * 2 + 1)) - r);
  const clamp = (v) => Math.min(1023, Math.max(0, v)) / 1023;

  // One 72-digit record -> a sound part (SoundExpressions::parseSoundExpression).
  function parse(t, rnd) {
    if (!/^\d{72}$/.test(t)) return null;
    const d = (at, n) => +t.substr(at, n);
    const shape = d(13, 2);
    const fx = {
      tone: TONES[d(0, 1)] || TONES[0],
      frequency: wiggle(d(5, 4), d(44, 4), rnd),
      volume: 0,
      duration: wiggle(d(9, 4), d(60, 4), rnd),
      effects: [],
    };
    const endFrequency = wiggle(d(18, 4), d(48, 4), rnd);
    fx.volume = clamp(wiggle(d(1, 4), d(52, 4), rnd));
    const endVolume = clamp(wiggle(d(26, 4), d(56, 4), rnd));
    const fxParam = wiggle(d(36, 4), d(64, 4), rnd);
    const fxnSteps = wiggle(d(40, 4), d(68, 4), rnd);
    fx.effects.push({ run: SHAPES[shape] || null, steps: d(30, 4), param: endFrequency, scale: SCALES[shape & ~1] });
    fx.effects.push({ run: ramp, steps: 36, param: endVolume });
    fx.effects.push({ run: WOBBLES[d(34, 2)] || null, steps: Math.trunc((fx.duration / 10000) * fxnSteps), param: fxParam });
    return fx;
  }

  // A whole sound -> samples from -1 to 1 at RATE
  // (SoundEmojiSynthesizer::nextSoundEffect and fillOutputBuffer).
  function render(sound, rnd) {
    rnd = rnd || Math.random;
    const parts = String(BUILT_IN[sound] || sound).split(',').map((t) => parse(t, rnd));
    if (!parts.length || parts.some((p) => !p)) return null;
    const counts = parts.map((fx) => Math.floor(RATE * fx.duration / 1000));
    const out = new Float32Array(counts.reduce((a, b) => a + b, 0));
    let at = 0;
    let position = 0;
    parts.forEach((fx, n) => {
      const todo = counts[n];
      const s = { fx, frequency: fx.frequency, volume: fx.volume };
      const per = fx.effects.map((e) => { e.step = 0; e.steps = Math.max(e.steps, 1); return todo / e.steps; });
      let done = 0;
      while (done < todo) {
        const skip = (WIDTH * s.frequency) / RATE;
        const gain = (1023 * s.volume) / 1024;
        const ends = fx.effects.map((e, i) => (e.step === e.steps - 1 ? todo : Math.floor(per[i] * e.step)));
        const stop = Math.min(todo, ...ends);
        if (stop <= done && !ends.some((x) => x === done)) break; // never stuck
        while (done < stop) {
          out[at++] = (gain * (fx.tone(Math.floor(position)) - 512)) / 512;
          done++;
          position += skip;
          while (position > WIDTH) position -= WIDTH;
        }
        fx.effects.forEach((e, i) => {
          if (done === ends[i] && e.step < e.steps) {
            if (e.run) e.run(s, e);
            e.step++;
          }
        });
      }
    });
    return { samples: out.subarray(0, at), rate: RATE };
  }

  root.MicrobitSounds = { RATE, BUILT_IN, names: Object.keys(BUILT_IN), render };
  if (typeof module !== 'undefined') module.exports = root.MicrobitSounds;
})(globalThis);
