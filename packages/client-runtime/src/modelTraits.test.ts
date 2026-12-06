import type { ProviderOptionDescriptor } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildTraitsTriggerDisplay,
  getDescriptorStringValue,
  modelCapabilityTags,
} from "./modelTraits.ts";

describe("buildTraitsTriggerDisplay", () => {
  it.each([
    { currentValue: undefined, defaultValue: undefined, value: null, label: "Thinking" },
    { currentValue: undefined, defaultValue: "high", value: "high", label: "High" },
    { currentValue: "low", defaultValue: undefined, value: "low", label: "Low" },
    { currentValue: "max", defaultValue: "high", value: "max", label: "Max" },
    { id: "effort", currentValue: undefined, defaultValue: undefined, value: null, label: "" },
  ])("labels Pi thinking without inventing a selection: $label ($value)", (input) => {
    const descriptor: Extract<ProviderOptionDescriptor, { type: "select" }> = {
      id: input.id ?? "thinking",
      label: "Thinking",
      type: "select",
      options: ["low", "high", "max"].map((id) => ({
        id,
        label: id[0]!.toUpperCase() + id.slice(1),
        ...(id === input.defaultValue ? { isDefault: true } : {}),
      })),
      ...(input.currentValue ? { currentValue: input.currentValue } : {}),
    };

    expect(
      buildTraitsTriggerDisplay({
        descriptors: [descriptor],
        primarySelectDescriptorId: descriptor.id,
        ultrathinkPromptControlled: false,
      }).label,
    ).toBe(input.label);
    expect(getDescriptorStringValue(descriptor)).toBe(input.value);
  });
});

describe("modelCapabilityTags", () => {
  it("reads reasoning, fast mode and a choosable context window from the model's controls", () => {
    const select = (id: string, options: ReadonlyArray<string>): ProviderOptionDescriptor => ({
      id,
      label: id,
      type: "select",
      options: options.map((option) => ({ id: option, label: option })),
    });
    expect(
      modelCapabilityTags([
        select("effort", ["low", "high"]),
        { id: "fastMode", label: "Fast", type: "boolean" },
        select("contextWindow", ["200k", "1m"]),
      ]),
    ).toEqual(["reasoning", "fast", "longContext"]);
    expect(modelCapabilityTags([select("contextWindow", ["200k"])])).toEqual([]);
    expect(modelCapabilityTags(undefined)).toEqual([]);
  });
});
