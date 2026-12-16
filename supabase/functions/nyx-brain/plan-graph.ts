import type { PlannedOperation, WorkPlan } from "./contracts.ts";
import { findCapability } from "./studio-catalog.ts";

export class WorkPlanError extends Error {
  constructor(message: string, readonly code: string) { super(message); this.name = "WorkPlanError"; }
}

/** Validates studio ownership, capability identity, dependencies and output contracts. */
export function validateWorkPlan(plan: Omit<WorkPlan, "executionWaves">): void {
  if (!plan.runId || !plan.intent?.goal?.trim()) throw new WorkPlanError("A run needs a goal and stable run ID.", "INVALID_GOAL");
  if (!Array.isArray(plan.operations) || plan.operations.length === 0) {
    throw new WorkPlanError("The planner produced no executable operations.", "EMPTY_PLAN");
  }
  const ids = new Set<string>();
  for (const op of plan.operations) {
    if (!op.id || ids.has(op.id)) throw new WorkPlanError("Operation IDs must be present and unique.", "DUPLICATE_OPERATION");
    ids.add(op.id);
    const cap = findCapability(op.capabilityId);
    if (!cap || cap.studioId !== op.studioId) throw new WorkPlanError(`Capability ownership mismatch for ${op.id}.`, "CAPABILITY_OWNERSHIP");
    if (!cap.operationKinds.length) throw new WorkPlanError(`Capability ${cap.id} has no operations.`, "EMPTY_CAPABILITY");
    if (!op.outputContract?.kind || !op.outputContract.description) throw new WorkPlanError(`Operation ${op.id} has no output contract.`, "MISSING_OUTPUT_CONTRACT");
    if (!Number.isFinite(op.timeoutMs) || op.timeoutMs < 1000 || op.timeoutMs > 15 * 60_000) {
      throw new WorkPlanError(`Operation ${op.id} has an invalid timeout.`, "INVALID_TIMEOUT");
    }
    if (!op.idempotencyKey) throw new WorkPlanError(`Operation ${op.id} needs an idempotency key.`, "MISSING_IDEMPOTENCY_KEY");
  }
  for (const op of plan.operations) {
    for (const dep of [...op.dependsOn, ...op.optionalDependencyIds]) {
      if (!ids.has(dep)) throw new WorkPlanError(`Operation ${op.id} refers to missing dependency ${dep}.`, "MISSING_DEPENDENCY");
      if (dep === op.id) throw new WorkPlanError(`Operation ${op.id} cannot depend on itself.`, "SELF_DEPENDENCY");
    }
  }
  const assignmentStudios = new Set(plan.assignments.map(a => a.studioId));
  for (const op of plan.operations) {
    if (!assignmentStudios.has(op.studioId)) throw new WorkPlanError(`Studio ${op.studioId} owns an operation but has no assignment.`, "MISSING_ASSIGNMENT");
  }
  const operationStudios = new Set(plan.operations.map(op => op.studioId));
  if (operationStudios.size !== assignmentStudios.size || [...assignmentStudios].some(id => !operationStudios.has(id))) {
    throw new WorkPlanError("Every assigned studio must own concrete operations; no decorative collaborators are allowed.", "UNOWNED_STUDIO_ASSIGNMENT");
  }
  const hasCrossStudioDependency = plan.operations.some(op =>
    op.dependsOn.some(dep => plan.operations.find(parent => parent.id === dep)?.studioId !== op.studioId) ||
    op.optionalDependencyIds.some(dep => plan.operations.find(parent => parent.id === dep)?.studioId !== op.studioId)
  );
  if (plan.collaborationRequired !== (operationStudios.size > 1)) {
    throw new WorkPlanError("Collaboration flag does not match the studios with concrete work.", "COLLABORATION_MISMATCH");
  }
  if (plan.collaborationRequired && !plan.collaborationReason?.trim()) {
    throw new WorkPlanError("Multi-studio work needs a concrete collaboration reason.", "MISSING_COLLABORATION_REASON");
  }
  if (!plan.collaborationRequired && hasCrossStudioDependency) {
    throw new WorkPlanError("A standalone plan cannot contain cross-studio dependencies.", "INVALID_STANDALONE_DEPENDENCY");
  }
}

/** Topologically groups operations into safe parallel execution waves. */
export function buildExecutionWaves(operations: PlannedOperation[]): string[][] {
  const byId = new Map(operations.map(op => [op.id, op]));
  const remaining = new Set(byId.keys());
  const completed = new Set<string>();
  const waves: string[][] = [];
  while (remaining.size) {
    const ready = [...remaining].filter(id => {
      const op = byId.get(id)!;
      return op.dependsOn.every(dep => completed.has(dep)) &&
        op.optionalDependencyIds.every(dep => completed.has(dep) || !remaining.has(dep));
    });
    if (!ready.length) {
      const cycle = [...remaining].join(", ");
      throw new WorkPlanError(`The work plan contains a dependency cycle or unsatisfied ordering: ${cycle}.`, "DEPENDENCY_CYCLE");
    }
    waves.push(ready);
    for (const id of ready) { remaining.delete(id); completed.add(id); }
  }
  return waves;
}

export function compileWorkPlan(plan: Omit<WorkPlan, "executionWaves">): WorkPlan {
  validateWorkPlan(plan);
  return { ...plan, executionWaves: buildExecutionWaves(plan.operations) };
}
