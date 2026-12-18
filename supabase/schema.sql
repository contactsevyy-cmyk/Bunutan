-- Bunutan (Secret Santa) database
-- Organizer: contact.sevyy@gmail.com
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  pin_hash text not null,
  wish_list text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint participants_name_not_blank check (length(btrim(name)) between 1 and 80),
  constraint participants_wish_length check (char_length(wish_list) <= 1000)
);
create unique index if not exists participants_name_unique_ci on public.participants (lower(btrim(name)));

create table if not exists public.draws (
  id uuid primary key default gen_random_uuid(),
  giver_id uuid not null unique references public.participants(id) on delete cascade,
  receiver_id uuid not null unique references public.participants(id) on delete cascade,
  drawn_at timestamptz not null default now(),
  constraint draws_no_self_pick check (giver_id <> receiver_id)
);

create table if not exists public.settings (
  id boolean primary key default true check (id),
  registration_open boolean not null default false,
  deadline timestamptz,
  draw_done boolean not null default false,
  invite_code_hash text
);
alter table public.settings add column if not exists invite_code_hash text;
insert into public.settings (id, registration_open, deadline, draw_done)
values (true, false, null, false) on conflict (id) do nothing;

create table if not exists public.pin_attempts (
  normalized_name text primary key,
  failures integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.participants enable row level security;
alter table public.draws enable row level security;
alter table public.settings enable row level security;
alter table public.pin_attempts enable row level security;

revoke all on public.participants, public.draws, public.settings, public.pin_attempts from public, anon, authenticated;
grant select on public.participants, public.draws, public.settings to authenticated;

create or replace function public.is_bunutan_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) = lower('contact.sevyy@gmail.com');
$$;

drop policy if exists "Admin reads participants" on public.participants;
create policy "Admin reads participants" on public.participants
  for select to authenticated using (public.is_bunutan_admin());
drop policy if exists "Admin reads draws" on public.draws;
create policy "Admin reads draws" on public.draws
  for select to authenticated using (public.is_bunutan_admin());
drop policy if exists "Admin reads settings" on public.settings;
create policy "Admin reads settings" on public.settings
  for select to authenticated using (public.is_bunutan_admin());
grant execute on function public.is_bunutan_admin() to authenticated;

create or replace function public.record_failed_access(p_name text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_name text := case
    when length(btrim(coalesce(p_name, ''))) between 1 and 80 then lower(btrim(p_name))
    else '[invalid]'
  end;
begin
  insert into public.pin_attempts (normalized_name, failures, locked_until, updated_at)
    values (v_name, 1, null, now())
  on conflict (normalized_name) do update set
    failures = case when public.pin_attempts.locked_until is not null and public.pin_attempts.locked_until <= now() then 1 else public.pin_attempts.failures + 1 end,
    locked_until = case when (case when public.pin_attempts.locked_until is not null and public.pin_attempts.locked_until <= now() then 1 else public.pin_attempts.failures + 1 end) >= 5 then now() + interval '5 minutes' else null end,
    updated_at = now();
end;
$$;

create or replace function public.verify_invite_code(p_name text, p_invite_code text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v_name text := case
    when length(btrim(coalesce(p_name, ''))) between 1 and 80 then lower(btrim(p_name))
    else '[invalid]'
  end;
  v_hash text;
  v_attempt public.pin_attempts%rowtype;
  v_code text := btrim(coalesce(p_invite_code, ''));
begin
  select * into v_attempt from public.pin_attempts where normalized_name = v_name for update;
  if found and v_attempt.locked_until is not null and v_attempt.locked_until > now() then
    return false;
  end if;

  select invite_code_hash into v_hash from public.settings where id = true;
  if v_hash is null or octet_length(v_code) > 72 or v_code = '' then
    perform public.record_failed_access(p_name);
    return false;
  end if;
  if extensions.crypt(v_code, v_hash) <> v_hash then
    perform public.record_failed_access(p_name);
    return false;
  end if;
  return true;
end;
$$;

drop function if exists public.register_participant(text, text, text);
drop function if exists public.update_wish(text, text, text);
drop function if exists public.get_my_result(text, text);
drop function if exists public.check_pin(text, text);

create or replace function public.run_draw_if_due()
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_settings public.settings%rowtype;
  v_count integer;
  v_ids uuid[];
  v_drawn_at timestamptz;
  i integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('bunutan.run_draw_if_due', 0));
  select * into v_settings from public.settings where id = true for update;
  if not found or v_settings.draw_done or not v_settings.registration_open
     or v_settings.deadline is null or now() <= v_settings.deadline then
    return;
  end if;

  select count(*) into v_count from public.participants;
  update public.settings set registration_open = false where id = true;
  if v_count < 3 then
    return;
  end if;

  select array_agg(id order by random()) into v_ids from public.participants;
  v_drawn_at := now();
  for i in 1..array_length(v_ids, 1) loop
    insert into public.draws (giver_id, receiver_id, drawn_at)
    values (v_ids[i], v_ids[case when i = array_length(v_ids, 1) then 1 else i + 1 end], v_drawn_at);
  end loop;
  update public.settings set draw_done = true, registration_open = false where id = true;
end;
$$;

create or replace function public.get_status()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_settings public.settings%rowtype;
  v_count integer;
  v_phase text;
begin
  perform public.run_draw_if_due();
  select * into v_settings from public.settings where id = true;
  select count(*) into v_count from public.participants;
  if v_settings.draw_done then
    v_phase := 'done';
  elsif v_settings.registration_open and v_settings.deadline is not null and now() <= v_settings.deadline then
    v_phase := 'open';
  elsif v_settings.deadline is not null and now() > v_settings.deadline then
    v_phase := 'closed_waiting';
  else
    v_phase := 'not_started';
  end if;
  return jsonb_build_object('phase', v_phase, 'deadline', v_settings.deadline,
    'server_time', now(), 'participant_count', v_count);
end;
$$;

create or replace function public.check_pin(p_name text, p_pin text, p_invite_code text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_name text := lower(btrim(coalesce(p_name, '')));
  v_id uuid;
  v_hash text;
  v_attempt public.pin_attempts%rowtype;
begin
  if not public.verify_invite_code(p_name, p_invite_code) then
    return null;
  end if;

  select * into v_attempt from public.pin_attempts where normalized_name = v_name for update;
  if found and v_attempt.locked_until is not null and v_attempt.locked_until > now() then
    return null;
  end if;

  if v_name = '' or p_pin is null or p_pin !~ '^[0-9]{4}$' then
    perform public.record_failed_access(p_name);
    return null;
  end if;

  select id, pin_hash into v_id, v_hash from public.participants where lower(btrim(name)) = v_name;
  if v_id is not null and extensions.crypt(p_pin, v_hash) = v_hash then
    delete from public.pin_attempts where normalized_name = v_name;
    return v_id;
  end if;

  perform public.record_failed_access(p_name);
  return null;
end;
$$;

create or replace function public.register_participant(p_name text, p_pin text, p_wish text, p_invite_code text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_settings public.settings%rowtype;
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  perform public.run_draw_if_due();
  select * into v_settings from public.settings where id = true;
  if not coalesce(v_settings.registration_open, false) or v_settings.deadline is null or now() > v_settings.deadline then
    return jsonb_build_object('ok', false, 'error', 'Registration is closed.');
  end if;
  if length(v_name) < 1 or length(v_name) > 80 then
    return jsonb_build_object('ok', false, 'error', 'Please enter a name of 1 to 80 characters.');
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'error', 'Your PIN must be exactly 4 numbers.');
  end if;
  if char_length(coalesce(p_wish, '')) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'Your wish list must be 1000 characters or fewer.');
  end if;
  if not public.verify_invite_code(v_name, p_invite_code) then
    return jsonb_build_object('ok', false, 'error', 'The invite code is incorrect or temporarily locked. Ask the organizer for the current code.');
  end if;
  if exists (select 1 from public.participants where lower(btrim(name)) = lower(v_name)) then
    return jsonb_build_object('ok', false, 'error', 'That name is already in the list. Choose Edit my wish list or ask the organizer.');
  end if;
  insert into public.participants (name, pin_hash, wish_list)
    values (v_name, extensions.crypt(p_pin, extensions.gen_salt('bf')), coalesce(p_wish, ''))
    returning id into v_id;
  delete from public.pin_attempts where normalized_name = lower(v_name);
  return jsonb_build_object('ok', true, 'participant_id', v_id);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'That name is already in the list.');
end;
$$;

create or replace function public.update_wish(p_name text, p_pin text, p_wish text, p_invite_code text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_settings public.settings%rowtype;
begin
  perform public.run_draw_if_due();
  select * into v_settings from public.settings where id = true;
  if not coalesce(v_settings.registration_open, false) or v_settings.deadline is null or now() > v_settings.deadline then
    return jsonb_build_object('ok', false, 'error', 'Registration is closed. Wish lists can no longer be changed.');
  end if;
  if char_length(coalesce(p_wish, '')) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'Your wish list must be 1000 characters or fewer.');
  end if;
  v_id := public.check_pin(p_name, p_pin, p_invite_code);
  if v_id is null then
    return jsonb_build_object('ok', false, 'error', 'Invite code, name, or PIN is incorrect, or there have been too many tries. Wait 5 minutes and try again.');
  end if;
  update public.participants set wish_list = coalesce(p_wish, ''), updated_at = now() where id = v_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.get_my_result(p_name text, p_pin text, p_invite_code text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_settings public.settings%rowtype;
  v_receiver_name text;
  v_receiver_wish text;
begin
  perform public.run_draw_if_due();
  select * into v_settings from public.settings where id = true;
  v_id := public.check_pin(p_name, p_pin, p_invite_code);
  if v_id is null then
    return jsonb_build_object('ok', false, 'error', 'Invite code, name, or PIN is incorrect, or there have been too many tries. Wait 5 minutes and try again.');
  end if;
  if not coalesce(v_settings.draw_done, false) then
    return jsonb_build_object('ok', true, 'phase', 'waiting', 'my_wish',
      (select wish_list from public.participants where id = v_id),
      'deadline', v_settings.deadline, 'server_time', now(), 'message',
      case when v_settings.deadline is not null and now() <= v_settings.deadline
        then 'Draw happens in:'
        else 'The organizer is checking the participant count. Please check back soon.' end);
  end if;
  select p.name, p.wish_list into v_receiver_name, v_receiver_wish
    from public.draws d join public.participants p on p.id = d.receiver_id
    where d.giver_id = v_id;
  if v_receiver_name is null then
    return jsonb_build_object('ok', false, 'error', 'Your result is not available yet. Please ask the organizer.');
  end if;
  return jsonb_build_object('ok', true, 'phase', 'done', 'receiver_name', v_receiver_name, 'receiver_wish', v_receiver_wish);
end;
$$;

create or replace function public.admin_open_registration(p_hours numeric)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_deadline timestamptz;
begin
  if not public.is_bunutan_admin() then raise exception 'Organizer access required'; end if;
  if p_hours is null or p_hours <= 0 or p_hours > 720 then
    return jsonb_build_object('ok', false, 'error', 'Choose a time between 0 and 720 hours.');
  end if;
  if not exists (select 1 from public.settings where id = true and invite_code_hash is not null) then
    return jsonb_build_object('ok', false, 'error', 'Set a group invite code before opening registration.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('bunutan.run_draw_if_due', 0));
  perform public.run_draw_if_due();
  if exists (select 1 from public.settings where id = true and draw_done) then
    return jsonb_build_object('ok', false, 'error', 'The draw is complete. Reset everything before starting a new party.');
  end if;
  v_deadline := now() + make_interval(secs => (p_hours * 3600)::double precision);
  update public.settings set registration_open = true, deadline = v_deadline where id = true;
  return jsonb_build_object('ok', true, 'deadline', v_deadline);
end;
$$;

create or replace function public.admin_set_invite_code(p_invite_code text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_code text := btrim(coalesce(p_invite_code, ''));
begin
  if not public.is_bunutan_admin() then raise exception 'Organizer access required'; end if;
  perform public.run_draw_if_due();
  if char_length(v_code) < 12 or octet_length(v_code) > 72 then
    return jsonb_build_object('ok', false, 'error', 'Choose a code of at least 12 characters and no more than 72 bytes.');
  end if;
  update public.settings
    set invite_code_hash = extensions.crypt(v_code, extensions.gen_salt('bf'))
    where id = true;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.admin_add_participant(p_name text, p_wish text default '')
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_random bytea := extensions.gen_random_bytes(4);
  v_pin text := lpad(((
    (get_byte(v_random, 0)::bigint << 24) +
    (get_byte(v_random, 1)::bigint << 16) +
    (get_byte(v_random, 2)::bigint << 8) +
    get_byte(v_random, 3)::bigint
  ) % 10000)::text, 4, '0');
  v_settings public.settings%rowtype;
begin
  if not public.is_bunutan_admin() then raise exception 'Organizer access required'; end if;
  perform public.run_draw_if_due();
  select * into v_settings from public.settings where id = true;
  if coalesce(v_settings.draw_done, false) then
    return jsonb_build_object('ok', false, 'error', 'The draw is complete. Participants cannot be added.');
  end if;
  if v_settings.deadline is not null and now() > v_settings.deadline then
    return jsonb_build_object('ok', false, 'error', 'The deadline has passed. Extend registration before adding participants.');
  end if;
  if length(v_name) < 1 or length(v_name) > 80 then return jsonb_build_object('ok', false, 'error', 'Name must be 1 to 80 characters.'); end if;
  if char_length(coalesce(p_wish, '')) > 1000 then return jsonb_build_object('ok', false, 'error', 'Wish list must be 1000 characters or fewer.'); end if;
  insert into public.participants (name, pin_hash, wish_list)
    values (v_name, extensions.crypt(v_pin, extensions.gen_salt('bf')), coalesce(p_wish, ''));
  return jsonb_build_object('ok', true, 'pin', v_pin);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'That name is already in the list.');
end;
$$;

create or replace function public.admin_remove_participant(p_participant_id uuid)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_bunutan_admin() then raise exception 'Organizer access required'; end if;
  perform public.run_draw_if_due();
  if exists (select 1 from public.settings where id = true and draw_done) then
    return jsonb_build_object('ok', false, 'error', 'Participants cannot be removed after the draw.');
  end if;
  delete from public.participants where id = p_participant_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.admin_reset_pin(p_participant_id uuid)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_random bytea := extensions.gen_random_bytes(4);
  v_pin text := lpad(((
    (get_byte(v_random, 0)::bigint << 24) +
    (get_byte(v_random, 1)::bigint << 16) +
    (get_byte(v_random, 2)::bigint << 8) +
    get_byte(v_random, 3)::bigint
  ) % 10000)::text, 4, '0');
begin
  if not public.is_bunutan_admin() then raise exception 'Organizer access required'; end if;
  perform public.run_draw_if_due();
  if not exists (select 1 from public.participants where id = p_participant_id) then return jsonb_build_object('ok', false, 'error', 'That participant no longer exists.'); end if;
  update public.participants set pin_hash = extensions.crypt(v_pin, extensions.gen_salt('bf')), updated_at = now() where id = p_participant_id;
  delete from public.pin_attempts where normalized_name = (select lower(btrim(name)) from public.participants where id = p_participant_id);
  return jsonb_build_object('ok', true, 'pin', v_pin);
end;
$$;

create or replace function public.admin_reset_all()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_bunutan_admin() then raise exception 'Organizer access required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('bunutan.run_draw_if_due', 0));
  perform public.run_draw_if_due();
  delete from public.draws;
  delete from public.participants;
  delete from public.pin_attempts;
  update public.settings set registration_open = false, deadline = null, draw_done = false where id = true;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.is_bunutan_admin() from public, anon, authenticated;
revoke all on function public.record_failed_access(text) from public, anon, authenticated;
revoke all on function public.verify_invite_code(text, text) from public, anon, authenticated;
revoke all on function public.run_draw_if_due() from public, anon, authenticated;
revoke all on function public.check_pin(text, text, text) from public, anon, authenticated;
revoke all on function public.get_status() from public, anon, authenticated;
revoke all on function public.register_participant(text, text, text, text) from public, anon, authenticated;
revoke all on function public.update_wish(text, text, text, text) from public, anon, authenticated;
revoke all on function public.get_my_result(text, text, text) from public, anon, authenticated;
revoke all on function public.admin_open_registration(numeric) from public, anon, authenticated;
revoke all on function public.admin_set_invite_code(text) from public, anon, authenticated;
revoke all on function public.admin_add_participant(text, text) from public, anon, authenticated;
revoke all on function public.admin_remove_participant(uuid) from public, anon, authenticated;
revoke all on function public.admin_reset_pin(uuid) from public, anon, authenticated;
revoke all on function public.admin_reset_all() from public, anon, authenticated;

grant execute on function public.get_status() to anon, authenticated;
grant execute on function public.register_participant(text, text, text, text) to anon, authenticated;
grant execute on function public.update_wish(text, text, text, text) to anon, authenticated;
grant execute on function public.get_my_result(text, text, text) to anon, authenticated;
grant execute on function public.admin_open_registration(numeric) to authenticated;
grant execute on function public.admin_set_invite_code(text) to authenticated;
grant execute on function public.admin_add_participant(text, text) to authenticated;
grant execute on function public.admin_remove_participant(uuid) to authenticated;
grant execute on function public.admin_reset_pin(uuid) to authenticated;
grant execute on function public.admin_reset_all() to authenticated;
