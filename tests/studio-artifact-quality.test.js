import test from "node:test";
import assert from "node:assert/strict";
import { inspectStudioArtifactFile } from "../src/studios/StudioArtifactQuality.js";
function wav(){const b=new Uint8Array(48),v=new DataView(b.buffer);const s=(o,t)=>{for(let i=0;i<t.length;i++)b[o+i]=t.charCodeAt(i)};s(0,"RIFF");v.setUint32(4,40,true);s(8,"WAVE");s(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);s(36,"data");v.setUint32(40,4,true);return new File([b],"test.wav",{type:"audio/wav"});}
test("WAV assets must contain a valid RIFF/WAVE data chunk",async()=>{const result=await inspectStudioArtifactFile(wav(),"audio",{});assert.equal(result.valid,true);assert.equal(result.evidence.sampleRate,8000);});
test("empty assets are rejected before upload",async()=>{const result=await inspectStudioArtifactFile(new File([],"empty.txt",{type:"text/plain"}),"books",{});assert.equal(result.valid,false);assert.equal(result.errors[0],"empty_file");});
test("game exports must contain canvas, animation loop and input controls",async()=>{const file=new File(['<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><canvas style="touch-action:none"></canvas><script>requestAnimationFrame(loop);addEventListener("keydown",move)</script></body></html>'],"game.html",{type:"text/html"});const result=await inspectStudioArtifactFile(file,"games",{});assert.equal(result.valid,true);});
test("incomplete game HTML is rejected",async()=>{const file=new File(["<html><body>not a game</body></html>"],"game.html",{type:"text/html"});const result=await inspectStudioArtifactFile(file,"games",{});assert.equal(result.valid,false);});
test("research reports without verified publisher sources remain reference-only",async()=>{const file=new File(["# Report\nCandidate links only."],"report.md",{type:"text/markdown"});const result=await inspectStudioArtifactFile(file,"research",{sourceCount:4,verifiedSourceCount:0});assert.equal(result.valid,true);assert.equal(result.status,"reference_only");});

test("voice WAVs require the actual narration script metadata",async()=>{
 const result=await inspectStudioArtifactFile(wav(),"voice",{});
 assert.equal(result.valid,false);assert.equal(result.errors[0],"voice_script_missing");
});
test("audiobook chapter WAVs require ordered chapter identity",async()=>{
 const result=await inspectStudioArtifactFile(wav(),"audiobooks",{deliverableType:"audiobook-chapter-wav",chapterTitle:"Chapter One",chapterIndex:0});
 assert.equal(result.valid,true);
});
test("EPUB exports require a ZIP package, EPUB mimetype and chapter metadata",async()=>{
 const body=new TextEncoder().encode("mimetypeapplication/epub+zip");
 const bytes=new Uint8Array([0x50,0x4b,0x03,0x04,...body]);
 const file=new File([bytes],"book.epub",{type:"application/epub+zip"});
 const result=await inspectStudioArtifactFile(file,"books",{chapterCount:2});
 assert.equal(result.valid,true);
});
test("marketing drafts require audience, objective, platform, posts and CTA",async()=>{
 const file=new File(["# Campaign\\nObjective: awareness\\nAudience: readers\\nCall to action: Join now"],"campaign.md",{type:"text/markdown"});
 const metadata={campaignName:"Launch",platforms:["Instagram"],postCount:1};
 assert.equal((await inspectStudioArtifactFile(file,"marketing",metadata)).valid,true);
 assert.equal((await inspectStudioArtifactFile(new File(["# Campaign"],"bad.md",{type:"text/markdown"}),"marketing",metadata)).valid,false);
});
test("verified research claims must have matching source URLs",async()=>{
 const file=new File(["# Research\\nVerified source."],"research.md",{type:"text/markdown"});
 const result=await inspectStudioArtifactFile(file,"research",{sourceCount:1,verifiedSourceCount:1});
 assert.equal(result.valid,false);assert.equal(result.errors[0],"verified_research_source_urls_missing");
});

test("research reports become handoff-verified only after inspected source URLs and reuse status are recorded", async () => {
 const file = new File(["# Research\nhttps://publisher-one.example/story\nReuse status: unknown; do not reuse media.\nhttps://publisher-two.example/report\nReuse status: CC BY."], "research.md", { type: "text/markdown" });
 const result = await inspectStudioArtifactFile(file, "research", {
  sourceCount: 2, verifiedSourceCount: 2, independentInspectedPublisherCount: 2,
  reuseStatusRecorded: true
 });
 assert.equal(result.valid, true);
 assert.equal(result.status, "verified");
 assert.equal(result.evidence.claimsTraceable, true);
 assert.equal(result.evidence.reuseStatusRecorded, true);
});

test("research without a recorded reuse status remains reference-only", async () => {
 const file = new File(["# Research\nhttps://publisher.example/story"], "research.md", { type: "text/markdown" });
 const result = await inspectStudioArtifactFile(file, "research", {
  sourceCount: 1, verifiedSourceCount: 1, independentInspectedPublisherCount: 1,
  reuseStatusRecorded: false
 });
 assert.equal(result.valid, true);
 assert.equal(result.status, "reference_only");
 assert.equal(result.evidence.reuseStatusRecorded, false);
});

test("research reports remain reference-only when the independent publisher threshold is not met", async () => {
 const file = new File([
  "# Research\nhttps://publisher-one.example/story\nReuse status: unknown.\nhttps://publisher-two.example/report\nReuse status: unknown.\nhttps://publisher-three.example/item\nReuse status: unknown."
 ], "research.md", { type: "text/markdown" });
 const result = await inspectStudioArtifactFile(file, "research", {
  sourceCount: 3, verifiedSourceCount: 3, independentInspectedPublisherCount: 2,
  requiredIndependentSourceCount: 3, reuseStatusRecorded: true
 });
 assert.equal(result.valid, true);
 assert.equal(result.status, "reference_only");
 assert.equal(result.evidence.claimsTraceable, false);
 assert.equal(result.evidence.independentPublisherCount, 2);
 assert.equal(result.evidence.requiredIndependentPublisherCount, 3);
});
