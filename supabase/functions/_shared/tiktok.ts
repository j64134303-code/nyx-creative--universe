import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
export const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
export const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
export const TIKTOK_CLIENT_KEY = Deno.env.get("TIKTOK_CLIENT_KEY") ?? "";
export const TIKTOK_CLIENT_SECRET = Deno.env.get("TIKTOK_CLIENT_SECRET") ?? "";
const ENCRYPTION_KEY = Deno.env.get("TIKTOK_TOKEN_ENCRYPTION_KEY") ?? "";

export const CALLBACK_URL =
  "https://wjlhqrzaihtsuhuyqcau.supabase.co/functions/v1/tiktok-oauth-callback";
export const APP_URL = "https://nyx-creative--universe.pages.dev";

export const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false }
});

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400"
};

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

export function fail(message: string, status = 400): Response {
  return json({ success: false, error: message }, status);
}

export function requireServerConfig(): void {
  const missing = [];
  if (!SUPABASE_URL) missing.push("SUPABASE_URL");
  if (!SUPABASE_ANON_KEY) missing.push("SUPABASE_ANON_KEY");
  if (!SUPABASE_SERVICE_ROLE_KEY) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!TIKTOK_CLIENT_KEY) missing.push("TIKTOK_CLIENT_KEY");
  if (!TIKTOK_CLIENT_SECRET) missing.push("TIKTOK_CLIENT_SECRET");
  if (!ENCRYPTION_KEY) missing.push("TIKTOK_TOKEN_ENCRYPTION_KEY");
  if (missing.length) throw new Error("Missing server secrets: " + missing.join(", "));
}

export async function getUser(request: Request) {
  const header = request.headers.get("Authorization") || "";
  const token = header.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw new Error("Please sign in to NYX first.");
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new Error("Your NYX session is invalid. Please sign in again.");
  return data.user;
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
function encodeBase64(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary);
}
async function cryptoKey() {
  if (ENCRYPTION_KEY.length < 32) throw new Error("TIKTOK_TOKEN_ENCRYPTION_KEY must contain at least 32 random characters.");
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ENCRYPTION_KEY));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function encryptSecret(value: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cryptoKey(), new TextEncoder().encode(value));
  return encodeBase64(new Uint8Array([...iv, ...new Uint8Array(encrypted)]));
}
export async function decryptSecret(value: string): Promise<string> {
  const bytes = decodeBase64(value);
  const iv = bytes.slice(0, 12);
  const ciphertext = bytes.slice(12);
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await cryptoKey(), ciphertext);
  return new TextDecoder().decode(decrypted);
}

export async function getAccount(userId: string) {
  const { data, error } = await admin.from("nyx_tiktok_accounts").select("*").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  if (new Date(data.token_expires_at).getTime() < Date.now() + 60_000) {
    if (!data.refresh_token_enc || (data.refresh_expires_at && new Date(data.refresh_expires_at).getTime() < Date.now())) {
      throw new Error("TikTok authorization expired. Disconnect and connect your account again.");
    }
    const refreshToken = await decryptSecret(data.refresh_token_enc);
    const body = new URLSearchParams({
      client_key: TIKTOK_CLIENT_KEY,
      client_secret: TIKTOK_CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: refreshToken
    });
    const response = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body
    });
    const refreshed = await response.json();
    if (!response.ok || refreshed.error) throw new Error(refreshed.error_description || refreshed.message || "TikTok token refresh failed.");
    const now = Date.now();
    const { error: saveError } = await admin.from("nyx_tiktok_accounts").update({
      access_token_enc: await encryptSecret(refreshed.access_token),
      refresh_token_enc: await encryptSecret(refreshed.refresh_token || refreshToken),
      token_expires_at: new Date(now + Number(refreshed.expires_in || 86400) * 1000).toISOString(),
      refresh_expires_at: new Date(now + Number(refreshed.refresh_expires_in || 31536000) * 1000).toISOString(),
      updated_at: new Date().toISOString()
    }).eq("user_id", userId);
    if (saveError) throw new Error("Could not securely save refreshed TikTok credentials.");
    data.access_token_enc = await encryptSecret(refreshed.access_token);
    data.token_expires_at = new Date(now + Number(refreshed.expires_in || 86400) * 1000).toISOString();
  }
  return data;
}
export async function accessToken(account: Record<string, unknown>): Promise<string> {
  return decryptSecret(String(account.access_token_enc));
}
