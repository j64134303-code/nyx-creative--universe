import test from "node:test";
import assert from "node:assert/strict";
import { applyGameEngineContractVersion } from "../supabase/functions/nyx-core/game-contract-routing.js";
import { GAME_ENGINE_CONTRACT_VERSION } from "../supabase/functions/_shared/nyx-production-contract.js";
import { readFile } from "node:fs/promises";

test("CORE stamps the canonical engine contract version onto every Games operation", () => {
  const input = {
    executionPlan: {
      operations: [
        { studioId: "games", operation: "create_game", parameters: { title: "Subway Escape" } },
        { studioId: "music", operation: "produce_song", parameters: { title: "Theme" } }
      ]
    }
  };
  const output = applyGameEngineContractVersion(input, GAME_ENGINE_CONTRACT_VERSION);
  assert.equal(output.executionPlan.operations[0].parameters.gameEngineContractVersion, GAME_ENGINE_CONTRACT_VERSION);
  assert.equal(output.executionPlan.operations[1].parameters.gameEngineContractVersion, undefined);
  assert.equal(input.executionPlan.operations[0].parameters.gameEngineContractVersion, undefined, "normalization must not mutate the parsed source object");
});

test("CORE preserves a matching game engine version and rejects stale planner versions", () => {
  const matching = {
    executionPlan: {
      operations: [{ studioId: "games", operation: "create_game", parameters: { gameEngineContractVersion: GAME_ENGINE_CONTRACT_VERSION } }]
    }
  };
  assert.equal(applyGameEngineContractVersion(matching, GAME_ENGINE_CONTRACT_VERSION).executionPlan.operations[0].parameters.gameEngineContractVersion, GAME_ENGINE_CONTRACT_VERSION);
  const stale = {
    executionPlan: {
      operations: [{ studioId: "games", operation: "create_game", parameters: { gameEngineContractVersion: GAME_ENGINE_CONTRACT_VERSION - 1 } }]
    }
  };
  assert.throws(() => applyGameEngineContractVersion(stale, GAME_ENGINE_CONTRACT_VERSION), /stale gameEngineContractVersion/);
});

test("NYX CORE runs deterministic engine contract synchronization before worker dispatch", async () => {
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.match(core, /import \{ applyGameEngineContractVersion \} from "\.\/game-contract-routing\.js"/);
  assert.match(core, /parsed = applyGameEngineContractVersion\(parsed, GAME_ENGINE_CONTRACT_VERSION\)/);
});

test("CORE planner carries executable survival requirements into game operations", async () => {
  const core = await readFile(new URL("../supabase/functions/nyx-core/index.ts", import.meta.url), "utf8");
  assert.match(core, /resource-node depletion and bounded gathering/);
  assert.match(core, /inventory-backed food and water consumption/);
  assert.match(core, /persisted day\/night cycle/);
  assert.match(core, /survival failure conditions/);
});
