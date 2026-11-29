import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { songFromRocksmithXml } from '@gma/notation';
import { ddsToImageBlob, decodeDdsToRgba } from '../../packages/importer/src/dds';
import { groupSongs, type ArrangementItem, type ArtHint } from '../../packages/importer/src/grouping';

/** A DDS file: 128-byte header + payload. */
function dds(width: number, height: number, fourCC: string | null, payload: number[], rgb?: { bpp: number; rMask: number }) {
  const b = new Uint8Array(128 + payload.length);
  const dv = new DataView(b.buffer);
  b.set([0x44, 0x44, 0x53, 0x20]);
  dv.setUint32(4, 124, true);
  dv.setUint32(12, height, true);
  dv.setUint32(16, width, true);
  dv.setUint32(76, 32, true);
  if (fourCC) { dv.setUint32(80, 0x4, true); for (let i = 0; i < 4; i++) b[84 + i] = fourCC.charCodeAt(i); }
  else { dv.setUint32(80, 0x40 | (rgb!.bpp === 32 ? 0x1 : 0), true); dv.setUint32(88, rgb!.bpp, true); dv.setUint32(92, rgb!.rMask, true); }
  b.set(payload, 128);
  return b;
}
const px = (d: { width: number; rgba: Uint8Array }, x: number, y: number) => Array.from(d.rgba.subarray((y * d.width + x) * 4, (y * d.width + x) * 4 + 4));

test('DDS DXT1: colours, interpolation and pixel order', () => {
  // c0 = pure red (565: 0xF800), c1 = pure blue (0x001F); c0 > c1 → 4-colour block.
  // Indices per row (2 bits, low first): row 0 = 0,1,2,3; other rows all 1 (blue).
  const idx = [0b11100100, 0b01010101, 0b01010101, 0b01010101];
  const d = decodeDdsToRgba(dds(4, 4, 'DXT1', [0x00, 0xf8, 0x1f, 0x00, ...idx]))!;
  assert.equal(d.width, 4);
  assert.deepEqual(px(d, 0, 0), [255, 0, 0, 255], 'colour 0');
  assert.deepEqual(px(d, 1, 0), [0, 0, 255, 255], 'colour 1');
  assert.deepEqual(px(d, 2, 0), [170, 0, 85, 255], '2/3 red + 1/3 blue');
  assert.deepEqual(px(d, 3, 0), [85, 0, 170, 255], '1/3 red + 2/3 blue');
  assert.deepEqual(px(d, 0, 3), [0, 0, 255, 255]);
  // c0 <= c1 → 3 colours + transparent black for index 3.
  const t = decodeDdsToRgba(dds(4, 4, 'DXT1', [0x1f, 0x00, 0x00, 0xf8, 0b11000000, 0, 0, 0]))!;
  assert.deepEqual(px(t, 3, 0), [0, 0, 0, 0]);
});

test('DDS DXT5 alpha and uncompressed BGRA', () => {
  // Alpha endpoints 255 and 0 (8-step ramp); all indices 0 → alpha 255, index 1 → 0 for pixel 1.
  const alphaIdx = [0b00001000, 0, 0, 0, 0, 0]; // pixel 1 uses index 1
  const colour = [0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0]; // white, white; all index 0
  const d = decodeDdsToRgba(dds(4, 4, 'DXT5', [255, 0, ...alphaIdx, ...colour]))!;
  assert.equal(px(d, 0, 0)[3], 255);
  assert.equal(px(d, 1, 0)[3], 0);
  // 2x1 BGRA (rMask 0x00ff0000 = BGR byte order).
  const u = decodeDdsToRgba(dds(2, 1, null, [10, 20, 30, 40, 50, 60, 70, 80], { bpp: 32, rMask: 0x00ff0000 }))!;
  assert.deepEqual(px(u, 0, 0), [30, 20, 10, 40]);
  assert.deepEqual(px(u, 1, 0), [70, 60, 50, 80]);
});

test('DDS: unsupported or damaged files are rejected, not mis-drawn', () => {
  assert.equal(decodeDdsToRgba(new Uint8Array(64)), null, 'too short');
  assert.equal(decodeDdsToRgba(dds(4, 4, 'DX10', new Array(16).fill(0))), null, 'DX10 header not supported');
  assert.equal(decodeDdsToRgba(dds(8, 8, 'DXT1', [0, 0, 0, 0])), null, 'truncated block data');
  assert.equal(decodeDdsToRgba(dds(8192, 8192, 'DXT1', [])), null, 'implausible size');
});

test('DDS → image blob (BMP fallback without OffscreenCanvas)', async () => {
  const blob = (await ddsToImageBlob(dds(4, 4, 'DXT1', [0x00, 0xf8, 0x1f, 0x00, 0, 0, 0, 0])))!;
  assert.equal(blob.type, 'image/bmp');
  const b = new Uint8Array(await blob.arrayBuffer());
  assert.equal(String.fromCharCode(b[0], b[1]), 'BM');
  assert.equal(b.byteLength, 54 + 4 * 4 * 3);
});

const demo = fs.readFileSync(new URL('../fixtures/demo-arrangement.xml', import.meta.url), 'utf8');
const arr = (key: string, title: string, scope: string, songKey?: string): ArrangementItem => {
  const song = songFromRocksmithXml(demo, key).song!;
  return { key, song: { ...song, title }, path: `songs/arr/${songKey ?? key}_lead.xml`, origin: 'x', scope, hash: key, meta: { title, songKey, arrangement: 'Lead' }, warnings: [] };
};
const art = (name: string, scope: string, size: number, songKey?: string): ArtHint => ({ scope, path: `gfxassets/album_art/${name}`, name, songKey, size, blob: new Blob([new Uint8Array(size)], { type: 'image/png' }), mime: 'image/png' });

test('album art goes to the song with the same key (largest image wins), or the only song in scope', () => {
  const { songs } = groupSongs([arr('a1', 'Alpha', 'p', 'alpha'), arr('a2', 'Beta', 'p', 'beta')], [], [], [],
    [art('album_beta_256.dds', 'p', 900, 'beta'), art('album_beta_128.dds', 'p', 300, 'beta'), art('album_alpha_256.dds', 'p', 800, 'alpha')]);
  const cover = Object.fromEntries(songs.map((s) => [s.title, s.cover?.name]));
  assert.deepEqual(cover, { Alpha: 'album_alpha_256.dds', Beta: 'album_beta_256.dds' });
  const one = groupSongs([arr('b1', 'Solo', '')], [], [], [], [art('cover.png', '', 100)]);
  assert.equal(one.songs[0].cover?.name, 'cover.png');
  const ambiguous = groupSongs([arr('c1', 'A', 'q'), arr('c2', 'B', 'q')], [], [], [], [art('cover.png', 'q', 100)]);
  assert.ok(ambiguous.songs.every((s) => !s.cover), 'no key and several songs: not attached');
});
