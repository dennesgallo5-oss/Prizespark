-- PrizeSpark phase 2: seller applications, item listings, and listing photos.
--
-- Security model, in plain terms:
--   * A buyer can submit one seller application and read only their own.
--   * They can change it only after an administrator asks for more information.
--     That change sets the application back to pending.
--   * Only an administrator can approve, reject, or ask for more information,
--     and only through decide_seller_application().
--   * Nobody can review their own application.
--   * Approval sets the applicant's role to seller through set_user_role(),
--     which writes the activity log. The decision is logged as well.
--   * A verified seller is an account whose role is seller.
--   * Only a verified seller can create or change a listing, and only their own.
--   * Publishing is rejected in the database unless the listing owner is a seller.
--   * Anonymous visitors and buyers can read published listings only.
--   * Listing photos live in the listing-photos bucket. Images only, 5 MiB max.
--     A seller can write only under their own account folder, and only for a
--     listing they own. Draft photos are not public. Published listing photos are.
--   * Publish, unpublish, and application decisions are written to audit_events.

-- ---------------------------------------------------------------------------
-- Seller applications
-- ---------------------------------------------------------------------------

create table public.seller_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  business_name text not null,
  contact_info text not null,
  description text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'more_info')),
  decision_reason text,
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint seller_applications_business_name_length check (
    char_length(business_name) between 1 and 120
    and business_name = btrim(business_name)
  ),
  constraint seller_applications_contact_length check (
    char_length(contact_info) between 1 and 200
    and contact_info = btrim(contact_info)
  ),
  constraint seller_applications_description_length check (
    char_length(description) between 1 and 1000
    and description = btrim(description)
  ),
  constraint seller_applications_reason_length check (
    decision_reason is null
    or (
      char_length(decision_reason) between 1 and 500
      and decision_reason = btrim(decision_reason)
    )
  ),
  constraint seller_applications_reason_when_needed check (
    (
      status in ('rejected', 'more_info')
      and decision_reason is not null
    )
    or (
      status in ('pending', 'approved')
      and decision_reason is null
    )
  )
);

comment on table public.seller_applications is
  'One application per account. Status is pending, approved, rejected, or more_info. Decisions go through decide_seller_application().';

create index seller_applications_status_idx on public.seller_applications (status);

alter table public.seller_applications enable row level security;

create or replace function public.seller_applications_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  applicant_role text;
begin
  if tg_op = 'UPDATE' and new.id is distinct from old.id then
    raise exception 'application id cannot be changed'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
    raise exception 'application owner cannot be changed'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
  end if;

  select role
    into applicant_role
  from public.profiles
  where id = new.user_id;

  if applicant_role is null then
    raise exception 'application account was not found'
      using errcode = 'P0002';
  end if;

  -- The local seed script inserts the sample pending application.
  -- The flag is transaction-local and is not available through the API.
  if current_setting('prizespark.allow_seed', true) = '1' and tg_op = 'INSERT' then
    if applicant_role is distinct from 'buyer' then
      raise exception 'only a buyer can apply to sell'
        using errcode = '42501';
    end if;
    new.status := 'pending';
    new.decision_reason := null;
    new.decided_by := null;
    new.decided_at := null;
    new.updated_at := now();
    return new;
  end if;

  -- Administrators decide through decide_seller_application(), which sets this flag.
  if current_setting('prizespark.allow_application_decision', true) = '1' and tg_op = 'UPDATE' then
    new.updated_at := now();
    return new;
  end if;

  if auth.uid() is null or new.user_id is distinct from auth.uid() then
    raise exception 'you can only change your own application'
      using errcode = '42501';
  end if;

  if applicant_role is distinct from 'buyer' then
    raise exception 'only a buyer can apply to sell'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.decision_reason := null;
    new.decided_by := null;
    new.decided_at := null;
    new.updated_at := now();
    return new;
  end if;

  if old.status is distinct from 'more_info' then
    raise exception 'an application can only be updated after more information was requested'
      using errcode = '42501';
  end if;

  if new.status is distinct from 'pending' then
    raise exception 'resubmitting an application sets it back to pending'
      using errcode = '42501';
  end if;

  new.decision_reason := null;
  new.decided_by := null;
  new.decided_at := null;
  new.updated_at := now();
  return new;
end;
$$;

create trigger seller_applications_before_write
  before insert or update on public.seller_applications
  for each row
  execute function public.seller_applications_before_write();

create or replace function public.decide_seller_application(
  application_id uuid,
  decision text,
  reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  app public.seller_applications%rowtype;
  applicant_role text;
  applicant_email text;
  trimmed text;
  action_name text;
begin
  if actor is null or not public.is_admin() then
    raise exception 'only an admin can review applications'
      using errcode = '42501';
  end if;

  if decision is null or decision not in ('approved', 'rejected', 'more_info') then
    raise exception 'invalid application decision'
      using errcode = '22023';
  end if;

  select *
    into app
  from public.seller_applications
  where id = application_id
  for update;

  if not found then
    raise exception 'application not found'
      using errcode = 'P0002';
  end if;

  if app.user_id = actor then
    raise exception 'you cannot review your own application'
      using errcode = '42501';
  end if;

  if app.status is distinct from 'pending' then
    raise exception 'only a pending application can be reviewed'
      using errcode = '42501';
  end if;

  trimmed := nullif(btrim(coalesce(reason, '')), '');

  if decision in ('rejected', 'more_info') then
    if trimmed is null or char_length(trimmed) > 500 then
      raise exception 'a reason is required'
        using errcode = '22023';
    end if;
  else
    trimmed := null;
  end if;

  select role, email
    into applicant_role, applicant_email
  from public.profiles
  where id = app.user_id;

  if applicant_role is null then
    raise exception 'application account was not found'
      using errcode = 'P0002';
  end if;

  if decision = 'approved' and applicant_role = 'admin' then
    raise exception 'an administrator account cannot be approved through an application'
      using errcode = '42501';
  end if;

  if decision = 'approved' then
    perform public.set_user_role(app.user_id, 'seller');
  end if;

  perform set_config('prizespark.allow_application_decision', '1', true);

  update public.seller_applications
  set status = decision,
      decision_reason = trimmed,
      decided_by = actor,
      decided_at = now()
  where id = app.id;

  perform set_config('prizespark.allow_application_decision', '0', true);

  action_name := case decision
    when 'approved' then 'application.approve'
    when 'rejected' then 'application.reject'
    else 'application.moreinfo'
  end;

  perform public.write_audit_event(
    actor,
    action_name,
    'seller_application',
    app.id::text,
    jsonb_build_object(
      'status', app.status,
      'user_id', app.user_id,
      'email', applicant_email,
      'business_name', app.business_name
    ),
    jsonb_build_object(
      'status', decision,
      'user_id', app.user_id,
      'email', applicant_email,
      'business_name', app.business_name,
      'reason', trimmed
    )
  );
end;
$$;

comment on function public.decide_seller_application(uuid, text, text) is
  'Administrator-only application decision. Approval also calls set_user_role(). Writes the activity log. Cannot be used on the caller''s own application.';

revoke all on function public.decide_seller_application(uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.decide_seller_application(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Listings
-- ---------------------------------------------------------------------------

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  description text not null,
  category text not null,
  condition text not null,
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint listings_title_length check (
    char_length(title) between 1 and 120
    and title = btrim(title)
  ),
  constraint listings_description_length check (
    char_length(description) between 1 and 4000
    and description = btrim(description)
  ),
  constraint listings_category_check check (
    category in ('electronics', 'home', 'fashion', 'sports', 'collectibles', 'other')
  ),
  constraint listings_condition_check check (
    condition in ('new', 'like_new', 'good', 'fair', 'poor')
  ),
  constraint listings_published_timestamp check (
    (status = 'published' and published_at is not null)
    or (status = 'draft' and published_at is null)
  )
);

comment on table public.listings is
  'Item listings. status is draft or published. There is no price. Only a seller can publish, and the database enforces that.';

create index listings_seller_id_idx on public.listings (seller_id);
create index listings_published_idx on public.listings (published_at desc) where status = 'published';

alter table public.listings enable row level security;

create or replace function public.listings_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  owner_is_seller boolean;
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id or new.seller_id is distinct from old.seller_id then
      raise exception 'listing owner cannot be changed'
        using errcode = '42501';
    end if;
    new.created_at := old.created_at;
  end if;

  if new.status not in ('draft', 'published') then
    raise exception 'invalid listing status'
      using errcode = '22023';
  end if;

  select exists (
    select 1
    from public.profiles
    where id = new.seller_id
      and role = 'seller'
  )
    into owner_is_seller;

  if new.status = 'published' and not owner_is_seller then
    raise exception 'only a verified seller can publish a listing'
      using errcode = '42501';
  end if;

  if current_setting('prizespark.allow_seed', true) is distinct from '1' then
    if auth.uid() is null or auth.uid() is distinct from new.seller_id then
      raise exception 'you can only change your own listings'
        using errcode = '42501';
    end if;

    if not owner_is_seller then
      raise exception 'only a verified seller can manage listings'
        using errcode = '42501';
    end if;
  end if;

  if new.status = 'published' then
    if tg_op = 'INSERT' or old.status is distinct from 'published' then
      new.published_at := now();
    end if;
  else
    new.published_at := null;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger listings_before_write
  before insert or update on public.listings
  for each row
  execute function public.listings_before_write();

create or replace function public.listings_after_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  action_name text;
  after_state jsonb;
begin
  if tg_op = 'INSERT' and new.status = 'published' then
    action_name := 'listing.publish';
  elsif tg_op = 'UPDATE' and old.status is distinct from 'published' and new.status = 'published' then
    action_name := 'listing.publish';
  elsif tg_op = 'UPDATE' and old.status = 'published' and new.status is distinct from 'published' then
    action_name := 'listing.unpublish';
  else
    return null;
  end if;

  after_state := jsonb_build_object(
    'status', new.status,
    'title', new.title,
    'seller_id', new.seller_id
  );

  if current_setting('prizespark.allow_seed', true) = '1' then
    after_state := after_state || jsonb_build_object('via', 'local-seed');
  end if;

  perform public.write_audit_event(
    auth.uid(),
    action_name,
    'listing',
    new.id::text,
    case
      when tg_op = 'UPDATE' then jsonb_build_object('status', old.status, 'title', old.title)
      else null
    end,
    after_state
  );

  return null;
end;
$$;

create trigger listings_after_write
  after insert or update on public.listings
  for each row
  execute function public.listings_after_write();

-- ---------------------------------------------------------------------------
-- Listing photos
-- ---------------------------------------------------------------------------

create table public.listing_photos (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete cascade,
  storage_path text not null unique,
  content_type text not null,
  byte_size integer not null,
  created_at timestamptz not null default now(),
  constraint listing_photos_type_check check (
    content_type in ('image/jpeg', 'image/png', 'image/webp', 'image/gif')
  ),
  constraint listing_photos_size_check check (byte_size between 1 and 5242880),
  constraint listing_photos_path_check check (
    storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
  )
);

comment on table public.listing_photos is
  'Photo metadata for a listing. The file is in the listing-photos storage bucket. At most 4 photos, images only, 5 MiB each.';

create index listing_photos_listing_id_idx on public.listing_photos (listing_id);

alter table public.listing_photos enable row level security;

create or replace function public.listing_photos_before_insert()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  owner_id uuid;
  owner_is_seller boolean;
  photo_count integer;
  extension text;
begin
  select l.seller_id, p.role = 'seller'
    into owner_id, owner_is_seller
  from public.listings l
  join public.profiles p on p.id = l.seller_id
  where l.id = new.listing_id;

  if owner_id is null then
    raise exception 'listing not found'
      using errcode = 'P0002';
  end if;

  if split_part(new.storage_path, '/', 1) is distinct from owner_id::text
     or split_part(new.storage_path, '/', 2) is distinct from new.listing_id::text
     or split_part(new.storage_path, '/', 4) <> '' then
    raise exception 'photo path must stay inside the seller listing folder'
      using errcode = '42501';
  end if;

  extension := lower(regexp_replace(new.storage_path, '^.*\.', ''));
  if (new.content_type = 'image/jpeg' and extension not in ('jpg', 'jpeg'))
     or (new.content_type = 'image/png' and extension <> 'png')
     or (new.content_type = 'image/webp' and extension <> 'webp')
     or (new.content_type = 'image/gif' and extension <> 'gif') then
    raise exception 'photo file type does not match the file name'
      using errcode = '22023';
  end if;

  if current_setting('prizespark.allow_seed', true) is distinct from '1' then
    if auth.uid() is null or auth.uid() is distinct from owner_id or not owner_is_seller then
      raise exception 'only the verified seller can add photos to this listing'
        using errcode = '42501';
    end if;
  elsif not owner_is_seller then
    raise exception 'only a verified seller can add listing photos'
      using errcode = '42501';
  end if;

  select count(*)
    into photo_count
  from public.listing_photos
  where listing_id = new.listing_id;

  if photo_count >= 4 then
    raise exception 'a listing can have at most 4 photos'
      using errcode = '22023';
  end if;

  return new;
end;
$$;

create trigger listing_photos_before_insert
  before insert on public.listing_photos
  for each row
  execute function public.listing_photos_before_insert();

-- Photo files are removed through the Storage API. Direct deletes on
-- storage.objects are rejected by Supabase, so a database trigger cannot
-- remove the file.

-- ---------------------------------------------------------------------------
-- Storage bucket and policies
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'listing-photos',
  'listing-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']::text[]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.listing_photo_is_public(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.listings l
    where l.status = 'published'
      and l.seller_id::text = split_part(object_name, '/', 1)
      and l.id::text = split_part(object_name, '/', 2)
  );
$$;

comment on function public.listing_photo_is_public(text) is
  'True when the storage path is inside a published listing folder. Used by storage read rules.';

create or replace function public.seller_owns_listing_path(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.listings l
    join public.profiles p on p.id = l.seller_id
    where l.seller_id = auth.uid()
      and p.role = 'seller'
      and l.seller_id::text = split_part(object_name, '/', 1)
      and l.id::text = split_part(object_name, '/', 2)
  );
$$;

comment on function public.seller_owns_listing_path(text) is
  'True when the signed-in seller owns the listing named in this storage path.';

revoke all on function public.listing_photo_is_public(text) from public, anon, authenticated, service_role;
grant execute on function public.listing_photo_is_public(text) to anon, authenticated;

revoke all on function public.seller_owns_listing_path(text) from public, anon, authenticated, service_role;
grant execute on function public.seller_owns_listing_path(text) to authenticated;

create policy listing_photos_storage_read
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'listing-photos'
    and (
      public.listing_photo_is_public(name)
      or (
        auth.uid() is not null
        and split_part(name, '/', 1) = auth.uid()::text
      )
    )
  );

create policy listing_photos_storage_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'listing-photos'
    and public.seller_owns_listing_path(name)
  );

create policy listing_photos_storage_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'listing-photos'
    and auth.uid() is not null
    and split_part(name, '/', 1) = auth.uid()::text
  );

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on table public.seller_applications from public, anon, authenticated, service_role;
revoke all on table public.listings from public, anon, authenticated, service_role;
revoke all on table public.listing_photos from public, anon, authenticated, service_role;

grant select on table public.seller_applications to authenticated;
grant insert (user_id, business_name, contact_info, description)
  on table public.seller_applications to authenticated;
grant update (business_name, contact_info, description, status)
  on table public.seller_applications to authenticated;

grant select on table public.listings to anon, authenticated;
grant insert (seller_id, title, description, category, condition, status)
  on table public.listings to authenticated;
grant update (title, description, category, condition, status)
  on table public.listings to authenticated;

grant select on table public.listing_photos to anon, authenticated;
grant insert (listing_id, storage_path, content_type, byte_size)
  on table public.listing_photos to authenticated;
grant delete on table public.listing_photos to authenticated;

grant select on table public.seller_applications to service_role;
grant select on table public.listings to service_role;
grant select on table public.listing_photos to service_role;

-- ---------------------------------------------------------------------------
-- Row level security policies
-- ---------------------------------------------------------------------------

create policy seller_applications_select_own
  on public.seller_applications
  for select
  to authenticated
  using (user_id = auth.uid());

create policy seller_applications_select_admin
  on public.seller_applications
  for select
  to authenticated
  using (public.is_admin());

create policy seller_applications_insert_own
  on public.seller_applications
  for insert
  to authenticated
  with check (user_id = auth.uid());

create policy seller_applications_update_own
  on public.seller_applications
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy listings_select_published
  on public.listings
  for select
  to anon, authenticated
  using (status = 'published');

create policy listings_select_own
  on public.listings
  for select
  to authenticated
  using (seller_id = auth.uid());

create policy listings_insert_own
  on public.listings
  for insert
  to authenticated
  with check (
    seller_id = auth.uid()
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.role = 'seller'
    )
  );

create policy listings_update_own
  on public.listings
  for update
  to authenticated
  using (seller_id = auth.uid())
  with check (seller_id = auth.uid());

create policy listing_photos_select_public
  on public.listing_photos
  for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.listings l
      where l.id = listing_id
        and l.status = 'published'
    )
  );

create policy listing_photos_select_own
  on public.listing_photos
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.listings l
      where l.id = listing_id
        and l.seller_id = auth.uid()
    )
  );

create policy listing_photos_insert_own
  on public.listing_photos
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.listings l
      join public.profiles p on p.id = l.seller_id
      where l.id = listing_id
        and l.seller_id = auth.uid()
        and p.role = 'seller'
    )
  );

create policy listing_photos_delete_own
  on public.listing_photos
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.listings l
      where l.id = listing_id
        and l.seller_id = auth.uid()
    )
  );

-- Trigger helpers are not called from the API. Execute is granted so a signed-in
-- request can still cause the trigger to run.
grant execute on function public.seller_applications_before_write() to anon, authenticated;
grant execute on function public.listings_before_write() to anon, authenticated;
grant execute on function public.listings_after_write() to anon, authenticated;
grant execute on function public.listing_photos_before_insert() to anon, authenticated;
