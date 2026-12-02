// WebAudio synth, no audio files. AudioContext is created lazily and resumed on the first user gesture.

let ac = null;

function ctx() {
  if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
  if (ac.state === 'suspended') ac.resume();
  return ac;
}

for (const ev of ['pointerdown', 'keydown', 'touchstart']) {
  window.addEventListener(ev, () => ctx(), { capture: true, passive: true });
}

// One oscillator note with an attack/decay envelope.
function tone({ freq, type = 'sine', start = 0, dur = 0.3, vol = 0.3, slideTo = null }) {
  const a = ctx();
  const t = a.currentTime + start;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

// Bright two-tone "correct" chime.
export function ding() {
  tone({ freq: 1318.5, type: 'triangle', dur: 0.35, vol: 0.35 });
  tone({ freq: 1760, type: 'triangle', start: 0.12, dur: 0.6, vol: 0.35 });
  tone({ freq: 3520, type: 'sine', start: 0.12, dur: 0.4, vol: 0.06 });
}

// Low harsh buzz, like a Family-Feud strike.
export function wrong() {
  for (const f of [110, 116.5, 55]) {
    tone({ freq: f, type: 'sawtooth', dur: 0.9, vol: 0.18 });
  }
  tone({ freq: 220, type: 'square', dur: 0.9, vol: 0.06 });
}

// Rising arpeggio ending on a held chord.
export function fanfare() {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((f, i) => tone({ freq: f, type: 'square', start: i * 0.12, dur: 0.18, vol: 0.12 }));
  const end = notes.length * 0.12;
  for (const f of [523.25, 659.25, 783.99, 1046.5]) {
    tone({ freq: f, type: 'triangle', start: end, dur: 1.2, vol: 0.14 });
  }
  tone({ freq: 1568, type: 'square', start: end, dur: 1.2, vol: 0.05 });
}

// Short game-show buzzer.
export function buzz() {
  tone({ freq: 150, type: 'square', dur: 0.45, vol: 0.2 });
  tone({ freq: 300, type: 'sawtooth', dur: 0.45, vol: 0.12 });
  tone({ freq: 600, type: 'square', dur: 0.3, vol: 0.04 });
}
