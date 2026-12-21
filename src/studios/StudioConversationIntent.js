/**
 * Recover continuation intent from the conversation structure before asking an
 * LLM to classify a short acknowledgement. This prevents "Ok", "finish it",
 * or similar replies from being treated as a fresh creative brief when the
 * creator has already supplied the actual brief in this same conversation.
 *
 * This is deliberately conservative: it requires a recent substantive user
 * brief, a later assistant response, and no pending paid approval.
 */
export function resolveDeterministicConversationContinuation({
  message = "",
  history = [],
  activeWorkflow = {}
} = {}) {
  const current = String(message || "").trim();
  if (!current || activeWorkflow.hasPendingPaidApproval === true ||
      activeWorkflow.hasPendingVideoEstimate === true) return null;

  const normalized = current.toLowerCase().replace(/[.!?]+$/g, "").trim();
  const acknowledgement =
    /^(?:ok|okay|yeah|yes|sure|go ahead|proceed|continue|carry on|keep going|resume|do it|complete it|finish it|finish the job|complete the job|continue it|build it|make it happen|start it)$/i.test(normalized);
  if (!acknowledgement) return null;

  const entries = Array.isArray(history) ? history : [];
  let lastBriefIndex = -1;
  let lastBrief = "";
  for (let index = 0; index < entries.length; index += 1) {
    const item = entries[index];
    if (item?.role !== "user" || typeof item.content !== "string") continue;
    const content = item.content.trim();
    if (content.length < 80 ||
        ["sending", "failed"].includes(item.metadata?.deliveryStatus)) continue;
    lastBriefIndex = index;
    lastBrief = content;
  }
  if (lastBriefIndex < 0 || !lastBrief) return null;

  // There must be a response after the brief. If the creator supplied the
  // brief as the current message, it is a new request, not a continuation.
  const assistantResponded = entries.slice(lastBriefIndex + 1).some(item =>
    item?.role === "assistant" &&
    !["sending", "failed"].includes(item.metadata?.deliveryStatus)
  );
  if (!assistantResponded) return null;

  return {
    intent: "continue",
    confidence: 0.99,
    reason: "Short acknowledgement follows a substantive creator brief and an assistant response in the same conversation."
  };
}
