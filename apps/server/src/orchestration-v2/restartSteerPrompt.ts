import {
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2RunAttempt,
  withMessageSenderNote,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import { projectVideoMessageForProvider } from "../provider/videoAttachmentDelivery.ts";

import { isSlashCommandMessage } from "./ContextHandoffDelivery.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import { isProviderCommand } from "./runOutput.ts";

export const restartSteerPrompt = Effect.fn("ProviderTurnStartService.restartSteerPrompt")(
  function* (input: {
    readonly attempt: OrchestrationV2RunAttempt;
    readonly attempts: ReadonlyArray<OrchestrationV2RunAttempt>;
    readonly providerMessage: OrchestrationV2ConversationMessage;
    readonly manualResume: boolean;
    readonly supportsReceipts: boolean;
  }) {
    const { attempt, providerMessage } = input;
    const store = yield* ProjectionStore.ProjectionStoreV2;
    // Read after the interrupt settles so late receipts from the previous turn are visible.
    const carriedSteers =
      attempt.reason === "steering_restart" &&
      input.supportsReceipts &&
      !input.manualResume &&
      !isSlashCommandMessage(providerMessage) &&
      !isProviderCommand(providerMessage) &&
      input.attempts.some(
        (previous) =>
          previous.runId === attempt.runId &&
          previous.attemptOrdinal === attempt.attemptOrdinal - 1 &&
          previous.providerInstanceId === attempt.providerInstanceId &&
          previous.providerThreadId === attempt.providerThreadId,
      )
        ? (yield* store.getThreadRecords(providerMessage.threadId, ["turnItems"], {
            turnItemTypes: ["user_message"],
            turnItemStatuses: ["pending"],
            turnItemRunIds: [attempt.runId],
          })).turnItems
            .flatMap((item) =>
              item.type === "user_message" &&
              item.providerThreadId === attempt.providerThreadId &&
              item.messageId !== providerMessage.id &&
              !item.textOmitted &&
              !isSlashCommandMessage({ role: "user", text: item.text }) &&
              (item.inputIntent === "steer" || item.inputIntent === "promoted_queued_to_steer")
                ? [item]
                : [],
            )
            .toSorted((a, b) => a.ordinal - b.ordinal)
        : [];
    const promptMessages = [...carriedSteers, providerMessage];
    const projectedMessages = promptMessages.map((part) => {
      const projected = projectVideoMessageForProvider({
        text: part.text,
        records: part.context?.records ?? [],
        attachments: part.attachments,
      });
      return {
        part,
        text: withMessageSenderNote(part, projected.text),
        attachments: projected.attachments,
      };
    });
    const promptText = projectedMessages
      .map(({ part, text }, index) =>
        part.createdBy === "user" && projectedMessages[index - 1]?.part.createdBy === "agent"
          ? `User message:\n${text}`
          : text,
      )
      .join("\n\n");
    const promptAttachments = projectedMessages.flatMap(({ attachments }) => attachments);
    const rawAttachments = promptMessages.flatMap((part) => part.attachments);
    return {
      promptText,
      promptAttachments,
      rawAttachments,
      carriedSteerMessageIds: carriedSteers.map((steer) => steer.messageId),
    };
  },
);
