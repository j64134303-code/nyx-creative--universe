import type {
  AcceptanceCriterion, AssetDeliveryReference, IntentFrame, PlannedOperation, StudioAdapter,
  StudioCapability, StudioExecutionContext, StudioId, StudioOperationResult, VerifiedAsset
} from "./contracts.ts";
import {
  executeStudioWorkflow, type WorkflowConditions, type StageResult
} from "./workflow-engine.ts";
import type { StudioWorkflowStage } from "./studio-workflows.ts";

export interface StudioAdapterKitConfig {
  studioId:StudioId;
  version:string;
  capabilities:StudioCapability[];
  executeStage:(stage:StudioWorkflowStage,context:StudioExecutionContext,inputs:Record<string,unknown>,signal:AbortSignal)=>Promise<StageResult>;
  workflowConditions?:(context:StudioExecutionContext)=>WorkflowConditions;
  persistStage?:(stage:StudioWorkflowStage,result:StageResult,context:StudioExecutionContext)=>Promise<void>;
  emitWorkflowEvent?:(event:{type:"stage_started"|"stage_retrying"|"stage_completed"|"stage_failed"|"stage_skipped";stageId:string;payload:Record<string,unknown>},context:StudioExecutionContext)=>Promise<void>;
  verifyOutput?:(result:StudioOperationResult,criteria:AcceptanceCriterion[])=>Promise<StudioOperationResult>;
  classifyFailure?:(error:unknown)=>{code:string;retryable:boolean;recoveryHint?:string};
}

function failureCode(error:unknown):string{
  if(error&&typeof error==="object"&&"code" in error) return String((error as {code:unknown}).code);
  return error instanceof Error?error.name:"STUDIO_EXECUTION_ERROR";
}

function classifyDefaultFailure(error:unknown){
  const code=failureCode(error);
  const message=error instanceof Error?error.message:String(error||"");
  const retryable=/network|fetch|timeout|temporar|rate.?limit|429|502|503|504/i.test(code+" "+message);
  return {code,retryable,recoveryHint:retryable?"Retry the same idempotent operation after a short backoff.":undefined};
}

function verifyDefault(result:StudioOperationResult,criteria:AcceptanceCriterion[]):StudioOperationResult{
  const checks=[...(result.quality?.checks||[])];
  const failedAssets=result.assets.filter(asset=>!asset.verification?.passed);
  const missingRequired=criteria.filter(criterion=>criterion.required&&
    !checks.some(check=>check.name===criterion.id&&check.passed));
  if(failedAssets.length) checks.push({name:"asset_verification",passed:false,detail:failedAssets.length+" asset(s) failed their own verification."});
  if(missingRequired.length) checks.push({name:"acceptance_criteria",passed:false,detail:"Missing verified required criteria: "+missingRequired.map(item=>item.id).join(", ")});
  return {...result,quality:{passed:Boolean(result.quality?.passed)&&failedAssets.length===0&&missingRequired.length===0,checks}};
}

function defaultConditions(context:StudioExecutionContext):WorkflowConditions{
  return {
    researchNeeded:context.intent.intent==="research"||context.operation.inputs.researchNeeded===true,
    existingMaterialRequested:context.intent.intent==="find_existing"||context.intent.intent==="edit_existing",
    editingExisting:context.intent.intent==="edit_existing",
    externalDeliveryRequested:true,
    publishingRequested:context.operation.action==="publish_campaign"||context.operation.inputs.publishingRequested===true
  };
}

function isVerifiedAsset(value:unknown):value is VerifiedAsset{
  if(!value||typeof value!=="object") return false;
  const asset=value as Partial<VerifiedAsset>;
  return Boolean(asset.id&&asset.ownerUserId&&asset.storagePath&&asset.mimeType&&asset.verification?.passed);
}

/**
 * Adapter SDK: every specialist operation runs through that studio's complete
 * internal workflow. Studio modules implement stage handlers using their
 * actual engines; the Brain remains responsible for routing and collaboration.
 */
export function createStudioAdapter(config:StudioAdapterKitConfig):StudioAdapter{
  const capabilityMap=new Map(config.capabilities.map(capability=>[capability.id,capability]));
  return {
    studioId:config.studioId,
    version:config.version,
    capabilities:config.capabilities,
    validate(operation){
      const errors:string[]=[];
      const capability=capabilityMap.get(operation.capabilityId);
      if(operation.studioId!==config.studioId) errors.push("Operation is assigned to the wrong studio.");
      if(!capability) errors.push("Capability is not registered by this studio adapter.");
      else {
        if(capability.availability!=="implemented") errors.push("Capability has not been verified for execution.");
        if(!capability.operationKinds.includes(operation.action)) errors.push("Action is outside this capability's supported operations.");
        if(!capability.outputKinds.includes(operation.outputContract.kind)) errors.push("Output kind is outside this capability's supported outputs.");
      }
      if(typeof config.executeStage!=="function") errors.push("This studio has no internal workflow stage executor.");
      if(!operation.inputs||typeof operation.inputs!=="object") errors.push("Operation inputs are missing.");
      return {valid:errors.length===0,errors};
    },
    async plan(_intent:IntentFrame,_requestedCapabilityIds:string[]):Promise<PlannedOperation[]>{
      throw new Error("NYX Brain owns semantic planning; studio adapters execute specialist workflows, not keyword-based plans.");
    },
    async execute(context){
      const startedAt=new Date().toISOString();
      const workflow=await executeStudioWorkflow(
        config.studioId,
        config.workflowConditions?.(context)||defaultConditions(context),
        {creatorBrief:context.intent.goal,operation:context.operation,inputs:context.inputs},
        context.signal,
        {
          executeStage:(stage,inputs,signal)=>config.executeStage(stage,context,inputs,signal),
          persistStage:(stage,result)=>config.persistStage?.(stage,result,context)||Promise.resolve(),
          emit:event=>config.emitWorkflowEvent?.(event,context)||Promise.resolve()
        }
      );
      const checks=workflow.stages.flatMap(item=>item.result.quality.checks);
      checks.push({
        name:"studio_workflow_complete",
        passed:workflow.status==="completed"&&workflow.missingRequiredOutputs.length===0,
        detail:workflow.status==="completed"?"All required specialist workflow outputs were produced.":"Workflow status: "+workflow.status+"; missing: "+workflow.missingRequiredOutputs.join(", ")
      });
      const assets=Array.isArray(workflow.outputs.assets)?workflow.outputs.assets.filter(isVerifiedAsset):[];
      const saved=workflow.outputs.saved_asset;
      if(isVerifiedAsset(saved)&&!assets.some(asset=>asset.id===saved.id)) assets.push(saved);
      const deliveries=Array.isArray(workflow.outputs.deliveries)?workflow.outputs.deliveries as AssetDeliveryReference[]:[];
      const {deliveries:_ephemeralDeliveries,asset_delivery:_ephemeralAssetDelivery,preview_reference:_previewReference,download_reference:_downloadReference,...stableOutputs}=workflow.outputs;
      const status=workflow.status==="completed"?"completed":workflow.status==="blocked"?"blocked":"failed";
      return {
        operationId:context.operation.id,studioId:config.studioId,status,
        summary:status==="completed"?"The studio completed its internal workflow and required delivery stages.":"The studio workflow did not reach a verified complete deliverable.",
        assets,deliveries,
        structuredData:stableOutputs,
        quality:{passed:status==="completed"&&checks.every(check=>check.passed),checks},
        startedAt,finishedAt:new Date().toISOString()
      };
    },
    async verify(result,criteria){
      const verified=config.verifyOutput?await config.verifyOutput(result,criteria):verifyDefault(result,criteria);
      if(verified.operationId!==result.operationId||verified.studioId!==config.studioId) {
        throw Object.assign(new Error("Studio verification returned a mismatched operation identity."),{code:"VERIFICATION_IDENTITY_MISMATCH"});
      }
      return verified;
    },
    classifyFailure:config.classifyFailure||classifyDefaultFailure
  };
}
