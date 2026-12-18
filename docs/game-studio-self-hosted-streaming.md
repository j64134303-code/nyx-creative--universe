# NYX Game Studio — self-hosted live streaming

## Architecture

NYX uses LiveKit's open-source SFU server for one-to-many screen/game broadcasts. The broadcaster uploads one media stream to the SFU; the SFU forwards subscribed tracks to viewers. This avoids the upload and connection growth of a peer-to-peer mesh. Small private rooms retain the existing browser peer-mesh fallback when no SFU URL is configured.

The NYX browser receives only a short-lived room-scoped LiveKit token. The LiveKit API secret stays in Supabase Edge Function secrets. The token endpoint verifies the Supabase session and checks membership using the service-role-only room snapshot RPC. Only the game-room host receives publisher permission; other room members can subscribe.

## Required self-hosted infrastructure

- A Linux VPS or dedicated server with a public IPv4 address, Docker, and enough network bandwidth for the expected concurrent viewers.
- A DNS name with HTTPS/WSS and a valid TLS certificate in front of LiveKit signalling.
- UDP media ports opened on the host firewall and cloud firewall. Configure a bounded UDP range in LiveKit and open exactly that range.
- A LiveKit API key and secret generated for this deployment. Never put the secret in Vite/Cloudflare browser variables or source control.
- Optional TURN service for restrictive networks. Validate mobile carrier and NAT traversal before public launch.

LiveKit is open source, but self-hosting is not automatically cost-free: the server, bandwidth, public IP and any TURN relay may incur hosting charges. NYX does not activate a paid vendor or provision a server automatically.

## NYX configuration

1. Deploy the Supabase Edge Function \`nyx-livekit-token\` after the game-room migrations are present.
2. Set these Supabase Edge Function secrets:
   - \`LIVEKIT_URL\` — the public \`wss://\` URL of the self-hosted LiveKit server.
   - \`LIVEKIT_API_KEY\` — server API key.
   - \`LIVEKIT_API_SECRET\` — server API secret.
3. Set Cloudflare Pages build environment variable \`VITE_NYX_LIVEKIT_URL\` to the same public \`wss://\` URL, then rebuild the Pages app.
4. Keep \`VITE_NYX_LIVEKIT_URL\` public; it is only a connection address. Never expose \`LIVEKIT_API_SECRET\`.
5. Sign in, create a NYX game room, start a broadcast from the room host, and join from a second signed-in account/device as a viewer.

If \`VITE_NYX_LIVEKIT_URL\` is absent, NYX continues using the small-room peer-mesh fallback. If the URL exists but token issuance or SFU connection fails, NYX reports the error instead of silently claiming an SFU broadcast.

## Capacity and release gate

There is no NYX hard audience ceiling. Real capacity is bounded by the provisioned SFU CPU, NIC, outbound bandwidth, codec/bitrate choices, TURN relay capacity and any CDN egress. Add SFU nodes, Redis-backed LiveKit cluster coordination and a CDN for very large public audiences. A single-node deployment is only a first production test tier.

Before advertising large-audience streaming, test:
- Two independent devices on different networks.
- Screen video and system audio, with and without microphone audio.
- Viewer join/leave and broadcaster disconnect/reconnect.
- Mobile browser compatibility, autoplay and background-tab behaviour.
- Concurrent viewer load at staged levels, CPU, packet loss, egress and server recovery.
- Host-only publishing, room membership rejection, expired tokens and origin policy.

The NYX code integration is a deployable adapter stage, not proof that a LiveKit server is running or that any viewer count has passed load testing.
