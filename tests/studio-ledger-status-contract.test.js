import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const ledgerStatuses = ["planned", "dispatched", "succeeded", "failed", "skipped", "superseded"];

test("database ledger constraint accepts every status emitted by the shared supervisor", async () => {
  const migration = await readFile(new URL("../supabase/migrations/20261222000100_allow_superseded_studio_execution_status.sql", import.meta.url), "utf8");
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  for (const status of ledgerStatuses) {
    assert.match(migration, new RegExp("'" + status + "'::text"), "database must accept " + status);
  }
  assert.match(workspace, /status:\s*"superseded"/, "semantic replanning must retain its superseded ledger state");
});


test("studio ledger claims cannot hold the execution queue indefinitely after an HTTP response", async () => {
  const workspace = await readFile(new URL("../src/studios/StudioWorkspace.jsx", import.meta.url), "utf8");
  assert.match(workspace, /const claimTimeoutPromise = new Promise\(resolve =>/);
  assert.match(workspace, /claimAbortController\.abort\(\)/);
  assert.match(workspace, /resolveClaimTimeout\(\{[\s\S]*Ledger claim timed out after 15000ms/);
  assert.match(workspace, /Promise\.race\(\[claimRequest, claimTimeoutPromise\]\)/);
  assert.match(workspace, /window\.clearTimeout\(claimTimeoutId\)/);
});
