# NYX shared execution architecture

## Authority

The production application has one planner/orchestrator endpoint: the authenticated Supabase Edge Function `nyx-core`.

The `nyx-brain` implementation on the historical `rebuild/nyx-intelligence-core` branch was a separate planner and scheduler. Its run/operation/deliverable tables are not interchangeable with the production studio ledger. Its deployment workflow has been retired, and the function entrypoint is now a 410 retirement response that directs old callers to `nyx-core`; it cannot create runs or execute work.

The historical `nyx_brain_*` tables and their records are preserved. Do not drop them until retained data and any external references have been audited and migrated safely.

The former `nyx-intelligence` chat endpoint was also unused by the production app. It has been replaced with a 410 retirement response; its deployment workflow is restricted to that tombstone and refuses to deploy provider-backed chat code. Old calls are directed to `nyx-core`.

## One creator request

1. `App.jsx` opens the shared `StudioWorkspace` for new chat and selected studio workspaces.
2. `StudioWorkspace.jsx` resolves only safe, unambiguous local follow-ups without a network round-trip. It does not call a separate intent-classification endpoint. Every other message (including ambiguous natural-language follow-ups, revisions and new tests) is sent once to `runStudioRequest` with the relevant conversation and workflow context.
3. `StudioEngine.js` sends that request through `NYX_EXECUTION_FUNCTION` (currently `nyx-core`). This is the only planner/orchestrator endpoint.
4. `nyx-core` is the single semantic interpretation and planning authority: it distinguishes conversation, continuation, revision and new work from the supplied context, validates the request and returns the structured execution plan using the canonical operation registry at `supabase/functions/nyx-core/studio-operation-registry.js`.
5. `StudioExecutionPipeline.js` imports that same registry, canonicalizes operations, and orders required dependencies.
6. `StudioWorkspace.jsx` owns one queue and durable `nyx_studio_execution_ledger` stage identity. It claims each stage before dispatch.
7. Specialist workspaces execute their registered operation. Their service calls are worker actions on the same authenticated `nyx-core` API, not a second planner or orchestration system.
8. Saved outputs pass through the canonical `supabase/functions/_shared/nyx-production-contract.js` v3 (re-exported to the browser by `StudioProductionContract.js`), are stored in the project asset library, and are not considered complete until the owning studio's required verification passes.

## Non-negotiable invariants

- One request identity, one production run, one shared queue and one durable stage identity per operation.
- One canonical operation registry shared by server planning and client execution.
- Each studio owns its own specialty. Collaboration is added only for a real cross-studio dependency.
- A worker action cannot independently declare a project finished; the shared completion contract decides.
- Failed, interrupted, prototype-only or unverified output remains recoverable and must never be relabelled as a finished deliverable.
- A read-only question cannot start production.
- A retry must recover the existing run/stage or stop safely; it must not silently create a duplicate.

## Change control

Any future replacement of `nyx-core` must be a deliberate migration of the planner, operation registry, execution queue, durable ledger, asset provenance, studio adapters, verification contracts, and existing run recovery as one tested change. Deploying a second endpoint alone is not an architecture migration.
