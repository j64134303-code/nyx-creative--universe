import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../../supabase/functions/nyx-livekit-token/index.ts", import.meta.url), "utf8");

test("LiveKit token endpoint validates Supabase identity and room membership", () => {
  assert.match(source, /authClient\.auth\.getUser\(accessToken\)/);
  assert.match(source, /nyx_game_room_snapshot/);
  assert.match(source, /ROOM_MEMBERSHIP_REQUIRED/);
});

test("only the NYX game room host can receive publisher permission", () => {
  assert.match(source, /role === "publisher" && snapshot\.hostId !== auth\.user\.id/);
  assert.match(source, /canPublish: role === "publisher"/);
  assert.match(source, /canSubscribe: true/);
});

test("LiveKit API secret is read only from server environment", () => {
  assert.match(source, /Deno\.env\.get\("LIVEKIT_API_SECRET"\)/);
  assert.doesNotMatch(source, /VITE_NYX_LIVEKIT_API_SECRET/);
  assert.match(source, /Cache-Control/);
});
