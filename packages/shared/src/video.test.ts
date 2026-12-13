import { describe, expect, it } from "vite-plus/test";

import {
  parseVideoCaptions,
  parseYouTubeOEmbed,
  parseYouTubeVideoSource,
  videoAttachmentLabel,
  videoMimeType,
  videoTranscriptWebVtt,
  youtubeWatchUrl,
} from "./video.ts";

describe("videoMimeType", () => {
  it("recognizes a saved video with a generic picker MIME type", () => {
    expect(videoMimeType({ name: "Recording.MOV", mimeType: "application/octet-stream" })).toBe(
      "video/quicktime",
    );
  });

  it("recognizes MPEG transport-stream recordings without treating TypeScript files as video", () => {
    expect(videoMimeType({ name: "clamp.ts", mimeType: "video/mp2t" })).toBeNull();
    expect(videoMimeType({ name: "clamp.ts", mimeType: "video/vnd.dlna.mpeg-tts" })).toBeNull();
    expect(videoMimeType({ name: "clamp.mts", mimeType: "video/mp2t" })).toBeNull();
    expect(videoMimeType({ name: "recording.m2t", mimeType: "video/mp2t" })).toBe("video/mp2t");
    expect(videoMimeType({ name: "clip.m2ts", mimeType: "video/mp2t" })).toBe("video/mp2t");
    expect(videoMimeType({ name: "recording.m2t", mimeType: "video/vnd.dlna.mpeg-tts" })).toBe(
      "video/mp2t",
    );
  });
});

describe("YouTube video sources", () => {
  const id = "dQw4w9WgXcQ";
  it.each([
    `https://www.youtube.com/watch?v=${id}&t=1m5s`,
    `https://youtu.be/${id}?t=65`,
    `https://m.youtube.com/shorts/${id}#t=65s`,
    `https://www.youtube-nocookie.com/embed/${id}?start=65`,
    `https://youtube.com/live/${id}?t=65`,
  ])("normalizes %s to the same video and start time", (url) => {
    const source = parseYouTubeVideoSource(url);
    expect(source).toEqual({ videoId: id, startSeconds: 65 });
    expect(youtubeWatchUrl(source!)).toBe(`https://www.youtube.com/watch?v=${id}&t=65s`);
  });

  it.each([
    `https://www.youtube.com.evil.example/watch?v=${id}`,
    `https://person@youtu.be/${id}`,
    `file://youtu.be/${id}`,
    `https://youtu.be/${id}?t=invalid`,
    `https://youtu.be/${id}?start=-2`,
    `https://youtu.be/${id}/playlist`,
    "https://youtube.com/watch?v=short",
    `Watch this: https://youtu.be/${id}`,
    `\`\`\`js\nconst url = "https://youtu.be/${id}";\n\`\`\``,
    "https://example.com/recording.mp4",
  ])("keeps unsupported or embedded content as text (%s)", (url) => {
    expect(parseYouTubeVideoSource(url)).toBeNull();
  });
});

describe("YouTube metadata", () => {
  it("keeps only bounded title and channel text from oEmbed", () => {
    expect(
      parseYouTubeOEmbed({
        title: "  Design	 with   Claude ",
        author_name: "Chase AI",
        html: "<iframe>",
      }),
    ).toEqual({ title: "Design with Claude", channel: "Chase AI" });
    expect(parseYouTubeOEmbed({ title: 42, author_name: " " })).toEqual({});
    expect(parseYouTubeOEmbed(null)).toEqual({});
    expect(parseYouTubeOEmbed({ title: "x".repeat(400) }).title).toHaveLength(300);
  });

  it("labels a video by its title, falling back to the file name", () => {
    const youtube = { videoId: "N-vO8lhdxS4", startSeconds: 0 };
    expect(
      videoAttachmentLabel({ name: "a.url", video: { youtube: { ...youtube, title: "T" } } }),
    ).toBe("T");
    expect(videoAttachmentLabel({ name: "YouTube N-vO8lhdxS4.url", video: { youtube } })).toBe(
      "YouTube N-vO8lhdxS4",
    );
    expect(videoAttachmentLabel({ name: "clip.mp4" })).toBe("clip.mp4");
  });
});

describe("video captions", () => {
  it("preserves original millisecond timestamps from SRT and round-trips WebVTT", () => {
    const transcript = parseVideoCaptions("1\r\n00:01:02,030 --> 00:01:05,040\r\nFirst cue.\r\n");
    expect(transcript?.segments).toEqual([{ startMs: 62_030, endMs: 65_040, text: "First cue." }]);
    expect(parseVideoCaptions(videoTranscriptWebVtt(transcript!))).toEqual(transcript);
  });

  it("rejects invalid ranges and oversized content", () => {
    expect(parseVideoCaptions("00:02.000 --> 00:01.000\nInvalid")).toBeNull();
    expect(parseVideoCaptions(`00:01.000 --> 00:02.000\n${"a".repeat(33_000)}`)).toBeNull();
  });
});
