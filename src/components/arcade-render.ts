/**
 * Canvas scenes for the Arcade games. Each draw function paints one frame of
 * an engine's state; `Fx` keeps short-lived bursts, shockwave rings, laser/zap
 * beams, screen-edge flashes, and floating text from the engine's events.
 * No React involvement: called from the page's animation loop.
 */
import type { ArcadeEvent, ChordSiege, EchoFlyer, FretHopper, ScaleGuardians, ScaleSprint, SkipShot } from '@gma/learning';
import { STRING_COLORS } from '@/components/highway';

const FONT = 'Poppins, system-ui, sans-serif';
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const noteName = (midi: number, flats = false) => {
  const n = ['C', flats ? 'Db' : 'C#', 'D', flats ? 'Eb' : 'D#', 'E', 'F', flats ? 'Gb' : 'F#', 'G', flats ? 'Ab' : 'G#', 'A', flats ? 'Bb' : 'A#', 'B'][((midi % 12) + 12) % 12];
  return `${n}${Math.floor(midi / 12) - 1}`;
};
export const stringName = (open: number, i: number, strings: number[]) => {
  const n = NAMES[((open % 12) + 12) % 12];
  return strings.slice(0, i).some((m) => m % 12 === open % 12) ? n.toLowerCase() : n;
};

interface Particle { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; size: number; color: string }
interface Ring { x: number; y: number; life: number; maxLife: number; color: string }
interface Beam { x1: number; y1: number; x2: number; y2: number; life: number; maxLife: number; color: string }
interface Floater { x: number; y: number; text: string; life: number; maxLife: number; color: string; big?: boolean }

/** Bursts, shockwaves, zap beams, and floating labels driven by engine events (0..1 game space). */
export class Fx {
  particles: Particle[] = [];
  rings: Ring[] = [];
  beams: Beam[] = [];
  floaters: Floater[] = [];
  shake = 0;
  flash = 0;
  flashColor = '#ff5c7a';

  add(e: ArcadeEvent, fallback: { x: number; y: number }, beamOrigin?: { x: number; y: number; color?: string }) {
    const x = e.x ?? fallback.x, y = e.y ?? fallback.y;
    if (e.kind === 'hit') {
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
        const v = 0.14 + Math.random() * 0.28;
        this.particles.push({
          x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
          life: 0.65, maxLife: 0.65, size: 2 + Math.random() * 2.5,
          color: i % 3 === 0 ? '#ffd166' : i % 3 === 1 ? '#8f7bff' : '#7ce8ad',
        });
      }
      this.rings.push({ x, y, life: 0.42, maxLife: 0.42, color: '#ffd166' });
      if (beamOrigin) {
        this.beams.push({ x1: beamOrigin.x, y1: beamOrigin.y, x2: x, y2: y, life: 0.22, maxLife: 0.22, color: beamOrigin.color ?? '#7ce8ad' });
      }
      if (e.text) this.floaters.push({ x, y: y - 0.05, text: e.text, life: 0.85, maxLife: 0.85, color: '#ffd166' });
    } else if (e.kind === 'miss') {
      this.shake = 0.28;
      this.flash = 0.35;
      this.flashColor = '#ff4d6d';
      this.rings.push({ x, y, life: 0.45, maxLife: 0.45, color: '#ff5c7a' });
      this.floaters.push({ x, y: Math.max(0.15, y - 0.05), text: e.text ?? 'MISS', life: 0.95, maxLife: 0.95, color: '#ff6b6b' });
    } else if (e.kind === 'wrong' && e.text) {
      this.floaters.push({ x: 0.5, y: 0.22, text: e.text, life: 0.85, maxLife: 0.85, color: '#ffb547' });
    } else if (e.kind === 'level' && e.text) {
      this.flash = 0.45;
      this.flashColor = '#7ce8ad';
      this.floaters.push({ x: 0.5, y: 0.34, text: e.text, life: 1.5, maxLife: 1.5, color: '#7ce8ad', big: true });
    }
  }

  draw(g: CanvasRenderingContext2D, W: number, H: number, dt: number, fever = false) {
    this.shake = Math.max(0, this.shake - dt);
    this.flash = Math.max(0, this.flash - dt);

    // Fever edge aura
    if (fever) {
      const aura = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.65);
      aura.addColorStop(0, 'transparent');
      aura.addColorStop(1, 'rgba(143,123,255,0.22)');
      g.fillStyle = aura;
      g.fillRect(0, 0, W, H);
    }

    // Screen-edge flash on miss / level-up
    if (this.flash > 0) {
      const alpha = Math.min(0.32, this.flash * 0.75);
      const vig = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.65);
      vig.addColorStop(0, 'transparent');
      vig.addColorStop(1, this.flashColor);
      g.globalAlpha = alpha;
      g.fillStyle = vig;
      g.fillRect(0, 0, W, H);
      g.globalAlpha = 1;
    }

    // Zap / laser beams
    for (const b of this.beams) b.life -= dt;
    this.beams = this.beams.filter((b) => b.life > 0);
    for (const b of this.beams) {
      const a = b.life / b.maxLife;
      g.save();
      g.globalAlpha = a;
      g.strokeStyle = b.color;
      g.lineWidth = 6 * a;
      g.shadowColor = b.color;
      g.shadowBlur = 14;
      g.beginPath();
      g.moveTo(b.x1 * W, b.y1 * H);
      // Slight jagged midpoint for electric zap look
      const mx = ((b.x1 + b.x2) / 2 + (Math.random() - 0.5) * 0.025) * W;
      const my = ((b.y1 + b.y2) / 2 + (Math.random() - 0.5) * 0.025) * H;
      g.lineTo(mx, my);
      g.lineTo(b.x2 * W, b.y2 * H);
      g.stroke();
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2 * a;
      g.stroke();
      g.restore();
    }

    // Expanding shockwave rings
    for (const r of this.rings) r.life -= dt;
    this.rings = this.rings.filter((r) => r.life > 0);
    for (const r of this.rings) {
      const p = 1 - r.life / r.maxLife;
      g.globalAlpha = (1 - p) * 0.8;
      g.strokeStyle = r.color;
      g.lineWidth = Math.max(1, (1 - p) * 4);
      g.beginPath();
      g.arc(r.x * W, r.y * H, H * (0.03 + p * 0.12), 0, Math.PI * 2);
      g.stroke();
    }

    // Particles
    for (const p of this.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.35 * dt; p.life -= dt; }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const p of this.particles) {
      g.globalAlpha = Math.max(0, p.life / p.maxLife);
      g.fillStyle = p.color;
      g.beginPath(); g.arc(p.x * W, p.y * H, p.size, 0, Math.PI * 2); g.fill();
    }

    // Floating labels with crisp outline
    for (const f of this.floaters) { f.y -= dt * (f.big ? 0.035 : 0.07); f.life -= dt; }
    this.floaters = this.floaters.filter((f) => f.life > 0);
    g.textAlign = 'center';
    for (const f of this.floaters) {
      const a = Math.min(1, (f.life / f.maxLife) * 2.4);
      g.globalAlpha = a;
      g.font = `800 ${Math.round(H * (f.big ? 0.075 : 0.044))}px ${FONT}`;
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(8,6,20,0.85)';
      g.strokeText(f.text, f.x * W, f.y * H);
      g.fillStyle = f.color;
      g.fillText(f.text, f.x * W, f.y * H);
    }
    g.globalAlpha = 1;
  }

  /** Screen-shake offset for this frame. */
  offset(H: number) {
    return this.shake > 0 ? (Math.random() - 0.5) * H * 0.022 * (this.shake / 0.28) : 0;
  }
}

function sky(g: CanvasRenderingContext2D, W: number, H: number, top: string, bottom: string) {
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, top);
  bg.addColorStop(1, bottom);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color = '#fff', weight = 700) {
  g.font = `${weight} ${Math.round(size)}px ${FONT}`;
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, x, y);
  g.textBaseline = 'alphabetic';
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}

// ── Fret Hopper (Ducks Redux inspired) ───────────────────────────────────

export function drawFretHopper(g: CanvasRenderingContext2D, W: number, H: number, e: FretHopper, tuning: number[], t: number, flats = false) {
  sky(g, W, H, '#0b0e26', '#1a143a');
  // Subtle parallax starfield
  for (let i = 0; i < 48; i++) {
    const x = ((i * 137.5 + t * 8 * (1 + (i % 3))) % W + W) % W, y = ((i * 71) % (H * 0.92));
    g.fillStyle = `rgba(255,255,255,${0.12 + (i % 4) * 0.07})`;
    g.fillRect(W - x, y, 2, 2);
  }
  const n = tuning.length;
  const left = W * 0.1;

  // Fretboard lane bands
  for (let s = 0; s < n; s++) {
    const y0 = ((n - 1 - s) / n) * H;
    const h = H / n;
    if (s % 2 === 0) {
      g.fillStyle = 'rgba(255,255,255,0.02)';
      g.fillRect(left, y0, W - left, h);
    }
  }

  // Danger zone glow near catch line
  const danger = g.createLinearGradient(left, 0, left + W * 0.14, 0);
  danger.addColorStop(0, 'rgba(255,92,122,0.16)');
  danger.addColorStop(1, 'transparent');
  g.fillStyle = danger;
  g.fillRect(left, 0, W * 0.14, H);

  // Strings, low string at the bottom (as you look down at the guitar).
  for (let s = 0; s < n; s++) {
    const y = ((n - 1 - s + 0.5) / n) * H;
    const active = e.strings.includes(s);
    g.strokeStyle = STRING_COLORS[s % STRING_COLORS.length];
    g.globalAlpha = active ? 0.85 : 0.16;
    g.lineWidth = s < n / 2 ? 3.2 : 2;
    g.beginPath(); g.moveTo(left, y); g.lineTo(W, y); g.stroke();
    g.globalAlpha = 1;
    // String badge
    g.fillStyle = active ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.02)';
    roundRect(g, left * 0.18, y - H * 0.04, left * 0.56, H * 0.08, 8);
    g.fill();
    label(g, stringName(tuning[s], s, tuning), left * 0.46, y, H * 0.042, active ? '#efedfb' : '#5f5696', 700);
  }

  // Catch line
  g.strokeStyle = 'rgba(255,107,107,0.75)';
  g.lineWidth = 2.5;
  g.setLineDash([7, 6]);
  g.beginPath(); g.moveTo(left, 0); g.lineTo(left, H); g.stroke();
  g.setLineDash([]);

  for (const tg of e.targets) {
    const x = left + tg.x * (W - left) * 0.95;
    const bob = Math.sin(t * 5 + tg.id) * H * 0.008;
    const y = tg.y * H + bob;
    const r = H * 0.056;
    const col = STRING_COLORS[tg.string % STRING_COLORS.length];

    const glow = g.createRadialGradient(x, y, r * 0.2, x, y, r * 2.1);
    glow.addColorStop(0, col + 'bb');
    glow.addColorStop(1, 'transparent');
    g.fillStyle = glow;
    g.beginPath(); g.arc(x, y, r * 2.1, 0, Math.PI * 2); g.fill();

    g.fillStyle = col;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 2.5; g.stroke();

    label(g, String(tg.fret), x, y + 1, r * 1.08, '#fff', 800);
    label(g, noteName(tg.midi, flats), x, y + r * 1.55, H * 0.029, 'rgba(255,255,255,0.82)', 600);

    if (tg.x < 0.25) {
      g.strokeStyle = `rgba(255,107,107,${0.5 + 0.5 * Math.sin(t * 14)})`;
      g.lineWidth = 3.5;
      g.beginPath(); g.arc(x, y, r + 6, 0, Math.PI * 2); g.stroke();
    }
  }
}

// ── Skip Shot (String Skip Saloon inspired) ──────────────────────────────

export function drawSkipShot(g: CanvasRenderingContext2D, W: number, H: number, e: SkipShot, tuning: number[], t: number) {
  sky(g, W, H, '#2e1910', '#120a07');
  // Warm saloon spotlight
  const spot = g.createRadialGradient(W * 0.35, H * 0.45, H * 0.05, W * 0.35, H * 0.45, W * 0.55);
  spot.addColorStop(0, 'rgba(255,190,100,0.09)');
  spot.addColorStop(1, 'transparent');
  g.fillStyle = spot;
  g.fillRect(0, 0, W, H);

  const n = tuning.length;
  const top = H * 0.13, bottom = H * 0.87;
  const rowY = (s: number) => top + ((n - 1 - s) / Math.max(1, n - 1)) * (bottom - top);

  // Wooden shelves (one per string)
  for (let s = 0; s < n; s++) {
    const y = rowY(s);
    g.fillStyle = '#4e301b';
    roundRect(g, W * 0.12, y + H * 0.032, W * 0.8, H * 0.015, 4);
    g.fill();
    g.strokeStyle = STRING_COLORS[s % STRING_COLORS.length] + 'aa';
    g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(W * 0.12, y + H * 0.03); g.lineTo(W * 0.92, y + H * 0.03); g.stroke();
    label(g, stringName(tuning[s], s, tuning), W * 0.068, y, H * 0.044, '#f3dcc0', 700);
  }

  const cur = e.current;
  const upcoming = e.queue.filter((q) => !q.done).slice(0, 5);
  upcoming.forEach((q, i) => {
    const x = W * (0.3 + i * 0.14), y = rowY(q.string);
    const isCur = q === cur;
    const w = H * (isCur ? 0.072 : 0.05), h = H * (isCur ? 0.132 : 0.092);
    const col = STRING_COLORS[q.string % STRING_COLORS.length];

    if (isCur) {
      const glow = g.createRadialGradient(x, y - h * 0.35, w * 0.1, x, y - h * 0.35, h * 1.1);
      glow.addColorStop(0, 'rgba(255,209,102,0.3)');
      glow.addColorStop(1, 'transparent');
      g.fillStyle = glow;
      g.beginPath(); g.arc(x, y - h * 0.35, h * 1.1, 0, Math.PI * 2); g.fill();
    }

    // Bottle body & neck
    g.fillStyle = isCur ? '#7ce8ad' : col + '55';
    roundRect(g, x - w / 2, y + H * 0.03 - h, w, h, w * 0.3); g.fill();
    g.fillRect(x - w * 0.16, y + H * 0.03 - h - h * 0.35, w * 0.32, h * 0.4);
    g.strokeStyle = isCur ? '#ffffff' : 'rgba(255,255,255,0.25)';
    g.lineWidth = isCur ? 2 : 1;
    roundRect(g, x - w / 2, y + H * 0.03 - h, w, h, w * 0.3); g.stroke();

    label(g, String(q.fret), x, y + H * 0.03 - h * 0.45, h * 0.46, isCur ? '#0e2218' : '#f3f7f4', 800);
    if (isCur) {
      const k = Math.max(0, Math.min(1, (q.due - t) / e.beat));
      g.strokeStyle = k < 0.2 ? '#7ce8ad' : '#ffd166';
      g.lineWidth = 3.5;
      g.beginPath(); g.arc(x, y - h * 0.3, h * (0.65 + k * 1.25), 0, Math.PI * 2); g.stroke();
    }
  });

  if (cur) {
    const i = upcoming.indexOf(cur);
    const x = W * (0.3 + i * 0.14), y = rowY(cur.string) - H * 0.03;
    g.strokeStyle = 'rgba(255,255,255,0.75)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x - H * 0.095, y); g.lineTo(x + H * 0.095, y);
    g.moveTo(x, y - H * 0.095); g.lineTo(x, y + H * 0.095);
    g.stroke();
  }
  label(g, `${Math.round(e.bpm)} BPM`, W * 0.91, H * 0.06, H * 0.034, '#ffd166', 700);
}

// ── Scale Sprint (Scale Racer 80s synthwave) ─────────────────────────────

export function drawScaleSprint(g: CanvasRenderingContext2D, W: number, H: number, e: ScaleSprint, t: number, flats: boolean) {
  sky(g, W, H, '#ff6b57', '#261148');
  const horizon = H * 0.42;

  // Segmented synthwave sun
  const sunR = H * 0.22;
  const sun = g.createLinearGradient(0, horizon - sunR, 0, horizon);
  sun.addColorStop(0, '#ffe066');
  sun.addColorStop(0.55, '#ff7a59');
  sun.addColorStop(1, '#ff3d8b');
  g.fillStyle = sun;
  g.beginPath(); g.arc(W / 2, horizon, sunR, Math.PI, 0); g.fill();
  g.fillStyle = '#261148';
  for (let i = 1; i <= 5; i++) {
    const sy = horizon - sunR * (i * 0.14);
    g.fillRect(W / 2 - sunR, sy, sunR * 2, H * (0.004 + (5 - i) * 0.002));
  }

  // Ground
  g.fillStyle = '#160b2e';
  g.fillRect(0, horizon, W, H - horizon);

  // Perspective neon grid
  g.strokeStyle = 'rgba(255,79,139,0.32)';
  g.lineWidth = 1;
  for (let i = 1; i < 11; i++) {
    const z = ((i / 11) + (e.distance * 0.018) % (1 / 11)) % 1;
    const y = horizon + z * z * (H - horizon);
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
  }

  // Road
  g.fillStyle = '#241b44';
  g.beginPath(); g.moveTo(W * 0.47, horizon); g.lineTo(W * 0.53, horizon); g.lineTo(W * 0.96, H); g.lineTo(W * 0.04, H); g.closePath(); g.fill();
  g.strokeStyle = '#ff4f8b';
  g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(W * 0.47, horizon); g.lineTo(W * 0.04, H); g.moveTo(W * 0.53, horizon); g.lineTo(W * 0.96, H); g.stroke();

  for (let i = 0; i < 14; i++) {
    const z = ((i / 14) + (e.distance * 0.02) % (1 / 14)) % 1;
    const y = horizon + Math.pow(z, 2) * (H - horizon);
    const hw = W * (0.004 + z * 0.012);
    g.fillStyle = '#ffd166';
    g.fillRect(W / 2 - hw, y, hw * 2, Math.max(2, z * H * 0.04));
  }

  // Chaser police lights
  const closeness = Math.max(0, Math.min(1, 1 - e.gap / 60));
  const cy = H * 0.98, cx = W / 2;
  const blink = Math.sin(t * 16) > 0;
  g.globalAlpha = 0.3 + closeness * 0.7;
  g.fillStyle = blink ? '#ff3b5c' : '#3b8bff';
  g.beginPath(); g.arc(cx - W * 0.07, cy, H * (0.025 + closeness * 0.055), 0, Math.PI * 2); g.fill();
  g.fillStyle = blink ? '#3b8bff' : '#ff3b5c';
  g.beginPath(); g.arc(cx + W * 0.07, cy, H * (0.025 + closeness * 0.055), 0, Math.PI * 2); g.fill();
  g.globalAlpha = 1;

  // Player car + turbo flames
  const carW = W * 0.16, carH = H * 0.1, carY = H * 0.74;
  const wobble = Math.sin(t * 22) * Math.min(2.5, e.speed / 18);
  if (e.speed > 25) {
    const flameH = H * (0.03 + Math.min(0.06, (e.speed - 25) / 800)) * (0.85 + Math.random() * 0.3);
    g.fillStyle = '#5cc8ff';
    g.beginPath();
    g.moveTo(cx - carW * 0.26 + wobble, carY + carH);
    g.lineTo(cx - carW * 0.16 + wobble, carY + carH + flameH);
    g.lineTo(cx - carW * 0.06 + wobble, carY + carH);
    g.moveTo(cx + carW * 0.06 + wobble, carY + carH);
    g.lineTo(cx + carW * 0.16 + wobble, carY + carH + flameH);
    g.lineTo(cx + carW * 0.26 + wobble, carY + carH);
    g.fill();
  }
  g.fillStyle = '#8f7bff';
  roundRect(g, cx - carW / 2 + wobble, carY, carW, carH, carH * 0.25); g.fill();
  g.fillStyle = '#c4b6ff';
  roundRect(g, cx - carW * 0.3 + wobble, carY - carH * 0.45, carW * 0.6, carH * 0.55, carH * 0.2); g.fill();
  g.fillStyle = '#ff4f8b';
  g.fillRect(cx - carW * 0.45 + wobble, carY + carH * 0.55, carW * 0.16, carH * 0.2);
  g.fillRect(cx + carW * 0.29 + wobble, carY + carH * 0.55, carW * 0.16, carH * 0.2);

  // Upcoming notes strip
  const run = e.o.run;
  const show = 8;
  for (let k = 0; k < show; k++) {
    const m = run[(e.index + k) % run.length];
    const x = W * 0.5 + k * W * 0.085 - W * 0.30;
    const w = W * 0.075, h = H * 0.082;
    g.fillStyle = k === 0 ? '#ffd166' : 'rgba(18,12,40,0.65)';
    roundRect(g, x - w / 2, H * 0.045, w, h, 10); g.fill();
    g.strokeStyle = k === 0 ? '#ffffff' : 'rgba(255,255,255,0.18)';
    g.lineWidth = k === 0 ? 2.5 : 1;
    g.stroke();
    label(g, noteName(m, flats), x, H * 0.045 + h / 2, h * 0.42, k === 0 ? '#261148' : '#fff', 800);
  }

  // Speed and lead meters
  label(g, `${Math.round(e.speed * 3)} km/h`, W * 0.88, H * 0.2, H * 0.05, '#fff', 800);
  g.fillStyle = 'rgba(255,255,255,0.15)';
  roundRect(g, W * 0.8, H * 0.26, W * 0.16, H * 0.022, 4); g.fill();
  g.fillStyle = closeness > 0.7 ? '#ff3b5c' : '#7ce8ad';
  roundRect(g, W * 0.8, H * 0.26, W * 0.16 * (1 - closeness), H * 0.022, 4); g.fill();
  label(g, 'LEAD', W * 0.88, H * 0.315, H * 0.026, 'rgba(255,255,255,0.72)', 700);
}

// ── Scale Guardians (Scale Warriors inspired) ────────────────────────────

const INVADER_COLORS = ['#ff6b6b', '#ffb547', '#7ce8ad', '#5cc8ff', '#c4b6ff', '#ff8fd1', '#f2c230'];

export function drawScaleGuardians(g: CanvasRenderingContext2D, W: number, H: number, e: ScaleGuardians, t: number) {
  sky(g, W, H, '#040614', '#130f38');
  for (let i = 0; i < 65; i++) {
    const y = ((i * 97 + t * 34 * (1 + (i % 3))) % H);
    g.fillStyle = `rgba(255,255,255,${0.1 + (i % 5) * 0.06})`;
    g.fillRect((i * 151) % W, y, 2, 2);
  }
  const laneW = W / e.lanes;
  for (let l = 1; l < e.lanes; l++) {
    g.strokeStyle = 'rgba(143,123,255,0.12)';
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(l * laneW, 0); g.lineTo(l * laneW, H * 0.86); g.stroke();
  }

  for (const v of e.invaders) {
    const x = (v.lane + 0.5) * laneW, y = H * 0.08 + v.y * H * 0.76;
    const color = INVADER_COLORS[v.degrees[v.progress] % INVADER_COLORS.length];
    const s = H * 0.068;

    // Glow
    const glow = g.createRadialGradient(x, y, s * 0.1, x, y, s * 1.5);
    glow.addColorStop(0, color + '55');
    glow.addColorStop(1, 'transparent');
    g.fillStyle = glow;
    g.beginPath(); g.arc(x, y, s * 1.5, 0, Math.PI * 2); g.fill();

    // Ship body
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x - s, y);
    g.lineTo(x - s * 0.5, y - s * 0.6);
    g.lineTo(x + s * 0.5, y - s * 0.6);
    g.lineTo(x + s, y);
    g.lineTo(x + s * 0.6, y + s * 0.5);
    g.lineTo(x - s * 0.6, y + s * 0.5);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.lineWidth = 1.5;
    g.stroke();

    const legs = Math.sin(t * 8 + v.id) * s * 0.15;
    g.fillRect(x - s * 0.8, y + s * 0.5, s * 0.2, s * 0.3 + legs);
    g.fillRect(x + s * 0.6, y + s * 0.5, s * 0.2, s * 0.3 - legs);

    const parts = v.label.split('-');
    label(g, parts[v.progress] ?? '', x, y - s * 0.04, s * 0.76, '#0b0c0e', 800);
    if (parts.length > 1) {
      parts.forEach((_, i) => {
        g.fillStyle = i < v.progress ? '#7ce8ad' : i === v.progress ? '#fff' : 'rgba(255,255,255,0.35)';
        g.beginPath(); g.arc(x - (parts.length - 1) * s * 0.18 + i * s * 0.36, y - s * 0.85, s * 0.11, 0, Math.PI * 2); g.fill();
      });
      label(g, v.label, x, y + s * 1.15, s * 0.42, 'rgba(255,255,255,0.8)', 600);
    }
  }

  // Shield & degree legend bar
  g.fillStyle = 'rgba(10,14,34,0.85)';
  g.fillRect(0, H * 0.87, W, H * 0.13);
  g.fillStyle = e.shield > 40 ? '#5cc8ff' : '#ff6b6b';
  g.fillRect(0, H * 0.87, W * (e.shield / 100), H * 0.012);
  label(g, `SHIELD ${Math.round(e.shield)}%`, W * 0.14, H * 0.94, H * 0.032, '#cfeeff', 700);

  // Active scale degree chips on the bottom bar
  const degs = e.o.labels;
  const startX = W * 0.32;
  const stepX = Math.min(W * 0.085, (W * 0.64) / Math.max(1, degs.length));
  degs.forEach((d, i) => {
    const dx = startX + i * stepX;
    const col = INVADER_COLORS[i % INVADER_COLORS.length];
    g.fillStyle = col + '28';
    roundRect(g, dx - stepX * 0.38, H * 0.905, stepX * 0.76, H * 0.068, 8);
    g.fill();
    g.strokeStyle = col + '99';
    g.lineWidth = 1.5;
    g.stroke();
    label(g, d, dx, H * 0.94, H * 0.03, col, 700);
  });
}

// ── Echo Flyer (Gone Whaling inspired) ───────────────────────────────────

export function drawEchoFlyer(g: CanvasRenderingContext2D, W: number, H: number, e: EchoFlyer, t: number) {
  sky(g, W, H, '#0f3454', '#081220');
  // Soft parallax clouds
  for (let i = 0; i < 7; i++) {
    const x = (((i * 0.19 - t * 0.022 * (1 + i % 2)) % 1.2) + 1.2) % 1.2 - 0.1;
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.beginPath(); g.ellipse(x * W, H * (0.14 + (i % 3) * 0.26), W * 0.09, H * 0.04, 0, 0, Math.PI * 2); g.fill();
  }

  const top = H * 0.06, bottom = H * 0.94;
  const yOf = (h: number) => bottom - h * (bottom - top);

  // Subtle horizontal dynamic guide lines (pp / mf / ff)
  g.strokeStyle = 'rgba(255,255,255,0.06)';
  g.setLineDash([4, 8]);
  for (const lv of [0.25, 0.5, 0.75]) {
    const ly = yOf(lv);
    g.beginPath(); g.moveTo(W * 0.05, ly); g.lineTo(W, ly); g.stroke();
  }
  g.setLineDash([]);

  for (const gt of e.gates) {
    const x = gt.x * W, w = W * 0.052;
    const y1 = yOf(gt.center + gt.gap / 2), y2 = yOf(gt.center - gt.gap / 2);
    g.fillStyle = gt.passed ? '#2e465c' : '#7ce8ad';
    roundRect(g, x - w / 2, 0, w, y1, 7); g.fill();
    roundRect(g, x - w / 2, y2, w, H - y2, 7); g.fill();
    if (!gt.passed) {
      g.strokeStyle = 'rgba(124,232,173,0.35)';
      g.lineWidth = 2;
      g.strokeRect(x - w / 2, y1, w, y2 - y1);
      label(g, gt.center > 0.66 ? 'LOUD' : gt.center < 0.34 ? 'soft' : 'mid', x, (y1 + y2) / 2, H * 0.03, 'rgba(255,255,255,0.82)', 700);
    }
  }

  // Flyer + glow
  const fx = e.flyerX * W, fy = yOf(e.height);
  const tilt = (e.target - e.height) * -1.2;
  const glow = g.createRadialGradient(fx, fy, 2, fx, fy, W * 0.06);
  glow.addColorStop(0, 'rgba(255,209,102,0.38)');
  glow.addColorStop(1, 'transparent');
  g.fillStyle = glow;
  g.beginPath(); g.arc(fx, fy, W * 0.06, 0, Math.PI * 2); g.fill();

  g.save();
  g.translate(fx, fy);
  g.rotate(tilt);
  g.fillStyle = '#ffd166';
  g.beginPath(); g.moveTo(W * 0.036, 0); g.lineTo(-W * 0.026, -H * 0.042); g.lineTo(-W * 0.012, 0); g.lineTo(-W * 0.026, H * 0.042); g.closePath(); g.fill();
  g.strokeStyle = '#ffffff';
  g.lineWidth = 1.5;
  g.stroke();
  g.restore();

  // Sound wave trail
  g.strokeStyle = 'rgba(255,209,102,0.4)';
  g.lineWidth = 2;
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const r = (i + (t * 4) % 1) * W * 0.012;
    g.moveTo(fx - W * 0.03 - r, fy - r * 0.6);
    g.arc(fx - W * 0.03 - r, fy, r * 0.6, -Math.PI / 2, Math.PI / 2);
  }
  g.stroke();

  // Volume meter
  g.fillStyle = 'rgba(255,255,255,0.12)';
  roundRect(g, W * 0.02, top, W * 0.014, bottom - top, 4); g.fill();
  g.fillStyle = '#ffd166';
  roundRect(g, W * 0.02, yOf(e.target), W * 0.014, bottom - yOf(e.target), 4); g.fill();
  label(g, 'ff', W * 0.027, top - H * 0.025, H * 0.026, 'rgba(255,255,255,0.75)', 700);
  label(g, 'pp', W * 0.027, bottom + H * 0.03, H * 0.026, 'rgba(255,255,255,0.75)', 700);
}

// ── Chord Siege (Return to Castle Chordead inspired) ─────────────────────

export function drawChordSiege(g: CanvasRenderingContext2D, W: number, H: number, e: ChordSiege, t: number) {
  sky(g, W, H, '#180e2c', '#0a1612');
  // Moon with halo
  const mx = W * 0.82, my = H * 0.16, mr = H * 0.07;
  const halo = g.createRadialGradient(mx, my, mr * 0.4, mx, my, mr * 2.4);
  halo.addColorStop(0, 'rgba(255,240,200,0.28)');
  halo.addColorStop(1, 'transparent');
  g.fillStyle = halo;
  g.beginPath(); g.arc(mx, my, mr * 2.4, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,244,214,0.92)';
  g.beginPath(); g.arc(mx, my, mr, 0, Math.PI * 2); g.fill();

  // Ground and three paths
  g.fillStyle = '#11251b';
  g.fillRect(0, H * 0.3, W, H * 0.7);
  const laneY = (l: number) => H * (0.42 + l * 0.2);
  for (let l = 0; l < 3; l++) {
    g.fillStyle = '#1c382a';
    g.fillRect(W * 0.11, laneY(l) - H * 0.035, W * 0.89, H * 0.07);
  }

  // Castle wall & battlement on the left
  g.fillStyle = '#474163';
  g.fillRect(0, H * 0.22, W * 0.11, H * 0.78);
  for (let i = 0; i < 5; i++) g.fillRect(i * W * 0.025, H * 0.18, W * 0.016, H * 0.05);
  g.fillStyle = '#25203b';
  roundRect(g, W * 0.03, H * 0.5, W * 0.05, H * 0.3, W * 0.025); g.fill();
  // Glowing tower crystal (zap source)
  const crystalGlow = g.createRadialGradient(W * 0.055, H * 0.28, 2, W * 0.055, H * 0.28, H * 0.06);
  crystalGlow.addColorStop(0, '#8f7bff');
  crystalGlow.addColorStop(1, 'transparent');
  g.fillStyle = crystalGlow;
  g.beginPath(); g.arc(W * 0.055, H * 0.28, H * 0.06, 0, Math.PI * 2); g.fill();

  for (const a of e.attackers) {
    const x = W * 0.12 + a.x * W * 0.85, y = laneY(a.lane);
    const bob = Math.sin(t * 6.5 + a.id) * H * 0.009;
    const s = H * 0.06;

    // Shadow
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath(); g.ellipse(x, y + s * 0.52, s * 0.65, s * 0.18, 0, 0, Math.PI * 2); g.fill();

    // Hooded figure
    g.fillStyle = a.x < 0.25 ? '#7c3f58' : '#65548f';
    g.beginPath(); g.moveTo(x, y - s * 1.4 + bob); g.lineTo(x + s * 0.7, y + s * 0.5); g.lineTo(x - s * 0.7, y + s * 0.5); g.closePath(); g.fill();
    g.fillStyle = '#ffb547';
    g.beginPath(); g.arc(x - s * 0.15, y - s * 0.6 + bob, s * 0.085, 0, Math.PI * 2); g.arc(x + s * 0.15, y - s * 0.6 + bob, s * 0.085, 0, Math.PI * 2); g.fill();

    // High-contrast chord banner
    const bw = Math.max(s * 1.75, a.chord.name.length * s * 0.54), bh = s * 0.84;
    g.fillStyle = a.x < 0.25 ? '#ff5c7a' : '#f4f2fc';
    roundRect(g, x - bw / 2, y - s * 2.55 + bob, bw, bh, 8); g.fill();
    g.strokeStyle = a.x < 0.25 ? '#ffffff' : '#8f7bff';
    g.lineWidth = 2;
    g.stroke();
    label(g, a.chord.name, x, y - s * 2.55 + bh / 2 + bob, bh * 0.62, a.x < 0.25 ? '#ffffff' : '#180e2c', 800);
  }
}
