/**
 * LiveKit SFU adapter for NYX Game Studio.
 * Uses a self-hosted LiveKit server; API secrets never enter the browser.
 */
export function createGameLiveKitAdapter({
  url = "",
  getRoomCode = () => "",
  tokenProvider,
  onStatus = () => {},
  onViewerCount = () => {},
  onViewerChange = () => {},
  livekitModule = null
} = {}) {
  let room = null;
  let localTracks = [];
  let closed = false;
  const remoteTracks = new Map();
  const remoteStreams = new Map();
  let streamCallback = () => {};
  function emitParticipantStream(identity) {
    const id = String(identity || "");
    if (!id) return;
    const tracks = [...remoteTracks.values()].filter(item => item.identity === id).map(item => item.track).filter(track => track?.readyState !== "ended");
    if (!tracks.length) { remoteStreams.delete(id); streamCallback(null, id); return; }
    const stream = new MediaStream(tracks);
    remoteStreams.set(id, stream);
    streamCallback(stream, id);
  }
  const status = value => onStatus(value);
  const notifyParticipants = activeRoom => { const ids = [...(activeRoom?.remoteParticipants?.values?.() || [])].map(participant => String(participant.identity || "")).filter(Boolean); onViewerCount(ids.length); onViewerChange(ids); };

  async function sdk() {
    return livekitModule || await import("livekit-client");
  }
  async function connect(role, onStream = () => {}) {
    if (room) return room;
    if (!url) throw new Error("LIVEKIT_SERVER_URL_MISSING");
    if (typeof tokenProvider !== "function") throw new Error("LIVEKIT_TOKEN_PROVIDER_MISSING");
    const roomCode = String(getRoomCode() || "").trim().toUpperCase();
    if (!roomCode) throw new Error("GAME_ROOM_REQUIRED_FOR_STREAMING");
    closed = false;
    streamCallback = onStream;
    const credentials = await tokenProvider(role, roomCode);
    const livekitUrl = String(credentials?.url || url);
    const token = String(credentials?.token || "");
    if (!token) throw new Error("LIVEKIT_ACCESS_TOKEN_MISSING");
    const { Room, RoomEvent, Track } = await sdk();
    const activeRoom = new Room({ adaptiveStream: true, dynacast: true, stopLocalTrackOnUnpublish: false });
    room = activeRoom;
    activeRoom.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      const mediaTrack = track?.mediaStreamTrack;
      if (!mediaTrack) return;
      const id = String(track.sid || mediaTrack.id || publication?.trackSid || "remote-track");
      remoteTracks.set(id, { track: mediaTrack, identity: String(participant?.identity || "") });
      emitParticipantStream(participant?.identity);
      status("SFU stream connected");
    });
    activeRoom.on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
      const id = String(track?.sid || track?.mediaStreamTrack?.id || publication?.trackSid || "");
      if (id) remoteTracks.delete(id);
      emitParticipantStream(participant?.identity);
    });
    activeRoom.on(RoomEvent.ParticipantConnected, () => notifyParticipants(activeRoom));
    activeRoom.on(RoomEvent.ParticipantDisconnected, participant => {
      for (const [trackId, item] of remoteTracks) if (item.identity === String(participant?.identity || "")) remoteTracks.delete(trackId);
      emitParticipantStream(participant?.identity);
      notifyParticipants(activeRoom);
    });
    activeRoom.on(RoomEvent.Disconnected, () => {
      if (room === activeRoom) room = null;
      remoteTracks.clear();
      remoteStreams.clear();
      onViewerCount(0);
      onViewerChange([]);
      streamCallback(null, "");
    });
    try {
      await activeRoom.connect(livekitUrl, token, { autoSubscribe: true });
      notifyParticipants(activeRoom);
      status(role === "publisher" ? "Connected to the self-hosted SFU as broadcaster." : "Connected to the self-hosted SFU as viewer.");
      return activeRoom;
    } catch (error) {
      room = null;
      try { await activeRoom.disconnect(); } catch {}
      throw error;
    }
  }

  async function publish(stream, callbacks = {}) {
    if (!stream?.getVideoTracks?.().length) throw new Error("SCREEN_VIDEO_TRACK_REQUIRED");
    await connect("publisher");
    const { Track } = await sdk();
    const tracks = stream.getTracks?.() || [];
    for (const mediaTrack of tracks) {
      const source = mediaTrack.kind === "video"
        ? Track.Source.ScreenShare
        : (Track.Source.ScreenShareAudio || Track.Source.Microphone);
      await room.localParticipant.publishTrack(mediaTrack, { source });
      localTracks.push(mediaTrack);
      mediaTrack.addEventListener?.("ended", () => callbacks.onStatus?.("A shared media track ended."));
    }
    callbacks.onViewerCount?.(room.remoteParticipants.size);
    status("Broadcast published through the SFU.");
    return true;
  }

  async function subscribe(_hostUserId, callbacks = {}) {
    await connect("viewer", (stream, identity) => callbacks.onStream?.(stream, identity));
    status("Subscribed to the room's SFU media tracks.");
    return true;
  }

  async function stop() {
    closed = true;
    const activeRoom = room;
    room = null;
    remoteTracks.clear();
    remoteStreams.clear();
    for (const track of localTracks) {
      try { if (track.readyState === "live") track.stop(); } catch {}
    }
    localTracks = [];
    if (activeRoom) {
      try { await activeRoom.localParticipant?.unpublishTracks?.(); } catch {}
      try { await activeRoom.disconnect(); } catch {}
    }
    onViewerCount(0);
    onViewerChange([]);
    streamCallback(null, "");
    status("SFU stream disconnected");
  }

  return Object.freeze({
    publish, subscribe, stop,
    get viewerCount() { return room?.remoteParticipants?.size || 0; },
    get viewerIds() { return [...(room?.remoteParticipants?.values?.() || [])].map(participant => String(participant.identity || "")).filter(Boolean); },
    get connected() { return Boolean(room); },
    get isClosed() { return closed; }
  });
}
