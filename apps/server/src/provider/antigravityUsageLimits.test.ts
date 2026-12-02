import { EMPTY_TOTALS, type UsageRecord } from "@t3tools/provider-core/server/usage";
import { describe, expect, it } from "vite-plus/test";

import { estimateAntigravityUsageLimits } from "./antigravityUsageLimits.ts";

const nowMs = Date.parse("2026-11-29T12:00:00.000Z");
const hour = 3_600_000;

const record = (model: string, hoursAgo: number, uncachedInputTokens: number): UsageRecord => ({
  provider: "antigravity",
  timestampMs: nowMs - hoursAgo * hour,
  model,
  sessionId: "session",
  totals: { ...EMPTY_TOTALS, uncachedInputTokens },
  reportedCostUsd: null,
  speed: "standard",
  dedupeKey: null,
});

describe("estimateAntigravityUsageLimits", () => {
  it("shows empty Gemini bars without history and hides Claude & GPT until they are used", () => {
    expect(estimateAntigravityUsageLimits({ records: [], nowMs }).windows).toEqual([
      {
        id: "gemini-session",
        kind: "session",
        label: "Session (estimated)",
        usedPercent: 0,
        windowDurationMins: 300,
      },
      {
        id: "gemini-weekly",
        kind: "weekly",
        label: "Weekly (estimated)",
        usedPercent: 0,
        windowDurationMins: 10_080,
      },
    ]);
  });

  it("splits pools and resets each window from its oldest counted request", () => {
    const limits = estimateAntigravityUsageLimits({
      records: [
        record("gemini-3.7-flash-high", 1, 1_280_000),
        record("gemini-4-argon", 30, 4_790_000),
        record("claude-opus-4-6", 2, 2_500_000),
        record("gemini-4-argon", 24 * 8, 99_000_000),
      ],
      nowMs,
    });
    expect(
      limits.windows.map(({ id, usedPercent, resetsAt }) => ({ id, usedPercent, resetsAt })),
    ).toEqual([
      { id: "gemini-session", usedPercent: 10, resetsAt: "2026-11-29T16:00:00.000Z" },
      { id: "thirdParty-session", usedPercent: 50, resetsAt: "2026-11-29T15:00:00.000Z" },
      { id: "gemini-weekly", usedPercent: 12.7, resetsAt: "2026-12-05T06:00:00.000Z" },
      { id: "thirdParty-weekly", usedPercent: 8.3, resetsAt: "2026-12-06T10:00:00.000Z" },
    ]);
  });

  it("caps an over-budget window at 100%", () => {
    const limits = estimateAntigravityUsageLimits({
      records: [record("gemini-3.7-flash-high", 1, 50_000_000)],
      nowMs,
    });
    expect(limits.windows.map((window) => window.usedPercent)).toEqual([100, 100]);
  });
});
