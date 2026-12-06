import type { ModelCapabilityTag } from "@t3tools/client-runtime/model-traits";
import { BrainIcon, ScrollTextIcon, ZapIcon } from "lucide-react";

const CAPABILITY_ICONS = {
  reasoning: BrainIcon,
  fast: ZapIcon,
  longContext: ScrollTextIcon,
} as const;

export function ModelCapabilityIcon(props: { tag: ModelCapabilityTag; className?: string }) {
  const Icon = CAPABILITY_ICONS[props.tag];
  return <Icon className={props.className} aria-hidden="true" />;
}
