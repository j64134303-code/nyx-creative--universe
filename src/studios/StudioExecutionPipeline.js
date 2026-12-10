const DEFAULT_STUDIO_OPERATION_ORDER = [
  "research", "characters", "books", "voice", "music", "audio",
  "animation", "comedy", "film", "games", "audiobooks", "marketing"
];

function dependencyParts(value) {
  const [studioId, operation] = String(value || "").split(":", 2);
  return { studioId, operation: operation || "" };
}

function operationMatchesDependency(operation, dependency) {
  const parsed = dependencyParts(dependency);
  if (parsed.operation) {
    return operation.studioId === parsed.studioId && operation.operation === parsed.operation;
  }
  return operation.studioId === parsed.studioId;
}

/**
 * Stable topological order for a creator-approved studio work order.
 * Dependencies may name a studio ("voice") or a concrete operation
 * ("music:create_beat"). Missing producers are treated as pre-existing inputs;
 * callers still pass only saved assets owned by the declared dependency studio.
 */
export function orderStudioOperations(operations, preferredOrder = DEFAULT_STUDIO_OPERATION_ORDER) {
  const entries = (Array.isArray(operations) ? operations : []).map((operation, index) => ({
    operation,
    index,
    dependencies: Array.isArray(operation?.dependsOn)
      ? [...new Set(operation.dependsOn.map(value => String(value || "").trim()).filter(Boolean))]
      : []
  }));
  const emitted = new Set();
  const ordered = [];
  const rank = id => {
    const index = preferredOrder.indexOf(id);
    return index < 0 ? preferredOrder.length : index;
  };

  while (emitted.size < entries.length) {
    const ready = entries.filter(entry => {
      if (emitted.has(entry.index)) return false;
      return entry.dependencies.every(dependency => {
        const producers = entries.filter(candidate =>
          candidate.index !== entry.index &&
          operationMatchesDependency(candidate.operation, dependency)
        );
        if (!producers.length) return true;
        const sameStudioDependency = dependencyParts(dependency).operation === "" &&
          dependencyParts(dependency).studioId === entry.operation.studioId;
        const requiredProducers = sameStudioDependency
          ? producers.filter(candidate => candidate.index < entry.index)
          : producers;
        return requiredProducers.every(candidate => emitted.has(candidate.index));
      });
    }).sort((left, right) =>
      rank(left.operation?.studioId) - rank(right.operation?.studioId) ||
      left.index - right.index
    );

    if (!ready.length) {
      const blocked = entries
        .filter(entry => !emitted.has(entry.index))
        .map(entry => entry.operation?.studioId + ":" + entry.operation?.operation);
      throw new Error("Studio operation dependencies contain a cycle or unresolved ordering: " + blocked.join(", "));
    }

    const next = ready[0];
    emitted.add(next.index);
    ordered.push(next.operation);
  }

  return ordered;
}

/** Only expose saved assets belonging to studios explicitly declared upstream. */
export function selectStudioHandoffAssets(operation, assets) {
  const dependencies = Array.isArray(operation?.dependsOn)
    ? operation.dependsOn.map(dependency => dependencyParts(dependency).studioId).filter(Boolean)
    : [];
  if (!dependencies.length) return [];
  const allowed = new Set(dependencies);
  const seen = new Set();
  return (Array.isArray(assets) ? assets : []).filter(asset => {
    const id = asset?.id;
    const owner = asset?.studio_id || asset?.studioId;
    if (!id || !owner || !allowed.has(owner) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** Return the first failed declared dependency, if any. */
export function getFailedStudioDependency(operation, failedOperations) {
  const dependencies = Array.isArray(operation?.dependsOn) ? operation.dependsOn : [];
  for (const dependency of dependencies) {
    if ((Array.isArray(failedOperations) ? failedOperations : []).some(failed =>
      operationMatchesDependency(failed, dependency)
    )) return dependency;
  }
  return null;
}
