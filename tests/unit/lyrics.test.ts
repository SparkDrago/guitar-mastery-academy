import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { lyricFromRocksmith, lyricsFromRocksmithVocalsXml, songFromRocksmithXml } from '@gma/notation';
import { groupSongs, type ArrangementItem, type LyricHint } from '../../packages/importer/src/grouping';
import { activeLyricLine, buildLyricLines } from '@/lib/lyrics';

// Invented lyrics (Rocksmith markers: '-' joins the next syllable, '+' ends the line).
const VOCALS = `<?xml version="1.0" encoding="utf-8"?>
<vocals count="9">
  <vocal time="2.000" note="60" length="0.400" lyric="Neon"/>
  <vocal time="2.500" note="62" length="0.300" lyric="ri-"/>
  <vocal time="2.800" note="62" length="0.300" lyric="vers"/>
  <vocal time="3.200" note="64" length="0.800" lyric="glow+"/>
  <vocal time="4.500" note="60" length="0.400" lyric="Count"/>
  <vocal time="5.000" note="60" length="0.400" lyric="the"/>
  <vocal time="5.500" note="59" length="0.900" lyric="frets+"/>
  <vocal time="15.000" note="57" length="0.500" lyric="Again"/>
  <vocal time="15.600" note="57" length="0.500" lyric=""/>
</vocals>`;

test('Rocksmith vocal tokens: line breaks and joined syllables', () => {
  assert.deepEqual(lyricFromRocksmith(1, 0.5, 'glow+'), { time: 1, length: 0.5, text: 'glow', lineBreak: true });
  assert.deepEqual(lyricFromRocksmith(1, 0.5, 'ri-'), { time: 1, length: 0.5, text: 'ri', hyphen: true });
  assert.deepEqual(lyricFromRocksmith(1, 0.5, '-+'), { time: 1, length: 0.5, text: '', lineBreak: true, hyphen: true }, 'a bare line break still counts');
  assert.equal(lyricFromRocksmith(1, 0.5, '   '), null);
  assert.equal(lyricFromRocksmith(1, -2, 'x')?.length, 0, 'negative lengths clamp to 0');
});

test('vocals XML → timed lyrics', () => {
  const l = lyricsFromRocksmithVocalsXml(VOCALS);
  assert.equal(l.length, 8, 'empty tokens dropped');
  assert.deepEqual(l.slice(0, 4).map((x) => x.text), ['Neon', 'ri', 'vers', 'glow']);
  assert.equal(l[1].hyphen, true);
  assert.equal(l[3].lineBreak, true);
  assert.deepEqual(lyricsFromRocksmithVocalsXml('<song/>'), [], 'not a vocals file');
  assert.deepEqual(lyricsFromRocksmithVocalsXml('not xml <'), []);
});

test('lyric lines: breaks, joined syllables, pauses and long lines', () => {
  const lines = buildLyricLines(lyricsFromRocksmithVocalsXml(VOCALS));
  const text = (i: number) => lines[i].tokens.map((t) => t.text + (t.spaceAfter ? ' ' : '')).join('').trim();
  assert.deepEqual(lines.map((_, i) => text(i)), ['Neon rivers glow', 'Count the frets', 'Again']);
  assert.equal(lines[0].start, 2);
  assert.ok(Math.abs(lines[0].end - 4.0) < 1e-9, 'line ends when its last word ends');
  // A pause over 4 s splits a line even without '+'; 14 tokens is the most per line.
  const many = Array.from({ length: 20 }, (_, i) => ({ time: i * 0.3, length: 0.2, text: `w${i}` }));
  assert.deepEqual(buildLyricLines(many).map((l) => l.tokens.length), [14, 6]);
  const gap = [{ time: 0, length: 0.2, text: 'a' }, { time: 6, length: 0.2, text: 'b' }];
  assert.equal(buildLyricLines(gap).length, 2);
  assert.deepEqual(buildLyricLines(undefined), []);
});

test('the line on screen: shown shortly before it starts, kept until just after it ends', () => {
  const lines = buildLyricLines(lyricsFromRocksmithVocalsXml(VOCALS));
  assert.equal(activeLyricLine(lines, 0), 0, '2 s before the first line it is already shown');
  assert.equal(activeLyricLine(lines, 3.5), 0);
  assert.equal(activeLyricLine(lines, 4.4), 0, 'current line stays while the next one is due');
  assert.equal(activeLyricLine(lines, 5.2), 1);
  assert.equal(activeLyricLine(lines, 10), -1, 'nothing during a long instrumental gap');
  assert.equal(activeLyricLine(lines, 14), 2);
});

const demo = fs.readFileSync(new URL('../fixtures/demo-arrangement.xml', import.meta.url), 'utf8');
const arr = (key: string, title: string, scope: string, songKey?: string, part = 'Lead'): ArrangementItem => {
  const song = songFromRocksmithXml(demo.replace('<arrangement>Lead</arrangement>', `<arrangement>${part}</arrangement>`), key).song!;
  return { key, song: { ...song, title }, path: `songs/arr/${songKey ?? title}_${part.toLowerCase()}.xml`, origin: 'x', scope, hash: key, meta: { title, songKey, arrangement: part }, warnings: [] };
};
const lyrics = lyricsFromRocksmithVocalsXml(VOCALS);

test('grouping: a vocals track attaches to the only song in its folder, on every arrangement', () => {
  const hint: LyricHint = { scope: '', path: 'demo_vocals.xml', lyrics };
  const { songs } = groupSongs([arr('a1', 'Demo', ''), arr('a2', 'Demo', '', undefined, 'Bass')], [], [], [hint]);
  assert.equal(songs.length, 1);
  assert.deepEqual(songs[0].arrangements.map((a) => a.song.lyrics?.length), [8, 8]);
});

test('grouping: inside a package, lyrics go to the song with the same key', () => {
  const hint: LyricHint = { scope: 'pack', path: 'songs/arr/beta_vocals.xml', songKey: 'beta', lyrics };
  const { songs } = groupSongs([arr('a1', 'Alpha', 'pack', 'alpha'), arr('a2', 'Beta', 'pack', 'beta')], [], [], [hint]);
  assert.deepEqual(Object.fromEntries(songs.map((s) => [s.title, s.arrangements[0].song.lyrics?.length ?? 0])), { Alpha: 0, Beta: 8 });
  // No key and several songs: ambiguous, so nothing is attached.
  const loose = groupSongs([arr('b1', 'Alpha', 'pack', 'alpha'), arr('b2', 'Beta', 'pack', 'beta')], [], [], [{ scope: 'pack', path: 'v.xml', lyrics }]);
  assert.ok(loose.songs.every((s) => !s.arrangements[0].song.lyrics));
});
