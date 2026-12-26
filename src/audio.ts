import { music } from './music.ts';
import { save } from './storage.ts';

/** Tous les sons sont synthétisés : aucun fichier à charger. */
class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private nextBeep = 0;

  /** À appeler depuis un geste de l'utilisateur (règle des navigateurs). */
  wake(): void {
    if (!this.ctx) {
      try { this.ctx = new AudioContext(); } catch { return; }
      this.out = this.ctx.createGain(); this.out.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.apply();
    music.apply(this.ctx);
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
  /** Tic, puis tac, du clignotant. */
  blink(on: boolean): void { this.tone(on ? 1150 : 850, on ? 900 : 650, 0.03, 0.05, 'triangle'); }
  lock(): void { this.tone(150, 90, 0.09, 0.2, 'sine'); }
  bump(): void { this.tone(210, 55, 0.28, 0.5, 'sine'); this.tone(420, 700, 0.22, 0.12, 'triangle', 0.03); }
  kerb(): void { this.tone(120, 60, 0.14, 0.4, 'triangle'); this.tone(95, 50, 0.12, 0.3, 'triangle', 0.09); }
  step(): void { this.tone(660, 660, 0.12, 0.13); this.tone(880, 880, 0.18, 0.13, 'sine', 0.09); }
  star(i: number): void { const f = [523, 659, 784][i] ?? 784; this.tone(f, f, 0.32, 0.18, 'triangle'); this.tone(f * 2, f * 2, 0.4, 0.07, 'sine', 0.02); }
  win(): void { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.3, 0.13, 'triangle', i * 0.09)); }

  /** Radar : bips de plus en plus rapprochés, très serrés sous 20 cm. */
  radar(d: number): void {
    if (!this.ctx || !save.settings.radar || d > 0.7) return;
    const t = this.ctx.currentTime;
    if (t < this.nextBeep) return;
    this.tone(740, 740, 0.09, 0.06, 'sine');
    this.nextBeep = t + (d < 0.2 ? 0.2 : 0.22 + d * 0.7);
  }
}
export const sound = new Sound();
