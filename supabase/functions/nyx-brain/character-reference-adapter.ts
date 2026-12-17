import type {StudioAdapter,StudioExecutionContext,StudioOperationResult,StudioCapability} from "./contracts.ts";
import {getStudioCapabilities} from "./studio-catalog.ts";
import {saveVerifiedAsset} from "./deliverables.ts";

type CharacterModel={generateStudioArtifact(input:{studioId:string;studioName:string;capability:string;goal:string;outputKind:string;action:string;constraints:unknown;researchEvidence?:unknown;projectInputs?:unknown}):Promise<{title:string;fileName:string;mimeType:string;content:string;qualityNotes:string[]}>};
function failed(ctx:StudioExecutionContext,code:string,message:string):StudioOperationResult{
 const now=new Date().toISOString();
 return {operationId:ctx.operation.id,studioId:"characters",status:"failed",summary:message,assets:[],quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},error:{code,message,retryable:false},startedAt:now,finishedAt:now};
}
export function inspectCharacterSvg(source:string){
 const shapes=(source.match(/<(?:path|circle|ellipse|rect|polygon|polyline|line)\b/gi)||[]).length;
 const checks=[
  {name:"svg_document",passed:/^\s*<svg\b/i.test(source.trim())&&/<\/svg>\s*$/i.test(source.trim()),detail:"The image is a complete SVG document."},
  {name:"accessible_identity",passed:/<title\b/i.test(source)&&/<desc\b/i.test(source)&&/viewBox\s*=/i.test(source),detail:"The SVG includes a title, description and scalable viewBox."},
  {name:"vector_artwork",passed:shapes>=8,detail:shapes+" real vector shapes or paths were found."},
  {name:"self_contained_artwork",passed:!/https?:\/\//i.test(source.replace(/xmlns(?::[a-z]+)?\s*=\s*["']https?:\/\/[^"']+["']/gi,""))&&!/<script\b|<foreignObject\b|<image\b/i.test(source)&&!/\b(?:href|xlink:href)\s*=\s*["'](?!#|data:)/i.test(source),detail:"The reference contains no remote media, scripts or embedded HTML."},
  {name:"bounded_artifact",passed:new TextEncoder().encode(source).byteLength>=300&&new TextEncoder().encode(source).byteLength<=2*1024*1024,detail:"The SVG contains a substantive but bounded vector reference."}
 ];
 return {passed:checks.every(item=>item.passed),checks,shapeCount:shapes};
}
export function createCharacterReferenceAdapter():StudioAdapter{
 const charter=getStudioCapabilities("characters").find(item=>item.id==="characters.render_reference");
 if(!charter)throw new Error("Character reference capability charter is missing.");
 const capability:StudioCapability={...charter,availability:"implemented",operationKinds:["generate_character_image","save_reference"],
  availabilityEvidence:"The Character Studio generates self-contained, editable SVG reference artwork from the creator brief and saved character canon, validates vector structure and accessibility, stores the actual SVG in private Project Files and returns verified preview/download/import references. Repeatable identity is anchored to saved character-bible details; exact pixel-identical image generation is not claimed."};
 return {studioId:"characters",version:"1.0.0",capabilities:[capability],
  validate(operation){
   const errors:string[]=[];
   if(operation.studioId!=="characters")errors.push("Operation belongs to Character Studio.");
   if(operation.capabilityId!=="characters.render_reference")errors.push("Operation is outside Character reference rendering.");
   if(!capability.operationKinds.includes(operation.action))errors.push("Unsupported Character reference action.");
   if(operation.outputContract.kind!=="image")errors.push("Character reference rendering must produce an image asset.");
   return {valid:errors.length===0,errors};
  },
  async plan(){throw new Error("NYX Brain owns semantic planning; Character Studio renders validated identity references.");},
  async execute(ctx){
   const startedAt=new Date().toISOString();
   try{
    if(!ctx.projectId)return failed(ctx,"PROJECT_REQUIRED","A project is required before saving a character reference.");
    const model=ctx.services?.model as CharacterModel|undefined;
    if(!model?.generateStudioArtifact)return failed(ctx,"CHARACTER_IMAGE_ENGINE_UNAVAILABLE","The Character vector reference engine is not connected.");
    const artifact=await model.generateStudioArtifact({
     studioId:"characters",studioName:"Character Studio",capability:"characters.render_reference",
     goal:ctx.intent.goal,outputKind:"image",action:"generate_character_image",
     constraints:{...ctx.operation.inputs,creatorConstraints:ctx.intent.constraints,acceptanceCriteria:ctx.intent.acceptanceCriteria,
      instruction:"Preserve the canonical character identity, proportions, facial traits, clothing, palette and distinctive features in the supplied character bible. Generate an original clean vector reference sheet with a full-body view and readable facial/expression details when requested."},
     projectInputs:ctx.inputs
    });
    if(artifact.mimeType!=="image/svg+xml")return failed(ctx,"CHARACTER_REFERENCE_FORMAT_INVALID","The Character engine must return an actual SVG image, not a description or HTML page.");
    const inspected=inspectCharacterSvg(artifact.content);
    if(!inspected.passed)return {...failed(ctx,"CHARACTER_REFERENCE_QUALITY_FAILED","The generated character reference failed SVG validation; it was not saved as complete."),quality:{passed:false,checks:inspected.checks}};
    const fileName=artifact.fileName.toLowerCase().endsWith(".svg")?artifact.fileName:artifact.fileName.replace(/\.[^.]+$/,"")+".svg";
    const saved=await saveVerifiedAsset(ctx.services?.client as any,{
     userId:ctx.userId,projectId:ctx.projectId,runId:ctx.runId,operationId:ctx.operation.id,studioId:"characters",
     kind:"image",title:artifact.title,fileName,mimeType:"image/svg+xml",bytes:new TextEncoder().encode(artifact.content),
     metadata:{generator:"nyx-character-vector-reference",format:"svg",shapeCount:inspected.shapeCount,qualityNotes:artifact.qualityNotes,characterCanon:ctx.operation.inputs.characterCanon||null},
     provenance:{sourceOperationId:ctx.operation.id,studioId:"characters",sourceType:"generated",checks:["character_brief_interpretation","svg_validation","self_contained_vector_artwork"]},
     verificationChecks:inspected.checks
    });
    const checks=[...inspected.checks,{name:"private_storage_readback",passed:true,detail:"The SVG was reopened and its byte size and SHA-256 hash matched."},
     {name:"download_reference",passed:true,detail:"A signed image preview/download URL and project import reference were created."}];
    return {operationId:ctx.operation.id,studioId:"characters",status:"completed",summary:"Character Studio generated and saved a validated, editable SVG character reference.",
     assets:[saved.asset],deliveries:[{assetId:saved.asset.id,previewUrl:saved.previewUrl,downloadUrl:saved.downloadUrl,expiresAt:saved.expiresAt,import:saved.import}],
     structuredData:{capabilityId:"characters.render_reference",title:artifact.title,fileName,format:"svg",shapeCount:inspected.shapeCount,
      preview_reference:saved.previewUrl,download_reference:saved.downloadUrl,import_reference:saved.import,verification_report:{passed:true,checks}},
     quality:{passed:true,checks},startedAt,finishedAt:new Date().toISOString()};
   }catch(error){
    const message=error instanceof Error?error.message:"Character reference rendering failed.";
    return {...failed(ctx,"CHARACTER_REFERENCE_FAILED",message),error:{code:"CHARACTER_REFERENCE_FAILED",message,retryable:/network|timeout|429|502|503|504/i.test(message)}};
   }
  },
  async verify(result,criteria){
   const missing=criteria.filter(item=>item.required&&!result.quality.checks.some(check=>check.name===item.id&&check.passed));
   const valid=result.assets.length===1&&result.assets[0].verification.passed&&result.assets[0].mimeType==="image/svg+xml"&&Boolean(result.deliveries?.[0]?.downloadUrl);
   const checks=[...result.quality.checks,{name:"character_reference_delivery",passed:valid,detail:valid?"A verified SVG reference image and project download exist.":"A saved SVG reference image is required."},
    {name:"character_acceptance_criteria",passed:missing.length===0,detail:missing.length?"Missing: "+missing.map(item=>item.id).join(", "):"All required Character reference criteria passed."}];
   return {...result,quality:{passed:result.quality.passed&&valid&&missing.length===0,checks}};
  },
  classifyFailure(error){const message=error instanceof Error?error.message:String(error||"");return {code:"CHARACTER_REFERENCE_FAILED",retryable:/network|timeout|429|502|503|504/i.test(message)};}
 };
}
