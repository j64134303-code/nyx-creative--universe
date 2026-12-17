import type { PlannerModel, StudioOperationResult, WorkPlan, RunEvent, StudioId } from "./contracts.ts";
import { listRuntimeCapabilities, getRuntimeCapability } from "./adapter-registry.ts";
import { compileWorkPlan } from "./plan-graph.ts";
import { assertValidIntentFrame } from "./intent-validation.ts";
import { executeWorkPlan, type SchedulerResult } from "./scheduler.ts";
import {
  appendRunEvent, ensureProjectForRun, persistRunPlan,
  updateOperationStatus, updateRunStatus
} from "./run-repository.ts";

export interface NYXRequestRuntimeHooks {
  signal?: AbortSignal;
  requestApproval?: (operation: WorkPlan["operations"][number]) => Promise<boolean|undefined>;
  resolveInputs?: (
    operation: WorkPlan["operations"][number],
    completed: Map<string,StudioOperationResult>
  ) => Promise<Record<string,unknown>>;
}

export interface NYXRequestResult {
  status: "capability_gap"|"planning_review_failed"|"completed"|"partially_completed"|"waiting_approval"|"blocked"|"failed"|"cancelled";
  intent: Awaited<ReturnType<PlannerModel["interpret"]>>;
  plan?: WorkPlan;
  execution?: SchedulerResult;
  projectId?: string;
  runId?: string;
  unresolvedCapabilityGaps?: Array<{requirement:string;reason:string;alternative?:string}>;
  planReview?: Awaited<ReturnType<PlannerModel["reviewPlan"]>>;
}

export type NYXPlanPreparation =
  | {status:"ready";intent:Awaited<ReturnType<PlannerModel["interpret"]>>;plan:WorkPlan;planReview:Awaited<ReturnType<PlannerModel["reviewPlan"]>>}
  | {status:"capability_gap";intent:Awaited<ReturnType<PlannerModel["interpret"]>>;unresolvedCapabilityGaps:Array<{requirement:string;reason:string;alternative?:string}>;planReview?:Awaited<ReturnType<PlannerModel["reviewPlan"]>>}
  | {status:"planning_review_failed";intent:Awaited<ReturnType<PlannerModel["interpret"]>>;unresolvedCapabilityGaps:Array<{requirement:string;reason:string;alternative?:string}>;planReview:Awaited<ReturnType<PlannerModel["reviewPlan"]>>};

/**
 * NYX cognitive core: one shared interpretation, specialist capability planning,
 * independent review and deterministic validation path for preview and execution.
 * This prevents the disabled/preview route from using a weaker, separate brain.
 */
function enforceDeliverableContract(plan:{operations:Array<WorkPlan["operations"][number]>}):void{
  for(const operation of plan.operations){
    if(operation.outputContract.kind==="other")continue;
    const metadata=["saved_asset","asset_id","storage_path","mime_type","byte_size","download_reference","import_reference"];
    const verification=["storage_readback","file_integrity","download"];
    if(["video","audio","music","animation","game"].includes(operation.outputContract.kind)){
      verification.push("decode","playback");
    }
    operation.outputContract.requiredMetadata=[...new Set([...operation.outputContract.requiredMetadata,...metadata])];
    operation.outputContract.requiredVerification=[...new Set([...operation.outputContract.requiredVerification,...verification])];
  }
}

export async function prepareNYXPlan(input:{
  model:PlannerModel;
  message:string;
  history:Array<{role:"user"|"assistant";content:string}>;
  activeStudioId?:StudioId;
  relevantProjectContext?:string;
}):Promise<NYXPlanPreparation>{
  const capabilities=listRuntimeCapabilities();
  let intent=await input.model.interpret({
    message:input.message,history:input.history,
    availableStudios:capabilities,
    relevantProjectContext:input.relevantProjectContext,
    activeStudioId:input.activeStudioId
  });
  if(input.activeStudioId)intent.entryStudioId=input.activeStudioId;
  assertValidIntentFrame(intent);
  if(input.model.reviewIntent){
    const audit=await input.model.reviewIntent({message:input.message,history:input.history,intent,relevantProjectContext:input.relevantProjectContext});
    if(!audit.approved){
      const feedback=[...audit.issues,...audit.missingRequirements.map(item=>"Missing requirement: "+item)].join("\n");
      intent=await input.model.interpret({message:input.message,history:input.history,availableStudios:capabilities,relevantProjectContext:input.relevantProjectContext,activeStudioId:input.activeStudioId,reviewFeedback:feedback});
      if(input.activeStudioId)intent.entryStudioId=input.activeStudioId;
      assertValidIntentFrame(intent);
      const secondAudit=await input.model.reviewIntent({message:input.message,history:input.history,intent,relevantProjectContext:input.relevantProjectContext});
      if(!secondAudit.approved)throw new Error("NYX could not confidently preserve the creator request after one correction: "+[...secondAudit.issues,...secondAudit.missingRequirements].join("; ")+". No studio work was started.");
    }
  }
  let proposed=await input.model.plan({intent,capabilities});
  if(Array.isArray(proposed.operations))enforceDeliverableContract(proposed);
  if(!Array.isArray(proposed.operations)||proposed.operations.length===0){
    return {status:"capability_gap",intent,unresolvedCapabilityGaps:proposed.unresolvedCapabilityGaps||[]};
  }
  let planReview=await input.model.reviewPlan({intent,proposedPlan:proposed,capabilities});
  if(!planReview.approved||!planReview.collaborationValid){
    const feedback=[...planReview.issues,...planReview.missingRequirements.map(item=>"Missing requirement: "+item),...planReview.unnecessaryStudios.map(item=>"Remove unnecessary studio: "+item)].join("\n");
    proposed=await input.model.plan({intent,capabilities,reviewFeedback:feedback});
    if(Array.isArray(proposed.operations))enforceDeliverableContract(proposed);
    if(!Array.isArray(proposed.operations)||proposed.operations.length===0){
      return {status:"capability_gap",intent,unresolvedCapabilityGaps:proposed.unresolvedCapabilityGaps||[],planReview};
    }
    planReview=await input.model.reviewPlan({intent,proposedPlan:proposed,capabilities});
    if(!planReview.approved||!planReview.collaborationValid){
      return {status:"planning_review_failed",intent,planReview,unresolvedCapabilityGaps:proposed.unresolvedCapabilityGaps||[]};
    }
  }
  try{
    const plan=compileWorkPlan({...proposed,runId:crypto.randomUUID(),intent,planVersion:3},getRuntimeCapability);
    return {status:"ready",intent,plan,planReview};
  }catch(error){
    return {status:"planning_review_failed",intent,unresolvedCapabilityGaps:proposed.unresolvedCapabilityGaps||[],
      planReview:{...planReview,approved:false,issues:[...planReview.issues,error instanceof Error?error.message:"The work plan failed capability validation."],collaborationValid:planReview.collaborationValid}};
  }
}

/**
 * Complete Brain lifecycle: interpret -> plan -> validate -> persist -> execute
 * -> verify -> save operation records -> report exact final state.
 */
export async function runNYXRequest(input:{
  client:any;
  model:PlannerModel;
  userId:string;
  message:string;
  history:Array<{role:"user"|"assistant";content:string}>;
  projectId?:string;
  activeStudioId?:StudioId;
  relevantProjectContext?:string;
  services?:Record<string,unknown>;
  hooks?:NYXRequestRuntimeHooks;
}):Promise<NYXRequestResult>{
  const prepared=await prepareNYXPlan({
    model:input.model,message:input.message,history:input.history,
    activeStudioId:input.activeStudioId,relevantProjectContext:input.relevantProjectContext
  });
  if(prepared.status!=="ready")return prepared;
  const {intent,plan,planReview}=prepared;
  const runId=plan.runId;
  const projectId=await ensureProjectForRun(input.client,input.userId,input.projectId,intent.goal);
  const persisted=await persistRunPlan(input.client,{userId:input.userId,projectId,requestText:input.message,plan});
  await updateRunStatus(input.client,input.userId,runId,"running");

  const signal=input.hooks?.signal||new AbortController().signal;
  try{
    const execution=await executeWorkPlan(plan,{
      userId:input.userId,projectId,intent,signal,
      services:{client:input.client,model:input.model,...(input.services||{})}
    },{
      emit:async(event:RunEvent)=>appendRunEvent(input.client,input.userId,event,persisted.operationIds),
      persistResult:async(result:StudioOperationResult)=>{
        // Signed URLs are short-lived access tokens: return them to the caller,
        // but persist only stable asset IDs and private storage paths.
        const {deliveries:ephemeralDeliveryLinks,...stableResult}=result;
        await updateOperationStatus(input.client,input.userId,runId,result.operationId,result.status,stableResult,result.error);
      },
      resolveInputs:input.hooks?.resolveInputs||(async(operation,completed)=>({
        ...operation.inputs,
        dependencyResults:Object.fromEntries([...operation.dependsOn,...operation.optionalDependencyIds]
          .filter(id=>completed.has(id)).map(id=>[id,completed.get(id)]))
      })),
      requestApproval:input.hooks?.requestApproval
    });

    for(const operationId of execution.blockedOperationIds){
      await updateOperationStatus(input.client,input.userId,runId,operationId,"blocked");
    }
    const finalStatus=execution.status;
    await updateRunStatus(input.client,input.userId,runId,finalStatus);
    const finalEvent:RunEvent={
      runId,type:finalStatus==="completed"?"run_completed":"run_blocked",
      timestamp:new Date().toISOString(),
      payload:{
        status:finalStatus,
        completedCount:execution.operations.filter(item=>item.status==="completed").length,
        failedOperationIds:execution.failedOperationIds,
        blockedOperationIds:execution.blockedOperationIds,
        waitingApprovalOperationIds:execution.waitingApprovalOperationIds
      }
    };
    await appendRunEvent(input.client,input.userId,finalEvent,persisted.operationIds);
    return {status:finalStatus,intent,plan,planReview,execution,projectId,runId};
  }catch(error){
    await updateRunStatus(input.client,input.userId,runId,"failed");
    throw error;
  }
}
