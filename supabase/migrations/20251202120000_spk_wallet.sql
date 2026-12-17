-- PrizeSpark phase 6: simulated Spark (SPK) wallet.
--
-- Security model, in plain terms:
--   * Simulated test tokens only. No cash value, no blockchain, no transfers,
--     and no way to buy, sell, or cash out.
--   * A person's balance is the sum of their ledger rows. There is no balance
--     column that can be edited.
--   * Ledger rows can be added. They cannot be updated, deleted, or truncated,
--     including by an administrator and by the database owner, while the
--     triggers stay enabled.
--   * A person can read only their own rows. An administrator can read rows
--     for the Rewards page. Visitors who are not signed in cannot read any.
--   * The only insert path is issue_spk_reward(), and that function runs only
--     from the reward triggers or from the local seed script.
--   * The same person, action, and source cannot be paid twice.
--   * The sum of every ledger row can never pass 10,000,000,000. That number
--     is a simulated test supply, pending final tokenomics approval.
--   * Reward amounts live in spk_reward_rules. An administrator can change the
--     amount or turn a rule off. That writes the activity log. Old ledger rows
--     stay as they were.

-- ---------------------------------------------------------------------------
-- Simulated test supply cap
-- ---------------------------------------------------------------------------

create or replace function public.spk_supply_cap()
returns bigint
language sql
immutable
as $$
  select 10000000000::bigint;
$$;

comment on function public.spk_supply_cap() is
  'Simulated test supply only. Proposed maximum of 10,000,000,000 SPK, pending final tokenomics approval. Not a real cryptocurrency and not cash.';

revoke all on function public.spk_supply_cap() from public;
grant execute on function public.spk_supply_cap() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Reward rules. Four fixed keys. Amounts can change. Keys cannot.
-- ---------------------------------------------------------------------------

create table public.spk_reward_rules (
  action_key text primary key,
  amount bigint not null,
  enabled boolean not null default true,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint spk_reward_rules_key_check check (
    action_key in ('giveaway_entry', 'giveaway_win', 'auction_win', 'account_verified')
  ),
  constraint spk_reward_rules_amount_check check (
    amount >= 0 and amount <= 10000000000
  )
);

comment on table public.spk_reward_rules is
  'Configurable simulated SPK rewards. Changing a row does not rewrite the ledger. Simulated test tokens only, pending final tokenomics approval.';

comment on column public.spk_reward_rules.amount is
  'Whole simulated SPK credited on the next matching action. Zero or off means no row is written.';

comment on column public.spk_reward_rules.updated_by is
  'Administrator who last changed the rule. Null on the original preview defaults.';

alter table public.spk_reward_rules enable row level security;

-- Founder-approved preview defaults. Not a live token schedule.
insert into public.spk_reward_rules (action_key, amount, enabled)
values
  ('giveaway_entry', 10, true),
  ('giveaway_win', 100, true),
  ('auction_win', 50, true),
  ('account_verified', 250, true);

create or replace function public.spk_reward_rules_before_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_setting('prizespark.allow_spk_rule_change', true) is distinct from '1' then
    raise exception 'reward rules can only be changed by update_spk_reward_rules'
      using errcode = '42501';
  end if;

  if new.action_key is distinct from old.action_key then
    raise exception 'reward rule key cannot be changed'
      using errcode = '42501';
  end if;

  if new.amount < 0 or new.amount > public.spk_supply_cap() then
    raise exception 'reward amount must be a whole number from zero up to the simulated test supply cap'
      using errcode = '22023';
  end if;

  new.updated_at := clock_timestamp();
  return new;
end;
$$;

create trigger spk_reward_rules_before_update
  before update on public.spk_reward_rules
  for each row
  execute function public.spk_reward_rules_before_update();

create or replace function public.spk_reward_rules_after_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.write_audit_event(
    coalesce(auth.uid(), new.updated_by),
    'spk.rule.update',
    'spk_reward_rule',
    new.action_key,
    jsonb_build_object(
      'action_key', old.action_key,
      'amount', old.amount,
      'enabled', old.enabled
    ),
    jsonb_build_object(
      'action_key', new.action_key,
      'amount', new.amount,
      'enabled', new.enabled,
      'simulated', true
    )
  );
  return null;
end;
$$;

create trigger spk_reward_rules_after_update
  after update on public.spk_reward_rules
  for each row
  execute function public.spk_reward_rules_after_update();

create or replace function public.reject_spk_rule_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'spk_reward_rules cannot be %', lower(tg_op)
    using errcode = '42501';
end;
$$;

create trigger spk_reward_rules_no_insert
  before insert on public.spk_reward_rules
  for each row
  execute function public.reject_spk_rule_mutation();

create trigger spk_reward_rules_no_delete
  before delete on public.spk_reward_rules
  for each row
  execute function public.reject_spk_rule_mutation();

create trigger spk_reward_rules_no_truncate
  before truncate on public.spk_reward_rules
  for each statement
  execute function public.reject_spk_rule_mutation();

create or replace function public.update_spk_reward_rules(p_rules jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  item jsonb;
  seen text[] := '{}';
  rule_key text;
  raw_amount text;
  next_amount bigint;
  next_enabled boolean;
  current_row public.spk_reward_rules%rowtype;
  expected text[] := array['giveaway_entry', 'giveaway_win', 'auction_win', 'account_verified'];
begin
  if actor is null or not public.is_admin() then
    raise exception 'only an admin can change reward rules'
      using errcode = '42501';
  end if;

  if p_rules is null or jsonb_typeof(p_rules) is distinct from 'array' or jsonb_array_length(p_rules) <> 4 then
    raise exception 'all four reward rules are required'
      using errcode = '22023';
  end if;

  for item in select value from jsonb_array_elements(p_rules) loop
    rule_key := item->>'action_key';
    if rule_key is null or not (rule_key = any (expected)) then
      raise exception 'unknown reward rule'
        using errcode = '22023';
    end if;
    if rule_key = any (seen) then
      raise exception 'duplicate reward rule'
        using errcode = '22023';
    end if;
    seen := seen || rule_key;

    if jsonb_typeof(item->'enabled') is distinct from 'boolean' then
      raise exception 'each reward rule must be on or off'
        using errcode = '22023';
    end if;
    next_enabled := (item->>'enabled')::boolean;

    if item->'amount' is null or jsonb_typeof(item->'amount') not in ('string', 'number') then
      raise exception 'reward amount must be a whole number, zero or greater'
        using errcode = '22023';
    end if;

    raw_amount := item->'amount' #>> '{}';
    if raw_amount !~ '^[0-9]+$' or char_length(raw_amount) > 11 then
      raise exception 'reward amount must be a whole number, zero or greater'
        using errcode = '22023';
    end if;

    next_amount := raw_amount::bigint;
    if next_amount < 0 or next_amount > public.spk_supply_cap() then
      raise exception 'reward amount cannot be higher than the simulated test supply cap'
        using errcode = '22023';
    end if;

    select *
      into current_row
    from public.spk_reward_rules
    where spk_reward_rules.action_key = rule_key
    for update;

    if not found then
      raise exception 'reward rule is missing'
        using errcode = 'P0002';
    end if;

    if current_row.amount = next_amount and current_row.enabled = next_enabled then
      continue;
    end if;

    perform set_config('prizespark.allow_spk_rule_change', '1', true);

    update public.spk_reward_rules
    set amount = next_amount,
        enabled = next_enabled,
        updated_by = actor
    where spk_reward_rules.action_key = rule_key;

    perform set_config('prizespark.allow_spk_rule_change', '0', true);
  end loop;

  if seen @> expected and expected @> seen then
    return;
  end if;

  raise exception 'all four reward rules are required'
    using errcode = '22023';
end;
$$;

comment on function public.update_spk_reward_rules(jsonb) is
  'Administrator-only. Changes simulated SPK reward amounts or turns rules on or off, and writes the activity log. Does not change ledger rows already written.';

revoke all on function public.update_spk_reward_rules(jsonb) from public;
grant execute on function public.update_spk_reward_rules(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Append-only ledger. Balance = sum(amount) for that person.
-- ---------------------------------------------------------------------------

create table public.spk_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  action_type text not null,
  source_id uuid not null,
  amount bigint not null,
  giveaway_id uuid,
  auction_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  constraint spk_ledger_action_type_check check (
    action_type in ('giveaway_entry', 'giveaway_win', 'auction_win', 'account_verified')
  ),
  constraint spk_ledger_amount_check check (
    amount > 0 and amount <= 10000000000
  ),
  constraint spk_ledger_source_unique unique (user_id, action_type, source_id),
  constraint spk_ledger_link_check check (
    (
      action_type in ('giveaway_entry', 'giveaway_win')
      and giveaway_id is not null
      and auction_id is null
    )
    or (
      action_type = 'auction_win'
      and auction_id is not null
      and giveaway_id is null
    )
    or (
      action_type = 'account_verified'
      and giveaway_id is null
      and auction_id is null
    )
  )
);

comment on table public.spk_ledger_entries is
  'Append-only simulated SPK ledger. A balance is the sum of rows for that person. There is no editable balance column. Simulated test tokens only. Total issued supply cannot pass spk_supply_cap().';

comment on column public.spk_ledger_entries.amount is
  'Positive whole simulated SPK. Not cash. Not a real cryptocurrency.';

comment on column public.spk_ledger_entries.source_id is
  'Idempotency key with user_id and action_type. The same giveaway entry, giveaway win, auction win, or verification cannot credit SPK twice.';

comment on constraint spk_ledger_amount_check on public.spk_ledger_entries is
  'Each row is a positive whole number up to the simulated test supply cap of 10,000,000,000 SPK. The cap on the total is enforced by the insert trigger.';

create index spk_ledger_entries_user_created_idx
  on public.spk_ledger_entries (user_id, created_at desc);

create index spk_ledger_entries_created_idx
  on public.spk_ledger_entries (created_at desc);

alter table public.spk_ledger_entries enable row level security;

create or replace function public.spk_ledger_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  issued numeric;
begin
  if current_setting('prizespark.allow_spk_issue', true) is distinct from '1'
     and current_setting('prizespark.allow_seed', true) is distinct from '1' then
    raise exception 'spk_ledger_entries can only be inserted by issue_spk_reward'
      using errcode = '42501';
  end if;

  if new.amount is null or new.amount <= 0 or new.amount > public.spk_supply_cap() then
    raise exception 'simulated SPK amounts must be a positive whole number within the test supply cap'
      using errcode = '23514';
  end if;

  -- Same lock as the activity log, so a reward and its log row cannot deadlock,
  -- and two issuers cannot both pass the cap check.
  perform pg_advisory_xact_lock(84264001);

  select coalesce(sum(amount), 0)
    into issued
  from public.spk_ledger_entries;

  if issued + new.amount > public.spk_supply_cap() then
    raise exception 'simulated SPK test supply cap of % would be exceeded', public.spk_supply_cap()
      using errcode = '23514';
  end if;

  if new.created_at is null then
    new.created_at := clock_timestamp();
  end if;

  return new;
end;
$$;

create trigger spk_ledger_before_insert
  before insert on public.spk_ledger_entries
  for each row
  execute function public.spk_ledger_before_insert();

create or replace function public.reject_spk_ledger_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'spk_ledger_entries is append-only: % is not allowed', tg_op
    using errcode = '42501';
end;
$$;

create trigger spk_ledger_no_update
  before update on public.spk_ledger_entries
  for each row
  execute function public.reject_spk_ledger_mutation();

create trigger spk_ledger_no_delete
  before delete on public.spk_ledger_entries
  for each row
  execute function public.reject_spk_ledger_mutation();

create trigger spk_ledger_no_truncate
  before truncate on public.spk_ledger_entries
  for each statement
  execute function public.reject_spk_ledger_mutation();

create or replace function public.issue_spk_reward(
  p_user_id uuid,
  p_action_type text,
  p_source_id uuid,
  p_giveaway_id uuid,
  p_auction_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  rule_amount bigint;
  rule_enabled boolean;
  new_id uuid;
begin
  if current_setting('prizespark.allow_spk_issue', true) is distinct from '1'
     and current_setting('prizespark.allow_seed', true) is distinct from '1'
     and pg_trigger_depth() < 1 then
    raise exception 'simulated SPK is only issued when someone earns it'
      using errcode = '42501';
  end if;

  if p_user_id is null or p_source_id is null then
    raise exception 'a reward needs a person and a source'
      using errcode = '22023';
  end if;

  if p_action_type not in ('giveaway_entry', 'giveaway_win', 'auction_win', 'account_verified') then
    raise exception 'unknown reward action'
      using errcode = '22023';
  end if;

  select amount, enabled
    into rule_amount, rule_enabled
  from public.spk_reward_rules
  where action_key = p_action_type;

  if not found or not coalesce(rule_enabled, false) or coalesce(rule_amount, 0) <= 0 then
    return null;
  end if;

  perform pg_advisory_xact_lock(84264001);

  if exists (
    select 1
    from public.spk_ledger_entries
    where user_id = p_user_id
      and action_type = p_action_type
      and source_id = p_source_id
  ) then
    return null;
  end if;

  perform set_config('prizespark.allow_spk_issue', '1', true);

  insert into public.spk_ledger_entries (
    user_id,
    action_type,
    source_id,
    amount,
    giveaway_id,
    auction_id
  )
  values (
    p_user_id,
    p_action_type,
    p_source_id,
    rule_amount,
    p_giveaway_id,
    p_auction_id
  )
  on conflict (user_id, action_type, source_id) do nothing
  returning id into new_id;

  perform set_config('prizespark.allow_spk_issue', '0', true);

  if new_id is null then
    return null;
  end if;

  perform public.write_audit_event(
    coalesce(auth.uid(), p_user_id),
    'spk.issue',
    'spk_ledger_entry',
    new_id::text,
    null,
    jsonb_strip_nulls(jsonb_build_object(
      'user_id', p_user_id,
      'action_type', p_action_type,
      'source_id', p_source_id,
      'amount', rule_amount,
      'giveaway_id', p_giveaway_id,
      'auction_id', p_auction_id,
      'simulated', true
    ))
  );

  return new_id;
end;
$$;

comment on function public.issue_spk_reward(uuid, text, uuid, uuid, uuid) is
  'Writes one simulated SPK ledger row from the current reward rule, or does nothing if the rule is off, the amount is zero, or this source was already paid. Not granted to API roles.';

revoke all on function public.issue_spk_reward(uuid, text, uuid, uuid, uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Hooks into the existing flows. Past rows are never rewritten.
-- ---------------------------------------------------------------------------

create or replace function public.spk_reward_on_giveaway_entry()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform set_config('prizespark.allow_spk_issue', '1', true);
  perform public.issue_spk_reward(
    new.user_id,
    'giveaway_entry',
    new.id,
    new.giveaway_id,
    null
  );
  perform set_config('prizespark.allow_spk_issue', '0', true);
  return null;
end;
$$;

create trigger spk_reward_on_giveaway_entry
  after insert on public.giveaway_entries
  for each row
  execute function public.spk_reward_on_giveaway_entry();

create or replace function public.spk_reward_on_giveaway_win()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform set_config('prizespark.allow_spk_issue', '1', true);
  perform public.issue_spk_reward(
    new.user_id,
    'giveaway_win',
    new.giveaway_id,
    new.giveaway_id,
    null
  );
  perform set_config('prizespark.allow_spk_issue', '0', true);
  return null;
end;
$$;

create trigger spk_reward_on_giveaway_win
  after insert on public.giveaway_winners
  for each row
  execute function public.spk_reward_on_giveaway_win();

create or replace function public.spk_reward_on_auction_settle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status is distinct from 'settled'
     and new.status = 'settled'
     and new.outcome = 'won'
     and new.winner_id is not null then
    perform set_config('prizespark.allow_spk_issue', '1', true);
    perform public.issue_spk_reward(
      new.winner_id,
      'auction_win',
      new.id,
      null,
      new.id
    );
    perform set_config('prizespark.allow_spk_issue', '0', true);
  end if;
  return null;
end;
$$;

create trigger spk_reward_on_auction_settle
  after update on public.auctions
  for each row
  execute function public.spk_reward_on_auction_settle();

create or replace function public.spk_reward_on_seller_verified()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status is distinct from 'approved' and new.status = 'approved' then
    perform set_config('prizespark.allow_spk_issue', '1', true);
    perform public.issue_spk_reward(
      new.user_id,
      'account_verified',
      new.id,
      null,
      null
    );
    perform set_config('prizespark.allow_spk_issue', '0', true);
  end if;
  return null;
end;
$$;

create trigger spk_reward_on_seller_verified
  after update on public.seller_applications
  for each row
  execute function public.spk_reward_on_seller_verified();

create or replace function public.spk_reward_on_brand_verified()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status is distinct from 'approved' and new.status = 'approved' then
    perform set_config('prizespark.allow_spk_issue', '1', true);
    perform public.issue_spk_reward(
      new.user_id,
      'account_verified',
      new.id,
      null,
      null
    );
    perform set_config('prizespark.allow_spk_issue', '0', true);
  end if;
  return null;
end;
$$;

create trigger spk_reward_on_brand_verified
  after update on public.brand_applications
  for each row
  execute function public.spk_reward_on_brand_verified();

-- ---------------------------------------------------------------------------
-- Reads. A person only ever sums their own rows.
-- ---------------------------------------------------------------------------

create or replace function public.my_spk_balance()
returns bigint
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(sum(amount), 0)::bigint
  from public.spk_ledger_entries
  where user_id = auth.uid();
$$;

comment on function public.my_spk_balance() is
  'Simulated SPK balance for the signed-in person: the sum of their ledger rows. Not cash.';

revoke all on function public.my_spk_balance() from public;
grant execute on function public.my_spk_balance() to authenticated;

create or replace function public.spk_supply_issued()
returns bigint
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') is distinct from 'service_role' and not public.is_admin() then
    raise exception 'only an admin can read the simulated supply'
      using errcode = '42501';
  end if;

  return (
    select coalesce(sum(amount), 0)::bigint
    from public.spk_ledger_entries
  );
end;
$$;

comment on function public.spk_supply_issued() is
  'Total simulated SPK issued across the ledger. Simulated test supply only, pending final tokenomics approval.';

revoke all on function public.spk_supply_issued() from public;
grant execute on function public.spk_supply_issued() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on table public.spk_reward_rules from public, anon, authenticated, service_role;
revoke all on table public.spk_ledger_entries from public, anon, authenticated, service_role;

grant select on table public.spk_reward_rules to authenticated, service_role;
grant select on table public.spk_ledger_entries to authenticated, service_role;

create policy spk_reward_rules_select_admin
  on public.spk_reward_rules
  for select
  to authenticated
  using (public.is_admin());

create policy spk_ledger_select_own
  on public.spk_ledger_entries
  for select
  to authenticated
  using (user_id = auth.uid());

create policy spk_ledger_select_admin
  on public.spk_ledger_entries
  for select
  to authenticated
  using (public.is_admin());

-- No insert, update, or delete policies. API roles are not granted those
-- statements. Triggers reject ledger edits even for the database owner.

grant execute on function public.spk_reward_rules_before_update() to anon, authenticated;
grant execute on function public.spk_reward_rules_after_update() to anon, authenticated;
grant execute on function public.reject_spk_rule_mutation() to anon, authenticated;
grant execute on function public.spk_ledger_before_insert() to anon, authenticated;
grant execute on function public.reject_spk_ledger_mutation() to anon, authenticated;
grant execute on function public.spk_reward_on_giveaway_entry() to anon, authenticated;
grant execute on function public.spk_reward_on_giveaway_win() to anon, authenticated;
grant execute on function public.spk_reward_on_auction_settle() to anon, authenticated;
grant execute on function public.spk_reward_on_seller_verified() to anon, authenticated;
grant execute on function public.spk_reward_on_brand_verified() to anon, authenticated;
