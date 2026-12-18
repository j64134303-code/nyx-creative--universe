import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { RoomServiceClient } from "npm:livekit-server-sdk@2.15.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const LIVEKIT_URL = Deno.env.get("LIVEKIT_URL") ?? "";
const LIVEKIT_API_KEY = Deno.env.get("LIVEKIT_API_KEY") ?? "";
const LIVEKIT_API_SECRET = Deno.env.get("LIVEKIT_API_SECRET") ?? "";
const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const authClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

function originAllowed(origin: string | null) {
  return !origin || origin === "https://nyx-creative--universe.pages.dev" ||
    origin === "https://nyx-creative-universe.pages.dev" ||
    /^https:\/\/[a-z0-9-]+\.nyx-creative--universe\.pages\.dev$/i.test(origin);
}
function corsHeaders(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && originAllowed(origin) ? origin : "https://nyx-creative--universe.pages.dev",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Cache-Control": "no-store"
  };
}
function json(data: unknown, status = 200, origin: string | null = null) {
  return Response.json(data, { status, headers: corsHeaders(origin) });
}
function validRoomCode(value: string) { return /^[A-Z0-9]{5,12}$/.test(value); }
function makeRoomService() {
  const httpUrl = LIVEKIT_URL.replace(/^wss:/i, "https:").replace(/^ws:/i, "http:");
  return new RoomServiceClient(httpUrl, LIVEKIT_API_KEY, LIVEKIT_API_SECRET);
}

Deno.serve(async req => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return originAllowed(origin) ? new Response("ok", { headers: corsHeaders(origin) }) : json({ error: "ORIGIN_NOT_ALLOWED" }, 403, origin);
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405, origin);
  if (!originAllowed(origin)) return json({ error: "ORIGIN_NOT_ALLOWED" }, 403, origin);
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) return json({ error: "SUPABASE_CONFIGURATION_MISSING" }, 503, origin);

  const authorization = req.headers.get("authorization") || "";
  const accessToken = authorization.replace(/^Bearer\s+/i, "").trim();
  if (!accessToken) return json({ error: "AUTH_REQUIRED" }, 401, origin);
  const { data: auth, error: authError } = await authClient.auth.getUser(accessToken);
  if (authError || !auth.user) return json({ error: "INVALID_SESSION" }, 401, origin);

  let body: Record<string, unknown>;
  try {
    const value = await req.json();
    body = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch { return json({ error: "INVALID_JSON" }, 400, origin); }

  const action = String(body.action || "");
  const roomCode = String(body.roomCode || "").trim().toUpperCase();
  const targetUserId = String(body.targetUserId || "").trim();
  const reason = String(body.reason || body.detail || "").slice(0, 500);
  if (!validRoomCode(roomCode)) return json({ error: "INVALID_ROOM_CODE" }, 400, origin);
  if (["ban","unban","remove","report"].includes(action) && !/^[0-9a-f-]{36}$/i.test(targetUserId)) return json({ error: "INVALID_TARGET_USER" }, 400, origin);
  if (targetUserId === auth.user.id) return json({ error: "CANNOT_MODERATE_SELF" }, 400, origin);

  if (["ban","unban","report","list_reports","review_report"].includes(action)) {
    const { data, error } = await admin.rpc("nyx_game_room_moderate", {
      p_action: action,
      p_room_code: roomCode,
      p_actor_user_id: auth.user.id,
      p_target_user_id: targetUserId || null,
      p_reason: action === "review_report" ? String(body.reportId || "") : reason
    });
    if (error) {
      const status = error.message?.includes("HOST_ONLY_ACTION") || error.message?.includes("ROOM_MEMBERSHIP_REQUIRED") ? 403 : error.message?.includes("NOT_FOUND") ? 404 : 400;
      return json({ error: error.message || "MODERATION_FAILED" }, status, origin);
    }
    if (action !== "ban") return json(data, 200, origin);
    if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
      return json({ ...data, removedFromSfu: false, note: "Persistent room ban is active; live SFU disconnection awaits server credentials." }, 200, origin);
    }
    try {
      await makeRoomService().removeParticipant(roomCode, targetUserId);
      return json({ ...data, removedFromSfu: true }, 200, origin);
    } catch {
      return json({ ...data, removedFromSfu: false, note: "Persistent room ban is active; SFU disconnection could not be confirmed." }, 200, origin);
    }
  }

  if (action !== "remove") return json({ error: "UNSUPPORTED_ACTION" }, 400, origin);
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) return json({ error: "LIVEKIT_ADMIN_NOT_CONFIGURED" }, 503, origin);
  const { data: snapshot, error: snapshotError } = await admin.rpc("nyx_game_room_snapshot", {
    p_room_code: roomCode,
    p_user_id: auth.user.id
  });
  if (snapshotError || !snapshot) return json({ error: "ROOM_MEMBERSHIP_REQUIRED" }, 403, origin);
  if (String(snapshot.hostId || snapshot.host_user_id || "") !== auth.user.id) return json({ error: "HOST_ONLY_ACTION" }, 403, origin);
  const players = Array.isArray(snapshot.players) ? snapshot.players : [];
  if (!players.some((player: Record<string, unknown>) => String(player.userId || player.user_id || "") === targetUserId)) return json({ error: "TARGET_NOT_IN_ROOM" }, 404, origin);
  try {
    await makeRoomService().removeParticipant(roomCode, targetUserId);
    return json({ success: true, action: "removed", roomCode, targetUserId }, 200, origin);
  } catch {
    return json({ error: "LIVEKIT_REMOVE_FAILED" }, 502, origin);
  }
});
