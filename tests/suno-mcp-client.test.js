import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { generateSunoSong } from "../src/studios/SunoMcpClient.js";
if (!globalThis.crypto) globalThis.crypto = webcrypto;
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


test("Suno custom-lyrics generation maps to the official audio-create and audio-wait schemas", async () => {
  const calls = [];
  const tools = [
    {
      name: "audio-create",
      inputSchema: {
        properties: {
          lyrics: { type: "string" }, title: { type: "string" },
          style: { type: "string" }, instrumental: { type: "boolean" },
          duration: { type: "integer" }, vocal_gender: { type: "string" },
          idempotency_key: { type: "string" }
        },
        required: ["lyrics", "idempotency_key"]
      }
    },
    {
      name: "audio-wait",
      inputSchema: { properties: { ids: { type: "array" }, until: { type: "string" } }, required: [] }
    }
  ];
  const client = {
    async listTools() { return { tools }; },
    async callTool(call) {
      calls.push(call);
      if (call.name === "audio-create") {
        return { structuredContent: { clip_ids: ["clip-one", "clip-two"] } };
      }
      return {
        structuredContent: {
          clips: [
            { id: "clip-one", title: "Take One", song_url: "https://suno.com/song/one", status: "complete" },
            { id: "clip-two", title: "Take Two", song_url: "https://suno.com/song/two", status: "complete" }
          ]
        }
      };
    }
  };

  const result = await generateSunoSong(client, {
    title: "A Small Beginning",
    lyrics: "[Verse]\\nA new day begins.",
    style: "afrobeat, warm, expressive vocals",
    durationSeconds: 150,
    vocalGender: "female"
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].name, "audio-create");
  assert.equal(calls[0].arguments.lyrics, "[Verse]\\nA new day begins.");
  assert.equal(calls[0].arguments.style, "afrobeat, warm, expressive vocals");
  assert.equal(calls[0].arguments.instrumental, false);
  assert.equal(calls[0].arguments.duration, 150);
  assert.equal(calls[0].arguments.vocal_gender, "female");
  assert.ok(calls[0].arguments.idempotency_key);
  assert.equal(calls[1].name, "audio-wait");
  assert.deepEqual(calls[1].arguments.ids, ["clip-one", "clip-two"]);
  assert.equal(calls[1].arguments.until, "complete");
  assert.equal(result.songs.length, 2);
  assert.equal(result.songs[0].song_url, "https://suno.com/song/one");
  assert.equal(result.waitError, null);
});

test("Suno generation keeps clip IDs when the first status check fails", async () => {
  let createCalls = 0;
  const tools = [
    { name: "audio-create", inputSchema: { properties: { lyrics: { type: "string" }, idempotency_key: { type: "string" } }, required: ["lyrics", "idempotency_key"] } },
    { name: "audio-wait", inputSchema: { properties: { ids: { type: "array" }, until: { type: "string" } }, required: [] } }
  ];
  const client = {
    async listTools() { return { tools }; },
    async callTool(call) {
      if (call.name === "audio-create") { createCalls++; return { structuredContent: { clip_ids: ["pending-clip"] } }; }
      throw new Error("Temporary status read failure");
    }
  };
  const result = await generateSunoSong(client, { lyrics: "Original lyrics" });
  assert.equal(createCalls, 1);
  assert.deepEqual(result.ids, ["pending-clip"]);
  assert.match(result.waitError, /Temporary status read failure/);
});
