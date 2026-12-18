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
  let connectPromise = null;
  let resolveConnect = null;
  let rejectConnect = null;
  function settleConnect(error = null) {
    if (!connectPromise) return;
    const resolve = resolveConnect, reject = rejectConnect;
    connectPromise = null; resolveConnect = null; rejectConnect = null;
    if (error) reject?.(error); else resolve?.(true);
  }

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
    if (closedByUser || (socket && [WebSocket.CONNECTING, WebSocket.OPEN].includes(socket.readyState))) return;
    supabase.auth.getSession().then(({ data, error }) => {
      if (closedByUser) return;
      const token = data?.session?.access_token;
      if (error || !token) { status("Sign in to NYX to play online."); settleConnect(new Error("NYX_SESSION_REQUIRED")); return; }
      const ws = new WebSocket(ENDPOINT, ["nyx-game-v1", "nyx-jwt." + token]);
      socket = ws;
      ws.onopen = () => {
        retryDelay = 800;
        status("Secure game server connected");
        settleConnect();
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
      ws.onerror = () => { status("Game server connection error"); settleConnect(new Error("GAME_SERVER_CONNECTION_ERROR")); };
      ws.onclose = () => {
        if (socket === ws) socket = null;
        if (closedByUser) { settleConnect(new Error("TRANSPORT_CLOSED")); return; }
        settleConnect(new Error("GAME_SERVER_CONNECTION_LOST"));
        status("Connection lost. Reconnecting…");
        retryTimer = setTimeout(connectSocket, retryDelay);
        retryDelay = Math.min(10000, Math.round(retryDelay * 1.8));
      };
    }).catch(error => { settleConnect(error instanceof Error ? error : new Error("GAME_SERVER_CONNECTION_ERROR")); status("Game server connection error"); });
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
    clearTimeout(retryTimer);
    if (socket?.readyState === WebSocket.OPEN) return Promise.resolve(true);
    if (connectPromise) return connectPromise;
    connectPromise = new Promise((resolve, reject) => { resolveConnect = resolve; rejectConnect = reject; });
    connectSocket();
    return connectPromise;
  }
  async function createRoom({ title, maxPlayers = null, elastic = true, allowSpectators = true, teamCount = 2 } = {}) {
    await connect();
    roomRole = "player";
    const config = { maxPlayers: elastic ? null : Math.max(2, Number(maxPlayers) || 12), infrastructureCapacity: null, allowLateJoin: true, allowSpectators, teamCount };
    return sendCommand("create", { title, config });
  }
  async function joinRoom(code, role = "player") {
    await connect();
    roomRole = role;
    const normalized = String(code || "").trim().toUpperCase();
    if (!normalized) throw new Error("ENTER_ROOM_CODE");
    roomCode = normalized;
    return sendCommand("join", { roomCode: normalized, role, displayName: "Player" });
  }
  async function start() { await connect(); return sendCommand("start"); }
  async function getState() { await connect(); return sendCommand("state"); }
  async function leave() {
    await connect();
    const result = await sendCommand("leave");
    roomCode = "";
    if (channel) { await supabase.removeChannel(channel); channel = null; channelRoomId = ""; }
    return result;
  }
  async function sendChat(text) {
    const message = String(text || "").trim().slice(0, 500);
    if (!message) throw new Error("CHAT_MESSAGE_EMPTY");
    await connect();
    return sendCommand("chat", { text: message });
  }
  async function sendSignal(signal) {
    if (!signal || typeof signal !== "object") throw new Error("INVALID_STREAM_SIGNAL");
    await connect();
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
    settleConnect(new Error("TRANSPORT_CLOSED"));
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
