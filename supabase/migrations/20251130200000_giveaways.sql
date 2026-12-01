-- PrizeSpark phase 3: hosted giveaways, free entries, and a verifiable draw.
--
-- Security model, in plain terms:
--   * Only a verified seller (the host) can create or edit a draft giveaway.
--   * Publishing locks the title, prize, photos, dates, eligibility, entry
--     limit, winner count, and selection method. Nobody can change those
--     afterward, including an administrator and the database owner.
--   * At publish, the database creates a secret random seed and stores only
--     its SHA-256 fingerprint (the commitment) on the public row.
--   * The seed itself lives in giveaway_seeds. No API role is granted access,
--     and there is no row-level policy that would let a client read it.
--   * A signed-in person can enter once, for free, only while the giveaway is
--     published and the clock is at or after the start and before the end.
--     The host cannot enter their own giveaway. The entry limit is enforced.
--     Every entry is written to the activity log.
--   * After the end time, any signed-in person can ask the database to run the
--     draw. The database picks the winners. The caller cannot supply them.
--     The draw runs once. It then copies the seed onto the public row.
--   * A host or an administrator can cancel a published giveaway only before
--     the draw, with a reason. Entries are not deleted.
--   * Entries and winners cannot be updated or deleted while the triggers
--     stay enabled.
--
-- Draw algorithm (prizespark-draw-v1), so a person can recheck it:
--   * The seed is 32 random bytes, stored as 64 lowercase hex characters.
--   * The commitment is the SHA-256 of that hex text (UTF-8), as 64 lowercase
--     hex characters. It is not the hash of the raw bytes.
--   * Entries are ordered by created_at ascending, then by id ascending.
--   * The number of winners is the smaller of winner_count and the number of
--     entries. Zero entries still reveals the seed and records no winners.
--   * For place = 1, 2, ... while ids remain in the pool:
--       message = "prizespark-draw-v1\n" + seed + "\n" + place + "\n" + pool
--       pool is the remaining entry ids in their original order, joined by
--       commas, with no spaces.
--       offset = the first 8 bytes of SHA-256(message as UTF-8), read as a
--       big-endian unsigned integer, remainder when divided by the pool size.
--       The winner is pool[offset] (offset starts at 0). That id is removed
--       and the others keep their order.
--   * entry_index is that winner's position in the full ordered list, from 0.

-- ---------------------------------------------------------------------------
-- Seller role: only an approved application can grant it
-- ---------------------------------------------------------------------------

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

  if new_role not in ('buyer', 'seller', 'admin') then
    raise exception 'invalid role'
      using errcode = '22023';
  end if;

  if new_role = 'seller'
     and current_setting('prizespark.allow_seller_grant', true) is distinct from '1' then
    raise exception 'a seller role can only be granted by approving a seller application'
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
  'Administrator role change. Cannot grant seller unless decide_seller_application set the seller-grant flag. Writes the activity log. Removing seller status is allowed and logged.';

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
-- Giveaways
-- ---------------------------------------------------------------------------

create table public.giveaways (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  prize_description text not null,
  eligibility_text text not null,
  cancellation_rules text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  max_entries integer,
  winner_count integer not null,
  selection_method text not null default 'random_draw',
  status text not null default 'draft' check (status in ('draft', 'published', 'drawn', 'cancelled')),
  seed_commitment text,
  revealed_seed text,
  draw_proof jsonb,
  published_at timestamptz,
  drawn_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  cancelled_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint giveaways_title_length check (
    char_length(title) between 1 and 120
    and title = btrim(title)
  ),
  constraint giveaways_prize_length check (
    char_length(prize_description) between 1 and 4000
    and prize_description = btrim(prize_description)
  ),
  constraint giveaways_eligibility_length check (
    char_length(eligibility_text) between 1 and 2000
    and eligibility_text = btrim(eligibility_text)
  ),
  constraint giveaways_cancellation_rules_length check (
    char_length(cancellation_rules) between 1 and 2000
    and cancellation_rules = btrim(cancellation_rules)
  ),
  constraint giveaways_time_order check (ends_at > starts_at),
  constraint giveaways_winner_count_check check (winner_count between 1 and 100),
  constraint giveaways_max_entries_check check (
    max_entries is null
    or (max_entries between 1 and 1000000 and max_entries >= winner_count)
  ),
  constraint giveaways_selection_method_check check (selection_method = 'random_draw'),
  constraint giveaways_commitment_format check (
    seed_commitment is null or seed_commitment ~ '^[0-9a-f]{64}$'
  ),
  constraint giveaways_revealed_seed_format check (
    revealed_seed is null or revealed_seed ~ '^[0-9a-f]{64}$'
  ),
  constraint giveaways_status_fields_check check (
    (
      status = 'draft'
      and seed_commitment is null
      and published_at is null
      and revealed_seed is null
      and draw_proof is null
      and drawn_at is null
      and cancellation_reason is null
      and cancelled_at is null
      and cancelled_by is null
    )
    or (
      status = 'published'
      and seed_commitment is not null
      and published_at is not null
      and revealed_seed is null
      and drawn_at is null
      and cancellation_reason is null
      and cancelled_at is null
      and cancelled_by is null
    )
    or (
      status = 'drawn'
      and seed_commitment is not null
      and published_at is not null
      and revealed_seed is not null
      and draw_proof is not null
      and drawn_at is not null
      and cancellation_reason is null
      and cancelled_at is null
      and cancelled_by is null
    )
    or (
      status = 'cancelled'
      and seed_commitment is not null
      and published_at is not null
      and revealed_seed is null
      and drawn_at is null
      and cancellation_reason is not null
      and char_length(cancellation_reason) between 1 and 500
      and cancellation_reason = btrim(cancellation_reason)
      and cancelled_at is not null
      and cancelled_by is not null
    )
  )
);

comment on table public.giveaways is
  'Hosted giveaways. Drafts can be edited. Publishing locks the rules and stores a seed commitment. The secret seed is not in this table until the draw reveals it.';

comment on column public.giveaways.seed_commitment is
  'SHA-256 hex of the secret seed text. Public from the moment of publish.';

comment on column public.giveaways.revealed_seed is
  'The secret seed, copied here only when the draw runs. Null before that.';

comment on column public.giveaways.selection_method is
  'Always random_draw in this preview. The winner count is chosen before publish.';

create index giveaways_host_id_idx on public.giveaways (host_id);
create index giveaways_public_idx on public.giveaways (published_at desc) where status <> 'draft';

alter table public.giveaways enable row level security;

-- The secret. No privileges for API roles. No select policy.
create table public.giveaway_seeds (
  giveaway_id uuid primary key references public.giveaways (id) on delete cascade,
  seed text not null,
  created_at timestamptz not null default now(),
  constraint giveaway_seeds_format check (seed ~ '^[0-9a-f]{64}$')
);

comment on table public.giveaway_seeds is
  'Secret draw seeds. Clients, hosts, and administrators cannot read this table. The seed is copied to giveaways.revealed_seed only when the draw runs.';

alter table public.giveaway_seeds enable row level security;

revoke all on table public.giveaway_seeds from public, anon, authenticated, service_role;

create or replace function public.giveaways_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  host_is_seller boolean;
  seeding boolean := current_setting('prizespark.allow_seed', true) = '1';
  transitioning boolean := current_setting('prizespark.allow_giveaway_transition', true) = '1';
begin
  select exists (
    select 1
    from public.profiles
    where id = new.host_id
      and role = 'seller'
  )
    into host_is_seller;

  if tg_op = 'INSERT' then
    if not seeding then
      if auth.uid() is null or auth.uid() is distinct from new.host_id or not host_is_seller then
        raise exception 'only a verified seller can create a giveaway'
          using errcode = '42501';
      end if;
    elsif not host_is_seller then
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

  if not seeding then
    if auth.uid() is null or auth.uid() is distinct from old.host_id or not host_is_seller then
      raise exception 'only a verified seller can edit a giveaway'
        using errcode = '42501';
    end if;
  elsif not host_is_seller then
    raise exception 'only a verified seller can edit a giveaway'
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
end;
$$;

create trigger giveaways_before_write
  before insert or update on public.giveaways
  for each row
  execute function public.giveaways_before_write();

create or replace function public.giveaway_lock(p_giveaway_id uuid)
returns void
language plpgsql
as $$
begin
  perform pg_advisory_xact_lock(84264011, hashtext(p_giveaway_id::text));
end;
$$;

-- ---------------------------------------------------------------------------
-- Publish, draw math, draw, enter, cancel
-- ---------------------------------------------------------------------------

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

  select role = 'seller'
    into host_is_seller
  from public.profiles
  where id = g.host_id;

  if not coalesce(host_is_seller, false) then
    raise exception 'only a verified seller can publish a giveaway'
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
    )
  );
end;
$$;

comment on function public.publish_giveaway(uuid) is
  'Publishes a draft giveaway. Generates the secret seed inside the database and stores only the SHA-256 commitment on the public row.';

create or replace function public.draw_offset(p_message text, p_modulo integer)
returns integer
language plpgsql
immutable
set search_path = public, extensions
as $$
declare
  hashed bytea;
  value numeric := 0;
  i integer;
  weights numeric[] := array[
    72057594037927936,
    281474976710656,
    1099511627776,
    4294967296,
    16777216,
    65536,
    256,
    1
  ];
begin
  if p_modulo is null or p_modulo < 1 then
    raise exception 'draw pool must not be empty'
      using errcode = '22023';
  end if;

  hashed := digest(convert_to(p_message, 'UTF8'), 'sha256');

  for i in 0..7 loop
    value := value + get_byte(hashed, i) * weights[i + 1];
  end loop;

  return mod(value, p_modulo::numeric)::integer;
end;
$$;

comment on function public.draw_offset(text, integer) is
  'prizespark-draw-v1: first 8 bytes of SHA-256 as a big-endian unsigned integer, mod the pool size. Not granted to API roles.';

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
    )
  );
end;
$$;

comment on function public.draw_giveaway(uuid) is
  'Runs the draw once, after the end time. The caller cannot choose winners. Reveals the seed and writes winners from prizespark-draw-v1.';

create or replace function public.enter_giveaway(p_giveaway_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  g public.giveaways%rowtype;
  entry_count integer;
  new_id uuid;
begin
  if actor is null then
    raise exception 'sign in to enter'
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
    raise exception 'this giveaway is not open for entries'
      using errcode = '42501';
  end if;

  if actor = g.host_id then
    raise exception 'hosts cannot enter their own giveaway'
      using errcode = '42501';
  end if;

  if now() < g.starts_at then
    raise exception 'entries are not open yet'
      using errcode = '42501';
  end if;

  if now() >= g.ends_at then
    raise exception 'entries are closed'
      using errcode = '42501';
  end if;

  select count(*)
    into entry_count
  from public.giveaway_entries
  where giveaway_id = g.id;

  if g.max_entries is not null and entry_count >= g.max_entries then
    raise exception 'this giveaway has reached its entry limit'
      using errcode = '42501';
  end if;

  if exists (
    select 1
    from public.giveaway_entries
    where giveaway_id = g.id
      and user_id = actor
  ) then
    raise exception 'you already have an entry'
      using errcode = '42501';
  end if;

  perform set_config('prizespark.allow_giveaway_entry', '1', true);

  insert into public.giveaway_entries (giveaway_id, user_id)
  values (g.id, actor)
  returning id into new_id;

  perform set_config('prizespark.allow_giveaway_entry', '0', true);

  perform public.write_audit_event(
    actor,
    'giveaway.entry',
    'giveaway',
    g.id::text,
    null,
    jsonb_build_object('entry_id', new_id, 'user_id', actor)
  );

  return new_id;
end;
$$;

comment on function public.enter_giveaway(uuid) is
  'One free entry per account, only inside the published window, never the host, never over the limit. Writes the activity log.';

create or replace function public.seed_giveaway_entry(
  p_giveaway_id uuid,
  p_user_id uuid,
  p_created_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.giveaways%rowtype;
  new_id uuid;
begin
  if current_setting('prizespark.allow_seed', true) is distinct from '1' then
    raise exception 'seed entries are only for the local seed script'
      using errcode = '42501';
  end if;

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
    raise exception 'seed entries require a published giveaway'
      using errcode = '42501';
  end if;

  if p_user_id = g.host_id then
    raise exception 'hosts cannot enter their own giveaway'
      using errcode = '42501';
  end if;

  if p_created_at < g.starts_at or p_created_at >= g.ends_at then
    raise exception 'seed entry must fall inside the entry window'
      using errcode = '42501';
  end if;

  perform set_config('prizespark.allow_giveaway_entry', '1', true);

  insert into public.giveaway_entries (giveaway_id, user_id, created_at)
  values (g.id, p_user_id, p_created_at)
  returning id into new_id;

  perform set_config('prizespark.allow_giveaway_entry', '0', true);

  perform public.write_audit_event(
    p_user_id,
    'giveaway.entry',
    'giveaway',
    g.id::text,
    null,
    jsonb_build_object(
      'entry_id', new_id,
      'user_id', p_user_id,
      'via', 'local-seed'
    )
  );

  return new_id;
end;
$$;

comment on function public.seed_giveaway_entry(uuid, uuid, timestamptz) is
  'Local seed only. Inserts an entry inside the published window. Not granted to API roles.';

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
    )
  );
end;
$$;

comment on function public.cancel_giveaway(uuid, text) is
  'Host or administrator cancellation of a published giveaway before the draw. Records a reason and does not delete entries.';

-- ---------------------------------------------------------------------------
-- Entries and winners (append-only)
-- ---------------------------------------------------------------------------

create table public.giveaway_entries (
  id uuid primary key default gen_random_uuid(),
  giveaway_id uuid not null references public.giveaways (id) on delete cascade,
  user_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  constraint giveaway_entries_unique_account unique (giveaway_id, user_id)
);

comment on table public.giveaway_entries is
  'One row per account per giveaway. Inserts go through enter_giveaway. Rows cannot be updated or deleted.';

comment on column public.giveaway_entries.user_id is
  'The entrant. Not a cascading foreign key, so the entry can outlive a deleted account when the triggers allow a cleanup.';

create index giveaway_entries_giveaway_idx on public.giveaway_entries (giveaway_id, created_at, id);
create index giveaway_entries_user_idx on public.giveaway_entries (user_id);

alter table public.giveaway_entries enable row level security;

create or replace function public.giveaway_entries_before_insert()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_setting('prizespark.allow_giveaway_entry', true) is distinct from '1' then
    raise exception 'entries can only be created by enter_giveaway'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger giveaway_entries_before_insert
  before insert on public.giveaway_entries
  for each row
  execute function public.giveaway_entries_before_insert();

create or replace function public.giveaway_entries_no_change()
returns trigger
language plpgsql
as $$
begin
  raise exception 'giveaway entries cannot be changed'
    using errcode = '42501';
end;
$$;

create trigger giveaway_entries_no_update
  before update on public.giveaway_entries
  for each row
  execute function public.giveaway_entries_no_change();

create trigger giveaway_entries_no_delete
  before delete on public.giveaway_entries
  for each row
  execute function public.giveaway_entries_no_change();

create table public.giveaway_winners (
  id uuid primary key default gen_random_uuid(),
  giveaway_id uuid not null references public.giveaways (id) on delete cascade,
  entry_id uuid not null references public.giveaway_entries (id) on delete cascade,
  user_id uuid not null,
  place integer not null,
  entry_index integer not null,
  display_name text not null,
  created_at timestamptz not null default now(),
  constraint giveaway_winners_place_unique unique (giveaway_id, place),
  constraint giveaway_winners_entry_unique unique (giveaway_id, entry_id),
  constraint giveaway_winners_place_check check (place >= 1),
  constraint giveaway_winners_index_check check (entry_index >= 0),
  constraint giveaway_winners_name_length check (char_length(display_name) between 1 and 80)
);

comment on table public.giveaway_winners is
  'Winners written by draw_giveaway. Nobody can update or delete these rows, and nobody can insert them except the draw.';

create index giveaway_winners_giveaway_idx on public.giveaway_winners (giveaway_id, place);

alter table public.giveaway_winners enable row level security;

create or replace function public.giveaway_winners_before_insert()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_setting('prizespark.allow_giveaway_winner', true) is distinct from '1' then
    raise exception 'winners can only be recorded by the draw'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger giveaway_winners_before_insert
  before insert on public.giveaway_winners
  for each row
  execute function public.giveaway_winners_before_insert();

create or replace function public.giveaway_winners_no_change()
returns trigger
language plpgsql
as $$
begin
  raise exception 'giveaway winners cannot be changed'
    using errcode = '42501';
end;
$$;

create trigger giveaway_winners_no_update
  before update on public.giveaway_winners
  for each row
  execute function public.giveaway_winners_no_change();

create trigger giveaway_winners_no_delete
  before delete on public.giveaway_winners
  for each row
  execute function public.giveaway_winners_no_change();

-- ---------------------------------------------------------------------------
-- Public reads that do not expose emails or the secret seed
-- ---------------------------------------------------------------------------

create or replace function public.giveaway_public_host(p_giveaway_id uuid)
returns table (
  display_name text,
  verified boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select p.display_name, (p.role = 'seller')
  from public.giveaways g
  join public.profiles p on p.id = g.host_id
  where g.id = p_giveaway_id
    and g.status <> 'draft';
$$;

comment on function public.giveaway_public_host(uuid) is
  'Display name and whether the host is currently a verified seller. Only for a giveaway that is not a draft. Does not return the email.';

create or replace function public.giveaway_entry_counts(p_ids uuid[])
returns table (
  giveaway_id uuid,
  entry_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  select g.id, count(e.id)::integer
  from public.giveaways g
  left join public.giveaway_entries e on e.giveaway_id = g.id
  where g.id = any(p_ids)
    and (
      g.status <> 'draft'
      or g.host_id = auth.uid()
      or public.is_admin()
    )
  group by g.id;
$$;

comment on function public.giveaway_entry_counts(uuid[]) is
  'Entry counts for public giveaways. Draft counts are returned only to the host or an administrator.';

-- ---------------------------------------------------------------------------
-- Prize photos (same limits as listing photos)
-- ---------------------------------------------------------------------------

create table public.giveaway_photos (
  id uuid primary key default gen_random_uuid(),
  giveaway_id uuid not null references public.giveaways (id) on delete cascade,
  storage_path text not null unique,
  content_type text not null,
  byte_size integer not null,
  created_at timestamptz not null default now(),
  constraint giveaway_photos_type_check check (
    content_type in ('image/jpeg', 'image/png', 'image/webp', 'image/gif')
  ),
  constraint giveaway_photos_size_check check (byte_size between 1 and 5242880),
  constraint giveaway_photos_path_check check (
    storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
  )
);

comment on table public.giveaway_photos is
  'Prize photos. Images only, 5 MiB each, at most 4. They can be added or removed only while the giveaway is a draft.';

create index giveaway_photos_giveaway_id_idx on public.giveaway_photos (giveaway_id);

alter table public.giveaway_photos enable row level security;

create or replace function public.giveaway_photos_before_insert()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  owner_id uuid;
  owner_is_seller boolean;
  giveaway_status text;
  photo_count integer;
  extension text;
begin
  select g.host_id, p.role = 'seller', g.status
    into owner_id, owner_is_seller, giveaway_status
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

  if current_setting('prizespark.allow_seed', true) is distinct from '1' then
    if auth.uid() is null or auth.uid() is distinct from owner_id or not owner_is_seller then
      raise exception 'only the verified host can add prize photos'
        using errcode = '42501';
    end if;
  elsif not owner_is_seller then
    raise exception 'only a verified seller can add prize photos'
      using errcode = '42501';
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

create trigger giveaway_photos_before_insert
  before insert on public.giveaway_photos
  for each row
  execute function public.giveaway_photos_before_insert();

create or replace function public.giveaway_photos_before_delete()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  owner_id uuid;
  giveaway_status text;
begin
  select g.host_id, g.status
    into owner_id, giveaway_status
  from public.giveaways g
  where g.id = old.giveaway_id;

  if giveaway_status is distinct from 'draft' then
    raise exception 'prize photos cannot be changed after publish'
      using errcode = '42501';
  end if;

  if current_setting('prizespark.allow_seed', true) is distinct from '1' then
    if auth.uid() is null or auth.uid() is distinct from owner_id then
      raise exception 'only the host can remove prize photos'
        using errcode = '42501';
    end if;
  end if;

  return old;
end;
$$;

create trigger giveaway_photos_before_delete
  before delete on public.giveaway_photos
  for each row
  execute function public.giveaway_photos_before_delete();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'giveaway-photos',
  'giveaway-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']::text[]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.giveaway_photo_is_public(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.giveaways g
    where g.status <> 'draft'
      and g.host_id::text = split_part(object_name, '/', 1)
      and g.id::text = split_part(object_name, '/', 2)
  );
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
    where g.host_id = auth.uid()
      and p.role = 'seller'
      and g.status = 'draft'
      and g.host_id::text = split_part(object_name, '/', 1)
      and g.id::text = split_part(object_name, '/', 2)
  );
$$;

revoke all on function public.giveaway_photo_is_public(text) from public, anon, authenticated, service_role;
grant execute on function public.giveaway_photo_is_public(text) to anon, authenticated;

revoke all on function public.host_can_edit_giveaway_photo(text) from public, anon, authenticated, service_role;
grant execute on function public.host_can_edit_giveaway_photo(text) to authenticated;

create policy giveaway_photos_storage_read
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'giveaway-photos'
    and (
      public.giveaway_photo_is_public(name)
      or public.is_admin()
      or (
        auth.uid() is not null
        and split_part(name, '/', 1) = auth.uid()::text
      )
    )
  );

create policy giveaway_photos_storage_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'giveaway-photos'
    and public.host_can_edit_giveaway_photo(name)
  );

create policy giveaway_photos_storage_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'giveaway-photos'
    and public.host_can_edit_giveaway_photo(name)
  );

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on table public.giveaways from public, anon, authenticated, service_role;
revoke all on table public.giveaway_entries from public, anon, authenticated, service_role;
revoke all on table public.giveaway_winners from public, anon, authenticated, service_role;
revoke all on table public.giveaway_photos from public, anon, authenticated, service_role;

grant select on table public.giveaways to anon, authenticated;
grant insert (
  host_id,
  title,
  prize_description,
  eligibility_text,
  cancellation_rules,
  starts_at,
  ends_at,
  max_entries,
  winner_count
) on table public.giveaways to authenticated;
grant update (
  title,
  prize_description,
  eligibility_text,
  cancellation_rules,
  starts_at,
  ends_at,
  max_entries,
  winner_count
) on table public.giveaways to authenticated;

grant select (id, giveaway_id, user_id, created_at)
  on table public.giveaway_entries to authenticated;

grant select (id, giveaway_id, entry_id, place, entry_index, display_name, created_at)
  on table public.giveaway_winners to anon, authenticated;
grant select (user_id) on table public.giveaway_winners to authenticated;

grant select on table public.giveaway_photos to anon, authenticated;
grant insert (giveaway_id, storage_path, content_type, byte_size)
  on table public.giveaway_photos to authenticated;
grant delete on table public.giveaway_photos to authenticated;

grant select on table public.giveaways to service_role;
grant select on table public.giveaway_entries to service_role;
grant select on table public.giveaway_winners to service_role;
grant select on table public.giveaway_photos to service_role;

revoke all on function public.publish_giveaway(uuid) from public, anon, authenticated, service_role;
grant execute on function public.publish_giveaway(uuid) to authenticated;

revoke all on function public.draw_giveaway(uuid) from public, anon, authenticated, service_role;
grant execute on function public.draw_giveaway(uuid) to authenticated;

revoke all on function public.enter_giveaway(uuid) from public, anon, authenticated, service_role;
grant execute on function public.enter_giveaway(uuid) to authenticated;

revoke all on function public.cancel_giveaway(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.cancel_giveaway(uuid, text) to authenticated;

revoke all on function public.seed_giveaway_entry(uuid, uuid, timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function public.draw_offset(text, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.giveaway_lock(uuid)
  from public, anon, authenticated, service_role;

revoke all on function public.giveaway_public_host(uuid) from public, anon, authenticated, service_role;
grant execute on function public.giveaway_public_host(uuid) to anon, authenticated;

revoke all on function public.giveaway_entry_counts(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.giveaway_entry_counts(uuid[]) to anon, authenticated;

grant execute on function public.giveaways_before_write() to anon, authenticated;
grant execute on function public.giveaway_entries_before_insert() to anon, authenticated;
grant execute on function public.giveaway_entries_no_change() to anon, authenticated;
grant execute on function public.giveaway_winners_before_insert() to anon, authenticated;
grant execute on function public.giveaway_winners_no_change() to anon, authenticated;
grant execute on function public.giveaway_photos_before_insert() to anon, authenticated;
grant execute on function public.giveaway_photos_before_delete() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row level security policies
-- ---------------------------------------------------------------------------

create policy giveaways_select_public
  on public.giveaways
  for select
  to anon, authenticated
  using (status <> 'draft');

create policy giveaways_select_own
  on public.giveaways
  for select
  to authenticated
  using (host_id = auth.uid());

create policy giveaways_select_admin
  on public.giveaways
  for select
  to authenticated
  using (public.is_admin());

create policy giveaways_insert_own
  on public.giveaways
  for insert
  to authenticated
  with check (
    host_id = auth.uid()
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.role = 'seller'
    )
  );

create policy giveaways_update_own
  on public.giveaways
  for update
  to authenticated
  using (host_id = auth.uid())
  with check (host_id = auth.uid());

create policy giveaway_entries_select_own
  on public.giveaway_entries
  for select
  to authenticated
  using (user_id = auth.uid());

create policy giveaway_entries_select_admin
  on public.giveaway_entries
  for select
  to authenticated
  using (public.is_admin());

create policy giveaway_winners_select_drawn
  on public.giveaway_winners
  for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.giveaways g
      where g.id = giveaway_id
        and g.status = 'drawn'
    )
  );

create policy giveaway_photos_select_public
  on public.giveaway_photos
  for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.giveaways g
      where g.id = giveaway_id
        and g.status <> 'draft'
    )
  );

create policy giveaway_photos_select_own
  on public.giveaway_photos
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.giveaways g
      where g.id = giveaway_id
        and g.host_id = auth.uid()
    )
  );

create policy giveaway_photos_select_admin
  on public.giveaway_photos
  for select
  to authenticated
  using (public.is_admin());

create policy giveaway_photos_insert_own
  on public.giveaway_photos
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.giveaways g
      join public.profiles p on p.id = g.host_id
      where g.id = giveaway_id
        and g.host_id = auth.uid()
        and p.role = 'seller'
        and g.status = 'draft'
    )
  );

create policy giveaway_photos_delete_own
  on public.giveaway_photos
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.giveaways g
      where g.id = giveaway_id
        and g.host_id = auth.uid()
        and g.status = 'draft'
    )
  );
