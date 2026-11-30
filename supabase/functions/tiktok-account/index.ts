import { accessToken, admin, corsHeaders, fail, getAccount, getUser, json, requireServerConfig } from "../_shared/tiktok.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return fail("Method not allowed.", 405);
  try {
    requireServerConfig();
    const user = await getUser(request);
    const body = await request.json().catch(() => ({}));
    const action = String(body.action || "status");
    if (action === "disconnect") {
      const { error } = await admin.from("nyx_tiktok_accounts").delete().eq("user_id", user.id);
      if (error) throw new Error(error.message);
      return json({ success: true, connected: false });
    }
    const account = await getAccount(user.id);
    if (!account) return json({ success: true, connected: false });
    if (action === "status") {
      return json({ success: true, connected: true, account: {
        display_name: account.display_name,
        avatar_url: account.avatar_url,
        scopes: account.scopes || []
      }});
    }
    if (action === "creator-info") {
      const token = await accessToken(account);
      const response = await fetch("https://open.tiktokapis.com/v2/post/publish/creator_info/query/", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json; charset=UTF-8" },
        body: "{}"
      });
      const result = await response.json();
      if (!response.ok || result.error?.code !== "ok") throw new Error(result.error?.message || "TikTok could not load creator publishing settings.");
      return json({ success: true, creator: result.data });
    }
    throw new Error("Unknown TikTok account action.");
  } catch (error) {
    return fail(error instanceof Error ? error.message : "TikTok account request failed.", 400);
  }
});
