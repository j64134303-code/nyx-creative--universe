import { admin, APP_URL, CALLBACK_URL, corsHeaders, fail, getUser, json, requireServerConfig, TIKTOK_CLIENT_KEY } from "../_shared/tiktok.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return fail("Method not allowed.", 405);
  try {
    requireServerConfig();
    const user = await getUser(request);
    const stateBytes = crypto.getRandomValues(new Uint8Array(32));
    const state = Array.from(stateBytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const { error } = await admin.from("nyx_tiktok_oauth_states").insert({
      state, user_id: user.id, expires_at: expiresAt
    });
    if (error) throw new Error(error.message);
    const params = new URLSearchParams({
      client_key: TIKTOK_CLIENT_KEY,
      response_type: "code",
      scope: "user.info.basic,video.publish,video.upload",
      redirect_uri: CALLBACK_URL,
      state
    });
    return json({ success: true, authorization_url: "https://www.tiktok.com/v2/auth/authorize/?" + params.toString() });
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Could not start TikTok connection.", 400);
  }
});
