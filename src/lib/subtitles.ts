import type { MoviElement, SubtitleRenderer } from "movi-player/element";
import JASSUB from "jassub";
import { subtitleFonts } from "./subtitle-fonts";

export function isAss(text: string) {
  return /\[Events\]/i.test(text) && /^\s*Dialogue\s*:/im.test(text);
}

export function subtitleToVtt(source: string) {
  const text = source.replace(/^\uFEFF/, "").trim();
  if (/^WEBVTT/i.test(text)) return text + "\n";
  if (isAss(text)) {
    const stamp = (time: string) => {
      const m = time.trim().match(/^(\d+):(\d{1,2}):(\d{1,2})[.:](\d{1,3})$/);
      return m ? m.slice(1, 4).map((part) => part.padStart(2, "0")).join(":") + "." + m[4].padEnd(3, "0") : undefined;
    };
    const cues: string[] = [];
    for (const line of text.split(/\r?\n/)) {
      if (!/^\s*Dialogue\s*:/i.test(line)) continue;
      const fields = line.slice(line.indexOf(":") + 1).split(",");
      if (fields.length < 10) continue;
      const start = stamp(fields[1]), end = stamp(fields[2]);
      if (!start || !end) continue;
      const cue = fields.slice(9).join(",").replace(/\{[^}]*\}/g, "").replace(/\\[Nn]/g, "\n").replace(/\\h/g, " ");
      cues.push(start + " --> " + end + "\n" + cue.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"));
    }
    return "WEBVTT\n\n" + cues.join("\n\n") + "\n";
  }
  return "WEBVTT\n\n" + text.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})(?=\s|$)/g, "$1.$2") + "\n";
}

export async function installAss(raw: string, media: HTMLVideoElement | MoviElement, label: string) {
  if (!("OffscreenCanvas" in window) || !("Worker" in window)) return false;
  const options = { subContent: raw, queryFonts: false as const, ...await subtitleFonts(raw) };
  if (media instanceof HTMLVideoElement) {
    const ass = new JASSUB({ video: media, ...options });
    try { await ass.ready; await ass.resize(true); }
    catch { await ass.destroy().catch(() => {}); return false; }
    window.addEventListener("pagehide", (event) => { if (!event.persisted) void ass.destroy().catch(() => {}); });
    return true;
  }
  const player = media.player;
  if (!player) return false;
  const lang = "external";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  canvas.setAttribute("aria-hidden", "true");
  // External Movi tracks skip the embedded packet decoder. A transparent cue keeps
  // the track selectable in Movi's menu while libass renders the styled overlay.
  const cue = { start: 0, end: 359999, text: "\u200B" };
  let ass: JASSUB | undefined;
  const active = () => player.getSubtitleLangs().some((track) => track.lang === lang && track.active);
  let failed = false;
  const cleanup = async () => {
    media.removeEventListener("subtitletrackchange", update);
    canvas.remove();
    const previous = ass;
    ass = undefined;
    if (previous) await previous.destroy().catch(() => {});
  };
  function update() { canvas.hidden = !active(); }
  const renderer: SubtitleRenderer = {
    mount: (element) => { element.appendChild(canvas); },
    configure() {},
    pushPacket() {},
    clear() {},
    render(time, width, height) {
      if (!ass || failed || !active() || !width || !height) return;
      void ass.manualRender({ expectedDisplayTime: performance.now(), mediaTime: time, width, height }).catch(() => {
        if (failed) return;
        failed = true;
        media.setSubtitleRenderer(null);
        player.removeSubtitleCues(lang);
        const url = URL.createObjectURL(new Blob([subtitleToVtt(raw)], { type: "text/vtt" }));
        player.addSubtitleTrack({ url, lang, label, format: "vtt" });
        void player.selectSubtitleLang(lang).catch(() => {});
        window.addEventListener("pagehide", (event) => { if (!event.persisted) URL.revokeObjectURL(url); });
      });
    },
    setDelay(seconds) { if (ass) ass.timeOffset = -seconds; },
    destroy: cleanup
  };
  try {
    player.appendSubtitleCues(lang, label, [cue]);
    if (!(await player.selectSubtitleLang(lang))) throw new Error("External subtitle was not selected");
    media.setSubtitleRenderer(renderer);
    if (!canvas.isConnected) throw new Error("Movi subtitle overlay is unavailable");
    media.addEventListener("subtitletrackchange", update);
    ass = new JASSUB({ canvas, ...options });
    await ass.ready;
    update();
    window.addEventListener("pagehide", (event) => {
      if (!event.persisted) media.setSubtitleRenderer(null);
    });
    return true;
  } catch {
    media.setSubtitleRenderer(null);
    await cleanup();
    player.removeSubtitleCues(lang);
    return false;
  }
}
