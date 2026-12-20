-- RMH portal: admin-only content archive and permanent deletion.
-- Run this once in the Supabase SQL Editor.

alter table public.content_items
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references auth.users(id) on delete set null;

-- A database trigger protects archive fields and permanent deletion even if
-- someone bypasses the UI or attempts a direct API request.
create or replace function public.guard_admin_content_archive_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if lower(coalesce(public.current_role(), '')) <> 'admin' then
    raise exception 'Only Admin can archive, restore, or permanently delete content';
  end if;

  if TG_OP = 'DELETE' then
    if old.archived_at is null then
      raise exception 'Move content to Archive before permanently deleting it';
    end if;
    return old;
  end if;

  return new;
end;
$function$;

drop trigger if exists admin_content_archive_delete_guard on public.content_items;
create trigger admin_content_archive_delete_guard
before update of archived_at, archived_by or delete
on public.content_items
for each row
execute function public.guard_admin_content_archive_delete();

-- RLS allows permanent deletion only for Admin and only after archiving.
drop policy if exists "admin delete archived content" on public.content_items;
create policy "admin delete archived content"
on public.content_items
for delete
to authenticated
using (
  public.current_role() = 'admin'
  and archived_at is not null
);

grant delete on public.content_items to authenticated;
