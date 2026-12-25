import { save } from './storage.ts';

/**
 * Petite boucle originale en fa majeur, jouée note à note : marimba, basse ronde, accords feutrés.
 * Une phrase par ligne, une croche par case : numéro de note MIDI, 0 = silence.
 */
const BPM = 88, EIGHTH = 60 / BPM / 2, SWING = 0.12;
const CHORDS: number[][] = [
  [53, 57, 60, 64], [50, 57, 60, 65], [55, 58, 62, 65], [48, 58, 62, 64],
  [57, 60, 64, 67], [50, 57, 60, 65], [58, 62, 65, 69], [48, 58, 60, 64],
];
const A = [
  72, 0, 76, 0, 77, 0, 0, 72, 0, 0, 69, 0, 72, 0, 0, 0,
  70, 0, 74, 0, 77, 0, 0, 74, 0, 0, 72, 0, 70, 0, 67, 0,
  69, 0, 72, 0, 76, 0, 0, 72, 0, 0, 77, 0, 74, 0, 0, 0,
  74, 0, 72, 0, 70, 0, 0, 65, 0, 0, 67, 0, 64, 0, 0, 0,
];
const B = [
  0, 0, 81, 0, 0, 79, 0, 0, 77, 0, 0, 0, 74, 0, 0, 0,
  0, 0, 79, 0, 0, 77, 0, 0, 76, 0, 0, 0, 70, 0, 0, 0,
  0, 0, 76, 0, 79, 0, 76, 0, 77, 0, 0, 74, 0, 0, 0, 0,
  0, 0, 74, 0, 77, 0, 74, 0, 72, 0, 0, 0, 0, 0, 0, 0,
];
const REST = A.map(() => 0);
const MELODY = [...A, ...A, ...B, ...A, ...REST];
const hz = (m: number): number => 440 * 2 ** ((m - 69) / 12);

function note(c: BaseAudioContext, out: AudioNode, m: number, t: number, dur: number, vol: number, attack: number, type: OscillatorType = 'sine'): void {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.value = hz(m);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.03);
}
/** Joue la croche n° i à l'instant t. */
export function playEighth(c: BaseAudioContext, out: AudioNode, i: number, t: number): void {
  const step = i % 8, chord = CHORDS[Math.floor(i / 8) % CHORDS.length];
  if (step % 2) t += EIGHTH * SWING;
  const m = MELODY[i % MELODY.length];
  if (m) { note(c, out, m, t, 0.75, 0.15, 0.006); note(c, out, m + 24, t, 0.1, 0.018, 0.003); }
  if (step === 0) note(c, out, chord[0] - 12, t, 1.0, 0.2, 0.015);
  if (step === 5) note(c, out, chord[0] - 5, t, 0.6, 0.12, 0.015);
  if (step === 2 || step === 5) chord.slice(1).forEach((n, k) => note(c, out, n, t + k * 0.012, 0.65, 0.035, 0.02, 'triangle'));
}
export const EIGHTHS = MELODY.length, EIGHTH_SECONDS = EIGHTH;

class Music {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private i = 0;
  private next = 0;
  private timer = 0;

  /** Démarre ou s'arrête selon le réglage. Le premier appel doit venir d'un geste. */
  apply(ctx: AudioContext | null = this.ctx): void {
    if (!ctx) return;
    if (!this.ctx) {
      this.ctx = ctx; this.out = ctx.createGain(); this.out.gain.value = 0;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600;
      this.out.connect(f); f.connect(ctx.destination);
    }
    const on = save.settings.music && !document.hidden;
    this.out.gain.setTargetAtTime(on ? 0.65 : 0, ctx.currentTime, on ? 0.4 : 0.08);
    if (on && !this.timer) { this.next = ctx.currentTime + 0.12; this.timer = window.setInterval(() => this.fill(), 90); }
    if (!on && this.timer) { clearInterval(this.timer); this.timer = 0; }
  }
  private fill(): void {
    const c = this.ctx!;
    if (this.next < c.currentTime) this.next = c.currentTime + 0.05;
    while (this.next < c.currentTime + 0.35) { playEighth(c, this.out, this.i, this.next); this.i = (this.i + 1) % EIGHTHS; this.next += EIGHTH; }
  }
}
export const music = new Music();
