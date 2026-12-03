# NYX production engine and readiness matrix

Last source audit: 2026-12-03
Audited branch: main at 404b52e155f57929f2719cbb77be6529d636a920

This file records what the repository actually implements. A provider name in code is not proof that its credentials are configured, its account is active, or a workflow has passed an end-to-end test.

## Shared platform

| Capability | Current implementation found | Status / remaining proof |
|---|---|---|
| Web application | React 19 + Vite 6, Cloudflare Pages deployment configuration | Build is tested; production deployment of the latest main SHA must be confirmed separately |
| Authentication | Supabase Auth session and user checks | Code present; multi-account isolation and recovery need end-to-end tests |
| Database | Supabase tables and RLS migrations | Migrations exist; deployed schema and every RLS policy need verification against live project |
| Project assets | Supabase Storage bucket `nyx-project-assets`, signed URLs, owner checks, 50 MB app limit | Code present; real upload/download/delete and storage policy tests required |
| AI conversation | Groq primary and OpenRouter fallback in `nyx-core` | Code present; secret validity, quotas, failover and latency require live checks |
| Research | Tavily search when configured; Commons, Internet Archive and Openverse API calls in dedicated workflows | Not a general-purpose browser/search engine for every source; credentials and source quality require tests |
| Speech transcription | Groq Whisper large-v3-turbo used for audio/video attachment transcription | STT path exists; no equivalent complete speech input/output test recorded |
| Text-to-speech / voice rendering | No TTS provider integration found in the audited source | NOT IMPLEMENTED as a rendered output |
| Usage and cost controls | Paid Runway generation requires explicit creator confirmation and records a task first | Verify current provider pricing, actual account balance and edge cases before launch |

## Creative engines

| Engine / function | Provider or implementation | Status / remaining proof |
|---|---|---|
| Video editing | Built-in browser timeline/editor and browser-side rendering | Partial: test real MP4 output, mobile memory limits, audio sync, long exports and format compatibility |
| AI video generation | Runway API using the `kling_4` model; secret `RUNWAYML_API_SECRET` | Integration code exists for Film Studio only; no evidence in source audit that secret is configured or a real generation passed |
| Video retrieval | Wikimedia Commons and Internet Archive; Tavily discovery | Partial: previews, location evidence and rights gates exist; verify direct playback, import, attribution and rights metadata |
| Image generation | No provider integration found | NOT IMPLEMENTED as a rendered output |
| Music / beat generation | No generation provider integration found | NOT IMPLEMENTED as a rendered output |
| Sound effects / audio generation | Openverse audio search can discover licensed audio; editor can mix imported audio | Discovery and mixing are not original audio generation |
| Audiobook production | Writing/production workflow descriptions exist; no TTS rendering engine found | PARTIAL; cannot claim a finished narrated audiobook without TTS and export verification |
| Character visual rendering | Character bibles and production briefs; no image-generation provider found | Text workflow exists; visual rendering is not connected |
| Animation / 3D / game builds | Planning workflows in studio registry; no connected render/build engine found | Planning only until a real engine and build pipeline are integrated |
| Social publishing | TikTok OAuth/account/publish Edge Functions and account UI | Integration code exists; requires TikTok credentials, app review/scopes and real creator-account tests |
| NYX social network | No complete feed, follow, likes, comments, reposts, inbox and notification backend identified in the audited migration set | NOT VERIFIED / likely incomplete; needs dedicated schema, RLS and two-account tests |

## Secrets and external account dependencies found in source

Secrets read by Edge Functions:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GROQ_API_KEY`
- `OPENROUTER_API_KEY`
- `TAVILY_API_KEY`
- `RUNWAYML_API_SECRET`
- `TIKTOK_CLIENT_KEY`
- `TIKTOK_CLIENT_SECRET`
- `TIKTOK_TOKEN_ENCRYPTION_KEY`

Secret presence is not verified by this source audit. Do not put provider secrets in Vite/client-side environment variables or commit them to Git.

## Deployment automation found

- `deploy-nyx-core.yml` deploys `nyx-core` when its source changes on main.
- `deploy-tiktok-functions.yml` deploys TikTok functions when Supabase function sources/config change on main.
- `deploy.yml` deploys the older `nyx-intelligence` function, not `nyx-core`.
- `nyx-quality-check.yml` previously ran only `npm run build`; this change adds automated studio-registry tests.

The Cloudflare bot comment on PR #30 confirms a successful *preview* deployment for commit 9c6bc93. It does not prove that the merged main commit 404b52e is live on the production domain.

## Release gate

NYX is not production-approved until:
1. Production Pages deployment is confirmed against the latest main commit.
2. Supabase Edge Functions and migrations are confirmed deployed.
3. Provider credentials are tested with read-only health checks.
4. Every studio passes a real workflow test, including save/reopen and error recovery.
5. Media engines produce actual playable/exportable files where the studio promises them.
6. Social actions are backed by database writes, RLS and two-account isolation tests.
7. Mobile performance, security, backup and deletion/recovery are tested.
