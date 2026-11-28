/**
 * Generated music bed for Chart by Chart videos: a soft pad, a plucked
 * arpeggio and a bass line, seeded so the same settings give the same track.
 * Optional transition whooshes land on each scene cut.
 *
 *   musicWav({ duration, mood: 'curious', seed: 11, cuts: [5.5, 11.8], whoosh: true }) → Buffer (WAV)
 *
 * Moods change tempo and chords: focus, calm, upbeat, curious.
 */
const RATE = 44100;

const MOODS = {
  focus: { bpm: 84, chords: [['A2', 'E3', 'A3', 'C4', 'E4'], ['F2', 'C3', 'F3', 'A3', 'C4'], ['C3', 'G3', 'C4', 'E4', 'G4'], ['G2', 'D3', 'G3', 'B3', 'D4']] },
  calm: { bpm: 72, chords: [['C3', 'G3', 'C4', 'E4', 'G4'], ['A2', 'E3', 'A3', 'C4', 'E4'], ['F2', 'C3', 'F3', 'A3', 'C4'], ['G2', 'D3', 'G3', 'B3', 'D4']] },
  upbeat: { bpm: 112, chords: [['C3', 'G3', 'C4', 'E4', 'G4'], ['G2', 'D3', 'G3', 'B3', 'D4'], ['A2', 'E3', 'A3', 'C4', 'E4'], ['F2', 'C3', 'F3', 'A3', 'C4']] },
  curious: { bpm: 92, chords: [['D3', 'A3', 'D4', 'F4', 'A4'], ['A#2', 'F3', 'A#3', 'D4', 'F4'], ['F2', 'C3', 'F3', 'A3', 'C4'], ['C3', 'G3', 'C4', 'E4', 'G4']] },
};

const NOTE = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const freq = (name) => {
  const [, n, o] = name.match(/^([A-G]#?)(\d)$/);
  return 440 * 2 ** ((NOTE[n] + (Number(o) + 1) * 12 - 69) / 12);
};

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function musicWav({ duration, mood = 'curious', seed = 1, cuts = [], whoosh = true }) {
  const m = MOODS[mood] ?? MOODS.curious;
  const rand = rng(seed);
  const n = Math.ceil(duration * RATE);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const beat = 60 / m.bpm;
  const bar = beat * 4;
  const chordLen = bar * 2;
  // Seeded rotation of the progression and an arpeggio pattern (indexes into the chord's upper tones).
  const shift = Math.floor(rand() * m.chords.length);
  const chords = m.chords.map((_, i) => m.chords[(i + shift) % m.chords.length]);
  const pattern = Array.from({ length: 8 }, () => 1 + Math.floor(rand() * 4));

  const add = (start, len, fn, gainL, gainR) => {
    const s0 = Math.max(0, Math.floor(start * RATE));
    const s1 = Math.min(n, Math.floor((start + len) * RATE));
    for (let s = s0; s < s1; s++) {
      const v = fn((s - s0) / RATE);
      L[s] += v * gainL;
      R[s] += v * gainR;
    }
  };

  // Pad: each chord fades in and overlaps the next.
  for (let t = 0, k = 0; t < duration; t += chordLen, k++) {
    const chord = chords[k % chords.length];
    const len = chordLen + 1.5;
    chord.slice(1).forEach((note, v) => {
      const f = freq(note);
      const det = 1 + (v % 2 ? 0.0025 : -0.0025);
      add(t, len, (x) => {
        const env = Math.min(1, x / 1.2) * Math.min(1, (len - x) / 1.5);
        return env * (Math.sin(2 * Math.PI * f * x) + 0.35 * Math.sin(2 * Math.PI * f * det * 2 * x) + 0.12 * Math.sin(2 * Math.PI * f * 3 * x));
      }, 0.022 * (v % 2 ? 0.8 : 1.2), 0.022 * (v % 2 ? 1.2 : 0.8));
    });
    // Bass on beats 1 and 3.
    const root = freq(chord[0]);
    for (let b = 0; b < 8; b += 2) {
      add(t + b * beat, beat * 1.8, (x) => Math.exp(-x * 2.6) * Math.min(1, x / 0.01) * (Math.sin(2 * Math.PI * root * x) + 0.25 * Math.sin(2 * Math.PI * root * 2 * x)), 0.09, 0.09);
    }
    // Plucked arpeggio in eighth notes, starting after the intro bar.
    if (t >= bar) {
      for (let e = 0; e < 16; e++) {
        if (rand() < 0.18) continue; // leave a few gaps so it breathes
        const note = chord[pattern[e % 8]];
        const f = freq(note) * (e % 8 === 7 ? 2 : 1);
        const pan = e % 2 ? 0.65 : 1.35;
        add(t + e * (beat / 2), beat * 1.6, (x) => Math.exp(-x * 5) * Math.min(1, x / 0.004) * (Math.sin(2 * Math.PI * f * x) + 0.3 * Math.sin(2 * Math.PI * f * 2 * x) * Math.exp(-x * 9)), 0.045 * pan, 0.045 * (2 - pan));
      }
    }
  }

  // Whoosh: filtered noise that swells into each cut.
  if (whoosh) {
    const noise = rng(seed + 99);
    for (const cut of cuts) {
      const len = 0.6;
      const start = cut - 0.4;
      let lp = 0;
      add(start, len, (x) => {
        const p = x / len;
        const env = Math.sin(Math.PI * p) ** 2;
        const a = 0.02 + 0.25 * Math.sin(Math.PI * p); // cutoff sweeps up then down
        lp += a * ((noise() * 2 - 1) - lp);
        return env * lp;
      }, 0.32, 0.32);
    }
  }

  // Fades and normalize to -3 dBFS.
  let peak = 0;
  for (let s = 0; s < n; s++) {
    const t = s / RATE;
    const f = Math.min(1, t / 1.5) * Math.min(1, (duration - t) / 2.5);
    L[s] *= f;
    R[s] *= f;
    peak = Math.max(peak, Math.abs(L[s]), Math.abs(R[s]));
  }
  const g = peak ? 0.708 / peak : 1;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 4, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 4, 40);
  for (let s = 0; s < n; s++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[s] * g)) * 32767), 44 + s * 4);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[s] * g)) * 32767), 46 + s * 4);
  }
  return buf;
}
