import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read=path=>readFileSync(path,"utf8");
const workspace=read("src/studios/StudioWorkspace.jsx");
const engine=read("src/studios/StudioEngine.js");
const retrieval=read("src/studios/VideoRetrievalEngine.jsx");

test("Brain mode routes chat through nyx-brain and does not fall through to nyx-core on errors",()=>{
 const brainBranch=engine.indexOf('if (import.meta.env.VITE_NYX_BRAIN_ENABLED === "true")');
 const brainInvoke=engine.indexOf('supabase.functions.invoke("nyx-brain"',brainBranch);
 const brainThrow=engine.indexOf('throw new Error("NYX Brain request failed:',brainInvoke);
 const legacyInvoke=engine.indexOf('supabase.functions.invoke(\n    "nyx-core"',brainBranch);
 assert.ok(brainBranch>=0&&brainInvoke>brainBranch&&brainThrow>brainInvoke&&legacyInvoke>brainThrow);
 assert.ok(engine.slice(brainThrow,legacyInvoke).includes("return {"));
});

test("Film workspace gates every direct legacy-core route when Brain mode is enabled",()=>{
 const legacyCalls=[...workspace.matchAll(/functions\.invoke\("nyx-core"/g)];
 assert.ok(legacyCalls.length>=2,"Expected legacy-only feature routes to remain available behind guards.");
 assert.match(workspace,/directMediaSearch\s*=\s*import\.meta\.env\.VITE_NYX_BRAIN_ENABLED\s*!==\s*"true"/);
 assert.match(workspace,/isRunwayConnectionQuestion\s*&&\s*import\.meta\.env\.VITE_NYX_BRAIN_ENABLED\s*!==\s*"true"/);
 assert.match(workspace,/onGenerateNarration=\{import\.meta\.env\.VITE_NYX_BRAIN_ENABLED\s*===\s*"true"\s*\?\s*undefined/);
 assert.match(workspace,/onTranscribeMedia=\{import\.meta\.env\.VITE_NYX_BRAIN_ENABLED\s*===\s*"true"\s*\?\s*undefined/);
 assert.match(workspace,/onSearchMusic=\{import\.meta\.env\.VITE_NYX_BRAIN_ENABLED\s*===\s*"true"\s*\?\s*undefined/);
 assert.match(workspace,/onAnalyzeShots=\{import\.meta\.env\.VITE_NYX_BRAIN_ENABLED\s*===\s*"true"\s*\?\s*undefined/);
});

test("Video Retrieval does not mount its legacy importer in Brain mode",()=>{
 assert.match(workspace,/VITE_NYX_BRAIN_ENABLED\s*!==\s*"true"\s*&&\s*<FilmWorkspaceErrorBoundary label="Footage retrieval">/);
 assert.match(retrieval,/if\s*\(projectId\s*&&\s*!brainEnabled\)\s*\{/);
 const guard=retrieval.indexOf('if (brainEnabled) { setError("Use NYX chat to find and import footage.');
 const importCall=retrieval.indexOf("await importResearchMedia(",guard);
 assert.ok(guard>=0&&importCall>guard);
 assert.match(retrieval,/disabled=\{brainEnabled\s*\|\|/);
});

test("paid legacy video generation is not mounted while Brain owns Film execution",()=>{
 assert.match(workspace,/studioId === "film"\s*&&\s*filmVideoRequest\s*&&\s*import\.meta\.env\.VITE_NYX_BRAIN_ENABLED\s*!==\s*"true"\s*&&\s*\(/);
});
