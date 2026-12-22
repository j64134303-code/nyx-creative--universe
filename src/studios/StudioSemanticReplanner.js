import { getStudioExecutionRoute, normalizeStudioOperationName, orderStudioOperations } from "./StudioExecutionPipeline.js";

export const MAX_SEMANTIC_REPLANS_PER_RUN = 1;

function operationKey(operation) {
  return String(operation?.studioId || "") + ":" + normalizeStudioOperationName(operation?.studioId, operation?.operation);
}

function normalizeDependency(dependency) {
  const value = String(dependency || "").trim();
  const separator = value.indexOf(":");
  if (separator < 0) return value;
  const studioId = value.slice(0, separator);
  const operation = value.slice(separator + 1);
  return studioId && operation ? studioId + ":" + normalizeStudioOperationName(studioId, operation) : value;
}

function safeBrief(queue) {
  return String(queue?.originalBrief || queue?.baseExecution?.message || queue?.brief || "").trim();
}

/**
 * Give the semantic planner the creator's unchanged brief, verified work,
 * failed stages and actual saved assets. This is an internal recovery request,
 * not a new creator instruction or a keyword-based route.
 */
export function buildStudioSemanticReplanRequest(queue = {}) {
  const brief = safeBrief(queue);
  const operations = Array.isArray(queue.operations) ? queue.operations : [];
  const ledgerOperations = Array.isArray(queue.ledgerOperations) && queue.ledgerOperations.length
    ? queue.ledgerOperations : operations;
  const blockedKeys = new Set((queue.blockedOperations || []).map(item =>
    String(item?.studioId || "") + ":" + normalizeStudioOperationName(item?.studioId, item?.operation)
  ));
  // Recovery prompts must stay below NYX CORE's 20,000-character message
  // contract. Prefer exact brief + every failed stage; bound historical context
  // and only include assets referenced by this run's ledger.
  const compactLedger = ledgerOperations.map(operation => ({
    operation,
    status: String(operation?.ledgerState?.status || "planned")
  }));
  const criticalLedger = compactLedger.filter(item => ["failed", "skipped"].includes(item.status));
  const recentLedger = compactLedger.slice(-30);
  const selectedLedger = [...criticalLedger, ...recentLedger]
    .filter((item, index, all) => all.findIndex(other => other.operation === item.operation) === index)
    .slice(-50);
  const statuses = selectedLedger.map(({ operation }) => ({
    stage: operationKey(operation),
    status: String(operation?.ledgerState?.status || "planned"),
    error: String(operation?.ledgerState?.error_message || operation?.ledgerState?.error_code || "").slice(0, 160),
    assetIds: (Array.isArray(operation?.ledgerState?.asset_ids) ? operation.ledgerState.asset_ids : []).slice(0, 6),
    heldForReconciliation: blockedKeys.has(operationKey(operation))
  }));

    stage: operationKey(operation),
    status: String(operation?.ledgerState?.status || "planned"),
    error: String(operation?.ledgerState?.error_message || operation?.ledgerState?.error_code || "").slice(0, 240),
    assetIds: Array.isArray(operation?.ledgerState?.asset_ids) ? operation.ledgerState.asset_ids : [],
    heldForReconciliation: blockedKeys.has(operationKey(operation))
  }));
  const referencedAssetIds = new Set(statuses.flatMap(item => item.assetIds));
  const assets = [...(queue.savedAssets || []), ...(queue.knownAssets || [])]
    .filter((asset, index, all) => asset?.id && referencedAssetIds.has(asset.id) && all.findIndex(item => item.id === asset.id) === index)
    .slice(0, 20)
    .map(asset => ({
      id: asset.id,
      studioId: asset.studio_id || asset.studioId || null,
      name: String(asset.file_name || asset.name || "").slice(0, 120) || null,
      type: asset.asset_type || asset.type || null,
      mimeType: asset.mime_type || asset.mimeType || null,
      handoffReady: asset.metadata?.handoffReady === true,
      deliverableType: asset.metadata?.deliverableType || null
    }));
  const failed = statuses.filter(item => ["failed", "skipped"].includes(item.status));
  const verified = statuses.filter(item => item.status === "succeeded");
  const message = [
    "Recover this existing unfinished production run. Preserve the exact original creator request; do not invent or substitute a game.",
    "ORIGINAL CREATOR REQUEST:",
    brief || "Original brief unavailable; do not invent a replacement.",
    "LEDGER (latest 40 stages; all failed stages in this window are retained):",
    JSON.stringify(statuses),
    "REFERENCED SAVED ASSETS:",
    JSON.stringify(assets),
    "FAILED OR SKIPPED STAGES:",
    JSON.stringify(failed),
    "RULES: Keep verified outputs; never duplicate successful work. Plan only missing work. Use registered operations. Replace failed stages with a changed supported operation and exact top-level replaces stage key. Never depend on unrepaired failed stages. Return a structured plan; do not claim work is already created.",
  ].join("\n\n");
  // Leave headroom for transport-side encoding while retaining the complete
  // creator brief and the failure records required to recover this run.
  const maxMessageLength = 18000;
  if (message.length > maxMessageLength) {
    const compactStatuses = statuses.slice(-16);
    const compactFailed = failed.slice(-12);
    const compactAssets = assets.slice(0, 8);
    const bounded = [
      "Recover this existing unfinished production run. Preserve the exact original creator request; do not invent or substitute a game.",
      "ORIGINAL CREATOR REQUEST:",
      brief || "Original brief unavailable; do not invent a replacement.",
      "RECENT LEDGER:",
      JSON.stringify(compactStatuses),
      "REFERENCED SAVED ASSETS:",
      JSON.stringify(compactAssets),
      "FAILED OR SKIPPED STAGES:",
      JSON.stringify(compactFailed),
      "RULES: Keep verified outputs; never duplicate successful work. Plan only missing work. Use registered operations. Replace failed stages with a changed supported operation and exact top-level replaces stage key. Never depend on unrepaired failed stages. Return a structured plan; do not claim work is already created.",
    ].join("\n\n");
    if (bounded.length > maxMessageLength) {
      throw new Error("Semantic recovery context exceeds the NYX CORE message budget even after removing nonessential history. The run was not modified.");
    }
    return {
      message: bounded,
      workspaceContext: "Internal NYX semantic recovery pass. Planning only. Original creator brief and bounded ledger evidence are in the message. Return only necessary registered replacement operations."
    };
  }
  return {
    message,
    workspaceContext: [
      "Internal NYX semantic recovery pass. Planning only; do not execute studio work in this call.",
      "The original creator request and actual run ledger are included in the message.",
      "Verified stage keys: " + verified.map(item => item.stage).join(", "),
      "Failed stage keys: " + failed.map(item => item.stage).join(", "),
      "Return only new, necessary operations; the Executor will validate and dispatch them."
    ].join("\n")
  };
}

/**
 * Validate and safely merge a planner's recovery proposal into the existing
 * run. Existing verified work is immutable; failed work is never replayed
 * unchanged; only registered non-Film specialist routes enter this queue.
 */
export function mergeStudioSemanticReplan(queue = {}, executionPlan = {}, options = {}) {
  const operations = Array.isArray(queue.operations) ? queue.operations : [];
  const ledgerOperations = Array.isArray(queue.ledgerOperations) && queue.ledgerOperations.length
    ? queue.ledgerOperations : operations;
  const knownOperations = ledgerOperations;
  const verifiedKeys = new Set(knownOperations
    .filter(operation => operation?.ledgerState?.status === "succeeded" && operation?.ledgerState?.handoff_ready === true)
    .map(operationKey));
  const failedByKey = new Map(knownOperations
    .filter(operation => ["failed", "skipped"].includes(operation?.ledgerState?.status))
    .map(operation => [operationKey(operation), operation]));
  const candidates = Array.isArray(executionPlan?.operations) ? executionPlan.operations : [];
  const accepted = [];
  const rejected = [];
  const supersededKeys = new Set();
  const seen = new Set();
  const maxOperations = Math.max(1, Math.min(24, Number(options.maxOperations) || 24));
  for (const rawCandidate of candidates) {
    const candidate = rawCandidate && typeof rawCandidate === "object"
      ? { ...rawCandidate, operation: normalizeStudioOperationName(rawCandidate.studioId, rawCandidate.operation) }
      : rawCandidate;
    const key = operationKey(candidate);
    if (!candidate || !candidate.studioId || !candidate.operation || !candidate.parameters || typeof candidate.parameters !== "object" || Array.isArray(candidate.parameters)) {
      rejected.push({ key, reason: "invalid_operation_shape" });
      continue;
    }
    if (candidate.studioId === "games" &&
        ["create_game", "create_level", "implement_mechanics", "test_game"].includes(candidate.operation) &&
        Object.keys(candidate.parameters).length === 0) {
      rejected.push({ key, reason: "missing_creator_game_parameters" });
      continue;
    }
    if (!getStudioExecutionRoute(candidate)) {
      rejected.push({ key, reason: "unregistered_studio_operation" });
      continue;
    }
    if (candidate.studioId === "film" || (candidate.studioId === "characters" && candidate.operation === "generate_character")) {
      rejected.push({ key, reason: "handled_by_dedicated_production_path" });
      continue;
    }
    if (verifiedKeys.has(key)) {
      rejected.push({ key, reason: "already_verified_do_not_repeat" });
      continue;
    }
    if (seen.has(key)) {
      rejected.push({ key, reason: "duplicate_replan_operation" });
      continue;
    }
    const previousFailure = failedByKey.get(key);
    if (previousFailure && JSON.stringify(previousFailure.parameters || {}) === JSON.stringify(candidate.parameters || {})) {
      rejected.push({ key, reason: "failed_operation_repeated_without_change" });
      continue;
    }
    const replaces = normalizeDependency(candidate.replaces);
    if (replaces && !failedByKey.has(replaces)) {
      rejected.push({ key, reason: "replacement_reference_not_a_failed_stage" });
      continue;
    }
    if (previousFailure && replaces !== key) {
      rejected.push({ key, reason: "replacement_must_reference_failed_stage" });
      continue;
    }
    if (replaces) {
      supersededKeys.add(replaces);
      // Game Studio's create_game and create_level operations are two planner
      // names for the same primary HTML build workspace. If both were failed
      // in this run, one corrected replacement build supersedes both; running
      // both would generate duplicate copies of the same game.
      if (candidate.studioId === "games" &&
          ["create_game", "create_level"].includes(candidate.operation) &&
          ["games:create_game", "games:create_level"].includes(replaces)) {
        for (const alias of ["games:create_game", "games:create_level"]) {
          if (failedByKey.has(alias)) supersededKeys.add(alias);
        }
      }
    }
    seen.add(key);
    accepted.push({
      ...candidate,
      parameters: { ...candidate.parameters },
      dependsOn: Array.isArray(candidate.dependsOn) ? candidate.dependsOn.map(normalizeDependency) : [],
      optionalDependsOn: Array.isArray(candidate.optionalDependsOn) ? [...candidate.optionalDependsOn] : []
    });
    if (accepted.length >= maxOperations) break;
  }

  // Dependencies already satisfied by verified work need not be re-run.
  // Dependencies on failed stages are rejected rather than silently bypassed.
  const acceptedKeys = new Set(accepted.map(operationKey));
  const normalized = accepted.map(operation => {
    const dependsOn = [];
    let blocked = false;
    for (const dependency of operation.dependsOn) {
      const value = String(dependency || "");
      const matching = knownOperations.filter(item => operationKey(item) === value || item.studioId === value);
      if (!matching.length || matching.every(item => verifiedKeys.has(operationKey(item)))) continue;
      if (matching.some(item => ["failed", "skipped"].includes(item.ledgerState?.status))) {
        blocked = true;
        break;
      }
      if (acceptedKeys.has(value) || accepted.some(item => item.studioId === value)) dependsOn.push(value);
    }
    return blocked ? null : { ...operation, dependsOn };
  }).filter(Boolean);
  const preferredOrder = options.preferredOrder || ["characters", "books", "voice", "music", "audio", "animation", "comedy", "games", "audiobooks", "marketing", "research"];
  let ordered = [];
  try {
    ordered = normalized.length ? orderStudioOperations(normalized, preferredOrder) : [];
  } catch (error) {
    return {
      operations: [],
      supersededKeys: [],
      rejected: [...rejected, ...normalized.map(item => ({ key: operationKey(item), reason: "dependency_order_invalid" }))],
      error: String(error?.message || error).slice(0, 300)
    };
  }
  return { operations: ordered, supersededKeys: [...supersededKeys], rejected, error: null };
}
