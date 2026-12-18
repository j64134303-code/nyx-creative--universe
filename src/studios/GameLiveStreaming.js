const DEFAULT_ICE_SERVERS = [{ urls: "stun:stun.l.google.com:19302" }];

/**
 * Four is the safe default for a direct peer mesh, not a NYX product ceiling.
 * SFU/CDN limits come from the connected media provider.
 */
export function planGameStreamTopology({ audience = "private", requestedViewers = 4, sfuAvailable = false, cdnAvailable = false, providerCapacity = null } = {}) {
  const viewers = Math.max(1, Math.floor(Number(requestedViewers) || 1));
  const publicAudience = audience === "public";
  const capacity = Number.isFinite(providerCapacity) ? Math.max(1, Number(providerCapacity)) : null;
  if (publicAudience && sfuAvailable && cdnAvailable) return { mode: "sfu-cdn", requestedViewers: viewers, capacity, requiresInfrastructure: false };
  if ((viewers > 4 || publicAudience) && sfuAvailable) return { mode: "sfu", requestedViewers: viewers, capacity, requiresInfrastructure: false };
  if (viewers <= 4 && !publicAudience) return { mode: "peer-mesh", requestedViewers: viewers, capacity: 4, requiresInfrastructure: false };
  return { mode: "infrastructure-required", requestedViewers: viewers, capacity: null, requiresInfrastructure: true, required: publicAudience ? ["SFU", "CDN"] : ["SFU"] };
}

/**
 * Peer-to-peer fallback for small rooms. A mediaAdapter may provide an SFU
 * or CDN-backed implementation through publish/subscribe/stop methods.
 */
export function createGameLiveStream({ sendSignal, onStream = () => {}, onStatus = () => {}, iceServers = DEFAULT_ICE_SERVERS, maxViewers = 4, mediaAdapter = null } = {}) {
  const peers = new Map();
  const viewers = new Set();
  let localStream = null;
  let localUserId = "";
  let closed = false;
  let adapterViewerCount = 0;

  const status = value => onStatus(value);
  const signal = (targetUserId, payload) => Promise.resolve(sendSignal?.({ targetUserId, signal: payload }));
  function createPeer(userId, initiator) {
    let peer = peers.get(userId);
    if (peer) return peer;
    peer = { pc: new RTCPeerConnection({ iceServers }), pendingCandidates: [] };
    peers.set(userId, peer);
    peer.pc.onicecandidate = event => {
      if (event.candidate) signal(userId, { type: "ice", candidate: event.candidate.toJSON?.() || event.candidate }).catch(() => {});
    };
    peer.pc.onconnectionstatechange = () => {
      if (["failed", "closed", "disconnected"].includes(peer.pc.connectionState)) status("Viewer connection " + peer.pc.connectionState);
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
    for (const candidate of peer.pendingCandidates.splice(0)) {
      try { await peer.pc.addIceCandidate(candidate); } catch {}
    }
  }
  async function startBroadcast(stream, userId) {
    if (!stream?.getVideoTracks?.().length) throw new Error("SCREEN_VIDEO_TRACK_REQUIRED");
    localStream = stream;
    localUserId = String(userId || "");
    closed = false;
    if (mediaAdapter?.publish) {
      await mediaAdapter.publish(stream, {
        onViewerCount: count => { adapterViewerCount = Math.max(0, Number(count) || 0); },
        onStatus: status
      });
      status("Broadcast active through the connected media provider.");
    } else {
      status("Broadcast ready. Peer-to-peer mode is for small rooms; connect an SFU for larger audiences.");
    }
    return true;
  }
  async function watch(hostUserId, userId = "") {
    const host = String(hostUserId || "");
    localUserId = String(userId || localUserId || "");
    if (!host || host === localUserId) throw new Error("INVALID_STREAM_HOST");
    if (mediaAdapter?.subscribe) {
      await mediaAdapter.subscribe(host, { onStream, onStatus: status });
      status("Watching through the connected media provider.");
      return true;
    }
    createPeer(host, false);
    await signal(host, { type: "watch" });
    status("Requesting peer-to-peer live stream…");
    return true;
  }
  async function handleSignal(message) {
    if (closed || mediaAdapter || !message?.fromUserId || (message.targetUserId && message.targetUserId !== localUserId)) return false;
    const from = String(message.fromUserId), payload = message.signal || {};
    if (payload.type === "watch") {
      if (!localStream) return false;
      if (!viewers.has(from) && viewers.size >= Math.max(1, Number(maxViewers) || 4)) {
        status("Peer-to-peer viewer limit reached. Use an SFU for larger audiences.");
        return false;
      }
      viewers.add(from);
      const peer = createPeer(from, true);
      const offer = await peer.pc.createOffer();
      await peer.pc.setLocalDescription(offer);
      await signal(from, { type: "offer", description: peer.pc.localDescription });
      status("Viewer connected to peer-to-peer broadcast");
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
    try { void mediaAdapter?.stop?.(); } catch {}
    for (const peer of peers.values()) peer.pc.close();
    peers.clear();
    viewers.clear();
    for (const track of localStream?.getTracks?.() || []) track.stop();
    localStream = null;
    onStream(null, "");
    status("Stream stopped");
  }
  return Object.freeze({
    startBroadcast, watch, handleSignal, stop, close: stop,
    get viewerCount() { return mediaAdapter ? (Number.isFinite(Number(mediaAdapter.viewerCount)) ? Number(mediaAdapter.viewerCount) : adapterViewerCount) : (localStream ? viewers.size : peers.size); },
    get isBroadcasting() { return Boolean(localStream); },
    get topology() { return mediaAdapter ? "provider" : "peer-mesh"; }
  });
}
