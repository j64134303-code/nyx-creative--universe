-- NYX Game Studio persistent room foundation.
create table if not exists public.nyx_game_rooms (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique,
  host_user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'NYX Game Room',
  status text not null default 'lobby' check (status in ('lobby','active','finished')),
  config jsonb not null default '{}'::jsonb,
  revision bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.nyx_game_room_players (
  room_id uuid not null references public.nyx_game_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null default 'Player',
  role text not null default 'player' check (role in ('player','spectator')),
  player_slot bigint,
  team_id integer not null default 0,
  connected boolean not null default true,
  last_input_sequence bigint not null default 0,
  last_input_at timestamptz,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (room_id,user_id),
  check ((role='spectator' and player_slot is null) or (role='player' and player_slot is not null))
);
create unique index if not exists nyx_game_room_player_slot_uq
  on public.nyx_game_room_players(room_id,player_slot) where role='player';
create index if not exists nyx_game_room_players_user_idx on public.nyx_game_room_players(user_id,room_id);
create table if not exists public.nyx_game_room_events (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.nyx_game_rooms(id) on delete cascade,
  revision bigint not null,
  event_type text not null,
  actor_user_id uuid,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique(room_id,revision)
);
create index if not exists nyx_game_room_events_replay_idx on public.nyx_game_room_events(room_id,revision);
alter table public.nyx_game_rooms enable row level security;
alter table public.nyx_game_room_players enable row level security;
alter table public.nyx_game_room_events enable row level security;
revoke all on public.nyx_game_rooms,public.nyx_game_room_players,public.nyx_game_room_events from anon,authenticated;
grant all on public.nyx_game_rooms,public.nyx_game_room_players,public.nyx_game_room_events to service_role;
grant usage,select on sequence public.nyx_game_room_events_id_seq to service_role;

create or replace function public.nyx_game_room_create(p_room_code text,p_host_user_id uuid,p_title text,p_config jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_room public.nyx_game_rooms%rowtype;
begin
 if p_host_user_id is null or p_room_code !~ '^[A-Z0-9]{5,12}$' then raise exception 'INVALID_ROOM_REQUEST' using errcode='22023'; end if;
 insert into public.nyx_game_rooms(room_code,host_user_id,title,config)
 values(p_room_code,p_host_user_id,left(coalesce(nullif(trim(p_title),''),'NYX Game Room'),100),coalesce(p_config,'{}'::jsonb))
 returning * into v_room;
 insert into public.nyx_game_room_players(room_id,user_id,display_name,role,player_slot,team_id)
 values(v_room.id,p_host_user_id,'Host','player',0,0);
 update public.nyx_game_rooms set revision=1 where id=v_room.id;
 insert into public.nyx_game_room_events(room_id,revision,event_type,actor_user_id,payload)
 values(v_room.id,1,'room:created',p_host_user_id,jsonb_build_object('roomCode',v_room.room_code));
 return jsonb_build_object('roomId',v_room.id,'roomCode',v_room.room_code,'revision',1,'status','lobby');
end; $$;

create or replace function public.nyx_game_room_action(p_action text,p_room_code text,p_user_id uuid,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 r public.nyx_game_rooms%rowtype; p public.nyx_game_room_players%rowtype;
 role_value text; slot_value bigint; team_value integer; seq_value bigint;
 rev bigint; event_value jsonb; max_players bigint; infra_capacity bigint; max_spectators bigint; n bigint;
 now_value timestamptz:=clock_timestamp();
begin
 if p_user_id is null or p_action not in ('join','start','leave','input','state') then raise exception 'INVALID_GAME_ACTION' using errcode='22023'; end if;
 select * into r from public.nyx_game_rooms where room_code=upper(p_room_code) for update;
 if not found then raise exception 'ROOM_NOT_FOUND' using errcode='P0002'; end if;
 if p_action='join' then
  role_value:=case when p_payload->>'role'='spectator' then 'spectator' else 'player' end;
  select * into p from public.nyx_game_room_players where room_id=r.id and user_id=p_user_id;
  if found then
   update public.nyx_game_room_players set connected=true,last_seen_at=now_value where room_id=r.id and user_id=p_user_id returning * into p;
   return jsonb_build_object('ok',true,'reconnected',true,'roomId',r.id,'roomCode',r.room_code,'revision',r.revision,'role',p.role,'slot',p.player_slot);
  end if;
  if r.status='finished' then raise exception 'ROOM_FINISHED' using errcode='55000'; end if;
  if r.status='active' and coalesce((r.config->>'allowLateJoin')::boolean,true)=false then raise exception 'LATE_JOIN_DISABLED' using errcode='55000'; end if;
  if role_value='spectator' then
   if coalesce((r.config->>'allowSpectators')::boolean,false)=false then raise exception 'SPECTATORS_DISABLED' using errcode='55000'; end if;
   select count(*) into n from public.nyx_game_room_players where room_id=r.id and role='spectator';
   max_spectators:=nullif(r.config->>'maxSpectators','')::bigint;
   if max_spectators is not null and n>=max_spectators then raise exception 'SPECTATOR_LIMIT_REACHED' using errcode='54000'; end if;
   slot_value:=null; team_value:=0;
  else
   select count(*) into n from public.nyx_game_room_players where room_id=r.id and role='player';
   max_players:=nullif(r.config->>'maxPlayers','')::bigint;
   infra_capacity:=nullif(r.config->>'infrastructureCapacity','')::bigint;
   if max_players is not null and n>=max_players then raise exception 'ROOM_FULL' using errcode='54000'; end if;
   if infra_capacity is not null and n>=infra_capacity then raise exception 'INFRASTRUCTURE_CAPACITY_REACHED' using errcode='54000'; end if;
   select coalesce(max(player_slot),0)+1 into slot_value from public.nyx_game_room_players where room_id=r.id and role='player';
   team_value:=greatest(2,least(10000,coalesce((r.config->>'teamCount')::integer,2)));
   select t.team_id into team_value from generate_series(0,team_value-1) t(team_id)
   left join (select team_id,count(*) n from public.nyx_game_room_players where room_id=r.id and role='player' group by team_id) c on c.team_id=t.team_id
   order by coalesce(c.n,0),t.team_id limit 1;
  end if;
  insert into public.nyx_game_room_players(room_id,user_id,display_name,role,player_slot,team_id)
  values(r.id,p_user_id,left(coalesce(nullif(trim(p_payload->>'displayName'),''),'Player'),40),role_value,slot_value,team_value);
  update public.nyx_game_rooms set revision=revision+1,updated_at=now_value where id=r.id returning revision into rev;
  event_value:=jsonb_build_object('type','player:joined','userId',p_user_id,'role',role_value,'slot',slot_value,'team',team_value,'revision',rev);
  insert into public.nyx_game_room_events(room_id,revision,event_type,actor_user_id,payload) values(r.id,rev,'player:joined',p_user_id,event_value);
  return jsonb_build_object('ok',true,'roomId',r.id,'roomCode',r.room_code,'revision',rev,'role',role_value,'slot',slot_value,'team',team_value,'event',event_value);
 elsif p_action='start' then
  if p_user_id<>r.host_user_id then raise exception 'HOST_ONLY' using errcode='42501'; end if;
  if r.status<>'lobby' then raise exception 'ROOM_NOT_IN_LOBBY' using errcode='55000'; end if;
  update public.nyx_game_rooms set status='active',revision=revision+1,updated_at=now_value where id=r.id returning revision into rev;
  event_value:=jsonb_build_object('type','session:started','revision',rev);
  insert into public.nyx_game_room_events(room_id,revision,event_type,actor_user_id,payload) values(r.id,rev,'session:started',p_user_id,event_value);
  return jsonb_build_object('ok',true,'revision',rev,'event',event_value);
 elsif p_action='leave' then
  update public.nyx_game_room_players set connected=false,last_seen_at=now_value where room_id=r.id and user_id=p_user_id returning * into p;
  if not found then raise exception 'NOT_A_ROOM_MEMBER' using errcode='42501'; end if;
  update public.nyx_game_rooms set revision=revision+1,updated_at=now_value where id=r.id returning revision into rev;
  event_value:=jsonb_build_object('type','player:left','userId',p_user_id,'revision',rev);
  insert into public.nyx_game_room_events(room_id,revision,event_type,actor_user_id,payload) values(r.id,rev,'player:left',p_user_id,event_value);
  return jsonb_build_object('ok',true,'revision',rev,'event',event_value);
 elsif p_action='input' then
  select * into p from public.nyx_game_room_players where room_id=r.id and user_id=p_user_id and role='player' and connected=true for update;
  if not found then raise exception 'NOT_AN_ACTIVE_PLAYER' using errcode='42501'; end if;
  if r.status<>'active' then raise exception 'GAME_NOT_ACTIVE' using errcode='55000'; end if;
  if octet_length(coalesce(p_payload->'input','{}'::jsonb)::text)>2048 then raise exception 'INPUT_TOO_LARGE' using errcode='22023'; end if;
  seq_value:=(p_payload->>'sequence')::bigint;
  if seq_value is null or seq_value<=p.last_input_sequence then raise exception 'STALE_INPUT_SEQUENCE' using errcode='22023'; end if;
  if p.last_input_at is not null and now_value-p.last_input_at<interval '16 milliseconds' then raise exception 'INPUT_RATE_LIMITED' using errcode='54000'; end if;
  update public.nyx_game_room_players set last_input_sequence=seq_value,last_input_at=now_value,last_seen_at=now_value where room_id=r.id and user_id=p_user_id;
  return jsonb_build_object('ok',true,'roomId',r.id,'revision',r.revision,'userId',p_user_id,'sequence',seq_value,'input',p_payload->'input');
 else
  if not exists(select 1 from public.nyx_game_room_players where room_id=r.id and user_id=p_user_id) then raise exception 'NOT_A_ROOM_MEMBER' using errcode='42501'; end if;
  return jsonb_build_object('ok',true,'roomId',r.id,'roomCode',r.room_code,'hostId',r.host_user_id,'status',r.status,'revision',r.revision,'config',r.config,
   'players',(select coalesce(jsonb_agg(jsonb_build_object('userId',user_id,'displayName',display_name,'role',role,'slot',player_slot,'team',team_id,'connected',connected) order by player_slot nulls last,joined_at),'[]'::jsonb) from public.nyx_game_room_players where room_id=r.id));
 end if;
end; $$;
revoke all on function public.nyx_game_room_create(text,uuid,text,jsonb) from public,anon,authenticated;
revoke all on function public.nyx_game_room_action(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.nyx_game_room_create(text,uuid,text,jsonb) to service_role;
grant execute on function public.nyx_game_room_action(text,text,uuid,jsonb) to service_role;
