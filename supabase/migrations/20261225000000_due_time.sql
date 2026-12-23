-- NoLista: reminder time per item
--
-- tasks.due_time is an optional wall-clock time (no time zone, like
-- due_date). Items with a time are reminded at that time on their due date;
-- items without one use the default time from the phone's Settings.
--
-- handle_task_recurrence() now copies due_time to the next occurrence
-- ("add on top"); "recur on complete" updates the row in place, so the time
-- stays as it is.
--
-- Additive and safe to run more than once.

begin;

alter table public.tasks add column if not exists due_time time;

create or replace function public.handle_task_recurrence()
 returns trigger
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_base_date date;
  v_next_date date;
begin
  if new.is_done = true and old.is_done = false and new.recurrence_rule is not null then
    v_base_date := coalesce(new.due_date, current_date);

    v_next_date := case new.recurrence_rule
      when 'daily' then v_base_date + interval '1 day'
      when 'weekly' then v_base_date + interval '7 days'
      when 'monthly' then v_base_date + interval '1 month'
      else v_base_date + interval '1 day'
    end;

    if new.recurrence_strategy = 'recur_on_complete' then
      update public.tasks
      set is_done = false,
          due_date = v_next_date,
          next_due_date = v_next_date
      where id = new.id;
    else
      insert into public.tasks (
        sheet_id, title, is_done, due_date, due_time, recurrence_rule, recurrence_strategy, next_due_date, created_by
      ) values (
        new.sheet_id, new.title, false, v_next_date, new.due_time, new.recurrence_rule, new.recurrence_strategy, v_next_date, new.created_by
      );
    end if;
  end if;

  return new;
end;
$function$;

commit;
