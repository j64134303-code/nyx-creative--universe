import type {
  IntentFrame, PlannedOperation, RunEvent, StudioExecutionContext,
  StudioOperationResult, WorkPlan
} from "./contracts.ts";
import { assertAdapterCanRun } from "./adapter-registry.ts";

export interface SchedulerHooks {
  emit(event: RunEvent): Promise<void>;
  persistResult(result: StudioOperationResult): Promise<void>;
  resolveInputs(operation: PlannedOperation, completed: Map<string, StudioOperationResult>): Promise<Record<string, unknown>>;
  /** Return true only after explicit creator approval; undefined means approval is not yet available. */
  requestApproval?(operation: PlannedOperation): Promise<boolean | undefined>;
}

export interface SchedulerResult {
  status: "completed" | "partially_completed" | "waiting_approval" | "blocked" | "failed" | "cancelled";
  operations: StudioOperationResult[];
  blockedOperationIds: string[];
  failedOperationIds: string[];
  waitingApprovalOperationIds: string[];
}

const now=()=>new Date().toISOString();

function failedResult(op:PlannedOperation,code:string,message:string,retryable=false):StudioOperationResult{
  const time=now();
  return {
    operationId:op.id,studioId:op.studioId,status:"failed",
    summary:"The studio could not complete this operation.",
    assets:[],quality:{passed:false,checks:[]},
    error:{code,message,retryable},startedAt:time,finishedAt:time
  };
}

/** Executes independent studio work concurrently, gates required handoffs and preserves optional ones. */
export async function executeWorkPlan(
  plan:WorkPlan,
  context:{userId:string;projectId?:string;intent:IntentFrame;signal:AbortSignal;services?:Record<string,unknown>},
  hooks:SchedulerHooks
):Promise<SchedulerResult>{
  const completed=new Map<string,StudioOperationResult>();
  const results:StudioOperationResult[]=[];
  const blocked=new Set<string>(),failed=new Set<string>(),waitingApproval=new Set<string>();
  const operations=new Map(plan.operations.map(op=>[op.id,op]));

  for(const wave of plan.executionWaves){
    if(context.signal.aborted) break;
    const runnable:PlannedOperation[]=[];
    for(const id of wave){
      const op=operations.get(id)!;
      const failedRequired=op.dependsOn.filter(dep=>{
        const result=completed.get(dep);
        return !result||result.status!=="completed"||!result.quality.passed;
      });
      if(failedRequired.length){blocked.add(id);continue;}
      runnable.push(op);
    }

    const waveResults=await Promise.all(runnable.map(async op=>{
      let adapter;
      try{adapter=assertAdapterCanRun(op.studioId,op.capabilityId);}
      catch(error){
        const result=failedResult(op,"STUDIO_ADAPTER_UNAVAILABLE",error instanceof Error?error.message:"Studio adapter unavailable.");
        await hooks.persistResult(result);return result;
      }
      const validation=adapter.validate(op);
      if(!validation.valid){
        const result=failedResult(op,"INVALID_STUDIO_OPERATION",validation.errors.join("; "));
        result.quality.checks=validation.errors.map(detail=>({name:"operation_validation",passed:false,detail}));
        await hooks.persistResult(result);return result;
      }

      const capability=adapter.capabilities.find(item=>item.id===op.capabilityId);
      if(op.approvalRequired||capability?.requiresCreatorApproval){
        await hooks.emit({runId:plan.runId,operationId:op.id,type:"approval_requested",timestamp:now(),payload:{studioId:op.studioId,capabilityId:op.capabilityId}});
        const approved=await hooks.requestApproval?.(op);
        if(approved!==true){
          waitingApproval.add(op.id);
          const time=now();
          const result:StudioOperationResult={
            operationId:op.id,studioId:op.studioId,status:"waiting_approval",
            summary:"This operation is paused until the creator approves it.",
            assets:[],quality:{passed:false,checks:[]},startedAt:time,finishedAt:time
          };
          await hooks.persistResult(result);return result;
        }
        await hooks.emit({runId:plan.runId,operationId:op.id,type:"approval_granted",timestamp:now(),payload:{studioId:op.studioId}});
      }

      for(const dependencyId of [...op.dependsOn,...op.optionalDependencyIds]){
        const dependency=operations.get(dependencyId);
        const delivered=completed.get(dependencyId);
        if(dependency&&delivered&&dependency.studioId!==op.studioId){
          await hooks.emit({runId:plan.runId,operationId:op.id,type:"handoff_created",timestamp:now(),payload:{fromStudio:dependency.studioId,toStudio:op.studioId,dependencyOperationId:dependencyId,assetCount:delivered.assets.length}});
        }
      }
      const startedAt=now();
      await hooks.emit({runId:plan.runId,operationId:op.id,type:"operation_started",timestamp:startedAt,payload:{studioId:op.studioId,capabilityId:op.capabilityId}});
      const maxAttempts=Math.max(1,Math.min(3,Math.floor(op.retry?.maxAttempts||1)));
      let finalResult:StudioOperationResult|undefined;
      for(let attempt=1;attempt<=maxAttempts;attempt++){
        const controller=new AbortController();
        const abort=()=>controller.abort(context.signal.reason);
        context.signal.addEventListener("abort",abort,{once:true});
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const abortError=new Promise<never>((_,reject)=>controller.signal.addEventListener("abort",()=>reject(controller.signal.reason||new Error("Studio operation cancelled.")),{once:true}));
        const timeoutError=new Promise<never>((_,reject)=>{
          timeout=setTimeout(()=>{const error=new Error("Studio operation timed out.");controller.abort(error);reject(error);},op.timeoutMs);
        });
        try{
          const inputs=await hooks.resolveInputs(op,completed);
          const executionContext:StudioExecutionContext={
            userId:context.userId,projectId:context.projectId,runId:plan.runId,
            operation:op,intent:context.intent,inputs,signal:controller.signal,services:context.services
          };
          let result=await Promise.race([adapter.execute(executionContext),timeoutError,abortError]);
          if(result.operationId!==op.id||result.studioId!==op.studioId) throw new Error("Studio adapter returned an operation identity mismatch.");
          if(result.status==="completed") result=await adapter.verify(result,plan.intent.acceptanceCriteria);
          if(result.status==="completed"&&!result.quality.passed){
            result.status="failed";
            result.error={code:"QUALITY_GATE_FAILED",message:"Studio output did not pass its required quality checks.",retryable:false};
          }
          if(result.status==="completed"&&result.assets.some(asset=>!asset.verification.passed)){
            result.status="failed";
            result.error={code:"ASSET_VERIFICATION_FAILED",message:"At least one returned asset did not pass verification.",retryable:false};
          }
          const deliveryRequired=op.outputContract.requiredVerification.some(item=>/download|storage_readback|file_integrity|playback|decode/i.test(item))||
            op.outputContract.requiredMetadata.some(item=>/download_reference|saved_asset|asset_id/i.test(item));
          if(result.status==="completed"&&deliveryRequired){
            const hasVerifiedAsset=result.assets.length>0&&result.assets.every(asset=>
              Boolean(asset.id&&asset.ownerUserId===context.userId&&asset.storagePath&&asset.byteSize>0&&asset.verification?.passed));
            const hasDownload=result.deliveries?.length===result.assets.length&&result.deliveries.length>0&&
              result.deliveries.every(item=>Boolean(item.assetId&&item.downloadUrl&&item.import?.storagePath&&item.import?.byteSize>0));
            if(!hasVerifiedAsset||!hasDownload){
              result.status="failed";
              result.quality={passed:false,checks:[...(result.quality?.checks||[]),
                {name:"downloadable_deliverable_gate",passed:false,detail:"The studio did not return a verified saved asset and a usable download/import reference for every required deliverable."}]};
              result.error={code:"DOWNLOADABLE_DELIVERABLE_MISSING",message:"NYX will not mark this studio task complete until the actual file is saved, verified and downloadable.",retryable:false};
            }else{
              result.quality={...result.quality,checks:[...(result.quality?.checks||[]),
                {name:"downloadable_deliverable_gate",passed:true,detail:"Every required output has an owner-verified saved asset, storage path, byte size and download/import reference."}]};
            }
          }
          finalResult=result;
          if(result.status==="completed") break;
          const retryable=Boolean(result.error?.retryable)&&attempt<maxAttempts&&
            (!op.retry.retryableErrors.length||op.retry.retryableErrors.includes(result.error?.code||""));
          if(!retryable) break;
          await hooks.emit({runId:plan.runId,operationId:op.id,type:"operation_retrying",timestamp:now(),payload:{attempt,nextAttempt:attempt+1,code:result.error?.code}});
        }catch(error){
          const classified=adapter.classifyFailure(error);
          const retryable=classified.retryable&&attempt<maxAttempts&&
            (!op.retry.retryableErrors.length||op.retry.retryableErrors.includes(classified.code));
          finalResult=failedResult(op,classified.code,error instanceof Error?error.message:"Unknown studio failure.",classified.retryable);
          if(!retryable) break;
          await hooks.emit({runId:plan.runId,operationId:op.id,type:"operation_retrying",timestamp:now(),payload:{attempt,nextAttempt:attempt+1,code:classified.code}});
        }finally{
          if(timeout) clearTimeout(timeout);
          context.signal.removeEventListener("abort",abort);
        }
      }
      const result=finalResult||failedResult(op,"NO_OPERATION_RESULT","The studio returned no result.");
      await hooks.persistResult(result);
      await hooks.emit({runId:plan.runId,operationId:op.id,type:result.status==="completed"?"operation_completed":"operation_failed",timestamp:now(),payload:{status:result.status,assetCount:result.assets.length,qualityPassed:result.quality.passed,errorCode:result.error?.code}});
      return result;
    }));

    for(const result of waveResults){
      results.push(result);
      if(result.status==="completed"&&result.quality.passed) completed.set(result.operationId,result);
      else if(result.status==="waiting_approval") waitingApproval.add(result.operationId);
      else failed.add(result.operationId);
    }
    if(waitingApproval.size) break;
  }

  if(context.signal.aborted){
    return {status:"cancelled",operations:results,blockedOperationIds:[...blocked],failedOperationIds:[...failed],waitingApprovalOperationIds:[...waitingApproval]};
  }
  for(const op of plan.operations){
    if(!completed.has(op.id)&&!failed.has(op.id)&&!waitingApproval.has(op.id)&&!blocked.has(op.id)){
      const prior=results.find(result=>result.operationId===op.id);
      if(!prior) blocked.add(op.id);
    }
  }
  const allDone=results.length===plan.operations.length&&results.every(r=>r.status==="completed"&&r.quality.passed);
  const someDone=results.some(r=>r.status==="completed"&&r.quality.passed);
  return {
    status:waitingApproval.size?"waiting_approval":allDone?"completed":someDone?"partially_completed":blocked.size?"blocked":"failed",
    operations:results,blockedOperationIds:[...blocked],failedOperationIds:[...failed],waitingApprovalOperationIds:[...waitingApproval]
  };
}
