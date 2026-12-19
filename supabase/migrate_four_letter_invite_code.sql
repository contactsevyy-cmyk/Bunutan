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
  v_code text := upper(btrim(coalesce(p_invite_code, '')));
begin
  select * into v_attempt from public.pin_attempts where normalized_name = v_name for update;
  if found and v_attempt.locked_until is not null and v_attempt.locked_until > now() then
    return false;
  end if;

  select invite_code_hash into v_hash from public.settings where id = true;
  if v_hash is null or v_code !~ '^[A-Z]{4}$' then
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

create or replace function public.admin_set_invite_code(p_invite_code text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_code text := upper(btrim(coalesce(p_invite_code, '')));
begin
  if not public.is_bunutan_admin() then raise exception 'Organizer access required'; end if;
  perform public.run_draw_if_due();
  if v_code !~ '^[A-Z]{4}$' then
    return jsonb_build_object('ok', false, 'error', 'Choose exactly 4 letters for the group invite code.');
  end if;
  update public.settings
    set invite_code_hash = extensions.crypt(v_code, extensions.gen_salt('bf'))
    where id = true and draw_done = false;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'The draw is complete. Reset everything before changing the group invite code.');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

with gate as materialized (
  select pg_advisory_xact_lock(hashtextextended('bunutan.run_draw_if_due', 0)) as lock_result
),
draw_check as materialized (
  select public.run_draw_if_due() as result from gate
),
random_bytes as materialized (
  select extensions.gen_random_bytes(4) as value from draw_check
),
new_code as (
  select string_agg(
    substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ', get_byte(random_bytes.value, n.position) % 26 + 1, 1),
    '' order by n.position
  ) as invite_code
  from random_bytes
  cross join generate_series(0, 3) as n(position)
),
updated as (
  update public.settings as s
  set invite_code_hash = extensions.crypt(new_code.invite_code, extensions.gen_salt('bf'))
  from new_code cross join draw_check
  where s.id = true and s.draw_done = false
  returning s.deadline
)
select new_code.invite_code, updated.deadline
from new_code cross join updated;
