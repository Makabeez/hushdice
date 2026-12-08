/**
 * Tiny synthesized sound kit (WebAudio, no files). Subtle by design; muted state is remembered.
 */
const KEY = "hushdice:muted";
let ctx: AudioContext | null = null;
let muted = (() => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
})();

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try {
    localStorage.setItem(KEY, m ? "1" : "0");
  } catch {
    /* fine */
  }
}

function ac(): AudioContext | null {
  if (muted) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function noiseBurst(a: AudioContext, at: number, dur: number, freq: number, gain: number) {
  const len = Math.max(1, Math.floor(a.sampleRate * dur));
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  const src = a.createBufferSource();
  src.buffer = buf;
  const bp = a.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = freq;
  bp.Q.value = 3;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(bp).connect(g).connect(a.destination);
  src.start(at);
}

function tone(a: AudioContext, at: number, f: number, dur: number, gain: number, type: OscillatorType = "sine") {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(a.destination);
  o.start(at);
  o.stop(at + dur + 0.05);
}

export const sfx = {
  /** dice rattling onto felt */
  roll() {
    const a = ac();
    if (!a) return;
    const t = a.currentTime;
    for (let i = 0; i < 9; i++)
      noiseBurst(a, t + i * 0.045 + Math.random() * 0.03, 0.05, 2200 + Math.random() * 1800, 0.22);
  },
  /** a cup set down hard */
  thud() {
    const a = ac();
    if (!a) return;
    const t = a.currentTime;
    tone(a, t, 90, 0.25, 0.35, "triangle");
    noiseBurst(a, t, 0.08, 400, 0.3);
  },
  /** a soft click for a bid */
  tick() {
    const a = ac();
    if (!a) return;
    noiseBurst(a, a.currentTime, 0.03, 3200, 0.15);
  },
  /** the count lands */
  chime(good: boolean) {
    const a = ac();
    if (!a) return;
    const t = a.currentTime;
    const notes = good ? [523.25, 659.25, 783.99] : [392, 311.13, 261.63];
    notes.forEach((f, i) => tone(a, t + i * 0.09, f, 0.6, 0.12));
  },
};
