/**
 * NYX execution supervisor policy.
 * Automatic retries are permitted only when the owning executor explicitly
 * confirms a transient failure happened before any external side effect.
 * A browser interruption after dispatch is ambiguous and must be reconciled,
 * never blindly replayed.
 */
export const MAX_SAFE_AUTOMATIC_RETRIES = 1;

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
