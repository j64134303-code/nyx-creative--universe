-- Private Realtime broadcast authorization for NYX game rooms.
create schema if not exists private;
create or replace function private.nyx_game_can_read_topic(p_topic text)
returns boolean language sql security definer set search_path='' as $$
 select exists(select 1 from public.nyx_game_room_players p
 join public.nyx_game_rooms r on r.id=p.room_id
 where p.user_id=(select auth.uid()) and p.connected=true
 and p_topic=('nyx-game:' || r.id::text));
$$;
revoke all on function private.nyx_game_can_read_topic(text) from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.nyx_game_can_read_topic(text) to authenticated;
drop policy if exists "NYX game room members can receive private broadcasts" on realtime.messages;
create policy "NYX game room members can receive private broadcasts"
on realtime.messages for select to authenticated
using (realtime.messages.extension='broadcast' and private.nyx_game_can_read_topic(realtime.topic()));
