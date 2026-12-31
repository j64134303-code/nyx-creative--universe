import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("NYX planner requires a complete versioned 2.5D scene and real asset dependencies", async () => {
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.match(core, /2\.5D \/ ISOMETRIC GAME CONTRACT/);
  for (const requirement of ["parameters.sceneBlueprint", "parameters.assetManifest", "background, far, world and foreground", "at least 10 purposeful scene objects", "generate_character", "create_sound_effect", "do not downgrade to 2D"]) {
    assert.ok(core.includes(requirement), "Planner is missing 2.5D requirement: " + requirement);
  }
});
