import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { VideoTranscriptPanel } from "./VideoTranscriptPanel";

it("opens the transcript, searches captions, and seeks to the selected original timestamp", async () => {
  const seek = vi.fn();
  await using screen = await render(
    <VideoTranscriptPanel
      transcript={{
        source: "captions",
        language: "en",
        segments: [
          { startMs: 2000, endMs: 4000, text: "Open the terminal." },
          { startMs: 15_400, endMs: 18_000, text: "Switch to the editor." },
        ],
      }}
      onSeek={seek}
    />,
  );
  await expect.element(screen.getByText("Open the terminal.")).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Transcript" }).click();
  await expect.element(screen.getByText("Imported captions · en")).toBeVisible();
  await screen.getByRole("textbox", { name: "Search transcript" }).fill("editor");
  await expect.element(screen.getByText("Open the terminal.")).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Seek to 00:15" }).click();
  expect(seek).toHaveBeenCalledExactlyOnceWith(15_400);
});
