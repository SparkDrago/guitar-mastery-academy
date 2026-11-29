/**
 * Arcade: technique mini-games played with a real guitar through the microphone.
 * Pure game logic (no audio, no DOM): the page feeds analysis frames and the
 * elapsed time, draws the state, and reads score, lives and events back.
 *
 * Games (each drills one mechanic):
 *  - fret-hopper      shifting: play the string/fret of each floating target
 *  - skip-shot        string skipping: alternate between non-adjacent strings on the beat
 *  - scale-sprint     scale runs: the next scale note speeds you up, wrong notes slow you down
 *  - scale-guardians  scale positions: destroy enemies by playing their scale degree
 *  - echo-flyer       dynamics: your picking volume sets the flyer's height
 *  - chord-siege      chord changes: strum the chord each attacker carries
 */

export type ArcadeGameId = 'fret-hopper' | 'skip-shot' | 'scale-sprint' | 'scale-guardians' | 'echo-flyer' | 'chord-siege';

export type ArcadeRank = 'S' | 'A' | 'B' | 'C' | 'D';

export interface ArcadeFrame {
  /** Seconds since the game started. */
  t: number;
  /** Detected monophonic pitch (fractional MIDI) or null. */
  midi: number | null;
  /** RMS level 0..1. */
  level: number;
  /** 12-bin chroma (0..1) or null. */
  chroma: ArrayLike<number> | null;
}

export interface ArcadeEvent {
  kind: 'hit' | 'miss' | 'wrong' | 'level' | 'over';
  t: number;
  /** Position for effects, 0..1 in game space. */
  x?: number;
  y?: number;
  text?: string;
  /** Points awarded on a hit event. */
  points?: number;
}

export interface ArcadeStats {
  score: number;
  combo: number;
  bestCombo: number;
  hits: number;
  misses: number;
  lives: number;
  level: number;
  over: boolean;
}

export interface ArcadeMission {
  id: string;
  label: string;
  check: (s: ArcadeStats) => boolean;
}

/** Per-game score thresholds for C / B / A / S ranks. */
export const ARCADE_RANK_THRESHOLDS: Record<ArcadeGameId, [number, number, number, number]> = {
  'fret-hopper': [1000, 3000, 6500, 12000],
  'skip-shot': [800, 2500, 5500, 10000],
  'scale-sprint': [150, 400, 800, 1400],
  'scale-guardians': [1000, 3000, 6500, 12000],
  'echo-flyer': [600, 1800, 3800, 7000],
  'chord-siege': [1000, 3000, 6500, 12000],
};

/** Compute letter rank (D..S) for a finished run. */
export function arcadeRank(id: ArcadeGameId, score: number): ArcadeRank {
  const [c, b, a, s] = ARCADE_RANK_THRESHOLDS[id];
  if (score >= s) return 'S';
  if (score >= a) return 'A';
  if (score >= b) return 'B';
  if (score >= c) return 'C';
  return 'D';
}

/** 0..100 accuracy percentage for a run. */
export function arcadeAccuracy(stats: Pick<ArcadeStats, 'hits' | 'misses'>): number {
  const total = stats.hits + stats.misses;
  return total > 0 ? Math.round((stats.hits / total) * 100) : 0;
}

/** Three tiered progression missions per game. */
export const ARCADE_MISSIONS: Record<ArcadeGameId, ArcadeMission[]> = {
  'fret-hopper': [
    { id: 'fh-lvl3', label: 'Reach Level 3', check: (s) => s.level >= 3 },
    { id: 'fh-combo15', label: '15+ note streak', check: (s) => s.bestCombo >= 15 },
    { id: 'fh-score6k', label: 'Score 6,500+ (Rank A)', check: (s) => s.score >= 6500 },
  ],
  'skip-shot': [
    { id: 'ss-lvl3', label: 'Reach Level 3 (+16 bpm)', check: (s) => s.level >= 3 },
    { id: 'ss-combo16', label: '16+ clean skips in a row', check: (s) => s.bestCombo >= 16 },
    { id: 'ss-score5k', label: 'Score 5,500+ (Rank A)', check: (s) => s.score >= 5500 },
  ],
  'scale-sprint': [
    { id: 'sp-lvl2', label: 'Complete 2 full scale laps', check: (s) => s.level >= 3 },
    { id: 'sp-combo20', label: '20+ scale notes without a slip', check: (s) => s.bestCombo >= 20 },
    { id: 'sp-dist800', label: 'Outrun to 800m+ (Rank A)', check: (s) => s.score >= 800 },
  ],
  'scale-guardians': [
    { id: 'sg-lvl3', label: 'Survive to Level 3 (patterns)', check: (s) => s.level >= 3 },
    { id: 'sg-combo15', label: '15+ invader streak', check: (s) => s.bestCombo >= 15 },
    { id: 'sg-score6k', label: 'Score 6,500+ (Rank A)', check: (s) => s.score >= 6500 },
  ],
  'echo-flyer': [
    { id: 'ef-lvl3', label: 'Reach Level 3', check: (s) => s.level >= 3 },
    { id: 'ef-combo10', label: 'Clear 10 gates in a row', check: (s) => s.bestCombo >= 10 },
    { id: 'ef-score3k', label: 'Score 3,800+ (Rank A)', check: (s) => s.score >= 3800 },
  ],
  'chord-siege': [
    { id: 'cs-lvl3', label: 'Hold the gate to Level 3', check: (s) => s.level >= 3 },
    { id: 'cs-combo12', label: '12+ chord changes in a row', check: (s) => s.bestCombo >= 12 },
    { id: 'cs-score6k', label: 'Score 6,500+ (Rank A)', check: (s) => s.score >= 6500 },
  ],
};

/** Deterministic PRNG (mulberry32), so a seed reproduces a game. */
export function arcadeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const comboMultiplier = (combo: number) => (combo >= 30 ? 4 : combo >= 20 ? 3 : combo >= 10 ? 2 : 1);

// ── Note and strum detection ─────────────────────────────────────────────

/**
 * Turns a stream of pitch frames into note starts. A note counts once it has
 * been stable for `stableFrames` frames; the same pitch only counts again after
 * the string is re-picked (the level rises sharply) or it was silent in between.
 */
export class NoteTracker {
  private cand: number | null = null;
  private candFrames = 0;
  private current: number | null = null;
  private lastLevel = 0;
  private quiet = true;
  /** Frames left in which a recent pick still counts (the pitch may settle a little later). */
  private attackFrames = 0;

  constructor(private stableFrames = 2, private gate = 0.006) {}

  /** Returns the rounded MIDI note when a new note starts in this frame. */
  push(f: ArcadeFrame): number | null {
    if (f.level > this.gate && this.lastLevel > 0 && f.level > this.lastLevel * 1.8) this.attackFrames = 4;
    else if (this.attackFrames > 0) this.attackFrames--;
    const attack = this.attackFrames > 0;
    this.lastLevel = f.level;
    if (f.level < this.gate || f.midi === null) {
      if (f.level < this.gate) this.quiet = true;
      this.cand = null;
      this.candFrames = 0;
      return null;
    }
    const m = Math.round(f.midi);
    if (Math.abs(f.midi - m) > 0.45) return null; // between notes (bend, slide)
    if (this.cand === m) this.candFrames++;
    else { this.cand = m; this.candFrames = 1; }
    if (this.candFrames < this.stableFrames) return null;
    if (m !== this.current || attack || this.quiet) {
      this.current = m;
      this.quiet = false;
      this.attackFrames = 0;
      return m;
    }
    return null;
  }
}

/** One event per strum: fires on a level attack, after a short settle, with the chroma of that moment. */
export class StrumTracker {
  private lastLevel = 0;
  private armedAt: number | null = null;
  private lastFire = -1;

  constructor(private gate = 0.008, private settle = 0.06) {}

  push(f: ArcadeFrame): ArrayLike<number> | null {
    const attack = f.level > this.gate && f.level > this.lastLevel * 1.6;
    this.lastLevel = Math.max(f.level, this.lastLevel * 0.9);
    if (attack && this.armedAt === null && f.t - this.lastFire > 0.18) this.armedAt = f.t;
    if (this.armedAt !== null && f.t - this.armedAt >= this.settle && f.chroma) {
      this.armedAt = null;
      this.lastFire = f.t;
      return f.chroma;
    }
    return null;
  }
}

/** Does a chroma frame contain this chord (all tones but one of 3+, and stand out from the rest)? */
export function chromaHasChord(c: ArrayLike<number>, pcs: number[]): boolean {
  const exp = [...new Set(pcs.map((p) => ((p % 12) + 12) % 12))];
  const max = Math.max(...Array.from(c));
  if (!exp.length || max <= 0) return false;
  const present = exp.filter((p) => c[p] >= 0.35).length;
  const need = exp.length >= 3 ? exp.length - 1 : exp.length;
  const others = [...Array(12).keys()].filter((p) => !exp.includes(p));
  const meanExp = exp.reduce((a, p) => a + c[p], 0) / exp.length;
  const meanOther = others.reduce((a, p) => a + c[p], 0) / others.length;
  return present >= need && meanExp / (meanOther + 0.05) > 1.6;
}

// ── Common engine base ───────────────────────────────────────────────────

abstract class Engine {
  stats: ArcadeStats = { score: 0, combo: 0, bestCombo: 0, hits: 0, misses: 0, lives: 3, level: 1, over: false };
  events: ArcadeEvent[] = [];
  protected t = 0;
  protected rand: () => number;

  constructor(seed: number, lives = 3) {
    this.rand = arcadeRng(seed);
    this.stats.lives = lives;
  }

  /** True when the player is on a hot streak (×3+ multiplier). */
  get fever(): boolean {
    return this.stats.combo >= 20;
  }

  /** Advance to frame time and react to the frame. Returns events raised in this step. */
  step(f: ArcadeFrame): ArcadeEvent[] {
    if (this.stats.over) return [];
    const dt = Math.max(0, Math.min(0.1, f.t - this.t));
    this.t = f.t;
    const before = this.events.length;
    this.advance(dt, f);
    return this.events.slice(before);
  }

  protected abstract advance(dt: number, f: ArcadeFrame): void;

  protected hit(points: number, x?: number, y?: number, text?: string) {
    const s = this.stats;
    s.hits++;
    s.combo++;
    s.bestCombo = Math.max(s.bestCombo, s.combo);
    const awarded = Math.round(points * comboMultiplier(s.combo));
    s.score += awarded;
    this.events.push({ kind: 'hit', t: this.t, x, y, text: text ?? `+${awarded}`, points: awarded });
  }

  protected miss(x?: number, y?: number, loseLife = true, text?: string) {
    const s = this.stats;
    s.misses++;
    s.combo = 0;
    if (loseLife) s.lives--;
    this.events.push({ kind: 'miss', t: this.t, x, y, text });
    if (s.lives <= 0) this.end();
  }

  protected wrong(text?: string) {
    this.stats.combo = 0;
    this.events.push({ kind: 'wrong', t: this.t, text });
  }

  protected levelUp() {
    this.stats.level++;
    this.events.push({ kind: 'level', t: this.t, text: `LEVEL ${this.stats.level}` });
  }

  end() {
    if (this.stats.over) return;
    this.stats.over = true;
    this.events.push({ kind: 'over', t: this.t });
  }
}

// ── Fret Hopper (shifting) ───────────────────────────────────────────────

export interface FretTarget { id: number; string: number; fret: number; midi: number; x: number; y: number }

export interface FretHopperOptions {
  tuning: number[];
  strings?: number[];
  fretMin?: number;
  fretMax?: number;
  seed?: number;
}

/** Targets drift from right to left; play each one's string and fret before it escapes. */
export class FretHopper extends Engine {
  targets: FretTarget[] = [];
  private nextId = 1;
  private spawnIn = 0.5;
  private notes = new NoteTracker();
  readonly strings: number[];
  readonly fretMin: number;
  readonly fretMax: number;

  constructor(readonly o: FretHopperOptions) {
    super(o.seed ?? 1);
    this.strings = o.strings?.length ? o.strings : o.tuning.map((_, i) => i);
    this.fretMin = o.fretMin ?? 0;
    this.fretMax = Math.max(this.fretMin, o.fretMax ?? 5);
  }

  /** Seconds a target takes to cross the screen. */
  get crossTime() { return Math.max(3.2, 8 - (this.stats.level - 1) * 0.7); }
  get spawnEvery() { return Math.max(1.0, 2.6 - (this.stats.level - 1) * 0.25); }

  protected advance(dt: number, f: ArcadeFrame) {
    this.spawnIn -= dt;
    if (this.spawnIn <= 0 && this.targets.length < 4) { this.spawn(); this.spawnIn = this.spawnEvery; }
    for (const tg of this.targets) tg.x -= dt / this.crossTime;
    for (const tg of this.targets.filter((x) => x.x <= 0)) { this.targets = this.targets.filter((x) => x !== tg); this.miss(0, tg.y, true, `Fret ${tg.fret}`); }
    const note = this.notes.push(f);
    if (note === null || this.stats.over) return;
    // The target closest to escaping with this pitch.
    const match = this.targets.filter((tg) => tg.midi === note).sort((a, b) => a.x - b.x)[0];
    if (match) {
      this.targets = this.targets.filter((x) => x !== match);
      this.hit(100 + Math.round(match.x * 50), match.x, match.y);
      if (this.stats.hits % 10 === 0) this.levelUp();
    } else this.wrong();
  }

  private spawn() {
    const s = this.strings[Math.floor(this.rand() * this.strings.length)];
    // Wider shifts at higher levels: prefer frets away from the previous target.
    const prev = this.targets[this.targets.length - 1];
    let fret = this.fretMin + Math.floor(this.rand() * (this.fretMax - this.fretMin + 1));
    if (prev && this.fretMax - this.fretMin >= 4 && Math.abs(fret - prev.fret) < Math.min(this.stats.level, 4)) {
      fret = prev.fret <= (this.fretMin + this.fretMax) / 2 ? this.fretMax - Math.floor(this.rand() * 2) : this.fretMin + Math.floor(this.rand() * 2);
    }
    const n = this.o.tuning.length;
    this.targets.push({ id: this.nextId++, string: s, fret, midi: this.o.tuning[s] + fret, x: 1, y: (n - 1 - s + 0.5) / n });
  }
}

// ── Skip Shot (string skipping) ──────────────────────────────────────────

export interface SkipTarget { id: number; string: number; fret: number; midi: number; due: number; done: boolean }

export interface SkipShotOptions {
  tuning: number[];
  /** Pairs of strings to alternate between (default: every pair two strings apart). */
  pairs?: [number, number][];
  fret?: number | 'mixed';
  bpm?: number;
  seed?: number;
}

/** One target per beat, alternating between two non-adjacent strings; hit it before the next beat. */
export class SkipShot extends Engine {
  queue: SkipTarget[] = [];
  bpm: number;
  private notes = new NoteTracker();
  private nextId = 1;
  private pairIdx = 0;
  private side = 0;
  private inPair = 0;
  readonly pairs: [number, number][];

  constructor(readonly o: SkipShotOptions) {
    super(o.seed ?? 1, 5);
    const n = o.tuning.length;
    this.pairs = o.pairs?.length ? o.pairs : Array.from({ length: n - 2 }, (_, i) => [i, i + 2] as [number, number]);
    this.bpm = o.bpm ?? 60;
    // A short lead-in before the first beat.
    for (let i = 0; i < 6; i++) this.enqueue(3 + i * this.beat);
  }

  get beat() { return 60 / this.bpm; }

  private enqueue(due: number) {
    const pair = this.pairs[this.pairIdx % this.pairs.length];
    const s = pair[this.side];
    this.side = 1 - this.side;
    if (++this.inPair >= 8) { this.inPair = 0; this.pairIdx = Math.floor(this.rand() * this.pairs.length); }
    const fret = this.o.fret === 'mixed' ? Math.floor(this.rand() * 6) : (this.o.fret ?? 0);
    this.queue.push({ id: this.nextId++, string: s, fret, midi: this.o.tuning[s] + fret, due, done: false });
  }

  /** The target to play now: the first unresolved one whose window has opened. */
  get current(): SkipTarget | undefined {
    return this.queue.find((q) => !q.done && this.t >= q.due - this.beat * 0.6);
  }

  protected advance(_dt: number, f: ArcadeFrame) {
    const n = this.o.tuning.length;
    for (const q of this.queue) {
      if (!q.done && this.t > q.due + this.beat * 0.5) {
        q.done = true;
        this.miss(0.3, (n - 1 - q.string + 0.5) / n, true, 'Late');
      }
    }
    const note = this.notes.push(f);
    const cur = this.current;
    if (note !== null && cur) {
      if (note === cur.midi) {
        cur.done = true;
        const err = Math.abs(this.t - cur.due);
        const y = (n - 1 - cur.string + 0.5) / n;
        this.hit(err < this.beat * 0.15 ? 150 : 100, 0.3, y, err < this.beat * 0.15 ? 'PERFECT!' : 'GOOD');
        if (this.stats.hits % 8 === 0) { this.bpm = Math.min(200, this.bpm + 8); this.levelUp(); }
      } else this.wrong();
    }
    this.queue = this.queue.filter((q) => !q.done || this.t - q.due < 1);
    while (this.queue.filter((q) => !q.done).length < 6) {
      const last = this.queue[this.queue.length - 1];
      this.enqueue((last?.due ?? this.t) + this.beat);
    }
  }
}

// ── Scale Sprint (scale runs) ────────────────────────────────────────────

export interface ScaleSprintOptions {
  /** The run, as MIDI notes in order (e.g. a scale position up and back down). */
  run: number[];
  /** Pitch classes of the scale (wrong-note detection). */
  scalePcs: number[];
  seed?: number;
  /** Seconds the chaser waits before starting. */
  headStart?: number;
}

/**
 * Each correct next note of the run boosts your speed; any other note slows you
 * down. A chaser follows at a steadily rising speed: keep ahead of it.
 */
export class ScaleSprint extends Engine {
  index = 0;
  speed = 0;
  distance = 0;
  chaser = -40;
  laps = 0;
  private notes = new NoteTracker();

  constructor(readonly o: ScaleSprintOptions) {
    super(o.seed ?? 1, 1);
  }

  get next() { return this.o.run[this.index % this.o.run.length]; }
  get chaserSpeed() { return Math.max(0, 6 + this.t * 0.12 + (this.stats.level - 1) * 2 - (this.t < (this.o.headStart ?? 4) ? 6 : 0)); }
  get gap() { return this.distance - this.chaser; }

  protected advance(dt: number, f: ArcadeFrame) {
    this.speed = Math.max(0, this.speed - dt * (4 + this.speed * 0.25));
    this.distance += this.speed * dt;
    this.chaser += this.chaserSpeed * dt;
    this.stats.score = Math.round(this.distance);
    if (this.gap <= 0) { this.stats.lives = 0; this.events.push({ kind: 'miss', t: this.t, x: 0.5, y: 0.78, text: 'CAUGHT!' }); this.end(); return; }
    const note = this.notes.push(f);
    if (note === null) return;
    if (note === this.next) {
      this.speed = Math.min(80, this.speed + 9 + this.stats.combo * 0.3);
      this.index++;
      const s = this.stats;
      s.hits++; s.combo++; s.bestCombo = Math.max(s.bestCombo, s.combo);
      this.events.push({ kind: 'hit', t: this.t, x: 0.5, y: 0.74, text: s.combo >= 10 && s.combo % 5 === 0 ? 'TURBO!' : undefined });
      if (this.index % this.o.run.length === 0) { this.laps++; this.levelUp(); }
    } else {
      this.speed *= this.o.scalePcs.includes(((note % 12) + 12) % 12) ? 0.75 : 0.5;
      this.stats.misses++;
      this.wrong(this.o.scalePcs.includes(((note % 12) + 12) % 12) ? 'Not the next note' : 'Not in the scale');
    }
  }
}

/** A run through one scale position: ascending through the notes in [lo, hi] on the neck, then back down. */
export function scaleRun(tuning: number[], rootPc: number, intervals: number[], fretLo: number, fretHi: number): number[] {
  const pcs = new Set(intervals.map((i) => ((rootPc + i) % 12 + 12) % 12));
  const notes = new Set<number>();
  tuning.forEach((open) => { for (let f = fretLo; f <= fretHi; f++) if (pcs.has((open + f) % 12)) notes.add(open + f); });
  const up = [...notes].sort((a, b) => a - b);
  // Start and end on the root when possible.
  const first = up.findIndex((m) => m % 12 === rootPc);
  const lastRoot = up.length - 1 - [...up].reverse().findIndex((m) => m % 12 === rootPc);
  const run = first >= 0 && lastRoot > first ? up.slice(first, lastRoot + 1) : up;
  return [...run, ...run.slice(1, -1).reverse()];
}

// ── Scale Guardians (scale positions) ────────────────────────────────────

export interface Invader { id: number; lane: number; y: number; degrees: number[]; pcs: number[]; progress: number; label: string }

export interface ScaleGuardiansOptions {
  rootPc: number;
  /** Semitone intervals of the scale. */
  intervals: number[];
  /** Degree labels for the intervals ("1", "b3"…). */
  labels: string[];
  lanes?: number;
  seed?: number;
}

/**
 * Invaders descend carrying a scale degree; play any note of that degree to
 * destroy them. From level 3 some carry a two- or three-note pattern.
 * Notes outside the scale cost shield.
 */
export class ScaleGuardians extends Engine {
  invaders: Invader[] = [];
  shield = 100;
  private nextId = 1;
  private spawnIn = 0.8;
  private notes = new NoteTracker();
  readonly lanes: number;

  constructor(readonly o: ScaleGuardiansOptions) {
    super(o.seed ?? 1, 1);
    this.lanes = o.lanes ?? 5;
  }

  get fallTime() { return Math.max(4, 11 - (this.stats.level - 1) * 1.1); }
  get spawnEvery() { return Math.max(1.1, 2.8 - (this.stats.level - 1) * 0.25); }

  protected advance(dt: number, f: ArcadeFrame) {
    this.spawnIn -= dt;
    if (this.spawnIn <= 0 && this.invaders.length < 6) { this.spawn(); this.spawnIn = this.spawnEvery; }
    for (const v of this.invaders) v.y += dt / this.fallTime;
    for (const v of this.invaders.filter((x) => x.y >= 1)) {
      this.invaders = this.invaders.filter((x) => x !== v);
      this.damage(25, v.lane);
    }
    if (this.stats.over) return;
    const note = this.notes.push(f);
    if (note === null) return;
    const pc = ((note % 12) + 12) % 12;
    const scalePcs = this.o.intervals.map((i) => (this.o.rootPc + i) % 12);
    if (!scalePcs.includes(pc)) { this.damage(8); this.wrong('Out of the scale'); return; }
    // Advance the lowest invader whose next pattern note is this degree.
    const v = this.invaders.filter((x) => x.pcs[x.progress] === pc).sort((a, b) => b.y - a.y)[0];
    if (!v) { this.wrong(); return; }
    v.progress++;
    if (v.progress >= v.pcs.length) {
      this.invaders = this.invaders.filter((x) => x !== v);
      this.hit(80 + 40 * v.pcs.length + Math.round((1 - v.y) * 40), (v.lane + 0.5) / this.lanes, 0.08 + v.y * 0.76);
      if (this.stats.hits % 8 === 0) this.levelUp();
    }
  }

  private damage(n: number, lane?: number) {
    this.shield = Math.max(0, this.shield - n);
    this.stats.combo = 0;
    this.stats.misses++;
    this.events.push({ kind: 'miss', t: this.t, x: lane !== undefined ? (lane + 0.5) / this.lanes : 0.5, y: 0.88, text: `-${n}%` });
    if (this.shield <= 0) { this.stats.lives = 0; this.end(); }
  }

  private spawn() {
    const len = this.stats.level >= 5 && this.rand() < 0.35 ? 3 : this.stats.level >= 3 && this.rand() < 0.45 ? 2 : 1;
    const degrees: number[] = [];
    let d = Math.floor(this.rand() * this.o.intervals.length);
    for (let i = 0; i < len; i++) { degrees.push(d); d = (d + 1 + Math.floor(this.rand() * 2)) % this.o.intervals.length; }
    const pcs = degrees.map((i) => (this.o.rootPc + this.o.intervals[i]) % 12);
    const used = new Set(this.invaders.filter((x) => x.y < 0.25).map((x) => x.lane));
    let lane = Math.floor(this.rand() * this.lanes);
    for (let k = 0; k < this.lanes && used.has(lane); k++) lane = (lane + 1) % this.lanes;
    this.invaders.push({ id: this.nextId++, lane, y: 0, degrees, pcs, progress: 0, label: degrees.map((i) => this.o.labels[i]).join('-') });
  }
}

// ── Echo Flyer (dynamics) ────────────────────────────────────────────────

export interface EchoGate { id: number; x: number; center: number; gap: number; passed: boolean }

export interface EchoFlyerOptions {
  /** Level (RMS) of soft and hard playing, from calibration. */
  quiet: number;
  loud: number;
  seed?: number;
}

/** Map an RMS level to 0..1 between the calibrated soft and hard levels, in decibels. */
export function dynamicsHeight(level: number, quiet: number, loud: number): number {
  const db = (x: number) => 20 * Math.log10(Math.max(1e-5, x));
  const lo = db(Math.max(1e-4, quiet)), hi = db(Math.max(quiet * 1.5, loud));
  return Math.max(0, Math.min(1, (db(level) - lo) / (hi - lo)));
}

/**
 * Your picking volume sets the flyer's height (soft = low, hard = high); when you
 * stop, it glides down. Fly through the openings in the walls.
 */
export class EchoFlyer extends Engine {
  gates: EchoGate[] = [];
  height = 0.2;
  target = 0.2;
  readonly flyerX = 0.22;
  private nextId = 1;
  private spawnIn = 1.5;

  constructor(readonly o: EchoFlyerOptions) {
    super(o.seed ?? 1);
  }

  get speed() { return Math.min(0.42, 0.18 + (this.stats.level - 1) * 0.03); }

  protected advance(dt: number, f: ArcadeFrame) {
    const sounding = f.level > this.o.quiet * 0.5;
    this.target = sounding ? dynamicsHeight(f.level, this.o.quiet, this.o.loud) : Math.max(0, this.target - dt * 0.35);
    this.height += (this.target - this.height) * Math.min(1, dt * 6);
    this.spawnIn -= dt;
    if (this.spawnIn <= 0) {
      const gap = Math.max(0.22, 0.42 - (this.stats.level - 1) * 0.03);
      const prev = this.gates[this.gates.length - 1];
      let center = 0.15 + this.rand() * 0.7;
      if (prev && Math.abs(center - prev.center) < 0.25) center = prev.center < 0.5 ? Math.min(0.85, prev.center + 0.35) : Math.max(0.15, prev.center - 0.35);
      this.gates.push({ id: this.nextId++, x: 1.05, center, gap, passed: false });
      this.spawnIn = Math.max(1.6, 3.2 - (this.stats.level - 1) * 0.2);
    }
    for (const g of this.gates) {
      g.x -= this.speed * dt;
      if (!g.passed && g.x <= this.flyerX) {
        g.passed = true;
        if (Math.abs(this.height - g.center) <= g.gap / 2) {
          this.hit(100, this.flyerX, 1 - this.height);
          if (this.stats.hits % 6 === 0) this.levelUp();
        } else this.miss(this.flyerX, 1 - this.height, true, this.height > g.center ? 'Too loud' : 'Too soft');
      }
    }
    this.gates = this.gates.filter((g) => g.x > -0.1);
  }
}

// ── Chord Siege (chord changes) ──────────────────────────────────────────

export interface SiegeChord { name: string; pcs: number[] }
export interface Attacker { id: number; chord: SiegeChord; x: number; lane: number }

export interface ChordSiegeOptions {
  chords: SiegeChord[];
  seed?: number;
}

/** Attackers march toward the gate, each carrying a chord; strum that chord to stop the nearest one. */
export class ChordSiege extends Engine {
  attackers: Attacker[] = [];
  private nextId = 1;
  private spawnIn = 0.6;
  private strums = new StrumTracker();

  constructor(readonly o: ChordSiegeOptions) {
    super(o.seed ?? 1);
  }

  get marchTime() { return Math.max(4.5, 12 - (this.stats.level - 1) * 1.0); }
  get spawnEvery() { return Math.max(1.4, 3.4 - (this.stats.level - 1) * 0.25); }

  protected advance(dt: number, f: ArcadeFrame) {
    this.spawnIn -= dt;
    if (this.spawnIn <= 0 && this.attackers.length < 5) { this.spawn(); this.spawnIn = this.spawnEvery; }
    for (const a of this.attackers) a.x -= dt / this.marchTime;
    for (const a of this.attackers.filter((x) => x.x <= 0)) { this.attackers = this.attackers.filter((x) => x !== a); this.miss(0.11, 0.42 + a.lane * 0.2, true, a.chord.name); }
    if (this.stats.over) return;
    const c = this.strums.push(f);
    if (!c) return;
    const target = this.attackers.filter((a) => chromaHasChord(c, a.chord.pcs)).sort((a, b) => a.x - b.x)[0];
    if (target) {
      this.attackers = this.attackers.filter((x) => x !== target);
      this.hit(120 + Math.round(target.x * 60), 0.12 + target.x * 0.85, 0.42 + target.lane * 0.2, target.chord.name);
      if (this.stats.hits % 8 === 0) this.levelUp();
    } else this.wrong();
  }

  private spawn() {
    const prev = this.attackers[this.attackers.length - 1]?.chord.name;
    let chord = this.o.chords[Math.floor(this.rand() * this.o.chords.length)];
    // Prefer a change: a new chord each time when there is a choice.
    if (this.o.chords.length > 1 && chord.name === prev) chord = this.o.chords[(this.o.chords.indexOf(chord) + 1) % this.o.chords.length];
    this.attackers.push({ id: this.nextId++, chord, x: 1, lane: Math.floor(this.rand() * 3) });
  }
}

export type ArcadeEngine = FretHopper | SkipShot | ScaleSprint | ScaleGuardians | EchoFlyer | ChordSiege;
