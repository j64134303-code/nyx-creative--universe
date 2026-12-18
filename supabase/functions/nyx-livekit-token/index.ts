import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { AccessToken } from "npm:livekit-server-sdk@2.15.0";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const livekitUrl = Deno.env.get("LIVEKIT_URL") ?? "";
const livekitApiKey = Deno.env.get("LIVEKIT_API_KEY") ?? "";
const livekitApiSecret = Deno.env.get("LIVEKIT_API_SECRET") ?? "";
const authClient = createClient(supabaseUrl, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
const allowedOrigins = new Set(["https://nyx-creative--universe.pages.dev", "https://nyx-creative-universe.pages.dev"]);
function corsHeaders(origin: string | null) {
  const allowed = Boolean(origin && (allowedOrigins.has(origin) || /^https:\/\/[a-z0-9-]+\.nyx-creative--universe\.pages\.dev$/i.test(origin)));
  return {
    "Access-Control-Allow-Origin": allowed && origin ? origin : "https://nyx-creative--universe.pages.dev",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Cache-Control": "no-store"
  };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const cors = corsHeaders(origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ error: "METHOD_NOT_ALLOWED" }, { status: 405, headers: cors });
  const allowedOrigin = !origin || allowedOrigins.has(origin) || /^https:\/\/[a-z0-9-]+\.nyx-creative--universe\.pages\.dev$/i.test(origin);
  if (!allowedOrigin) return Response.json({ error: "ORIGIN_NOT_ALLOWED" }, { status: 403, headers: cors });
  if (!supabaseUrl || !anonKey || !serviceKey || !livekitUrl || !livekitApiKey || !livekitApiSecret) {
    return Response.json({ error: "LIVEKIT_SERVER_NOT_CONFIGURED" }, { status: 503, headers: cors });
  }

  const accessToken = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!accessToken) return Response.json({ error: "AUTHENTICATION_REQUIRED" }, { status: 401, headers: cors });
  const { data: auth, error: authError } = await authClient.auth.getUser(accessToken);
  if (authError || !auth.user) return Response.json({ error: "INVALID_SESSION" }, { status: 401, headers: cors });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return Response.json({ error: "INVALID_JSON" }, { status: 400, headers: cors }); }
  const roomCode = String(body.roomCode || "").trim().toUpperCase();
  const role = body.role === "publisher" ? "publisher" : "viewer";
  if (!/^[A-Z0-9]{5,12}$/.test(roomCode)) return Response.json({ error: "INVALID_ROOM_CODE" }, { status: 400, headers: cors });

  const { data: snapshot, error: roomError } = await admin.rpc("nyx_game_room_snapshot", {
    p_room_code: roomCode,
    p_user_id: auth.user.id
  });
  if (roomError || !snapshot?.roomId) return Response.json({ error: "ROOM_MEMBERSHIP_REQUIRED" }, { status: 403, headers: cors });
  if (role === "publisher" && snapshot.hostId !== auth.user.id) {
    return Response.json({ error: "HOST_ONLY_BROADCAST" }, { status: 403, headers: cors });
  }

  try {
    const token = new AccessToken(livekitApiKey, livekitApiSecret, { identity: auth.user.id, ttl: "10m" });
    token.addGrant({ roomJoin: true, room: roomCode, canPublish: role === "publisher", canSubscribe: true, canPublishData: false });
    const jwt = await token.toJwt();
    return Response.json({ url: livekitUrl, token: jwt, room: roomCode, role, expiresInSeconds: 600 }, { headers: cors });
  } catch (error) {
    console.error("Unable to issue LiveKit token", error);
    return Response.json({ error: "LIVEKIT_TOKEN_ISSUE_FAILED" }, { status: 500, headers: cors });
  }
});
