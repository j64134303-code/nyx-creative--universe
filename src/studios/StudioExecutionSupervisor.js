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
