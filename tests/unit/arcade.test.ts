import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ARCADE_MISSIONS, ChordSiege, EchoFlyer, FretHopper, NoteTracker, ScaleGuardians, ScaleSprint, SkipShot, StrumTracker,
  arcadeAccuracy, arcadeRank, chromaHasChord, dynamicsHeight, scaleRun,
  type ArcadeFrame,
} from '@gma/learning';

const STD = [40, 45, 50, 55, 59, 64];
const FPS = 30;

/** Frames for a sequence of plucks: each [midi | null, seconds]; level decays inside a note and drops between notes. */
function plucks(seq: [number | null, number][], start = 0): ArcadeFrame[] {
  const out: ArcadeFrame[] = [];
  let t = start;
  for (const [midi, dur] of seq) {
    const n = Math.round(dur * FPS);
    for (let i = 0; i < n; i++) {
      const silentGap = i >= n - 2; // short gap so the next pick is a new attack
      out.push({ t, midi: midi === null || silentGap ? null : midi, level: midi === null || silentGap ? 0.001 : 0.2 * Math.exp(-i / 40), chroma: null });
      t += 1 / FPS;
    }
  }
  return out;
}
const silence = (from: number, secs: number): ArcadeFrame[] => Array.from({ length: Math.round(secs * FPS) }, (_, i) => ({ t: from + i / FPS, midi: null, level: 0.001, chroma: null }));
const run = (e: { step: (f: ArcadeFrame) => unknown }, frames: ArcadeFrame[]) => { for (const f of frames) e.step(f); };

test('NoteTracker: one event per note; repeats need a re-pick', () => {
  const nt = new NoteTracker();
  const got: number[] = [];
  for (const f of plucks([[45, 0.5], [45, 0.5], [47, 0.5]])) { const n = nt.push(f); if (n !== null) got.push(n); }
  assert.deepEqual(got, [45, 45, 47]);
  // A held note does not repeat; a slight bend between semitones is ignored.
  const held = new NoteTracker();
  const h: number[] = [];
  for (let i = 0; i < 60; i++) { const n = held.push({ t: i / FPS, midi: 45 + (i > 30 ? 0.5 : 0.05), level: 0.2, chroma: null }); if (n !== null) h.push(n); }
  assert.deepEqual(h, [45]);
});

test('Fret Hopper: playing a target pops it; letting it escape costs a life', () => {
  const g = new FretHopper({ tuning: STD, strings: [1], fretMin: 0, fretMax: 0, seed: 3 });
  run(g, silence(0, 0.6));
  assert.equal(g.targets.length, 1);
  assert.equal(g.targets[0].midi, 45, 'open A');
  run(g, plucks([[45, 0.4]], 0.6));
  assert.equal(g.stats.hits, 1);
  assert.equal(g.targets.length, 0);
  assert.ok(g.stats.score >= 100);
  // Wrong notes do not pop targets.
  const w = new FretHopper({ tuning: STD, strings: [1], fretMin: 0, fretMax: 0, seed: 3 });
  run(w, silence(0, 0.6));
  run(w, plucks([[47, 0.4]], 0.6));
  assert.equal(w.stats.hits, 0);
  // Ignored targets escape after the cross time and cost lives until the game ends.
  const lazy = new FretHopper({ tuning: STD, strings: [0], fretMin: 3, fretMax: 3, seed: 1 });
  run(lazy, silence(0, 40));
  assert.equal(lazy.stats.lives, 0);
  assert.equal(lazy.stats.over, true);
});

test('Fret Hopper: shifts get wider as levels rise', () => {
  const g = new FretHopper({ tuning: STD, strings: [0], fretMin: 0, fretMax: 12, seed: 7 });
  g.stats.level = 4;
  const frets: number[] = [];
  for (let i = 0; i < 40; i++) { (g as unknown as { spawn: () => void }).spawn(); frets.push(g.targets[g.targets.length - 1].fret); if (g.targets.length > 3) g.targets.shift(); }
  const jumps = frets.slice(1).map((f, i) => Math.abs(f - frets[i]));
  assert.ok(jumps.filter((j) => j >= 4).length / jumps.length > 0.7, `mostly long shifts: ${jumps.join(',')}`);
});

test('Skip Shot: alternates non-adjacent strings on the beat and speeds up', () => {
  const g = new SkipShot({ tuning: STD, pairs: [[1, 3]], fret: 0, bpm: 60 });
  const strings = g.queue.slice(0, 4).map((q) => q.string);
  assert.deepEqual(strings, [1, 3, 1, 3]);
  // Play each target on its beat: A (45), G (55), A, G…
  const frames: ArcadeFrame[] = [...silence(0, 2.9)];
  for (let i = 0; i < 8; i++) frames.push(...plucks([[i % 2 ? 55 : 45, 1]], 2.9 + i));
  run(g, frames);
  assert.equal(g.stats.hits, 8);
  assert.equal(g.stats.misses, 0);
  assert.equal(g.bpm, 68, 'tempo rises after 8 clean hits');
  // Default pairs skip a string.
  assert.ok(new SkipShot({ tuning: STD }).pairs.every(([a, b]) => b - a === 2));
  // Five lives: five missed beats end the game, not three.
  const idle = new SkipShot({ tuning: STD, bpm: 60 });
  run(idle, silence(0, 6.6)); // beats at 3, 4, 5 and 6 s have passed
  assert.equal(idle.stats.lives, 1);
  assert.equal(idle.stats.over, false);
  run(idle, silence(6.6, 1));
  assert.equal(idle.stats.over, true);
});

test('scaleRun: a position from root to root and back', () => {
  // A minor pentatonic, frets 5–8: A2 C3 D3 E3 G3 A3 C4 D4 E4 G4 A4 C5 — run from A2 to A4 and back.
  const r = scaleRun(STD, 9, [0, 3, 5, 7, 10], 5, 8);
  assert.equal(r[0], 45);
  assert.equal(Math.max(...r), 69);
  assert.deepEqual(r.slice(0, 6), [45, 48, 50, 52, 55, 57]);
  assert.equal(r[r.length - 1], 48, 'comes back down to just above the start');
});

test('Scale Sprint: the next note boosts, others slow; the chaser catches the idle', () => {
  const runNotes = [45, 48, 50, 52, 55, 57];
  const g = new ScaleSprint({ run: runNotes, scalePcs: [9, 0, 2, 4, 7], headStart: 4 });
  run(g, plucks(runNotes.map((m) => [m, 0.3] as [number, number])));
  assert.equal(g.stats.hits, 6);
  assert.equal(g.laps, 1);
  assert.ok(g.distance > 10);
  const speed = g.speed;
  run(g, plucks([[46, 0.3]], 1.9)); // B♭: not in the scale
  assert.ok(g.speed < speed * 0.6, 'out-of-scale note halves the speed');
  const idle = new ScaleSprint({ run: runNotes, scalePcs: [9, 0, 2, 4, 7] });
  run(idle, silence(0, 30));
  assert.equal(idle.stats.over, true, 'caught');
});

test('Scale Guardians: degrees destroy invaders; out-of-scale notes cost shield', () => {
  const g = new ScaleGuardians({ rootPc: 9, intervals: [0, 3, 5, 7, 10], labels: ['1', 'b3', '4', '5', 'b7'], seed: 2 });
  run(g, silence(0, 0.9));
  assert.equal(g.invaders.length, 1);
  const pc = g.invaders[0].pcs[0];
  run(g, plucks([[48 + ((pc - 0 + 12) % 12), 0.4]], 0.9));
  assert.equal(g.stats.hits, 1);
  assert.equal(g.invaders.length, 0);
  run(g, plucks([[46, 0.4]], 1.4)); // B♭: outside A minor pentatonic
  assert.equal(g.shield, 92);
  // Patterns from level 3: every note in order is needed.
  const p = new ScaleGuardians({ rootPc: 0, intervals: [0, 2, 4, 5, 7, 9, 11], labels: ['1', '2', '3', '4', '5', '6', '7'], seed: 5 });
  p.stats.level = 6;
  for (let i = 0; i < 20; i++) (p as unknown as { spawn: () => void }).spawn();
  assert.ok(p.invaders.some((v) => v.pcs.length > 1), 'multi-note patterns appear');
});

test('Echo Flyer: volume sets height; the openings demand soft and loud playing', () => {
  assert.equal(dynamicsHeight(0.01, 0.01, 0.2), 0);
  assert.equal(dynamicsHeight(0.2, 0.01, 0.2), 1);
  assert.ok(Math.abs(dynamicsHeight(Math.sqrt(0.01 * 0.2), 0.01, 0.2) - 0.5) < 1e-9, 'midpoint in decibels');
  const g = new EchoFlyer({ quiet: 0.01, loud: 0.2, seed: 4 });
  // Follow each opening's centre with the matching level: never miss.
  for (let i = 0; i < 30 * 40; i++) {
    const t = i / 30;
    const next = g.gates.find((x) => !x.passed);
    const want = next ? next.center : 0.5;
    const level = Math.pow(10, (Math.log10(0.01) + want * (Math.log10(0.2) - Math.log10(0.01))));
    g.step({ t, midi: null, level, chroma: null });
  }
  assert.ok(g.stats.hits >= 8, `passed ${g.stats.hits}`);
  assert.equal(g.stats.misses, 0);
  const silent = new EchoFlyer({ quiet: 0.01, loud: 0.2, seed: 4 });
  run(silent, silence(0, 60));
  assert.equal(silent.stats.over, true, 'silence sinks the flyer into the walls');
});

const chroma = (pcs: number[], others = 0.05) => Array.from({ length: 12 }, (_, i) => (pcs.includes(i) ? 1 : others));

test('Chord Siege: strum the attacker’s chord; one zap per strum', () => {
  assert.equal(chromaHasChord(chroma([0, 4, 7]), [0, 4, 7]), true);
  assert.equal(chromaHasChord(chroma([0, 4]), [0, 4, 7]), true, 'one tone of a triad may be missing');
  assert.equal(chromaHasChord(chroma([2, 7, 11]), [0, 4, 7]), false);
  assert.equal(chromaHasChord(chroma([0, 4, 7], 0.9), [0, 4, 7]), false, 'noise everywhere is not a chord');
  const C = { name: 'C', pcs: [0, 4, 7] }, G = { name: 'G', pcs: [7, 11, 2] };
  const g = new ChordSiege({ chords: [C, G], seed: 1 });
  const strum = (t0: number, pcs: number[]) => Array.from({ length: 15 }, (_, i) => ({ t: t0 + i / FPS, midi: null, level: i === 0 ? 0.001 : 0.3 * Math.exp(-i / 20), chroma: chroma(pcs) }));
  run(g, silence(0, 0.7));
  const first = g.attackers[0].chord;
  run(g, strum(0.7, first.pcs));
  assert.equal(g.stats.hits, 1);
  run(g, strum(1.3, [5, 9, 0])); // F: nobody carries it
  assert.equal(g.stats.hits, 1);
  // A held chord (no new strum) cannot zap twice.
  const st = new StrumTracker();
  let fired = 0;
  for (let i = 0; i < 60; i++) if (st.push({ t: i / FPS, midi: null, level: i === 0 ? 0.001 : 0.3, chroma: chroma([0, 4, 7]) })) fired++;
  assert.equal(fired, 1);
  // Attackers that reach the gate cost lives.
  const idle = new ChordSiege({ chords: [C], seed: 1 });
  run(idle, silence(0, 60));
  assert.equal(idle.stats.over, true);
});

test('Arcade progression: ranks, accuracy, and missions', () => {
  assert.equal(arcadeRank('fret-hopper', 500), 'D');
  assert.equal(arcadeRank('fret-hopper', 1200), 'C');
  assert.equal(arcadeRank('fret-hopper', 3500), 'B');
  assert.equal(arcadeRank('fret-hopper', 7000), 'A');
  assert.equal(arcadeRank('fret-hopper', 15000), 'S');
  assert.equal(arcadeAccuracy({ hits: 18, misses: 2 }), 90);
  assert.equal(arcadeAccuracy({ hits: 0, misses: 0 }), 0);
  const sampleStats = { score: 7000, combo: 0, bestCombo: 18, hits: 30, misses: 2, lives: 0, level: 4, over: true };
  assert.equal(ARCADE_MISSIONS['fret-hopper'].filter((m) => m.check(sampleStats)).length, 3);
});
