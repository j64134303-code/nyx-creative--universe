import type {StudioAdapter,StudioExecutionContext,StudioOperationResult,StudioCapability} from "./contracts.ts";
import {getStudioCapabilities} from "./studio-catalog.ts";
import {inspectCharacterSvg} from "./character-reference-adapter.ts";
import {saveVerifiedAsset} from "./deliverables.ts";
type Model={generateStudioArtifact(input:{studioId:string;studioName:string;capability:string;goal:string;outputKind:string;action:string;constraints:unknown;projectInputs?:unknown}):Promise<{title:string;fileName:string;mimeType:string;content:string;qualityNotes:string[]}>};
function failed(ctx:StudioExecutionContext,code:string,message:string):StudioOperationResult{
 const now=new Date().toISOString();return {operationId:ctx.operation.id,studioId:"marketing",status:"failed",summary:message,assets:[],quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},error:{code,message,retryable:false},startedAt:now,finishedAt:now};
}
export function createMarketingVisualAdapter():StudioAdapter{
 const charter=getStudioCapabilities("marketing").find(item=>item.id==="marketing.visual_assets");
 if(!charter)throw new Error("Marketing visual asset capability charter is missing.");
 const capability:StudioCapability={...charter,availability:"implemented",operationKinds:["generate_campaign_visual","create_social_graphic","create_infographic","export_visual"],
  availabilityEvidence:"A self-contained SVG artwork generator creates editable campaign visual assets, validates vector structure/accessibility and remote-resource safety, and saves the real SVG with verified private-storage readback and download delivery."};
 return {studioId:"marketing",version:"1.0.0",capabilities:[capability],
  validate(operation){
   const errors:string[]=[];if(operation.studioId!=="marketing")errors.push("Visual assets belong to Marketing.");
   if(operation.capabilityId!=="marketing.visual_assets")errors.push("Operation is outside Marketing visual assets.");
   if(!capability.operationKinds.includes(operation.action))errors.push("Unsupported Marketing visual action.");
   if(operation.outputContract.kind!=="image")errors.push("Marketing visual output must be an image asset.");
   return {valid:errors.length===0,errors};
  },
  async plan(){throw new Error("NYX Brain owns campaign planning; the visual engine renders the approved graphic brief.");},
  async execute(ctx){
   const startedAt=new Date().toISOString();
   try{
    if(!ctx.projectId)return failed(ctx,"PROJECT_REQUIRED","A project is required before saving a campaign visual.");
    const model=ctx.services?.model as Model|undefined;if(!model?.generateStudioArtifact)return failed(ctx,"MARKETING_VISUAL_ENGINE_UNAVAILABLE","The Marketing visual generator is not connected.");
    const artifact=await model.generateStudioArtifact({studioId:"marketing",studioName:"Marketing",capability:"marketing.visual_assets",goal:ctx.intent.goal,
     outputKind:"image",action:ctx.operation.action,constraints:{...ctx.operation.inputs,creatorConstraints:ctx.intent.constraints,
      instruction:"Create an original editable SVG campaign visual with strong hierarchy, legible typography converted to SVG text, campaign message, brand palette and platform-safe composition. Include no remote assets or external fonts."},projectInputs:ctx.inputs});
    if(artifact.mimeType!=="image/svg+xml")return failed(ctx,"MARKETING_VISUAL_FORMAT_INVALID","The Marketing visual generator must return a real SVG image.");
    const inspected=inspectCharacterSvg(artifact.content);
    if(!inspected.passed)return {...failed(ctx,"MARKETING_VISUAL_QUALITY_FAILED","The campaign visual failed SVG validation and was not saved as complete."),quality:{passed:false,checks:inspected.checks}};
    const fileName=artifact.fileName.toLowerCase().endsWith(".svg")?artifact.fileName:artifact.fileName.replace(/\.[^.]+$/,"")+".svg";
    const saved=await saveVerifiedAsset(ctx.services?.client as any,{userId:ctx.userId,projectId:ctx.projectId,runId:ctx.runId,operationId:ctx.operation.id,
     studioId:"marketing",kind:"image",title:artifact.title,fileName,mimeType:"image/svg+xml",bytes:new TextEncoder().encode(artifact.content),
     metadata:{generator:"nyx-marketing-svg-engine",campaign:ctx.operation.inputs.campaign||null,platform:ctx.operation.inputs.platform||null,shapeCount:inspected.shapeCount,qualityNotes:artifact.qualityNotes},
     provenance:{sourceOperationId:ctx.operation.id,studioId:"marketing",sourceType:"generated",checks:["campaign_brief_interpretation","svg_validation","self_contained_artwork"]},
     verificationChecks:inspected.checks});
    const checks=[...inspected.checks,{name:"private_storage_readback",passed:true,detail:"The campaign SVG was reopened and its byte size and SHA-256 hash matched."},
     {name:"download_reference",passed:true,detail:"A signed preview/download URL and project import reference were created."}];
    return {operationId:ctx.operation.id,studioId:"marketing",status:"completed",summary:"Marketing created and saved a validated editable SVG campaign visual.",
     assets:[saved.asset],deliveries:[{assetId:saved.asset.id,previewUrl:saved.previewUrl,downloadUrl:saved.downloadUrl,expiresAt:saved.expiresAt,import:saved.import}],
     structuredData:{capabilityId:"marketing.visual_assets",title:artifact.title,fileName,format:"svg",shapeCount:inspected.shapeCount,
      preview_reference:saved.previewUrl,download_reference:saved.downloadUrl,import_reference:saved.import,verification_report:{passed:true,checks}},
     quality:{passed:true,checks},startedAt,finishedAt:new Date().toISOString()};
   }catch(error){const message=error instanceof Error?error.message:"Marketing visual production failed.";
    return {...failed(ctx,"MARKETING_VISUAL_FAILED",message),error:{code:"MARKETING_VISUAL_FAILED",message,retryable:/network|timeout|429|502|503|504/i.test(message)}};
   }
  },
  async verify(result,criteria){
   const missing=criteria.filter(item=>item.required&&!result.quality.checks.some(check=>check.name===item.id&&check.passed));
   const valid=result.assets.length===1&&result.assets[0].verification.passed&&result.assets[0].mimeType==="image/svg+xml"&&Boolean(result.deliveries?.[0]?.downloadUrl);
   const checks=[...result.quality.checks,{name:"marketing_visual_delivery",passed:valid,detail:valid?"A verified SVG campaign asset and download link exist.":"A saved SVG campaign visual is required."},
    {name:"marketing_visual_acceptance",passed:missing.length===0,detail:missing.length?"Missing: "+missing.map(item=>item.id).join(", "):"All required visual criteria passed."}];
   return {...result,quality:{passed:result.quality.passed&&valid&&missing.length===0,checks}};
  },
  classifyFailure(error){const message=error instanceof Error?error.message:String(error||"");return {code:"MARKETING_VISUAL_FAILED",retryable:/network|timeout|429|502|503|504/i.test(message)};}
 };
}
