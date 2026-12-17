import { NYX_BRAIN_VERSION } from "./contracts.ts";
import type { WorkPlan, RunEvent, RunStatus, OperationStatus } from "./contracts.ts";

export interface PersistedRun {
  runId: string;
  operationIds: Map<string,string>;
}

/** Persists a complete validated work order before any studio is dispatched. */
export async function persistRunPlan(client: any, input: {
  userId: string;
  projectId?: string;
  requestText: string;
  plan: WorkPlan;
}): Promise<PersistedRun> {
  const run = await client.from("nyx_brain_runs").insert({
    id:input.plan.runId,user_id:input.userId,project_id:input.projectId||null,
    request_text:input.requestText,intent:input.plan.intent,work_plan:input.plan,
    status:"planned",brain_version:NYX_BRAIN_VERSION
  }).select("id").single();
  if(run.error) throw new Error("NYX could not save the execution plan: "+run.error.message);

  const operationIds = new Map<string,string>();
  const rows = input.plan.operations.map(operation => {
    const id=crypto.randomUUID();
    operationIds.set(operation.id,id);
    return {
      id,run_id:input.plan.runId,user_id:input.userId,
      operation_key:operation.id,studio_id:operation.studioId,
      capability_id:operation.capabilityId,action:operation.action,
      objective:operation.objective,status:"pending",
      required_dependencies:operation.dependsOn,
      optional_dependencies:operation.optionalDependencyIds,
      input_data:operation.inputs,output_contract:operation.outputContract,
      idempotency_key:input.plan.runId+":"+operation.idempotencyKey
    };
  });
  const saved = await client.from("nyx_brain_operations").insert(rows);
  if(saved.error) {
    await client.from("nyx_brain_runs").delete().eq("id",input.plan.runId).eq("user_id",input.userId);
    throw new Error("NYX could not save every studio operation: "+saved.error.message);
  }
  await appendRunEvent(client,input.userId,{
    runId:input.plan.runId,type:"run_created",timestamp:new Date().toISOString(),
    payload:{brainVersion:NYX_BRAIN_VERSION,operationCount:rows.length,studioCount:input.plan.assignments.length,collaborationRequired:input.plan.collaborationRequired}
  },operationIds);
  return {runId:input.plan.runId,operationIds};
}

export async function appendRunEvent(
  client:any,userId:string,event:RunEvent,operationIds:Map<string,string>=new Map()
):Promise<void>{
  const operationId=event.operationId?operationIds.get(event.operationId)||null:null;
  const saved=await client.from("nyx_brain_events").insert({
    run_id:event.runId,operation_id:operationId,user_id:userId,
    event_type:event.type,payload:event.payload,created_at:event.timestamp
  });
  if(saved.error) throw new Error("NYX could not save the execution event: "+saved.error.message);
}

export async function updateRunStatus(
  client:any,userId:string,runId:string,status:RunStatus
):Promise<void>{
  const update:{status:RunStatus;started_at?:string;finished_at?:string}={status};
  if(status==="running") update.started_at=new Date().toISOString();
  if(["completed","partially_completed","blocked","failed","cancelled"].includes(status)) update.finished_at=new Date().toISOString();
  const saved=await client.from("nyx_brain_runs").update(update).eq("id",runId).eq("user_id",userId);
  if(saved.error) throw new Error("NYX could not update the run status: "+saved.error.message);
}

export async function updateOperationStatus(
  client:any,userId:string,runId:string,operationKey:string,status:OperationStatus,
  result?:unknown,error?:unknown
):Promise<void>{
  const update:Record<string,unknown>={status};
  if(result!==undefined) update.result=result;
  if(error!==undefined) update.error=error;
  if(status==="running") update.started_at=new Date().toISOString();
  if(["completed","blocked","failed","skipped","cancelled"].includes(status)) update.finished_at=new Date().toISOString();
  const saved=await client.from("nyx_brain_operations").update(update)
    .eq("run_id",runId).eq("user_id",userId).eq("operation_key",operationKey);
  if(saved.error) throw new Error("NYX could not persist operation "+operationKey+": "+saved.error.message);
}

export async function ensureProjectForRun(client:any,userId:string,projectId:string|undefined,goal:string):Promise<string>{
  if(projectId){
    const found=await client.from("nyx_projects").select("id").eq("id",projectId).eq("user_id",userId).maybeSingle();
    if(found.error||!found.data) throw new Error("NYX could not verify the selected project.");
    return found.data.id;
  }
  const title=String(goal||"NYX creative work").replace(/\\s+/g," ").trim().slice(0,116)||"NYX creative work";
  const created=await client.from("nyx_projects").insert({
    user_id:userId,title,description:"A new work area created for this NYX request.",
    metadata:{createdFrom:"nyx-brain-v2",standaloneRequest:true}
  }).select("id").single();
  if(created.error||!created.data) throw new Error("NYX could not create a project workspace for the deliverable.");
  return created.data.id;
}
