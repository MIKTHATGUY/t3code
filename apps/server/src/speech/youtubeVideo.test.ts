import { describe, expect, it } from "vite-plus/test";
import { youtubeTimedTextTranscript } from "./youtubeVideo.ts";

describe("YouTube timed text", () => {
  it("decodes double-escaped cues into half-minute paragraphs", () => {
    const xml = [
      '<?xml version="1.0" encoding="utf-8" ?><transcript>',
      '<text start="0.1" dur="4.9">So, it&amp;#39;s   five</text>',
      '<text start="3.5" dur="3.9">hours &lt;long&gt;</text>',
      '<text start="31" dur="2"></text>',
      '<text start="3725.4" dur="2"><font color="#fff">Fin</font></text>',
      "</transcript>",
    ].join("");
    expect(youtubeTimedTextTranscript(xml)).toBe(
      "[00:00] So, it's five hours <long>\n[1:02:05] Fin",
    );
    expect(youtubeTimedTextTranscript("<transcript></transcript>")).toBeUndefined();
  });
});
