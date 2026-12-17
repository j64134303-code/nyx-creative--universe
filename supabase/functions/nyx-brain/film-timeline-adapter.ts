import type {StudioAdapter,StudioExecutionContext,StudioOperationResult,StudioCapability} from "./contracts.ts";
import {getStudioCapabilities} from "./studio-catalog.ts";
import {saveVerifiedAsset} from "./deliverables.ts";
type SourceAsset={id:string;file_name:string;asset_type:string;mime_type:string;size_bytes:number;studio_id:string;metadata?:Record<string,unknown>};
type FilmTimelineModel={planFilmTimeline(input:{goal:string;constraints:unknown;sourceAssets:Array<{id:string;name:string;kind:string;durationSeconds?:number;mimeType:string}>}):Promise<{title:string;aspectRatio:"9:16"|"16:9"|"1:1";durationSeconds:number;scenes:Array<{id:string;startSeconds:number;durationSeconds:number;visualPrompt:string;sourceAssetId:string|null;shotType:string;transition:string;caption:string}>;soundtrackBrief:string;soundEffects:string[];editNotes:string[]}>};
function failed(ctx:StudioExecutionContext,code:string,message:string):StudioOperationResult{
 const now=new Date().toISOString();return {operationId:ctx.operation.id,studioId:"film",status:"failed",summary:message,assets:[],quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},error:{code,message,retryable:false},startedAt:now,finishedAt:now};
}
function collectAssetIds(value:any,depth=0,out=new Set<string>()):Set<string>{
 if(depth>7||!value||typeof value!=="object")return out;
 if(Array.isArray(value)){for(const item of value)collectAssetIds(item,depth+1,out);return out;}
 if(typeof value.assetId==="string")out.add(value.assetId);
 else if(typeof value.id==="string"&&(value.storagePath||value.storage_path||value.kind||value.mimeType||value.mime_type))out.add(value.id);
 if(Array.isArray(value.assets))for(const asset of value.assets)collectAssetIds(asset,depth+1,out);
 for(const [key,item] of Object.entries(value))if(key!=="metadata"&&key!=="provenance")collectAssetIds(item,depth+1,out);
 return out;
}
export function validateFilmTimeline(plan:any,allowedAssetIds:Set<string>){
 const scenes=Array.isArray(plan?.scenes)?plan.scenes:[];
 const referencesValid=scenes.every((scene:any)=>!scene.sourceAssetId||allowedAssetIds.has(scene.sourceAssetId));
 let cursor=0;
 const chronological=scenes.every((scene:any)=>{
  const valid=Number.isFinite(scene.startSeconds)&&Number.isFinite(scene.durationSeconds)&&scene.durationSeconds>0&&
   Math.abs(scene.startSeconds-cursor)<.02;
  cursor=Number(scene.startSeconds||0)+Number(scene.durationSeconds||0);
  return valid;
 });
 const durationValid=Number.isFinite(plan?.durationSeconds)&&plan.durationSeconds>=5&&plan.durationSeconds<=300&&Math.abs(cursor-plan.durationSeconds)<.15;
 const visualBriefs=scenes.length>0&&scenes.every((scene:any)=>typeof scene.visualPrompt==="string"&&scene.visualPrompt.trim().length>=20);
 const checks=[
  {name:"timeline_scene_coverage",passed:durationValid&&chronological,detail:scenes.length+" sequential scene(s) cover "+Number(plan?.durationSeconds||0)+" seconds without gaps."},
  {name:"source_asset_ownership",passed:referencesValid,detail:"Every referenced source asset is from the creator's selected project and explicit handoff set."},
  {name:"scene_visual_direction",passed:visualBriefs,detail:"Every scene includes a usable visual direction for source footage or the local procedural renderer."},
  {name:"timeline_structure",passed:["9:16","16:9","1:1"].includes(plan?.aspectRatio)&&typeof plan?.soundtrackBrief==="string"&&Array.isArray(plan?.soundEffects),detail:"Aspect ratio, soundtrack direction and sound-effect cues are structured."}
 ];
 return {passed:checks.every(item=>item.passed),checks};
}
export function createFilmTimelineAdapter():StudioAdapter{
 const charter=getStudioCapabilities("film").find(item=>item.id==="film.timeline");
 if(!charter)throw new Error("Film timeline capability charter is missing.");
 const capability:StudioCapability={...charter,availability:"implemented",
  availabilityEvidence:"A semantic scene director creates an editable scene-by-scene timeline from the creator brief and explicitly selected project assets, validates timing and asset ownership, saves the JSON edit project and exposes a FilmTimelineEditor client command. This is the editable timeline stage; MP4 rendering remains a separate browser-renderer operation."};
 return {studioId:"film",version:"1.0.0",capabilities:[capability],
  validate(operation){
   const errors:string[]=[];if(operation.studioId!=="film")errors.push("Timeline planning belongs to Film & Video.");
   if(operation.capabilityId!=="film.timeline")errors.push("Operation is outside Film timeline planning.");
   if(!capability.operationKinds.includes(operation.action))errors.push("Unsupported Film timeline action.");
   if(operation.outputContract.kind!=="project")errors.push("Film timeline planning must save an editable project.");
   return {valid:errors.length===0,errors};
  },
  async plan(){throw new Error("NYX Brain owns semantic planning; Film timeline planning executes a validated edit work order.");},
  async execute(ctx){
   const startedAt=new Date().toISOString();
   try{
    if(!ctx.projectId)return failed(ctx,"PROJECT_REQUIRED","A project is required before saving the Film timeline.");
    const client=ctx.services?.client as any;if(!client?.from||!client?.storage)return failed(ctx,"FILM_STORAGE_UNAVAILABLE","NYX Project Files are not connected to the Film timeline engine.");
    const model=ctx.services?.model as FilmTimelineModel|undefined;if(!model?.planFilmTimeline)return failed(ctx,"FILM_TIMELINE_MODEL_UNAVAILABLE","The semantic Film scene director is not connected.");
    const ids=new Set<string>();
    const explicit=ctx.operation.inputs.sourceAssetIds;
    if(Array.isArray(explicit))for(const id of explicit)if(typeof id==="string")ids.add(id);
    const fromHandoffs=collectAssetIds(ctx.inputs);for(const id of fromHandoffs)ids.add(id);
    const sourceIds=[...ids].slice(0,40);
    let sourceAssets:SourceAsset[]=[];
    if(sourceIds.length){
     const rows=await client.from("nyx_project_assets").select("id,file_name,asset_type,mime_type,size_bytes,studio_id,metadata")
      .in("id",sourceIds).eq("user_id",ctx.userId).eq("project_id",ctx.projectId);
     if(rows.error)return failed(ctx,"FILM_SOURCE_LOOKUP_FAILED","NYX could not load the selected Film source assets.");
     sourceAssets=rows.data||[];
     if(sourceAssets.length!==sourceIds.length)return failed(ctx,"FILM_SOURCE_SCOPE_FAILED","A source asset is missing or does not belong to this creator and project.");
    }
    const modelAssets=sourceAssets.map(asset=>({id:asset.id,name:asset.file_name,kind:asset.asset_type,durationSeconds:Number(asset.metadata?.durationSeconds||asset.metadata?.duration||0)||undefined,mimeType:asset.mime_type}));
    const timeline=await model.planFilmTimeline({goal:ctx.intent.goal,constraints:{...ctx.operation.inputs,creatorConstraints:ctx.intent.constraints,acceptanceCriteria:ctx.intent.acceptanceCriteria},sourceAssets:modelAssets});
    const visualIds=new Set(modelAssets.filter(asset=>["video","image"].includes(asset.kind)).map(asset=>asset.id));
    const inspected=validateFilmTimeline(timeline,visualIds);
    if(!inspected.passed)return {...failed(ctx,"FILM_TIMELINE_VALIDATION_FAILED","The scene plan failed timeline or source ownership validation and was not saved."),quality:{passed:false,checks:inspected.checks}};
    const timelineProject={schemaVersion:1,engine:"nyx-film-timeline",createdAt:new Date().toISOString(),projectId:ctx.projectId,runId:ctx.runId,
     title:timeline.title,aspectRatio:timeline.aspectRatio,durationSeconds:timeline.durationSeconds,sourceAssets:modelAssets,scenes:timeline.scenes,
     soundtrackBrief:timeline.soundtrackBrief,soundEffects:timeline.soundEffects,editNotes:timeline.editNotes};
    const bytes=new TextEncoder().encode(JSON.stringify(timelineProject,null,2));
    const safe=timeline.title.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,70)||"nyx-film-edit";
    const saved=await saveVerifiedAsset(client,{userId:ctx.userId,projectId:ctx.projectId,runId:ctx.runId,operationId:ctx.operation.id,
     studioId:"film",kind:"project",title:timeline.title,fileName:safe+"-timeline.json",mimeType:"application/json",bytes,
     metadata:{generator:"nyx-film-scene-director",timelineVersion:1,aspectRatio:timeline.aspectRatio,durationSeconds:timeline.durationSeconds,
      sceneCount:timeline.scenes.length,sourceAssetIds:sourceIds,clientRenderer:"FilmTimelineEditor"},
     provenance:{sourceOperationId:ctx.operation.id,studioId:"film",sourceType:"derived",checks:["source_asset_ownership","semantic_scene_direction","timeline_validation"]},
     verificationChecks:inspected.checks});
    const filmCommand={id:crypto.randomUUID(),productionRunId:ctx.runId,brainRunId:ctx.runId,brainOperationKey:ctx.operation.id,
     prompt:[ctx.intent.goal,"Soundtrack direction: "+timeline.soundtrackBrief,"Sound effects: "+timeline.soundEffects.join("; ")].join("\n"),
     audioSearchBrief:timeline.soundtrackBrief,title:timeline.title,targetDuration:timeline.durationSeconds,aspectRatio:timeline.aspectRatio,
     autoDirector:true,autoAudioWithEdit:true,preserveTimeline:false,sourceAssetIds:sourceIds,
     audioAssetIds:sourceAssets.filter(asset=>asset.asset_type==="audio").map(asset=>({assetId:asset.id,type:asset.studio_id==="voice"||asset.studio_id==="audiobooks"?"dialogue":String(asset.metadata?.audioType||asset.metadata?.trackType||"music")})),
     audioRequests:timeline.soundEffects.map(query=>({type:"sfx",query,startAt:0,preserveExact:false})),
     scenePlan:timeline.scenes,soundtrackBrief:timeline.soundtrackBrief,soundEffects:timeline.soundEffects,
     timelineProjectAssetId:saved.asset.id,timelineProject};
    const checks=[...inspected.checks,{name:"project_storage_readback",passed:true,detail:"The editable timeline JSON was reopened and SHA-256 verified."},
     {name:"project_download_reference",passed:true,detail:"The editable timeline project has a signed download and project import reference."},
     {name:"browser_renderer_handoff",passed:true,detail:"A typed FilmTimelineEditor command was prepared for the client-side MP4 renderer."}];
    return {operationId:ctx.operation.id,studioId:"film",status:"completed",summary:"Film created and saved an editable, continuity-aware timeline with a browser-renderer handoff. The MP4 render is a separate step and is not claimed complete.",
     assets:[saved.asset],deliveries:[{assetId:saved.asset.id,previewUrl:null,downloadUrl:saved.downloadUrl,expiresAt:saved.expiresAt,import:saved.import}],
     structuredData:{capabilityId:"film.timeline",title:timeline.title,aspectRatio:timeline.aspectRatio,durationSeconds:timeline.durationSeconds,
      sceneCount:timeline.scenes.length,filmCommand,clientExecution:{component:"FilmTimelineEditor",action:"render",command:filmCommand},
      download_reference:saved.downloadUrl,import_reference:saved.import,verification_report:{passed:true,checks}},
     quality:{passed:true,checks},startedAt,finishedAt:new Date().toISOString()};
   }catch(error){const message=error instanceof Error?error.message:"Film timeline planning failed.";
    return {...failed(ctx,"FILM_TIMELINE_FAILED",message),error:{code:"FILM_TIMELINE_FAILED",message,retryable:/network|timeout|429|502|503|504/i.test(message)}};
   }
  },
  async verify(result,criteria){
   const missing=criteria.filter(item=>item.required&&!result.quality.checks.some(check=>check.name===item.id&&check.passed));
   const valid=result.assets.length===1&&result.assets[0].verification.passed&&result.assets[0].mimeType==="application/json"&&Boolean(result.deliveries?.[0]?.downloadUrl)&&Boolean(result.structuredData?.filmCommand);
   const checks=[...result.quality.checks,{name:"editable_timeline_delivery",passed:valid,detail:valid?"A saved editable Film timeline and renderer command exist.":"A verified editable Film timeline project is required."},
    {name:"film_timeline_acceptance",passed:missing.length===0,detail:missing.length?"Missing: "+missing.map(item=>item.id).join(", "):"All required timeline criteria passed."}];
   return {...result,quality:{passed:result.quality.passed&&valid&&missing.length===0,checks}};
  },
  classifyFailure(error){const message=error instanceof Error?error.message:String(error||"");return {code:"FILM_TIMELINE_FAILED",retryable:/network|timeout|429|502|503|504/i.test(message)};}
 };
}
