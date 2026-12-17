import type {StudioAdapter,StudioId,StudioOperationResult,PlannedOperation,IntentFrame,AcceptanceCriterion,StudioExecutionContext} from "./contracts.ts";

/**
 * One studio can own multiple specialist engines without registering competing
 * adapters. Validation and execution are dispatched by capability ID.
 */
export function combineStudioAdapters(...parts:StudioAdapter[]):StudioAdapter{
 if(parts.length<2)throw new Error("A composite studio adapter requires at least two specialist engines.");
 const studioId=parts[0].studioId;
 if(parts.some(part=>part.studioId!==studioId))throw new Error("Composite adapters must belong to the same studio.");
 const capabilities=parts.flatMap(part=>part.capabilities);
 const byCapability=new Map<string,StudioAdapter>();
 for(const part of parts)for(const capability of part.capabilities){
  if(byCapability.has(capability.id))throw new Error("Duplicate composite capability: "+capability.id);
  byCapability.set(capability.id,part);
 }
 const select=(id:string)=>byCapability.get(id);
 return {
  studioId:studioId as StudioId,
  version:"composite/"+parts.map(part=>part.version).join("+"),
  capabilities,
  validate(operation:PlannedOperation){
   const adapter=select(operation.capabilityId);
   return adapter?adapter.validate(operation):{valid:false,errors:["No specialist engine is connected for capability "+operation.capabilityId+"."]};
  },
  async plan(intent:IntentFrame,requestedCapabilityIds:string[]){
   const selected=[...new Set(requestedCapabilityIds)].map(select).filter((value):value is StudioAdapter=>Boolean(value));
   const unique=[...new Set(selected)];
   const plans=await Promise.all(unique.map(adapter=>adapter.plan(intent,requestedCapabilityIds.filter(id=>adapter.capabilities.some(cap=>cap.id===id)))));
   return plans.flat();
  },
  async execute(context:StudioExecutionContext){
   const adapter=select(context.operation.capabilityId);
   if(!adapter)throw new Error("No specialist engine is connected for capability "+context.operation.capabilityId+".");
   const result=await adapter.execute(context);
   return {...result,structuredData:{...(result.structuredData||{}),capabilityId:context.operation.capabilityId,adapterVersion:adapter.version}};
  },
  async verify(result:StudioOperationResult,criteria:AcceptanceCriterion[]){
   const capabilityId=typeof result.structuredData?.capabilityId==="string"?String(result.structuredData.capabilityId):"";
   const adapter=select(capabilityId);
   if(adapter)return adapter.verify(result,criteria);
   const required=criteria.filter(item=>item.required);
   const checks=[...result.quality.checks];
   const missing=required.filter(item=>!checks.some(check=>check.name===item.id&&check.passed));
   if(result.assets.some(asset=>!asset.verification.passed))checks.push({name:"composite_asset_verification",passed:false,detail:"At least one asset failed its own verification."});
   if(missing.length)checks.push({name:"composite_acceptance_criteria",passed:false,detail:"Missing required criteria: "+missing.map(item=>item.id).join(", ")});
   return {...result,quality:{passed:result.quality.passed&&missing.length===0&&result.assets.every(asset=>asset.verification.passed),checks}};
  },
  classifyFailure(error:unknown){
   const classifications=parts.map(part=>part.classifyFailure(error));
   const retryable=classifications.find(item=>item.retryable);
   return retryable||classifications[0]||{code:"STUDIO_EXECUTION_FAILED",retryable:false};
  }
 };
}
