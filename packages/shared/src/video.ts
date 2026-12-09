import { GENERIC_MIME_TYPES } from "./image.ts";
import {
  VIDEO_TRANSCRIPT_MAX_CHARS,
  type VideoTranscript,
  type YouTubeVideoSource,
} from "@t3tools/contracts";

const VIDEO_MIME_TYPE_BY_EXTENSION = new Map([
  ["avi", "video/x-msvideo"],
  ["m4v", "video/mp4"],
  ["mkv", "video/x-matroska"],
  ["mov", "video/quicktime"],
  ["mp4", "video/mp4"],
  ["ogv", "video/ogg"],
  ["webm", "video/webm"],
]);

export const VIDEO_FILE_EXTENSIONS = Object.freeze([...VIDEO_MIME_TYPE_BY_EXTENSION.keys()]);

export function videoMimeType(attachment: {
  readonly name: string;
  readonly mimeType: string;
}): string | null {
  const mimeType = attachment.mimeType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  if (mimeType.startsWith("video/") && !GENERIC_MIME_TYPES.has(mimeType)) return mimeType;
  if (mimeType !== "" && !GENERIC_MIME_TYPES.has(mimeType)) return null;
  const dotIndex = attachment.name.lastIndexOf(".");
  return dotIndex < 0
    ? null
    : (VIDEO_MIME_TYPE_BY_EXTENSION.get(attachment.name.slice(dotIndex + 1).toLowerCase()) ?? null);
}

function youtubeTimestamp(value: string): number | null {
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  const seconds = /^\d+$/.test(value)
    ? Number(value)
    : match && value !== ""
      ? Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0)
      : Number.NaN;
  return Number.isInteger(seconds) && seconds <= 2_147_483_647 ? seconds : null;
}

export function parseYouTubeVideoSource(text: string): YouTubeVideoSource | null {
  const trimmed = text.trim();
  if (!/^https?:\/\/[^\s<>"`]+$/i.test(trimmed)) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.username || url.password || url.port) return null;
  let videoId: string | null | undefined;
  switch (url.hostname) {
    case "youtu.be":
      videoId = /^\/([^/]+)\/?$/.exec(url.pathname)?.[1];
      break;
    case "youtube.com":
    case "www.youtube.com":
    case "m.youtube.com":
      videoId =
        url.pathname === "/watch"
          ? url.searchParams.get("v")
          : /^\/(?:shorts|embed|live)\/([^/]+)\/?$/.exec(url.pathname)?.[1];
      break;
    case "www.youtube-nocookie.com":
    case "youtube-nocookie.com":
      videoId = /^\/embed\/([^/]+)\/?$/.exec(url.pathname)?.[1];
      break;
  }
  if (!videoId || !/^[\w-]{11}$/.test(videoId)) return null;
  const timestamp =
    url.searchParams.get("t") ??
    url.searchParams.get("start") ??
    new URLSearchParams(url.hash.slice(1)).get("t");
  const startSeconds = timestamp === null ? 0 : youtubeTimestamp(timestamp);
  return startSeconds === null ? null : { videoId, startSeconds };
}

export function youtubeWatchUrl({ videoId, startSeconds }: YouTubeVideoSource): string {
  return `https://www.youtube.com/watch?v=${videoId}${startSeconds ? `&t=${startSeconds}s` : ""}`;
}

export function videoAttachmentLabel(attachment: {
  readonly name: string;
  readonly video?: { readonly youtube?: YouTubeVideoSource } | undefined;
}): string {
  return attachment.video?.youtube?.title ?? attachment.name.replace(/\.url$/i, "");
}

export function youtubeThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

/** YouTube's public oEmbed endpoint: title and channel, no API key. */
export function youtubeOEmbedUrl(source: YouTubeVideoSource): string {
  return `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(youtubeWatchUrl({ videoId: source.videoId, startSeconds: 0 }))}`;
}

/** Attachment file body: the link alone, or a header and the timestamped transcript. */
export function youtubeAttachmentText(source: YouTubeVideoSource, transcript?: string): string {
  const url = youtubeWatchUrl(source);
  if (!transcript) return url;
  const captions = source.captions;
  return `${[
    `YouTube video: ${url}`,
    source.title ? `Title: ${source.title}` : null,
    source.channel ? `Channel: ${source.channel}` : null,
    source.durationSeconds
      ? `Duration: ${formatVideoTimestamp(source.durationSeconds * 1000)}`
      : null,
    captions
      ? `Transcript: ${captions.generated ? "auto-generated" : "uploaded"} captions (${captions.language})`
      : null,
  ]
    .filter(Boolean)
    .join("\n")}\n\n${transcript}\n`;
}

/** Rough count for English-like text; providers tokenize differently. */
function approximateTokens(chars: number): number {
  return Math.ceil(chars / 4);
}

/** Text the provider can take in for this video, or undefined when it only gets a link or path. */
export function videoTokenEstimate(attachment: {
  readonly sizeBytes: number;
  readonly video?:
    | {
        readonly delivery: string;
        readonly youtube?: YouTubeVideoSource;
        readonly transcript?: VideoTranscript;
      }
    | undefined;
}): number | undefined {
  const video = attachment.video;
  if (video?.delivery === "transcript-only" && video.transcript) {
    return approximateTokens(JSON.stringify(video.transcript).length);
  }
  if (video?.delivery === "auto" && video.youtube?.captions) {
    return approximateTokens(attachment.sizeBytes);
  }
  return undefined;
}

function oEmbedText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim().slice(0, maxLength).trim();
  return text === "" ? undefined : text;
}

export function parseYouTubeOEmbed(json: unknown): Pick<YouTubeVideoSource, "title" | "channel"> {
  if (typeof json !== "object" || json === null) return {};
  const record = json as Record<string, unknown>;
  const title = oEmbedText(record.title, 300);
  const channel = oEmbedText(record.author_name, 200);
  return { ...(title ? { title } : {}), ...(channel ? { channel } : {}) };
}

export function formatVideoTimestamp(
  ms: number,
  precision: "seconds" | "milliseconds" = "seconds",
) {
  const seconds = Math.floor(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const clock = [minutes, seconds % 60].map((part) => String(part).padStart(2, "0")).join(":");
  if (precision === "milliseconds") {
    return `${String(hours).padStart(2, "0")}:${clock}.${String(ms % 1000).padStart(3, "0")}`;
  }
  return hours > 0 ? `${hours}:${clock}` : clock;
}

function parseCaptionTime(value: string): number | null {
  const match = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/.exec(value);
  if (!match) return null;
  const time =
    ((Number(match[1] ?? 0) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000 +
    Number(match[4]);
  return Number.isSafeInteger(time) ? time : null;
}

export function parseVideoCaptions(text: string): VideoTranscript | null {
  if (text.length > VIDEO_TRANSCRIPT_MAX_CHARS) return null;
  const segments: Array<VideoTranscript["segments"][number]> = [];
  for (const block of text
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/(?:\r?\n[\t ]*){2,}/)) {
    const lines = block.split(/\r?\n/);
    if (/^(?:WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0] ?? "")) continue;
    const timingIndex = lines[0]?.includes("-->") ? 0 : 1;
    const match = /^([^\s]+)[\t ]+-->[\t ]+([^\s]+)(?:[\t ].*)?$/.exec(lines[timingIndex] ?? "");
    if (!match) return null;
    const startMs = parseCaptionTime(match[1]!);
    const endMs = parseCaptionTime(match[2]!);
    const cue = lines
      .slice(timingIndex + 1)
      .join("\n")
      .trim();
    if (startMs === null || endMs === null || endMs <= startMs || !cue || cue.length > 4_000) {
      return null;
    }
    segments.push({ startMs, endMs, text: cue });
  }
  const transcript = {
    source: "captions",
    segments: segments.sort((a, b) => a.startMs - b.startMs),
  } satisfies VideoTranscript;
  return segments.length > 0 &&
    segments.length <= 1_000 &&
    JSON.stringify(transcript).length <= VIDEO_TRANSCRIPT_MAX_CHARS
    ? transcript
    : null;
}

export function videoTranscriptWebVtt(transcript: VideoTranscript): string {
  return `WEBVTT\n\n${transcript.segments
    .map(
      ({ startMs, endMs, text }) =>
        `${formatVideoTimestamp(startMs, "milliseconds")} --> ${formatVideoTimestamp(endMs, "milliseconds")}\n${text}`,
    )
    .join("\n\n")}\n`;
}
