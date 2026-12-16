export interface NYXUploadedAttachment {
  name?:string;
  mimeType?:string;
  kind?:string;
  bucket?:string;
  path?:string;
}

function fail(code:string,message:string):Error{
 return Object.assign(new Error(message),{code,retryable:false});
}

/** Download and transcribe private user voice notes; never trust client-supplied transcript text. */
export async function transcribeVoiceAttachments(
 client:any,userId:string,attachments:NYXUploadedAttachment[],
 options:{apiKey?:string;model?:string;fetcher?:typeof fetch}={}
):Promise<{transcript:string;files:Array<{name:string;transcript:string}>}>{
 const audio=attachments.filter(item=>item.kind==="audio"||String(item.mimeType||"").toLowerCase().startsWith("audio/"));
 if(!audio.length)return {transcript:"",files:[]};
 if(audio.length>3)throw fail("VOICE_ATTACHMENT_LIMIT","NYX can transcribe up to three voice notes in one request.");
 const apiKey=options.apiKey||(typeof Deno!=="undefined"?Deno.env.get("GROQ_API_KEY")||"":"");
 if(!apiKey)throw fail("VOICE_TRANSCRIPTION_NOT_CONFIGURED","NYX voice transcription is not configured in this runtime.");
 const model=options.model||(typeof Deno!=="undefined"?Deno.env.get("GROQ_STT_MODEL")||"whisper-large-v3-turbo":"whisper-large-v3-turbo");
 const fetcher=options.fetcher||fetch;
 const transcripts:Array<{name:string;transcript:string}>=[];
 for(const attachment of audio){
  const bucket=attachment.bucket||"nyx-chat-attachments";
  const path=String(attachment.path||"");
  if(bucket!=="nyx-chat-attachments"||!path.startsWith(userId+"/")||path.includes("..")){
   throw fail("VOICE_ATTACHMENT_OWNERSHIP_INVALID","NYX could not verify ownership of an attached voice note.");
  }
  const downloaded=await client.storage.from(bucket).download(path);
  if(downloaded.error||!downloaded.data)throw fail("VOICE_ATTACHMENT_DOWNLOAD_FAILED","NYX could not reopen the uploaded voice note from private storage.");
  const blob=downloaded.data as Blob;
  if(!blob.size||blob.size>25*1024*1024)throw fail("VOICE_ATTACHMENT_SIZE_LIMIT","Each voice note must be smaller than 25 MB for transcription.");
  const mime=String(attachment.mimeType||blob.type||"audio/webm").split(";")[0].trim().toLowerCase();
  if(!mime.startsWith("audio/"))throw fail("VOICE_ATTACHMENT_MIME_INVALID","An attached voice note has an unsupported media type.");
  const fileName=String(attachment.name||"nyx-voice-note").replace(/[^a-zA-Z0-9._-]+/g,"-").slice(0,100);
  const form=new FormData();
  form.append("file",new File([blob],fileName,{type:mime}));
  form.append("model",model);
  form.append("response_format","json");
  form.append("temperature","0");
  const response=await fetcher("https://api.groq.com/openai/v1/audio/transcriptions",{
   method:"POST",headers:{Authorization:"Bearer "+apiKey},body:form,signal:AbortSignal.timeout(60000)
  });
  if(!response.ok){
   const code=response.status===429?"VOICE_TRANSCRIPTION_RATE_LIMIT":"VOICE_TRANSCRIPTION_FAILED";
   throw fail(code,"NYX voice transcription failed (HTTP "+response.status+").");
  }
  const payload=await response.json() as {text?:string};
  const transcript=typeof payload.text==="string"?payload.text.trim():"";
  if(!transcript)throw fail("VOICE_TRANSCRIPTION_EMPTY","NYX could not recognise speech in the attached voice note.");
  transcripts.push({name:fileName,transcript});
 }
 return {transcript:transcripts.map(item=>item.transcript).join("\n\n"),files:transcripts};
}
