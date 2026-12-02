import type { ServerProviderUsageLimits, ServerProviderUsageWindow } from "@t3tools/contracts";
import type { UsageRecord } from "@t3tools/provider-core/server/usage";
import { clampPercent, makeUsageLimits } from "@t3tools/provider-core/server/usageLimits";
import { antigravityModelFamily } from "@t3tools/shared/usageLimits";
import * as DateTime from "effect/DateTime";

const SESSION_MINS = 5 * 60;
const WEEK_MINS = 7 * 24 * 60;
const MINUTE_MS = 60_000;

export const ANTIGRAVITY_USAGE_LIMITS_LOOKBACK_MS = WEEK_MINS * MINUTE_MS;

// Antigravity exposes no quota API. These weighted-token budgets were calibrated from observed
// limit hits, so the bars are estimates rather than the account's real quota.
const POOLS = {
  gemini: { label: "", session: 12_800_000, weekly: 47_900_000 },
  thirdParty: { label: "Claude & GPT ", session: 5_000_000, weekly: 30_000_000 },
} as const;

type Pool = keyof typeof POOLS;

const poolOf = (model: string): Pool => (antigravityModelFamily(model) ? "thirdParty" : "gemini");

// Cache reads cost a fraction of fresh input and output dominates compute, as in Google's pricing.
const weightedTokens = ({ totals }: UsageRecord) =>
  totals.uncachedInputTokens +
  totals.cachedInputTokens * 0.1 +
  totals.cacheCreationTokens * 1.25 +
  totals.outputTokens * 4;

const resetIso = (oldestMs: number | null, durationMins: number) =>
  oldestMs === null
    ? {}
    : { resetsAt: DateTime.formatIso(DateTime.makeUnsafe(oldestMs + durationMins * MINUTE_MS)) };

function poolWindows(
  pool: Pool,
  records: ReadonlyArray<UsageRecord>,
  nowMs: number,
): ReadonlyArray<ServerProviderUsageWindow> {
  const { label, session, weekly } = POOLS[pool];
  return (
    [
      ["session", "Session", SESSION_MINS, session],
      ["weekly", "Weekly", WEEK_MINS, weekly],
    ] as const
  ).map(([kind, name, durationMins, budget]) => {
    const inWindow = records.filter(
      (record) => record.timestampMs > nowMs - durationMins * MINUTE_MS,
    );
    const used = inWindow.reduce((sum, record) => sum + weightedTokens(record), 0);
    const oldestMs = inWindow.reduce<number | null>(
      (oldest, record) =>
        oldest === null || record.timestampMs < oldest ? record.timestampMs : oldest,
      null,
    );
    return {
      id: `${pool}-${kind}`,
      kind,
      label: `${label}${name} (estimated)`,
      usedPercent: Math.round(clampPercent((used / budget) * 100) * 10) / 10,
      windowDurationMins: durationMins,
      ...resetIso(oldestMs, durationMins),
    };
  });
}

/** Estimates Antigravity's rolling quotas from local token history; Claude/GPT bars appear once used. */
export function estimateAntigravityUsageLimits(input: {
  readonly records: ReadonlyArray<UsageRecord>;
  readonly nowMs: number;
}): ServerProviderUsageLimits {
  const recent = input.records.filter(
    (record) => record.timestampMs > input.nowMs - ANTIGRAVITY_USAGE_LIMITS_LOOKBACK_MS,
  );
  const thirdParty = recent.filter((record) => poolOf(record.model) === "thirdParty");
  const gemini = recent.filter((record) => poolOf(record.model) === "gemini");
  return makeUsageLimits({
    checkedAt: DateTime.formatIso(DateTime.makeUnsafe(input.nowMs)),
    windows: [
      ...poolWindows("gemini", gemini, input.nowMs),
      ...(thirdParty.length > 0 ? poolWindows("thirdParty", thirdParty, input.nowMs) : []),
    ],
  });
}
