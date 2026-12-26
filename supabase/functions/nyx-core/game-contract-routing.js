/**
 * Deterministic CORE-to-Game-Studio engine contract synchronization.
 * The planner may omit the version, but it may never route a stale version.
 */
export function applyGameEngineContractVersion(parsed, currentVersion) {
  if (!parsed || typeof parsed !== "object" || !parsed.executionPlan || !Array.isArray(parsed.executionPlan.operations)) {
    throw new TypeError("NYX CORE cannot synchronize the game engine contract on an invalid execution plan.");
  }
  const version = Number(currentVersion);
  if (!Number.isInteger(version) || version < 1) {
    throw new TypeError("NYX CORE game engine contract version is invalid.");
  }
  const operations = parsed.executionPlan.operations.map(operation => {
    if (!operation || operation.studioId !== "games") return operation;
    const source = operation.parameters && typeof operation.parameters === "object" && !Array.isArray(operation.parameters)
      ? operation.parameters
      : {};
    const supplied = source.gameEngineContractVersion;
    if (supplied !== undefined && supplied !== null && Number(supplied) !== version) {
      throw new Error("NYX CORE planner returned a stale gameEngineContractVersion. Refusing to start a mismatched Game Studio operation.");
    }
    return {
      ...operation,
      parameters: {
        ...source,
        gameEngineContractVersion: version
      }
    };
  });
  return {
    ...parsed,
    executionPlan: {
      ...parsed.executionPlan,
      operations
    }
  };
}
