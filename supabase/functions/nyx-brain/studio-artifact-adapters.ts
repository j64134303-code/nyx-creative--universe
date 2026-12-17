import type { StudioAdapter, StudioExecutionContext, StudioOperationResult, StudioCapability, StudioId } from "./contracts.ts";
import { getStudioCapabilities } from "./studio-catalog.ts";
import { saveVerifiedAsset } from "./deliverables.ts";
import { researchForStudio, type ResearchDiscoveryService, type ResearchDomain } from "./research-discovery.ts";

type ArtifactModel = {
  generateStudioArtifact(input:{
    studioId:string;studioName:string;capability:string;goal:string;outputKind:string;
    action:string;constraints:unknown;researchEvidence?:unknown;projectInputs?:unknown
  }):Promise<{title:string;fileName:string;mimeType:string;content:string;qualityNotes:string[]}>;
};
type StudioArtifactConfig = {
  studioId:StudioId;studioName:string;capabilityId:string;
  actions:string[];outputKinds:string[];
  artifactType:"markdown"|"playable_html"|"animated_html";
};

const CONFIGS:StudioArtifactConfig[]=[
 {studioId:"books",studioName:"Books & Writing",capabilityId:"books.manuscript",actions:["outline","draft","revise","format"],outputKinds:["document","manuscript"],artifactType:"markdown"},
 {studioId:"voice",studioName:"Storytelling & Voice",capabilityId:"voice.narrative",actions:["story_structure","dialogue","voice_direction","narration_script"],outputKinds:["document"],artifactType:"markdown"},
 {studioId:"games",studioName:"Game Creation",capabilityId:"games.build_playable",actions:["game_design","build_scene","implement_mechanics","playtest","package_game"],outputKinds:["game"],artifactType:"playable_html"},
 {studioId:"marketing",studioName:"Marketing",capabilityId:"marketing.campaign",actions:["audience_research","positioning","campaign_plan","ad_copy","content_calendar","campaign_export"],outputKinds:["campaign","document"],artifactType:"markdown"},
 {studioId:"characters",studioName:"Character Studio",capabilityId:"characters.design",actions:["character_bible","canon_version"],outputKinds:["document"],artifactType:"markdown"},
 {studioId:"animation",studioName:"Animation",capabilityId:"animation.create",actions:["storyboard_motion","keyframe","rig","create_3d_model","rig_3d","animate_3d","export_3d_scene","animate_scene","render_animation","export_animation"],outputKinds:["animation","video"],artifactType:"animated_html"},
 {studioId:"comedy",studioName:"Comedy & Entertainment",capabilityId:"comedy.write_perform",actions:["premise","joke_writing","sketch","standup","punch_up","performance_direction"],outputKinds:["document"],artifactType:"markdown"}
];

function failed(context:StudioExecutionContext,code:string,message:string):StudioOperationResult{
 const now=new Date().toISOString();
 return {operationId:context.operation.id,studioId:context.operation.studioId,status:"failed",summary:message,assets:[],
  quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},
  error:{code,message,retryable:false},startedAt:now,finishedAt:now};
}
function validHtml(content:string):boolean{
 return /<!doctype html|<html[\s>]/i.test(content)&&/<body[\s>]/i.test(content)&&/<\/html>/i.test(content)&&
  !/<script[^>]+src\s*=|<iframe|<object|<embed/i.test(content)&&
  !/https?:\/\//i.test(content);
}
export function validateArtifact(config:StudioArtifactConfig,artifact:{mimeType:string;content:string},kind:string):{passed:boolean;checks:Array<{name:string;passed:boolean;detail:string}>}{
 const html=config.artifactType!=="markdown";
 const htmlOk=html?validHtml(artifact.content):artifact.mimeType==="text/markdown"||artifact.mimeType==="text/plain";
 const sizeOk=new TextEncoder().encode(artifact.content).byteLength>=120;
 const shapeOk=html
  ?config.artifactType==="playable_html"?/<script[\s>]/i.test(artifact.content)&&/(canvas|keydown|pointer|click|touch)/i.test(artifact.content):((/<svg[\s>]/i.test(artifact.content)&&/(animation|keyframes|requestAnimationFrame|animate)/i.test(artifact.content))||(/<canvas[\s>]/i.test(artifact.content)&&/(webgl|shader|vertexAttrib|drawArrays|drawElements)/i.test(artifact.content)&&/(\\.obj|wavefront|exportmodel|downloadmodel)/i.test(artifact.content)))
  :/^#\s+\S/m.test(artifact.content)&&artifact.content.split(/\s+/).length>=40;
 const expectedMime=html?artifact.mimeType==="text/html":htmlOk;
 const checks=[
  {name:"artifact_not_empty",passed:sizeOk,detail:"The generated file contains substantive content."},
  {name:"format_valid",passed:expectedMime&&htmlOk,detail:html?"The output is a self-contained HTML document without external dependencies or embedded remote resources.":"The output is a Markdown or plain-text document."},
  {name:"studio_specific_structure",passed:shapeOk,detail:html?"The output contains the minimum runnable game or animated scene structure.":"The output contains a complete structured written deliverable."},
  {name:"requested_output_kind",passed:config.outputKinds.includes(kind),detail:"The file is being saved under the requested studio output contract."}
 ];
 return {passed:checks.every(item=>item.passed),checks};
}

export function createStudioArtifactAdapters():StudioAdapter[]{
 return CONFIGS.map(config=>{
  const charter=getStudioCapabilities(config.studioId).find(item=>item.id===config.capabilityId);
  if(!charter)throw new Error("Missing studio capability charter: "+config.capabilityId);
  const capability:StudioCapability={...charter,availability:"implemented",
   operationKinds:config.actions.filter(action=>charter.operationKinds.includes(action)),
   outputKinds:config.outputKinds.filter(kind=>charter.outputKinds.includes(kind)),
   availabilityEvidence:"A specialist artifact engine generates a complete studio-specific file, validates its structure, saves actual bytes to private project storage, reads the file back and returns a verified download/import reference. Advanced media engines outside this output format remain separate capability gaps."};
  return {
   studioId:config.studioId,version:"1.0.0",capabilities:[capability],
   validate(operation){
    const errors:string[]=[];
    if(operation.studioId!==config.studioId)errors.push("Operation is assigned to the wrong studio.");
    if(operation.capabilityId!==config.capabilityId)errors.push("Operation is outside this studio artifact engine.");
    if(!capability.operationKinds.includes(operation.action))errors.push("This artifact engine does not support the requested studio action.");
    if(!capability.outputKinds.includes(operation.outputContract.kind))errors.push("This artifact engine cannot produce the requested output kind.");
    if(!operation.inputs||typeof operation.inputs!=="object")errors.push("Creator task inputs are missing.");
    return {valid:errors.length===0,errors};
   },
   async plan(){throw new Error("NYX Brain owns semantic planning; specialist artifact engines execute validated studio work orders.");},
   async execute(context){
    const startedAt=new Date().toISOString();
    try{
     if(!context.projectId)return failed(context,"PROJECT_REQUIRED","A project workspace is required to save a studio deliverable.");
     const model=context.services?.model as ArtifactModel|undefined;
     if(!model||typeof model.generateStudioArtifact!=="function")return failed(context,"STUDIO_MODEL_UNAVAILABLE","The NYX specialist artifact generator is not connected.");
     let evidence:unknown;
     if(context.operation.inputs.researchNeeded===true){
      const research=context.services?.research as ResearchDiscoveryService|undefined;
      const domains:ResearchDomain[]=["facts","science","history","culture","market","technical","creative_reference","visual_reference","places","attractions","existing_video","existing_image","existing_audio","datasets","licensing","platform_trends","other"];
      const requested=context.operation.inputs.researchDomain;
      const domain=typeof requested==="string"&&domains.includes(requested as ResearchDomain)?requested as ResearchDomain:"creative_reference";
      const result=await researchForStudio(research,{task:context.intent.goal,domain,studioId:config.studioId,
       purpose:"Gather evidence and specialist references that directly improve this "+config.studioName+" deliverable.",
       constraints:context.operation.inputs,requireIndependentSources:3,
       freshness:context.operation.inputs.freshness==="current"?"current":context.operation.inputs.freshness==="recent"?"recent":"any",
       depth:context.operation.inputs.researchDepth==="exhaustive"?"exhaustive":context.operation.inputs.researchDepth==="deep"?"deep":"standard"});
      if(result.status==="unavailable"||!result.evidence)return failed(context,"SPECIALIST_RESEARCH_FAILED",result.message||"The studio's required research could not be completed.");
      evidence=result.evidence;
      if(result.evidence.gaps.length)return failed(context,"SPECIALIST_RESEARCH_INCOMPLETE",result.evidence.gaps.join(" "));
     }
     const artifact=await model.generateStudioArtifact({
      studioId:config.studioId,studioName:config.studioName,capability:config.capabilityId,
      goal:context.intent.goal,outputKind:context.operation.outputContract.kind,
      action:context.operation.action,constraints:{...context.operation.inputs,creatorConstraints:context.intent.constraints,acceptanceCriteria:context.intent.acceptanceCriteria},
      researchEvidence:evidence,projectInputs:context.inputs
     });
     const checked=validateArtifact(config,artifact,context.operation.outputContract.kind);
     if(!checked.passed)return {...failed(context,"ARTIFACT_QUALITY_FAILED","The generated file failed its studio-specific structure or format checks; NYX did not save it as complete."),quality:{passed:false,checks:checked.checks}};
     const bytes=new TextEncoder().encode(artifact.content);
     const saved=await saveVerifiedAsset(context.services?.client,{
      userId:context.userId,projectId:context.projectId,runId:context.runId,
      operationId:context.operation.id,studioId:config.studioId,
      kind:context.operation.outputContract.kind,title:artifact.title,
      fileName:artifact.fileName,mimeType:artifact.mimeType,bytes,
      metadata:{generator:"nyx-specialist-artifact-engine",studioId:config.studioId,capabilityId:config.capabilityId,action:context.operation.action,qualityNotes:artifact.qualityNotes,artifactType:config.artifactType},
      provenance:{sourceOperationId:context.operation.id,studioId:config.studioId,sourceType:"generated",checks:["model_output","studio_structure","mime_validation"]},
      verificationChecks:checked.checks
     });
     const delivery={assetId:saved.asset.id,previewUrl:saved.previewUrl,downloadUrl:saved.downloadUrl,expiresAt:saved.expiresAt,import:saved.import};
     const qualityChecks=[...checked.checks,{name:"private_storage_readback",passed:true,detail:"The actual file was saved, reopened and hash-verified in private project storage."},
      {name:"download_reference",passed:true,detail:"A signed download URL and import metadata were created."}];
     return {operationId:context.operation.id,studioId:config.studioId,status:"completed",
      summary:config.studioName+" generated, saved and verified a downloadable "+context.operation.outputContract.kind+" deliverable.",
      assets:[saved.asset],deliveries:[delivery],structuredData:{title:artifact.title,fileName:artifact.fileName,mimeType:artifact.mimeType,
       qualityNotes:artifact.qualityNotes,preview_reference:saved.previewUrl,download_reference:saved.downloadUrl,
       import_reference:saved.import,verification_report:{passed:true,checks:qualityChecks}},
      quality:{passed:true,checks:qualityChecks},startedAt,finishedAt:new Date().toISOString()};
    }catch(error){
     const message=error instanceof Error?error.message:"Studio artifact generation failed.";
     const retryable=/network|fetch|timeout|429|502|503|504|temporar/i.test(message);
     return {...failed(context,"STUDIO_ARTIFACT_FAILED",message),error:{code:"STUDIO_ARTIFACT_FAILED",message,retryable}};
    }
   },
   async verify(result){
    const valid=result.assets.length>0&&result.assets.every(asset=>asset.verification.passed)&&
      result.deliveries?.length===result.assets.length&&result.deliveries.every(item=>Boolean(item.downloadUrl&&item.import.storagePath));
    const checks=[...result.quality.checks,{name:"studio_asset_delivery",passed:Boolean(valid),detail:valid?"The studio returned verified saved files and downloadable references.":"A verified saved file and download reference are required."}];
    return {...result,quality:{passed:result.quality.passed&&Boolean(valid),checks}};
   },
   classifyFailure(error){
    const message=error instanceof Error?error.message:String(error||"");
    const retryable=/network|fetch|timeout|429|502|503|504|temporar/i.test(message);
    return {code:"STUDIO_ARTIFACT_FAILED",retryable,recoveryHint:retryable?"Retry the same idempotent studio artifact operation after a short backoff.":undefined};
   }
  } satisfies StudioAdapter;
 });
}
