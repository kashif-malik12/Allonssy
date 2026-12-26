-- Final pre-release glue (2026-12-26)
-- 1. Track pro lead email notification delivery (pro_leads.notified_at)
-- 2. Allow 'search_alert' in public.notifications.type check constraint

alter table public.pro_leads
  add column if not exists notified_at timestamptz;

do $$
declare
  v_def text;
  v_new text;
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c join pg_class t on c.conrelid=t.oid
  where t.relname='notifications' and c.conname='notifications_type_check';
  if v_def is not null and v_def not like '%search_alert%' then
    v_new := regexp_replace(v_def, '\]\)', ', ''search_alert''::text])');
    execute 'alter table public.notifications drop constraint notifications_type_check';
    execute 'alter table public.notifications add constraint notifications_type_check ' || v_new;
  end if;
end $$;

notify pgrst, 'reload schema';
