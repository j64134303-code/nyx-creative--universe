-- Server-calculated player movement state for authenticated online rooms.
create table if not exists public.nyx_game_room_player_state (
  room_id uuid not null,
  user_id uuid not null,
  x double precision not null default 0,
  y double precision not null default 0,
  z double precision not null default 0,
  yaw double precision not null default 0,
  tick bigint not null default 0,
  last_input_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (room_id,user_id),
  foreign key (room_id,user_id) references public.nyx_game_room_players(room_id,user_id) on delete cascade
);
alter table public.nyx_game_room_player_state enable row level security;
revoke all on public.nyx_game_room_player_state from anon,authenticated;
grant all on public.nyx_game_room_player_state to service_role;

create or replace function public.nyx_game_room_simulate_input(
  p_room_code text,
  p_user_id uuid,
  p_sequence bigint,
  p_input jsonb
) returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  r public.nyx_game_rooms%rowtype;
  p public.nyx_game_room_players%rowtype;
  s public.nyx_game_room_player_state%rowtype;
  keys_value jsonb;
  delta_seconds double precision;
  move_x double precision;
  move_z double precision;
  move_length double precision;
  speed_value double precision:=6.0;
  now_value timestamptz:=clock_timestamp();
begin
  if p_user_id is null or p_sequence is null then
    raise exception 'INVALID_AUTHORITATIVE_INPUT' using errcode='22023';
  end if;
  select * into r from public.nyx_game_rooms where room_code=upper(p_room_code);
  if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
  if r.status<>'active' then raise exception 'GAME_NOT_ACTIVE' using errcode='55000'; end if;
  select * into p from public.nyx_game_room_players
    where room_id=r.id and user_id=p_user_id and role='player' and connected=true for update;
  if not found then raise exception 'NOT_AN_ACTIVE_PLAYER' using errcode='42501'; end if;
  if p.last_input_sequence<>p_sequence then raise exception 'AUTHORITATIVE_SEQUENCE_MISMATCH' using errcode='22023'; end if;
  select * into s from public.nyx_game_room_player_state where room_id=r.id and user_id=p_user_id for update;
  if not found then
    insert into public.nyx_game_room_player_state(room_id,user_id,last_input_at)
    values(r.id,p_user_id,now_value) returning * into s;
  end if;
  delta_seconds:=least(0.1,greatest(0.016,extract(epoch from (now_value-s.last_input_at))));
  keys_value:=case when jsonb_typeof(p_input->'keys')='array' then p_input->'keys' else '[]'::jsonb end;
  move_x:=(case when keys_value ? 'd' or keys_value ? 'ArrowRight' then 1 else 0 end)
         -(case when keys_value ? 'a' or keys_value ? 'ArrowLeft' then 1 else 0 end);
  move_z:=(case when keys_value ? 's' or keys_value ? 'ArrowDown' then 1 else 0 end)
         -(case when keys_value ? 'w' or keys_value ? 'ArrowUp' then 1 else 0 end);
  move_length:=sqrt(move_x*move_x+move_z*move_z);
  if move_length>1 then move_x:=move_x/move_length;move_z:=move_z/move_length;end if;
  update public.nyx_game_room_player_state set
    x=s.x+move_x*speed_value*delta_seconds,
    z=s.z+move_z*speed_value*delta_seconds,
    tick=s.tick+1,last_input_at=now_value,updated_at=now_value
    where room_id=r.id and user_id=p_user_id returning * into s;
  return jsonb_build_object(
    'ok',true,'roomId',r.id,'roomCode',r.room_code,'userId',p_user_id,
    'sequence',p_sequence,'state',jsonb_build_object('x',s.x,'y',s.y,'z',s.z,'yaw',s.yaw,'tick',s.tick),
    'serverTime',now_value
  );
end;
$$;
revoke all on function public.nyx_game_room_simulate_input(text,uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.nyx_game_room_simulate_input(text,uuid,bigint,jsonb) to service_role;

create or replace function public.nyx_game_room_snapshot(p_room_code text,p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  r public.nyx_game_rooms%rowtype;
begin
  select * into r from public.nyx_game_rooms where room_code=upper(p_room_code);
  if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
  if not exists(select 1 from public.nyx_game_room_players where room_id=r.id and user_id=p_user_id) then
    raise exception 'NOT_A_ROOM_MEMBER' using errcode='42501';
  end if;
  return jsonb_build_object(
    'ok',true,'roomId',r.id,'roomCode',r.room_code,'hostId',r.host_user_id,
    'status',r.status,'revision',r.revision,'config',r.config,
    'players',(select coalesce(jsonb_agg(jsonb_build_object(
      'userId',p.user_id,'displayName',p.display_name,'role',p.role,
      'slot',p.player_slot,'team',p.team_id,'connected',p.connected,
      'lastInputSequence',p.last_input_sequence,
      'state',case when s.user_id is null then null else jsonb_build_object('x',s.x,'y',s.y,'z',s.z,'yaw',s.yaw,'tick',s.tick) end
    ) order by p.player_slot nulls last,p.joined_at),'[]'::jsonb)
    from public.nyx_game_room_players p
    left join public.nyx_game_room_player_state s on s.room_id=p.room_id and s.user_id=p.user_id
    where p.room_id=r.id)
  );
end;
$$;
revoke all on function public.nyx_game_room_snapshot(text,uuid) from public,anon,authenticated;
grant execute on function public.nyx_game_room_snapshot(text,uuid) to service_role;
