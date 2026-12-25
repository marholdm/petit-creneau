import { save } from './storage.ts';

/** Tous les sons sont synthétisés : aucun fichier à charger. */
class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private hum: { o: OscillatorNode; o2: OscillatorNode; g: GainNode } | null = null;
  private nextBeep = 0;

  /** À appeler depuis un geste de l'utilisateur (règle des navigateurs). */
  wake(): void {
    if (!this.ctx) {
      try { this.ctx = new AudioContext(); } catch { return; }
      this.out = this.ctx.createGain(); this.out.connect(this.ctx.destination);
      const o = this.ctx.createOscillator(), o2 = this.ctx.createOscillator(), g = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
      o.type = 'triangle'; o2.type = 'sine'; f.type = 'lowpass'; f.frequency.value = 700; g.gain.value = 0;
      o.connect(f); o2.connect(f); f.connect(g); g.connect(this.out); o.start(); o2.start();
      this.hum = { o, o2, g };
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.apply();
  }
  apply(): void { if (this.ctx) this.out.gain.setTargetAtTime(save.settings.sound ? 0.8 : 0, this.ctx.currentTime, 0.02); }

  private tone(f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine', delay = 0): void {
    if (!this.ctx || !save.settings.sound) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.out); o.start(t); o.stop(t + dur + 0.02);
  }
  click(): void { this.tone(520, 380, 0.05, 0.1, 'triangle'); }
  lever(): void { this.tone(190, 120, 0.07, 0.25, 'triangle'); }
  lock(): void { this.tone(150, 90, 0.09, 0.2, 'sine'); }
  bump(): void { this.tone(210, 55, 0.28, 0.5, 'sine'); this.tone(420, 700, 0.22, 0.12, 'triangle', 0.03); }
  kerb(): void { this.tone(120, 60, 0.14, 0.4, 'triangle'); this.tone(95, 50, 0.12, 0.3, 'triangle', 0.09); }
  step(): void { this.tone(660, 660, 0.12, 0.13); this.tone(880, 880, 0.18, 0.13, 'sine', 0.09); }
  star(i: number): void { const f = [523, 659, 784][i] ?? 784; this.tone(f, f, 0.32, 0.18, 'triangle'); this.tone(f * 2, f * 2, 0.4, 0.07, 'sine', 0.02); }
  win(): void { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.3, 0.13, 'triangle', i * 0.09)); }

  /** Ronron électrique : plus aigu avec la vitesse. */
  engine(speed: number): void {
    if (!this.ctx || !this.hum) return;
    const t = this.ctx.currentTime, s = Math.min(1, Math.abs(speed) / 8);
    this.hum.o.frequency.setTargetAtTime(70 + s * 160, t, 0.08); this.hum.o2.frequency.setTargetAtTime(214 + s * 420, t, 0.08);
    this.hum.g.gain.setTargetAtTime(Math.abs(speed) > 0.02 ? 0.028 + s * 0.03 : 0, t, 0.09);
  }
  /** Radar : bips de plus en plus rapprochés, continus sous 20 cm. */
  radar(d: number): void {
    if (!this.ctx || !save.settings.radar || d > 1.1) return;
    const t = this.ctx.currentTime;
    if (t < this.nextBeep) return;
    this.tone(1180, 1180, 0.07, 0.07, 'square');
    this.nextBeep = t + (d < 0.2 ? 0.09 : 0.12 + d * 0.5);
  }
}
export const sound = new Sound();
