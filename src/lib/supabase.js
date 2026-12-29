import { createClient } from "@supabase/supabase-js";

const productionUrl = "https://wjlhqrzaihtsuhuyqcau.supabase.co";
const productionPublishableKey = "sb_publishable__cbyLAN0G1m0JbC_uGg5tw_zabom7HQ";

// Preview builds may target a dedicated test project. Production keeps its
// existing endpoint and public key when preview variables are not supplied.
export const SUPABASE_URL =
  String(import.meta.env.VITE_SUPABASE_URL || productionUrl).trim();

export const SUPABASE_PUBLISHABLE_KEY =
  String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || productionPublishableKey).trim();

if (!/^https:\/\/[^/]+\.supabase\.co$/.test(SUPABASE_URL)) {
  throw new Error("NYX Supabase URL must be a valid HTTPS Supabase project URL.");
}
if (!SUPABASE_PUBLISHABLE_KEY) {
  throw new Error("NYX Supabase publishable key is missing.");
}

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY
);
