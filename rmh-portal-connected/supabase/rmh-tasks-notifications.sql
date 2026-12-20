-- RMH portal: tasks, in-app notifications, and admin-gated client reviews
alter table public.content_items add column if not exists client_notified_at timestamptz;

create table if not exists public.portal_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  content_id uuid references public.content_items(id) on delete cascade,
  title text not null,
  message text not null default '',
  notification_type text not null default 'activity',
  created_by uuid references auth.users(id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.portal_tasks (
  id uuid primary key default gen_random_uuid(),
  assigned_to uuid not null references auth.users(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  content_id uuid references public.content_items(id) on delete cascade,
  title text not null,
  description text not null default '',
  task_type text not null default 'task',
  status text not null default 'open' check (status in ('open','completed','cancelled')),
  due_date date,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.portal_notifications enable row level security;
alter table public.portal_tasks enable row level security;

drop policy if exists "Users read own portal notifications" on public.portal_notifications;
create policy "Users read own portal notifications" on public.portal_notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists "Users update own portal notifications" on public.portal_notifications;
create policy "Users update own portal notifications" on public.portal_notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "Authenticated users create portal notifications" on public.portal_notifications;
create policy "Authenticated users create portal notifications" on public.portal_notifications for insert to authenticated with check (created_by = auth.uid());

drop policy if exists "Users read assigned tasks and admins read all" on public.portal_tasks;
create policy "Users read assigned tasks and admins read all" on public.portal_tasks for select to authenticated using (
  assigned_to = auth.uid() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
);
drop policy if exists "Authenticated users create portal tasks" on public.portal_tasks;
create policy "Authenticated users create portal tasks" on public.portal_tasks for insert to authenticated with check (created_by = auth.uid());
drop policy if exists "Users update assigned tasks and admins update all" on public.portal_tasks;
create policy "Users update assigned tasks and admins update all" on public.portal_tasks for update to authenticated using (
  assigned_to = auth.uid() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
) with check (
  assigned_to = auth.uid() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
);

grant select, insert, update on public.portal_notifications to authenticated;
grant select, insert, update on public.portal_tasks to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.portal_notifications;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.portal_tasks;
exception when duplicate_object then null; when undefined_object then null; end $$;


-- Reliable designer-to-admin review handoff.
-- Runs inside the database so it does not depend on the designer being allowed
-- to look up other profiles from the browser session.
create or replace function public.handle_designer_review_handoff()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  admin_record record;
  admin_count integer := 0;
begin
  if old.stage is distinct from new.stage
     and new.stage = 'Review'
     and exists (
       select 1 from public.profiles p
       where p.id = auth.uid() and lower(coalesce(p.role, '')) = 'designer'
     )
  then
    for admin_record in
      select p.id
      from public.profiles p
      where lower(coalesce(p.role, '')) = 'admin'
    loop
      admin_count := admin_count + 1;

      insert into public.portal_tasks
        (assigned_to, created_by, content_id, title, description, task_type, status, due_date)
      values
        (admin_record.id, auth.uid(), new.id,
         'Admin check: ' || new.title,
         'Designer submitted this item. Check quality before notifying the client.',
         'admin_review', 'open', new.due_date);

      insert into public.portal_notifications
        (user_id, content_id, title, message, notification_type, created_by)
      values
        (admin_record.id, new.id,
         'New content submitted for admin review',
         new.title || ' is waiting for your quality check.',
         'admin_review', auth.uid());
    end loop;

    if admin_count = 0 then
      raise exception 'No Admin profile found. Check that an Admin user has role admin in public.profiles.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists designer_review_handoff on public.content_items;
create trigger designer_review_handoff
after update of stage on public.content_items
for each row
execute function public.handle_designer_review_handoff();

-- Backfill items already sitting in Review, without duplicating existing handoff records.
insert into public.portal_tasks
  (assigned_to, created_by, content_id, title, description, task_type, status, due_date)
select p.id, null, c.id,
       'Admin check: ' || c.title,
       'Designer submitted this item. Check quality before notifying the client.',
       'admin_review', 'open', c.due_date
from public.content_items c
cross join public.profiles p
where c.stage = 'Review'
  and c.client_notified_at is null
  and lower(coalesce(p.role, '')) = 'admin'
  and not exists (
    select 1 from public.portal_tasks t
    where t.assigned_to = p.id
      and t.content_id = c.id
      and t.task_type = 'admin_review'
  );

insert into public.portal_notifications
  (user_id, content_id, title, message, notification_type, created_by)
select p.id, c.id,
       'New content submitted for admin review',
       c.title || ' is waiting for your quality check.',
       'admin_review', null
from public.content_items c
cross join public.profiles p
where c.stage = 'Review'
  and c.client_notified_at is null
  and lower(coalesce(p.role, '')) = 'admin'
  and not exists (
    select 1 from public.portal_notifications n
    where n.user_id = p.id
      and n.content_id = c.id
      and n.notification_type = 'admin_review'
  );



-- Allow client review decisions to move the workflow stage only as part
-- of the matching approval action. All other content fields remain protected.
create or replace function public.guard_client_content_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if public.current_role() = 'client' then
    if new.title is distinct from old.title
      or new.content_type is distinct from old.content_type
      or new.platform is distinct from old.platform
      or new.priority is distinct from old.priority
      or new.due_date is distinct from old.due_date
      or new.scheduled_for is distinct from old.scheduled_for
      or new.posted_at is distinct from old.posted_at
      or new.live_url is distinct from old.live_url
      or new.reference_url is distinct from old.reference_url
      or new.brief is distinct from old.brief
      or new.assigned_to is distinct from old.assigned_to
      or new.code is distinct from old.code then
      raise exception 'Clients may only update approval and feedback fields';
    end if;

    if new.stage is distinct from old.stage and not (
      new.approval is distinct from old.approval
      and (
        (new.approval = 'Approved' and new.stage = 'Completed')
        or (new.approval = 'Changes Requested' and new.stage = 'Editing')
        or (new.approval = 'Rejected' and new.stage = 'Editing')
      )
    ) then
      raise exception 'Clients may only change the workflow stage through a valid review decision';
    end if;
  end if;
  return new;
end;
$function$;


-- Reliable client-to-designer handoff for requested changes.
-- Create the designer task and notification in the database so this works
-- even when the client session cannot read other team members' profiles.
create or replace function public.handle_client_changes_requested()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if old.approval is distinct from new.approval
     and new.approval = 'Changes Requested'
     and new.stage = 'Editing'
     and exists (
       select 1
       from public.profiles p
       where p.id = auth.uid()
         and lower(coalesce(p.role, '')) = 'client'
     )
  then
    insert into public.portal_tasks
      (assigned_to, created_by, content_id, title, description, task_type, status, due_date)
    select p.id, auth.uid(), new.id,
           'Changes requested: ' || new.title,
           coalesce(nullif(new.client_feedback, ''), 'Client requested changes. Please review the feedback.'),
           'changes', 'open', new.due_date
    from public.profiles p
    where lower(coalesce(p.role, '')) = 'designer';

    insert into public.portal_notifications
      (user_id, content_id, title, message, notification_type, created_by)
    select p.id, new.id,
           'Client requested changes',
           new.title || case
             when coalesce(new.client_feedback, '') <> '' then ': ' || new.client_feedback
             else ' needs updates following client review.'
           end,
           'client_feedback', auth.uid()
    from public.profiles p
    where lower(coalesce(p.role, '')) = 'designer';
  end if;

  return new;
end;
$function$;

drop trigger if exists client_changes_designer_handoff on public.content_items;
create trigger client_changes_designer_handoff
after update of approval, stage on public.content_items
for each row
execute function public.handle_client_changes_requested();
