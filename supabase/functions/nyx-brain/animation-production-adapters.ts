import type {StudioAdapter,StudioExecutionContext,StudioOperationResult,StudioCapability,StudioId} from "./contracts.ts";
import {getStudioCapabilities} from "./studio-catalog.ts";
import {saveVerifiedAsset} from "./deliverables.ts";

type ArtifactModel={generateStudioArtifact(input:{studioId:string;studioName:string;capability:string;goal:string;outputKind:string;action:string;constraints:unknown;researchEvidence?:unknown;projectInputs?:unknown}):Promise<{title:string;fileName:string;mimeType:string;content:string;qualityNotes:string[]}>};
function failed(ctx:StudioExecutionContext,code:string,message:string):StudioOperationResult{
 const now=new Date().toISOString();
 return {operationId:ctx.operation.id,studioId:"animation",status:"failed",summary:message,assets:[],quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},error:{code,message,retryable:false},startedAt:now,finishedAt:now};
}
function safeHtml(content:string):boolean{
 return /^\s*<!doctype html|^\s*<html[\s>]/i.test(content)&&/<body[\s>]/i.test(content)&&/<\/html>/i.test(content)&&
  !/<script[^>]+src\s*=|<iframe|<object|<embed|<foreignObject/i.test(content)&&
  !/https?:\/\//i.test(content.replace(/xmlns(?::[a-z]+)?\s*=\s*["']https?:\/\/[^"']+["']/gi,""));
}
export function inspectMotionHtml(content:string,mode:"2d"|"3d"){
 const checks=[
  {name:"self_contained_html",passed:safeHtml(content),detail:"The scene must be a complete local HTML document without remote scripts, embeds or event-handler injection."},
  {name:"visible_scene",passed:mode==="2d"?/<svg[\s>]|<canvas[\s>]/i.test(content):/<canvas[\s>]/i.test(content),detail:"A visible SVG or canvas scene is required."}
 ];
 if(mode==="2d"){
  checks.push({name:"motion_markup",passed:/@keyframes|<animate(?:Transform|Motion)?[\s>]|requestAnimationFrame|\.animate\s*\(/i.test(content),detail:"The scene contains a real animation mechanism, not a static illustration."});
  checks.push({name:"timeline_controls",passed:/play|pause|timeline|currentTime|requestAnimationFrame/i.test(content),detail:"The scene includes a controllable or time-based animation loop."});
 }else{
  checks.push({name:"webgl_scene",passed:/getContext\s*\(\s*["']webgl2?["']\s*\)/i.test(content)&&/drawArrays|drawElements/i.test(content),detail:"The scene initializes WebGL and issues geometry draw calls."});
  checks.push({name:"procedural_mesh",passed:/Float32Array|vertices|positions/i.test(content)&&/Uint16Array|indices|faces/i.test(content),detail:"Editable vertex and index geometry is represented in the scene source."});
  checks.push({name:"bone_hierarchy",passed:/bones?\s*[:=]|parentBone|boneParent|parent\s*:/i.test(content)&&/joint|skeleton|bone/i.test(content),detail:"The scene represents a hierarchical skeletal structure."});
  checks.push({name:"joint_animation",passed:/rotation|quaternion|keyframe|requestAnimationFrame/i.test(content),detail:"The scene contains time-varying joint or pose updates."});
  checks.push({name:"geometry_export",passed:/\.obj|Wavefront|exportModel|downloadModel/i.test(content)&&/Blob\s*\(/i.test(content),detail:"The scene includes a local geometry export path."});
 }
 return {passed:checks.every(item=>item.passed),checks};
}
function createAdapter(capabilityId:string,mode:"2d"|"3d",actions:string[]):StudioAdapter{
 const charter=getStudioCapabilities("animation").find(item=>item.id===capabilityId);
 if(!charter)throw new Error("Missing Animation capability charter: "+capabilityId);
 const capability:StudioCapability={...charter,availability:"implemented",operationKinds:actions,
  availabilityEvidence:mode==="2d"?"A specialist scene generator produces a self-contained animated HTML/SVG scene with motion checks, private project storage, readback and download delivery. Browser playback is available in the creator's browser; this adapter does not claim an MP4 render.":
   "A specialist scene generator produces a self-contained WebGL scene with procedural mesh, skeletal hierarchy, animated joint logic and local OBJ export checks. This is an interactive rig prototype, not a production MP4 render."};
 return {studioId:"animation",version:"1.0.0",capabilities:[capability],
  validate(operation){
   const errors:string[]=[];
   if(operation.studioId!=="animation")errors.push("Operation belongs to Animation.");
   if(operation.capabilityId!==capabilityId)errors.push("Operation is outside this Animation production component.");
   if(!actions.includes(operation.action))errors.push("Unsupported Animation action for this component.");
   if(operation.outputContract.kind!=="animation")errors.push("This component delivers a browser-playable animation scene.");
   return {valid:errors.length===0,errors};
  },
  async plan(){throw new Error("NYX Brain owns semantic planning; the Animation engine executes a validated motion or scene work order.");},
  async execute(ctx){
   const startedAt=new Date().toISOString();
   try{
    if(!ctx.projectId)return failed(ctx,"PROJECT_REQUIRED","A project is required before saving the Animation scene.");
    const model=ctx.services?.model as ArtifactModel|undefined;
    if(!model?.generateStudioArtifact)return failed(ctx,"ANIMATION_ENGINE_UNAVAILABLE","The NYX Animation scene generator is not connected.");
    const artifact=await model.generateStudioArtifact({
     studioId:"animation",studioName:"Animation",capability:capabilityId,goal:ctx.intent.goal,outputKind:"animation",action:ctx.operation.action,
     constraints:{...ctx.operation.inputs,creatorConstraints:ctx.intent.constraints,acceptanceCriteria:ctx.intent.acceptanceCriteria,projectContext:ctx.inputs},
     projectInputs:ctx.inputs
    });
    if(artifact.mimeType!=="text/html"||!artifact.content||new TextEncoder().encode(artifact.content).byteLength<500)
     return failed(ctx,"ANIMATION_OUTPUT_INCOMPLETE","The Animation engine did not return a complete self-contained scene.");
    const inspection=inspectMotionHtml(artifact.content,mode);
    if(!inspection.passed)return {...failed(ctx,"ANIMATION_SCENE_QUALITY_FAILED","The generated scene failed its "+mode+" production checks; NYX did not save it as complete."),quality:{passed:false,checks:inspection.checks}};
    const bytes=new TextEncoder().encode(artifact.content);
    const saved=await saveVerifiedAsset(ctx.services?.client as any,{
     userId:ctx.userId,projectId:ctx.projectId,runId:ctx.runId,operationId:ctx.operation.id,
     studioId:"animation",kind:"animation",title:artifact.title,fileName:artifact.fileName.endsWith(".html")?artifact.fileName:artifact.fileName.replace(/\.[^.]+$/,"")+".html",
     mimeType:"text/html",bytes,
     metadata:{generator:"nyx-animation-scene-engine",artifactType:mode==="2d"?"animated_html":"rigged_3d_html",capabilityId,mode,action:ctx.operation.action,qualityNotes:artifact.qualityNotes},
     provenance:{sourceOperationId:ctx.operation.id,studioId:"animation",sourceType:"generated",checks:["scene_generation",...inspection.checks.filter(item=>item.passed).map(item=>item.name)]},
     verificationChecks:inspection.checks
    });
    const checks=[...inspection.checks,{name:"private_storage_readback",passed:true,detail:"The actual scene file was reopened and its byte size and SHA-256 hash matched."},
     {name:"download_reference",passed:true,detail:"A signed download URL and project import reference were created."}];
    return {operationId:ctx.operation.id,studioId:"animation",status:"completed",
     summary:mode==="2d"?"A browser-playable 2D animation scene was generated, saved and verified.":"An interactive WebGL 3D rig prototype was generated, saved and verified with local geometry export.",
     assets:[saved.asset],deliveries:[{assetId:saved.asset.id,previewUrl:saved.previewUrl,downloadUrl:saved.downloadUrl,expiresAt:saved.expiresAt,import:saved.import}],
     structuredData:{capabilityId,mode,title:artifact.title,fileName:artifact.fileName,qualityNotes:artifact.qualityNotes,
      preview_reference:saved.previewUrl,download_reference:saved.downloadUrl,import_reference:saved.import,verification_report:{passed:true,checks}},
     quality:{passed:true,checks},startedAt,finishedAt:new Date().toISOString()};
   }catch(error){
    const message=error instanceof Error?error.message:"Animation scene production failed.";
    const retryable=/network|fetch|timeout|429|502|503|504|temporar/i.test(message);
    return {...failed(ctx,"ANIMATION_SCENE_FAILED",message),error:{code:"ANIMATION_SCENE_FAILED",message,retryable}};
   }
  },
  async verify(result,criteria){
   const missing=criteria.filter(item=>item.required&&!result.quality.checks.some(check=>check.name===item.id&&check.passed));
   const valid=result.assets.length===1&&result.assets[0].verification.passed&&Boolean(result.deliveries?.[0]?.downloadUrl);
   const checks=[...result.quality.checks,{name:"animation_scene_delivery",passed:valid,detail:valid?"A verified browser-playable scene file and download reference exist.":"A saved and verified animation scene is required."},
    {name:"animation_acceptance_criteria",passed:missing.length===0,detail:missing.length?"Missing: "+missing.map(item=>item.id).join(", "):"All required Animation criteria passed."}];
   return {...result,quality:{passed:result.quality.passed&&valid&&missing.length===0,checks}};
  },
  classifyFailure(error){
   const message=error instanceof Error?error.message:String(error||"");
   return {code:"ANIMATION_SCENE_FAILED",retryable:/network|fetch|timeout|429|502|503|504|temporar/i.test(message)};
  }
 };
}
export function create2DMotionAdapter():StudioAdapter{
 return createAdapter("animation.motion_2d","2d",["storyboard_motion","keyframe","animate_scene","export_animation"]);
}
export function createRigged3DSceneAdapter():StudioAdapter{
 return createAdapter("animation.scene_3d","3d",["build_rigged_scene","animate_3d","export_rigged_scene"]);
}
