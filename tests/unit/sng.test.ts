import { test } from 'node:test';
import assert from 'node:assert/strict';
import { songFromSngPayload } from '../../packages/importer/src/sng';

/** Little-endian writer for a decrypted Rocksmith 2014 SNG payload (layout as in the Rocksmith Toolkit's Sng2014 classes). */
class W {
  private parts: number[] = [];
  u8(v: number) { this.parts.push(v & 0xff); return this; }
  i16(v: number) { const b = new DataView(new ArrayBuffer(2)); b.setInt16(0, v, true); this.parts.push(...new Uint8Array(b.buffer)); return this; }
  i32(v: number) { const b = new DataView(new ArrayBuffer(4)); b.setInt32(0, v, true); this.parts.push(...new Uint8Array(b.buffer)); return this; }
  f32(v: number) { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, v, true); this.parts.push(...new Uint8Array(b.buffer)); return this; }
  f64(v: number) { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, v, true); this.parts.push(...new Uint8Array(b.buffer)); return this; }
  str(s: string, n: number) { const b = new Uint8Array(n); b.set(new TextEncoder().encode(s).subarray(0, n - 1)); this.parts.push(...b); return this; }
  zeros(n: number) { for (let i = 0; i < n; i++) this.parts.push(0); return this; }
  bytes() { return new Uint8Array(this.parts); }
}

type NoteSpec = { mask?: number; tap?: number; vibrato?: number; maxBend?: number; bends?: [number, number][]; sustain?: number };
function payload({ phraseExtraInfo = 2, vocals = [] as { time: number; length: number; lyric: string }[], vocalsOnly = false, note = {} as NoteSpec } = {}) {
  const w = new W();
  // 1. BPMs: 2 beats
  w.i32(2);
  for (const [t, m] of [[0, 0], [0.5, 0]]) w.f32(t).i16(m).i16(t === 0 ? 0 : 1).i32(0).i32(0);
  // 2. Phrases: 1 (solo, disparity, ignore, padding, maxDifficulty, links, name)
  w.i32(1).u8(0).u8(0).u8(0).u8(0).i32(0).i32(1).str('verse', 32);
  // 3. Chord templates, 4. chord notes: none
  w.i32(0).i32(0);
  // 5. Vocals
  w.i32(vocals.length);
  for (const v of vocals) w.f32(v.time).i32(60).f32(v.length).str(v.lyric, 48);
  if (vocals.length) w.i32(0).i32(0).i32(0); // symbol header / texture / definition counts
  // 6. Phrase iterations: 1 (phraseId, start, next, difficulty[3])
  w.i32(1).i32(0).f32(0).f32(10).i32(0).i32(0).i32(0);
  // 7. PhraseExtraInfoByLevel: 16 bytes each
  w.i32(phraseExtraInfo);
  for (let i = 0; i < phraseExtraInfo; i++) w.i32(0).i32(i).i32(0).u8(1).i16(0).u8(0);
  // 8. NLinkedDifficulty, 9. actions, 10. events, 11. tones, 12. DNAs: none
  w.i32(0).i32(0).i32(0).i32(0).i32(0);
  // 13. Sections: 1 (name, number, start, end, start/end iteration, string mask[36])
  w.i32(1).str('verse', 32).i32(1).f32(0).f32(10).i32(0).i32(0).zeros(36);
  // 14. Arrangements: none for a vocals track, else 1 level with one note
  if (vocalsOnly) return w.i32(0).bytes();
  w.i32(1).i32(0); // count, difficulty
  w.i32(0).i32(0).i32(0).i32(0); // anchors, anchor extensions, fingerprints x2
  w.i32(1); // notes
  w.i32(note.mask ?? 0).i32(0).i32(0) // mask, flags, hash
    .f32(1.25).u8(3).u8(7).u8(5).u8(4) // time, string, fret, anchor fret, anchor width
    .i32(-1).i32(-1).i32(0).i32(0) // chordId, chordNotesId, phraseId, phraseIterationId
    .i16(-1).i16(-1).i16(-1).i16(-1).i16(-1) // fingerprint ids, next/prev/parent-prev notes
    .u8(255).u8(255).u8(255).u8(note.tap ?? 255).u8(0).u8(255).u8(255) // slideTo, slideUnpitchTo, leftHand, tap, pick, slap, pluck
    .i16(note.vibrato ?? 0).f32(note.sustain ?? 0.5).f32(note.maxBend ?? 0).i32(note.bends?.length ?? 0); // vibrato, sustain, maxBend, bend count
  for (const [t, step] of note.bends ?? []) w.f32(t).f32(step).i16(0).u8(0).u8(0); // BendData32: time, step, unk3, unk4, unk5
  w.i32(0).i32(0).i32(0); // averageNotesPerIteration, notesInIteration x2
  // 15. Metadata
  w.f64(0).f64(0).f64(0).f64(0).f32(0).f32(0).u8(255).str('', 32).i16(0).f32(10);
  w.i32(6); for (const o of [-1, -1, -1, -1, -1, -1]) w.i16(o); // E♭ standard
  return w.bytes();
}

test('SNG: phrase-extra-info records are 16 bytes, so everything after them parses', () => {
  for (const n of [0, 2, 5]) {
    const r = songFromSngPayload(payload({ phraseExtraInfo: n }), 's', 'songs/bin/generic/demo_lead.sng');
    assert.deepEqual(r.errors, [], `${n} records`);
    const s = r.song!;
    assert.equal(s.events.length, 1);
    const e = s.events[0];
    assert.ok(e.kind === 'note' && e.string === 3 && e.fret === 7 && Math.abs(e.time - 1.25) < 1e-6 && Math.abs(e.sustain - 0.5) < 1e-6, `note read back (${n} records)`);
    assert.deepEqual(s.sections.map((x) => x.name), ['Verse']);
    assert.equal(s.tuning.name, 'Eb Standard');
    assert.equal(s.capo, 0);
  }
});

test('SNG: vocal tokens become timed lyrics (in a chart and in a vocals-only track)', () => {
  const vocals = [{ time: 1, length: 0.4, lyric: 'Hel-' }, { time: 1.4, length: 0.4, lyric: 'lo' }, { time: 2, length: 0.6, lyric: 'there+' }, { time: 3, length: 0.2, lyric: '' }];
  const withChart = songFromSngPayload(payload({ vocals }), 's', 'songs/bin/generic/demo_lead.sng');
  assert.deepEqual(withChart.song?.lyrics?.map((l) => [l.text, !!l.hyphen, !!l.lineBreak]), [['Hel', true, false], ['lo', false, false], ['there', false, true]]);
  assert.equal(withChart.song?.events.length, 1, 'the note after the vocals still parses');
  const only = songFromSngPayload(payload({ vocals, vocalsOnly: true }), 'v', 'songs/bin/generic/demo_vocals.sng');
  assert.equal(only.isVocals, true);
  assert.equal(only.song, null);
  assert.equal(only.lyrics?.length, 3);
});

test('SNG: note mask bits decode as the Rocksmith Toolkit writes them', () => {
  const tech = (n: NoteSpec) => {
    const e = songFromSngPayload(payload({ note: n }), 's', 'songs/bin/generic/demo_lead.sng').song!.events[0];
    assert.equal(e.kind, 'note');
    return e as Extract<typeof e, { kind: 'note' }>;
  };
  // Toolkit constants: BEND 0x1000, VIBRATO 0x10000, MUTE 0x20000, TREMOLO 0x10, PINCHHARMONIC 0x8000, TAP 0x4000.
  const bendVib = tech({ mask: 0x1000 | 0x10000, vibrato: 80, maxBend: 2, bends: [[1.25, 0], [1.45, 2], [1.65, 2]] });
  assert.deepEqual([...bendVib.techniques].sort(), ['bend', 'vibrato'], 'a bend with vibrato is neither a muted note nor a pinch harmonic');
  assert.equal(bendVib.bend, 2);
  assert.deepEqual(bendVib.bendCurve?.map((p) => [+p.t.toFixed(2), p.step]), [[0, 0], [0.2, 2], [0.4, 2]], 'bend points relative to the note');
  assert.deepEqual(tech({ mask: 0x20000 }).techniques, ['dead'], 'fret-hand mute');
  assert.deepEqual(tech({ mask: 0x10 }).techniques, ['tremolo']);
  assert.deepEqual(tech({ mask: 0x8000 }).techniques, ['artificialHarmonic'], 'pinch harmonic');
  assert.deepEqual(tech({ mask: 0x4000, tap: 1 }).techniques, ['tap']);
  assert.deepEqual(tech({ mask: 0x2000 | 0x00800000 }).techniques, [], 'sustain/single bits are not techniques');
  const release = tech({ mask: 0x1000, maxBend: 2, bends: [[1.25, 2], [1.5, 2], [1.7, 0]] });
  assert.deepEqual([...release.techniques].sort(), ['bend', 'prebend', 'release']);
  // A curve that only goes below zero is a whammy-bar dip, not a bend up and back.
  const dip = tech({ mask: 0x1000, maxBend: 1, bends: [[1.6, 0], [1.9, -1], [2.2, 0]] });
  assert.deepEqual(dip.techniques, [], 'no bend/release for a dip');
  assert.equal(dip.bend, undefined);
  assert.equal(dip.bendCurve?.length, 3, 'the dip keeps its curve');
  const linked = tech({ mask: 0x08000000 }), tied = tech({ mask: 0x10000000 });
  assert.equal(linked.linkNext, true);
  assert.equal(tied.tied, true);
});
