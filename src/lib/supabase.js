import { createClient } from "@supabase/supabase-js";

const productionUrl = "https://wjlhqrzaihtsuhuyqcau.supabase.co";
const productionPublishableKey = "sb_publishable__cbyLAN0G1m0JbC_uGg5tw_zabom7HQ";

// Vite supplies import.meta.env in browser builds. Node-based tests do not,
// so treat the environment object as optional while preserving production defaults.
const viteEnv = import.meta.env || {};

// Preview builds may target a dedicated test project. Production keeps its
// existing endpoint and public key when preview variables are not supplied.
export const SUPABASE_URL =
  String(viteEnv.VITE_SUPABASE_URL || productionUrl).trim();

export const SUPABASE_PUBLISHABLE_KEY =
  String(viteEnv.VITE_SUPABASE_PUBLISHABLE_KEY || productionPublishableKey).trim();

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
