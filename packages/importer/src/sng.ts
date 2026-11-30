/**
 * Rocksmith 2014 binary chart (.sng) decryptor and parser.
 * Converts encrypted PC/Mac .sng files into PlaySong objects (and timed lyrics) for Play mode.
 */
import { bendFromCurve, lyricFromRocksmith, type PlaySong, type SongEvent, type SongLyric, type SongNote, type Technique } from '@gma/notation';
import { inflate } from './bytes';
import { decryptRs2014SngPayload } from './rs2014-crypto';
import { stemOf } from './paths';

const GUITAR_STD = [40, 45, 50, 55, 59, 64];
const BASS_STD = [28, 33, 38, 43];
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

function tuningName(strings: number[], bass: boolean): string {
  const std = bass ? BASS_STD : GUITAR_STD;
  const off = strings.map((m, i) => m - std[i]);
  if (off.every((o) => o === 0)) return bass ? 'Bass E Standard' : 'E Standard';
  if (off.every((o) => o === off[0])) return `${NAMES[((40 + off[0]) % 12 + 12) % 12]} Standard`;
  if (off[0] === off[1] - 2 && off.slice(1).every((o) => o === off[1])) return `Drop ${NAMES[((strings[0]) % 12 + 12) % 12]}`;
  return strings.map((m) => NAMES[(m % 12 + 12) % 12]).join(' ');
}

function prettySection(s: string): string {
  const t = s.replace(/[_-]+/g, ' ').replace(/\d+$/, '').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : 'Section';
}

function arrangementFromPath(path: string): { arrangement: string; isBass: boolean } {
  const stem = stemOf(path).toLowerCase();
  if (/bass/.test(stem)) return { arrangement: 'Bass', isBass: true };
  if (/rhythm/.test(stem)) return { arrangement: 'Rhythm', isBass: false };
  if (/combo/.test(stem)) return { arrangement: 'Combo', isBass: false };
  if (/lead/.test(stem)) return { arrangement: 'Lead', isBass: false };
  return { arrangement: 'Lead', isBass: false };
}

class BinReader {
  pos = 0;
  private dv: DataView;
  private dec = new TextDecoder('utf-8', { fatal: false });
  constructor(private buf: Uint8Array) {
    this.dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  i8() { const v = this.dv.getInt8(this.pos); this.pos += 1; return v; }
  i16() { const v = this.dv.getInt16(this.pos, true); this.pos += 2; return v; }
  i32() { const v = this.dv.getInt32(this.pos, true); this.pos += 4; return v; }
  u32() { const v = this.dv.getUint32(this.pos, true); this.pos += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.pos, true); this.pos += 4; return v; }
  skip(n: number) { this.pos += n; }
  str(n: number) {
    const slice = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    const nul = slice.indexOf(0);
    return this.dec.decode(nul >= 0 ? slice.subarray(0, nul) : slice);
  }
}

/**
 * SNG note mask bits, as the Rocksmith Custom Song Toolkit writes them
 * (RocksmithToolkitLib/Sng/Constants.cs and Sng2014FileWriter.parseNoteMask).
 */
const MASK = {
  frethandMute: 0x00000008, // chord-level fret-hand mute
  tremolo: 0x00000010,
  harmonic: 0x00000020,
  palmMute: 0x00000040,
  hammerOn: 0x00000200,
  pullOff: 0x00000400,
  bend: 0x00001000,
  tap: 0x00004000,
  pinchHarmonic: 0x00008000,
  vibrato: 0x00010000,
  mute: 0x00020000, // note-level fret-hand mute
  accent: 0x04000000,
  parent: 0x08000000, // linkNext
  child: 0x10000000, // the note a linkNext leads into
} as const;

function techniquesFromMask(mask: number, fret: number, slideTo: number, slideUnpitchTo: number, tap: number, vibrato: number, bend: number): Technique[] {
  const t: Technique[] = [];
  if (mask & MASK.hammerOn) t.push('hammer');
  if (mask & MASK.pullOff) t.push('pull');
  if (mask & MASK.palmMute) t.push('palmMute');
  if (mask & (MASK.mute | MASK.frethandMute)) t.push('dead');
  if (mask & MASK.harmonic) t.push('harmonic');
  if (mask & MASK.pinchHarmonic) t.push('artificialHarmonic');
  if (vibrato > 0 || mask & MASK.vibrato) t.push('vibrato');
  if (mask & MASK.tremolo) t.push('tremolo');
  if (tap > 0 || mask & MASK.tap) t.push('tap');
  if (mask & MASK.accent) t.push('accent');
  if (bend > 0 || mask & MASK.bend) t.push('bend');
  if (slideTo >= 0) t.push(slideTo > fret ? 'slideUp' : 'slideDown');
  else if (slideUnpitchTo >= 0) t.push('slideOut');
  return t;
}

export interface SngImportResult {
  song: PlaySong | null;
  isVocals?: boolean;
  lyrics?: SongLyric[];
  warnings: string[];
  errors: string[];
}

function hasValidZlibHeader(data: Uint8Array, offset = 0): boolean {
  if (data.byteLength < offset + 2) return false;
  const cmf = data[offset];
  const flg = data[offset + 1];
  return (cmf & 0x0f) === 0x08 && ((cmf << 8) | flg) % 31 === 0;
}

/**
 * Rocksmith 2014 pads the zlib-compressed SNG payload with 0..15 trailing zero bytes
 * to align to a 16-byte AES block boundary. Browser DecompressionStream('deflate')
 * rejects trailing bytes after the zlib stream, so we trim trailing 0x00 padding if needed.
 */
async function inflateSngZlib(zlibData: Uint8Array): Promise<Uint8Array> {
  try {
    return await inflate(zlibData, 'deflate');
  } catch (firstErr) {
    let end = zlibData.byteLength;
    const minEnd = Math.max(6, zlibData.byteLength - 64);
    while (end > minEnd && zlibData[end - 1] === 0) {
      end--;
      try {
        return await inflate(zlibData.subarray(0, end), 'deflate');
      } catch {
        // Keep trimming trailing zero padding bytes.
      }
    }
    throw firstErr;
  }
}

async function decryptAndInflateSng(raw: Uint8Array): Promise<Uint8Array> {
  if (raw.byteLength < 12) {
    throw new Error('Could not decrypt or decompress SNG payload (unsupported key or damaged data).');
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (dv.getUint32(0, true) === 0x4a) {
    const flags = dv.getUint32(4, true);
    // Unencrypted SNG (flags bit 1 clear)
    if ((flags & 0x02) === 0) {
      if ((flags & 0x01) === 0) return raw.subarray(8);
      if (hasValidZlibHeader(raw, 12)) {
        return await inflateSngZlib(raw.subarray(12));
      }
    }
  }

  for (const stripSignature of [true, false]) {
    for (const platform of ['pc', 'mac'] as const) {
      try {
        const payload = await decryptRs2014SngPayload(raw, platform, stripSignature);
        if (!hasValidZlibHeader(payload, 4)) continue;
        return await inflateSngZlib(payload.subarray(4));
      } catch {
        // Try next platform key / layout.
      }
    }
  }
  throw new Error('Could not decrypt or decompress SNG payload (unsupported key or damaged data).');
}

export async function songFromRocksmithSng(raw: Uint8Array, id: string, path: string): Promise<SngImportResult> {
  let buf: Uint8Array;
  try {
    buf = await decryptAndInflateSng(raw);
  } catch (e) {
    return { song: null, warnings: [], errors: [(e as Error).message] };
  }
  return songFromSngPayload(buf, id, path);
}

/** Parse a decrypted, decompressed SNG payload. */
export function songFromSngPayload(buf: Uint8Array, id: string, path: string): SngImportResult {
  const warnings: string[] = [];
  const r = new BinReader(buf);

  // 1. BPMs (16 bytes each)
  const bpmCount = r.u32();
  const beats: { time: number; downbeat: boolean }[] = [];
  for (let i = 0; i < bpmCount; i++) {
    const time = r.f32();
    const measure = r.i16();
    const beat = r.i16();
    r.skip(8);
    beats.push({ time, downbeat: beat === 0 && measure >= 0 });
  }

  // 2. Phrases (44 bytes each)
  const phraseCount = r.u32();
  const phrases: { name: string; maxDifficulty: number }[] = [];
  for (let i = 0; i < phraseCount; i++) {
    r.skip(4);
    const maxDifficulty = r.i32();
    r.skip(4);
    const name = r.str(32);
    phrases.push({ name, maxDifficulty });
  }

  // 3. Chord templates (72 bytes each)
  const chordCount = r.u32();
  const templates: { name: string; frets: number[] }[] = [];
  for (let i = 0; i < chordCount; i++) {
    r.skip(4);
    const frets = [r.i8(), r.i8(), r.i8(), r.i8(), r.i8(), r.i8()];
    r.skip(30); // fingers[6] + notes[6]
    const name = r.str(32).replace(/-(arp|nop)$/i, '');
    templates.push({ name, frets });
  }

  // 4. ChordNotes (2376 bytes each)
  const cnCount = r.u32();
  const chordNotes: {
    masks: number[];
    bends: number[];
    curves: { time: number; step: number }[][];
    slideTo: number[];
    slideUnpitchTo: number[];
    vibrato: number[];
  }[] = [];
  for (let i = 0; i < cnCount; i++) {
    const masks = [r.u32(), r.u32(), r.u32(), r.u32(), r.u32(), r.u32()];
    const bends: number[] = [];
    const curves: { time: number; step: number }[][] = [];
    for (let s = 0; s < 6; s++) {
      let maxStep = 0;
      const pts: { time: number; step: number }[] = [];
      for (let b = 0; b < 32; b++) {
        const time = r.f32();
        const step = r.f32();
        r.skip(4); // unk3 (i16), unk4, unk5
        pts.push({ time, step });
      }
      const used = Math.min(32, Math.max(0, r.i32()));
      for (let b = 0; b < used; b++) if (pts[b].step > maxStep) maxStep = pts[b].step;
      bends.push(maxStep);
      curves.push(pts.slice(0, used));
    }
    const slideTo = [r.i8(), r.i8(), r.i8(), r.i8(), r.i8(), r.i8()];
    const slideUnpitchTo = [r.i8(), r.i8(), r.i8(), r.i8(), r.i8(), r.i8()];
    const vibrato = [r.i16(), r.i16(), r.i16(), r.i16(), r.i16(), r.i16()];
    chordNotes.push({ masks, bends, curves, slideTo, slideUnpitchTo, vibrato });
  }

  // 5. Vocals (60 bytes each: f32 time, i32 note, f32 length, char[48] lyric)
  const vocalCount = r.u32();
  const lyrics: SongLyric[] = [];
  for (let i = 0; i < vocalCount; i++) {
    const time = r.f32();
    r.skip(4); // MIDI vocal note
    const length = r.f32();
    const lyric = lyricFromRocksmith(time, length, r.str(48));
    if (lyric) lyrics.push(lyric);
  }
  if (vocalCount > 0) {
    const sh = r.u32(); r.skip(sh * 32);
    const st = r.u32(); r.skip(st * 144);
    const sd = r.u32(); r.skip(sd * 44);
  }

  // 6. PhraseIterations (24 bytes each)
  const piCount = r.u32();
  const phraseIters: { phraseId: number; startTime: number; nextPhraseTime: number }[] = [];
  for (let i = 0; i < piCount; i++) {
    const phraseId = r.i32();
    const startTime = r.f32();
    const nextPhraseTime = r.f32();
    r.skip(12);
    phraseIters.push({ phraseId, startTime, nextPhraseTime });
  }

  // 7. PhraseExtraInfoByLevel (16 bytes each: i32 phraseId, i32 difficulty, i32 empty,
  //    u8 levelJump, i16 redundant, u8 padding)
  const peiCount = r.u32();
  r.skip(peiCount * 16);

  // 8. NLinkedDifficulty
  const nldCount = r.u32();
  for (let i = 0; i < nldCount; i++) {
    r.skip(4);
    const pc = r.u32();
    r.skip(pc * 4);
  }

  // 9. Actions (260 bytes each)
  const actCount = r.u32();
  r.skip(actCount * 260);

  // 10. Events (260 bytes each)
  const evCount = r.u32();
  r.skip(evCount * 260);

  // 11. Tones (8 bytes each)
  const toneCount = r.u32();
  r.skip(toneCount * 8);

  // 12. DNAs (8 bytes each)
  const dnaCount = r.u32();
  r.skip(dnaCount * 8);

  // 13. Sections (88 bytes each)
  const secCount = r.u32();
  const rawSections: { name: string; start: number; end: number }[] = [];
  for (let i = 0; i < secCount; i++) {
    const name = prettySection(r.str(32));
    r.skip(4); // number
    const start = r.f32();
    const end = r.f32();
    r.skip(44);
    rawSections.push({ name, start, end });
  }

  // 14. Arrangements (difficulty levels)
  const arrCount = r.u32();
  if (arrCount === 0 && vocalCount > 0) {
    return { song: null, isVocals: true, lyrics, warnings, errors: [] };
  }

  interface SngNote {
    time: number;
    string: number;
    fret: number;
    sustain: number;
    chordId: number;
    chordNotesId: number;
    mask: number;
    slideTo: number;
    slideUnpitchTo: number;
    tap: number;
    vibrato: number;
    maxBend: number;
    bendPoints: { time: number; step: number }[];
  }

  const levels: { d: number; notes: SngNote[] }[] = [];
  for (let a = 0; a < arrCount; a++) {
    const d = r.i32();
    const ac = r.u32(); r.skip(ac * 28);
    const aec = r.u32(); r.skip(aec * 12);
    const fp1 = r.u32(); r.skip(fp1 * 20);
    const fp2 = r.u32(); r.skip(fp2 * 20);
    const nc = r.u32();
    const notes: SngNote[] = [];
    for (let n = 0; n < nc; n++) {
      const mask = r.u32();
      r.skip(8); // noteFlags, hash
      const time = r.f32();
      const string = r.i8();
      const fret = r.i8();
      r.skip(2); // anchorFretId, anchorWidth
      const chordId = r.i32();
      const chordNotesId = r.i32();
      r.skip(18); // phraseId, phraseIterId, fingerPrintId[2], next/prev/parentPrev
      const slideTo = r.i8();
      const slideUnpitchTo = r.i8();
      r.skip(1); // leftHand
      const tap = r.i8();
      r.skip(3); // pickDir, slap, pluck
      const vibrato = r.i16();
      const sustain = r.f32();
      const maxBend = r.f32();
      const bc = r.u32();
      const bendPoints: { time: number; step: number }[] = [];
      for (let b = 0; b < bc; b++) {
        const bt = r.f32();
        const step = r.f32();
        r.skip(4); // unk3 (i16), unk4, unk5
        bendPoints.push({ time: bt, step });
      }
      notes.push({ time, string, fret, sustain, chordId, chordNotesId, mask, slideTo, slideUnpitchTo, tap, vibrato, maxBend, bendPoints });
    }
    const pcc = r.u32(); r.skip(pcc * 4);
    const nii1 = r.u32(); r.skip(nii1 * 4);
    const nii2 = r.u32(); r.skip(nii2 * 4);
    levels.push({ d, notes });
  }

  if (!levels.length) {
    return { song: null, warnings, errors: ['The SNG arrangement has no note levels.'] };
  }

  // 15. Metadata
  r.skip(32); // maxScore, maxNotesAndChords, maxNotesAndChordsReal, pointsPerNote
  r.skip(8);  // firstBeatLength, startTime
  const rawCapo = r.i8();
  r.skip(32); // lastConversionDateTime
  r.skip(2);  // part
  const songLength = r.f32();
  const tuningCount = r.i32();
  const tuningOffsets: number[] = [];
  for (let i = 0; i < tuningCount; i++) tuningOffsets.push(r.i16());

  const { arrangement, isBass } = arrangementFromPath(path);
  const base = isBass ? BASS_STD : GUITAR_STD;
  const strings = base.map((m, i) => m + (tuningOffsets[i] ?? 0));
  const capo = Math.max(0, rawCapo);

  // Select notes for each phrase iteration at its phrase's maxDifficulty.
  const selected: SngNote[] = [];
  if (!phraseIters.length || !phrases.length) {
    const top = levels.reduce((a, b) => (b.d > a.d ? b : a));
    selected.push(...top.notes);
  } else {
    for (let k = 0; k < phraseIters.length; k++) {
      const it = phraseIters[k];
      const end = k + 1 < phraseIters.length ? phraseIters[k + 1].startTime : Infinity;
      const want = phrases[it.phraseId]?.maxDifficulty ?? 0;
      const lvl = levels.filter((l) => l.d <= want).reduce<typeof levels[number] | null>((a, b) => (!a || b.d > a.d ? b : a), null) ?? levels[0];
      for (const n of lvl.notes) {
        if (n.time >= it.startTime && n.time < end) selected.push(n);
      }
    }
  }

  const events: SongEvent[] = [];
  for (const n of selected) {
    if (n.chordId >= 0) {
      const tpl = templates[n.chordId];
      if (!tpl) continue;
      const cn = n.chordNotesId >= 0 ? chordNotes[n.chordNotesId] : undefined;
      const notes: SongNote[] = [];
      for (let s = 0; s < strings.length; s++) {
        const f = tpl.frets[s];
        if (f === undefined || f < 0) continue;
        const m = cn ? cn.masks[s] : n.mask;
        const bend = cn ? cn.bends[s] : 0;
        const st = cn ? cn.slideTo[s] : -1;
        const su = cn ? cn.slideUnpitchTo[s] : -1;
        const vib = cn ? cn.vibrato[s] : 0;
        const techniques = techniquesFromMask(m, f, st, su, 0, vib, bend);
        const curve = (cn?.curves[s] ?? []).map((p) => ({ t: Math.max(0, p.time - n.time), step: p.step }));
        notes.push({
          time: n.time,
          string: s,
          fret: f,
          sustain: n.sustain,
          techniques,
          ...bendFromCurve(curve, bend, techniques),
          slideTo: st >= 0 ? st : undefined,
          linkNext: (m | n.mask) & MASK.parent ? true : undefined,
          tied: m & MASK.child ? true : undefined,
        });
      }
      if (!notes.length) continue;
      const tech: Technique[] = [];
      if (n.mask & MASK.palmMute) tech.push('palmMute');
      if (n.mask & MASK.frethandMute) tech.push('dead');
      if (n.mask & MASK.accent) tech.push('accent');
      // Chord-level techniques apply to every string of the chord (as in the XML importer).
      for (const nt of notes) for (const k of tech) if (!nt.techniques.includes(k)) nt.techniques.push(k);
      events.push({
        kind: 'chord',
        time: n.time,
        name: tpl.name,
        notes,
        sustain: Math.max(0, ...notes.map((x) => x.sustain)),
        techniques: tech,
      });
    } else {
      if (n.string < 0 || n.string >= strings.length || n.fret < 0) continue;
      const techniques = techniquesFromMask(n.mask, n.fret, n.slideTo, n.slideUnpitchTo, n.tap, n.vibrato, n.maxBend);
      events.push({
        kind: 'note',
        time: n.time,
        string: n.string,
        fret: n.fret,
        sustain: n.sustain,
        techniques,
        ...bendFromCurve(n.bendPoints.map((p) => ({ t: Math.max(0, p.time - n.time), step: p.step })), n.maxBend, techniques),
        slideTo: n.slideTo >= 0 ? n.slideTo : undefined,
        linkNext: n.mask & MASK.parent ? true : undefined,
        tied: n.mask & MASK.child ? true : undefined,
      });
    }
  }

  events.sort((a, b) => a.time - b.time);
  if (!events.length) {
    return { song: null, warnings, errors: ['The SNG arrangement contains no playable notes.'] };
  }

  const lastTime = Math.max(...events.map((e) => e.time + e.sustain));
  const duration = Math.max(songLength, lastTime + 2);
  const sections = rawSections.map((s, k) => ({
    name: s.name,
    start: s.start,
    end: s.end > s.start ? s.end : (k + 1 < rawSections.length ? rawSections[k + 1].start : duration),
  }));
  const tempo = beats.length > 2 ? 60 / ((beats[beats.length - 1].time - beats[0].time) / (beats.length - 1)) : 120;

  return {
    song: {
      format: 'gma-song',
      version: 1,
      id,
      title: stemOf(path),
      artist: '',
      arrangement,
      tuning: { name: tuningName(strings, isBass), strings },
      capo,
      duration,
      averageTempo: Math.round(tempo),
      beats,
      sections,
      events,
      ...(lyrics.length ? { lyrics } : {}),
      source: 'rocksmith-xml',
    },
    warnings,
    errors: [],
  };
}
