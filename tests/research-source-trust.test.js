import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");

test("archive fallback candidates remain unverified when publisher search fails", () => {
  assert.ok(core.includes("Found archive candidates. These remain unverified references"));
  assert.ok(core.includes("requested: true, available: true, verified: false, saved: false,"));
  const fallback = core.slice(core.indexOf("Found archive candidates. These remain unverified references") - 180);
  assert.match(fallback, /verified: false, saved: false/);
});

test("Research exposes raw publisher page text while keeping factual verification separate", async () => {
  const workspace = await readFile(new URL("../src/studios/ResearchProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.ok(core.includes("https://api.tavily.com/extract"));
  assert.ok(core.includes("extractCandidates"));
  assert.ok(core.includes("extractedByUrl"));
  assert.match(core, /publisherPageText: pageInspected \? pageText : undefined/);
  assert.match(workspace, /source\?\.pageInspected===true/);
  assert.match(workspace, /verifiedSourceCount:0/);
  assert.match(workspace, /inspectedSourceCount/);
  assert.match(workspace, /Facts and claims still require independent corroboration/);
});

test("Research media import allows the documented Openverse Jamendo direct-file and landing-page hosts",()=>{
 assert.ok(core.includes('host === "jamendo.com" || host.endsWith(".jamendo.com")'));
 assert.match(core,/if \(!allowedHost\(fileUrl\)\)/);
 assert.match(core,/if \(!allowedHost\(pageUrl\)\)/);
});

test("universal research synthesizes inspected publisher evidence with source labels", () => {
  assert.match(core, /async function synthesizeResearchFindings/);
  assert.match(core, /Compare independent sources/);
  assert.match(core, /Publisher text inspected:/);
  assert.match(core, /research\.summary = synthesis\.summary/);
  assert.match(core, /research\.summaryProvider = synthesis\.provider/);
});

test("the original studio request returns the research synthesis without waiting for a second workspace request", () => {
  const researchStart = core.indexOf("research = await createResearchResult(true, context, client, false, true);");
  const synthesisStart = core.indexOf("const synthesis = await synthesizeResearchFindings(", researchStart);
  const responseStart = core.indexOf("## Research findings");
  assert.ok(researchStart >= 0 && synthesisStart > researchStart);
  assert.ok(responseStart > synthesisStart);
  assert.ok(core.includes("research.summary = synthesis.summary"));
  assert.ok(core.includes("research.summaryProvider = synthesis.provider"));
});

test("broad research runs independent primary-source and academic follow-up searches", () => {
  assert.match(core, /Broad research gets a second, source-diversity pass/);
  assert.match(core, /official primary sources institutional records original documents/);
  assert.match(core, /academic research independent studies historical context reputable reporting/);
  assert.match(core, /search_depth: "advanced",\s*max_results: 5/);
  assert.match(core, /seenResearchUrls/);
  assert.match(core, /!mediaOnlySearch && \(!memeSearch \|\| mixedMediaRequest\) && !imageOnlySearch && !videoOnlySearch/);
});

test("research synthesis prioritizes inspected independent domains and preserves visible source labels", async () => {
  const hub = await readFile(new URL("../src/ResearchHub.jsx", import.meta.url), "utf8");
  const workspace = await readFile(new URL("../src/studios/ResearchProductionWorkspace.jsx", import.meta.url), "utf8");
  const card = await readFile(new URL("../src/studios/MediaSourceCard.jsx", import.meta.url), "utf8");
  assert.match(core, /aInspected = a\.source\.pageInspected === true/);
  assert.match(core, /seenDomains/);
  assert.match(core, /\[S" \+ sourceNumber \+ "\]/);
  assert.match(hub, /sourceNumber=\{index \+ 1\}/);
  assert.match(workspace, /sourceNumber=\{index \+ 1\}/);
  assert.match(card, /sourceNumber/);
  assert.match(card, /Read inspected source extract/);
});

test("audio import controls and backend accept only the same reuse-cleared licence families", async () => {
  const card = await readFile(new URL("../src/studios/MediaSourceCard.jsx", import.meta.url), "utf8");
  assert.match(core, /ccby-sa3\.0/);
  assert.match(core, /ccby-sa4\.0/);
  assert.match(card, /audioReuseAllowed/);
  assert.match(card, /normalizedAudioLicense/);
  assert.doesNotMatch(card, /cc\.\?by\(\?:-sa\)\?/);
});

test("broad universal research retains every requested media family including memes audio and documents", () => {
  assert.match(core, /const broadUniversalResearch = context\.message\.includes/);
  assert.match(core, /const mixedMediaRequest = broadUniversalResearch \|\| requestedMediaKinds > 1/);
  assert.match(core, /searchInternetArchiveMedia\(context\.message, "texts"\)/);
  assert.match(core, /searchInternetArchiveMedia\(context\.message, "audio"\)/);
  assert.match(core, /commonsImageSources, \.\.\.commonsSources, \.\.\.archiveSources, \.\.\.archiveTextSources, \.\.\.archiveAudioSources/);
  assert.match(core, /!memeSearch \|\| mixedMediaRequest \|\| source\.isMeme === true/);
  assert.match(core, /\["image", "video", "audio", "document"\]/);
});

test("broad research adds an independent counter-evidence pass and retries transient search failures", () => {
  assert.match(core, /independent fact checking conflicting evidence limitations counterarguments and recent developments/);
  assert.match(core, /response\.status === 429 \|\| response\.status >= 500/);
  assert.match(core, /signal: AbortSignal\.timeout\(9000\)/);
  assert.match(core, /retrying a lighter request/);
});

test("media discovery retains subject-search candidates when metadata or location evidence is incomplete", () => {
  assert.match(core, /Returned by a subject-focused Commons image search/);
  assert.match(core, /Commons search candidate; metadata contains related terms/);
  assert.match(core, /Returned by a subject-focused Commons video search/);
  assert.match(core, /Filming location not established by catalogue metadata/);
  assert.match(core, /verified: Boolean\(contentEvidence && kenyaRelevant && actionMatches\)/);
  assert.doesNotMatch(core, /if \(!contentEvidence \|\| !kenyaRelevant \|\| !actionMatches \|\| !descriptionUrl/);
});

test("research synthesis source labels stay aligned with visible result order", () => {
  assert.match(core, /sources\.sort\(\(a, b\) => a\.sourceNumber - b\.sourceNumber\)/);
  assert.match(core, /Keep citation numbers aligned with the source cards shown in the workspace/);
});

test("single-family document and audio requests reach their archive searches", () => {
  assert.match(core, /const documentSearch = \/\\b\(documents\?/);
  assert.match(core, /const audioSearch = \/\\b\(audio/);
  assert.match(core, /documentSearch \|\| mixedMediaRequest \? searchInternetArchiveMedia\(context\.message, "texts"\)/);
  assert.match(core, /audioSearch \|\| mixedMediaRequest \? searchInternetArchiveMedia\(context\.message, "audio"\)/);
});

test("archive video discovery retains uncertain catalogue candidates without marking them verified", () => {
  assert.match(core, /Keep subject-query candidates visible when catalogue metadata omits/);
  assert.match(core, /candidateWarnings/);
  assert.match(core, /verified: Boolean\(contentEvidence && kenyaRelevant && actionMatches\)/);
  assert.doesNotMatch(core, /if \(!contentEvidence \|\| !kenyaRelevant \|\| !actionMatches\) return null/);
});

test("explicit media imports do not require publisher article text", async () => {
  const workspace = await readFile(new URL("../src/studios/ResearchProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /const mediaCandidates=operation\.parameters\?\.importMedia===true\?candidates\.filter\(source=>source\.downloadUrl&&source\.url&&mediaKind\(source\)\)/);
  assert.match(workspace, /import endpoint separately/);
});

test("saved research reports preserve the same source labels used by AI citations", async () => {
  const workspace = await readFile(new URL("../src/studios/ResearchProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /sources\.forEach\(\(source,index\)=>/);
  assert.match(workspace, /\[S"\+\(index\+1\)\+"\]/);
});

test("full Research workspace runs focused discovery passes for every requested media family", async () => {
  const workspace = await readFile(new URL("../src/studios/ResearchProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /\{key:"research",type:""\}/);
  for (const category of ["images","videos","memes","documents","audio"]) {
    assert.match(workspace, new RegExp('key:"' + category + '",type:"' + category + '"'));
  }
  assert.match(workspace, /const worker=async\(\)=>/);
  assert.match(workspace, /Math\.min\(2,passes\.length\)/);
  assert.match(workspace, /const merged=\[\],seen=new Set\(\),categoryCounts=\{\}/);
  assert.match(workspace, /Completed \"\+successful\.length\+\"\/\"\+passes\.length/);
});

test("publisher extraction is isolated into small batches and URL-normalized", () => {
  assert.ok(core.includes("const normalizeResearchUrl = (value: unknown)"));
  assert.ok(core.includes("const extractionBatches: Record<string, unknown>[][] = []"));
  assert.ok(core.includes("extractCandidates.slice(index, index + 2)"));
  assert.ok(core.includes("Math.min(2, extractionBatches.length)"));
  assert.ok(core.includes("extractedByUrl.get(normalizeResearchUrl(item.url))"));
  assert.ok(core.includes("other batches continue"));
});

test("publisher URL canonicalization removes www and trailing slashes", () => {
  assert.ok(core.includes('url.hostname.toLowerCase().replace(/^www\\./, "")'));
  assert.ok(core.includes('url.pathname = url.pathname.replace(/\\/+$/, "")'));
});

test("shared research intelligence defines adapters for all twelve NYX studios", async () => {
  const adapters = await readFile(new URL("../src/studios/NYXResearchIntelligence.js", import.meta.url), "utf8");
  for (const studio of ["film","music","books","voice","games","marketing","characters","audio","animation","comedy","audiobooks","research"]) {
    assert.match(adapters, new RegExp(studio + ":\\{name:"));
  }
  assert.match(adapters, /export function getNYXResearchAdapter/);
});

test("research runs in the requesting studio context and synthesizes for that studio", async () => {
  assert.match(core, /body\.requestingStudioId \|\| body\.studioId/);
  assert.match(core, /studioId: requestedStudio\.id/);
  assert.match(core, /synthesizeResearchFindings\(context\.message, research, context\.studio, context\.studioContext\)/);
  assert.match(core, /Prioritise the evidence, formats, technical details, creators, places, publications and media that this studio needs/);
});

test("studio research is natural-language first and no longer asks for a media trigger category", async () => {
  const workspace = await readFile(new URL("../src/studios/ResearchProductionWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /getNYXResearchAdapter\(effectiveRequestingStudioId\)/);
  assert.match(workspace, /studioId:effectiveRequestingStudioId,requestingStudioId:effectiveRequestingStudioId/);
  assert.match(workspace, /Describe the topic in your own words/);
  assert.doesNotMatch(workspace, /Research material/);
});

test("studio research adapter context also shapes discovery queries", () => {
  assert.match(core, /Studio-specific research requirements: " \+ safeString\(body\.studioContext, 1800\)/);
  assert.match(core, /studioContext: safeString\(body\.studioContext, 1800\)/);
});


test("automatic research operations execute the real research service for the originating studio", async () => {
  const workspace = await readFile(new URL("../src/studios/ResearchProductionWorkspace.jsx", import.meta.url), "utf8");
  const studioWorkspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(studioWorkspace, /requestingStudioId: studioId/);
  assert.match(workspace, /execution\?\.requestingStudioId\|\|requestingStudioId/);
  assert.match(workspace, /action:"studio_research"/);
  assert.match(workspace, /studioId:targetStudioId,requestingStudioId:targetStudioId/);
  assert.match(workspace, /saveProjectAsset\(\{projectId,studioId:"research"/);
  assert.match(workspace, /requestingStudioId:targetStudioId/);
  assert.doesNotMatch(workspace, /const nextResults=execution\.output\?\.research/);
});


test("research recovery follows planner semantic intent rather than user-message keywords",()=>{
 const core=readFileSync(new URL("../supabase/functions/nyx-core/index.ts",import.meta.url),"utf8");
 const start=core.indexOf("const researchIntent = plannedExecution.researchRequired === true");
 const end=core.indexOf("const researchAuthorized =",start);
 assert.ok(start>=0 && end>start,"semantic research recovery block exists");
 const block=core.slice(start,end);
 assert.match(block,/plannedExecution\.researchRequired === true/);
 assert.match(block,/plannedExecution\.mode === "research"/);
 assert.doesNotMatch(block,/context\.message|\\b\(/);
 assert.match(block,/if\(researchIntent && !hasResearchOperation\)/);
});
