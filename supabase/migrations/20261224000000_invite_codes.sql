-- NoLista: invite codes
--
-- Every user gets a short, permanent invite code (e.g. KTRM47) shown in
-- Settings. Board owners can invite by code instead of email; the database
-- looks up the account's real sign-in email, so a mistyped or different
-- address can no longer make an invite go nowhere.
--
-- Codes are 4 letters + 2 digits, uppercase, without look-alike characters
-- (no I, L, O, 0, 1). Stored uppercase; lookups ignore case and spaces.
--
-- Also publishes board_invites to Realtime so a new invite shows up on the
-- invitee's Home screen immediately. Realtime applies RLS, so users only
-- receive invites addressed to them (or to boards they own).
--
-- Additive and safe to run more than once.

begin;

-- 1. Code generator ----------------------------------------------------------

create or replace function public.generate_handle()
 returns text
 language plpgsql
 volatile
 set search_path = ''
as $function$
declare
  v_letters constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ';
  v_digits constant text := '23456789';
  v_code text;
  i int;
begin
  loop
    v_code := '';
    for i in 1..4 loop
      v_code := v_code || substr(v_letters, 1 + floor(random() * length(v_letters))::int, 1);
    end loop;
    for i in 1..2 loop
      v_code := v_code || substr(v_digits, 1 + floor(random() * length(v_digits))::int, 1);
    end loop;
    exit when not exists (select 1 from public.profiles where handle = v_code);
  end loop;
  return v_code;
end;
$function$;

revoke execute on function public.generate_handle() from public, anon, authenticated;

-- 2. Column, backfill, constraints ---------------------------------------------

alter table public.profiles add column if not exists handle text;

-- One at a time so generate_handle() sees codes given out earlier in this loop.
do $$
declare
  r record;
begin
  for r in select id from public.profiles where handle is null loop
    update public.profiles set handle = public.generate_handle() where id = r.id;
  end loop;
end
$$;

create unique index if not exists profiles_handle_key on public.profiles (handle);

alter table public.profiles alter column handle set not null;

-- 3. New users get a code at sign-up -------------------------------------------

create or replace function public.handle_new_user()
 returns trigger
 language plpgsql
 security definer
 set search_path = ''
as $function$
begin
  insert into public.profiles (id, email, handle)
  values (new.id, lower(new.email), public.generate_handle());

  insert into public.task_sheets (owner_id, name, type, caching_enabled) values
    (new.id, 'Market', 'market', true),
    (new.id, 'Together', 'together', false),
    (new.id, 'Focus', 'focus', false);

  return new;
end;
$function$;

-- 4. Invite by code --------------------------------------------------------------
--
-- Runs as definer, so it repeats the checks of the "Owners create invites"
-- policy itself. The usual board_invites triggers (pending-invite limit,
-- known users) still fire on the insert. Returns the invitee's name, or
-- their code if they have not set one, for the app to confirm.

create or replace function public.invite_by_handle(p_sheet_id uuid, p_handle text)
 returns text
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_code text := upper(regexp_replace(coalesce(p_handle, ''), '\s', '', 'g'));
  v_user_id uuid;
  v_email text;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;

  if not public.owns_sheet(p_sheet_id) then
    raise exception 'Only the board''s owner can invite people.';
  end if;

  if exists (select 1 from public.task_sheets where id = p_sheet_id and type = 'focus') then
    raise exception 'Focus is private and can''t be shared.';
  end if;

  select p.id, lower(u.email), coalesce(nullif(trim(p.display_name), ''), p.handle)
    into v_user_id, v_email, v_name
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.handle = v_code;

  if v_user_id is null then
    raise exception 'No one has the invite code %.', v_code;
  end if;

  if v_user_id = auth.uid() then
    raise exception 'That''s your own invite code.';
  end if;

  if exists (
    select 1 from public.sheet_collaborators
    where sheet_id = p_sheet_id and user_id = v_user_id
  ) then
    raise exception '% already has access to this board.', v_name;
  end if;

  if exists (
    select 1 from public.board_invites
    where sheet_id = p_sheet_id and invited_email = v_email and status = 'pending'
  ) then
    raise exception '% already has a pending invite to this board.', v_name;
  end if;

  insert into public.board_invites (sheet_id, invited_email, invited_by, status)
  values (p_sheet_id, v_email, auth.uid(), 'pending');

  return v_name;
end;
$function$;

revoke execute on function public.invite_by_handle(uuid, text) from public, anon;
grant execute on function public.invite_by_handle(uuid, text) to authenticated;

-- 5. Live invites ------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'board_invites'
  ) then
    alter publication supabase_realtime add table public.board_invites;
  end if;
end
$$;

commit;
