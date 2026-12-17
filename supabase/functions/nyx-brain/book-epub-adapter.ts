import type {StudioAdapter,StudioExecutionContext,StudioOperationResult,StudioCapability} from "./contracts.ts";
import {getStudioCapabilities} from "./studio-catalog.ts";
import {buildEpub} from "./epub-builder.ts";
import {saveVerifiedAsset} from "./deliverables.ts";

function failed(ctx:StudioExecutionContext,code:string,message:string):StudioOperationResult{
 const now=new Date().toISOString();
 return {operationId:ctx.operation.id,studioId:"books",status:"failed",summary:message,assets:[],quality:{passed:false,checks:[{name:code,passed:false,detail:message}]},error:{code,message,retryable:false},startedAt:now,finishedAt:now};
}
function findManuscript(value:any,depth=0):any{
 if(depth>7||!value||typeof value!=="object")return null;
 if(Array.isArray(value)){for(const item of value){const found=findManuscript(item,depth+1);if(found)return found;}return null;}
 if(Array.isArray(value.assets)){const found=value.assets.find((asset:any)=>asset&&asset.id&&(asset.mimeType==="text/markdown"||asset.mime_type==="text/markdown"||asset.kind==="manuscript"||asset.kind==="document"));if(found)return found;}
 if(value.saved_asset&&typeof value.saved_asset==="object")return value.saved_asset;
 if(value.asset&&typeof value.asset==="object")return value.asset;
 for(const [key,item] of Object.entries(value))if(key!=="metadata"&&key!=="provenance"){const found=findManuscript(item,depth+1);if(found)return found;}
 return null;
}
export function createBookEpubAdapter():StudioAdapter{
 const charter=getStudioCapabilities("books").find(item=>item.id==="books.export_formats");
 if(!charter)throw new Error("Books EPUB export capability charter is missing.");
 const capability:StudioCapability={...charter,availability:"implemented",
  availabilityEvidence:"A local EPUB 3 writer builds a standards-based ZIP package with the required first uncompressed mimetype entry, package metadata, navigation, XHTML chapter, stylesheet and ZIP integrity checks. The actual EPUB is saved, reopened and SHA-256 verified in private project storage."};
 return {studioId:"books",version:"1.0.0",capabilities:[capability],
  validate(operation){
   const errors:string[]=[];
   if(operation.studioId!=="books")errors.push("EPUB export belongs to Books & Writing.");
   if(operation.capabilityId!=="books.export_formats")errors.push("Operation is outside Books EPUB publishing.");
   if(operation.action!=="export_epub")errors.push("The EPUB exporter supports export_epub.");
   if(operation.outputContract.kind!=="document")errors.push("EPUB is a document deliverable.");
   return {valid:errors.length===0,errors};
  },
  async plan(){throw new Error("NYX Brain owns semantic planning; the EPUB component packages a validated manuscript work order.");},
  async execute(ctx){
   const startedAt=new Date().toISOString();
   try{
    if(!ctx.projectId)return failed(ctx,"PROJECT_REQUIRED","A project is required before publishing the EPUB.");
    const client=ctx.services?.client as any;
    if(!client?.from||!client?.storage)return failed(ctx,"BOOK_STORAGE_UNAVAILABLE","NYX project storage is not connected to the EPUB exporter.");
    let markdown=typeof ctx.operation.inputs.manuscriptMarkdown==="string"?ctx.operation.inputs.manuscriptMarkdown:"";
    let sourceAsset=findManuscript(ctx.inputs);
    const sourceId=String(ctx.operation.inputs.manuscriptAssetId||sourceAsset?.id||"");
    if(!markdown&&sourceId){
     const row=await client.from("nyx_project_assets").select("id,storage_bucket,storage_path,file_name,mime_type,size_bytes")
      .eq("id",sourceId).eq("user_id",ctx.userId).eq("project_id",ctx.projectId).maybeSingle();
     if(row.error||!row.data)return failed(ctx,"MANUSCRIPT_ASSET_NOT_FOUND","The source manuscript is not available in this creator's selected project.");
     if(!["text/markdown","text/plain"].includes(row.data.mime_type))return failed(ctx,"MANUSCRIPT_FORMAT_UNSUPPORTED","The EPUB exporter requires a saved Markdown or plain-text manuscript.");
     const downloaded=await client.storage.from(row.data.storage_bucket).download(row.data.storage_path);
     if(downloaded.error||!downloaded.data)return failed(ctx,"MANUSCRIPT_READ_FAILED","NYX could not reopen the saved manuscript.");
     markdown=await downloaded.data.text();
     if(new TextEncoder().encode(markdown).byteLength!==row.data.size_bytes)return failed(ctx,"MANUSCRIPT_SIZE_MISMATCH","The reopened manuscript does not match its saved byte size.");
    }
    if(markdown.trim().length<40)return failed(ctx,"MANUSCRIPT_CONTENT_REQUIRED","A complete saved manuscript is required before EPUB export. NYX will not package an empty placeholder.");
    const title=String(ctx.operation.inputs.title||ctx.intent.goal||"NYX Manuscript").slice(0,240);
    const epub=buildEpub({title,markdown,author:String(ctx.operation.inputs.author||"NYX Creator"),language:String(ctx.operation.inputs.language||"en")});
    const safe=title.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,70)||"nyx-book";
    const saved=await saveVerifiedAsset(client,{
     userId:ctx.userId,projectId:ctx.projectId,runId:ctx.runId,operationId:ctx.operation.id,studioId:"books",
     kind:"document",title,fileName:safe+".epub",mimeType:"application/epub+zip",bytes:epub.bytes,
     metadata:{generator:"nyx-epub3-packager",format:"EPUB 3",sourceManuscriptAssetId:sourceId||null,packageFiles:epub.files,chapterCount:epub.chapterCount},
     provenance:{sourceOperationId:ctx.operation.id,studioId:"books",sourceType:"derived",checks:["manuscript_reopen","epub3_package","zip_validation","mimetype_first_entry"]},
     verificationChecks:epub.checks
    });
    const checks=[...epub.checks,{name:"private_storage_readback",passed:true,detail:"The EPUB package was reopened and its byte size and SHA-256 hash matched."},
     {name:"download_reference",passed:true,detail:"A signed EPUB download reference and project import metadata were created."}];
    return {operationId:ctx.operation.id,studioId:"books",status:"completed",summary:"Books & Writing packaged the manuscript as a validated EPUB 3 book and saved it to Project Files.",
     assets:[saved.asset],deliveries:[{assetId:saved.asset.id,previewUrl:null,downloadUrl:saved.downloadUrl,expiresAt:saved.expiresAt,import:saved.import}],
     structuredData:{capabilityId:"books.export_formats",title,fileName:safe+".epub",format:"EPUB 3",packageFiles:epub.files,
      download_reference:saved.downloadUrl,import_reference:saved.import,verification_report:{passed:true,checks}},
     quality:{passed:true,checks},startedAt,finishedAt:new Date().toISOString()};
   }catch(error){
    const message=error instanceof Error?error.message:"EPUB publishing failed.";
    return {...failed(ctx,"EPUB_EXPORT_FAILED",message),error:{code:"EPUB_EXPORT_FAILED",message,retryable:/network|timeout|429|502|503|504/i.test(message)}};
   }
  },
  async verify(result,criteria){
   const missing=criteria.filter(item=>item.required&&!result.quality.checks.some(check=>check.name===item.id&&check.passed));
   const valid=result.assets.length===1&&result.assets[0].verification.passed&&result.assets[0].mimeType==="application/epub+zip"&&Boolean(result.deliveries?.[0]?.downloadUrl);
   const checks=[...result.quality.checks,{name:"epub_delivery",passed:valid,detail:valid?"A verified EPUB 3 file and download link exist.":"A saved and verified EPUB file is required."},
    {name:"epub_acceptance_criteria",passed:missing.length===0,detail:missing.length?"Missing: "+missing.map(item=>item.id).join(", "):"All required EPUB criteria passed."}];
   return {...result,quality:{passed:result.quality.passed&&valid&&missing.length===0,checks}};
  },
  classifyFailure(error){const message=error instanceof Error?error.message:String(error||"");return {code:"EPUB_EXPORT_FAILED",retryable:/network|timeout|429|502|503|504/i.test(message)};}
 };
}
