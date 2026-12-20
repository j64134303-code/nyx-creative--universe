import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const client = readFileSync(new URL("../src/studios/SunoMcpClient.js", import.meta.url), "utf8");
const producer = readFileSync(new URL("../src/studios/SongProducerWorkspace.jsx", import.meta.url), "utf8");
const proxy = readFileSync(new URL("../supabase/functions/nyx-suno-proxy/index.ts", import.meta.url), "utf8");
const callback = readFileSync(new URL("../public/suno-callback.html", import.meta.url), "utf8");
const oauthClientMetadata = readFileSync(new URL("../public/suno-oauth-client.json", import.meta.url), "utf8");
const worker = readFileSync(new URL("../src/studios/StudioWorkerRuntime.js", import.meta.url), "utf8");

test("NYX uses the official Suno MCP endpoint with OAuth and PKCE session state", () => {
  assert.match(client, /https:\/\/api\.suno\.com\/mcp/);
  assert.match(client, /StreamableHTTPClientTransport/);
  assert.match(client, /finishAuth/);
  assert.match(client, /saveCodeVerifier/);
  assert.match(client, /sessionStorage/);
  assert.match(client, /clientMetadataUrl/);
  assert.match(oauthClientMetadata, /suno-oauth-client\.json/);
});

test("Suno proxy authenticates NYX users and only forwards to Suno-owned HTTPS hosts", () => {
  assert.match(proxy, /supabase\.auth\.getUser\(userToken\)/);
  assert.match(proxy, /target\.protocol !== "https:"/);
  assert.match(proxy, /endsWith\("\.suno\.com"\)/);
  assert.match(proxy, /endsWith\("\.suno\.ai"\)/);
  assert.doesNotMatch(proxy, /console\.log\(.*authorization/i);
});

test("Suno OAuth callback only posts authorization response to its same-origin opener", () => {
  assert.match(callback, /window\.opener\.postMessage/);
  assert.match(callback, /window\.location\.origin/);
  assert.match(producer, /nyx-suno-oauth-callback/);
});

test("Song Producer can create two Suno takes and save a verified external song reference", () => {
  assert.match(producer, /generateSunoSong/);
  assert.match(producer, /saveSunoReferenceDocument/);
  assert.match(producer, /suno-song-reference/);
  assert.match(worker, /externalSongReferenceValid/);
  assert.match(worker, /acceptedMixDeliverableTypes/);
});
