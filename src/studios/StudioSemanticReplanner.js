import { getStudioExecutionRoute, normalizeStudioOperationName, orderStudioOperations } from "./StudioExecutionPipeline.js";
import { combineGamesStudioOperations } from "../../supabase/functions/nyx-core/studio-operation-registry.js";

export const MAX_SEMANTIC_REPLANS_PER_RUN = 1;

function operationKey(operation) {
  return String(operation?.studioId || "") + ":" + normalizeStudioOperationName(operation?.studioId, operation?.operation);
}

function stageExecutionId(operation) {
  return String(operation?.ledgerExecutionId || operation?.executionId || operation?.stageId || operation?.id || "").trim();
}

function isVerifiedStage(operation) {
  return operation?.ledgerState?.status === "succeeded" && operation?.ledgerState?.handoff_ready === true;
}

function addToMapList(map, key, value) {
  const entries = map.get(key) || [];
  entries.push(value);
  map.set(key, entries);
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

const GAME_BUILD_OPERATIONS = new Set(["create_document", "create_game", "create_level", "implement_mechanics"]);
const GAME_BUILD_KEYS = new Set(["games:create_document", "games:create_game", "games:create_level", "games:implement_mechanics"]);

/**
 * Recover a game only when the existing run contains a known incomplete
 * prototype. Reuse its exact creator brief and saved operation parameters;
 * never invent a replacement game from a title alone.
 */
export function buildDeterministicGameRecoveryOperation(queue = {}) {
  const brief = safeBrief(queue);
  if (!brief) return null;
  const blocked = (Array.isArray(queue.blockedOperations) ? queue.blockedOperations : [])
    .filter(item => item?.studioId === "games" && GAME_BUILD_KEYS.has(operationKey(item)));
  if (!blocked.length) return null;
  const sourceOperations = (Array.isArray(queue.ledgerOperations) ? queue.ledgerOperations : [])
    .filter(item => item?.studioId === "games" && GAME_BUILD_OPERATIONS.has(normalizeStudioOperationName("games", item.operation)))
    .sort((a, b) => Number(b.operation === "create_game") - Number(a.operation === "create_game"));
  const merged = {};
  for (const item of sourceOperations) {
    for (const [key, value] of Object.entries(item.parameters || {})) {
      if (value !== undefined && value !== null && value !== "" && merged[key] === undefined) merged[key] = value;
    }
  }
  const titleFromBrief = brief.match(/\b(?:create|build|make|develop)\s+([^.!?]{2,100}?)\s+as\s+(?:a|an)\b/i)?.[1]?.trim();
  const title = String(merged.title || titleFromBrief || "").trim();
  if (!title) return null;

  const blockedAssetIds = new Set(blocked.flatMap(item => Array.isArray(item.assetIds) ? item.assetIds : []));
  const normalizedTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
  const allAssets = [...(queue.knownAssets || []), ...(queue.savedAssets || [])];
  const incompleteAssets = allAssets.filter((asset, index, all) => {
    if (!asset?.id || !blockedAssetIds.has(asset.id)) return false;
    if (asset.metadata?.productionRunId && asset.metadata.productionRunId !== queue.id) return false;
    if (asset.metadata?.prototypeOnly !== true && asset.metadata?.finishedGame !== false) return false;
    // A previous failed attempt in the same run may have created a default
    // "My NYX Game" prototype. Keep it in Project Files, but never treat it as
    // the creator's requested game or feed it into the named game's recovery.
    const savedTitles = [asset.metadata?.title, asset.metadata?.projectTitle, asset.file_name, asset.name]
      .filter(value => typeof value === "string" && value.trim())
      .map(value => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " "));
    if (!savedTitles.some(value => value.includes(normalizedTitle))) return false;
    return all.findIndex(candidate => candidate?.id === asset.id) === index;
  });
  if (!incompleteAssets.length) return null;

  return {
    studioId: "games",
    operation: "create_game",
    replaces: operationKey(blocked[0]),
    parameters: {
      ...merged,
      title,
      brief,
      prompt: brief,
      originalBrief: brief,
      recoveryMode: "complete_existing_incomplete_prototype",
      existingPrototypeAssetIds: incompleteAssets.map(asset => asset.id),
      // Preserve the prototype's original local-save namespace so its saved
      // progress is reopened by the upgraded build instead of starting over.
      existingGameInstanceId: String(incompleteAssets[0]?.metadata?.gameInstanceId || incompleteAssets[0]?.metadata?.studioExecutionId || incompleteAssets[0]?.id || ""),
      upstreamAssetIds: incompleteAssets.map(asset => asset.id),
      requestedOperations: [
        ...sourceOperations.map(item => ({
          operation: normalizeStudioOperationName("games", item.operation),
          parameters: item.parameters || {},
          dependsOn: item.dependsOn || []
        })),
        // The recovered build must open in NYX's playtest checkpoint. It is
        // not called finished until the saved game is played and confirmed.
        { operation: "test_game", parameters: { title, brief, gameInstanceId: String(incompleteAssets[0]?.metadata?.gameInstanceId || incompleteAssets[0]?.metadata?.studioExecutionId || incompleteAssets[0]?.id || "") } }
      ]
    },
    dependsOn: [],
    optionalDependsOn: []
  };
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
  const blockedExecutionIds = new Set((queue.blockedOperations || []).map(stageExecutionId).filter(Boolean));
  const blockedKeys = new Set((queue.blockedOperations || [])
    .filter(item => !stageExecutionId(item))
    .map(item => String(item?.studioId || "") + ":" + normalizeStudioOperationName(item?.studioId, item?.operation)));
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
    .filter((item, index, all) => all.findIndex(other => other.operation === item.operation) === index);
  const statuses = selectedLedger.map(({ operation }) => ({
    stage: operationKey(operation),
    executionId: stageExecutionId(operation) || null,
    status: String(operation?.ledgerState?.status || "planned"),
    error: String(operation?.ledgerState?.error_message || operation?.ledgerState?.error_code || "").slice(0, 160),
    assetIds: (Array.isArray(operation?.ledgerState?.asset_ids) ? operation.ledgerState.asset_ids : []).slice(0, 6),
    heldForReconciliation: stageExecutionId(operation)
      ? blockedExecutionIds.has(stageExecutionId(operation))
      : blockedKeys.has(operationKey(operation))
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
    "LEDGER (all failed or skipped stages plus the latest 30 stages; exact execution IDs identify each stage):",
    JSON.stringify(statuses),
    "REFERENCED SAVED ASSETS:",
    JSON.stringify(assets),
    "FAILED OR SKIPPED STAGES:",
    JSON.stringify(failed),
    "RULES: Keep verified outputs; never duplicate successful work. Plan only missing work. Use registered operations. When replacing a failed stage, use its exact executionId as replacesExecutionId; use a logical stage key only when exactly one failed stage has that key. Never depend on unrepaired failed stages. Return a structured plan; do not claim work is already created.",
  ].join("\n\n");
  // Leave headroom for transport-side encoding while retaining the complete
  // creator brief and the failure records required to recover this run.
  const maxMessageLength = 18000;
  if (message.length > maxMessageLength) {
    const criticalStatuses = statuses.filter(item => ["failed", "skipped"].includes(item.status));
    const recentStatuses = statuses.filter(item => !["failed", "skipped"].includes(item.status)).slice(-8);
    const compactStatuses = [...criticalStatuses, ...recentStatuses].map(item => ({
      stage: item.stage,
      executionId: item.executionId,
      status: item.status,
      error: String(item.error || "").slice(0, 90),
      assetIds: (item.assetIds || []).slice(0, 1),
      heldForReconciliation: item.heldForReconciliation === true
    }));
    const compactFailedIds = criticalStatuses.map(item => item.executionId || item.stage);
    const compactAssets = assets.slice(0, 8).map(asset => ({
      id: asset.id,
      studioId: asset.studioId,
      handoffReady: asset.handoffReady,
      deliverableType: asset.deliverableType
    }));
    const bounded = [
      "Recover this existing unfinished production run. Preserve the exact original creator request; do not invent or substitute a game.",
      "ORIGINAL CREATOR REQUEST:",
      brief || "Original brief unavailable; do not invent a replacement.",
      "LEDGER: every failed or skipped stage is retained; recent non-failed stages are included for context.",
      JSON.stringify(compactStatuses),
      "ALL FAILED OR SKIPPED STAGE EXECUTION IDS:",
      JSON.stringify(compactFailedIds),
      "REFERENCED SAVED ASSETS:",
      JSON.stringify(compactAssets),
      "RULES: Keep verified outputs; never duplicate successful work. Plan only missing work. Use registered operations. When replacing a failed stage, use its exact executionId as replacesExecutionId; use a logical stage key only when exactly one failed stage has that key. Never depend on unrepaired failed stages. Return a structured plan; do not claim work is already created.",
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
  const verifiedByKey = new Map();
  const failedByKey = new Map();
  for (const operation of knownOperations) {
    const key = operationKey(operation);
    if (isVerifiedStage(operation)) addToMapList(verifiedByKey, key, operation);
    if (["failed", "skipped"].includes(operation?.ledgerState?.status)) addToMapList(failedByKey, key, operation);
  }
  const failedByExecutionId = new Map();
  for (const operation of knownOperations) {
    const id = stageExecutionId(operation);
    if (id && ["failed", "skipped"].includes(operation?.ledgerState?.status)) failedByExecutionId.set(id, operation);
  }
  const plannerCandidates = Array.isArray(executionPlan?.operations) ? executionPlan.operations : [];
  const hasUsableGameBuild = plannerCandidates.some(item => item?.studioId === "games" &&
    GAME_BUILD_OPERATIONS.has(normalizeStudioOperationName("games", item.operation)) &&
    item.parameters && typeof item.parameters === "object" && !Array.isArray(item.parameters) &&
    Object.keys(item.parameters).length > 0);
  // Always inspect the held prototype evidence, even when the semantic
  // planner supplied a non-empty "continue_production" payload. A payload
  // alone is not proof that it carries the original brief or the saved
  // prototype identity needed to upgrade the existing artifact safely.
  const deterministicGameRecovery = buildDeterministicGameRecoveryOperation(queue);
  let recoveryCandidates = plannerCandidates;
  if (deterministicGameRecovery) {
    const plannerBuildIndex = plannerCandidates.findIndex(item =>
      item?.studioId === "games" &&
      GAME_BUILD_OPERATIONS.has(normalizeStudioOperationName("games", item.operation))
    );
    if (plannerBuildIndex >= 0 && hasUsableGameBuild) {
      recoveryCandidates = plannerCandidates.map((item, index) => {
        if (index !== plannerBuildIndex) return item;
        const plannerParameters = item.parameters && typeof item.parameters === "object" && !Array.isArray(item.parameters)
          ? item.parameters : {};
        const recoveryParameters = deterministicGameRecovery.parameters;
        return {
          ...item,
          replaces: item.replaces || deterministicGameRecovery.replaces,
          parameters: {
            ...recoveryParameters,
            ...plannerParameters,
            title: recoveryParameters.title,
            brief: recoveryParameters.brief,
            prompt: recoveryParameters.prompt,
            originalBrief: recoveryParameters.originalBrief,
            recoveryMode: recoveryParameters.recoveryMode,
            existingPrototypeAssetIds: recoveryParameters.existingPrototypeAssetIds,
            upstreamAssetIds: recoveryParameters.upstreamAssetIds,
            requestedOperations: recoveryParameters.requestedOperations
          }
        };
      });
    } else {
      recoveryCandidates = [
        ...plannerCandidates.filter(item => !(item?.studioId === "games" &&
          GAME_BUILD_OPERATIONS.has(normalizeStudioOperationName("games", item.operation)))),
        deterministicGameRecovery
      ];
    }
  }
  const candidates = combineGamesStudioOperations(recoveryCandidates);
  const accepted = [];
  const rejected = [];
  const supersededKeys = new Set();
  const supersededExecutionIds = new Set();
  const seen = new Set();
  const maxOperations = Math.max(1, Math.min(64, Number(options.maxOperations) || 64));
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

    const candidateReplacementId = String(candidate.replacesExecutionId || "").trim();
    let replaces = normalizeDependency(candidate.replaces);
    let replacementTarget = null;
    if (candidateReplacementId) {
      replacementTarget = failedByExecutionId.get(candidateReplacementId) || null;
      if (!replacementTarget) {
        rejected.push({ key, reason: "replacement_execution_id_not_a_failed_stage", replacesExecutionId: candidateReplacementId });
        continue;
      }
      const targetKey = operationKey(replacementTarget);
      if (replaces && replaces !== targetKey) {
        rejected.push({ key, reason: "replacement_key_execution_id_mismatch", replaces, replacesExecutionId: candidateReplacementId });
        continue;
      }
      replaces = targetKey;
    } else if (replaces) {
      const matchingFailures = failedByKey.get(replaces) || [];
      if (matchingFailures.length > 1) {
        rejected.push({ key, reason: "ambiguous_replacement_stage_requires_execution_id", replaces, failedExecutionIds: matchingFailures.map(stageExecutionId).filter(Boolean) });
        continue;
      }
      replacementTarget = matchingFailures[0] || null;
      if (!replacementTarget) {
        rejected.push({ key, reason: "replacement_reference_not_a_failed_stage", replaces });
        continue;
      }
    }

    const sameOperationFailures = failedByKey.get(key) || [];
    if (!replacementTarget && sameOperationFailures.length > 1) {
      rejected.push({ key, reason: "ambiguous_failed_stage_requires_execution_id", failedExecutionIds: sameOperationFailures.map(stageExecutionId).filter(Boolean) });
      continue;
    }
    if (!replacementTarget && sameOperationFailures.length === 1) {
      replacementTarget = sameOperationFailures[0];
      replaces = key;
    }

    if (!replacementTarget && (verifiedByKey.get(key) || []).some(previous =>
      JSON.stringify(previous.parameters || {}) === JSON.stringify(candidate.parameters || {})
    )) {
      rejected.push({ key, reason: "already_verified_do_not_repeat" });
      continue;
    }

    if (replacementTarget && JSON.stringify(replacementTarget.parameters || {}) === JSON.stringify(candidate.parameters || {})) {
      rejected.push({ key, reason: "failed_operation_repeated_without_change", replacesExecutionId: stageExecutionId(replacementTarget) || null });
      continue;
    }

    const gameBuildRecovery = candidate.studioId === "games" &&
      GAME_BUILD_OPERATIONS.has(candidate.operation) &&
      GAME_BUILD_KEYS.has(replaces) &&
      replacementTarget &&
      sameOperationFailures.length <= 1;
    if (sameOperationFailures.length && replacementTarget && !sameOperationFailures.includes(replacementTarget) && !gameBuildRecovery) {
      rejected.push({ key, reason: "replacement_must_reference_failed_stage", failedExecutionIds: sameOperationFailures.map(stageExecutionId).filter(Boolean) });
      continue;
    }
    if (replacementTarget) {
      const targetId = stageExecutionId(replacementTarget);
      if (targetId) supersededExecutionIds.add(targetId);
      supersededKeys.add(operationKey(replacementTarget));
      // A single Game workspace may have legacy create_game/create_level aliases.
      // Preserve the legacy coalescing only when each alias identifies one
      // failed stage; repeated stages must be replaced individually by ID.
      if (gameBuildRecovery && !candidateReplacementId) {
        for (const alias of GAME_BUILD_KEYS) {
          const aliasFailures = failedByKey.get(alias) || [];
          if (aliasFailures.length === 1) {
            supersededKeys.add(alias);
            const aliasId = stageExecutionId(aliasFailures[0]);
            if (aliasId) supersededExecutionIds.add(aliasId);
          }
        }
      }
    }

    const candidateIdentity = candidateReplacementId
      ? key + "->" + candidateReplacementId
      : String(candidate.stageId || candidate.id || (key + ":" + JSON.stringify(candidate.parameters)));
    if (seen.has(candidateIdentity)) {
      rejected.push({ key, reason: "duplicate_replan_operation" });
      continue;
    }
    seen.add(candidateIdentity);
    accepted.push({
      ...candidate,
      ...(replacementTarget ? {
        replaces: operationKey(replacementTarget),
        ...(stageExecutionId(replacementTarget) ? { replacesExecutionId: stageExecutionId(replacementTarget) } : {})
      } : {}),
      parameters: { ...candidate.parameters },
      dependsOn: Array.isArray(candidate.dependsOn) ? candidate.dependsOn.map(normalizeDependency) : [],
      optionalDependsOn: Array.isArray(candidate.optionalDependsOn) ? [...candidate.optionalDependsOn] : []
    });
    if (accepted.length >= maxOperations) break;
  }

  // Dependencies already satisfied by verified work need not be re-run.
  // A logical dependency is satisfied only when every matching producer stage
  // is verified; one successful sibling cannot hide a failed sibling.
  const acceptedKeys = new Set(accepted.map(operationKey));
  const normalized = accepted.map(operation => {
    const dependsOn = [];
    let blocked = false;
    for (const dependency of operation.dependsOn) {
      const value = String(dependency || "");
      const matching = knownOperations.filter(item => operationKey(item) === value || item.studioId === value);
      if (!matching.length || matching.every(isVerifiedStage)) continue;
      const failedMatches = matching.filter(item => ["failed", "skipped"].includes(item.ledgerState?.status));
      const unresolvedFailedMatches = failedMatches.filter(item => {
        const id = stageExecutionId(item);
        return id ? !supersededExecutionIds.has(id) : !supersededKeys.has(operationKey(item));
      });
      const replacementAccepted = accepted.some(item =>
        operationKey(item) === value ||
        (item.replacesExecutionId && failedMatches.some(previous => stageExecutionId(previous) === item.replacesExecutionId))
      ) || (!value.includes(":") && accepted.some(item => item.studioId === value));
      if (unresolvedFailedMatches.length || (failedMatches.length && !replacementAccepted)) {
        blocked = true;
        break;
      }
      if (replacementAccepted || acceptedKeys.has(value) || accepted.some(item => item.studioId === value)) dependsOn.push(value);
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
      supersededExecutionIds: [],
      rejected: [...rejected, ...normalized.map(item => ({ key: operationKey(item), reason: "dependency_order_invalid" }))],
      error: String(error?.message || error).slice(0, 300)
    };
  }
  return {
    operations: ordered,
    supersededKeys: [...supersededKeys],
    supersededExecutionIds: [...supersededExecutionIds],
    rejected,
    error: null
  };
}
