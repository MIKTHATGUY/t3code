import { YOUTUBE_TRANSCRIPT_MAX_CHARS, type YouTubeVideoDetails } from "@t3tools/contracts";
import { formatVideoTimestamp, parseYouTubeOEmbed, youtubeOEmbedUrl } from "@t3tools/shared/video";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

const PLAYER_URL = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
// The Android client returns caption URLs that work without a browser proof-of-origin token.
const PLAYER_CLIENT = { clientName: "ANDROID", clientVersion: "20.10.38" };
const TIMEDTEXT_PREFIX = "https://www.youtube.com/api/timedtext?";
const PARAGRAPH_MS = 30_000;

const CaptionTrack = Schema.Struct({
  baseUrl: Schema.String,
  languageCode: Schema.String,
  kind: Schema.optionalKey(Schema.String),
});

const PlayerResponse = Schema.Struct({
  videoDetails: Schema.optionalKey(
    Schema.Struct({
      title: Schema.optionalKey(Schema.String),
      author: Schema.optionalKey(Schema.String),
      lengthSeconds: Schema.optionalKey(Schema.String),
    }),
  ),
  captions: Schema.optionalKey(
    Schema.Struct({
      playerCaptionsTracklistRenderer: Schema.optionalKey(
        Schema.Struct({
          captionTracks: Schema.optionalKey(Schema.Array(CaptionTrack)),
          audioTracks: Schema.optionalKey(
            Schema.Array(
              Schema.Struct({
                captionTrackIndices: Schema.optionalKey(Schema.Array(Schema.Number)),
              }),
            ),
          ),
          defaultAudioTrackIndex: Schema.optionalKey(Schema.Number),
        }),
      ),
    }),
  ),
});

function decodeEntities(text: string): string {
  // Timed text escapes once for XML and often again for HTML (`&amp;#39;`).
  let decoded = text;
  for (let pass = 0; pass < 2; pass += 1) {
    decoded = decoded.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, code) => {
      const name = String(code).toLowerCase();
      if (name.startsWith("#")) {
        const point = name[1] === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
        return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
      }
      return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[name] ?? entity;
    });
  }
  return decoded;
}

/** Folds YouTube timed text into one timestamped paragraph per half minute. */
export function youtubeTimedTextTranscript(xml: string): string | undefined {
  const paragraphs: Array<{ startMs: number; words: Array<string> }> = [];
  for (const match of xml.matchAll(/<text\b[^>]*\bstart="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/g)) {
    const startMs = Math.round(Number(match[1]) * 1000);
    const text = decodeEntities(match[2]!.replace(/<[^>]*>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
    if (!Number.isSafeInteger(startMs) || text === "") continue;
    const last = paragraphs.at(-1);
    if (last && startMs - last.startMs < PARAGRAPH_MS) last.words.push(text);
    else paragraphs.push({ startMs, words: [text] });
  }
  const transcript = paragraphs
    .map(({ startMs, words }) => `[${formatVideoTimestamp(startMs)}] ${words.join(" ")}`)
    .join("\n");
  return transcript === "" ? undefined : transcript.slice(0, YOUTUBE_TRANSCRIPT_MAX_CHARS);
}

function cleanText(value: string | undefined, maxLength: number): string | undefined {
  const text = value?.replace(/\s+/g, " ").trim().slice(0, maxLength).trim();
  return text === "" ? undefined : text;
}

export const fetchYouTubeVideo = Effect.fn("YouTubeVideo.fetch")(function* (videoId: string) {
  const http = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk);
  const execute = (request: HttpClientRequest.HttpClientRequest) =>
    http
      .execute(request)
      .pipe(
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
      );
  const player = yield* execute(
    HttpClientRequest.post(PLAYER_URL).pipe(
      HttpClientRequest.bodyJsonUnsafe({ context: { client: PLAYER_CLIENT }, videoId }),
    ),
  ).pipe(
    Effect.flatMap(HttpClientResponse.schemaBodyJson(PlayerResponse)),
    Effect.orElseSucceed((): typeof PlayerResponse.Type => ({})),
  );
  const details = player.videoDetails;
  const oEmbed = details?.title
    ? {}
    : yield* execute(HttpClientRequest.get(youtubeOEmbedUrl({ videoId, startSeconds: 0 }))).pipe(
        Effect.flatMap((response) => response.json),
        Effect.map(parseYouTubeOEmbed),
        Effect.orElseSucceed(() => ({})),
      );
  const duration = Number(details?.lengthSeconds);
  const captionList = player.captions?.playerCaptionsTracklistRenderer;
  const tracks = captionList?.captionTracks ?? [];
  // Auto-dubbed videos list generated captions for every dub; the original audio's come first.
  const preferred =
    captionList?.audioTracks?.[captionList.defaultAudioTrackIndex ?? 0]?.captionTrackIndices?.[0];
  const track =
    (preferred === undefined ? undefined : tracks[preferred]) ??
    tracks.find(({ kind }) => kind !== "asr") ??
    tracks[0];
  const text =
    track && track.baseUrl.startsWith(TIMEDTEXT_PREFIX)
      ? yield* execute(HttpClientRequest.get(track.baseUrl.replace(/&fmt=[^&]*/g, ""))).pipe(
          Effect.flatMap((response) => response.text),
          Effect.map(youtubeTimedTextTranscript),
          Effect.orElseSucceed(() => undefined),
        )
      : undefined;
  const language = cleanText(track?.languageCode, 35);
  const title = cleanText(details?.title, 300) ?? oEmbed.title;
  const channel = cleanText(details?.author, 200) ?? oEmbed.channel;
  return {
    ...(title ? { title } : {}),
    ...(channel ? { channel } : {}),
    ...(Number.isSafeInteger(duration) && duration > 0 ? { durationSeconds: duration } : {}),
    ...(text && language ? { captions: { language, generated: track?.kind === "asr", text } } : {}),
  } satisfies YouTubeVideoDetails;
});
