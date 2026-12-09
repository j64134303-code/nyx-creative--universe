import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { splitNarrationText } from "../src/studios/AudiobookStudioEngine.js";

test("audiobook text is split into provider-safe chunks without dropping words",()=>{
 const source=("A complete sentence with useful narration. ").repeat(170)+"A final sentence.";
 const parts=splitNarrationText(source,2800);
 assert.ok(parts.length>1);
 assert.ok(parts.every(part=>part.length<=2800));
 assert.equal(parts.join(" ").replace(/\s+/g," ").trim(),source.replace(/\s+/g," ").trim());
});

test("long unbroken narration text is bounded safely",()=>{
 const source="x".repeat(6500);
 const parts=splitNarrationText(source,2800);
 assert.deepEqual(parts.map(part=>part.length),[2800,2800,900]);
});

test("manual and chat audiobook production share chunking and transient provider retries",()=>{
 const workspace=readFileSync(new URL("../src/studios/AudiobookProductionWorkspace.jsx",import.meta.url),"utf8");
 assert.match(workspace,/splitNarrationText\(chapter\.text,2800\)/);
 assert.match(workspace,/splitNarrationText\(text,2800\)/);
 assert.match(workspace,/attempt<3/);
 assert.match(workspace,/\[429,500,502,503,504\]/);
 assert.match(workspace,/900\*Math\.pow\(2,attempt\)/);
});
