/**
 * Canvas scenes for the Arcade games. Each draw function paints one frame of
 * an engine's state; `Fx` keeps short-lived bursts and floating text from the
 * engine's events. No React involvement: called from the page's animation loop.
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

interface Particle { x: number; y: number; vx: number; vy: number; life: number; color: string }
interface Floater { x: number; y: number; text: string; life: number; color: string }

/** Bursts and floating labels driven by engine events (coordinates in 0..1 game space). */
export class Fx {
  particles: Particle[] = [];
  floaters: Floater[] = [];
  shake = 0;

  add(e: ArcadeEvent, fallback: { x: number; y: number }) {
    const x = e.x ?? fallback.x, y = e.y ?? fallback.y;
    if (e.kind === 'hit') {
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        const v = 0.15 + Math.random() * 0.25;
        this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.7, color: i % 2 ? '#ffd166' : '#8f7bff' });
      }
      if (e.text) this.floaters.push({ x, y: y - 0.06, text: e.text, life: 0.9, color: '#ffd166' });
    } else if (e.kind === 'miss') {
      this.shake = 0.25;
      this.floaters.push({ x, y: y - 0.05, text: e.text ?? 'Miss', life: 0.9, color: '#ff6b6b' });
    } else if (e.kind === 'wrong' && e.text) {
      this.floaters.push({ x: 0.5, y: 0.24, text: e.text, life: 0.8, color: '#ffb547' });
    } else if (e.kind === 'level' && e.text) {
      this.floaters.push({ x: 0.5, y: 0.3, text: e.text, life: 1.4, color: '#7ce8ad' });
    }
  }

  draw(g: CanvasRenderingContext2D, W: number, H: number, dt: number) {
    this.shake = Math.max(0, this.shake - dt);
    for (const p of this.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.4 * dt; p.life -= dt; }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const p of this.particles) {
      g.globalAlpha = Math.max(0, p.life / 0.7);
      g.fillStyle = p.color;
      g.beginPath(); g.arc(p.x * W, p.y * H, 3, 0, Math.PI * 2); g.fill();
    }
    for (const f of this.floaters) { f.y -= dt * 0.06; f.life -= dt; }
    this.floaters = this.floaters.filter((f) => f.life > 0);
    g.textAlign = 'center';
    for (const f of this.floaters) {
      g.globalAlpha = Math.min(1, f.life * 2);
      g.font = `700 ${Math.round(H * 0.045)}px ${FONT}`;
      g.fillStyle = f.color;
      g.fillText(f.text, f.x * W, f.y * H);
    }
    g.globalAlpha = 1;
  }

  /** Screen-shake offset for this frame. */
  offset(H: number) {
    return this.shake > 0 ? (Math.random() - 0.5) * H * 0.02 * (this.shake / 0.25) : 0;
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

// ── Fret Hopper ──────────────────────────────────────────────────────────

export function drawFretHopper(g: CanvasRenderingContext2D, W: number, H: number, e: FretHopper, tuning: number[], t: number, flats = false) {
  sky(g, W, H, '#0e1330', '#1d1840');
  // Stars
  for (let i = 0; i < 40; i++) {
    const x = ((i * 137.5 + t * 6 * (1 + (i % 3))) % W + W) % W, y = ((i * 71) % (H * 0.9));
    g.fillStyle = `rgba(255,255,255,${0.15 + (i % 4) * 0.08})`;
    g.fillRect(W - x, y, 2, 2);
  }
  const n = tuning.length;
  const left = W * 0.1;
  // Strings, low string at the bottom (as you look down at the guitar).
  for (let s = 0; s < n; s++) {
    const y = ((n - 1 - s + 0.5) / n) * H;
    g.strokeStyle = STRING_COLORS[s % STRING_COLORS.length];
    g.globalAlpha = e.strings.includes(s) ? 0.8 : 0.18;
    g.lineWidth = s < n / 2 ? 3 : 2;
    g.beginPath(); g.moveTo(left, y); g.lineTo(W, y); g.stroke();
    g.globalAlpha = 1;
    label(g, stringName(tuning[s], s, tuning), left * 0.45, y, H * 0.045, e.strings.includes(s) ? '#efedfb' : '#5f5696');
  }
  // Catch line
  g.strokeStyle = 'rgba(255,107,107,0.5)';
  g.setLineDash([6, 6]);
  g.beginPath(); g.moveTo(left, 0); g.lineTo(left, H); g.stroke();
  g.setLineDash([]);
  for (const tg of e.targets) {
    const x = left + tg.x * (W - left) * 0.95, y = tg.y * H;
    const r = H * 0.055;
    const glow = g.createRadialGradient(x, y, r * 0.2, x, y, r * 1.8);
    glow.addColorStop(0, STRING_COLORS[tg.string % STRING_COLORS.length] + 'aa');
    glow.addColorStop(1, 'transparent');
    g.fillStyle = glow;
    g.beginPath(); g.arc(x, y, r * 1.8, 0, Math.PI * 2); g.fill();
    g.fillStyle = STRING_COLORS[tg.string % STRING_COLORS.length];
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 2; g.stroke();
    label(g, String(tg.fret), x, y + 1, r * 1.05, '#fff', 800);
    label(g, noteName(tg.midi, flats), x, y + r * 1.55, H * 0.03, 'rgba(255,255,255,0.75)', 600);
    if (tg.x < 0.25) { g.strokeStyle = `rgba(255,107,107,${0.5 + 0.5 * Math.sin(t * 12)})`; g.lineWidth = 3; g.beginPath(); g.arc(x, y, r + 5, 0, Math.PI * 2); g.stroke(); }
  }
}

// ── Skip Shot ────────────────────────────────────────────────────────────

export function drawSkipShot(g: CanvasRenderingContext2D, W: number, H: number, e: SkipShot, tuning: number[], t: number) {
  sky(g, W, H, '#2a1810', '#140c08');
  const n = tuning.length;
  const top = H * 0.12, bottom = H * 0.88;
  const rowY = (s: number) => top + ((n - 1 - s) / Math.max(1, n - 1)) * (bottom - top);
  // Shelves (one per string)
  for (let s = 0; s < n; s++) {
    const y = rowY(s);
    g.fillStyle = '#5b3a22';
    g.fillRect(W * 0.12, y + H * 0.035, W * 0.8, H * 0.012);
    g.strokeStyle = STRING_COLORS[s % STRING_COLORS.length] + '88';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(W * 0.12, y + H * 0.03); g.lineTo(W * 0.92, y + H * 0.03); g.stroke();
    label(g, stringName(tuning[s], s, tuning), W * 0.07, y, H * 0.045, '#f3dcc0');
  }
  const cur = e.current;
  const upcoming = e.queue.filter((q) => !q.done).slice(0, 5);
  upcoming.forEach((q, i) => {
    const x = W * (0.3 + i * 0.14), y = rowY(q.string);
    const isCur = q === cur;
    const w = H * (isCur ? 0.07 : 0.05), h = H * (isCur ? 0.13 : 0.09);
    // Bottle
    g.fillStyle = isCur ? '#7ce8ad' : 'rgba(124,232,173,0.35)';
    roundRect(g, x - w / 2, y + H * 0.03 - h, w, h, w * 0.3); g.fill();
    g.fillRect(x - w * 0.15, y + H * 0.03 - h - h * 0.35, w * 0.3, h * 0.4);
    label(g, String(q.fret), x, y + H * 0.03 - h * 0.45, h * 0.45, isCur ? '#10241a' : '#d8f5e4', 800);
    if (isCur) {
      // Approach ring: closes in on the beat.
      const k = Math.max(0, Math.min(1, (q.due - t) / e.beat));
      g.strokeStyle = '#ffd166';
      g.lineWidth = 3;
      g.beginPath(); g.arc(x, y - h * 0.3, h * (0.7 + k * 1.2), 0, Math.PI * 2); g.stroke();
    }
  });
  // Crosshair on the current target
  if (cur) {
    const i = upcoming.indexOf(cur);
    const x = W * (0.3 + i * 0.14), y = rowY(cur.string) - H * 0.03;
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(x - H * 0.1, y); g.lineTo(x + H * 0.1, y); g.moveTo(x, y - H * 0.1); g.lineTo(x, y + H * 0.1); g.stroke();
  }
  label(g, `${Math.round(e.bpm)} bpm`, W * 0.92, H * 0.06, H * 0.035, '#f3dcc0', 600);
}

// ── Scale Sprint ─────────────────────────────────────────────────────────

export function drawScaleSprint(g: CanvasRenderingContext2D, W: number, H: number, e: ScaleSprint, t: number, flats: boolean) {
  sky(g, W, H, '#ff7a59', '#2b1450');
  const horizon = H * 0.42;
  // Sun
  const sun = g.createLinearGradient(0, horizon - H * 0.3, 0, horizon);
  sun.addColorStop(0, '#ffd166'); sun.addColorStop(1, '#ff4f8b');
  g.fillStyle = sun;
  g.beginPath(); g.arc(W / 2, horizon, H * 0.22, Math.PI, 0); g.fill();
  g.fillStyle = '#1a0d33';
  g.fillRect(0, horizon, W, H - horizon);
  // Road in perspective with moving stripes
  g.fillStyle = '#2d2350';
  g.beginPath(); g.moveTo(W * 0.47, horizon); g.lineTo(W * 0.53, horizon); g.lineTo(W * 0.95, H); g.lineTo(W * 0.05, H); g.closePath(); g.fill();
  for (let i = 0; i < 14; i++) {
    const z = ((i / 14) + (e.distance * 0.02) % (1 / 14) * 14 / 14) % 1;
    const y = horizon + Math.pow(z, 2) * (H - horizon);
    const hw = W * (0.004 + z * 0.012);
    g.fillStyle = '#ffd166';
    g.fillRect(W / 2 - hw, y, hw * 2, Math.max(2, z * H * 0.04));
  }
  // Grid lines on the ground
  g.strokeStyle = 'rgba(255,79,139,0.35)';
  for (let i = 1; i < 10; i++) { const z = i / 10, y = horizon + z * z * (H - horizon); g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  // Chaser: lights grow as it closes in
  const closeness = Math.max(0, Math.min(1, 1 - e.gap / 60));
  const cy = H * 0.98, cx = W / 2;
  const blink = Math.sin(t * 14) > 0;
  g.globalAlpha = 0.3 + closeness * 0.7;
  g.fillStyle = blink ? '#ff3b5c' : '#3b8bff';
  g.beginPath(); g.arc(cx - W * 0.06, cy, H * (0.02 + closeness * 0.05), 0, Math.PI * 2); g.fill();
  g.fillStyle = blink ? '#3b8bff' : '#ff3b5c';
  g.beginPath(); g.arc(cx + W * 0.06, cy, H * (0.02 + closeness * 0.05), 0, Math.PI * 2); g.fill();
  g.globalAlpha = 1;
  // Player car
  const carW = W * 0.16, carH = H * 0.1, carY = H * 0.74;
  const wobble = Math.sin(t * 20) * Math.min(2, e.speed / 20);
  g.fillStyle = '#8f7bff';
  roundRect(g, cx - carW / 2 + wobble, carY, carW, carH, carH * 0.25); g.fill();
  g.fillStyle = '#c4b6ff';
  roundRect(g, cx - carW * 0.3 + wobble, carY - carH * 0.45, carW * 0.6, carH * 0.55, carH * 0.2); g.fill();
  g.fillStyle = '#ff4f8b';
  g.fillRect(cx - carW * 0.45 + wobble, carY + carH * 0.55, carW * 0.15, carH * 0.2);
  g.fillRect(cx + carW * 0.3 + wobble, carY + carH * 0.55, carW * 0.15, carH * 0.2);
  // Next notes strip
  const run = e.o.run;
  const show = 8;
  for (let k = 0; k < show; k++) {
    const m = run[(e.index + k) % run.length];
    const x = W * 0.5 + (k - 0) * W * 0.085 - W * 0.04;
    const w = W * 0.075, h = H * 0.075;
    g.fillStyle = k === 0 ? '#ffd166' : 'rgba(255,255,255,0.12)';
    roundRect(g, x - w / 2 - W * 0.26, H * 0.05, w, h, 8); g.fill();
    label(g, noteName(m, flats), x - W * 0.26, H * 0.05 + h / 2, h * 0.42, k === 0 ? '#2b1450' : '#fff', 700);
  }
  // Speed and gap meters
  label(g, `${Math.round(e.speed * 3)} km/h`, W * 0.88, H * 0.2, H * 0.05, '#fff', 800);
  g.fillStyle = 'rgba(255,255,255,0.15)';
  g.fillRect(W * 0.8, H * 0.26, W * 0.16, H * 0.02);
  g.fillStyle = closeness > 0.7 ? '#ff3b5c' : '#7ce8ad';
  g.fillRect(W * 0.8, H * 0.26, W * 0.16 * (1 - closeness), H * 0.02);
  label(g, 'lead', W * 0.88, H * 0.31, H * 0.028, 'rgba(255,255,255,0.7)', 600);
}

// ── Scale Guardians ──────────────────────────────────────────────────────

const INVADER_COLORS = ['#ff6b6b', '#ffb547', '#7ce8ad', '#5cc8ff', '#c4b6ff', '#ff8fd1', '#f2c230'];

export function drawScaleGuardians(g: CanvasRenderingContext2D, W: number, H: number, e: ScaleGuardians, t: number) {
  sky(g, W, H, '#050816', '#13103a');
  for (let i = 0; i < 60; i++) {
    const y = ((i * 97 + t * 30 * (1 + (i % 3))) % H);
    g.fillStyle = `rgba(255,255,255,${0.1 + (i % 5) * 0.06})`;
    g.fillRect((i * 151) % W, y, 2, 2);
  }
  const laneW = W / e.lanes;
  for (let l = 1; l < e.lanes; l++) { g.strokeStyle = 'rgba(143,123,255,0.12)'; g.beginPath(); g.moveTo(l * laneW, 0); g.lineTo(l * laneW, H * 0.86); g.stroke(); }
  for (const v of e.invaders) {
    const x = (v.lane + 0.5) * laneW, y = H * 0.08 + v.y * H * 0.76;
    const color = INVADER_COLORS[v.degrees[v.progress] % INVADER_COLORS.length];
    const s = H * 0.07;
    // Body: a little crab-like ship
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
    const legs = Math.sin(t * 8 + v.id) * s * 0.15;
    g.fillRect(x - s * 0.8, y + s * 0.5, s * 0.2, s * 0.3 + legs);
    g.fillRect(x + s * 0.6, y + s * 0.5, s * 0.2, s * 0.3 - legs);
    const parts = v.label.split('-');
    label(g, parts[v.progress] ?? '', x, y - s * 0.05, s * 0.75, '#0b0c0e', 800);
    if (parts.length > 1) {
      parts.forEach((_, i) => {
        g.fillStyle = i < v.progress ? '#7ce8ad' : i === v.progress ? '#fff' : 'rgba(255,255,255,0.35)';
        g.beginPath(); g.arc(x - (parts.length - 1) * s * 0.18 + i * s * 0.36, y - s * 0.85, s * 0.1, 0, Math.PI * 2); g.fill();
      });
      label(g, v.label, x, y + s * 1.15, s * 0.42, 'rgba(255,255,255,0.75)', 600);
    }
  }
  // Shield
  g.fillStyle = 'rgba(92,200,255,0.12)';
  g.fillRect(0, H * 0.88, W, H * 0.12);
  g.fillStyle = e.shield > 40 ? '#5cc8ff' : '#ff6b6b';
  g.fillRect(0, H * 0.88, W * (e.shield / 100), H * 0.012);
  label(g, `Shield ${Math.round(e.shield)}%`, W / 2, H * 0.94, H * 0.035, '#cfeeff', 600);
}

// ── Echo Flyer ───────────────────────────────────────────────────────────

export function drawEchoFlyer(g: CanvasRenderingContext2D, W: number, H: number, e: EchoFlyer, t: number) {
  sky(g, W, H, '#123a5c', '#0a1626');
  // Clouds
  for (let i = 0; i < 6; i++) {
    const x = (((i * 0.21 - t * 0.02 * (1 + i % 2)) % 1.2) + 1.2) % 1.2 - 0.1;
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.beginPath(); g.ellipse(x * W, H * (0.15 + (i % 3) * 0.25), W * 0.08, H * 0.04, 0, 0, Math.PI * 2); g.fill();
  }
  const top = H * 0.06, bottom = H * 0.94;
  const yOf = (h: number) => bottom - h * (bottom - top);
  for (const gt of e.gates) {
    const x = gt.x * W, w = W * 0.05;
    const y1 = yOf(gt.center + gt.gap / 2), y2 = yOf(gt.center - gt.gap / 2);
    g.fillStyle = gt.passed ? '#3d5a73' : '#7ce8ad';
    roundRect(g, x - w / 2, 0, w, y1, 6); g.fill();
    roundRect(g, x - w / 2, y2, w, H - y2, 6); g.fill();
    if (!gt.passed) label(g, gt.center > 0.66 ? 'LOUD' : gt.center < 0.34 ? 'soft' : 'medium', x, (y1 + y2) / 2, H * 0.03, 'rgba(255,255,255,0.65)', 700);
  }
  // Flyer
  const fx = e.flyerX * W, fy = yOf(e.height);
  const tilt = (e.target - e.height) * -1.2;
  g.save();
  g.translate(fx, fy);
  g.rotate(tilt);
  g.fillStyle = '#ffd166';
  g.beginPath(); g.moveTo(W * 0.035, 0); g.lineTo(-W * 0.025, -H * 0.04); g.lineTo(-W * 0.012, 0); g.lineTo(-W * 0.025, H * 0.04); g.closePath(); g.fill();
  g.restore();
  // Sound trail
  g.strokeStyle = 'rgba(255,209,102,0.35)';
  g.lineWidth = 2;
  g.beginPath(); for (let i = 0; i < 6; i++) { const r = (i + (t * 4) % 1) * W * 0.012; g.moveTo(fx - W * 0.03 - r, fy - r * 0.6); g.arc(fx - W * 0.03 - r, fy, r * 0.6, -Math.PI / 2, Math.PI / 2); } g.stroke();
  // Volume meter
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.fillRect(W * 0.02, top, W * 0.012, bottom - top);
  g.fillStyle = '#ffd166';
  g.fillRect(W * 0.02, yOf(e.target), W * 0.012, bottom - yOf(e.target));
  label(g, 'loud', W * 0.026, top - H * 0.025, H * 0.025, 'rgba(255,255,255,0.6)', 600);
  label(g, 'soft', W * 0.026, bottom + H * 0.03, H * 0.025, 'rgba(255,255,255,0.6)', 600);
}

// ── Chord Siege ──────────────────────────────────────────────────────────

export function drawChordSiege(g: CanvasRenderingContext2D, W: number, H: number, e: ChordSiege, t: number) {
  sky(g, W, H, '#1b1030', '#0b1a14');
  // Moon
  g.fillStyle = 'rgba(255,240,200,0.85)';
  g.beginPath(); g.arc(W * 0.82, H * 0.16, H * 0.07, 0, Math.PI * 2); g.fill();
  // Ground and three paths
  g.fillStyle = '#132a1f';
  g.fillRect(0, H * 0.3, W, H * 0.7);
  const laneY = (l: number) => H * (0.42 + l * 0.2);
  for (let l = 0; l < 3; l++) { g.fillStyle = '#1f3d2d'; g.fillRect(W * 0.12, laneY(l) - H * 0.035, W * 0.88, H * 0.07); }
  // Gate (castle wall) on the left
  g.fillStyle = '#4a4466';
  g.fillRect(0, H * 0.22, W * 0.11, H * 0.78);
  for (let i = 0; i < 5; i++) g.fillRect(i * W * 0.025, H * 0.18, W * 0.016, H * 0.05);
  g.fillStyle = '#2a2540';
  roundRect(g, W * 0.03, H * 0.5, W * 0.05, H * 0.3, W * 0.025); g.fill();
  for (const a of e.attackers) {
    const x = W * 0.12 + a.x * W * 0.85, y = laneY(a.lane);
    const bob = Math.sin(t * 6 + a.id) * H * 0.008;
    const s = H * 0.06;
    // Hooded figure
    g.fillStyle = '#6b5b95';
    g.beginPath(); g.moveTo(x, y - s * 1.4 + bob); g.lineTo(x + s * 0.7, y + s * 0.5); g.lineTo(x - s * 0.7, y + s * 0.5); g.closePath(); g.fill();
    g.fillStyle = '#ffb547';
    g.beginPath(); g.arc(x - s * 0.15, y - s * 0.6 + bob, s * 0.08, 0, Math.PI * 2); g.arc(x + s * 0.15, y - s * 0.6 + bob, s * 0.08, 0, Math.PI * 2); g.fill();
    // Banner with the chord
    const bw = Math.max(s * 1.6, a.chord.name.length * s * 0.5), bh = s * 0.8;
    g.fillStyle = a.x < 0.25 ? '#ff6b6b' : '#efedfb';
    roundRect(g, x - bw / 2, y - s * 2.5 + bob, bw, bh, 6); g.fill();
    label(g, a.chord.name, x, y - s * 2.5 + bh / 2 + bob, bh * 0.62, '#1b1030', 800);
  }
}
