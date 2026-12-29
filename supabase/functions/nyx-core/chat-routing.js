/**
 * Narrow routing helpers for explicitly no-action, fixed-reply chat turns.
 * They keep acknowledgements/readiness checks out of the full studio planner.
 */
export function isExplicitNoActionFixedReply(message = "") {
  const text = String(message || "").trim();
  const asksForFixedReply = /\b(?:reply|respond|answer)\s+(?:with\s+)?(?:exactly\s+)?(?:ready|ok|hello|hi)\b/i.test(text);
  const explicitlyForbidsWork = /\b(?:do not|don't|never)\b.{0,120}\b(?:create|execute|save|start)\b/i.test(text) &&
    /\b(?:project|studio operation|studio work|deliverable)\b/i.test(text);
  return asksForFixedReply && explicitlyForbidsWork && text.length <= 500;
}

export function createNoActionConversationEnvelope({ response, leadStudio, contractVersion = 3 } = {}) {
  return {
    response: String(response || "").trim() || "READY",
    summary: "No-action conversational reply.",
    deliverables: [],
    sources: [],
    followUpQuestion: null,
    productionStatus: "planning",
    memoryUpdate: null,
    projectCanon: null,
    executionPlan: {
      contractVersion,
      mode: "conversation",
      leadStudio: String(leadStudio || "games"),
      supportingStudios: [],
      preserveExistingAssets: true,
      researchRequired: false,
      operations: [],
      clarification: null
    }
  };
}
