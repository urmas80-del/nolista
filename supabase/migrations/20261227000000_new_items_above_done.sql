-- NoLista: new items go to the end of the open items, above done ones
--
-- Before, a new item (or one moved in from another board) was appended to
-- the very end, below items already ticked. Now an open item is placed
-- right after the last open item. Done items arriving (e.g. in a merge)
-- still go to the very end.
--
-- If the done items sit too close to make room, they are shifted down in
-- one update (positions only, so this trigger doesn't fire again). Bulk
-- copies still keep their order: each row sees the ones inserted before it.
--
-- Safe to run more than once.

begin;

create or replace function public.set_task_position()
 returns trigger
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_last_open double precision;
  v_next double precision;
  v_first double precision;
begin
  if not ((tg_op = 'INSERT' and new.position is null)
          or (tg_op = 'UPDATE' and new.sheet_id is distinct from old.sheet_id)) then
    return new;
  end if;

  -- Done items: append at the very end, as before.
  if new.is_done then
    select coalesce(max(t.position), 0) + 1024 into new.position
    from public.tasks t
    where t.sheet_id = new.sheet_id;
    return new;
  end if;

  select max(t.position) into v_last_open
  from public.tasks t
  where t.sheet_id = new.sheet_id and not t.is_done;

  if v_last_open is null then
    -- No open items yet: go above everything (all done, or empty list).
    select min(t.position) into v_first
    from public.tasks t
    where t.sheet_id = new.sheet_id;
    new.position := coalesce(v_first - 1024, 1024);
    return new;
  end if;

  new.position := v_last_open + 1024;

  select min(t.position) into v_next
  from public.tasks t
  where t.sheet_id = new.sheet_id and t.position > v_last_open;

  -- Make room by moving everything below the open items further down.
  if v_next is not null and v_next <= new.position then
    update public.tasks t
    set position = t.position + (new.position - v_next) + 1048576
    where t.sheet_id = new.sheet_id and t.position > v_last_open;
  end if;

  return new;
end;
$function$;

commit;
