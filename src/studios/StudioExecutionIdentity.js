// Execution identity is carried by each specialist workspace callback and
// saved asset. Never infer ownership from whichever operation is currently active.
export function isStudioExecutionOwner(active, sourceExecutionId = null, savedExecutionId = null) {
  if (!active?.executionId) return false;
  if (sourceExecutionId && sourceExecutionId !== active.executionId) return false;
  if (savedExecutionId && savedExecutionId !== active.executionId) return false;
  return true;
}

export function isStudioExecutionCallbackCurrent(active, result) {
  if (!active?.executionId || !result) return false;
  if (result.executionId && result.executionId !== active.executionId) return false;
  return active.studioId === result.studioId && active.operation === result.operation;
}
