import {
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  VIDEO_TRANSCRIPTION_MAX_SECONDS,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import {
  PENDING_ATTACHMENT_THREAD_SEGMENT,
  parseAttachmentFileExtension,
  parseThreadSegmentFromAttachmentId,
  resolveAttachmentPathById,
} from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";

const demuxers = new Map([
  ["mp4", "mov"],
  ["m4v", "mov"],
  ["mov", "mov"],
  ["mkv", "matroska"],
  ["webm", "matroska"],
]);
const maximumPcmBytes = VIDEO_TRANSCRIPTION_MAX_SECONDS * 16_000 * 4;

export const extractVideoAudio = Effect.fn("VideoAudio.extract")(
  function* (attachmentId: string) {
    const config = yield* ServerConfig.ServerConfig;
    const fs = yield* FileSystem.FileSystem;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const demuxer = demuxers.get(parseAttachmentFileExtension(attachmentId) ?? "");
    const path =
      demuxer &&
      parseThreadSegmentFromAttachmentId(attachmentId) === PENDING_ATTACHMENT_THREAD_SEGMENT
        ? resolveAttachmentPathById({ attachmentId, attachmentsDir: config.attachmentsDir })
        : null;
    if (!path) return yield* Effect.fail("invalid_video" as const);
    const info = yield* fs.stat(path).pipe(Effect.mapError(() => "invalid_video" as const));
    if (info.type !== "File" || Number(info.size) > PROVIDER_SEND_TURN_MAX_FILE_BYTES) {
      return yield* Effect.fail("invalid_video" as const);
    }
    const command = ChildProcess.make(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-max_alloc",
        "67108864",
        "-threads",
        "1",
        "-protocol_whitelist",
        "file,pipe",
        "-f",
        demuxer!,
        ...(demuxer === "mov" ? ["-enable_drefs", "0"] : []),
        "-i",
        path,
        "-map",
        "0:a:0",
        "-vn",
        "-sn",
        "-dn",
        "-t",
        String(VIDEO_TRANSCRIPTION_MAX_SECONDS),
        "-ac",
        "1",
        "-ar",
        "16000",
        "-af",
        "aresample=async=1:first_pts=0,alimiter=limit=1:level=false:latency=true",
        "-f",
        "f32le",
        "pipe:1",
      ],
      { stdin: "ignore", stderr: "ignore", shell: false, forceKillAfter: "2 seconds" },
    );
    const child = yield* spawner
      .spawn(command)
      .pipe(Effect.mapError(() => "video_decoder_unavailable" as const));
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    yield* child.stdout.pipe(
      Stream.runForEach((chunk) => {
        bytes += chunk.length;
        if (bytes > maximumPcmBytes) return Effect.fail("invalid_video" as const);
        chunks.push(chunk);
        return Effect.void;
      }),
      Effect.mapError(() => "invalid_video" as const),
    );
    const code = yield* child.exitCode.pipe(Effect.mapError(() => "invalid_video" as const));
    if (code !== 0 || bytes === 0) return yield* Effect.fail("invalid_video" as const);
    return Buffer.concat(chunks, bytes);
  },
  Effect.scoped,
  Effect.timeoutOrElse({
    duration: "30 seconds",
    orElse: () => Effect.fail("invalid_video" as const),
  }),
);
