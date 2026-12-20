import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const PUBLISHABLE_KEY_CONFIG = (() => {
  try { return JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}"); }
  catch { return {}; }
})();
const PUBLISHABLE_KEY_ENV = String(PUBLISHABLE_KEY_CONFIG.default || "");
const SUPABASE_KEY = Deno.env.get("SUPABASE_ANON_KEY") ||
  Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ||
  (PUBLISHABLE_KEY_ENV ? Deno.env.get(PUBLISHABLE_KEY_ENV) : "") || "";

function isAllowedOrigin(origin: string) {
  return origin === "https://nyx-creative--universe.pages.dev" ||
    origin.endsWith(".nyx-creative--universe.pages.dev") ||
    origin === "http://localhost:5173";
}

function corsHeaders(origin: string) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Expose-Headers": "content-type, www-authenticate, mcp-session-id, mcp-protocol-version, cache-control, retry-after, location",
    "Vary": "Origin"
  };
}

function jsonResponse(status: number, message: string, cors: Record<string, string>) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...cors, "Content-Type": "application/json" }
  });
}

const FORWARDED_REQUEST_HEADERS = new Set([
  "accept", "authorization", "content-type", "mcp-protocol-version",
  "mcp-session-id", "last-event-id", "cache-control", "user-agent"
]);

const EXPOSED_RESPONSE_HEADERS = [
  "content-type", "www-authenticate", "mcp-session-id",
  "mcp-protocol-version", "cache-control", "retry-after",
  "location", "content-disposition"
];

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin") || "";
  if (!isAllowedOrigin(origin)) {
    return jsonResponse(403, "This NYX origin is not allowed to use the Suno connector.", corsHeaders(origin || "null"));
  }
  const cors = corsHeaders(origin);

  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return jsonResponse(405, "Use POST for the authenticated Suno proxy.", cors);

  const supabaseKey = SUPABASE_KEY || request.headers.get("apikey") || "";
  if (!SUPABASE_URL || !supabaseKey) return jsonResponse(500, "NYX Supabase authentication is not configured.", cors);
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.toLowerCase().startsWith("bearer ")) return jsonResponse(401, "Sign in to NYX before using Suno.", cors);

  const supabase = createClient(SUPABASE_URL, supabaseKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const userToken = authorization.replace(/^Bearer\s+/i, "");
  const { data: userData, error: userError } = await supabase.auth.getUser(userToken);
  if (userError || !userData?.user?.id) return jsonResponse(401, "Your NYX session is not valid. Sign in again.", cors);

  let payload: { url?: string; method?: string; headers?: Record<string, string>; body?: string | null };
  try {
    payload = await request.json();
  } catch {
    return jsonResponse(400, "The Suno proxy request was not valid JSON.", cors);
  }

  let target: URL;
  try { target = new URL(String(payload.url || "")); }
  catch { return jsonResponse(400, "The Suno request URL is invalid.", cors); }

  const host = target.hostname.toLowerCase();
  const allowedHost = host === "suno.com" || host.endsWith(".suno.com") ||
    host === "suno.ai" || host.endsWith(".suno.ai");
  if (target.protocol !== "https:" || !allowedHost || target.username || target.password) {
    return jsonResponse(403, "NYX only proxies secure Suno-owned endpoints.", cors);
  }

  const method = String(payload.method || "GET").toUpperCase();
  if (!["GET", "POST", "DELETE", "HEAD"].includes(method)) {
    return jsonResponse(405, "That upstream method is not supported.", cors);
  }

  const body = typeof payload.body === "string" ? payload.body : null;
  if (body && body.length > 2_000_000) return jsonResponse(413, "The Suno request is larger than NYX allows.", cors);

  const upstreamHeaders = new Headers();
  for (const [key, value] of Object.entries(payload.headers || {})) {
    if (FORWARDED_REQUEST_HEADERS.has(key.toLowerCase()) && typeof value === "string") {
      upstreamHeaders.set(key, value);
    }
  }

  try {
    const upstream = await fetch(target.toString(), {
      method,
      headers: upstreamHeaders,
      body: ["GET", "HEAD", "DELETE"].includes(method) ? undefined : body
    });
    const responseHeaders = new Headers(cors);
    for (const name of EXPOSED_RESPONSE_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders
    });
  } catch {
    return jsonResponse(502, "NYX could not reach the official Suno MCP service.", cors);
  }
});
