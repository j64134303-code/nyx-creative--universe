# NYX production engine and readiness matrix

Last source audit: 2026-12-03
Current main commit at update: 2120d4fd05a008cc10c17bb273df74f7ad4c6be3

This file records what the repository actually implements. A provider name in code is not proof that its credentials are configured, its account is active, or a workflow has passed an end-to-end test.

## Shared platform

| Capability | Current implementation found | Status / remaining proof |
|---|---|---|
| Web application | React 19 + Vite 6, Cloudflare Pages deployment configuration | Build is tested. Latest main commit has a successful Pages deployment check and unique preview URL; custom production domain alias still needs verification |
| Authentication | Supabase Auth session and user checks | Code present; multi-account isolation and recovery need end-to-end tests |
| Database | Supabase tables and RLS migrations | Migrations exist; deployed schema and every RLS policy need verification against live project |
| Project assets | Supabase Storage bucket `nyx-project-assets`, signed URLs, owner checks, 50 MB app limit | Code present; real upload/download/delete and storage policy tests required |
| AI conversation | Groq primary and OpenRouter fallback in `nyx-core` | Code present; Account now has an authenticated engine-status panel that reports secret presence only. Secret validity, quotas, failover and latency still require live checks |
| Research | Tavily search when configured; Commons, Internet Archive and Openverse API calls in dedicated workflows | Not a general-purpose browser/search engine for every source; credentials and source quality require tests |
| Speech transcription | Groq Whisper large-v3-turbo used for audio/video attachment transcription | STT path exists; no equivalent complete speech input/output test recorded |
| Text-to-speech / voice rendering | No TTS provider integration found in the audited source | NOT IMPLEMENTED as a rendered output |
| Usage and cost controls | Paid Runway generation requires explicit creator confirmation and records a task first | Verify current provider pricing, actual account balance and edge cases before launch |\n| Engine diagnostics | Authenticated `engine_status` action in `nyx-core`, displayed in Account | Deployed on main commit `2120d4f`; reports presence only and never exposes secret values or starts paid generation |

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
| NYX social network | Reels route in `App.jsx` is an empty-state placeholder; no inbox/profile feed implementation or social tables were found in the audited migrations | NOT IMPLEMENTED as a functioning social network; needs schema, RLS, feed UI and two-account tests |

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

## Deployment automation and verified runs

- `deploy-nyx-core.yml` now runs on every push to main, checks `SUPABASE_ACCESS_TOKEN`, serializes deployments and deploys `nyx-core`.
- The deployment workflow completed successfully for main commit `89f47bb` (GitHub Actions run 47090488540).\n- NYX CORE was redeployed successfully after the video-handler fix (main commit `e21cab5`, run 47093198762) and after adding engine diagnostics (main commit `2120d4f`, run 47093614470).\n- TikTok OAuth and publishing Edge Functions were redeployed successfully after the video-handler fix (run 47093198700).
- `deploy-tiktok-functions.yml` deploys TikTok functions when Supabase function sources/config change on main.
- `deploy.yml` deploys the older `nyx-intelligence` function, not `nyx-core`.
- `nyx-quality-check.yml` now runs Node tests for the twelve-studio registry and collaboration graph before the Vite build. The test and build workflow passed for main commit `89f47bb` (run 47090488568).
- Cloudflare Pages reports a successful deployment check for main commit `89f47bb` at `https://9d5a8e13.nyx-creative--universe.pages.dev`. This is a unique Pages deployment URL; the custom production domain `https://nyx-creative--universe.pages.dev/` has not yet been verified against that exact build.

## Release gate

NYX is not production-approved until:
1. The custom production Pages domain is confirmed against the latest main commit.
2. Supabase Edge Functions and migrations are confirmed deployed.
3. Provider credentials are tested with read-only health checks.
4. Every studio passes a real workflow test, including save/reopen and error recovery.
5. Media engines produce actual playable/exportable files where the studio promises them.
6. Social actions are backed by database writes, RLS and two-account isolation tests.
7. Mobile performance, security, backup and deletion/recovery are tested.
