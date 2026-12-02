-- NYX TikTok OAuth state and encrypted account-token storage.
-- Tokens are encrypted by the Edge Functions and are never readable by browser clients.
create table if not exists public.nyx_tiktok_oauth_states (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists nyx_tiktok_oauth_states_expiry_idx
  on public.nyx_tiktok_oauth_states (expires_at);

create table if not exists public.nyx_tiktok_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  open_id text not null,
  display_name text,
  avatar_url text,
  access_token_enc text not null,
  refresh_token_enc text not null,
  token_expires_at timestamptz not null,
  refresh_expires_at timestamptz,
  scopes text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.nyx_tiktok_oauth_states enable row level security;
alter table public.nyx_tiktok_accounts enable row level security;

-- Intentionally no client-facing RLS policies. Only the Edge Functions' service-role
-- client may read/write OAuth states or encrypted TikTok credentials.
revoke all on public.nyx_tiktok_oauth_states from anon, authenticated;
revoke all on public.nyx_tiktok_accounts from anon, authenticated;
grant all on public.nyx_tiktok_oauth_states to service_role;
grant all on public.nyx_tiktok_accounts to service_role;
