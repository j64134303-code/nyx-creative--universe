import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const BUCKETS = ["nyx-project-assets", "nyx-chat-attachments"];
const PAGE_SIZE = 100;
const MAX_OBJECTS = 5000;
const MAX_ACCOUNT_AGE_MS = 6 * 60 * 60 * 1000;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

async function listOwnedObjects(
  admin: ReturnType<typeof createClient>,
  bucket: string,
  prefix: string,
  collected: string[] = []
): Promise<string[]> {
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, {
      limit: PAGE_SIZE,
      offset,
      sortBy: { column: "name", order: "asc" }
    });
    if (error) throw new Error(`Could not inspect ${bucket}/${prefix}: ${error.message}`);

    const entries = Array.isArray(data) ? data : [];
    for (const entry of entries) {
      if (!entry?.name || entry.name === "." || entry.name === "..") continue;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id === null || entry.id === undefined) {
        await listOwnedObjects(admin, bucket, path, collected);
      } else {
        collected.push(path);
        if (collected.length > MAX_OBJECTS) {
          throw new Error("Cleanup stopped: the temporary account exceeds the safe 5,000-file limit.");
        }
      }
    }

    if (entries.length < PAGE_SIZE) break;
  }
  return collected;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json(405, { error: "Method not allowed." });

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
    return json(503, { error: "Cleanup service is not configured. No data was deleted." });
  }

  const authorization = request.headers.get("Authorization") ?? "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return json(401, { error: "A signed-in temporary test session is required." });

  const caller = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${match[1]}` } }
  });
  const { data: authData, error: authError } = await caller.auth.getUser(match[1]);
  const user = authData?.user;
  if (authError || !user) return json(401, { error: "The test session could not be verified." });

  const createdAt = Date.parse(user.created_at || "");
  const age = Date.now() - createdAt;
  // Supabase documents `is_anonymous` as the authoritative user flag.
  // `app_metadata.provider` identifies the first identity provider and is not
  // a reliable discriminator for anonymous sign-ins.
  const isAnonymous = user.is_anonymous === true &&
    !user.email &&
    Number.isFinite(createdAt) &&
    age >= 0 &&
    age <= MAX_ACCOUNT_AGE_MS;

  if (!isAnonymous) {
    return json(403, {
      error: "Refusing cleanup: only a newly-created anonymous E2E test account can be removed.",
      deleted: false
    });
  }

  let body: { confirm?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    return json(400, { error: "A JSON confirmation is required." });
  }
  if (body.confirm !== "DELETE_THIS_ANONYMOUS_TEST_ACCOUNT") {
    return json(400, { error: "Explicit test-account deletion confirmation is required." });
  }

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const removedByBucket: Record<string, number> = {};
  try {
    // Preflight non-cascading actor references before touching storage. These
    // rows can describe moderation actions affecting other users, so cleanup
    // must preserve them and refuse deletion rather than rewrite history.
    const { data: banActorRows, error: banActorError } = await admin
      .from("nyx_game_room_bans")
      .select("banned_by")
      .eq("banned_by", user.id)
      .limit(1);
    if (banActorError) {
      throw new Error(`Could not verify moderation references safely: ${banActorError.message}`);
    }

    const { data: reportReviewerRows, error: reportReviewerError } = await admin
      .from("nyx_game_room_reports")
      .select("reviewed_by")
      .eq("reviewed_by", user.id)
      .limit(1);
    if (reportReviewerError) {
      throw new Error(`Could not verify moderation references safely: ${reportReviewerError.message}`);
    }

    if ((banActorRows?.length ?? 0) > 0 || (reportReviewerRows?.length ?? 0) > 0) {
      return json(409, {
        deleted: false,
        userId: user.id,
        error: "Cleanup refused before deleting files: this test account is referenced by moderation history. Preserve those records and investigate manually."
      });
    }

    for (const bucket of BUCKETS) {
      const paths = await listOwnedObjects(admin, bucket, user.id);
      for (let index = 0; index < paths.length; index += 100) {
        const batch = paths.slice(index, index + 100);
        const { error } = await admin.storage.from(bucket).remove(batch);
        if (error) throw new Error(`Could not remove files from ${bucket}: ${error.message}`);
      }

      const remaining = await listOwnedObjects(admin, bucket, user.id);
      if (remaining.length) {
        throw new Error(`Cleanup verification failed: ${remaining.length} files remain in ${bucket}.`);
      }
      removedByBucket[bucket] = paths.length;
    }

    // Auth foreign keys cascade through NYX projects, conversations, messages,
    // assets, execution records, tasks, memory, and game-room ownership rows.
    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
    if (deleteError) throw new Error(`Storage was cleared, but account deletion failed: ${deleteError.message}`);

    const { data: verification, error: verificationError } = await admin.auth.admin.getUserById(user.id);
    if (verification?.user || !verificationError || !/not found/i.test(verificationError.message)) {
      throw new Error("Account deletion could not be independently verified.");
    }

    return json(200, {
      deleted: true,
      userId: user.id,
      removedByBucket,
      databaseCleanup: "auth-user deletion requested; configured ON DELETE CASCADE constraints apply"
    });
  } catch (error) {
    return json(500, {
      deleted: false,
      userId: user.id,
      removedByBucket,
      error: error instanceof Error ? error.message : "Safe cleanup failed."
    });
  }
});
