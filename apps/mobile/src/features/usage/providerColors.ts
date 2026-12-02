import type { UsageProviderKind } from "@t3tools/contracts";

export function providerColors(scheme: "light" | "dark"): Record<UsageProviderKind, string> {
  return {
    claude: "#d97757",
    codex: scheme === "dark" ? "#e6e6e6" : "#3c3c43",
    grok: scheme === "dark" ? "#a1a1aa" : "#52525b",
    cursor: "#8b8b8b",
    opencode: "#5b9bbd",
    antigravity: "#8c7bd1",
    pi: "#4d9f8a",
    muse: "#0866ff",
  };
}

export type ThirdPartyStripeColors = { readonly claude: string; readonly gpt: string };

/** Claude and GPT stripes over Antigravity's purple; below ~65% opacity light ones fall under 3:1. */
export function thirdPartyStripeColors(scheme: "light" | "dark"): ThirdPartyStripeColors {
  return scheme === "dark"
    ? { claude: "#f08c62", gpt: "#f1f3f7" }
    : { claude: "#8f3312", gpt: "#4b4860" };
}
