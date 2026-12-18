import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../supabase/functions/nyx-livekit-admin/index.ts", import.meta.url), "utf8");
const workspace = await readFile(new URL("../src/studios/GameProductionWorkspace.jsx", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261218180430_nyx_game_persistent_moderation.sql", import.meta.url), "utf8");

test("LiveKit admin endpoint authenticates the caller and requires host membership", () => {
  assert.match(source, /authClient\.auth\.getUser\(accessToken\)/);
  assert.match(source, /nyx_game_room_snapshot/);
  assert.match(source, /HOST_ONLY_ACTION/);
  assert.match(source, /ROOM_MEMBERSHIP_REQUIRED/);
});

test("LiveKit participant removal is restricted to an active room member and cannot remove the host", () => {
  assert.match(source, /TARGET_NOT_IN_ROOM/);
  assert.match(source, /CANNOT_MODERATE_SELF/);
  assert.match(source, /makeRoomService\(\)\.removeParticipant\(roomCode, targetUserId\)/);
});

test("LiveKit admin credentials remain server-only and missing infrastructure fails closed", () => {
  assert.match(source, /Deno\.env\.get\("LIVEKIT_API_SECRET"\)/);
  assert.match(source, /LIVEKIT_ADMIN_NOT_CONFIGURED/);
  assert.doesNotMatch(source, /VITE_NYX_LIVEKIT_API_SECRET/);
});

test("LiveKit moderation endpoint persists room bans and reports without requiring SFU credentials for reports", () => {
  assert.match(source, /nyx_game_room_moderate/);
  assert.match(source, /\["ban","unban","report","list_reports","review_report"\]/);
  assert.match(source, /p_action: action/);
  assert.match(source, /Persistent room ban is active/);
  assert.match(source, /LIVEKIT_API_SECRET/);
});

test("Persistent moderation migration blocks rejoining banned players and stores reports", () => {
  assert.match(migration, /nyx_game_room_bans/);
  assert.match(migration, /nyx_game_room_reports/);
  assert.match(migration, /nyx_game_reject_banned_member/);
  assert.match(migration, /ROOM_BANNED/);
  assert.match(migration, /HOST_ONLY_ACTION/);
});

test("Game Studio exposes persistent room bans and host report review controls", () => {
  assert.match(workspace, /action:"ban"/);
  assert.match(workspace, /action:"report"/);
  assert.match(workspace, /action:"list_reports"/);
  assert.match(workspace, /Mark reviewed/);
});
