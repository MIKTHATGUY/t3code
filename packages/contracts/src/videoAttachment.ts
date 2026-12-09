import * as Schema from "effect/Schema";
import { NonNegativeInt, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const YOUTUBE_ATTACHMENT_MIME_TYPE = "video/x-youtube";
export const VIDEO_TRANSCRIPT_MAX_CHARS = 32_000;
export const VIDEO_TRANSCRIPTION_MAX_SECONDS = 120;
export const YOUTUBE_TRANSCRIPT_MAX_CHARS = 2_000_000;

const YouTubeCaptionsInfo = Schema.Struct({
  language: TrimmedNonEmptyString.check(Schema.isMaxLength(35)),
  generated: Schema.Boolean,
});

export const YouTubeVideoSource = Schema.Struct({
  videoId: Schema.String.check(Schema.isPattern(/^[\w-]{11}$/)),
  startSeconds: NonNegativeInt.check(Schema.isLessThanOrEqualTo(2_147_483_647)),
  title: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(300))),
  channel: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(200))),
  durationSeconds: Schema.optionalKey(
    NonNegativeInt.check(Schema.isLessThanOrEqualTo(2_147_483_647)),
  ),
  /** Set when the attachment file holds the YouTube transcript instead of only the link. */
  captions: Schema.optionalKey(YouTubeCaptionsInfo),
});
export type YouTubeVideoSource = typeof YouTubeVideoSource.Type;

const VideoTranscriptSegment = Schema.Struct({
  startMs: NonNegativeInt,
  endMs: NonNegativeInt,
  text: TrimmedNonEmptyString.check(Schema.isMaxLength(4_000)),
}).check(Schema.makeFilter(({ startMs, endMs }) => endMs > startMs || "Invalid caption range."));

export const VideoTranscript = Schema.Struct({
  source: Schema.Literals(["captions", "environment"]),
  language: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(35))),
  segments: Schema.Array(VideoTranscriptSegment).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(1_000),
  ),
}).check(
  Schema.makeFilter(
    (transcript) =>
      JSON.stringify(transcript).length <= VIDEO_TRANSCRIPT_MAX_CHARS ||
      "The transcript is too long. Import a shorter excerpt.",
  ),
);
export type VideoTranscript = typeof VideoTranscript.Type;

export const VideoAttachmentOptions = Schema.Struct({
  youtube: Schema.optionalKey(YouTubeVideoSource),
  delivery: Schema.Literals(["auto", "file-reference", "transcript-only"]),
  transcript: Schema.optionalKey(VideoTranscript),
});
export type VideoAttachmentOptions = typeof VideoAttachmentOptions.Type;

export const YouTubeVideoDetails = Schema.Struct({
  title: YouTubeVideoSource.fields.title,
  channel: YouTubeVideoSource.fields.channel,
  durationSeconds: YouTubeVideoSource.fields.durationSeconds,
  captions: Schema.optionalKey(
    Schema.Struct({
      ...YouTubeCaptionsInfo.fields,
      text: TrimmedNonEmptyString.check(Schema.isMaxLength(YOUTUBE_TRANSCRIPT_MAX_CHARS)),
    }),
  ),
});
export type YouTubeVideoDetails = typeof YouTubeVideoDetails.Type;
