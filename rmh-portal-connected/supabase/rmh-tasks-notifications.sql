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
