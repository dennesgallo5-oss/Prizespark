-- PrizeSpark phase 5: brand sponsors and sponsored giveaways.
--
-- Security model, in plain terms:
--   * A brand is a separate account role, not an add-on to seller.
--     An account is a buyer, a seller, an administrator, or a brand.
--   * A buyer submits one brand application. A rejected application cannot
--     be sent again. It can be edited only after an administrator asks for
--     more information, and that edit sets it back to pending.
--   * Approval is the only way the website grants the brand role. It also
--     creates the public brand row. An administrator cannot review their
--     own application, and cannot approve an account that is not still a buyer.
--   * Removing brand status sets the role back to buyer and marks the brand
--     row removed. Both the role change and the removal are written to the
--     activity log. The public page stays up without a verified badge.
--   * Only a verified brand can host a sponsored giveaway, and the sponsor
--     link is that brand. A seller's giveaway cannot have a sponsor. The
--     sponsor cannot be changed later, including by the brand.
--   * Publishing a sponsored giveaway fails unless the host is still that
--     verified brand. The draw, entries, and cancellation rules are unchanged.
--   * Logos use the brand-logos bucket. Images only, 5 MiB, same as listings.

-- ---------------------------------------------------------------------------
-- Brand role
-- ---------------------------------------------------------------------------

do $$
declare
  constraint_name text;
begin
  select c.conname
    into constraint_name
  from pg_constraint c
  join pg_class t on t.oid = c.conrelid
  join pg_namespace n on n.oid = t.relnamespace
  join pg_attribute a on a.attrelid = t.oid and a.attnum = any (c.conkey)
  where n.nspname = 'public'
    and t.relname = 'profiles'
    and c.contype = 'c'
    and a.attname = 'role';

  if constraint_name is not null then
    execute format('alter table public.profiles drop constraint %I', constraint_name);
  end if;
end $$;

alter table public.profiles
  add constraint profiles_role_check check (role in ('buyer', 'seller', 'admin', 'brand'));

comment on table public.profiles is
  'One row per account. role is buyer, seller, admin, or brand. New accounts are buyers.';

create or replace function public.set_user_role(
  target_user_id uuid,
  new_role text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  old_role text;
  target_email text;
  admin_count integer;
begin
  if actor is null or not public.is_admin() then
    raise exception 'only an admin can change roles'
      using errcode = '42501';
  end if;

  if new_role not in ('buyer', 'seller', 'admin', 'brand') then
    raise exception 'invalid role'
      using errcode = '22023';
  end if;

  if new_role = 'seller'
     and current_setting('prizespark.allow_seller_grant', true) is distinct from '1' then
    raise exception 'a seller role can only be granted by approving a seller application'
      using errcode = '42501';
  end if;

  if new_role = 'brand'
     and current_setting('prizespark.allow_brand_grant', true) is distinct from '1' then
    raise exception 'a brand role can only be granted by approving a brand application'
      using errcode = '42501';
  end if;

  select role, email
    into old_role, target_email
  from public.profiles
  where id = target_user_id;

  if not found then
    raise exception 'user not found'
      using errcode = 'P0002';
  end if;

  if old_role = new_role then
    return;
  end if;

  if old_role = 'admin' and new_role is distinct from 'admin' then
    select count(*)
      into admin_count
    from public.profiles
    where role = 'admin';

    if admin_count <= 1 then
      raise exception 'cannot remove the last admin'
        using errcode = '42501';
    end if;
  end if;

  perform set_config('prizespark.allow_role_change', '1', true);

  update public.profiles
  set role = new_role
  where id = target_user_id;

  perform set_config('prizespark.allow_role_change', '0', true);

  perform public.write_audit_event(
    actor,
    'role.change',
    'profile',
    target_user_id::text,
    jsonb_build_object('role', old_role, 'email', target_email),
    jsonb_build_object('role', new_role, 'email', target_email)
  );
end;
$$;

comment on function public.set_user_role(uuid, text) is
  'Administrator role change. Seller and brand can be granted only by approving that application. Removing either status is allowed and logged.';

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

  if decision = 'approved' and applicant_role = 'brand' then
    raise exception 'a brand account cannot be approved as a seller'
      using errcode = '42501';
  end if;

  if decision = 'approved' then
    perform set_config('prizespark.allow_seller_grant', '1', true);
    perform public.set_user_role(app.user_id, 'seller');
    perform set_config('prizespark.allow_seller_grant', '0', true);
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

-- ---------------------------------------------------------------------------
-- Brand applications and public brand rows
-- ---------------------------------------------------------------------------

create table public.brand_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  company_name text not null,
  website text not null,
  logo_path text,
  logo_content_type text,
  logo_byte_size integer,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'more_info')),
  decision_reason text,
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint brand_applications_company_name_length check (
    char_length(company_name) between 1 and 120
    and company_name = btrim(company_name)
  ),
  constraint brand_applications_website_check check (
    char_length(website) between 12 and 200
    and website = btrim(website)
    and website ~* '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}(/[a-z0-9._~:/?#\[\]@!$&''()*+,;=%-]*)?$'
  ),
  constraint brand_applications_logo_check check (
    (
      logo_path is null
      and logo_content_type is null
      and logo_byte_size is null
    )
    or (
      logo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
      and logo_content_type in ('image/jpeg', 'image/png', 'image/webp', 'image/gif')
      and logo_byte_size between 1 and 5242880
    )
  ),
  constraint brand_applications_reason_length check (
    decision_reason is null
    or (
      char_length(decision_reason) between 1 and 500
      and decision_reason = btrim(decision_reason)
    )
  ),
  constraint brand_applications_reason_when_needed check (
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

comment on table public.brand_applications is
  'One brand application per account. Decisions go through decide_brand_application(). A logo is required before approval.';

create index brand_applications_status_idx on public.brand_applications (status);

alter table public.brand_applications enable row level security;

create table public.brands (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  application_id uuid not null unique references public.brand_applications (id),
  company_name text not null,
  website text not null,
  logo_path text not null,
  logo_content_type text not null,
  status text not null check (status in ('verified', 'removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  removed_at timestamptz,
  constraint brands_company_name_length check (
    char_length(company_name) between 1 and 120
    and company_name = btrim(company_name)
  ),
  constraint brands_website_check check (
    char_length(website) between 12 and 200
    and website = btrim(website)
    and website ~* '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}(/[a-z0-9._~:/?#\[\]@!$&''()*+,;=%-]*)?$'
  ),
  constraint brands_logo_check check (
    logo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
    and logo_content_type in ('image/jpeg', 'image/png', 'image/webp', 'image/gif')
  ),
  constraint brands_removed_check check (
    (status = 'verified' and removed_at is null)
    or (status = 'removed' and removed_at is not null)
  )
);

comment on table public.brands is
  'Public brand identity created when an application is approved. status is verified or removed. Removed brands keep the page and lose the badge.';

create index brands_status_idx on public.brands (status);

alter table public.brands enable row level security;

create or replace function public.brand_applications_before_write()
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

  if current_setting('prizespark.allow_seed', true) = '1' and tg_op = 'INSERT' then
    if applicant_role is distinct from 'buyer' then
      raise exception 'only a buyer can apply as a brand'
        using errcode = '42501';
    end if;
    new.status := 'pending';
    new.decision_reason := null;
    new.decided_by := null;
    new.decided_at := null;
    new.logo_path := null;
    new.logo_content_type := null;
    new.logo_byte_size := null;
    new.updated_at := now();
    return new;
  end if;

  if current_setting('prizespark.allow_brand_logo', true) = '1' and tg_op = 'UPDATE' then
    if new.status is distinct from old.status
       or new.company_name is distinct from old.company_name
       or new.website is distinct from old.website
       or new.decision_reason is distinct from old.decision_reason
       or new.decided_by is distinct from old.decided_by
       or new.decided_at is distinct from old.decided_at then
      raise exception 'logo update cannot change the application'
        using errcode = '42501';
    end if;
    new.updated_at := now();
    return new;
  end if;

  if current_setting('prizespark.allow_brand_decision', true) = '1' and tg_op = 'UPDATE' then
    new.updated_at := now();
    return new;
  end if;

  if auth.uid() is null or new.user_id is distinct from auth.uid() then
    raise exception 'you can only change your own application'
      using errcode = '42501';
  end if;

  if applicant_role is distinct from 'buyer' then
    raise exception 'only a buyer can apply as a brand'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.decision_reason := null;
    new.decided_by := null;
    new.decided_at := null;
    new.logo_path := null;
    new.logo_content_type := null;
    new.logo_byte_size := null;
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

  new.logo_path := old.logo_path;
  new.logo_content_type := old.logo_content_type;
  new.logo_byte_size := old.logo_byte_size;
  new.decision_reason := null;
  new.decided_by := null;
  new.decided_at := null;
  new.updated_at := now();
  return new;
end;
$$;

create trigger brand_applications_before_write
  before insert or update on public.brand_applications
  for each row
  execute function public.brand_applications_before_write();

create or replace function public.brand_applications_after_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  seeding boolean := current_setting('prizespark.allow_seed', true) = '1';
begin
  if current_setting('prizespark.allow_brand_decision', true) = '1'
     or current_setting('prizespark.allow_brand_logo', true) = '1' then
    return null;
  end if;

  if tg_op = 'INSERT'
     or (tg_op = 'UPDATE' and old.status = 'more_info' and new.status = 'pending') then
    perform public.write_audit_event(
      coalesce(auth.uid(), new.user_id),
      'brand.application.submit',
      'brand_application',
      new.id::text,
      case
        when tg_op = 'UPDATE' then jsonb_build_object('status', old.status, 'company_name', old.company_name)
        else null
      end,
      jsonb_strip_nulls(jsonb_build_object(
        'status', new.status,
        'user_id', new.user_id,
        'company_name', new.company_name,
        'website', new.website,
        'via', case when seeding then 'local-seed' else null end
      ))
    );
  end if;

  return null;
end;
$$;

create trigger brand_applications_after_write
  after insert or update on public.brand_applications
  for each row
  execute function public.brand_applications_after_write();

create or replace function public.brands_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_setting('prizespark.allow_brand_write', true) is distinct from '1' then
    raise exception 'brand rows can only be changed by the brand functions'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.user_id is distinct from old.user_id
       or new.application_id is distinct from old.application_id
       or new.created_at is distinct from old.created_at then
      raise exception 'brand owner cannot be changed'
        using errcode = '42501';
    end if;
    new.updated_at := now();
  end if;

  return new;
end;
$$;

create trigger brands_before_write
  before insert or update on public.brands
  for each row
  execute function public.brands_before_write();

create or replace function public.profiles_after_brand_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  brand public.brands%rowtype;
begin
  if old.role is distinct from 'brand' or new.role = 'brand' then
    return null;
  end if;

  select *
    into brand
  from public.brands
  where user_id = new.id
    and status = 'verified';

  if not found then
    return null;
  end if;

  perform set_config('prizespark.allow_brand_write', '1', true);

  update public.brands
  set status = 'removed',
      removed_at = now()
  where id = brand.id;

  perform set_config('prizespark.allow_brand_write', '0', true);

  perform public.write_audit_event(
    auth.uid(),
    'brand.remove',
    'brand',
    brand.id::text,
    jsonb_build_object(
      'status', 'verified',
      'user_id', new.id,
      'company_name', brand.company_name
    ),
    jsonb_build_object(
      'status', 'removed',
      'user_id', new.id,
      'company_name', brand.company_name,
      'role', new.role
    )
  );

  return null;
end;
$$;

create trigger profiles_after_brand_role
  after update of role on public.profiles
  for each row
  execute function public.profiles_after_brand_role();

create or replace function public.attach_brand_application_logo(
  p_application_id uuid,
  p_storage_path text,
  p_content_type text,
  p_byte_size integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  app public.brand_applications%rowtype;
  extension text;
begin
  if actor is null then
    raise exception 'sign in to upload a logo'
      using errcode = '42501';
  end if;

  if p_content_type is null
     or p_content_type not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif') then
    raise exception 'use a jpeg, png, webp, or gif'
      using errcode = '22023';
  end if;

  if p_byte_size is null or p_byte_size < 1 or p_byte_size > 5242880 then
    raise exception 'logo must be 5 MB or smaller'
      using errcode = '22023';
  end if;

  select *
    into app
  from public.brand_applications
  where id = p_application_id
  for update;

  if not found then
    raise exception 'application not found'
      using errcode = 'P0002';
  end if;

  if app.user_id is distinct from actor then
    raise exception 'you can only change your own application'
      using errcode = '42501';
  end if;

  if app.status = 'pending' and app.logo_path is not null then
    raise exception 'an application can only be updated after more information was requested'
      using errcode = '42501';
  end if;

  if app.status not in ('pending', 'more_info') then
    raise exception 'an application can only be updated after more information was requested'
      using errcode = '42501';
  end if;

  if split_part(p_storage_path, '/', 1) is distinct from app.user_id::text
     or split_part(p_storage_path, '/', 2) is distinct from app.id::text
     or split_part(p_storage_path, '/', 4) <> '' then
    raise exception 'logo path must stay inside the application folder'
      using errcode = '42501';
  end if;

  extension := lower(regexp_replace(p_storage_path, '^.*\.', ''));
  if (p_content_type = 'image/jpeg' and extension not in ('jpg', 'jpeg'))
     or (p_content_type = 'image/png' and extension <> 'png')
     or (p_content_type = 'image/webp' and extension <> 'webp')
     or (p_content_type = 'image/gif' and extension <> 'gif') then
    raise exception 'logo file type does not match the file name'
      using errcode = '22023';
  end if;

  perform set_config('prizespark.allow_brand_logo', '1', true);

  update public.brand_applications
  set logo_path = p_storage_path,
      logo_content_type = p_content_type,
      logo_byte_size = p_byte_size
  where id = app.id;

  perform set_config('prizespark.allow_brand_logo', '0', true);
end;
$$;

comment on function public.attach_brand_application_logo(uuid, text, text, integer) is
  'Applicant-only logo attach. Allowed once while pending, and again after more information was requested.';

create or replace function public.decide_brand_application(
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
  app public.brand_applications%rowtype;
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
  from public.brand_applications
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

  if decision = 'approved' and applicant_role is distinct from 'buyer' then
    raise exception 'only a buyer can be approved as a brand'
      using errcode = '42501';
  end if;

  if decision = 'approved' and app.logo_path is null then
    raise exception 'a logo is required before a brand can be approved'
      using errcode = '42501';
  end if;

  if decision = 'approved' then
    perform set_config('prizespark.allow_brand_grant', '1', true);
    perform public.set_user_role(app.user_id, 'brand');
    perform set_config('prizespark.allow_brand_grant', '0', true);

    perform set_config('prizespark.allow_brand_write', '1', true);
    insert into public.brands (
      user_id,
      application_id,
      company_name,
      website,
      logo_path,
      logo_content_type,
      status
    )
    values (
      app.user_id,
      app.id,
      app.company_name,
      app.website,
      app.logo_path,
      app.logo_content_type,
      'verified'
    );
    perform set_config('prizespark.allow_brand_write', '0', true);
  end if;

  perform set_config('prizespark.allow_brand_decision', '1', true);

  update public.brand_applications
  set status = decision,
      decision_reason = trimmed,
      decided_by = actor,
      decided_at = now()
  where id = app.id;

  perform set_config('prizespark.allow_brand_decision', '0', true);

  action_name := case decision
    when 'approved' then 'brand.application.approve'
    when 'rejected' then 'brand.application.reject'
    else 'brand.application.moreinfo'
  end;

  perform public.write_audit_event(
    actor,
    action_name,
    'brand_application',
    app.id::text,
    jsonb_build_object(
      'status', app.status,
      'user_id', app.user_id,
      'email', applicant_email,
      'company_name', app.company_name
    ),
    jsonb_build_object(
      'status', decision,
      'user_id', app.user_id,
      'email', applicant_email,
      'company_name', app.company_name,
      'website', app.website,
      'reason', trimmed
    )
  );
end;
$$;

comment on function public.decide_brand_application(uuid, text, text) is
  'Administrator-only brand decision. Approval sets the brand role and creates the public brand. Cannot be used on the caller''s own application.';

create or replace function public.remove_brand_status(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  existing_role text;
begin
  if actor is null or not public.is_admin() then
    raise exception 'only an admin can remove brand status'
      using errcode = '42501';
  end if;

  select role
    into existing_role
  from public.profiles
  where id = target_user_id;

  if existing_role is null then
    raise exception 'user not found'
      using errcode = 'P0002';
  end if;

  if existing_role is distinct from 'brand' then
    raise exception 'that account is not a brand'
      using errcode = '42501';
  end if;

  perform public.set_user_role(target_user_id, 'buyer');
end;
$$;

comment on function public.remove_brand_status(uuid) is
  'Administrator-only. Sets a brand back to buyer. The profile trigger marks the brand removed and writes brand.remove.';

-- ---------------------------------------------------------------------------
-- Sponsored giveaways
-- ---------------------------------------------------------------------------

alter table public.giveaways
  add column sponsor_brand_id uuid references public.brands (id) on delete cascade;

comment on column public.giveaways.sponsor_brand_id is
  'Set only when the host is that verified brand. Null on a seller giveaway. Cannot be changed after create.';

create index giveaways_sponsor_brand_idx
  on public.giveaways (sponsor_brand_id)
  where sponsor_brand_id is not null;

create or replace function public.giveaways_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  host_role text;
  own_brand uuid;
  seeding boolean := current_setting('prizespark.allow_seed', true) = '1';
  transitioning boolean := current_setting('prizespark.allow_giveaway_transition', true) = '1';
begin
  select role
    into host_role
  from public.profiles
  where id = new.host_id;

  select id
    into own_brand
  from public.brands
  where user_id = new.host_id
    and status = 'verified';

  if tg_op = 'INSERT' then
    if host_role = 'seller' then
      if new.sponsor_brand_id is not null then
        raise exception 'only a verified brand can sponsor a giveaway'
          using errcode = '42501';
      end if;
    elsif host_role = 'brand' and own_brand is not null then
      if new.sponsor_brand_id is not null and new.sponsor_brand_id is distinct from own_brand then
        raise exception 'a brand can only sponsor a giveaway it hosts'
          using errcode = '42501';
      end if;
      new.sponsor_brand_id := own_brand;
    else
      if new.sponsor_brand_id is not null then
        raise exception 'only a verified brand can publish a sponsored giveaway'
          using errcode = '42501';
      end if;
      raise exception 'only a verified seller can create a giveaway'
        using errcode = '42501';
    end if;

    if not seeding and (auth.uid() is null or auth.uid() is distinct from new.host_id) then
      if host_role = 'brand' then
        raise exception 'only a verified brand can create a sponsored giveaway'
          using errcode = '42501';
      end if;
      raise exception 'only a verified seller can create a giveaway'
        using errcode = '42501';
    end if;

    new.title := btrim(new.title);
    new.prize_description := btrim(new.prize_description);
    new.eligibility_text := btrim(new.eligibility_text);
    new.cancellation_rules := btrim(new.cancellation_rules);
    new.selection_method := 'random_draw';
    new.status := 'draft';
    new.seed_commitment := null;
    new.revealed_seed := null;
    new.draw_proof := null;
    new.published_at := null;
    new.drawn_at := null;
    new.cancelled_at := null;
    new.cancellation_reason := null;
    new.cancelled_by := null;
    new.updated_at := now();
    return new;
  end if;

  if new.id is distinct from old.id or new.host_id is distinct from old.host_id then
    raise exception 'giveaway host cannot be changed'
      using errcode = '42501';
  end if;

  if new.sponsor_brand_id is distinct from old.sponsor_brand_id then
    raise exception 'the sponsor label cannot be changed'
      using errcode = '42501';
  end if;

  new.created_at := old.created_at;

  if transitioning then
    if new.title is distinct from old.title
       or new.prize_description is distinct from old.prize_description
       or new.eligibility_text is distinct from old.eligibility_text
       or new.cancellation_rules is distinct from old.cancellation_rules
       or new.starts_at is distinct from old.starts_at
       or new.ends_at is distinct from old.ends_at
       or new.max_entries is distinct from old.max_entries
       or new.winner_count is distinct from old.winner_count
       or new.selection_method is distinct from old.selection_method
       or (
         old.status <> 'draft'
         and new.seed_commitment is distinct from old.seed_commitment
       )
       or new.published_at is distinct from old.published_at and old.published_at is not null then
      raise exception 'published giveaway rules cannot be changed'
        using errcode = '42501';
    end if;

    if not (
      (old.status = 'draft' and new.status = 'published')
      or (old.status = 'published' and new.status = 'drawn')
      or (old.status = 'published' and new.status = 'cancelled')
    ) then
      raise exception 'that giveaway status change is not allowed'
        using errcode = '42501';
    end if;

    new.updated_at := now();
    return new;
  end if;

  if old.status is distinct from 'draft' then
    raise exception 'published giveaway rules cannot be changed'
      using errcode = '42501';
  end if;

  if old.sponsor_brand_id is null then
    if not seeding then
      if auth.uid() is null or auth.uid() is distinct from old.host_id or host_role is distinct from 'seller' then
        raise exception 'only a verified seller can edit a giveaway'
          using errcode = '42501';
      end if;
    elsif host_role is distinct from 'seller' then
      raise exception 'only a verified seller can edit a giveaway'
        using errcode = '42501';
    end if;
  else
    if host_role is distinct from 'brand' or own_brand is null or own_brand is distinct from old.sponsor_brand_id then
      raise exception 'only a verified brand can edit a sponsored giveaway'
        using errcode = '42501';
    end if;
    if not seeding and (auth.uid() is null or auth.uid() is distinct from old.host_id) then
      raise exception 'only a verified brand can edit a sponsored giveaway'
        using errcode = '42501';
    end if;
  end if;

  new.title := btrim(new.title);
  new.prize_description := btrim(new.prize_description);
  new.eligibility_text := btrim(new.eligibility_text);
  new.cancellation_rules := btrim(new.cancellation_rules);
  new.selection_method := 'random_draw';
  new.status := 'draft';
  new.seed_commitment := null;
  new.revealed_seed := null;
  new.draw_proof := null;
  new.published_at := null;
  new.drawn_at := null;
  new.cancelled_at := null;
  new.cancellation_reason := null;
  new.cancelled_by := null;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.giveaways_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  seeding boolean := current_setting('prizespark.allow_seed', true) = '1';
begin
  if new.sponsor_brand_id is null then
    return null;
  end if;

  perform public.write_audit_event(
    coalesce(auth.uid(), case when seeding then new.host_id else null end),
    'giveaway.create',
    'giveaway',
    new.id::text,
    null,
    jsonb_strip_nulls(jsonb_build_object(
      'status', 'draft',
      'title', new.title,
      'host_id', new.host_id,
      'sponsor_brand_id', new.sponsor_brand_id,
      'sponsored', true,
      'via', case when seeding then 'local-seed' else null end
    ))
  );

  return null;
end;
$$;

create trigger giveaways_after_insert
  after insert on public.giveaways
  for each row
  execute function public.giveaways_after_insert();

-- Publish, draw, and cancel keep the existing rules. The sponsor is recorded
-- on those activity-log rows when the giveaway is sponsored. The function
-- bodies below are the phase 3 functions with that addition, and publish
-- refuses a sponsored giveaway unless the host is still that verified brand.

create or replace function public.publish_giveaway(p_giveaway_id uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  actor uuid := auth.uid();
  seeding boolean := current_setting('prizespark.allow_seed', true) = '1';
  g public.giveaways%rowtype;
  host_is_seller boolean;
  secret text;
  commitment text;
begin
  perform public.giveaway_lock(p_giveaway_id);

  select *
    into g
  from public.giveaways
  where id = p_giveaway_id
  for update;

  if not found then
    raise exception 'giveaway not found'
      using errcode = 'P0002';
  end if;

  if g.sponsor_brand_id is null then
    select role = 'seller'
      into host_is_seller
    from public.profiles
    where id = g.host_id;

    if not coalesce(host_is_seller, false) then
      raise exception 'only a verified seller can publish a giveaway'
        using errcode = '42501';
    end if;
  elsif not exists (
    select 1
    from public.brands b
    join public.profiles p on p.id = b.user_id
    where b.id = g.sponsor_brand_id
      and b.user_id = g.host_id
      and b.status = 'verified'
      and p.role = 'brand'
  ) then
    raise exception 'only a verified brand can publish a sponsored giveaway'
      using errcode = '42501';
  end if;

  if seeding then
    actor := g.host_id;
  elsif actor is null or actor is distinct from g.host_id then
    raise exception 'you can only publish your own giveaway'
      using errcode = '42501';
  end if;

  if g.status is distinct from 'draft' then
    raise exception 'only a draft giveaway can be published'
      using errcode = '42501';
  end if;

  secret := encode(gen_random_bytes(32), 'hex');
  commitment := encode(digest(convert_to(secret, 'UTF8'), 'sha256'), 'hex');

  insert into public.giveaway_seeds (giveaway_id, seed)
  values (g.id, secret);

  perform set_config('prizespark.allow_giveaway_transition', '1', true);

  update public.giveaways
  set status = 'published',
      seed_commitment = commitment,
      published_at = now()
  where id = g.id;

  perform set_config('prizespark.allow_giveaway_transition', '0', true);

  perform public.write_audit_event(
    actor,
    'giveaway.publish',
    'giveaway',
    g.id::text,
    jsonb_build_object('status', 'draft', 'title', g.title),
    jsonb_build_object(
      'status', 'published',
      'title', g.title,
      'host_id', g.host_id,
      'starts_at', g.starts_at,
      'ends_at', g.ends_at,
      'max_entries', g.max_entries,
      'winner_count', g.winner_count,
      'selection_method', 'random_draw',
      'seed_commitment', commitment,
      'via', case when seeding then 'local-seed' else null end
    ) || case
      when g.sponsor_brand_id is null then '{}'::jsonb
      else jsonb_build_object('sponsor_brand_id', g.sponsor_brand_id, 'sponsored', true)
    end
  );
end;
$$;


comment on function public.publish_giveaway(uuid) is
  'Publishes a draft giveaway. A sponsored giveaway can be published only while the host is still that verified brand.';

create or replace function public.draw_giveaway(p_giveaway_id uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  actor uuid := auth.uid();
  g public.giveaways%rowtype;
  secret text;
  entry_ids uuid[];
  pool uuid[];
  next_pool uuid[];
  place integer;
  winner_total integer;
  pool_len integer;
  offset_index integer;
  chosen uuid;
  chosen_user uuid;
  chosen_name text;
  original_index integer;
  message text;
  winners_json jsonb := '[]'::jsonb;
  proof jsonb;
  i integer;
begin
  if actor is null then
    raise exception 'sign in to run the draw'
      using errcode = '42501';
  end if;

  perform public.giveaway_lock(p_giveaway_id);

  select *
    into g
  from public.giveaways
  where id = p_giveaway_id
  for update;

  if not found then
    raise exception 'giveaway not found'
      using errcode = 'P0002';
  end if;

  if g.status is distinct from 'published' then
    raise exception 'the draw can run only once, and only on a published giveaway'
      using errcode = '42501';
  end if;

  if now() < g.ends_at then
    raise exception 'the draw can run only after the end time'
      using errcode = '42501';
  end if;

  select seed
    into secret
  from public.giveaway_seeds
  where giveaway_id = g.id;

  if secret is null
     or encode(digest(convert_to(secret, 'UTF8'), 'sha256'), 'hex') is distinct from g.seed_commitment then
    raise exception 'giveaway seed does not match its commitment'
      using errcode = '42501';
  end if;

  select coalesce(array_agg(e.id order by e.created_at asc, e.id asc), '{}'::uuid[])
    into entry_ids
  from public.giveaway_entries e
  where e.giveaway_id = g.id;

  pool := entry_ids;
  winner_total := least(g.winner_count, coalesce(array_length(entry_ids, 1), 0));

  perform set_config('prizespark.allow_giveaway_winner', '1', true);

  if winner_total > 0 then
    for place in 1..winner_total loop
      pool_len := array_length(pool, 1);
      message := 'prizespark-draw-v1'
        || chr(10)
        || secret
        || chr(10)
        || place::text
        || chr(10)
        || array_to_string(pool, ',');
      offset_index := public.draw_offset(message, pool_len);
      chosen := pool[offset_index + 1];

      select e.user_id, coalesce(p.display_name, 'Entrant')
        into chosen_user, chosen_name
      from public.giveaway_entries e
      left join public.profiles p on p.id = e.user_id
      where e.id = chosen;

      original_index := array_position(entry_ids, chosen) - 1;

      insert into public.giveaway_winners (
        giveaway_id,
        entry_id,
        user_id,
        place,
        entry_index,
        display_name
      )
      values (
        g.id,
        chosen,
        chosen_user,
        place,
        original_index,
        chosen_name
      );

      winners_json := winners_json || jsonb_build_array(
        jsonb_build_object(
          'place', place,
          'entry_id', chosen,
          'entry_index', original_index,
          'display_name', chosen_name
        )
      );

      next_pool := '{}'::uuid[];
      for i in 1..pool_len loop
        if i <> offset_index + 1 then
          next_pool := next_pool || pool[i];
        end if;
      end loop;
      pool := next_pool;
    end loop;
  end if;

  perform set_config('prizespark.allow_giveaway_winner', '0', true);

  proof := jsonb_build_object(
    'version', 'prizespark-draw-v1',
    'entry_ids', to_jsonb(entry_ids),
    'winners', winners_json
  );

  perform set_config('prizespark.allow_giveaway_transition', '1', true);

  update public.giveaways
  set status = 'drawn',
      revealed_seed = secret,
      draw_proof = proof,
      drawn_at = now()
  where id = g.id;

  perform set_config('prizespark.allow_giveaway_transition', '0', true);

  perform public.write_audit_event(
    actor,
    'giveaway.draw',
    'giveaway',
    g.id::text,
    jsonb_build_object('status', 'published', 'seed_commitment', g.seed_commitment),
    jsonb_build_object(
      'status', 'drawn',
      'seed_commitment', g.seed_commitment,
      'entry_count', coalesce(array_length(entry_ids, 1), 0),
      'winners', winners_json
    ) || case
      when g.sponsor_brand_id is null then '{}'::jsonb
      else jsonb_build_object('sponsor_brand_id', g.sponsor_brand_id, 'sponsored', true)
    end
  );
end;
$$;


create or replace function public.cancel_giveaway(
  p_giveaway_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  g public.giveaways%rowtype;
  trimmed text;
begin
  if actor is null then
    raise exception 'sign in to cancel a giveaway'
      using errcode = '42501';
  end if;

  perform public.giveaway_lock(p_giveaway_id);

  select *
    into g
  from public.giveaways
  where id = p_giveaway_id
  for update;

  if not found then
    raise exception 'giveaway not found'
      using errcode = 'P0002';
  end if;

  if actor is distinct from g.host_id and not public.is_admin() then
    raise exception 'only the host or an administrator can cancel a giveaway'
      using errcode = '42501';
  end if;

  if g.status is distinct from 'published' then
    raise exception 'only a published giveaway can be cancelled'
      using errcode = '42501';
  end if;

  trimmed := nullif(btrim(coalesce(p_reason, '')), '');

  if trimmed is null or char_length(trimmed) > 500 then
    raise exception 'a reason is required'
      using errcode = '22023';
  end if;

  perform set_config('prizespark.allow_giveaway_transition', '1', true);

  update public.giveaways
  set status = 'cancelled',
      cancellation_reason = trimmed,
      cancelled_by = actor,
      cancelled_at = now()
  where id = g.id;

  perform set_config('prizespark.allow_giveaway_transition', '0', true);

  perform public.write_audit_event(
    actor,
    'giveaway.cancel',
    'giveaway',
    g.id::text,
    jsonb_build_object('status', g.status, 'title', g.title),
    jsonb_build_object(
      'status', 'cancelled',
      'title', g.title,
      'reason', trimmed,
      'cancelled_by', actor
    ) || case
      when g.sponsor_brand_id is null then '{}'::jsonb
      else jsonb_build_object('sponsor_brand_id', g.sponsor_brand_id, 'sponsored', true)
    end
  );
end;
$$;


create or replace function public.giveaway_photos_before_insert()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  owner_id uuid;
  owner_role text;
  sponsor_id uuid;
  brand_ok boolean;
  giveaway_status text;
  photo_count integer;
  extension text;
begin
  select g.host_id, p.role, g.sponsor_brand_id, g.status
    into owner_id, owner_role, sponsor_id, giveaway_status
  from public.giveaways g
  join public.profiles p on p.id = g.host_id
  where g.id = new.giveaway_id;

  if owner_id is null then
    raise exception 'giveaway not found'
      using errcode = 'P0002';
  end if;

  if giveaway_status is distinct from 'draft' then
    raise exception 'prize photos cannot be changed after publish'
      using errcode = '42501';
  end if;

  if split_part(new.storage_path, '/', 1) is distinct from owner_id::text
     or split_part(new.storage_path, '/', 2) is distinct from new.giveaway_id::text
     or split_part(new.storage_path, '/', 4) <> '' then
    raise exception 'photo path must stay inside the host giveaway folder'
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

  if sponsor_id is null then
    if current_setting('prizespark.allow_seed', true) is distinct from '1' then
      if auth.uid() is null or auth.uid() is distinct from owner_id or owner_role is distinct from 'seller' then
        raise exception 'only the verified host can add prize photos'
          using errcode = '42501';
      end if;
    elsif owner_role is distinct from 'seller' then
      raise exception 'only a verified seller can add prize photos'
        using errcode = '42501';
    end if;
  else
    select exists (
      select 1
      from public.brands b
      where b.id = sponsor_id
        and b.user_id = owner_id
        and b.status = 'verified'
        and owner_role = 'brand'
    )
      into brand_ok;

    if not coalesce(brand_ok, false) then
      raise exception 'only a verified brand can add prize photos'
        using errcode = '42501';
    end if;

    if current_setting('prizespark.allow_seed', true) is distinct from '1'
       and (auth.uid() is null or auth.uid() is distinct from owner_id) then
      raise exception 'only a verified brand can add prize photos'
        using errcode = '42501';
    end if;
  end if;

  select count(*)
    into photo_count
  from public.giveaway_photos
  where giveaway_id = new.giveaway_id;

  if photo_count >= 4 then
    raise exception 'a giveaway can have at most 4 photos'
      using errcode = '22023';
  end if;

  return new;
end;
$$;

create or replace function public.host_can_edit_giveaway_photo(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.giveaways g
    join public.profiles p on p.id = g.host_id
    left join public.brands b on b.id = g.sponsor_brand_id
    where g.host_id = auth.uid()
      and g.status = 'draft'
      and g.host_id::text = split_part(object_name, '/', 1)
      and g.id::text = split_part(object_name, '/', 2)
      and (
        (p.role = 'seller' and g.sponsor_brand_id is null)
        or (
          p.role = 'brand'
          and b.user_id = g.host_id
          and b.status = 'verified'
        )
      )
  );
$$;

drop policy if exists giveaways_insert_own on public.giveaways;
create policy giveaways_insert_own
  on public.giveaways
  for insert
  to authenticated
  with check (
    host_id = auth.uid()
    and (
      (
        sponsor_brand_id is null
        and exists (
          select 1
          from public.profiles p
          where p.id = auth.uid()
            and p.role = 'seller'
        )
      )
      or exists (
        select 1
        from public.brands b
        join public.profiles p on p.id = b.user_id
        where b.id = sponsor_brand_id
          and b.user_id = auth.uid()
          and b.status = 'verified'
          and p.role = 'brand'
      )
    )
  );

drop policy if exists giveaway_photos_insert_own on public.giveaway_photos;
create policy giveaway_photos_insert_own
  on public.giveaway_photos
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.giveaways g
      join public.profiles p on p.id = g.host_id
      left join public.brands b on b.id = g.sponsor_brand_id
      where g.id = giveaway_id
        and g.host_id = auth.uid()
        and g.status = 'draft'
        and (
          (p.role = 'seller' and g.sponsor_brand_id is null)
          or (
            p.role = 'brand'
            and b.user_id = g.host_id
            and b.status = 'verified'
          )
        )
    )
  );

-- ---------------------------------------------------------------------------
-- Brand logos
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'brand-logos',
  'brand-logos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']::text[]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.brand_logo_is_public(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.brands b
    where b.logo_path = object_name
  );
$$;

comment on function public.brand_logo_is_public(text) is
  'True when this file is the logo of a brand row, including a removed brand. Pending application logos stay private.';

create or replace function public.applicant_can_upload_brand_logo(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.brand_applications a
    where a.user_id = auth.uid()
      and a.user_id::text = split_part(object_name, '/', 1)
      and a.id::text = split_part(object_name, '/', 2)
      and (
        (a.status = 'pending' and a.logo_path is null)
        or a.status = 'more_info'
      )
  );
$$;

revoke all on function public.brand_logo_is_public(text) from public, anon, authenticated, service_role;
grant execute on function public.brand_logo_is_public(text) to anon, authenticated;

revoke all on function public.applicant_can_upload_brand_logo(text) from public, anon, authenticated, service_role;
grant execute on function public.applicant_can_upload_brand_logo(text) to authenticated;

create policy brand_logos_storage_read
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'brand-logos'
    and (
      public.brand_logo_is_public(name)
      or public.is_admin()
      or (
        auth.uid() is not null
        and split_part(name, '/', 1) = auth.uid()::text
      )
    )
  );

create policy brand_logos_storage_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'brand-logos'
    and public.applicant_can_upload_brand_logo(name)
  );

create policy brand_logos_storage_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'brand-logos'
    and auth.uid() is not null
    and split_part(name, '/', 1) = auth.uid()::text
  );

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on table public.brand_applications from public, anon, authenticated, service_role;
revoke all on table public.brands from public, anon, authenticated, service_role;

grant select on table public.brand_applications to authenticated;
grant insert (user_id, company_name, website) on table public.brand_applications to authenticated;
grant update (company_name, website, status) on table public.brand_applications to authenticated;

grant select on table public.brands to anon, authenticated;
grant select on table public.brand_applications to service_role;
grant select on table public.brands to service_role;

grant insert (sponsor_brand_id) on table public.giveaways to authenticated;

revoke all on function public.decide_brand_application(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.decide_brand_application(uuid, text, text) to authenticated;

revoke all on function public.remove_brand_status(uuid) from public, anon, authenticated, service_role;
grant execute on function public.remove_brand_status(uuid) to authenticated;

revoke all on function public.attach_brand_application_logo(uuid, text, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.attach_brand_application_logo(uuid, text, text, integer) to authenticated;

grant execute on function public.brand_applications_before_write() to anon, authenticated;
grant execute on function public.brand_applications_after_write() to anon, authenticated;
grant execute on function public.brands_before_write() to anon, authenticated;
grant execute on function public.profiles_after_brand_role() to anon, authenticated;
grant execute on function public.giveaways_after_insert() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

create policy brand_applications_select_own
  on public.brand_applications
  for select
  to authenticated
  using (user_id = auth.uid());

create policy brand_applications_select_admin
  on public.brand_applications
  for select
  to authenticated
  using (public.is_admin());

create policy brand_applications_insert_own
  on public.brand_applications
  for insert
  to authenticated
  with check (user_id = auth.uid());

create policy brand_applications_update_own
  on public.brand_applications
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy brands_select_public
  on public.brands
  for select
  to anon, authenticated
  using (true);
