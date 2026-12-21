/**
 * Resolve ordinary conversational follow-ups locally before the AI planner.
 * Short acknowledgements continue the existing brief; progress questions stay
 * read-only. Neither should be mistaken for a new project or intake interview.
 */
export function resolveDeterministicConversationContinuation({
  message = "",
  history = [],
  activeWorkflow = {}
} = {}) {
  const current = String(message || "").trim();
  if (!current) return null;

  const normalized = current.toLowerCase().replace(/[.!?]+$/g, "").trim();
  const acknowledgement =
    /^(?:ok|okay|yes please|go ahead|please proceed|proceed|continue|carry on|keep going|keep working|resume|do it|do that|complete it|finish it|finish the job|complete the job|continue it|continue working|build it|make it happen|start it|go on|let's do it|lets do it)$/i.test(normalized);
  const statusQuestion =
    /^(?:are you working(?: on it)?|are you still working(?: on it)?|is it working|is it still running|what(?:'s| is) happening|any updates?|what(?:'s| is) the status|how(?:'s| is) it going|how far (?:are you|have you) got|did you finish(?: it)?|is it done)$/i.test(normalized);
  if (!acknowledgement && !statusQuestion) return null;

  const entries = Array.isArray(history) ? history : [];
  let lastBriefIndex = -1;
  let lastBrief = "";
  for (let index = 0; index < entries.length; index += 1) {
    const item = entries[index];
    if (item?.role !== "user" || typeof item.content !== "string") continue;
    const content = item.content.trim();
    if (content.length < 40 ||
        ["sending", "failed"].includes(item.metadata?.deliveryStatus)) continue;
    lastBriefIndex = index;
    lastBrief = content;
  }
  if (lastBriefIndex < 0 || !lastBrief) return null;

  // A stale Film approval must not block a clearly different active brief
  // (for example, a game request entered after leaving Film production).
  // Only preserve the approval gate when the latest substantive brief is
  // itself asking for a video/film render.
  const isGameBrief = /\b(?:game|gameplay|platformer|horror|subway|level|player|enemy|guard|combat|boss|mobile controls)\b/i.test(lastBrief);
  const isVideoBrief = /\b(?:video|film|short film|reel|music video|render|export)\b/i.test(lastBrief);
  if (!isGameBrief && (
    activeWorkflow.hasPendingPaidApproval === true ||
    activeWorkflow.hasPendingVideoEstimate === true
  ) && isVideoBrief) return null;

  // There must be a response after the brief. If the creator supplied the
  // brief as the current message, it is a new request, not a continuation.
  const assistantReplies = entries.slice(lastBriefIndex + 1).filter(item =>
    item?.role === "assistant" &&
    !["sending", "failed"].includes(item.metadata?.deliveryStatus)
  );
  const lastAssistantReply = assistantReplies.at(-1);
  if (!lastAssistantReply) return null;
  const assistantText = String(lastAssistantReply.content || "").trim();
  // Do not treat "Ok" as execution approval when NYX is still asking for
  // missing details, preferences, a choice, or explicit confirmation.
  const assistantAskedToProceed = /\\b(?:shall i|should i|would you like me to|do you want me to)\\b[\\s\\S]{0,70}\\b(?:proceed|continue|start|build|create|finish|resume)\\b/i.test(assistantText);
  const assistantAskedForDetails = /\\b(?:which|what kind|what type|tell me|please specify|could you|choose|select|what would you like|what do you want)\\b/i.test(assistantText) ||
    (assistantText.endsWith("?") && !assistantAskedToProceed);
  if (assistantAskedForDetails && acknowledgement) return null;

  const genericAcknowledgement = /^(?:ok|okay|yes please)$/i.test(normalized);
  const assistantIndicatesWork = /\\b(?:planning (?:has )?started|work(?:ing)? (?:has )?started|production (?:has )?started|i(?:'m| am) working on|i(?:'ll| will) continue|continuing the existing|resuming the saved|resuming your|the next stage|run is underway|production is underway|i have started)\\b/i.test(assistantText);
  if (genericAcknowledgement && !assistantIndicatesWork && !assistantAskedToProceed) return null;

  if (statusQuestion) {
    return {
      intent: "question",
      confidence: 0.99,
      reason: "A progress question follows an existing creator brief; answer conversationally without starting or restarting production."
    };
  }

  return {
    intent: "continue",
    confidence: 0.99,
    reason: "A conversational acknowledgement follows a substantive creator brief and an assistant response in the same conversation."
  };
}
