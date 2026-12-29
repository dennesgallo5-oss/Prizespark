-- PrizeSpark: brand applications are approve or reject-with-reason only.
--
-- Phase 5 added an administrator "ask for more information" decision for brand
-- applications. That option was not requested. This forward migration:
--   * converts any brand application still marked more_info back to pending
--   * writes one append-only activity-log row for each converted application
--   * refuses more_info on future brand decisions
--   * stops applicants from editing a submitted brand application
-- Seller applications keep the Phase 2 more-information flow.

-- Convert existing brand more_info rows before tightening the status check.
-- The activity log is append-only: old more-info rows stay, and this adds a
-- new row for each conversion.

do $$
declare
  app public.brand_applications%rowtype;
begin
  perform set_config('prizespark.allow_brand_decision', '1', true);

  for app in
    select *
    from public.brand_applications
    where status = 'more_info'
    for update
  loop
    update public.brand_applications
    set status = 'pending',
        decision_reason = null,
        decided_by = null,
        decided_at = null
    where id = app.id;

    perform public.write_audit_event(
      null,
      'brand.application.moreinfo_cleared',
      'brand_application',
      app.id::text,
      jsonb_build_object(
        'status', 'more_info',
        'user_id', app.user_id,
        'company_name', app.company_name,
        'reason', app.decision_reason
      ),
      jsonb_build_object(
        'status', 'pending',
        'user_id', app.user_id,
        'company_name', app.company_name,
        'via', 'migration'
      )
    );
  end loop;

  perform set_config('prizespark.allow_brand_decision', '0', true);
end $$;

alter table public.brand_applications
  drop constraint if exists brand_applications_status_check;

alter table public.brand_applications
  add constraint brand_applications_status_check
  check (status in ('pending', 'approved', 'rejected'));

alter table public.brand_applications
  drop constraint if exists brand_applications_reason_when_needed;

alter table public.brand_applications
  add constraint brand_applications_reason_when_needed check (
    (
      status = 'rejected'
      and decision_reason is not null
    )
    or (
      status in ('pending', 'approved')
      and decision_reason is null
    )
  );

comment on table public.brand_applications is
  'One brand application per account. Status is pending, approved, or rejected. Decisions go through decide_brand_application(). A logo is required before approval.';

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

  raise exception 'a submitted brand application cannot be edited'
    using errcode = '42501';
end;
$$;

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

  if tg_op = 'INSERT' then
    perform public.write_audit_event(
      coalesce(auth.uid(), new.user_id),
      'brand.application.submit',
      'brand_application',
      new.id::text,
      null,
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

  if app.status is distinct from 'pending' or app.logo_path is not null then
    raise exception 'a logo can be added only while the application is pending and has no logo yet'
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
  'Applicant-only logo attach. Allowed once while the application is pending and has no logo yet.';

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

  if decision is null or decision not in ('approved', 'rejected') then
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

  if decision = 'rejected' then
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
    else 'brand.application.reject'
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
  'Administrator-only brand decision. Approve or reject with a reason. Approval sets the brand role and creates the public brand. Cannot be used on the caller''s own application.';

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
      and a.status = 'pending'
      and a.logo_path is null
  );
$$;
