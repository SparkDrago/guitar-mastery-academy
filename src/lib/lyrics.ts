/**
 * Lyric lines for Play mode: groups timed Rocksmith vocal tokens into lines
 * (at a '+' line break, a pause of more than 4 s, or 14 tokens) and knows
 * which line is on screen at a given time.
 */
import type { SongLyric } from '@gma/notation';

export interface LyricLine {
  start: number;
  end: number;
  tokens: { time: number; end: number; text: string; spaceAfter: boolean }[];
}

export function buildLyricLines(lyrics: SongLyric[] | undefined): LyricLine[] {
  if (!lyrics?.length) return [];
  const lines: LyricLine[] = [];
  let cur: LyricLine['tokens'] = [];
  const flush = () => {
    if (!cur.length) return;
    lines.push({
      start: cur[0].time,
      end: Math.max(cur[cur.length - 1].end, cur[cur.length - 1].time + 0.6),
      tokens: cur,
    });
    cur = [];
  };
  for (let i = 0; i < lyrics.length; i++) {
    const l = lyrics[i];
    const prev = cur[cur.length - 1];
    if (prev && (l.time - prev.end > 4 || cur.length >= 14)) flush();
    const end = l.time + Math.max(0.15, l.length);
    if (l.text) {
      cur.push({ time: l.time, end, text: l.text, spaceAfter: !l.hyphen });
    }
    if (l.lineBreak) flush();
  }
  flush();
  return lines;
}

/** Index of the line to show at time t: from shortly before it starts until just after it ends (-1 = none). */
export function activeLyricLine(lines: LyricLine[], t: number): number {
  for (let i = 0; i < lines.length; i++) if (t >= lines[i].start - 2.2 && t <= lines[i].end + 0.5) return i;
  return -1;
}
