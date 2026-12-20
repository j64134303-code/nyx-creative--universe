import { NYX_BRAIN_VERSION } from "./contracts.ts";
import type { DeliverableKind, StudioId, VerifiedAsset, AssetProvenance } from "./contracts.ts";
import type { InspectedSource } from "./research-discovery.ts";

const BUCKET = "nyx-project-assets";
const MAX_BYTES = 50 * 1024 * 1024;
const SIGNED_URL_TTL_SECONDS = 60 * 60;

export interface AssetDelivery {
  asset: VerifiedAsset;
  previewUrl: string | null;
  downloadUrl: string;
  expiresAt: string;
  import: { storageBucket: string; storagePath: string; mimeType: string; byteSize: number };
}

export interface SaveAssetInput {
  userId: string;
  projectId: string;
  runId: string;
  operationId: string;
  studioId: StudioId;
  kind: DeliverableKind;
  title: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  metadata?: Record<string, unknown>;
  provenance: AssetProvenance;
  verificationChecks: Array<{name:string;passed:boolean;detail:string}>;
}

function safeFileName(value: string): string {
  const safe = value.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,100);
  return safe || "nyx-deliverable.bin";
}

async function sha256Hex(bytes:Uint8Array):Promise<string>{
  const stableBuffer=new ArrayBuffer(bytes.byteLength);
  new Uint8Array(stableBuffer).set(bytes);
  const digest=await crypto.subtle.digest("SHA-256",stableBuffer);
  return [...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,"0")).join("");
}

function canPreview(mime: string): boolean {
  return mime.startsWith("image/") || mime.startsWith("audio/") || mime.startsWith("video/") ||
    mime === "application/pdf" || mime.startsWith("text/");
}

/**
 * Stores the actual bytes first, then creates owner-scoped project and Brain
 * records, reads the object back, and only then returns delivery URLs.
 */
export async function saveVerifiedAsset(client: any, input: SaveAssetInput): Promise<AssetDelivery> {
  if (!input.projectId) throw new Error("A project is required before NYX can save a deliverable.");
  if (!input.bytes?.byteLength || input.bytes.byteLength > MAX_BYTES) throw new Error("Deliverable is empty or exceeds the current 50 MB project asset limit.");
  if (!input.mimeType?.trim()) throw new Error("A real MIME type is required for asset delivery.");
  if (!input.verificationChecks.length || input.verificationChecks.some(check=>!check.passed)) {
    throw new Error("NYX cannot mark an asset complete while required verification checks are missing or failing.");
  }

  const operationRecord=await client.from("nyx_brain_operations").select("id")
    .eq("run_id",input.runId).eq("operation_key",input.operationId).eq("user_id",input.userId).maybeSingle();
  if(operationRecord.error||!operationRecord.data?.id)throw new Error("NYX could not link this deliverable to its persisted Brain operation.");
  const persistedOperationId=operationRecord.data.id;

  const assetId = crypto.randomUUID();
  const fileName = safeFileName(input.fileName);
  const storagePath = `${input.userId}/${input.projectId}/${assetId}-${fileName}`;
  const contentSha256=await sha256Hex(input.bytes);
  const upload = await client.storage.from(BUCKET).upload(storagePath,input.bytes,{
    contentType:input.mimeType,upsert:false,cacheControl:"3600"
  });
  if(upload.error) throw new Error("Could not save the deliverable to private project storage: "+upload.error.message);

  let projectAssetId: string | null = null;
  try {
    const assetInsert = await client.from("nyx_project_assets").insert({
      id:assetId,project_id:input.projectId,user_id:input.userId,studio_id:input.studioId,
      asset_type:input.kind,storage_bucket:BUCKET,storage_path:storagePath,file_name:fileName,
      mime_type:input.mimeType,size_bytes:input.bytes.byteLength,
      metadata:{...(input.metadata||{}),nyxBrainVersion:NYX_BRAIN_VERSION,runId:input.runId,operationId:input.operationId,contentSha256}
    }).select("id").single();
    if(assetInsert.error) throw new Error("Project asset record could not be saved: "+assetInsert.error.message);
    projectAssetId=assetInsert.data.id;
    if(!projectAssetId) throw new Error("Project asset record did not return its saved identifier.");

    const downloadBlob = await client.storage.from(BUCKET).download(storagePath);
    if(downloadBlob.error || !downloadBlob.data) throw new Error("NYX could not read the saved deliverable back from storage.");
    if(downloadBlob.data.size !== input.bytes.byteLength) throw new Error("Saved deliverable size does not match the original output.");
    const readbackBytes=new Uint8Array(await downloadBlob.data.arrayBuffer());
    const readbackSha256=await sha256Hex(readbackBytes);
    if(readbackSha256!==contentSha256)throw new Error("Saved deliverable content does not match the original output hash.");

    const verifiedAt = new Date().toISOString();
    const pendingChecks = input.metadata?.playbackVerificationStatus==="pending_browser_decode"
      ? [{name:"browser_playback",passed:false,detail:"The saved video still requires browser decode and seek verification."}]
      : [];
    const verification = {
      passed:true,
      complete:pendingChecks.length===0,
      checks:[...input.verificationChecks,{name:"storage_readback",passed:true,detail:"Saved object was reopened; byte size and SHA-256 content hash matched."}],
      pendingChecks,
      verifiedAt
    };
    const manifest = await client.from("nyx_brain_deliverables").insert({
      run_id:input.runId,operation_id:persistedOperationId,project_asset_id:projectAssetId,user_id:input.userId,
      studio_id:input.studioId,deliverable_kind:input.kind,title:input.title,
      mime_type:input.mimeType,storage_bucket:BUCKET,storage_path:storagePath,
      byte_size:input.bytes.byteLength,provenance:input.provenance,verification,
      preview_metadata:{supported:canPreview(input.mimeType)},
      import_metadata:{mimeType:input.mimeType,fileName},
      download_metadata:{fileName,verified:true}
    });
    if(manifest.error) throw new Error("Deliverable manifest could not be saved: "+manifest.error.message);

    const preview = canPreview(input.mimeType)
      ? await client.storage.from(BUCKET).createSignedUrl(storagePath,SIGNED_URL_TTL_SECONDS)
      : null;
    const downloadLink = await client.storage.from(BUCKET).createSignedUrl(storagePath,SIGNED_URL_TTL_SECONDS,{download:fileName});
    if(downloadLink.error || !downloadLink.data?.signedUrl) throw new Error("The saved file has no working download link.");
    if(preview && (preview.error || !preview.data?.signedUrl)) throw new Error("The saved file has no working preview link.");
    const asset:VerifiedAsset={
      id:projectAssetId,ownerUserId:input.userId,projectId:input.projectId,kind:input.kind,
      title:input.title,mimeType:input.mimeType,storagePath,byteSize:input.bytes.byteLength,
      metadata:input.metadata||{},provenance:input.provenance,
      verification
    };
    return {
      asset,previewUrl:preview?.data?.signedUrl || null,
      downloadUrl:downloadLink.data.signedUrl,
      expiresAt:new Date(Date.now()+SIGNED_URL_TTL_SECONDS*1000).toISOString(),
      import:{storageBucket:BUCKET,storagePath,mimeType:input.mimeType,byteSize:input.bytes.byteLength}
    };
  } catch(error) {
    if(projectAssetId) await client.from("nyx_brain_deliverables").delete().eq("project_asset_id",projectAssetId).eq("user_id",input.userId);
    if(projectAssetId) await client.from("nyx_project_assets").delete().eq("id",projectAssetId).eq("user_id",input.userId);
    await client.storage.from(BUCKET).remove([storagePath]);
    throw error;
  }
}


export type ImportableMediaKind = "video" | "image" | "audio";
const MEDIA_HOST_ALLOWED = (hostname:string) => {
  const host=hostname.toLowerCase().replace(/\\.$/,"");
  return host==="upload.wikimedia.org" || host==="archive.org" || host.endsWith(".archive.org");
};

function mediaUrlAllowed(value:string):URL|null{
  try{
    const url=new URL(value);
    if(url.protocol!=="https:"||url.username||url.password||!MEDIA_HOST_ALLOWED(url.hostname))return null;
    return url;
  }catch{return null;}
}

function sniffMedia(bytes:Uint8Array):{kind:ImportableMediaKind;mimeType:string;extension:string}|null{
  const ascii=(start:number,length:number)=>String.fromCharCode(...bytes.slice(start,start+length));
  if(bytes.length>=12&&ascii(4,4)==="ftyp"&&/avif|avis/.test(ascii(8,4)))return {kind:"image",mimeType:"image/avif",extension:"avif"};
  if(bytes.length>=12&&ascii(4,4)==="ftyp"){
    const brand=ascii(8,4);
    return {kind:"video",mimeType:brand==="qt  "?"video/quicktime":"video/mp4",extension:brand==="qt  "?"mov":"mp4"};
  }
  if(bytes.length>=4&&bytes[0]===0x1a&&bytes[1]===0x45&&bytes[2]===0xdf&&bytes[3]===0xa3)return {kind:"video",mimeType:"video/webm",extension:"webm"};
  if(bytes.length>=4&&ascii(0,4)==="OggS")return {kind:"audio",mimeType:"audio/ogg",extension:"ogg"};
  if(bytes.length>=3&&ascii(0,3)==="ID3")return {kind:"audio",mimeType:"audio/mpeg",extension:"mp3"};
  if(bytes.length>=4&&ascii(0,4)==="fLaC")return {kind:"audio",mimeType:"audio/flac",extension:"flac"};
  if(bytes.length>=12&&ascii(0,4)==="RIFF"&&ascii(8,4)==="WAVE")return {kind:"audio",mimeType:"audio/wav",extension:"wav"};
  if(bytes.length>=12&&ascii(0,4)==="RIFF"&&ascii(8,4)==="WEBP")return {kind:"image",mimeType:"image/webp",extension:"webp"};
  if(bytes.length>=8&&bytes[0]===0x89&&ascii(1,3)==="PNG")return {kind:"image",mimeType:"image/png",extension:"png"};
  if(bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)return {kind:"image",mimeType:"image/jpeg",extension:"jpg"};
  if(bytes.length>=6&&(ascii(0,6)==="GIF87a"||ascii(0,6)==="GIF89a"))return {kind:"image",mimeType:"image/gif",extension:"gif"};
  if(bytes.length>=12&&ascii(4,4)==="ftyp"&&/avif|avis/.test(ascii(8,4)))return {kind:"image",mimeType:"image/avif",extension:"avif"};
  return null;
}

async function readMediaBody(response:Response,maxBytes:number):Promise<Uint8Array>{
  const declared=Number(response.headers.get("content-length")||0);
  if(declared>maxBytes)throw new Error("The source media exceeds NYX's 50 MB project asset limit.");
  if(!response.body)throw new Error("The source did not return a downloadable media body.");
  const reader=response.body.getReader();
  const chunks:Uint8Array[]=[];let total=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.byteLength;
      if(total>maxBytes){await reader.cancel();throw new Error("The source media exceeds NYX's 50 MB project asset limit.");}
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  if(!total)throw new Error("The source media file is empty.");
  const bytes=new Uint8Array(total);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  return bytes;
}

/** Download only catalogue-approved media hosts; validate every redirect and actual file signature. */
export async function fetchVerifiedMediaBytes(
  rawUrl:string,expectedKind:ImportableMediaKind,
  fetcher:typeof fetch=fetch
):Promise<{bytes:Uint8Array;mimeType:string;extension:string;finalUrl:string}>{
  let current=mediaUrlAllowed(rawUrl);
  if(!current)throw new Error("NYX can import media only from verified Wikimedia Commons or Internet Archive file hosts. Other catalogue results may be used as references but cannot be imported by this connector.");
  let response:Response|undefined;
  for(let redirects=0;redirects<=4;redirects++){
    response=await fetcher(current.href,{method:"GET",redirect:"manual",signal:AbortSignal.timeout(45000),headers:{Accept:"video/*,image/*,audio/*,application/octet-stream"}});
    if([301,302,303,307,308].includes(response.status)){
      const location=response.headers.get("location");
      await response.body?.cancel();
      if(!location||redirects===4)throw new Error("The media host returned an invalid or excessive redirect chain.");
      current=mediaUrlAllowed(new URL(location,current).href);
      if(!current)throw new Error("The media redirect left NYX's approved media hosts.");
      continue;
    }
    break;
  }
  if(!response||!response.ok)throw new Error("The media host refused the download (HTTP "+(response?.status||0)+").");
  const bytes=await readMediaBody(response,MAX_BYTES);
  const detected=sniffMedia(bytes);
  if(!detected||detected.kind!==expectedKind)throw new Error("The downloaded file signature does not match the requested "+expectedKind+" media.");
  const declared=(response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
  if(declared&&!["application/octet-stream","binary/octet-stream"].includes(declared)&&
     declared!==detected.mimeType&&!(detected.kind==="video"&&declared==="application/x-matroska")){
    throw new Error("The source MIME type does not match the actual media file signature.");
  }
  return {bytes,mimeType:detected.mimeType,extension:detected.extension,finalUrl:current.href};
}

/**
 * Imports real source bytes into the creator's private NYX project library.
 * Video playback is deliberately marked pending: a browser must decode and
 * seek the saved object before NYX may call the video fully verified.
 */
export async function importDiscoveredMedia(client:any,input:{
  userId:string;projectId:string;runId:string;operationId:string;studioId:StudioId;
  kind:ImportableMediaKind;source:InspectedSource;
}):Promise<AssetDelivery>{
  const directUrl=input.source.mediaFileUrl;
  if(!directUrl)throw new Error("The discovered source has no direct media-file URL; NYX will not import a webpage or player page.");
  const fetched=await fetchVerifiedMediaBytes(directUrl,input.kind);
  const license=input.source.rights.license||"Not established";
  const rightsVerified=input.source.rights.status==="verified";
  const fileName=(input.source.title||"nyx-imported-media").replace(/\\.[a-z0-9]{2,5}$/i,"").slice(0,70)+"."+fetched.extension;
  return saveVerifiedAsset(client,{
    userId:input.userId,projectId:input.projectId,runId:input.runId,
    operationId:input.operationId,studioId:input.studioId,kind:input.kind,
    title:input.source.title,fileName,mimeType:fetched.mimeType,bytes:fetched.bytes,
    metadata:{
      importedFrom:"nyx-brain-research-discovery",
      sourceUrl:input.source.url,sourceFileUrl:fetched.finalUrl,
      sourceTitle:input.source.title,sourcePublisher:input.source.publisher||input.source.domain,
      sourceCreator:input.source.author||null,license,licenseUrl:input.source.rights.licenseUrl||null,
      attribution:input.source.rights.attribution||input.source.title,
      reuseStatus:rightsVerified?"catalogue-licence-identified":"permission-not-established",
      privateDraftOnly:!rightsVerified,
      durationSeconds:input.source.mediaMetadata?.durationSeconds||null,
      expectedDurationSeconds:input.source.mediaMetadata?.durationSeconds||null,
      width:input.source.mediaMetadata?.width||null,height:input.source.mediaMetadata?.height||null,
      playbackVerificationStatus:input.kind==="video"?"pending_browser_decode":"not_required_for_video",
      playbackVerified:false
    },
    provenance:{
      sourceOperationId:input.operationId,studioId:input.studioId,sourceType:"imported",
      sourceUrl:input.source.url,license,attribution:input.source.rights.attribution||input.source.title,
      checks:["catalogue_source_inspected","direct_media_file_downloaded","file_signature_verified","rights_status_disclosed"]
    },
    verificationChecks:[
      {name:"catalogue_source_inspected",passed:input.source.inspected,detail:"The source catalogue record was inspected before import."},
      {name:"direct_media_file",passed:true,detail:"A direct media file was downloaded, not a webpage or embedded player."},
      {name:"file_signature",passed:true,detail:"The downloaded file signature matches "+fetched.mimeType+"."},
      {name:"source_rights_disclosed",passed:true,detail:rightsVerified?"Catalogue licence metadata was identified; publication conditions still apply.":"Reuse permission is not established; saved as private draft/reference only."}
    ]
  });
}
