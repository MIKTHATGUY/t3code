import type { VideoTranscript } from "@t3tools/contracts";
import { formatVideoTimestamp, videoTranscriptWebVtt } from "@t3tools/shared/video";
import { useGT } from "gt-react";
import { useState } from "react";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { toastManager } from "../ui/toast";

export function VideoTranscriptPanel({
  transcript,
  onSeek,
}: {
  readonly transcript: VideoTranscript;
  readonly onSeek: (ms: number) => void;
}) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const search = query.trim().toLocaleLowerCase();
  const cueOccurrences = new Map<string, number>();
  const vtt = () => videoTranscriptWebVtt(transcript);
  const exportTranscript = () => {
    const url = URL.createObjectURL(new Blob([vtt()], { type: "text/vtt" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "transcript.vtt";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="w-full max-w-[var(--media-width)] rounded-lg border border-border bg-background text-foreground">
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {gt`Transcript`}
      </Button>
      {expanded ? (
        <div className="space-y-2 p-2 pt-0">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={gt`Search transcript`}
              placeholder={gt`Search transcript`}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              className="min-w-30 flex-1"
            />
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                void navigator.clipboard.writeText(vtt()).catch(() =>
                  toastManager.add({
                    type: "error",
                    title: gt`Could not copy the transcript.`,
                  }),
                )
              }
            >
              {gt`Copy`}
            </Button>
            <Button variant="ghost" size="sm" onClick={exportTranscript}>
              {gt`Export WebVTT`}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {[
              transcript.source === "captions"
                ? gt`Imported captions`
                : gt`Environment transcription`,
              transcript.language,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <ul className="max-h-[min(22vh,14rem)] space-y-1 overflow-y-auto text-sm">
            {transcript.segments.map((cue) => {
              if (search && !cue.text.toLocaleLowerCase().includes(search)) return null;
              const cueKey = JSON.stringify([cue.startMs, cue.endMs, cue.text]);
              const occurrence = (cueOccurrences.get(cueKey) ?? 0) + 1;
              cueOccurrences.set(cueKey, occurrence);
              return (
                <li key={`${cueKey}:${occurrence}`} className="flex items-start gap-2">
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label={gt`Seek to ${{ time: formatVideoTimestamp(cue.startMs) }}`}
                    onClick={() => onSeek(cue.startMs)}
                  >
                    <span className="font-mono tabular-nums">
                      {formatVideoTimestamp(cue.startMs)}
                    </span>
                  </Button>
                  <span className="min-w-0 whitespace-pre-wrap break-words py-1">{cue.text}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
