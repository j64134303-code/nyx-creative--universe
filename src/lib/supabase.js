import { createClient } from "@supabase/supabase-js";

// Preview and local test builds can target an isolated Supabase project without
// changing the production defaults used by existing deployments.
export const SUPABASE_URL =
  import.meta.env?.VITE_SUPABASE_URL ||
  "https://wjlhqrzaihtsuhuyqcau.supabase.co";

export const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY ||
  "sb_publishable__cbyLAN0G1m0JbC_uGg5tw_zabom7HQ";

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY
);
