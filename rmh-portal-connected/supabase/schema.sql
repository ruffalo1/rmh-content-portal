-- RMH Content Portal foundation (Supabase / PostgreSQL)
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  role text not null check (role in ('admin','designer','client')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.content_items (
  id uuid primary key default gen_random_uuid(),
  code text unique,
  title text not null,
  content_type text not null default 'Reel',
  platform text not null default 'Instagram',
  priority text not null default 'Medium' check (priority in ('High','Medium','Low')),
  stage text not null default 'Idea' check (stage in ('Idea','Scripting','Shooting','Editing','Review','Completed','Scheduled','Live')),
  approval text not null default 'Pending' check (approval in ('Pending','Approved','Changes Requested','Rejected')),
  due_date date,
  scheduled_for timestamptz,
  posted_at timestamptz,
  live_url text,
  reference_url text,
  brief text,
  client_feedback text,
  assigned_to uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.content_files (
  id uuid primary key default gen_random_uuid(),
  content_id uuid not null references public.content_items(id) on delete cascade,
  storage_path text not null,
  file_name text not null,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.activity_log (
  id bigint generated always as identity primary key,
  content_id uuid references public.content_items(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  event_type text not null,
  message text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  content_id uuid references public.content_items(id) on delete cascade,
  title text not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create or replace function public.current_role()
returns text language sql stable security definer set search_path = public
as $$ select role from public.profiles where id = auth.uid() and active = true $$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
drop trigger if exists content_items_touch on public.content_items;
create trigger content_items_touch before update on public.content_items
for each row execute function public.touch_updated_at();

-- A client may change only approval + feedback; prevent edits to content, stage, dates, and assignment.
create or replace function public.guard_client_content_update()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if public.current_role() = 'client' then
    if new.title is distinct from old.title
      or new.content_type is distinct from old.content_type
      or new.platform is distinct from old.platform
      or new.priority is distinct from old.priority
      or new.stage is distinct from old.stage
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
  end if;
  return new;
end $$;
drop trigger if exists guard_client_content_update on public.content_items;
create trigger guard_client_content_update before update on public.content_items
for each row execute function public.guard_client_content_update();

alter table public.profiles enable row level security;
alter table public.content_items enable row level security;
alter table public.content_files enable row level security;
alter table public.activity_log enable row level security;
alter table public.notifications enable row level security;

-- Users can see their own profile; admins can manage all profiles.
drop policy if exists "profile self or admin read" on public.profiles;
create policy "profile self or admin read" on public.profiles for select to authenticated
using (id = auth.uid() or public.current_role() = 'admin');
drop policy if exists "admin manage profiles" on public.profiles;
create policy "admin manage profiles" on public.profiles for all to authenticated
using (public.current_role() = 'admin') with check (public.current_role() = 'admin');

-- All active portal members can read content. Admin/designer can edit; client can only change approval fields.
drop policy if exists "active members read content" on public.content_items;
create policy "active members read content" on public.content_items for select to authenticated
using (public.current_role() in ('admin','designer','client'));
drop policy if exists "admin designer insert content" on public.content_items;
create policy "admin designer insert content" on public.content_items for insert to authenticated
with check (public.current_role() in ('admin','designer'));
drop policy if exists "admin designer update content" on public.content_items;
create policy "admin designer update content" on public.content_items for update to authenticated
using (public.current_role() in ('admin','designer')) with check (public.current_role() in ('admin','designer'));
drop policy if exists "client approval update" on public.content_items;
create policy "client approval update" on public.content_items for update to authenticated
using (public.current_role() = 'client' and stage in ('Review','Completed'))
with check (public.current_role() = 'client' and stage in ('Review','Completed'));
drop policy if exists "admin delete content" on public.content_items;
create policy "admin delete content" on public.content_items for delete to authenticated
using (public.current_role() = 'admin');

-- File metadata readable by portal members; uploads restricted to admin/designer.
drop policy if exists "members read file metadata" on public.content_files;
create policy "members read file metadata" on public.content_files for select to authenticated
using (public.current_role() in ('admin','designer','client'));
drop policy if exists "staff manage file metadata" on public.content_files;
create policy "staff manage file metadata" on public.content_files for all to authenticated
using (public.current_role() in ('admin','designer')) with check (public.current_role() in ('admin','designer'));

-- Activity feed is visible to members; inserts come from authenticated portal actions.
drop policy if exists "members read activity" on public.activity_log;
create policy "members read activity" on public.activity_log for select to authenticated
using (public.current_role() in ('admin','designer','client'));
drop policy if exists "members create activity" on public.activity_log;
create policy "members create activity" on public.activity_log for insert to authenticated
with check (actor_id = auth.uid() and public.current_role() in ('admin','designer','client'));

-- Each user sees only their own notifications.
drop policy if exists "own notifications read" on public.notifications;
create policy "own notifications read" on public.notifications for select to authenticated
using (recipient_id = auth.uid());
drop policy if exists "own notifications update" on public.notifications;
create policy "own notifications update" on public.notifications for update to authenticated
using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());

-- Private media bucket. Files are never public by default.
insert into storage.buckets (id, name, public, file_size_limit)
values ('rmh-content', 'rmh-content', false, 524288000)
on conflict (id) do nothing;
drop policy if exists "portal members read rmh media" on storage.objects;
create policy "portal members read rmh media" on storage.objects for select to authenticated
using (bucket_id = 'rmh-content' and public.current_role() in ('admin','designer','client'));
drop policy if exists "staff upload rmh media" on storage.objects;
create policy "staff upload rmh media" on storage.objects for insert to authenticated
with check (bucket_id = 'rmh-content' and public.current_role() in ('admin','designer'));
drop policy if exists "staff update rmh media" on storage.objects;
create policy "staff update rmh media" on storage.objects for update to authenticated
using (bucket_id = 'rmh-content' and public.current_role() in ('admin','designer'))
with check (bucket_id = 'rmh-content' and public.current_role() in ('admin','designer'));
drop policy if exists "admin delete rmh media" on storage.objects;
create policy "admin delete rmh media" on storage.objects for delete to authenticated
using (bucket_id = 'rmh-content' and public.current_role() = 'admin');

-- Realtime for live board and notification updates.
alter publication supabase_realtime add table public.content_items;
alter publication supabase_realtime add table public.notifications;
alter publication supabase_realtime add table public.activity_log;
