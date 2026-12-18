const MAX_SIGNAL_BYTES = 128 * 1024;
const MAX_DATA_BYTES = 16 * 1024;

function encodeSignal(description) {
  const value = JSON.stringify({ type: description?.type, sdp: description?.sdp });
  if (!description?.type || !description?.sdp || new TextEncoder().encode(value).byteLength > MAX_SIGNAL_BYTES) {
    throw new Error("INVALID_LAN_SIGNAL");
  }
  return value;
}
function decodeSignal(value, expectedType) {
  let parsed;
  try { parsed = typeof value === "string" ? JSON.parse(value) : value; } catch { throw new Error("INVALID_LAN_SIGNAL"); }
  if (!parsed || parsed.type !== expectedType || typeof parsed.sdp !== "string" || parsed.sdp.length > MAX_SIGNAL_BYTES) {
    throw new Error("INVALID_LAN_SIGNAL");
  }
  return { type: parsed.type, sdp: parsed.sdp };
}
function waitForIceGatheringComplete(peer, timeoutMs = 8000) {
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const finish = (error) => {
      clearTimeout(timer);
      peer.removeEventListener?.("icegatheringstatechange", check);
      if (error) reject(error); else resolve();
    };
    const check = () => { if (peer.iceGatheringState === "complete") finish(); };
    const timer = setTimeout(() => finish(new Error("LAN_ICE_GATHERING_TIMEOUT")), timeoutMs);
    peer.addEventListener?.("icegatheringstatechange", check);
    check();
  });
}
function createChannelController(channel, onMessage, onState) {
  channel.onopen = () => onState("connected");
  channel.onclose = () => onState("disconnected");
  channel.onerror = () => onState("error");
  channel.onmessage = event => {
    if (typeof event.data !== "string" || new TextEncoder().encode(event.data).byteLength > MAX_DATA_BYTES) {
      onState("oversized-message");
      return;
    }
    try { onMessage(JSON.parse(event.data)); } catch { onState("invalid-message"); }
  };
  return {
    send(payload) {
      if (channel.readyState !== "open") throw new Error("LAN_CHANNEL_NOT_OPEN");
      const value = JSON.stringify(payload);
      if (new TextEncoder().encode(value).byteLength > MAX_DATA_BYTES) throw new Error("LAN_MESSAGE_TOO_LARGE");
      channel.send(value);
    },
    close() { try { channel.close(); } catch {} }
  };
}

export async function createGameLanHost({ RTCPeerConnectionImpl = globalThis.RTCPeerConnection, onMessage = () => {}, onState = () => {}, iceGatheringTimeout = 8000 } = {}) {
  if (typeof RTCPeerConnectionImpl !== "function") throw new Error("WEBRTC_NOT_SUPPORTED");
  const peer = new RTCPeerConnectionImpl({ iceServers: [] });
  const channel = peer.createDataChannel("nyx-game-lan", { ordered: true });
  const controller = createChannelController(channel, onMessage, onState);
  return {
    async createOffer() {
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await waitForIceGatheringComplete(peer, iceGatheringTimeout);
      return encodeSignal(peer.localDescription);
    },
    async acceptAnswer(answer) {
      await peer.setRemoteDescription(decodeSignal(answer, "answer"));
    },
    send: controller.send,
    get state() { return peer.connectionState || peer.iceConnectionState || "new"; },
    close() { controller.close(); peer.close(); onState("closed"); }
  };
}

export async function createGameLanGuest({ offer, RTCPeerConnectionImpl = globalThis.RTCPeerConnection, onMessage = () => {}, onState = () => {}, iceGatheringTimeout = 8000 } = {}) {
  if (typeof RTCPeerConnectionImpl !== "function") throw new Error("WEBRTC_NOT_SUPPORTED");
  const peer = new RTCPeerConnectionImpl({ iceServers: [] });
  let controller = null;
  peer.ondatachannel = event => { controller = createChannelController(event.channel, onMessage, onState); };
  await peer.setRemoteDescription(decodeSignal(offer, "offer"));
  const answer = await peer.createAnswer();
  await peer.setLocalDescription(answer);
  await waitForIceGatheringComplete(peer, iceGatheringTimeout);
  return {
    answer: encodeSignal(peer.localDescription),
    send(payload) {
      if (!controller) throw new Error("LAN_CHANNEL_NOT_READY");
      controller.send(payload);
    },
    get state() { return peer.connectionState || peer.iceConnectionState || "new"; },
    close() { controller?.close(); peer.close(); onState("closed"); }
  };
}
