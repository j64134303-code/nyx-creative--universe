-- Persistent room-level game moderation and host-visible reports.
create table if not exists public.nyx_game_room_bans (
  room_id uuid not null references public.nyx_game_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  banned_by uuid not null references auth.users(id),
  reason text not null default '',
  created_at timestamptz not null default now(),
  primary key (room_id,user_id)
);
create index if not exists nyx_game_room_bans_user_idx on public.nyx_game_room_bans(user_id,room_id);
alter table public.nyx_game_room_bans enable row level security;
revoke all on public.nyx_game_room_bans from anon,authenticated;
grant all on public.nyx_game_room_bans to service_role;

create table if not exists public.nyx_game_room_reports (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.nyx_game_rooms(id) on delete cascade,
  reporter_user_id uuid not null references auth.users(id) on delete cascade,
  target_user_id uuid not null references auth.users(id) on delete cascade,
  category text not null default 'conduct' check (category in ('conduct','harassment','cheating','spam','unsafe-content','other')),
  detail text not null default '',
  status text not null default 'open' check (status in ('open','reviewed','resolved','dismissed')),
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz
);
create index if not exists nyx_game_room_reports_room_status_idx on public.nyx_game_room_reports(room_id,status,created_at desc);
alter table public.nyx_game_room_reports enable row level security;
revoke all on public.nyx_game_room_reports from anon,authenticated;
grant all on public.nyx_game_room_reports to service_role;

create or replace function public.nyx_game_reject_banned_member()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists (
    select 1 from public.nyx_game_room_bans b
    where b.room_id=new.room_id and b.user_id=new.user_id
  ) then
    raise exception 'ROOM_BANNED' using errcode='42501';
  end if;
  return new;
end;
$$;
drop trigger if exists nyx_game_room_ban_guard on public.nyx_game_room_players;
create trigger nyx_game_room_ban_guard
before insert or update of room_id,user_id on public.nyx_game_room_players
for each row execute function public.nyx_game_reject_banned_member();

create or replace function public.nyx_game_room_moderate(
  p_action text,
  p_room_code text,
  p_actor_user_id uuid,
  p_target_user_id uuid default null,
  p_reason text default ''
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  r public.nyx_game_rooms%rowtype;
  report_id bigint;
  reports jsonb;
  reason_value text:=left(coalesce(p_reason,''),500);
begin
  if p_actor_user_id is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  select * into r from public.nyx_game_rooms where room_code=upper(p_room_code) for update;
  if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
  if not exists(select 1 from public.nyx_game_room_players where room_id=r.id and user_id=p_actor_user_id) then
    raise exception 'ROOM_MEMBERSHIP_REQUIRED' using errcode='42501';
  end if;

  if p_action='report' then
    if p_target_user_id is null or p_target_user_id=p_actor_user_id then raise exception 'INVALID_REPORT_TARGET' using errcode='22023'; end if;
    if not exists(select 1 from public.nyx_game_room_players where room_id=r.id and user_id=p_target_user_id) then
      raise exception 'TARGET_NOT_IN_ROOM' using errcode='P0002';
    end if;
    insert into public.nyx_game_room_reports(room_id,reporter_user_id,target_user_id,detail)
    values(r.id,p_actor_user_id,p_target_user_id,reason_value)
    returning id into report_id;
    return jsonb_build_object('success',true,'action','reported','reportId',report_id,'status','open');
  end if;

  if p_actor_user_id<>r.host_user_id then raise exception 'HOST_ONLY_ACTION' using errcode='42501'; end if;

  if p_action='list_reports' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',id,'reporterUserId',reporter_user_id,'targetUserId',target_user_id,
      'detail',detail,'category',category,'status',status,'createdAt',created_at
    ) order by created_at desc),'[]'::jsonb) into reports
    from public.nyx_game_room_reports where room_id=r.id;
    return jsonb_build_object('success',true,'reports',reports);
  elsif p_action='review_report' then
    update public.nyx_game_room_reports set status='reviewed',reviewed_by=p_actor_user_id,reviewed_at=now()
    where room_id=r.id and id::text=coalesce(p_reason,'');
    if not found then raise exception 'REPORT_NOT_FOUND' using errcode='P0002'; end if;
    return jsonb_build_object('success',true,'action','reviewed');
  elsif p_action='ban' then
    if p_target_user_id is null or p_target_user_id=r.host_user_id then raise exception 'INVALID_BAN_TARGET' using errcode='22023'; end if;
    if not exists(select 1 from public.nyx_game_room_players where room_id=r.id and user_id=p_target_user_id) then
      raise exception 'TARGET_NOT_IN_ROOM' using errcode='P0002';
    end if;
    insert into public.nyx_game_room_bans(room_id,user_id,banned_by,reason)
    values(r.id,p_target_user_id,p_actor_user_id,reason_value)
    on conflict(room_id,user_id) do update set banned_by=excluded.banned_by,reason=excluded.reason,created_at=now();
    delete from public.nyx_game_room_players where room_id=r.id and user_id=p_target_user_id;
    update public.nyx_game_rooms set revision=revision+1,updated_at=now() where id=r.id;
    insert into public.nyx_game_room_events(room_id,revision,event_type,actor_user_id,payload)
    values(r.id,r.revision+1,'player-banned',p_actor_user_id,jsonb_build_object('targetUserId',p_target_user_id,'reason',reason_value));
    return jsonb_build_object('success',true,'action','banned','targetUserId',p_target_user_id,'persistent',true);
  elsif p_action='unban' then
    if p_target_user_id is null then raise exception 'INVALID_BAN_TARGET' using errcode='22023'; end if;
    delete from public.nyx_game_room_bans where room_id=r.id and user_id=p_target_user_id;
    return jsonb_build_object('success',true,'action','unbanned','targetUserId',p_target_user_id);
  end if;
  raise exception 'UNSUPPORTED_MODERATION_ACTION' using errcode='22023';
end;
$$;
revoke all on function public.nyx_game_room_moderate(text,text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.nyx_game_room_moderate(text,text,uuid,uuid,text) to service_role;
