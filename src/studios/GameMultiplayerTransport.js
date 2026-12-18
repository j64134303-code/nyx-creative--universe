import { supabase } from "../lib/supabase.js";

const ENDPOINT = "wss://wjlhqrzaihtsuhuyqcau.supabase.co/functions/v1/nyx-game-server";

export function createGameMultiplayerTransport({ onEvent = () => {}, onStatus = () => {} } = {}) {
  let socket = null;
  let channel = null;
  let channelRoomId = "";
  let restoringRoom = false;
  let closedByUser = false;
  let retryTimer = null;
  let retryDelay = 800;
  let roomCode = "";
  let roomRole = "player";
  let sequence = 0;
  let userId = "";
  const pending = new Map();

  function status(value) { onStatus(value); }
  async function subscribeRoom(roomId, accessToken) {
    await supabase.realtime.setAuth(accessToken);
    if (channel && channelRoomId === roomId) return;
    if (channel) { await supabase.removeChannel(channel); channel = null; channelRoomId = ""; }
    channel = supabase.channel("nyx-game:" + roomId, { config: { private: true } })
      .on("broadcast", { event: "room-event" }, message => onEvent({ type: "room-event", payload: message.payload }))
      .on("broadcast", { event: "game-input" }, message => onEvent({ type: "game-input", payload: message.payload }))
      .on("broadcast", { event: "game-state" }, message => onEvent({ type: "game-state", payload: message.payload }))
      .on("broadcast", { event: "room-created" }, message => onEvent({ type: "room-created", payload: message.payload }))
      .on("broadcast", { event: "stream-signal" }, message => onEvent({ type: "stream-signal", payload: message.payload }))
      .on("broadcast", { event: "stream-chat" }, message => onEvent({ type: "stream-chat", payload: message.payload }))
      .subscribe(state => status(state === "SUBSCRIBED" ? "Online room connected" : "Realtime: " + state));
    channelRoomId = roomId;
  }
  function connectSocket() {
    if (closedByUser) return;
    supabase.auth.getSession().then(({ data, error }) => {
      const token = data?.session?.access_token;
      if (error || !token) { status("Sign in to NYX to play online."); return; }
      const ws = new WebSocket(ENDPOINT, ["nyx-game-v1", "nyx-jwt." + token]);
      socket = ws;
      ws.onopen = () => {
        retryDelay = 800;
        status("Secure game server connected");
        if (roomCode) { restoringRoom = true; sendCommand("join", { roomCode, role: roomRole, displayName: "Player" }).catch(() => { restoringRoom = false; }); }
      };
      ws.onmessage = async event => {
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message.type === "connected") { userId = message.userId || ""; onEvent(message); return; }
        if (message.type === "result" && message.requestId && pending.has(message.requestId)) {
          const task = pending.get(message.requestId);
          pending.delete(message.requestId);
          if (message.action === "state" && Array.isArray(message.data?.players)) {
            const ownPlayer = message.data.players.find(player => player.userId === userId);
            sequence = Math.max(sequence, Number(ownPlayer?.lastInputSequence) || 0);
          }
          task.resolve(message.data);
          if (message.data?.roomId && ["create", "join"].includes(message.action)) {
            roomCode = message.data.roomCode || roomCode;
            await subscribeRoom(message.data.roomId, token);
            if (restoringRoom && message.action === "join") {
              restoringRoom = false;
              sendCommand("state").then(snapshot => onEvent({ type: "room-snapshot", payload: snapshot })).catch(() => {});
            }
          }
        } else if (message.type === "error") {
          if (message.requestId && pending.has(message.requestId)) {
            pending.get(message.requestId).reject(new Error(message.code || "GAME_SERVER_ERROR"));
            pending.delete(message.requestId);
          }
          onEvent(message);
        } else onEvent(message);
      };
      ws.onerror = () => status("Game server connection error");
      ws.onclose = () => {
        if (closedByUser) return;
        status("Connection lost. Reconnecting…");
        retryTimer = setTimeout(connectSocket, retryDelay);
        retryDelay = Math.min(10000, Math.round(retryDelay * 1.8));
      };
    });
  }
  function sendCommand(action, payload = {}) {
    return new Promise((resolve, reject) => {
      if (!socket || socket.readyState !== WebSocket.OPEN) return reject(new Error("GAME_SERVER_NOT_CONNECTED"));
      const requestId = crypto.randomUUID();
      pending.set(requestId, { resolve, reject });
      socket.send(JSON.stringify({ action, payload, requestId }));
      setTimeout(() => {
        if (pending.has(requestId)) {
          pending.delete(requestId);
          reject(new Error("GAME_SERVER_TIMEOUT"));
        }
      }, 10000);
    });
  }
  function connect() {
    closedByUser = false;
    connectSocket();
  }
  async function createRoom({ title, maxPlayers = null, elastic = true, allowSpectators = true, teamCount = 2 } = {}) {
    roomRole = "player";
    const config = { maxPlayers: elastic ? null : Math.max(2, Number(maxPlayers) || 12), infrastructureCapacity: null, allowLateJoin: true, allowSpectators, teamCount };
    return sendCommand("create", { title, config });
  }
  async function joinRoom(code, role = "player") {
    roomRole = role;
    const normalized = String(code || "").trim().toUpperCase();
    if (!normalized) throw new Error("ENTER_ROOM_CODE");
    roomCode = normalized;
    return sendCommand("join", { roomCode: normalized, role, displayName: "Player" });
  }
  function start() { return sendCommand("start"); }
  function getState() { return sendCommand("state"); }
  async function leave() {
    const result = await sendCommand("leave");
    roomCode = "";
    if (channel) { await supabase.removeChannel(channel); channel = null; channelRoomId = ""; }
    return result;
  }
  function sendChat(text) {
    const message = String(text || "").trim().slice(0, 500);
    if (!message) return Promise.reject(new Error("CHAT_MESSAGE_EMPTY"));
    return sendCommand("chat", { text: message });
  }
  function sendSignal(signal) {
    if (!signal || typeof signal !== "object") return Promise.reject(new Error("INVALID_STREAM_SIGNAL"));
    return sendCommand("signal", signal);
  }
  function sendInput(input) {
    sequence += 1;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify({ action: "input", payload: { sequence, input } }));
    return true;
  }
  async function close() {
    closedByUser = true;
    clearTimeout(retryTimer);
    for (const task of pending.values()) task.reject(new Error("TRANSPORT_CLOSED"));
    pending.clear();
    if (channel) { await supabase.removeChannel(channel); channel = null; channelRoomId = ""; }
    if (socket) socket.close(1000, "User left");
    socket = null;
    roomCode = "";
    status("Offline");
  }
  return { connect, createRoom, joinRoom, start, getState, leave, sendInput, sendSignal, sendChat, close, get roomCode() { return roomCode; } };
}
