/**
 * NYX execution supervisor policy.
 * Automatic retries are permitted only when the owning executor explicitly
 * confirms a transient failure happened before any external side effect.
 * A browser interruption after dispatch is ambiguous and must be reconciled,
 * never blindly replayed.
 */
export const MAX_SAFE_AUTOMATIC_RETRIES = 1;

/** Terminal production gates must stop semantic replanning; replanning cannot implement missing engine infrastructure. */
export function shouldRunStudioSemanticReplan(queue = {}, adaptivePlan = {}) {
  return queue.stopSemanticReplan !== true &&
    adaptivePlan.terminalProductionGateFailure !== true &&
    adaptivePlan.requiresSemanticPlanner === true;
}


function operationKey(operation) {
  return String(operation?.studioId || "") + ":" + String(operation?.operation || "");
}

function stageExecutionId(operation, index = 0) {
  return String(operation?.ledgerExecutionId || operation?.executionId || operation?.stageId || (operationKey(operation) + "#" + index));
}

const SAFE_PRE_SIDE_EFFECT_FAILURES = new Set([
  "network_before_execution",
  "provider_unavailable_before_execution",
  "rate_limited_before_execution",
  "workspace_unavailable_before_execution"
]);

export function canSafelyReplayStudioFailure({ retryable, sideEffectsStarted, errorCode } = {}) {
  return retryable === true &&
    sideEffectsStarted === false &&
    SAFE_PRE_SIDE_EFFECT_FAILURES.has(String(errorCode || ""));
}

export function decideSafeStudioRetry({ retryable, sideEffectsStarted, errorCode, attemptCount = 0 } = {}) {
  const attempts = Math.max(0, Number(attemptCount) || 0);
  if (!canSafelyReplayStudioFailure({ retryable, sideEffectsStarted, errorCode })) {
    return { retry: false, reason: "failure_not_proven_safe_to_retry", attemptCount: attempts };
  }
  if (attempts >= MAX_SAFE_AUTOMATIC_RETRIES) {
    return { retry: false, reason: "automatic_retry_limit_reached", attemptCount: attempts };
  }
  return { retry: true, reason: "verified_transient_failure_before_side_effect", attemptCount: attempts + 1 };
}

export function getInterruptedStudioDisposition(row) {
  const status = String(row?.status || "");
  if (!["dispatched", "failed"].includes(status)) return { action: "normal", reason: null };
  if (row?.details?.supervisor?.safeToReplay === true) {
    return { action: "retry", reason: "executor_confirmed_no_side_effects" };
  }
  return {
    action: "reconcile",
    reason: status === "dispatched"
      ? "dispatch_started_but_completion_was_not_verified"
      : "failure_not_proven_safe_to_replay"
  };
}


/**
 * Normalize failure callbacks from every studio into one durable evidence shape.
 * Missing evidence stays unknown: the supervisor must not infer that work is safe
 * to replay merely because a studio reported an error.
 */
export function normalizeStudioFailureEvidence(result = {}) {
  const errorCode = String(result.errorCode || result.error_code || "unspecified_studio_failure").slice(0, 120);
  const retryable = result.retryable === true;
  const sideEffectsStarted = typeof result.sideEffectsStarted === "boolean"
    ? result.sideEffectsStarted
    : null;
  const evidence = {
    schemaVersion: 1,
    studioId: String(result.studioId || "").slice(0, 80),
    operation: String(result.operation || "").slice(0, 120),
    executionId: String(result.executionId || "").slice(0, 160),
    errorCode,
    retryable,
    sideEffectsStarted,
    phase: String(result.phase || result.stage || "unknown").slice(0, 80),
    provider: String(result.provider || "").slice(0, 100),
    message: String(result.error || result.message || "execution failed").slice(0, 500),
    evidenceSource: "studio_failure_callback"
  };
  evidence.safeToReplay = canSafelyReplayStudioFailure(evidence);
  return evidence;
}


/**
 * Durable, truthful run monitor snapshot.
 * The ledger is the source of truth; a dispatched operation is still running,
 * never silently counted as complete. This snapshot is safe to persist after
 * every ledger transition and to rebuild after a page interruption.
 */
export function buildStudioSupervisorSnapshot(queue = {}) {
  const operations = Array.isArray(queue.ledgerOperations)
    ? queue.ledgerOperations
    : Array.isArray(queue.operations) ? queue.operations : [];
  const rows = operations.map((operation, index) => ({
    studioId: String(operation?.studioId || ""),
    operation: String(operation?.operation || ""),
    operationKey: operationKey(operation),
    executionId: stageExecutionId(operation, index),
    status: String(operation?.ledgerState?.status || "planned"),
    errorCode: operation?.ledgerState?.error_code || null,
    assetIds: Array.isArray(operation?.ledgerState?.asset_ids) ? operation.ledgerState.asset_ids : [],
    handoffReady: operation?.ledgerState?.handoff_ready === true
  }));
  const count = status => rows.filter(row => row.status === status).length;
  const terminalCount = rows.filter(row => ["succeeded", "failed", "skipped", "superseded"].includes(row.status)).length;
  const runningCount = count("dispatched");
  const pendingCount = rows.length - terminalCount - runningCount;
  const failedCount = count("failed");
  const skippedCount = count("skipped");
  const succeededCount = count("succeeded");
  const failedRows = rows.filter(row => row.status === "failed" || row.status === "skipped");
  const unverifiedRows = rows.filter(row => row.status === "succeeded" && !row.handoffReady);
  const complete = rows.length > 0 && terminalCount === rows.length;
  const verifiedComplete = complete && failedCount === 0 && skippedCount === 0 && unverifiedRows.length === 0;
  const activeOperation = rows.find(row => row.status === "dispatched") || null;
  const nextOperations = rows.filter(row => row.status === "planned").slice(0, 5);
  const phase = complete
    ? (verifiedComplete ? "complete" : "needs_attention")
    : runningCount ? "running" : "queued";

  return {
    schemaVersion: 2,
    productionRunId: String(queue.id || queue.productionRunId || ""),
    phase,
    total: rows.length,
    queued: pendingCount,
    running: runningCount,
    succeeded: succeededCount,
    failed: failedCount,
    skipped: skippedCount,
    complete,
    verifiedComplete,
    requiresAttention: failedCount > 0 || skippedCount > 0 || unverifiedRows.length > 0,
    activeOperation,
    nextOperations,
    blockers: failedRows.map(row => ({
      studioId: row.studioId,
      operation: row.operation,
      status: row.status,
      errorCode: row.errorCode
    })),
    unverifiedOutputs: unverifiedRows.map(row => ({
      studioId: row.studioId,
      operation: row.operation,
      executionId: row.executionId
    })),
    operations: rows,
    adaptationHistory: Array.isArray(queue.adaptationHistory) ? queue.adaptationHistory.slice(-20) : [],
    runReview: buildStudioRunReview(queue),
    adaptivePlan: buildStudioAdaptivePlan(queue)
  };
}


/**
 * Deterministic feedback decision after a real operation failure.
 * Required dependencies are followed transitively; optional handoffs never
 * block independent work. This does not invent replacement operations.
 */
export function buildStudioAdaptationDecision(queue = {}, failedOperation = {}, failureEvidence = {}) {
  const operations = Array.isArray(queue.operations) ? queue.operations : [];
  const entries = operations.map((operation, index) => ({
    operation,
    index,
    key: operationKey(operation),
    executionId: stageExecutionId(operation, index)
  }));
  const failedIndex = operations.indexOf(failedOperation);
  const failedStageId = stageExecutionId(failedOperation, failedIndex >= 0 ? failedIndex : 0);
  const failedStageIds = new Set([failedStageId]);
  const blockedStageIds = new Set();
  const matches = (operation, dependency) => {
    const parts = String(dependency || "").split(":", 2);
    return parts[1] ? operation?.studioId === parts[0] && operation?.operation === parts[1] : operation?.studioId === parts[0];
  };
  let changed = true;
  while (changed) {
    changed = false;
    for (const entry of entries) {
      if (failedStageIds.has(entry.executionId) || blockedStageIds.has(entry.executionId)) continue;
      const dependencies = Array.isArray(entry.operation?.dependsOn) ? entry.operation.dependsOn : [];
      const blockedBy = dependencies.some(dependency => entries.some(candidate =>
        (failedStageIds.has(candidate.executionId) || blockedStageIds.has(candidate.executionId)) &&
        matches(candidate.operation, dependency)
      ));
      if (blockedBy) {
        blockedStageIds.add(entry.executionId);
        changed = true;
      }
    }
  }
  const pending = entries.filter(entry =>
    (entry.operation?.ledgerState?.status || "planned") === "planned" &&
    entry.executionId !== failedStageId
  );
  const blocked = pending.filter(entry => blockedStageIds.has(entry.executionId));
  const continuing = pending.filter(entry => !blockedStageIds.has(entry.executionId));
  return {
    schemaVersion: 1,
    decision: "continue_independent_block_dependents",
    failedOperation: operationKey(failedOperation),
    failedStageId,
    failureCode: String(failureEvidence.errorCode || "unspecified_studio_failure"),
    safeToReplay: failureEvidence.safeToReplay === true,
    blockedOperations: blocked.map(entry => entry.key),
    blockedStageIds: blocked.map(entry => entry.executionId),
    continuingOperations: continuing.map(entry => entry.key),
    continuingStageIds: continuing.map(entry => entry.executionId),
    replacementOperations: [],
    note: "No replacement work was invented; only already-approved independent stages may continue."
  };
}

/**
 * Closed-loop review of a live production queue. A stage is only verified when
 * its ledger names saved assets that are still present in the run inventory,
 * pass the studio artifact contract, and explicitly permit handoff.
 */
export function buildStudioRunReview(queue = {}) {
  const operations = Array.isArray(queue.ledgerOperations)
    ? queue.ledgerOperations
    : Array.isArray(queue.operations) ? queue.operations : [];
  const assets = [...(Array.isArray(queue.savedAssets) ? queue.savedAssets : []),
    ...(Array.isArray(queue.knownAssets) ? queue.knownAssets : [])];
  const uniqueAssets = assets.filter((asset, index, all) =>
    asset?.id && all.findIndex(candidate => candidate?.id === asset.id) === index
  );
  const byId = new Map(uniqueAssets.map(asset => [asset.id, asset]));
  const stages = operations.map((operation, index) => {
    const state = operation?.ledgerState || {};
    const assetIds = Array.isArray(state.asset_ids) ? state.asset_ids : [];
    const matchingAssets = assetIds.map(id => byId.get(id)).filter(Boolean);
    const verifiedAssets = matchingAssets.filter(asset =>
      asset?.metadata?.artifactValidation?.valid !== false &&
      asset?.metadata?.handoffReady === true
    );
    const status = String(state.status || "planned");
    const operationVerified = status === "succeeded" &&
      state.handoff_ready === true &&
      assetIds.length > 0 &&
      verifiedAssets.length > 0;
    return {
      stageId: operationKey(operation),
      executionId: stageExecutionId(operation, index),
      studioId: String(operation?.studioId || ""),
      operation: String(operation?.operation || ""),
      status,
      verified: operationVerified,
      assetIds,
      missingAssetIds: assetIds.filter(id => !byId.has(id)),
      errorCode: state.error_code || null
    };
  });
  const pending = stages.filter(stage => ["planned", "dispatched"].includes(stage.status));
  const failed = stages.filter(stage => ["failed", "skipped"].includes(stage.status));
  const unverified = stages.filter(stage => stage.status === "succeeded" && !stage.verified);
  const allVerified = stages.length > 0 && stages.every(stage => stage.verified || stage.status === "superseded");
  const nextAction = pending.length
    ? "continue_pending_stages"
    : failed.length
      ? "resolve_blockers_or_accept_partial_result"
      : unverified.length
        ? "repair_or_verify_saved_handoffs"
        : allVerified ? "ready_for_final_project_review" : "review_plan";
  return {
    schemaVersion: 1,
    productionRunId: String(queue.id || queue.productionRunId || ""),
    state: pending.length ? "in_progress" : failed.length || unverified.length ? "needs_attention" : allVerified ? "verified_stages_complete" : "not_started",
    nextAction,
    totalStages: stages.length,
    verifiedStages: stages.filter(stage => stage.verified).length,
    pendingStages: pending.map(stage => stage.stageId),
    pendingStageExecutionIds: pending.map(stage => stage.executionId),
    blockers: failed.map(stage => ({ stageId: stage.stageId, executionId: stage.executionId, status: stage.status, errorCode: stage.errorCode })),
    unverifiedStages: unverified.map(stage => ({ stageId: stage.stageId, executionId: stage.executionId, missingAssetIds: stage.missingAssetIds })),
    stages
  };
}


/**
 * Reconcile the creator-approved work order against the latest ledger.
 * This resumes approved work, waits for in-flight work, or signals that a
 * fresh semantic plan is required. It never fabricates replacement tasks.
 */
export function buildStudioAdaptivePlan(queue = {}) {
  const operations = Array.isArray(queue.operations) ? queue.operations : [];
  const ledgerOperations = Array.isArray(queue.ledgerOperations) && queue.ledgerOperations.length
    ? queue.ledgerOperations : operations;
  const review = buildStudioRunReview(queue);
  // Recovered queues retain the immutable run snapshot. Always recover the
  // creator's original brief from it before asking the semantic planner to
  // repair a failed stage; otherwise a resumed run can be replanned as an
  // empty/default project and create an unrelated game.
  const brief = String(queue.originalBrief || queue.brief || queue.productionManifest?.brief || queue.manifest?.brief || queue.baseExecution?.originalBrief || queue.baseExecution?.message || queue.baseExecution?.productionManifest?.brief || "").trim();
  const verified = new Set(review.stages.filter(stage => stage.verified).map(stage => stage.executionId));
  const keyOf = operationKey;
  const active = operations.filter(operation => (operation?.ledgerState?.status || "planned") === "dispatched");
  const pending = operations.filter(operation => (operation?.ledgerState?.status || "planned") === "planned");
  const failed = ledgerOperations.filter(operation => ["failed", "skipped"].includes(operation?.ledgerState?.status));
  const reconciliationRequired = review.blockers.length > 0 || review.unverifiedStages.length > 0 ||
    (Array.isArray(queue.blockedOperations) && queue.blockedOperations.length > 0);
  const dependencySatisfied = dependency => {
    const [studioId, operationName] = String(dependency || "").split(":", 2);
    const matching = operations
      .map((candidate, index) => ({ candidate, index }))
      .filter(({ candidate }) =>
        candidate?.studioId === studioId && (!operationName || candidate?.operation === operationName)
      );
    return !matching.length || matching.every(({ candidate, index }) => verified.has(stageExecutionId(candidate, index)));
  };
  const ready = pending.filter(operation =>
    (Array.isArray(operation?.dependsOn) ? operation.dependsOn : []).every(dependencySatisfied)
  );
  const blocked = pending.filter(operation => !ready.includes(operation));
  const terminalProductionGateFailure = queue.stopSemanticReplan === true ||
    failed.some(operation =>
      ["game_engine_not_ready", "game_project_required", "game_platform_not_supported"].includes(
        String(operation?.ledgerState?.error_code || "")
      )
    );
  let strategy = "continue_approved_work";
  let reason = "Only already-approved, unfinished operations are eligible to continue.";
  if (active.length) {
    strategy = "wait_for_active_operations";
    reason = "An operation is already dispatched; reconcile its result before scheduling dependent work.";
  } else if (terminalProductionGateFailure) {
    strategy = "stop_at_production_gate";
    reason = "A required engine or platform capability is not production-ready. Semantic replanning cannot implement missing engine systems, so preserve the exact blocker and stop this run without another planner request.";
  } else if (failed.length || reconciliationRequired || (blocked.length && !ready.length)) {
    strategy = "request_semantic_replan";
    reason = reconciliationRequired
      ? "Saved outputs or interrupted stages are held for reconciliation. The semantic planner must inspect the original request, ledger failures and saved assets before proposing only the remaining safe work."
      : "The approved plan cannot safely continue as written. The semantic planner must reconsider the original request and verified results.";
  } else if (!pending.length && review.state === "verified_stages_complete") {
    strategy = "final_project_review";
    reason = "All planned studio handoffs are verified; check the project's required final deliverables.";
  } else if (!brief) {
    strategy = "recover_original_brief";
    reason = "The original creator request is missing, so NYX must recover it before replanning.";
  }
  return {
    schemaVersion: 1, strategy, reason, originalBrief: brief, terminalProductionGateFailure,
    productionRunId: review.productionRunId,
    verifiedStageIds: [...verified],
    activeOperations: active.map(keyOf),
    activeStageIds: active.map(operation => stageExecutionId(operation, operations.indexOf(operation))),
    readyOperations: ready.map(keyOf),
    readyStageIds: ready.map(operation => stageExecutionId(operation, operations.indexOf(operation))),
    blockedOperations: blocked.map(keyOf),
    blockedStageIds: blocked.map(operation => stageExecutionId(operation, operations.indexOf(operation))),
    failedOperations: failed.map(keyOf),
    failedStageIds: failed.map(operation => stageExecutionId(operation, ledgerOperations.indexOf(operation))),
    remainingApprovedOperations: pending.map(keyOf),
    remainingApprovedStageIds: pending.map(operation => stageExecutionId(operation, operations.indexOf(operation))),
    replacementOperations: [],
    requiresSemanticPlanner: strategy === "request_semantic_replan" || strategy === "recover_original_brief"
  };
}
