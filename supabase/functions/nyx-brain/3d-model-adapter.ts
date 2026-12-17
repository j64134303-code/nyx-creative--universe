import type { StudioAdapter, StudioExecutionContext, StudioOperationResult, StudioCapability } from "./contracts.ts";
import { getStudioCapabilities } from "./studio-catalog.ts";
import { saveVerifiedAsset } from "./deliverables.ts";
import { researchForStudio, type ResearchDiscoveryService, type ResearchDomain } from "./research-discovery.ts";

export interface ObjInspection {
  valid:boolean;
  vertexCount:number;
  faceCount:number;
  bounds:{min:[number,number,number];max:[number,number,number]};
  checks:Array<{name:string;passed:boolean;detail:string}>;
}

export function inspectWavefrontObj(source:string):ObjInspection {
  const vertices:Array<[number,number,number]>=[];
  const faces:Array<number[]>=[];
  const errors:string[]=[];
  const lines=source.split(/\r?\n/);
  if(lines.length>250_000)errors.push("The OBJ exceeds the supported line-count limit.");
  for(let lineNo=0;lineNo<Math.min(lines.length,250_000);lineNo++){
    const line=lines[lineNo].trim();
    if(!line||line.startsWith("#"))continue;
    const parts=line.split(/\s+/);
    if(parts[0]==="v"){
      if(parts.length<4){errors.push("Vertex line "+(lineNo+1)+" has fewer than three coordinates.");continue;}
      const point=parts.slice(1,4).map(Number) as [number,number,number];
      if(point.some(value=>!Number.isFinite(value)||Math.abs(value)>1_000_000)){errors.push("Vertex line "+(lineNo+1)+" contains invalid coordinates.");continue;}
      vertices.push(point);
    }else if(parts[0]==="f"){
      const refs=parts.slice(1).map(part=>Number(part.split("/")[0]));
      if(refs.length<3||refs.some(index=>!Number.isInteger(index)||index<=0)){errors.push("Face line "+(lineNo+1)+" has invalid vertex indices.");continue;}
      faces.push(refs);
    }else if(["mtllib","usemtl"].includes(parts[0])){
      errors.push("External material-library references are not accepted in a self-contained OBJ.");
    }
  }
  if(vertices.length<8)errors.push("A 3D model must contain at least eight valid vertices.");
  if(faces.length<6)errors.push("A 3D model must contain at least six valid faces.");
  if(vertices.length>100_000||faces.length>200_000)errors.push("The mesh exceeds NYX's current geometry limits.");
  for(const face of faces){
    if(face.some(index=>index>vertices.length))errors.push("A face references a vertex that does not exist.");
  }
  const min:[number,number,number]=[Infinity,Infinity,Infinity];
  const max:[number,number,number]=[-Infinity,-Infinity,-Infinity];
  for(const point of vertices)for(let axis=0;axis<3;axis++){min[axis]=Math.min(min[axis],point[axis]);max[axis]=Math.max(max[axis],point[axis]);}
  let has3DExtent=false;
  if(vertices.length>=4){
    const origin=vertices[0];
    const vectorA=vertices.find(point=>Math.hypot(point[0]-origin[0],point[1]-origin[1],point[2]-origin[2])>1e-8);
    if(vectorA){
      const a:[number,number,number]=[vectorA[0]-origin[0],vectorA[1]-origin[1],vectorA[2]-origin[2]];
      const vectorB=vertices.find(point=>{
        const b:[number,number,number]=[point[0]-origin[0],point[1]-origin[1],point[2]-origin[2]];
        return Math.hypot(a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])>1e-8;
      });
      if(vectorB){
        const b:[number,number,number]=[vectorB[0]-origin[0],vectorB[1]-origin[1],vectorB[2]-origin[2]];
        const cross:[number,number,number]=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
        has3DExtent=vertices.some(point=>{
          const c:[number,number,number]=[point[0]-origin[0],point[1]-origin[1],point[2]-origin[2]];
          return Math.abs(cross[0]*c[0]+cross[1]*c[1]+cross[2]*c[2])>1e-8;
        });
      }
    }
  }
  if(!has3DExtent)errors.push("The mesh vertices must span a non-zero 3D volume; coplanar geometry is not a 3D model.");
  const checks=[
    {name:"obj_geometry_present",passed:vertices.length>=8&&faces.length>=6,detail:vertices.length+" vertices and "+faces.length+" faces were parsed."},
    {name:"face_indices_valid",passed:!errors.some(error=>error.includes("indices")||error.includes("does not exist")),detail:"Every face must reference existing positive vertex indices."},
    {name:"three_dimensional_extent",passed:has3DExtent,detail:"The vertices must span a measurable 3D volume and must not all be coplanar."},
    {name:"self_contained_geometry",passed:!errors.some(error=>error.includes("material-library")),detail:"The OBJ must not depend on external material libraries."},
    {name:"geometry_limits",passed:vertices.length<=100_000&&faces.length<=200_000&&lines.length<=250_000,detail:"The mesh must remain within supported geometry limits."}
  ];
  return {valid:errors.length===0,vertexCount:vertices.length,faceCount:faces.length,bounds:{min,max},checks};
}

function failed(context:StudioExecutionContext,code:string,message:string):StudioOperationResult{
  const now=new Date().toISOString();
  return {operationId:context.operation.id,studioId:"animation",status:"failed",summary:message,assets:[],
    quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},
    error:{code,message,retryable:false},startedAt:now,finishedAt:now};
}

type Model3DGenerator={
  generate3DModel(input:{goal:string;action:string;constraints:unknown;researchEvidence?:unknown;projectInputs?:unknown}):
    Promise<{title:string;fileName:string;objContent:string;qualityNotes:string[]}>;
};

export function create3DModelAdapter():StudioAdapter{
  const charter=getStudioCapabilities("animation").find(item=>item.id==="animation.create");
  if(!charter)throw new Error("Missing Animation 3D capability charter.");
  const capability:StudioCapability={...charter,name:"Editable 3D mesh generation",description:"Generate and export editable procedural 3D mesh geometry as a Wavefront OBJ file. This adapter does not yet provide rigging, skinning, material packages, camera or lighting scene files, animation or rendered video.",availability:"implemented",
    operationKinds:["create_3d_model","export_3d_scene"],
    outputKinds:["animation"],
    qualityChecks:["obj_geometry_present","face_indices_valid","three_dimensional_extent","self_contained_geometry","geometry_limits","storage_readback","download"],
    limitations:["Editable Wavefront OBJ geometry only; no rigging, skinning, materials, camera/lighting scene, keyframe animation, native project file or rendered video."],
    availabilityEvidence:"A dedicated model generator returns Wavefront OBJ geometry. NYX parses vertices and faces, rejects flat or invalid meshes, stores the actual .obj bytes privately and verifies storage readback. Rigging, skinning, keyframe animation and rendered video are not claimed by this adapter."};
  return {
    studioId:"animation",version:"1.0.0",capabilities:[capability],
    validate(operation){
      const errors:string[]=[];
      if(operation.studioId!=="animation")errors.push("3D model production belongs to Animation.");
      if(operation.capabilityId!=="animation.create")errors.push("The operation is outside Animation's 3D model capability.");
      if(!capability.operationKinds.includes(operation.action))errors.push("This engine only supports create_3d_model and export_3d_scene.");
      if(operation.outputContract.kind!=="animation")errors.push("A 3D model must be delivered as an editable animation/model asset.");
      return {valid:errors.length===0,errors};
    },
    async plan(){throw new Error("NYX Brain owns semantic planning; the 3D engine executes validated model work orders.");},
    async execute(context){
      const startedAt=new Date().toISOString();
      try{
        if(!context.projectId)return failed(context,"PROJECT_REQUIRED","A project workspace is required to save the 3D model.");
        const model=context.services?.model as Model3DGenerator|undefined;
        if(!model||typeof model.generate3DModel!=="function")return failed(context,"MODEL_ENGINE_UNAVAILABLE","The dedicated 3D geometry generator is not connected.");
        let evidence:unknown;
        if(context.operation.inputs.researchNeeded===true){
          const research=context.services?.research as ResearchDiscoveryService|undefined;
          const domains:ResearchDomain[]=["technical","creative_reference","visual_reference","other"];
          const requested=context.operation.inputs.researchDomain;
          const domain=typeof requested==="string"&&domains.includes(requested as ResearchDomain)?requested as ResearchDomain:"technical";
          const result=await researchForStudio(research,{task:context.intent.goal,domain,studioId:"animation",
            purpose:"Research technical and visual references that directly inform this 3D model.",
            constraints:context.operation.inputs,requireIndependentSources:2,
            depth:context.operation.inputs.researchDepth==="exhaustive"?"exhaustive":context.operation.inputs.researchDepth==="deep"?"deep":"standard"});
          if(result.status==="unavailable"||!result.evidence)return failed(context,"SPECIALIST_RESEARCH_FAILED",result.message||"Required 3D reference research is unavailable.");
          evidence=result.evidence;
        }
        const generated=await model.generate3DModel({goal:context.intent.goal,action:context.operation.action,
          constraints:{...context.operation.inputs,creatorConstraints:context.intent.constraints,acceptanceCriteria:context.intent.acceptanceCriteria},
          researchEvidence:evidence,projectInputs:context.inputs});
        if(!generated.title?.trim()||!generated.objContent?.trim())return failed(context,"MODEL_OUTPUT_EMPTY","The 3D generator returned no model geometry.");
        const inspected=inspectWavefrontObj(generated.objContent);
        if(!inspected.valid)return {...failed(context,"MODEL_GEOMETRY_INVALID","The generated OBJ failed geometry validation: "+inspected.checks.filter(item=>!item.passed).map(item=>item.detail).join(" ")),quality:{passed:false,checks:inspected.checks}};
        const bytes=new TextEncoder().encode(generated.objContent);
        const checks=[...inspected.checks,{name:"wavefront_obj_format",passed:true,detail:"The deliverable contains actual editable Wavefront OBJ vertex and face records."}];
        const saved=await saveVerifiedAsset(context.services?.client,{
          userId:context.userId,projectId:context.projectId,runId:context.runId,operationId:context.operation.id,
          studioId:"animation",kind:"animation",title:generated.title,fileName:generated.fileName?.toLowerCase().endsWith(".obj")?generated.fileName:generated.title.replace(/[^a-z0-9]+/gi,"-").toLowerCase()+".obj",
          mimeType:"text/plain",bytes,
          metadata:{generator:"nyx-3d-geometry-engine",modelFormat:"wavefront_obj",vertexCount:inspected.vertexCount,faceCount:inspected.faceCount,bounds:inspected.bounds,qualityNotes:generated.qualityNotes||[]},
          provenance:{sourceOperationId:context.operation.id,studioId:"animation",sourceType:"generated",checks:["model_generation","obj_parse","geometry_validation"]},
          verificationChecks:checks
        });
        const qualityChecks=[...checks,{name:"private_storage_readback",passed:true,detail:"The stored OBJ was reopened and its byte size and SHA-256 hash matched."},
          {name:"download_reference",passed:true,detail:"A signed download reference and project import metadata were created."}];
        return {operationId:context.operation.id,studioId:"animation",status:"completed",
          summary:"Animation generated and saved an editable Wavefront OBJ model with "+inspected.vertexCount+" vertices and "+inspected.faceCount+" faces.",
          assets:[saved.asset],deliveries:[{assetId:saved.asset.id,previewUrl:saved.previewUrl,downloadUrl:saved.downloadUrl,expiresAt:saved.expiresAt,import:saved.import}],
          structuredData:{title:generated.title,fileName:generated.fileName,mimeType:"text/plain",modelFormat:"wavefront_obj",
            vertexCount:inspected.vertexCount,faceCount:inspected.faceCount,bounds:inspected.bounds,
            download_reference:saved.downloadUrl,import_reference:saved.import,verification_report:{passed:true,checks:qualityChecks}},
          quality:{passed:true,checks:qualityChecks},startedAt,finishedAt:new Date().toISOString()};
      }catch(error){
        const message=error instanceof Error?error.message:"3D model generation failed.";
        const retryable=/network|fetch|timeout|429|502|503|504|temporar/i.test(message);
        return {...failed(context,"MODEL_GENERATION_FAILED",message),error:{code:"MODEL_GENERATION_FAILED",message,retryable}};
      }
    },
    async verify(result){
      const valid=result.assets.length===1&&result.assets[0].verification.passed&&result.deliveries?.length===1&&Boolean(result.deliveries[0].downloadUrl&&result.deliveries[0].import.storagePath);
      const checks=[...result.quality.checks,{name:"editable_model_delivery",passed:Boolean(valid),detail:valid?"A verified OBJ file and project import reference are present.":"A verified editable model file is required."}];
      return {...result,quality:{passed:result.quality.passed&&Boolean(valid),checks}};
    },
    classifyFailure(error){
      const message=error instanceof Error?error.message:String(error||"");
      const retryable=/network|fetch|timeout|429|502|503|504|temporar/i.test(message);
      return {code:"MODEL_GENERATION_FAILED",retryable,recoveryHint:retryable?"Retry the same model operation after a short backoff.":undefined};
    }
  };
}
