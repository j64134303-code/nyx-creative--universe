import type { PlannedOperation, WorkPlan } from "./contracts.ts";
import { findCapability } from "./studio-catalog.ts";

export class WorkPlanError extends Error {
  constructor(message: string, readonly code: string) { super(message); this.name = "WorkPlanError"; }
}

export function validateWorkPlan(plan: Omit<WorkPlan, "executionWaves">, capabilityLookup = findCapability): void {
  if (!plan.runId || !plan.intent?.goal?.trim()) throw new WorkPlanError("A run needs a goal and stable run ID.", "INVALID_GOAL");
  if (!Array.isArray(plan.assignments) || !Array.isArray(plan.operations) || plan.operations.length === 0) throw new WorkPlanError("The planner produced no executable operations.", "EMPTY_PLAN");
  if (!Array.isArray(plan.unresolvedCapabilityGaps)) throw new WorkPlanError("Capability gap report is malformed.", "INVALID_CAPABILITY_GAPS");
  const ids = new Set<string>();
  const idempotencyKeys = new Set<string>();
  for (const op of plan.operations) {
    if (!op.id || ids.has(op.id)) throw new WorkPlanError("Operation IDs must be present and unique.", "DUPLICATE_OPERATION");
    ids.add(op.id);
    if (!op.idempotencyKey || idempotencyKeys.has(op.idempotencyKey)) throw new WorkPlanError("Operation idempotency keys must be present and unique within a plan.", "DUPLICATE_IDEMPOTENCY_KEY");
    idempotencyKeys.add(op.idempotencyKey);
    const cap = capabilityLookup(op.capabilityId);
    if (!cap || cap.studioId !== op.studioId) throw new WorkPlanError(`Capability ownership mismatch for ${op.id}.`, "CAPABILITY_OWNERSHIP");
    if (cap.availability !== "implemented") throw new WorkPlanError(`Capability ${cap.id} is not connected to a verified executable adapter.`, "CAPABILITY_NOT_EXECUTABLE");
    if (!Array.isArray(op.dependsOn) || !Array.isArray(op.optionalDependencyIds) || !op.inputs || typeof op.inputs !== "object") throw new WorkPlanError(`Operation ${op.id} has malformed inputs or dependencies.`, "INVALID_OPERATION_SHAPE");
    if (!cap.operationKinds.includes(op.action)) throw new WorkPlanError(`Action ${op.action} is not supported by capability ${cap.id}.`, "UNSUPPORTED_CAPABILITY_ACTION");
    if (!op.outputContract?.kind || !op.outputContract.description || !Array.isArray(op.outputContract.requiredMetadata) || !Array.isArray(op.outputContract.requiredVerification)) throw new WorkPlanError(`Operation ${op.id} has no complete output contract.`, "MISSING_OUTPUT_CONTRACT");
    if (!cap.outputKinds.includes(op.outputContract.kind)) throw new WorkPlanError(`Output kind ${op.outputContract.kind} is outside capability ${cap.id}.`, "UNSUPPORTED_OUTPUT_KIND");
    if (typeof op.approvalRequired !== "boolean" || !op.retry || !Number.isInteger(op.retry.maxAttempts) || op.retry.maxAttempts < 1 || op.retry.maxAttempts > 3 || !Array.isArray(op.retry.retryableErrors)) throw new WorkPlanError(`Operation ${op.id} has an invalid approval or retry policy.`, "INVALID_EXECUTION_POLICY");
    if (!Number.isFinite(op.timeoutMs) || op.timeoutMs < 1000 || op.timeoutMs > 900000) throw new WorkPlanError(`Operation ${op.id} has an invalid timeout.`, "INVALID_TIMEOUT");
    if (!op.idempotencyKey) throw new WorkPlanError(`Operation ${op.id} needs an idempotency key.`, "MISSING_IDEMPOTENCY_KEY");
  }
  for (const op of plan.operations) for (const dep of [...op.dependsOn, ...op.optionalDependencyIds]) {
    if (!ids.has(dep)) throw new WorkPlanError(`Operation ${op.id} refers to missing dependency ${dep}.`, "MISSING_DEPENDENCY");
    if (dep === op.id) throw new WorkPlanError(`Operation ${op.id} cannot depend on itself.`, "SELF_DEPENDENCY");
  }
  const assignmentIds = plan.assignments.map(a=>a.studioId);
  if (new Set(assignmentIds).size !== assignmentIds.length) throw new WorkPlanError("Each studio must have exactly one assignment per work plan.", "DUPLICATE_STUDIO_ASSIGNMENT");
  for (const assignment of plan.assignments) {
    const owned = plan.operations.filter(op => op.studioId === assignment.studioId).map(op => op.id).sort();
    const declared = [...assignment.operationIds].sort();
    if (owned.length !== declared.length || owned.some((id,index) => id !== declared[index])) throw new WorkPlanError(`Assignment for ${assignment.studioId} does not exactly match its owned operations.`, "ASSIGNMENT_OPERATION_MISMATCH");
  }
  const assignmentStudios = new Set(plan.assignments.map(a => a.studioId));
  for (const op of plan.operations) if (!assignmentStudios.has(op.studioId)) throw new WorkPlanError(`Studio ${op.studioId} owns an operation but has no assignment.`, "MISSING_ASSIGNMENT");
  const operationStudios = new Set(plan.operations.map(op => op.studioId));
  if (operationStudios.size !== assignmentStudios.size || [...assignmentStudios].some(id => !operationStudios.has(id))) throw new WorkPlanError("Every assigned studio must own concrete operations; no decorative collaborators are allowed.", "UNOWNED_STUDIO_ASSIGNMENT");
  if (plan.collaborationRequired !== (operationStudios.size > 1)) throw new WorkPlanError("Collaboration flag does not match the studios with concrete work.", "COLLABORATION_MISMATCH");
  if (plan.collaborationRequired && !plan.collaborationReason?.trim()) throw new WorkPlanError("Multi-studio work needs a concrete collaboration reason.", "MISSING_COLLABORATION_REASON");
}

/** Required dependencies determine execution order; optional handoffs never block a run. */
export function buildExecutionWaves(operations: PlannedOperation[]): string[][] {
  const byId = new Map(operations.map(op => [op.id, op]));
  const remaining = new Set(byId.keys());
  const completed = new Set<string>();
  const waves: string[][] = [];
  while (remaining.size) {
    const ready = [...remaining].filter(id => byId.get(id)!.dependsOn.every(dep => completed.has(dep)));
    if (!ready.length) throw new WorkPlanError(`The work plan contains a required dependency cycle: ${[...remaining].join(", ")}.`, "DEPENDENCY_CYCLE");
    waves.push(ready);
    for (const id of ready) { remaining.delete(id); completed.add(id); }
  }
  return waves;
}

export function compileWorkPlan(plan: Omit<WorkPlan, "executionWaves">, capabilityLookup = findCapability): WorkPlan {
  validateWorkPlan(plan, capabilityLookup);
  return { ...plan, executionWaves: buildExecutionWaves(plan.operations) };
}
