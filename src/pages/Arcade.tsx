/**
 * Arcade: technique mini-games played with a real guitar through the microphone
 * (shifting, string skipping, scale runs, scale positions, dynamics, chord changes).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  LuArrowLeft, LuCar, LuCastle, LuCrosshair, LuHeart, LuMic, LuPause, LuPlane, LuPlay, LuRotateCcw, LuShield, LuTarget, LuTrophy, LuX,
} from 'react-icons/lu';
import {
  ChordSiege, EchoFlyer, FretHopper, ScaleGuardians, ScaleSprint, SkipShot, scaleRun,
  type ArcadeEngine, type ArcadeGameId, type ArcadeStats, type SiegeChord,
} from '@gma/learning';
import { yin, chroma as chromaOf } from '@gma/audio';
import { intervalToken, parseChordSymbol, scaleIntervals, pitchClassToName, type Tuning } from '@gma/theory';
import { useActiveTuning, useStudent } from '@/lib/hooks';
import { MicInput, micErrorMessage, type MicError } from '@/lib/audio';
import { navigate, useDocumentTitle, useLocation } from '@/lib/router';
import { cx } from '@/lib/core';
import { Badge, Button, Callout, Card, Field, PageHeader, Segmented, Select, Stepper } from '@/components/ui';
import { Fretboard, type FretMark } from '@/components/music';
import {
  Fx, drawChordSiege, drawEchoFlyer, drawFretHopper, drawScaleGuardians, drawScaleSprint, drawSkipShot, stringName,
} from '@/components/arcade-render';

interface GameInfo { id: ArcadeGameId; title: string; skill: string; blurb: string; icon: ReactNode; tint: string }

const GAMES: GameInfo[] = [
  { id: 'fret-hopper', title: 'Fret Hopper', skill: 'Shifting', blurb: 'Lanterns drift along the strings. Play each one’s fret before it gets away: the neck gets wider and the shifts longer as you level up.', icon: <LuTarget size={22} />, tint: 'from-[#2b2f7a] to-[#130f33]' },
  { id: 'skip-shot', title: 'Skip Shot', skill: 'String skipping', blurb: 'Bottles line up on two strings that are not neighbours. Hit each one on the beat; every clean round the tempo goes up.', icon: <LuCrosshair size={22} />, tint: 'from-[#6b3a1f] to-[#2a1810]' },
  { id: 'scale-sprint', title: 'Scale Sprint', skill: 'Scale runs', blurb: 'Run a scale position up and down. Each right note is a burst of speed, wrong notes slow you down, and someone is gaining on you.', icon: <LuCar size={22} />, tint: 'from-[#ff7a59] to-[#2b1450]' },
  { id: 'scale-guardians', title: 'Scale Guardians', skill: 'Scale positions', blurb: 'Invaders carry scale degrees. Play that degree anywhere to stop them; later ones need short patterns. Notes outside the scale cost shield.', icon: <LuShield size={22} />, tint: 'from-[#1d2a6b] to-[#050816]' },
  { id: 'echo-flyer', title: 'Echo Flyer', skill: 'Dynamics', blurb: 'How hard you pick sets how high you fly. Glide through the openings: soft for low ones, loud for high ones.', icon: <LuPlane size={22} />, tint: 'from-[#1f6a8c] to-[#0a1626]' },
  { id: 'chord-siege', title: 'Chord Siege', skill: 'Chord changes', blurb: 'Hooded attackers march on the gate, each carrying a chord. Strum it to send them packing; keep up as they come faster.', icon: <LuCastle size={22} />, tint: 'from-[#3b2463] to-[#0b1a14]' },
];

const BEST_KEY = 'gma.arcade.best';
const SETTINGS_KEY = 'gma.arcade.settings';
const DYN_KEY = 'gma.arcade.dynamics';
const readJson = <T,>(k: string, fb: T): T => { try { const v = localStorage.getItem(k); return v ? { ...fb, ...JSON.parse(v) } : fb; } catch { return fb; } };
const writeJson = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* not persisted */ } };

interface Settings {
  hopStrings: number[]; hopFretMin: number; hopFretMax: number;
  skipPair: string; skipFrets: 'open' | 'mixed'; skipBpm: number;
  scaleRoot: number; scaleId: string; sprintFret: number;
  chords: string[];
}
const DEFAULTS: Settings = {
  hopStrings: [0, 1, 2, 3, 4, 5], hopFretMin: 0, hopFretMax: 5,
  skipPair: 'all', skipFrets: 'open', skipBpm: 60,
  scaleRoot: 9, scaleId: 'minor-pentatonic', sprintFret: 5,
  chords: ['G', 'C', 'D', 'Em'],
};
const SCALE_CHOICES = [
  { value: 'minor-pentatonic', label: 'Minor pentatonic' }, { value: 'major-pentatonic', label: 'Major pentatonic' },
  { value: 'blues', label: 'Blues' }, { value: 'major', label: 'Major' }, { value: 'aeolian', label: 'Natural minor' },
];
const CHORD_CHOICES = ['E', 'A', 'D', 'G', 'C', 'F', 'Em', 'Am', 'Dm', 'E7', 'A7', 'D7', 'G7', 'B7', 'Cmaj7', 'Fmaj7', 'E5', 'A5'];

const chordOf = (name: string): SiegeChord | null => { const c = parseChordSymbol(name); return c ? { name, pcs: c.pcs } : null; };

export function ArcadePage() {
  useDocumentTitle('Arcade');
  const { query } = useLocation();
  const game = GAMES.find((g) => g.id === query.get('game'));
  const [best, setBest] = useState<Record<string, number>>(() => readJson(BEST_KEY, {}));
  const saveBest = (id: string, score: number) => setBest((b) => { if (score <= (b[id] ?? 0)) return b; const n = { ...b, [id]: score }; writeJson(BEST_KEY, n); return n; });
  if (game) return <GameView info={game} best={best[game.id] ?? 0} onScore={(s) => saveBest(game.id, s)} />;
  return (
    <div>
      <PageHeader eyebrow="Play" title="Arcade" subtitle="Mini-games that drill one technique each. Your guitar is the controller: play into the microphone (or through your interface) and chase high scores." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="arcade-games">
        {GAMES.map((g) => (
          <button key={g.id} type="button" onClick={() => navigate(`/arcade?game=${g.id}`)} data-testid={`arcade-${g.id}`}
            className="group overflow-hidden rounded-2xl border border-ink-700 bg-ink-850 text-left transition-transform hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-400">
            <div className={cx('relative flex h-28 items-end bg-gradient-to-br p-4', g.tint)}>
              <span className="absolute right-4 top-4 grid size-11 place-items-center rounded-xl bg-white/10 text-white">{g.icon}</span>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-white/70">{g.skill}</div>
                <div className="text-xl font-bold text-white">{g.title}</div>
              </div>
            </div>
            <div className="p-4">
              <p className="text-sm text-ink-300">{g.blurb}</p>
              <div className="mt-3 flex items-center gap-2 text-xs text-ink-400">
                <LuTrophy size={13} className="text-warn-400" /> {best[g.id] ? <span className="font-semibold text-ink-100">Best {best[g.id].toLocaleString()}</span> : 'No score yet'}
              </div>
            </div>
          </button>
        ))}
      </div>
      <p className="mt-6 text-xs text-ink-400">Tip: tune up first, play close to the microphone and mute the strings you are not playing. Headphones are not needed: the games make no sound of their own.</p>
    </div>
  );
}

// ── One game: settings, then the stage ───────────────────────────────────

function GameView({ info, best, onScore }: { info: GameInfo; best: number; onScore: (s: number) => void }) {
  const tuning = useActiveTuning();
  const s = useStudent();
  const flats = s.profile.noteNames === 'flats';
  const [cfg, setCfg] = useState<Settings>(() => readJson(SETTINGS_KEY, DEFAULTS));
  const set = (p: Partial<Settings>) => setCfg((c) => { const n = { ...c, ...p }; writeJson(SETTINGS_KEY, n); return n; });
  const [dyn, setDyn] = useState<{ quiet: number; loud: number } | null>(() => { const d = readJson<{ quiet: number; loud: number } | null>(DYN_KEY, null); return d && d.loud > d.quiet ? d : null; });
  const [playing, setPlaying] = useState(false);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e9));
  const strings = tuning.strings;

  const scale = useMemo(() => {
    const ivs = scaleIntervals(cfg.scaleId);
    return { intervals: ivs.map((i) => i.semitones % 12), labels: ivs.map((i) => intervalToken(i)) };
  }, [cfg.scaleId]);
  const span = scale.intervals.length > 5 ? 4 : 3;
  const run = useMemo(() => scaleRun(strings, cfg.scaleRoot, scale.intervals, cfg.sprintFret, cfg.sprintFret + span), [strings, cfg.scaleRoot, scale.intervals, cfg.sprintFret, span]);
  const pairs = useMemo(() => strings.slice(0, -2).map((_, i) => [i, i + 2] as [number, number]), [strings]);
  const chords = useMemo(() => cfg.chords.map(chordOf).filter((c): c is SiegeChord => !!c), [cfg.chords]);

  const make = (): ArcadeEngine => {
    switch (info.id) {
      case 'fret-hopper': return new FretHopper({ tuning: strings, strings: cfg.hopStrings.filter((x) => x < strings.length), fretMin: cfg.hopFretMin, fretMax: cfg.hopFretMax, seed });
      case 'skip-shot': return new SkipShot({ tuning: strings, pairs: cfg.skipPair === 'all' ? pairs : [pairs[Number(cfg.skipPair)] ?? pairs[0]], fret: cfg.skipFrets === 'open' ? 0 : 'mixed', bpm: cfg.skipBpm, seed });
      case 'scale-sprint': return new ScaleSprint({ run, scalePcs: scale.intervals.map((i) => (cfg.scaleRoot + i) % 12), seed });
      case 'scale-guardians': return new ScaleGuardians({ rootPc: cfg.scaleRoot, intervals: scale.intervals, labels: scale.labels, seed });
      case 'echo-flyer': return new EchoFlyer({ quiet: dyn?.quiet ?? 0.01, loud: dyn?.loud ?? 0.15, seed });
      case 'chord-siege': return new ChordSiege({ chords: chords.length ? chords : [chordOf('G')!], seed });
    }
  };

  const keyName = `${pitchClassToName(cfg.scaleRoot, flats)} ${SCALE_CHOICES.find((x) => x.value === cfg.scaleId)?.label.toLowerCase()}`;
  const ready = info.id !== 'chord-siege' || chords.length > 0;

  if (playing) {
    return <Stage info={info} make={make} tuning={strings} flats={flats} best={best}
      onExit={() => setPlaying(false)} onAgain={() => setSeed((x) => x + 1)} onScore={onScore} />;
  }

  return (
    <div>
      <PageHeader eyebrow={`Arcade · ${info.skill}`} title={info.title} subtitle={info.blurb}
        actions={<Button variant="ghost" onClick={() => navigate('/arcade')}><LuArrowLeft size={14} /> All games</Button>} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card title="Set up">
          <div className="grid gap-4">
            {info.id === 'fret-hopper' && (
              <>
                <Field label="Strings" hint="Practise the whole neck, or focus on a few strings.">
                  <div className="flex flex-wrap gap-1.5">
                    {[...strings.keys()].reverse().map((i) => (
                      <button key={i} type="button" aria-pressed={cfg.hopStrings.includes(i)} onClick={() => set({ hopStrings: cfg.hopStrings.includes(i) ? cfg.hopStrings.filter((x) => x !== i) : [...cfg.hopStrings, i] })}
                        className={cx('min-w-10 rounded-lg px-3 py-1.5 text-sm font-semibold', cfg.hopStrings.includes(i) ? 'bg-accent-500/20 text-accent-200 ring-1 ring-accent-400/60' : 'bg-ink-800 text-ink-400')}>
                        {stringName(strings[i], i, strings)}
                      </button>
                    ))}
                  </div>
                </Field>
                <div className="flex flex-wrap gap-4">
                  <Field label="Lowest fret"><Stepper value={cfg.hopFretMin} onChange={(v) => set({ hopFretMin: v, hopFretMax: Math.max(v, cfg.hopFretMax) })} min={0} max={15} label="Lowest fret" /></Field>
                  <Field label="Highest fret"><Stepper value={cfg.hopFretMax} onChange={(v) => set({ hopFretMax: v, hopFretMin: Math.min(v, cfg.hopFretMin) })} min={0} max={17} label="Highest fret" /></Field>
                </div>
              </>
            )}
            {info.id === 'skip-shot' && (
              <>
                <Field label="String pair" hint="Targets alternate between two strings with one string in between.">
                  <Select value={cfg.skipPair} onChange={(v) => set({ skipPair: v })} aria-label="String pair"
                    options={[{ value: 'all', label: 'All pairs (changes every 8 hits)' }, ...pairs.map(([a, b], i) => ({ value: String(i), label: `${stringName(strings[a], a, strings)} and ${stringName(strings[b], b, strings)}` }))]} />
                </Field>
                <Field label="Frets"><Segmented size="sm" value={cfg.skipFrets} onChange={(v) => set({ skipFrets: v })} aria-label="Frets" options={[{ value: 'open', label: 'Open strings' }, { value: 'mixed', label: 'Frets 0–5' }]} /></Field>
                <Field label="Starting tempo"><Stepper value={cfg.skipBpm} onChange={(v) => set({ skipBpm: v })} min={40} max={160} step={4} suffix="bpm" label="Starting tempo" /></Field>
              </>
            )}
            {(info.id === 'scale-sprint' || info.id === 'scale-guardians') && (
              <>
                <div className="flex flex-wrap gap-4">
                  <Field label="Key"><Select value={String(cfg.scaleRoot)} onChange={(v) => set({ scaleRoot: Number(v) })} aria-label="Key" options={[...Array(12).keys()].map((pc) => ({ value: String(pc), label: pitchClassToName(pc, flats) }))} /></Field>
                  <Field label="Scale"><Select value={cfg.scaleId} onChange={(v) => set({ scaleId: v })} aria-label="Scale" options={SCALE_CHOICES} /></Field>
                  {info.id === 'scale-sprint' && <Field label="Position starts at fret"><Stepper value={cfg.sprintFret} onChange={(v) => set({ sprintFret: v })} min={0} max={15} label="Position fret" /></Field>}
                </div>
                <ScaleMap tuning={tuning} rootPc={cfg.scaleRoot} intervals={scale.intervals} labels={scale.labels}
                  window={info.id === 'scale-sprint' ? [cfg.sprintFret, cfg.sprintFret + span] : undefined} />
                <p className="text-xs text-ink-400">{info.id === 'scale-sprint'
                  ? `The run: ${run.length} notes of ${keyName}, from the lowest root in this position up to the highest and back.`
                  : `Invaders carry degrees of ${keyName}. Any octave counts.`}</p>
              </>
            )}
            {info.id === 'echo-flyer' && <Calibrate value={dyn} onChange={(d) => { setDyn(d); writeJson(DYN_KEY, d); }} />}
            {info.id === 'chord-siege' && (
              <Field label="Chords" hint="Attackers carry these chords. Pick the changes you want to drill.">
                <div className="flex flex-wrap gap-1.5" data-testid="siege-chords">
                  {CHORD_CHOICES.map((c) => (
                    <button key={c} type="button" aria-pressed={cfg.chords.includes(c)} onClick={() => set({ chords: cfg.chords.includes(c) ? cfg.chords.filter((x) => x !== c) : [...cfg.chords, c] })}
                      className={cx('min-w-12 rounded-lg px-3 py-1.5 text-sm font-semibold', cfg.chords.includes(c) ? 'bg-accent-500/20 text-accent-200 ring-1 ring-accent-400/60' : 'bg-ink-800 text-ink-400')}>{c}</button>
                  ))}
                </div>
              </Field>
            )}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button variant="primary" size="lg" disabled={!ready || (info.id === 'fret-hopper' && !cfg.hopStrings.length)} onClick={() => setPlaying(true)} data-testid="arcade-start"><LuPlay size={18} /> Start</Button>
              {info.id === 'echo-flyer' && !dyn && <span className="text-xs text-ink-400">Calibrate first for the best feel (defaults are used otherwise).</span>}
            </div>
          </div>
        </Card>
        <Card title="How to play">
          <div className="space-y-3 text-sm text-ink-300">
            <HowTo id={info.id} />
            <div className="flex items-center gap-2 rounded-xl bg-ink-800 px-3 py-2 text-xs"><LuTrophy size={14} className="text-warn-400" /> Best: <b className="text-ink-50" data-testid="arcade-best">{best ? best.toLocaleString() : '–'}</b></div>
          </div>
        </Card>
      </div>
    </div>
  );
}

function HowTo({ id }: { id: ArcadeGameId }) {
  const t: Record<ArcadeGameId, string[]> = {
    'fret-hopper': ['Each lantern shows a fret on its string. Play that note before the lantern reaches the dashed line.', 'Every 10 hits the lanterns speed up and the jumps between them get longer.', 'Combos of 10, 20 and 30 multiply your points.'],
    'skip-shot': ['One bottle per beat, alternating between two strings that skip one in between.', 'Hit it while the gold ring closes: on the beat is Perfect.', 'Eight clean hits raise the tempo by 8 bpm. A missed beat costs a life.'],
    'scale-sprint': ['Play the highlighted note: the run goes up the position and back down.', 'Right note: a burst of speed. In-scale but not next: you lose a little. Out of the scale: you lose a lot.', 'The chaser speeds up over time. Each full lap is a level.'],
    'scale-guardians': ['Each invader shows a scale degree (1 is the root). Play that degree in any octave to stop it.', 'From level 3, some show a pattern like 1-b3-4: play the notes in order.', 'Invaders that land and notes outside the scale cost shield.'],
    'echo-flyer': ['Pick softly to fly low, harder to fly high. Stop and the flyer glides down.', 'Steady, controlled picking is the trick: aim for the middle of each opening.', 'Calibrate once with your guitar and amp so soft and loud match how you play.'],
    'chord-siege': ['Each attacker carries a chord name. Strum that chord to stop the closest one carrying it.', 'Let the strum ring: one strum stops one attacker.', 'Attackers come faster every 8 hits. Three that reach the gate end the game.'],
  };
  return <ul className="list-disc space-y-1.5 pl-5">{t[id].map((x) => <li key={x}>{x}</li>)}</ul>;
}

function ScaleMap({ tuning, rootPc, intervals, labels, window }: { tuning: Tuning; rootPc: number; intervals: number[]; labels: string[]; window?: [number, number] }) {
  const marks: FretMark[] = [];
  const lo = window ? window[0] : 0, hi = window ? window[1] : 12;
  tuning.strings.forEach((open, s) => {
    for (let f = lo; f <= hi; f++) {
      const iv = intervals.findIndex((i) => (rootPc + i) % 12 === (open + f) % 12);
      if (iv >= 0) marks.push({ string: s, fret: f, tone: iv === 0 ? 'root' : 'tone', label: labels[iv] });
    }
  });
  return <Fretboard tuning={tuning} minFret={window ? Math.max(0, lo - 1) : 0} maxFret={window ? hi + 1 : 12} marks={marks} testId="arcade-scale-map" />;
}

/** Two short measurements of soft and hard picking for Echo Flyer. */
function Calibrate({ value, onChange }: { value: { quiet: number; loud: number } | null; onChange: (d: { quiet: number; loud: number }) => void }) {
  const [phase, setPhase] = useState<'idle' | 'quiet' | 'loud'>('idle');
  const [levels, setLevels] = useState<{ quiet?: number; loud?: number }>({});
  const [err, setErr] = useState<MicError | null>(null);
  const measure = async (which: 'quiet' | 'loud') => {
    setErr(null);
    const mic = new MicInput();
    const r = await mic.start(2048);
    if (!r.ok) { setErr(r.error); return; }
    setPhase(which);
    const samples: number[] = [];
    const t0 = performance.now();
    await new Promise<void>((done) => {
      const tick = () => {
        const buf = mic.read();
        if (buf) { let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]; samples.push(Math.sqrt(s / buf.length)); }
        if (performance.now() - t0 < 3000) requestAnimationFrame(tick); else done();
      };
      tick();
    });
    mic.stop();
    // Typical playing level: the median of the louder half (ignores gaps between notes).
    const sorted = samples.filter((x) => x > 0.002).sort((a, b) => a - b);
    const top = sorted.slice(Math.floor(sorted.length / 2));
    const lvl = top.length ? top[Math.floor(top.length / 2)] : 0.01;
    const next = { ...levels, [which]: lvl };
    setLevels(next);
    setPhase('idle');
    if (next.quiet && next.loud) onChange({ quiet: Math.min(next.quiet, next.loud * 0.6), loud: Math.max(next.loud, next.quiet * 1.6) });
  };
  return (
    <Field label="Calibrate your dynamics" hint="Three seconds each: keep picking single notes softly, then hard.">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void measure('quiet')} disabled={phase !== 'idle'}>{phase === 'quiet' ? 'Listening… pick softly' : '1. Soft'}</Button>
        <Button onClick={() => void measure('loud')} disabled={phase !== 'idle'}>{phase === 'loud' ? 'Listening… pick hard' : '2. Loud'}</Button>
        {value && <Badge tone="ok">Calibrated</Badge>}
      </div>
      {err && <div className="mt-2"><Callout tone="warn" title="Microphone unavailable">{micErrorMessage(err)}</Callout></div>}
    </Field>
  );
}

// ── Stage ────────────────────────────────────────────────────────────────

function Stage({ info, make, tuning, flats, best, onExit, onAgain, onScore }: {
  info: GameInfo; make: () => ArcadeEngine; tuning: number[]; flats: boolean; best: number;
  onExit: () => void; onAgain: () => void; onScore: (s: number) => void;
}) {
  const s = useStudent();
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [round, setRound] = useState(0);
  const [hud, setHud] = useState<ArcadeStats & { extra?: string }>(() => make().stats);
  const [paused, setPaused] = useState(false);
  const [countdown, setCountdown] = useState(3);
  const [micError, setMicError] = useState<MicError | null>(null);
  const [result, setResult] = useState<(ArcadeStats & { newBest: boolean }) | null>(null);
  const pausedRef = useRef(false);
  pausedRef.current = paused;

  useEffect(() => {
    const engine = make();
    const fx = new Fx();
    const mic = new MicInput();
    let raf = 0, alive = true, frame = 0;
    let gameT = 0, last = performance.now(), startAt = performance.now() + 3000, lastHud = 0, ended = false;
    setResult(null); setCountdown(3); setPaused(false); setHud({ ...engine.stats });
    const minHz = (440 * Math.pow(2, (Math.min(...tuning) - 69) / 12)) * 0.8;
    void mic.start(4096).then((r) => { if (!r.ok && alive) setMicError(r.error); });

    const loop = (now: number) => {
      if (!alive) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const cv = canvas.current;
      const g = cv?.getContext('2d');
      if (cv && g) {
        const W = cv.clientWidth, H = cv.clientHeight, dpr = window.devicePixelRatio || 1;
        if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        const cd = Math.ceil((startAt - now) / 1000);
        if (cd > 0) setCountdown((c) => (c !== cd ? cd : c));
        else if (!pausedRef.current && !ended) {
          setCountdown((c) => (c !== 0 ? 0 : c));
          gameT += dt;
          // Analyse the microphone: level, pitch, and (for chords) chroma.
          let level = 0, midi: number | null = null;
          let ch: Float32Array | null = null;
          const buf = mic.read();
          if (buf) {
            const tail = buf.subarray(buf.length - 2048);
            let sum = 0;
            for (let i = 0; i < tail.length; i++) sum += tail[i] * tail[i];
            level = Math.sqrt(sum / tail.length);
            if (info.id !== 'chord-siege' && info.id !== 'echo-flyer' && level > 0.004) {
              const est = yin(tail, mic.sampleRate, { minFreq: minHz, maxFreq: 1500 });
              if (est && est.probability > 0.75) midi = 69 + 12 * Math.log2(est.freq / s.profile.a4);
            }
            if (info.id === 'chord-siege' && level > 0.004 && ++frame % 2 === 0) ch = chromaOf(buf, mic.sampleRate, { a4: s.profile.a4 });
          }
          for (const ev of engine.step({ t: gameT, midi, level, chroma: ch })) fx.add(ev, { x: 0.5, y: 0.5 });
          if (engine.stats.over) {
            ended = true;
            const st = { ...engine.stats };
            const newBest = st.score > best && st.score > 0;
            onScore(st.score);
            setResult({ ...st, newBest });
          }
        }
        const oy = fx.offset(H);
        g.save();
        g.translate(0, oy);
        switch (info.id) {
          case 'fret-hopper': drawFretHopper(g, W, H, engine as FretHopper, tuning, gameT, flats); break;
          case 'skip-shot': drawSkipShot(g, W, H, engine as SkipShot, tuning, gameT); break;
          case 'scale-sprint': drawScaleSprint(g, W, H, engine as ScaleSprint, gameT, flats); break;
          case 'scale-guardians': drawScaleGuardians(g, W, H, engine as ScaleGuardians, gameT); break;
          case 'echo-flyer': drawEchoFlyer(g, W, H, engine as EchoFlyer, gameT); break;
          case 'chord-siege': drawChordSiege(g, W, H, engine as ChordSiege, gameT); break;
        }
        fx.draw(g, W, H, pausedRef.current ? 0 : dt);
        g.restore();
        if (now - lastHud > 100) {
          lastHud = now;
          const extra = engine instanceof ScaleGuardians ? `shield ${Math.round(engine.shield)}%` : engine instanceof ScaleSprint ? `lead ${Math.max(0, Math.round(engine.gap))} m` : undefined;
          setHud({ ...engine.stats, extra });
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { alive = false; cancelAnimationFrame(raf); mic.stop(); };
  }, [round]);

  const again = () => { onAgain(); setRound((r) => r + 1); };
  const showLives = !(info.id === 'scale-sprint' || info.id === 'scale-guardians');

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0b0a18]" data-testid="arcade-stage">
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-white">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-white/70">{info.title}</span>
          <span className="text-2xl font-bold tabular-nums" data-testid="arcade-score">{hud.score.toLocaleString()}</span>
          {hud.combo >= 2 && <Badge tone="warn">{hud.combo} combo{hud.combo >= 10 ? ` · ×${hud.combo >= 30 ? 4 : hud.combo >= 20 ? 3 : 2}` : ''}</Badge>}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-white/60">Level {hud.level}</span>
          {hud.extra && <span className="text-xs font-semibold text-white/80" data-testid="arcade-extra">{hud.extra}</span>}
          {showLives && <span className="flex items-center gap-0.5 text-[#ff6b8b]" aria-label={`${hud.lives} lives`}>{Array.from({ length: Math.max(0, hud.lives) }, (_, i) => <LuHeart key={i} size={16} />)}</span>}
          <span className="hidden text-xs text-white/50 sm:inline" data-testid="arcade-hits">{hud.hits} hits</span>
          <Button size="sm" onClick={() => setPaused((p) => !p)} disabled={!!result} aria-label={paused ? 'Resume' : 'Pause'}>{paused ? <LuPlay size={14} /> : <LuPause size={14} />}</Button>
          <Button size="sm" onClick={onExit} aria-label="Exit" data-testid="arcade-exit"><LuX size={14} /></Button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <canvas ref={canvas} className="absolute inset-0 h-full w-full" data-testid="arcade-canvas" />
        {micError && (
          <div className="absolute inset-x-0 top-4 mx-auto max-w-lg px-4"><Callout tone="warn" title="Microphone unavailable">{micErrorMessage(micError)} The game runs, but it cannot hear you.</Callout></div>
        )}
        {countdown > 0 && !result && <div className="pointer-events-none absolute inset-0 grid place-items-center text-7xl font-black text-white/90">{countdown}</div>}
        {paused && !result && <div className="absolute inset-0 grid place-items-center bg-black/50 text-3xl font-bold text-white">Paused</div>}
        {result && (
          <div className="absolute inset-0 grid place-items-center bg-black/60 p-4" data-testid="arcade-over">
            <div className="w-full max-w-sm rounded-2xl border border-ink-700 bg-ink-900 p-6 text-center shadow-2xl">
              <div className="text-sm font-semibold uppercase tracking-wider text-ink-400">Game over</div>
              <div className="mt-2 text-5xl font-black text-ink-50 tabular-nums">{result.score.toLocaleString()}</div>
              {result.newBest ? <Badge tone="warn" className="mt-2"><LuTrophy size={12} /> New best!</Badge> : <div className="mt-2 text-xs text-ink-400">Best {Math.max(best, result.score).toLocaleString()}</div>}
              <div className="mt-5 grid grid-cols-3 gap-2 text-sm">
                <div className="rounded-xl bg-ink-800 p-2"><div className="text-lg font-bold text-ink-50">{result.hits}</div><div className="text-[11px] text-ink-400">hits</div></div>
                <div className="rounded-xl bg-ink-800 p-2"><div className="text-lg font-bold text-ink-50">{result.bestCombo}</div><div className="text-[11px] text-ink-400">best combo</div></div>
                <div className="rounded-xl bg-ink-800 p-2"><div className="text-lg font-bold text-ink-50">{result.level}</div><div className="text-[11px] text-ink-400">level</div></div>
              </div>
              <div className="mt-6 flex justify-center gap-2">
                <Button variant="primary" onClick={again} data-testid="arcade-again"><LuRotateCcw size={14} /> Play again</Button>
                <Button onClick={onExit}>Settings</Button>
              </div>
            </div>
          </div>
        )}
      </div>
      <div className="flex items-center justify-center gap-2 px-4 py-2 text-[11px] text-white/45"><LuMic size={12} /> Listening through {micError ? 'nothing (microphone unavailable)' : 'your microphone / interface'}</div>
    </div>
  );
}

