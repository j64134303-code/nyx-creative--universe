import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const temp=mkdtempSync(join(tmpdir(),"nyx-voice-input-"));
const bundle=join(temp,"voice-input.mjs");
execFileSync("npx",["esbuild","supabase/functions/nyx-brain/voice-input.ts","--bundle","--format=esm","--platform=node","--outfile="+bundle],{stdio:"pipe"});
const {transcribeVoiceAttachments}=await import(pathToFileURL(bundle).href);

function client({size=16}={}){
 const bytes=new Uint8Array(size);
 return {storage:{from:bucket=>({download:async path=>{
  assert.equal(bucket,"nyx-chat-attachments");assert.equal(path,"user-1/conversation-1/voice.webm");
  return {data:new Blob([bytes],{type:"audio/webm"}),error:null};
 }})}};
}
const attachment={name:"voice.webm",mimeType:"audio/webm",kind:"audio",bucket:"nyx-chat-attachments",path:"user-1/conversation-1/voice.webm"};

test("voice notes are downloaded from private owner storage and transcribed before Brain planning",async()=>{
 let called=false;
 const result=await transcribeVoiceAttachments(client(),"user-1",[attachment],{
  apiKey:"test-key",fetcher:async(url,options)=>{
   called=true;assert.equal(url,"https://api.groq.com/openai/v1/audio/transcriptions");
   assert.equal(options.headers.Authorization,"Bearer test-key");
   assert.equal(options.body.get("model"),"whisper-large-v3-turbo");
   assert.equal(options.body.get("response_format"),"json");
   return new Response(JSON.stringify({text:"Find a one minute video of Amboseli elephants."}),{status:200});
  }
 });
 assert.equal(called,true);
 assert.match(result.transcript,/Amboseli elephants/);
 assert.equal(result.files.length,1);
});

test("voice notes cannot be fetched from another user's storage path",async()=>{
 let called=false;
 await assert.rejects(()=>transcribeVoiceAttachments(client(),"user-2",[attachment],{
  apiKey:"test-key",fetcher:async()=>{called=true;return new Response("{}");}
 }),/verify ownership/);
 assert.equal(called,false);
});

test("voice transcription reports provider throttling rather than inventing a transcript",async()=>{
 await assert.rejects(()=>transcribeVoiceAttachments(client(),"user-1",[attachment],{
  apiKey:"test-key",fetcher:async()=>new Response("rate limited",{status:429})
 }),error=>error.code==="VOICE_TRANSCRIPTION_RATE_LIMIT");
});

test("typed requests do not invoke speech transcription",async()=>{
 const result=await transcribeVoiceAttachments(client(),"user-1",[],{apiKey:""});
 assert.deepEqual(result,{transcript:"",files:[]});
});

rmSync(temp,{recursive:true,force:true});
