import {
  VIDEO_TRANSCRIPT_MAX_CHARS,
  VIDEO_TRANSCRIPTION_MAX_SECONDS,
  type EnvironmentId,
  type VideoAttachmentOptions,
} from "@t3tools/contracts";
import { transcribeEnvironmentVideo } from "@t3tools/client-runtime/voice-input";
import { parseVideoCaptions } from "@t3tools/shared/video";
import * as Option from "effect/Option";
import { part, plural, useGT } from "gt-react";
import { Settings2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { usePreparedConnection } from "../../state/session";
import { runEnvironmentSpeech } from "../../speech/runEnvironmentSpeech";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { composerFloatingLayerProps } from "./composerEventScope";

export function VideoAttachmentSettings({
  name,
  video,
  environmentId,
  uploadedId,
  onChange,
}: {
  readonly name: string;
  readonly video: VideoAttachmentOptions;
  readonly environmentId: EnvironmentId;
  readonly uploadedId: string | undefined;
  readonly onChange: (video: Partial<VideoAttachmentOptions>) => void;
}) {
  const gt = useGT();
  const picker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState(false);
  const [transcriptionFailed, setTranscriptionFailed] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const request = useRef<AbortController>(null);
  const prepared = Option.getOrNull(usePreparedConnection(environmentId));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancel the environment request when its attachment is removed
  useEffect(() => () => request.current?.abort(), []);

  const cancel = () => {
    request.current?.abort();
    request.current = null;
    setTranscribing(false);
  };
  const transcribe = async () => {
    if (!prepared || !uploadedId || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setTranscribing(true);
    setTranscriptionFailed(false);
    try {
      const transcript = await runEnvironmentSpeech(
        transcribeEnvironmentVideo(prepared, uploadedId),
        { signal: controller.signal },
      );
      if (!controller.signal.aborted) onChange({ transcript });
    } catch {
      if (!controller.signal.aborted) setTranscriptionFailed(true);
    } finally {
      if (request.current === controller) cancel();
    }
  };
  const reference = video.youtube ? gt`Link only` : gt`File reference`;
  const count = video.transcript?.segments.length ?? 0;
  const youtubeTranscript = video.youtube?.captions !== undefined;
  const modes = [
    {
      value: "auto",
      label: youtubeTranscript ? gt`Auto · Link and transcript` : gt`Auto · ${{ reference }}`,
    },
    { value: "file-reference", label: reference },
    { value: "transcript-only", label: gt`Transcript only` },
  ] as const;
  const importCaptions = async (file: File) => {
    const transcript =
      file.size <= VIDEO_TRANSCRIPT_MAX_CHARS * 4
        ? await file.text().then(parseVideoCaptions, () => null)
        : null;
    setError(transcript === null);
    if (transcript) onChange({ transcript });
  };
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <DialogTrigger
        render={
          <Button variant="ghost" size="icon-xs" aria-label={gt`Video settings for ${{ name }}`} />
        }
      >
        <Settings2Icon />
      </DialogTrigger>
      <DialogPopup {...composerFloatingLayerProps} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{gt`Video settings`}</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-3">
            <Select
              items={modes}
              value={video.delivery}
              onValueChange={(delivery) => {
                if (delivery !== null) onChange({ delivery });
              }}
            >
              <SelectTrigger aria-label={gt`Video delivery`}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                {modes.map(({ value, label }) => (
                  <SelectItem
                    key={value}
                    value={value}
                    disabled={value === "transcript-only" && !video.transcript}
                  >
                    {label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
            <p className="text-sm text-muted-foreground">
              {video.delivery === "transcript-only"
                ? gt`The provider receives timestamped text. The original stays in the attachment.`
                : youtubeTranscript && video.delivery === "auto"
                  ? gt`The agent receives the YouTube link and a file with the full timestamped transcript. Native video delivery is unavailable.`
                  : video.youtube
                    ? gt`The provider receives a YouTube link. Native video delivery is unavailable.`
                    : gt`The agent receives a path on the environment. Native video delivery is unavailable.`}
            </p>
            <input
              ref={picker}
              hidden
              type="file"
              accept=".srt,.vtt"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void importCaptions(file);
              }}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={transcribing}
              onClick={() => picker.current?.click()}
            >
              {video.transcript ? gt`Replace captions` : gt`Import captions`}
            </Button>
            {video.transcript ? (
              <p className="text-xs text-muted-foreground">
                {gt`${plural({ count }, { one: part`${{ count }} segment`, other: part`${{ count }} segments` })}`}
              </p>
            ) : null}
            {!video.youtube && video.transcript?.source !== "environment" ? (
              <div className="space-y-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!transcribing && (!uploadedId || !prepared)}
                  onClick={transcribing ? cancel : () => void transcribe()}
                >
                  {transcribing
                    ? gt`Cancel transcription`
                    : gt`Transcribe first ${{ minutes: VIDEO_TRANSCRIPTION_MAX_SECONDS / 60 }} minutes`}
                </Button>
                <p className="text-xs text-muted-foreground" role="status">
                  {transcribing
                    ? gt`Transcribing on the environment…`
                    : !uploadedId
                      ? gt`Transcription is available once the upload finishes.`
                      : gt`Uses FFmpeg and the installed speech model on the environment.`}
                </p>
              </div>
            ) : null}
            {transcriptionFailed ? (
              <p role="alert" className="text-sm text-destructive">
                {gt`Transcription failed. Check FFmpeg and the environment speech model, then retry or import captions.`}
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {gt`Could not import captions. Choose a valid SRT or WebVTT file with a shorter excerpt.`}
              </p>
            ) : null}
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
