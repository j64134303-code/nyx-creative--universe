import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("authenticated game server permits the room chat action handled below", async () => {
  const source = await readFile(new URL("../supabase/functions/nyx-game-server/index.ts", import.meta.url), "utf8");
  assert.match(source, /\["start",\s*"leave",\s*"input",\s*"state",\s*"signal",\s*"chat"\]\.includes\(action\)/);
  assert.match(source, /if \(action === "chat"\)/);
  assert.match(source, /CHAT_RATE_LIMITED/);
  assert.match(source, /publish\(roomId, "stream-chat"/);
  assert.match(source, /"room-chat"/);
});
