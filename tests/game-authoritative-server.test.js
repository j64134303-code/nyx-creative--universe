import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("online player inputs pass through a server-side authoritative movement transaction",async()=>{
 const migration=await readFile(new URL("../supabase/migrations/20261218173943_nyx_game_authoritative_player_state.sql",import.meta.url),"utf8");
 const server=await readFile(new URL("../supabase/functions/nyx-game-server/index.ts",import.meta.url),"utf8");
 assert.match(migration,/create table if not exists public\.nyx_game_room_player_state/);
 assert.match(migration,/create or replace function public\.nyx_game_room_simulate_input/);
 assert.match(migration,/create or replace function public\.nyx_game_room_snapshot/);
 assert.match(migration,/left join public\.nyx_game_room_player_state/);
 assert.match(migration,/p\.last_input_sequence<>p_sequence/);
 assert.match(migration,/least\(0\.1,greatest\(0\.016/);
 assert.match(migration,/jsonb_typeof\(p_input->'keys'\)='array'/);
 assert.match(server,/nyx_game_room_simulate_input/);
 assert.match(server,/nyx_game_room_snapshot/);
 assert.match(server,/publish\(roomId, "game-state", authoritative\)/);
});
test("authoritative state is subscribed, forwarded to the 3D frame and reconciled",async()=>{
 const transport=await readFile(new URL("../src/studios/GameMultiplayerTransport.js",import.meta.url),"utf8");
 const workspace=await readFile(new URL("../src/studios/GameProductionWorkspace.jsx",import.meta.url),"utf8");
 const engine=await readFile(new URL("../src/studios/Game3DEngine.js",import.meta.url),"utf8");
 assert.match(transport,/event: "game-state"/);
 assert.match(transport,/message\.data\?\.roomId && \["create", "join"\]\.includes\(message\.action\)/);
 assert.match(transport,/restoringRoom/);
 assert.match(transport,/ownPlayer\?\.lastInputSequence/);
 assert.match(workspace,/NYX_GAME_REMOTE_STATE/);
 assert.match(engine,/NYX_GAME_REMOTE_STATE/);
 assert.match(engine,/runtime\.movePlayer\(x-player\.x,z-player\.z\)/);
});


test("online room actions wait for a single authenticated socket and reconnect safely", async () => {
  const transport = await readFile(new URL("../src/studios/GameMultiplayerTransport.js", import.meta.url), "utf8");
  assert.match(transport, /let connectPromise = null/);
  assert.match(transport, /WebSocket\.CONNECTING, WebSocket\.OPEN/);
  assert.match(transport, /async function createRoom[\s\S]*?await connect\(\)/);
  assert.match(transport, /async function joinRoom[\s\S]*?await connect\(\)/);
  assert.match(transport, /async function getState\(\) \{ await connect\(\)/);
  assert.match(transport, /GAME_SERVER_CONNECTION_LOST/);
});

test("game server health routing uses the platform URL constructor without shadowing it", async () => {
 const server = await readFile(new URL("../supabase/functions/nyx-game-server/index.ts", import.meta.url), "utf8");
 assert.match(server, /const SUPABASE_URL = Deno\.env\.get\("SUPABASE_URL"\)/);
 assert.match(server, /new URL\(req\.url\)\.pathname\.endsWith\("\/health"\)/);
 assert.doesNotMatch(server, /const URL = Deno\.env\.get/);
});
