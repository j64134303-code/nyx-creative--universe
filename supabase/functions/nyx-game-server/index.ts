import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const corsHeaders = { "Access-Control-Allow-Origin": "https://nyx-creative--universe.pages.dev", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Vary": "Origin" };

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const admin = createClient(SUPABASE_URL, SERVICE, { auth: { autoRefreshToken: false, persistSession: false } });
const authClient = createClient(SUPABASE_URL, ANON, { auth: { autoRefreshToken: false, persistSession: false } });
const encoder = new TextEncoder();
const MAX_FRAME_BYTES = 4096;

function send(socket: WebSocket, value: unknown) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value));
}
function fail(message: string, status = 400) {
  return new Response(message, { status });
}
function roomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, b => alphabet[b % alphabet.length]).join("");
}
async function publish(roomId: string, event: string, payload: unknown) {
  const channel = admin.channel("nyx-game:" + roomId, { config: { private: true } });
  try {
    const result = await channel.httpSend(event, payload);
    if (result !== "ok") console.warn("Realtime broadcast was not acknowledged", result);
  } finally {
    await admin.removeChannel(channel);
  }
}
function safeJson(data: unknown) {
  return data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : {};
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method === "GET" && new URL(req.url).pathname.endsWith("/health")) {
    return Response.json({ success: true, service: "nyx-game-server", status: "active", protocol: "nyx-game-v1", capabilities: ["authenticated-rooms", "persistent-membership", "private-realtime-broadcast", "validated-input-relay", "room-chat", "server-authoritative-player-movement"] }, { headers: { "Cache-Control": "no-store" } });
  }
  if (!SUPABASE_URL || !ANON || !SERVICE) return fail("Game server configuration is incomplete.", 503);
  const origin = req.headers.get("origin");
  const originAllowed = !origin || origin === "https://nyx-creative--universe.pages.dev" || origin === "https://nyx-creative-universe.pages.dev" || /^https:\/\/[a-z0-9-]+\.nyx-creative--universe\.pages\.dev$/i.test(origin);
  if (!originAllowed) return fail("Origin is not allowed.", 403);
  if ((req.headers.get("upgrade") || "").toLowerCase() !== "websocket") return fail("WebSocket upgrade required.", 426);

  // Browser WebSockets cannot set Authorization headers. Carry the short-lived
  // Supabase access token in a dedicated subprotocol and validate it here.
  const requestedProtocols = (req.headers.get("sec-websocket-protocol") || "").split(",").map(v => v.trim()).filter(Boolean);
  const jwtProtocol = requestedProtocols.find(v => v.startsWith("nyx-jwt."));
  const token = jwtProtocol?.slice("nyx-jwt.".length);
  if (!token) return fail("Sign in to NYX before connecting.", 401);
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return fail("Invalid or expired NYX session.", 401);

  const { socket, response } = Deno.upgradeWebSocket(req, { protocol: "nyx-game-v1", idleTimeout: 0 });
  let roomId: string | null = null;
  let roomCodeValue: string | null = null;
  let lastChatAt = 0;
  let closedResolve!: () => void;
  const closed = new Promise<void>(resolve => { closedResolve = resolve; });
  // @ts-ignore Supabase Edge Runtime keeps the worker alive for the socket lifetime.
  EdgeRuntime.waitUntil(closed);

  socket.onopen = () => send(socket, { type: "connected", protocol: "nyx-game-v1", userId: auth.user.id });
  socket.onmessage = async (message) => {
    let requestId: string | null = null;
    try {
      if (typeof message.data !== "string" || encoder.encode(message.data).byteLength > MAX_FRAME_BYTES) {
        send(socket, { type: "error", code: "FRAME_TOO_LARGE" }); return;
      }
      const msg = safeJson(JSON.parse(message.data));
      requestId = typeof msg.requestId === "string" ? msg.requestId : null;
      const action = String(msg.action || "");
      const payload = safeJson(msg.payload);
      let result: any;

      if (action === "create") {
        if (roomId) throw new Error("ALREADY_IN_ROOM");
        const code = roomCode();
        const config = safeJson(payload.config);
        const { data, error } = await admin.rpc("nyx_game_room_create", {
          p_room_code: code,
          p_host_user_id: auth.user.id,
          p_title: String(payload.title || "NYX Game Room").slice(0, 100),
          p_config: config
        });
        if (error) throw new Error(error.message);
        result = data;
        roomId = String(data.roomId);
        roomCodeValue = code;
        await publish(roomId, "room-created", { roomId, roomCode: code, hostId: auth.user.id, revision: data.revision });
      } else if (action === "join") {
        if (roomId) throw new Error("ALREADY_IN_ROOM");
        const code = String(payload.roomCode || "").toUpperCase();
        const { data, error } = await admin.rpc("nyx_game_room_action", {
          p_action: "join", p_room_code: code, p_user_id: auth.user.id,
          p_payload: { role: payload.role === "spectator" ? "spectator" : "player", displayName: String(payload.displayName || "Player").slice(0, 40) }
        });
        if (error) throw new Error(error.message);
        result = data;
        roomId = String(data.roomId);
        roomCodeValue = code;
        if (data.event) await publish(roomId, "room-event", data.event);
      } else {
        if (!roomId || !roomCodeValue) throw new Error("JOIN_OR_CREATE_ROOM_FIRST");
        if (!["start", "leave", "input", "state", "signal", "chat"].includes(action)) throw new Error("UNKNOWN_ACTION");
        if (action === "signal") {
          const targetUserId = String(payload.targetUserId || "");
          const signal = safeJson(payload.signal);
          if (!targetUserId || targetUserId === auth.user.id || JSON.stringify(signal).length > 12000) throw new Error("INVALID_STREAM_SIGNAL");
          await publish(roomId, "stream-signal", { fromUserId: auth.user.id, targetUserId, signal });
          result = { delivered: true };
        } else if (action === "state") {
          const { data, error } = await admin.rpc("nyx_game_room_snapshot", {
            p_room_code: roomCodeValue,
            p_user_id: auth.user.id
          });
          if (error) throw new Error(error.message);
          result = data;
        } else if (action === "chat") {
          const text = String(payload.text || "").replace(/<[^>]*>/g, "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 500);
          if (!text) throw new Error("CHAT_MESSAGE_EMPTY");
          if (Date.now() - lastChatAt < 750) throw new Error("CHAT_RATE_LIMITED");
          lastChatAt = Date.now();
          result = { sent: true };
          await publish(roomId, "stream-chat", { userId: auth.user.id, text, createdAt: new Date().toISOString() });
        } else {
          const { data, error } = await admin.rpc("nyx_game_room_action", {
            p_action: action, p_room_code: roomCodeValue, p_user_id: auth.user.id,
            p_payload: action === "input" ? { sequence: payload.sequence, input: payload.input } : {}
          });
          if (error) throw new Error(error.message);
          result = data;
          if (data.event) await publish(roomId, "room-event", data.event);
          if (action === "input") {
            await publish(roomId, "game-input", data);
            const { data: authoritative, error: simulationError } = await admin.rpc("nyx_game_room_simulate_input", {
              p_room_code: roomCodeValue,
              p_user_id: auth.user.id,
              p_sequence: data.sequence,
              p_input: data.input
            });
            if (simulationError) throw new Error(simulationError.message);
            result = { ...data, authoritativeState: authoritative?.state || null };
            await publish(roomId, "game-state", authoritative);
          }
          if (action === "leave") { roomId = null; roomCodeValue = null; }
        }
      }
      send(socket, { type: "result", requestId, action, data: result });
    } catch (error) {
      const message = error instanceof Error ? error.message : "GAME_SERVER_ERROR";
      send(socket, { type: "error", requestId, code: message.slice(0, 100) });
    }
  };
  socket.onerror = () => { try { socket.close(1011, "Socket error"); } catch {} };
  socket.onclose = () => {
    if (!roomCodeValue || !roomId) { closedResolve(); return; }
    const closingRoom = roomId;
    const closingCode = roomCodeValue;
    void admin.rpc("nyx_game_room_action", { p_action: "leave", p_room_code: closingCode, p_user_id: auth.user.id, p_payload: {} })
      .then(async ({ data, error }) => { if (!error && data?.event) await publish(closingRoom, "room-event", data.event); })
      .catch(error => console.warn("Unable to mark disconnected game player", error))
      .finally(closedResolve);
  };
  return response;
});
