import type { StudioId } from "./contracts.ts";
import { getStudioWorkflow, type StudioWorkflowStage } from "./studio-workflows.ts";

export interface WorkflowConditions {
  researchNeeded: boolean;
  existingMaterialRequested: boolean;
  editingExisting: boolean;
  externalDeliveryRequested: boolean;
  publishingRequested: boolean;
  evidenceResearchRequested: boolean;
}

export interface StageResult {
  status: "completed" | "failed" | "skipped";
  outputs: Record<string, unknown>;
  quality: { passed: boolean; checks: Array<{ name: string; passed: boolean; detail: string }> };
  error?: { code: string; message: string; retryable: boolean };
}

export interface WorkflowHooks {
  executeStage(stage: StudioWorkflowStage, inputs: Record<string, unknown>, signal: AbortSignal): Promise<StageResult>;
  persistStage(stage: StudioWorkflowStage, result: StageResult): Promise<void>;
  emit(event: { type: "stage_started" | "stage_retrying" | "stage_completed" | "stage_failed" | "stage_skipped"; stageId: string; payload: Record<string, unknown> }): Promise<void>;
}

export interface StudioWorkflowResult {
  studioId: StudioId;
  status: "completed" | "partially_completed" | "blocked" | "failed";
  stages: Array<{ stageId: string; result: StageResult }>;
  outputs: Record<string, unknown>;
  missingRequiredOutputs: string[];
}

function enabled(stage: StudioWorkflowStage, conditions: WorkflowConditions): boolean {
  switch (stage.conditional) {
    case "if_research_needed": return conditions.researchNeeded;
    case "if_existing_material": return conditions.existingMaterialRequested;
    case "if_editing": return conditions.editingExisting;
    case "if_external_delivery": return conditions.externalDeliveryRequested;
    case "if_publish_requested": return conditions.publishingRequested;
    case "if_evidence_research": return conditions.evidenceResearchRequested;
    default: return true;
  }
}

/** Runs the studio's own specialist workflow; collaborators are not required for internal stages. */
export async function executeStudioWorkflow(
  studioId: StudioId,
  conditions: WorkflowConditions,
  initialInputs: Record<string, unknown>,
  signal: AbortSignal,
  hooks: WorkflowHooks
): Promise<StudioWorkflowResult> {
  const workflow = getStudioWorkflow(studioId);
  const stagesToRun=[...workflow.stages];
  // Shared research is injected into the active studio workflow only when its task needs it.
  // It is infrastructure, not an extra studio assignment or a thirteenth destination.
  if(conditions.researchNeeded&&!stagesToRun.some(stage=>stage.kind==="research")){
    const first=stagesToRun.find(stage=>stage.kind==="understand");
    stagesToRun.splice(first?stagesToRun.indexOf(first)+1:0,0,{
      id:"shared_research",name:"Shared research and discovery",kind:"research",
      purpose:"Use NYX-wide research and discovery to gather the facts, references, examples, technical information or source evidence this studio needs for its specific task.",
      required:true,dependsOn:first?[first.id]:[],outputs:["research_evidence"],
      qualityGate:["source_inspection","evidence_relevance","uncertainty_disclosed"],maxAttempts:2,timeoutMs:300000
    });
  }
  const pending = new Map(stagesToRun.map(stage => [stage.id, stage]));
  const completed = new Set<string>();
  const skipped = new Set<string>();
  const outputs: Record<string, unknown> = { ...initialInputs };
  const stages: Array<{stageId:string;result:StageResult}> = [];
  const failed = new Set<string>();

  while (pending.size) {
    if (signal.aborted) break;
    const ready = [...pending.values()].filter(stage =>
      stage.dependsOn.every(dep => completed.has(dep) || skipped.has(dep) || failed.has(dep))
    );
    if (!ready.length) throw new Error("Studio workflow contains an unresolved dependency cycle: "+studioId);

    const runnable = ready.filter(stage => enabled(stage, conditions) &&
      !stage.dependsOn.some(dep => failed.has(dep)));
    const notNeeded = ready.filter(stage => !enabled(stage, conditions));
    for (const stage of notNeeded) {
      const result: StageResult = { status:"skipped", outputs:{}, quality:{passed:true,checks:[{name:"condition",passed:true,detail:"This stage was not required for the creator's request."}]} };
      await hooks.persistStage(stage,result);
      await hooks.emit({type:"stage_skipped",stageId:stage.id,payload:{reason:"condition_not_required"}});
      stages.push({stageId:stage.id,result}); skipped.add(stage.id); pending.delete(stage.id);
    }

    const wave = await Promise.all(runnable.map(async stage => {
      await hooks.emit({type:"stage_started",stageId:stage.id,payload:{kind:stage.kind}});
      let finalResult:StageResult|undefined;
      const attempts=Math.max(1,Math.min(3,stage.maxAttempts||1));
      for(let attempt=1;attempt<=attempts;attempt++){
        const controller=new AbortController();
        const abort=()=>controller.abort(signal.reason);
        signal.addEventListener("abort",abort,{once:true});
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const abortError=new Promise<never>((_,reject)=>controller.signal.addEventListener("abort",()=>reject(controller.signal.reason||new Error("Studio workflow stage cancelled.")),{once:true}));
        const timeoutError=new Promise<never>((_,reject)=>{
          timeout=setTimeout(()=>{const error=new Error("Studio workflow stage timed out.");controller.abort(error);reject(error);},stage.timeoutMs);
        });
        try{
          const result=await Promise.race([hooks.executeStage(stage,outputs,controller.signal),timeoutError,abortError]);
          if(result.status==="completed"&&!result.quality.passed){
            result.status="failed";
            result.error={code:"STAGE_QUALITY_GATE_FAILED",message:"This workflow stage did not pass its quality gate.",retryable:false};
          }
          finalResult=result;
          if(!(result.status==="failed"&&result.error?.retryable&&attempt<attempts)) break;
          await hooks.emit({type:"stage_retrying",stageId:stage.id,payload:{attempt,nextAttempt:attempt+1,errorCode:result.error?.code}});
        }catch(error){
          finalResult={status:"failed",outputs:{},quality:{passed:false,checks:[]},error:{code:"STAGE_EXECUTION_FAILED",message:error instanceof Error?error.message:"Unknown workflow stage failure.",retryable:false}};
          break;
        }finally{
          if(timeout) clearTimeout(timeout);
          signal.removeEventListener("abort",abort);
        }
      }
      const result=finalResult||{status:"failed" as const,outputs:{},quality:{passed:false,checks:[]},error:{code:"NO_STAGE_RESULT",message:"The stage returned no result.",retryable:false}};
      await hooks.persistStage(stage,result);
      await hooks.emit({type:result.status==="completed"?"stage_completed":"stage_failed",stageId:stage.id,payload:{status:result.status,qualityPassed:result.quality.passed,errorCode:result.error?.code}});
      return {stage,result};
    }));

    for(const item of wave){
      stages.push({stageId:item.stage.id,result:item.result});
      pending.delete(item.stage.id);
      if(item.result.status==="completed" && item.result.quality.passed){
        completed.add(item.stage.id);
        Object.assign(outputs,item.result.outputs);
      } else failed.add(item.stage.id);
    }
    for(const stage of ready.filter(stage=>!runnable.includes(stage)&&!notNeeded.includes(stage))){
      const result:StageResult={status:"failed",outputs:{},quality:{passed:false,checks:[]},error:{code:"UPSTREAM_STAGE_FAILED",message:"A required earlier stage failed; this stage was not run.",retryable:false}};
      stages.push({stageId:stage.id,result});failed.add(stage.id);pending.delete(stage.id);
      await hooks.persistStage(stage,result);
      await hooks.emit({type:"stage_failed",stageId:stage.id,payload:{errorCode:"UPSTREAM_STAGE_FAILED"}});
    }
  }

  const requiredStages = stagesToRun.filter(stage=>stage.required && enabled(stage,conditions));
  const requiredFailed = requiredStages.some(stage=>failed.has(stage.id));
  const completedAny = stages.some(item=>item.result.status==="completed");
  const missingRequiredOutputs = workflow.finalDeliverableRequirements.filter(key=>!(key in outputs));
  return {
    studioId,
    status:requiredFailed ? (completedAny?"partially_completed":"failed") : missingRequiredOutputs.length ? (completedAny?"partially_completed":"blocked") : "completed",
    stages, outputs, missingRequiredOutputs
  };
}
