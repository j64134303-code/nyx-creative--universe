import type {
  IntentFrame, OperationStatus, PlannedOperation, RunEvent,
  StudioExecutionContext, StudioOperationResult, WorkPlan
} from "./contracts.ts";
import { assertAdapterCanRun } from "./adapter-registry.ts";

export interface SchedulerHooks {
  emit(event: RunEvent): Promise<void>;
  persistResult(result: StudioOperationResult): Promise<void>;
  resolveInputs(operation: PlannedOperation, completed: Map<string, StudioOperationResult>): Promise<Record<string, unknown>>;
}

export interface SchedulerResult {
  status: "completed" | "partially_completed" | "blocked" | "failed";
  operations: StudioOperationResult[];
  blockedOperationIds: string[];
  failedOperationIds: string[];
}

function now() { return new Date().toISOString(); }

/**
 * Executes only registered studio adapters. Required dependencies gate work;
 * optional dependencies are passed when available and never deadlock a studio.
 */
export async function executeWorkPlan(
  plan: WorkPlan,
  context: { userId: string; projectId?: string; intent: IntentFrame; signal: AbortSignal },
  hooks: SchedulerHooks
): Promise<SchedulerResult> {
  const completed = new Map<string, StudioOperationResult>();
  const results: StudioOperationResult[] = [];
  const blocked = new Set<string>();
  const failed = new Set<string>();
  const operations = new Map(plan.operations.map(op => [op.id, op]));

  for (const wave of plan.executionWaves) {
    if (context.signal.aborted) break;
    const runnable: PlannedOperation[] = [];
    for (const id of wave) {
      const op = operations.get(id)!;
      const failedRequired = op.dependsOn.filter(dep => {
        const result = completed.get(dep);
        return !result || result.status !== "completed" || !result.quality.passed;
      });
      if (failedRequired.length) { blocked.add(id); continue; }
      runnable.push(op);
    }

    const waveResults = await Promise.all(runnable.map(async op => {
      let adapter;
      try { adapter = assertAdapterCanRun(op.studioId, op.capabilityId); }
      catch (error) {
        const result: StudioOperationResult = {
          operationId: op.id, studioId: op.studioId, status: "failed",
          summary: "This capability has not yet been connected to a verified studio adapter.",
          assets: [], quality: { passed: false, checks: [] },
          error: { code: "STUDIO_ADAPTER_UNAVAILABLE", message: error instanceof Error ? error.message : "Studio adapter unavailable.", retryable: false },
          startedAt: now(), finishedAt: now()
        };
        await hooks.persistResult(result);
        return result;
      }
      const validation = adapter.validate(op);
      if (!validation.valid) {
        const result: StudioOperationResult = {
          operationId: op.id, studioId: op.studioId, status: "failed",
          summary: "The studio rejected an invalid operation before execution.",
          assets: [], quality: { passed: false, checks: validation.errors.map(detail => ({ name: "operation_validation", passed: false, detail })) },
          error: { code: "INVALID_STUDIO_OPERATION", message: validation.errors.join("; "), retryable: false },
          startedAt: now(), finishedAt: now()
        };
        await hooks.persistResult(result);
        return result;
      }
      const startedAt = now();
      await hooks.emit({ runId: plan.runId, operationId: op.id, type: "operation_started", timestamp: startedAt, payload: { studioId: op.studioId, capabilityId: op.capabilityId } });
      try {
        const inputs = await hooks.resolveInputs(op, completed);
        const controller = new AbortController();
        const abort = () => controller.abort(context.signal.reason);
        context.signal.addEventListener("abort", abort, { once: true });
        const timeout = setTimeout(() => controller.abort(new Error("Studio operation timed out.")), op.timeoutMs);
        try {
          const executionContext: StudioExecutionContext = {
            userId: context.userId, projectId: context.projectId, runId: plan.runId,
            operation: op, intent: context.intent, inputs, signal: controller.signal
          };
          let result = await adapter.execute(executionContext);
          result = await adapter.verify(result, plan.intent.acceptanceCriteria);
          if (result.operationId !== op.id || result.studioId !== op.studioId) {
            throw new Error("Studio adapter returned an operation identity mismatch.");
          }
          if (result.status === "completed" && !result.quality.passed) {
            result.status = "failed";
            result.error = { code: "QUALITY_GATE_FAILED", message: "Studio output did not pass its required quality checks.", retryable: false };
          }
          await hooks.persistResult(result);
          await hooks.emit({ runId: plan.runId, operationId: op.id, type: result.status === "completed" ? "operation_completed" : "operation_failed", timestamp: now(), payload: { status: result.status, assetCount: result.assets.length, qualityPassed: result.quality.passed } });
          return result;
        } finally {
          clearTimeout(timeout);
          context.signal.removeEventListener("abort", abort);
        }
      } catch (error) {
        const classified = adapter.classifyFailure(error);
        const result: StudioOperationResult = {
          operationId: op.id, studioId: op.studioId, status: "failed",
          summary: "The studio could not complete this operation.",
          assets: [], quality: { passed: false, checks: [] },
          error: { code: classified.code, message: error instanceof Error ? error.message : "Unknown studio failure.", retryable: classified.retryable },
          startedAt, finishedAt: now()
        };
        await hooks.persistResult(result);
        await hooks.emit({ runId: plan.runId, operationId: op.id, type: "operation_failed", timestamp: now(), payload: { code: classified.code, retryable: classified.retryable } });
        return result;
      }
    }));

    for (const result of waveResults) {
      results.push(result);
      if (result.status === "completed") completed.set(result.operationId, result);
      else failed.add(result.operationId);
    }
  }

  for (const op of plan.operations) {
    if (!completed.has(op.id) && !failed.has(op.id)) blocked.add(op.id);
  }
  const allDone = results.length === plan.operations.length && results.every(r => r.status === "completed" && r.quality.passed);
  const someDone = results.some(r => r.status === "completed" && r.quality.passed);
  return {
    status: allDone ? "completed" : someDone ? "partially_completed" : blocked.size ? "blocked" : "failed",
    operations: results,
    blockedOperationIds: [...blocked],
    failedOperationIds: [...failed]
  };
}
