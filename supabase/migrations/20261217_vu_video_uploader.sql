-- Applied to the my-day Supabase project (iqekfoywkywyhlpgmhwy) on 2026-12-17.
-- All objects use the vu_ prefix so they don't touch the my-day tables.
-- See the migration history in Supabase: vu_video_uploader_init, vu_lock_price, vu_function_grants.

create table public.vu_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin','uploader')),
  display_name text not null,
  created_at timestamptz not null default now()
);

create table public.vu_settings (
  id int primary key default 1 check (id = 1),
  price_upload int not null default 10 check (price_upload >= 0),
  price_social int not null default 15 check (price_social >= 0),
  updated_at timestamptz not null default now()
);
insert into public.vu_settings (id) values (1);

create table public.vu_videos (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null default auth.uid() references auth.users(id),
  topic text,
  title text not null,
  copy jsonb not null default '{}'::jsonb,
  file_name text not null,
  file_size bigint not null,
  service text not null default 'up' check (service in ('up','social')),
  price int not null,
  scheduled_at timestamptz,
  created_at timestamptz not null default now()
);
create index vu_videos_created_at_idx on public.vu_videos (created_at desc);

create table public.vu_targets (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.vu_videos(id) on delete cascade,
  platform text not null check (platform in ('yt','ig','tt')),
  status text not null default 'pending'
    check (status in ('pending','uploading','scheduled','published','failed')),
  progress real not null default 0,
  external_id text,
  asset_id text,
  error text,
  published_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (video_id, platform)
);
create index vu_targets_video_idx on public.vu_targets (video_id);

create or replace function public.vu_is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.vu_members m where m.user_id = auth.uid());
$$;
create or replace function public.vu_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.vu_members m where m.user_id = auth.uid() and m.role = 'admin');
$$;

create or replace function public.vu_set_price() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.vu_settings;
begin
  if tg_op = 'INSERT' or new.service is distinct from old.service then
    select * into s from public.vu_settings where id = 1;
    new.price := case when new.service = 'social' then s.price_social else s.price_upload end;
  else
    new.price := old.price;
  end if;
  return new;
end $$;
create trigger vu_videos_price before insert or update on public.vu_videos
for each row execute function public.vu_set_price();

create or replace function public.vu_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger vu_targets_touch before update on public.vu_targets for each row execute function public.vu_touch();
create trigger vu_settings_touch before update on public.vu_settings for each row execute function public.vu_touch();

revoke execute on function public.vu_is_member() from public, anon;
revoke execute on function public.vu_is_admin() from public, anon;
grant execute on function public.vu_is_member() to authenticated;
grant execute on function public.vu_is_admin() to authenticated;
revoke execute on function public.vu_set_price() from public, anon, authenticated;
revoke execute on function public.vu_touch() from public, anon, authenticated;

alter table public.vu_members enable row level security;
alter table public.vu_settings enable row level security;
alter table public.vu_videos enable row level security;
alter table public.vu_targets enable row level security;

create policy "vu members read members" on public.vu_members for select to authenticated using (public.vu_is_member());
create policy "vu members read settings" on public.vu_settings for select to authenticated using (public.vu_is_member());
create policy "vu admin updates settings" on public.vu_settings for update to authenticated using (public.vu_is_admin()) with check (public.vu_is_admin());
create policy "vu members read videos" on public.vu_videos for select to authenticated using (public.vu_is_member());
create policy "vu members add videos" on public.vu_videos for insert to authenticated with check (public.vu_is_member() and created_by = auth.uid());
create policy "vu admin or owner updates videos" on public.vu_videos for update to authenticated
  using (public.vu_is_admin() or created_by = auth.uid()) with check (public.vu_is_admin() or created_by = auth.uid());
create policy "vu admin deletes videos" on public.vu_videos for delete to authenticated using (public.vu_is_admin());
create policy "vu members read targets" on public.vu_targets for select to authenticated using (public.vu_is_member());
create policy "vu members add targets" on public.vu_targets for insert to authenticated with check (
  public.vu_is_member() and exists (select 1 from public.vu_videos v where v.id = video_id and (v.created_by = auth.uid() or public.vu_is_admin())));
create policy "vu members update targets" on public.vu_targets for update to authenticated using (public.vu_is_member()) with check (public.vu_is_member());
