import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";

const migrationDir=new URL("../supabase/migrations/",import.meta.url);
const files=readdirSync(migrationDir).filter(name=>name.startsWith("20261216000100_nyx_brain_execution"));
const schema=readFileSync(new URL("../supabase/migrations/20261216000100_nyx_brain_execution_foundation.sql",import.meta.url),"utf8");
const repository=readFileSync(new URL("../supabase/functions/nyx-brain/run-repository.ts",import.meta.url),"utf8");
const delivery=readFileSync(new URL("../supabase/functions/nyx-brain/deliverables.ts",import.meta.url),"utf8");

test("NYX Brain has one canonical migration version, not competing table layouts",()=>{
 assert.deepEqual(files,["20261216000100_nyx_brain_execution_foundation.sql"]);
});

test("canonical schema matches the run repository and media deliverable writer",()=>{
 for(const table of ["nyx_brain_runs","nyx_brain_operations","nyx_brain_events","nyx_brain_deliverables"])assert.match(schema,new RegExp("create table if not exists public\\."+table));
 for(const column of ["request_text","objective","input_data","output_contract","idempotency_key","operation_id","project_asset_id","verification","preview_metadata","download_metadata"])assert.ok(schema.includes(column),"Missing schema field: "+column);
 for(const table of ["nyx_brain_runs","nyx_brain_operations","nyx_brain_events","nyx_brain_deliverables"])assert.match(schema,new RegExp("grant [^;]+ on public\\."+table));
 assert.match(repository,/request_text:/);
 assert.match(repository,/input_data:/);
 assert.match(repository,/output_contract:/);
 assert.match(delivery,/operation_id:persistedOperationId/);
 assert.match(delivery,/operation_key",input.operationId/);
 assert.match(delivery,/project_asset_id:projectAssetId/);
});
