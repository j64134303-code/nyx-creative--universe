// Execution identity is carried by each specialist workspace callback and
// saved asset. Never infer ownership from whichever operation is currently active.
export function isStudioExecutionOwner(active, sourceExecutionId = null, savedExecutionId = null) {
  if (!active?.executionId || (!sourceExecutionId && !savedExecutionId)) return false;
  if (sourceExecutionId && sourceExecutionId !== active.executionId) return false;
  if (savedExecutionId && savedExecutionId !== active.executionId) return false;
  return true;
}

export function isStudioExecutionCallbackCurrent(active, result) {
  if (!active?.executionId || !result?.executionId) return false;
  if (result.executionId !== active.executionId) return false;
  return active.studioId === result.studioId && active.operation === result.operation;
}


/**
 * A component can retain an in-memory operation after its durable ledger row
 * has already failed. On explicit recovery, release that stale ref so it
 * cannot block the selected run. Keep live work and work from another run.
 */
export function shouldKeepActiveStudioOperation(active, queue) {
  if (!active?.executionId) return false;
  const ledgerOperations = Array.isArray(queue?.ledgerOperations) ? queue.ledgerOperations : [];
  const matching = ledgerOperations.find(item => item?.ledgerExecutionId === active.ledgerExecutionId);
  const belongsToQueue = active.workerAssignment?.productionRunId === queue?.id || Boolean(matching);
  if (!belongsToQueue) return true;
  // A game workspace owns its execution until it explicitly reports
  // completion/failure or its execution timeout/recovery path releases it.
  // Ledger refreshes can temporarily lag behind the successful atomic claim;
  // they must never unmount a still-running, explicitly-completed operation.
  if (active.requiresExplicitCompletion === true && active.workerState?.state === "running") return true;
  // Missing in-memory ledger data is not proof that a live owner is stale.
  // Release only when the matching durable snapshot explicitly shows a
  // non-dispatched state; otherwise a queue refresh can unmount active work.
  if (!matching) return true;
  return matching.ledgerState?.status === "dispatched";
}
