const DEFAULT_ICE_SERVERS = [{ urls: "stun:stun.l.google.com:19302" }];

/**
 * Small-room WebRTC broadcast mesh.
 * Media travels directly from broadcaster to each viewer; Supabase carries
 * only authenticated SDP/ICE signalling. This is not an SFU or mass-audience CDN.
 */
export function createGameLiveStream({ sendSignal, onStream = () => {}, onStatus = () => {}, iceServers = DEFAULT_ICE_SERVERS, maxViewers = 4 } = {}) {
  const peers = new Map();
  const viewers = new Set();
  let localStream = null;
  let localUserId = "";
  let closed = false;

  const status = value => onStatus(value);
  const signal = (targetUserId, payload) => Promise.resolve(sendSignal?.({ targetUserId, signal: payload }));
  function createPeer(userId, initiator) {
    let peer = peers.get(userId);
    if (peer) return peer;
    peer = { pc: new RTCPeerConnection({ iceServers }), pendingCandidates: [], remoteDescriptionSet: false };
    peers.set(userId, peer);
    peer.pc.onicecandidate = event => {
      if (event.candidate) signal(userId, { type: "ice", candidate: event.candidate.toJSON?.() || event.candidate }).catch(() => {});
    };
    peer.pc.onconnectionstatechange = () => {
      if (peer.pc.connectionState === "failed" || peer.pc.connectionState === "closed" || peer.pc.connectionState === "disconnected") {
        status("Viewer connection " + peer.pc.connectionState);
      }
    };
    peer.pc.ontrack = event => {
      const stream = event.streams?.[0] || new MediaStream([event.track]);
      onStream(stream, userId);
      status("Live stream connected");
    };
    if (initiator && localStream) for (const track of localStream.getTracks()) peer.pc.addTrack(track, localStream);
    return peer;
  }
  async function flushCandidates(peer) {
    peer.remoteDescriptionSet = true;
    for (const candidate of peer.pendingCandidates.splice(0)) {
      try { await peer.pc.addIceCandidate(candidate); } catch {}
    }
  }
  async function startBroadcast(stream, userId) {
    if (!stream?.getVideoTracks?.().length) throw new Error("SCREEN_VIDEO_TRACK_REQUIRED");
    localStream = stream;
    localUserId = String(userId || "");
    closed = false;
    status("Broadcast ready. Waiting for viewers.");
    return true;
  }
  async function watch(hostUserId, userId = "") {
    const host = String(hostUserId || "");
    localUserId = String(userId || localUserId || "");
    if (!host || host === localUserId) throw new Error("INVALID_STREAM_HOST");
    const peer = createPeer(host, false);
    await signal(host, { type: "watch" });
    status("Requesting live stream…");
    return true;
  }
  async function handleSignal(message) {
    if (closed || !message?.fromUserId || message.targetUserId && message.targetUserId !== localUserId) return false;
    const from = String(message.fromUserId);
    const payload = message.signal || {};
    if (payload.type === "watch") {
      if (!localStream) return false;
      if (!viewers.has(from) && viewers.size >= Math.max(1, Number(maxViewers) || 4)) { status("Viewer limit reached for this peer-to-peer broadcast."); return false; }
      viewers.add(from);
      const peer = createPeer(from, true);
      const offer = await peer.pc.createOffer();
      await peer.pc.setLocalDescription(offer);
      await signal(from, { type: "offer", description: peer.pc.localDescription });
      status("Viewer connected to broadcast");
      return true;
    }
    const peer = createPeer(from, false);
    if (payload.type === "offer") {
      await peer.pc.setRemoteDescription(payload.description);
      await flushCandidates(peer);
      const answer = await peer.pc.createAnswer();
      await peer.pc.setLocalDescription(answer);
      await signal(from, { type: "answer", description: peer.pc.localDescription });
      return true;
    }
    if (payload.type === "answer") {
      await peer.pc.setRemoteDescription(payload.description);
      await flushCandidates(peer);
      return true;
    }
    if (payload.type === "ice" && payload.candidate) {
      if (!peer.pc.remoteDescription) peer.pendingCandidates.push(payload.candidate);
      else await peer.pc.addIceCandidate(payload.candidate);
      return true;
    }
    return false;
  }
  function stop() {
    closed = true;
    for (const peer of peers.values()) peer.pc.close();
    peers.clear();
    viewers.clear();
    for (const track of localStream?.getTracks?.() || []) track.stop();
    localStream = null;
    onStream(null, "");
    status("Stream stopped");
  }
  return Object.freeze({ startBroadcast, watch, handleSignal, stop, close: stop, get viewerCount() { return localStream ? viewers.size : peers.size; }, get isBroadcasting() { return Boolean(localStream); } });
}
