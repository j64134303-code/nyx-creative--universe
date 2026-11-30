import { admin, APP_URL, CALLBACK_URL, encryptSecret, fail, json, requireServerConfig, TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET } from "../_shared/tiktok.ts";

Deno.serve(async (request) => {
  if (request.method !== "GET") return fail("Method not allowed.", 405);
  const incoming = new URL(request.url);
  const code = incoming.searchParams.get("code");
  const state = incoming.searchParams.get("state");
  const oauthError = incoming.searchParams.get("error_description") || incoming.searchParams.get("error");
  const redirect = (result: string) => Response.redirect(APP_URL + "/?tiktok=" + encodeURIComponent(result), 302);
  try {
    requireServerConfig();
    if (oauthError) return redirect("error");
    if (!code || !state) return redirect("invalid");
    const { data: stateRow, error: stateError } = await admin
      .from("nyx_tiktok_oauth_states").select("user_id,expires_at").eq("state", state).maybeSingle();
    if (stateError || !stateRow || new Date(stateRow.expires_at).getTime() < Date.now()) return redirect("invalid");
    await admin.from("nyx_tiktok_oauth_states").delete().eq("state", state);

    const tokenResponse = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_key: TIKTOK_CLIENT_KEY,
        client_secret: TIKTOK_CLIENT_SECRET,
        code,
        grant_type: "authorization_code",
        redirect_uri: CALLBACK_URL
      })
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || tokenData.error || !tokenData.access_token) {
      console.error("TikTok token exchange failed:", tokenData.error || tokenData.message);
      return redirect("error");
    }
    const profileResponse = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url", {
      headers: { Authorization: "Bearer " + tokenData.access_token }
    });
    const profile = await profileResponse.json();
    if (!profileResponse.ok || profile.error?.code !== "ok" || !profile.data?.user?.open_id) {
      console.error("TikTok profile request failed:", profile.error?.code);
      return redirect("error");
    }
    const now = Date.now();
    const { error: saveError } = await admin.from("nyx_tiktok_accounts").upsert({
      user_id: stateRow.user_id,
      open_id: profile.data.user.open_id,
      display_name: profile.data.user.display_name || "TikTok creator",
      avatar_url: profile.data.user.avatar_url || null,
      access_token_enc: await encryptSecret(tokenData.access_token),
      refresh_token_enc: await encryptSecret(tokenData.refresh_token),
      token_expires_at: new Date(now + Number(tokenData.expires_in || 86400) * 1000).toISOString(),
      refresh_expires_at: new Date(now + Number(tokenData.refresh_expires_in || 31536000) * 1000).toISOString(),
      scopes: String(tokenData.scope || "").split(",").filter(Boolean),
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });
    if (saveError) throw new Error(saveError.message);
    return redirect("connected");
  } catch (error) {
    console.error("TikTok OAuth callback error:", error);
    return redirect("error");
  }
});
