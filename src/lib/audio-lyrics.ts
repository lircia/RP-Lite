export interface LyricCue {
  start: number;
  end: number;
  text: string;
}

function seconds(minutes: string, secondsPart: string, fraction = "") {
  const fractionValue = fraction ? Number(("0." + fraction).slice(0, 4)) : 0;
  return Number(minutes) * 60 + Number(secondsPart) + fractionValue;
}

function cleanLyricText(value: string) {
  return value
    .replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, "")
    .replace(/<\/?(?:b|i|u|ruby|rt)>/gi, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function finalize(cues: LyricCue[]) {
  const merged = new Map<number, string[]>();
  for (const cue of cues.sort((a, b) => a.start - b.start)) {
    if (!cue.text) continue;
    const lines = merged.get(cue.start) ?? [];
    if (!lines.includes(cue.text)) lines.push(cue.text);
    merged.set(cue.start, lines);
  }
  const starts = [...merged.keys()].sort((a, b) => a - b);
  return starts.map((start, index): LyricCue => ({
    start,
    end: starts[index + 1] ?? start + 10,
    text: merged.get(start)!.join("\n")
  }));
}

function parseLrc(source: string) {
  const offsetMatch = source.match(/\[offset:([+-]?\d+)\]/i);
  const offset = offsetMatch ? Number(offsetMatch[1]) / 1000 : 0;
  const cues: LyricCue[] = [];
  for (const line of source.split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    if (!stamps.length) continue;
    const text = cleanLyricText(line.replace(/\[[^\]]+\]/g, " "));
    if (!text) continue;
    for (const stamp of stamps) {
      cues.push({ start: Math.max(0, seconds(stamp[1], stamp[2], stamp[3]) - offset), end: 0, text });
    }
  }
  return finalize(cues);
}

function parseTimedBlocks(source: string) {
  const cues: LyricCue[] = [];
  const blocks = source.replace(/^\uFEFF/, "").split(/\r?\n\s*\r?\n/);
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex < 0) continue;
    const timing = lines[timingIndex].match(/(\d{1,3}):(\d{2}):(\d{2})[.,](\d{1,3})\s*-->\s*(\d{1,3}):(\d{2}):(\d{2})[.,](\d{1,3})/);
    if (!timing) continue;
    const text = cleanLyricText(lines.slice(timingIndex + 1).join(" "));
    if (!text) continue;
    cues.push({
      start: Number(timing[1]) * 3600 + seconds(timing[2], timing[3], timing[4]),
      end: Number(timing[5]) * 3600 + seconds(timing[6], timing[7], timing[8]),
      text
    });
  }
  return finalize(cues);
}

function parseAss(source: string) {
  const cues: LyricCue[] = [];
  const stamp = (value: string) => {
    const match = value.trim().match(/^(\d+):(\d{1,2}):(\d{1,2})[.:](\d{1,3})$/);
    return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(("0." + match[4]).slice(0, 4)) : undefined;
  };
  for (const line of source.split(/\r?\n/)) {
    if (!/^\s*Dialogue\s*:/i.test(line)) continue;
    const fields = line.slice(line.indexOf(":") + 1).split(",");
    if (fields.length < 10) continue;
    const start = stamp(fields[1]);
    const end = stamp(fields[2]);
    const text = cleanLyricText(fields.slice(9).join(",").replace(/\{[^}]*\}/g, "").replace(/\\[Nn]/g, " ").replace(/\\h/g, " "));
    if (start !== undefined && end !== undefined && text) cues.push({ start, end, text });
  }
  return finalize(cues);
}

export function parseLyrics(source: string): LyricCue[] {
  const lrc = parseLrc(source);
  if (lrc.length) return lrc;
  if (/\[Events\]/i.test(source) && /^\s*Dialogue\s*:/im.test(source)) return parseAss(source);
  return parseTimedBlocks(source);
}

export function lyricAt(cues: LyricCue[], time: number) {
  let value = "";
  for (const cue of cues) {
    if (cue.start > time) break;
    if (time <= cue.end) value = cue.text;
  }
  return value;
}
