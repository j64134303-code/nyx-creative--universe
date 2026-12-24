/**
 * NYX's single semantic decision contract.
 *
 * The AI planner is the only component that interprets creator language.
 * Browser and executor layers consume this validated decision; they do not
 * infer intent from creator-message keywords.
 */
export const NYX_SEMANTIC_CONTRACT_VERSION = 1 as const;

export const NYX_SEMANTIC_INTENTS = [
  "conversation",
  "question",
  "new_task",
  "continue",
  "correction",
  "approval",
  "cancellation",
  "clarification_response"
] as const;

export const NYX_SEMANTIC_ACTIONS = [
  "answer",
  "execute",
  "resume",
  "revise",
  "approve",
  "cancel",
  "clarify",
  "none"
] as const;

export type NYXSemanticIntent = typeof NYX_SEMANTIC_INTENTS[number];
export type NYXSemanticAction = typeof NYX_SEMANTIC_ACTIONS[number];

export type NYXSemanticDecision = {
  contractVersion: typeof NYX_SEMANTIC_CONTRACT_VERSION;
  intent: NYXSemanticIntent;
  action: NYXSemanticAction;
  studioId: string | null;
  resolvedRequest: string;
  referencedProjectId: string | null;
  referencedRunId: string | null;
  confidence: number;
  clarificationQuestion: string | null;
};

const CANONICAL_STUDIOS = new Set([
  "film", "music", "books", "voice", "games", "marketing",
  "characters", "audio", "animation", "comedy", "audiobooks", "research"
]);

const cleanText = (value: unknown, limit: number): string =>
  typeof value === "string" ? value.replace(/\u0000/g, "").trim().slice(0, limit) : "";

export function validateNYXSemanticDecision(value: unknown): NYXSemanticDecision {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("NYX planner did not return a semantic decision object.");
  }

  const raw = value as Record<string, unknown>;
  const intent = raw.intent;
  const action = raw.action;
  const studioId = raw.studioId == null ? null : cleanText(raw.studioId, 40);
  const confidence = Number(raw.confidence);

  if (!NYX_SEMANTIC_INTENTS.includes(intent as NYXSemanticIntent)) {
    throw new TypeError("NYX planner returned an unsupported semantic intent.");
  }
  if (!NYX_SEMANTIC_ACTIONS.includes(action as NYXSemanticAction)) {
    throw new TypeError("NYX planner returned an unsupported semantic action.");
  }
  if (studioId !== null && !CANONICAL_STUDIOS.has(studioId)) {
    throw new TypeError("NYX planner selected an unregistered studio.");
  }
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    throw new TypeError("NYX planner returned an invalid semantic confidence.");
  }

  const resolvedRequest = cleanText(raw.resolvedRequest, 12000);
  if (["execute", "resume", "revise"].includes(String(action)) && !resolvedRequest) {
    throw new TypeError("An actionable NYX semantic decision must preserve its resolved request.");
  }

  const clarificationQuestion = cleanText(raw.clarificationQuestion, 1000) || null;
  if (action === "clarify" && !clarificationQuestion) {
    throw new TypeError("A clarification decision must include one focused question.");
  }

  return {
    contractVersion: NYX_SEMANTIC_CONTRACT_VERSION,
    intent: intent as NYXSemanticIntent,
    action: action as NYXSemanticAction,
    studioId,
    resolvedRequest,
    referencedProjectId: cleanText(raw.referencedProjectId, 120) || null,
    referencedRunId: cleanText(raw.referencedRunId, 180) || null,
    confidence,
    clarificationQuestion
  };
}
