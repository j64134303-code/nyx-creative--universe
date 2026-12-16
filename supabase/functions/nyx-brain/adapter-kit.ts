import type {
  AcceptanceCriterion, IntentFrame, PlannedOperation, StudioAdapter,
  StudioCapability, StudioExecutionContext, StudioId, StudioOperationResult
} from "./contracts.ts";

export type StudioToolHandler = (context:StudioExecutionContext)=>Promise<StudioOperationResult>;

export interface StudioAdapterKitConfig {
  studioId:StudioId;
  version:string;
  capabilities:StudioCapability[];
  tools:Record<string,StudioToolHandler>;
  planOperations?:(intent:IntentFrame,requestedCapabilityIds:string[])=>Promise<PlannedOperation[]>;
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
  const passed=Boolean(result.quality?.passed)&&failedAssets.length===0&&missingRequired.length===0;
  return {...result,quality:{passed,checks}};
}

/**
 * Standard adapter factory. Studio modules supply real specialist tools;
 * the kit enforces one shared validation, execution and verification contract.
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
      if(typeof config.tools[operation.action]!=="function") errors.push("No real engine tool is connected for action "+operation.action+".");
      if(!operation.inputs||typeof operation.inputs!=="object") errors.push("Operation inputs are missing.");
      return {valid:errors.length===0,errors};
    },
    async plan(intent,requestedCapabilityIds){
      if(config.planOperations) return config.planOperations(intent,requestedCapabilityIds);
      throw new Error("This studio adapter requires the central Brain planner to provide its concrete operations.");
    },
    async execute(context){
      const capability=capabilityMap.get(context.operation.capabilityId);
      if(!capability||capability.availability!=="implemented") throw Object.assign(new Error("Studio capability is not executable."),{code:"CAPABILITY_NOT_EXECUTABLE"});
      if(!capability.operationKinds.includes(context.operation.action)) throw Object.assign(new Error("Studio action is not supported."),{code:"UNSUPPORTED_STUDIO_ACTION"});
      const tool=config.tools[context.operation.action];
      if(!tool) throw Object.assign(new Error("The studio engine for this operation is not connected."),{code:"STUDIO_TOOL_UNAVAILABLE"});
      return tool(context);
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
