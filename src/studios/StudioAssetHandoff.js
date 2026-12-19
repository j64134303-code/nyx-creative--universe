/** Register a just-uploaded studio asset with the active project queue.
 * A false result means the file exists in storage but NYX rejected the verified
 * Project Files handoff; callers must not report the production as complete.
 */
export async function confirmStudioAssetHandoff(onProjectSaved, asset, executionId) {
  const accepted = await onProjectSaved?.(asset, executionId);
  if (accepted === false) {
    throw new Error("The file was uploaded, but NYX could not register it in Project Files.");
  }
  return accepted && typeof accepted === "object" ? accepted : asset;
}
