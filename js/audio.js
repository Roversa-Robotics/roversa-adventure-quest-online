// Tiny 8-bit style sound effects made with the Web Audio API (no sound files).
(function (root) {
  'use strict';

  let ctx = null;
  let muted = false;
  try { muted = localStorage.getItem('roversa-muted') === '1'; } catch (e) { /* storage blocked */ }

  function ac() {
    if (!ctx) {
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // notes: [[frequency, duration in seconds], ...] played one after another.
  function play(notes, type, volume) {
    if (muted) return;
    const a = ac();
    if (!a) return;
    let t = a.currentTime + 0.01;
    for (const [freq, dur] of notes) {
      if (freq) {
        const osc = a.createOscillator();
        const gain = a.createGain();
        osc.type = type || 'square';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(volume || 0.08, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(gain).connect(a.destination);
        osc.start(t);
        osc.stop(t + dur);
      }
      t += dur;
    }
  }

  // samples: numbers from -1 to 1 at the given rate (js/microbit-sounds.js).
  // Returns a function that stops it early.
  function playSamples(samples, rate, volume) {
    const none = () => {};
    if (muted || !samples || !samples.length) return none;
    const a = ac();
    if (!a) return none;
    const buf = a.createBuffer(1, samples.length, rate);
    buf.copyToChannel(samples, 0);
    const src = a.createBufferSource();
    const gain = a.createGain();
    src.buffer = buf;
    gain.gain.value = volume || 0.2;
    src.connect(gain).connect(a.destination);
    src.start(a.currentTime + 0.01);
    return () => { try { src.stop(); } catch (e) { /* already ended */ } };
  }

  const sfx = {
    tap: () => play([[660, 0.05]]),
    drop: () => play([[520, 0.05], [780, 0.06]]),
    remove: () => play([[400, 0.05], [260, 0.07]]),
    move: () => play([[330, 0.06], [392, 0.06]], 'triangle', 0.15),
    turn: () => play([[523, 0.05], [659, 0.05]], 'triangle', 0.12),
    bump: () => play([[110, 0.12], [90, 0.16]], 'sawtooth', 0.09),
    noop: () => play([[300, 0.08]], 'triangle', 0.1),
    goal: () => play([[784, 0.08], [988, 0.08], [1319, 0.16]]),
    off: () => play([[600, 0.07], [450, 0.07], [300, 0.07], [200, 0.15]]),
    dice: () => play([[200 + Math.random() * 400, 0.03]], 'square', 0.05),
    win: () => play([[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.12], [784, 0.1], [1047, 0.35]]),
  };

  root.RoversaAudio = {
    sfx,
    play, // Code Quest's sounds and tunes (js/code.js)
    playSamples, // the micro:bit's built-in sounds (js/microbit-sounds.js)
    isMuted: () => muted,
    setMuted(m) {
      muted = m;
      try { localStorage.setItem('roversa-muted', m ? '1' : '0'); } catch (e) { /* storage blocked */ }
    },
  };
})(globalThis);
