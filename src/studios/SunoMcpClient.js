import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { supabase, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "../lib/supabase.js";

export const SUNO_MCP_URL = "https://api.suno.com/mcp";
const STORAGE_PREFIX = "nyx.suno.mcp.v1.";

function readStored(key) {
  try {
    const value = sessionStorage.getItem(STORAGE_PREFIX + key);
    return value ? JSON.parse(value) : undefined;
  } catch {
    return undefined;
  }
}

function writeStored(key, value) {
  try { sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value)); }
  catch { throw new Error("NYX could not securely keep the temporary Suno sign-in state in this browser tab."); }
}

function removeStored() {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(STORAGE_PREFIX)) sessionStorage.removeItem(key);
    }
  } catch { /* session storage may be unavailable */ }
}

export function readPendingSunoIds() {
  const ids = readStored("pending-ids");
  return Array.isArray(ids) ? ids : [];
}

export function savePendingSunoIds(ids) {
  writeStored("pending-ids", Array.isArray(ids) ? ids : []);
}

export function clearPendingSunoIds() {
  try { sessionStorage.removeItem(STORAGE_PREFIX + "pending-ids"); }
  catch { /* session storage may be unavailable */ }
}

class SunoOAuthProvider {
  constructor(popup = null) {
    this.popup = popup;
    this.lastState = readStored("state") || "";
    this.redirectUrl = "https://nyx-creative--universe.pages.dev/suno-callback.html";
    this.clientMetadataUrl = "https://nyx-creative--universe.pages.dev/suno-oauth-client.json";
    this.clientMetadata = {
      client_name: "NYX Creative Universe",
      redirect_uris: [this.redirectUrl],
      response_types: ["code"],
      grant_types: ["authorization_code", "refresh_token"],
      token_endpoint_auth_method: "none",
      application_type: "web"
    };
  }

  clientInformation(context) {
    return context?.issuer ? readStored("client:" + context.issuer) : undefined;
  }

  saveClientInformation(information, context) {
    if (context?.issuer) writeStored("client:" + context.issuer, information);
  }

  tokens(context) {
    const issuerKey = context?.issuer ? "tokens:" + context.issuer : "tokens";
    return readStored(issuerKey) || readStored("tokens");
  }
  saveTokens(tokens, context) {
    if (context?.issuer) writeStored("tokens:" + context.issuer, tokens);
    writeStored("tokens", tokens);
  }

  state() {
    this.lastState = crypto.randomUUID();
    writeStored("state", this.lastState);
    return this.lastState;
  }

  saveDiscoveryState(state) { writeStored("discovery", state); }
  discoveryState() { return readStored("discovery"); }
  saveAuthorizationServerUrl(url) { writeStored("authorization-server-url", url); }
  authorizationServerUrl() { return readStored("authorization-server-url"); }
  saveResourceUrl(url) { writeStored("resource-url", url); }
  resourceUrl() { return readStored("resource-url"); }

  saveCodeVerifier(verifier) { writeStored("code-verifier", verifier); }
  codeVerifier() {
    const verifier = readStored("code-verifier");
    if (!verifier) throw new Error("The Suno sign-in verifier is missing. Please reconnect Suno.");
    return verifier;
  }

  redirectToAuthorization(url) {
    if (!this.popup || this.popup.closed) throw new Error("The Suno sign-in window was closed before authorization finished.");
    this.popup.location.replace(url.toString());
  }
}

async function sunoProxyFetch(input, init) {
  const request = new Request(input, init);
  const { data, error } = await supabase.auth.getSession();
  const accessToken = data?.session?.access_token;
  if (error || !accessToken) throw new Error("Sign in to NYX before connecting Suno.");

  const method = request.method.toUpperCase();
  const body = method === "GET" || method === "HEAD" ? null : await request.text();
  const proxyResponse = await fetch(SUPABASE_URL + "/functions/v1/nyx-suno-proxy", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + accessToken,
      apikey: SUPABASE_PUBLISHABLE_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      url: request.url,
      method,
      headers: Object.fromEntries(request.headers.entries()),
      body
    })
  });
  return proxyResponse;
}

function makeClient() {
  return new Client(
    { name: "NYX Creative Universe", version: "1.0.0" },
    { versionNegotiation: { mode: "auto" } }
  );
}

function makeTransport(provider) {
  return new StreamableHTTPClientTransport(new URL(SUNO_MCP_URL), {
    authProvider: provider,
    fetch: sunoProxyFetch
  });
}

export async function connectSunoMcp(popup = null) {
  const provider = new SunoOAuthProvider(popup);
  const client = makeClient();
  const transport = makeTransport(provider);
  try {
    await client.connect(transport);
    return { provider, client, transport, connected: true, authRequired: false };
  } catch (error) {
    const name = String(error?.name || error?.constructor?.name || "");
    if (/UnauthorizedError/i.test(name) || /401|authorization required/i.test(String(error?.message || ""))) {
      return { provider, client, transport, connected: false, authRequired: true };
    }
    throw error;
  }
}

export async function finishSunoMcpAuthorization(session, callbackSearch) {
  if (!session?.provider || !session?.transport || !session?.client) {
    throw new Error("The NYX Suno sign-in session is no longer available. Start Connect Suno again.");
  }
  const params = new URLSearchParams(callbackSearch || "");
  if (params.has("error")) throw new Error("Suno authorization was not completed. Please try connecting again.");
  if (!params.get("code") || params.get("state") !== session.provider.lastState) {
    throw new Error("Suno authorization state did not match. For your security, NYX stopped the connection.");
  }
  await session.transport.finishAuth(params);
  await session.client.close().catch(() => {});
  const client = makeClient();
  const transport = makeTransport(session.provider);
  await client.connect(transport);
  return { ...session, client, transport, connected: true, authRequired: false };
}

export async function reconnectSunoMcp() {
  if (!readStored("tokens")) return null;
  const provider = new SunoOAuthProvider(null);
  const client = makeClient();
  const transport = makeTransport(provider);
  await client.connect(transport);
  return { provider, client, transport, connected: true, authRequired: false };
}

export async function disconnectSunoMcp(session) {
  await session?.client?.close?.().catch(() => {});
  removeStored();
}

export function unpackSunoToolResult(result) {
  if (result?.isError) {
    const message = (result.content || []).filter(item => item.type === "text").map(item => item.text).join("\n");
    throw new Error(message || "Suno reported that the request failed.");
  }
  if (result?.structuredContent && typeof result.structuredContent === "object") return result.structuredContent;
  const textParts = (result?.content || []).filter(item => item.type === "text").map(item => item.text || "");
  for (const part of textParts) {
    try { return JSON.parse(part); } catch { /* try the next text block */ }
  }
  return { text: textParts.join("\n"), content: result?.content || [] };
}

export async function listSunoTools(client) {
  const result = await client.listTools();
  return result?.tools || [];
}

function findTool(tools, stem) {
  const normalized = stem.toLowerCase().replace(/_/g, "-");
  return tools.find(tool => String(tool.name || "").toLowerCase().replace(/_/g, "-") === normalized);
}

function assignIfSupported(args, properties, candidates, value) {
  const name = candidates.find(candidate => Object.prototype.hasOwnProperty.call(properties, candidate));
  if (name && value !== undefined && value !== null && value !== "") args[name] = value;
  return name;
}

export async function getSunoAccountUsage(client) {
  const tools = await listSunoTools(client);
  const tool = findTool(tools, "account-usage");
  if (!tool) throw new Error("The connected Suno server does not expose account usage.");
  return unpackSunoToolResult(await client.callTool({ name: tool.name, arguments: {} }));
}

export async function waitForSunoSongs(client, ids) {
  const tools = await listSunoTools(client);
  const waitTool = findTool(tools, "audio-wait");
  if (!waitTool) throw new Error("The connected Suno account does not expose audio-wait.");
  const properties = waitTool.inputSchema?.properties || {};
  const required = waitTool.inputSchema?.required || [];
  const args = {};
  assignIfSupported(args, properties, ["ids", "clip_ids", "clipIds"], ids);
  assignIfSupported(args, properties, ["until"], "complete");
  const missing = required.filter(name => args[name] === undefined);
  if (missing.length) throw new Error("NYX cannot safely wait for Suno because required fields are not mapped: " + missing.join(", ") + ".");
  const waited = unpackSunoToolResult(await client.callTool({ name: waitTool.name, arguments: args }));
  const rawSongs = waited.clips || waited.songs || waited.results || waited.items ||
    waited.data?.clips || waited.data?.songs ||
    (Array.isArray(waited) ? waited : (waited.song_url || waited.songUrl || waited.audio_url ? [waited] : []));
  const songs = Array.isArray(rawSongs) ? rawSongs : Object.values(rawSongs || {});
  return { waited, songs };
}

export async function generateSunoSong(client, { title, lyrics, style, durationSeconds, vocalGender }) {
  const tools = await listSunoTools(client);
  const createTool = findTool(tools, "audio-create");
  const waitTool = findTool(tools, "audio-wait");
  if (!createTool || !waitTool) throw new Error("The connected Suno account is missing audio-create or audio-wait.");

  const properties = createTool.inputSchema?.properties || {};
  const required = createTool.inputSchema?.required || [];
  const args = {};
  const lyricsField = assignIfSupported(args, properties, ["lyrics"], lyrics);
  if (!lyricsField) throw new Error("Suno's connected tool does not expose custom lyrics, so NYX stopped rather than generate the wrong words.");
  assignIfSupported(args, properties, ["title"], title);
  const styleField = ["style", "style_prompt", "stylePrompt", "tags"].find(name =>
    Object.prototype.hasOwnProperty.call(properties, name)
  );
  if (styleField && style) {
    args[styleField] = properties[styleField]?.type === "array"
      ? style.split(",").map(value => value.trim()).filter(Boolean)
      : style;
  }
  assignIfSupported(args, properties, ["instrumental"], false);
  assignIfSupported(args, properties, ["custom_mode", "customMode"], true);
  assignIfSupported(args, properties, ["idempotency_key", "idempotencyKey"], crypto.randomUUID());
  assignIfSupported(args, properties, ["duration_seconds", "durationSeconds", "duration"], durationSeconds);
  assignIfSupported(args, properties, ["vocal_gender", "vocalGender"], vocalGender);

  const missing = required.filter(name => args[name] === undefined);
  if (missing.length) throw new Error("NYX cannot safely call Suno because required fields are not mapped: " + missing.join(", ") + ".");

  const created = unpackSunoToolResult(await client.callTool({ name: createTool.name, arguments: args }));
  const creationData = created.data || created.result || created;
  const rawIds = creationData.clip_ids || creationData.clipIds || creationData.ids ||
    (Array.isArray(creationData.clips) ? creationData.clips.map(clip => clip.id || clip.clip_id).filter(Boolean) : []);
  const ids = Array.isArray(rawIds) ? rawIds : [rawIds].filter(Boolean);
  if (!ids.length) throw new Error("Suno accepted the request but did not return song IDs. Check your Suno library before retrying.");

  try {
    const { waited, songs } = await waitForSunoSongs(client, ids);
    return { ids, created, waited, songs, waitError: null };
  } catch (error) {
    return { ids, created, waited: { status: "pending" }, songs: [], waitError: error?.message || "Suno status check is still pending." };
  }
}

export function clearSunoSession() {
  removeStored();
}
