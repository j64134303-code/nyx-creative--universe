import type { DeliverableKind, StudioId, VerifiedAsset, AssetProvenance } from "./contracts.ts";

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

  const assetId = crypto.randomUUID();
  const fileName = safeFileName(input.fileName);
  const storagePath = `${input.userId}/${input.projectId}/${assetId}-${fileName}`;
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
      metadata:{...(input.metadata||{}),nyxBrainVersion:"2.0.0",runId:input.runId,operationId:input.operationId}
    }).select("id").single();
    if(assetInsert.error) throw new Error("Project asset record could not be saved: "+assetInsert.error.message);
    projectAssetId=assetInsert.data.id;

    const downloadBlob = await client.storage.from(BUCKET).download(storagePath);
    if(downloadBlob.error || !downloadBlob.data) throw new Error("NYX could not read the saved deliverable back from storage.");
    if(downloadBlob.data.size !== input.bytes.byteLength) throw new Error("Saved deliverable size does not match the original output.");

    const verifiedAt = new Date().toISOString();
    const verification = {
      passed:true,
      checks:[...input.verificationChecks,{name:"storage_readback",passed:true,detail:"Saved object was reopened and its byte size matched."}],
      verifiedAt
    };
    const manifest = await client.from("nyx_brain_deliverables").insert({
      run_id:input.runId,project_asset_id:projectAssetId,user_id:input.userId,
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
