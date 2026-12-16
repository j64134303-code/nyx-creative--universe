import type { WorkPlan } from "./contracts.ts";

type SupabaseLike = {
  from(table: string): any;
};

export async function persistValidatedPlan(
  client: SupabaseLike,
  input: { userId: string; projectId?: string; plan: WorkPlan }
): Promise<void> {
  const { userId, projectId, plan } = input;
  const run = {
    id: plan.runId,
    user_id: userId,
    project_id: projectId || null,
    status: "planned",
    goal: plan.intent.goal,
    intent: plan.intent,
    work_plan: plan,
    brain_version: "2.0.0",
    plan_version: plan.planVersion
  };
  const { error: runError } = await client.from("nyx_brain_runs").insert(run);
  if (runError) throw new Error("NYX could not save the validated work order: " + String(runError.message || "database error"));

  const operations = plan.operations.map(operation => ({
    run_id: plan.runId,
    user_id: userId,
    project_id: projectId || null,
    operation_key: operation.id,
    studio_id: operation.studioId,
    capability_id: operation.capabilityId,
    action: operation.action,
    status: operation.approvalRequired ? "waiting_approval" : "pending",
    required_dependencies: operation.dependsOn,
    optional_dependencies: operation.optionalDependencyIds,
    input: operation.inputs
  }));
  const { error: operationError } = await client.from("nyx_brain_operations").insert(operations);
  if (operationError) {
    await client.from("nyx_brain_runs").update({
      status: "failed",
      error_code: "PLAN_PERSISTENCE_FAILED",
      error_message: "The work order could not be fully saved."
    }).eq("id", plan.runId).eq("user_id", userId);
    throw new Error("NYX could not save every studio operation; execution was not started.");
  }

  const { error: eventError } = await client.from("nyx_brain_events").insert({
    run_id: plan.runId,
    user_id: userId,
    event_type: "plan_validated",
    payload: {
      operationCount: operations.length,
      studios: [...new Set(operations.map(operation => operation.studio_id))],
      collaborationRequired: plan.collaborationRequired,
      planVersion: plan.planVersion
    }
  });
  if (eventError) throw new Error("NYX saved the work order but could not record its audit event.");
}
