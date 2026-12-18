-- PrizeSpark phase 7: simulated seller commission and seller earnings.
--
-- Security model, in plain terms:
--   * There is one platform-wide seller commission rate, stored in basis points.
--     500 means 5.00%. The allowed range is 0 to 5000 (0.00% to 50.00%).
--     The preview starts at 5% (500), the rate the founder approved.
--   * Only an administrator can change that rate. The change is written to the
--     activity log with the old rate, the new rate, and the admin id.
--   * Changing the platform rate does not change auctions already created, and
--     it does not change commission records already written.
--   * Each auction copies the current rate into auctions.commission_bps when it
--     is created. That locked rate cannot be changed, including before the first
--     bid, and including by an administrator or the database owner.
--   * Buyers pay $0 in PrizeSpark platform fees. The buyer pays only the winning
--     bid. Commission is deducted from the seller's side.
--   * A commission record is written only when settlement marks the auction won
--     (the reserve, if any, was met). It is written in the same transaction.
--     An auction can have only one record. Reserve-not-met, no bids, and
--     giveaways write none.
--   * Commission cents use half-up rounding:
--     (gross_amount_cents * commission_bps + 5000) / 10000.
--     Amounts are exact integer cents. Half a cent rounds up.
--   * commission_records can be added. They cannot be updated, deleted, or
--     truncated, including by an administrator and by the database owner, while
--     the triggers stay enabled.
--   * A seller can read only their own commission records. An administrator can
--     read all of them. Buyers and visitors cannot read them.

-- ---------------------------------------------------------------------------
-- One active seller commission rate for the whole platform.
-- ---------------------------------------------------------------------------

create table public.platform_commission_settings (
  id text primary key,
  commission_bps integer not null,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint platform_commission_settings_id_check check (id = 'active'),
  constraint platform_commission_settings_bps_check check (commission_bps between 0 and 5000)
);

comment on table public.platform_commission_settings is
  'The single active seller commission rate. Simulated dollars only. Changing it does not rewrite auctions or past commission records. Buyers pay no platform fee.';

comment on column public.platform_commission_settings.commission_bps is
  'Seller commission in basis points. 500 = 5.00%. Allowed range 0 to 5000 (0.00% to 50.00%).';

comment on column public.platform_commission_settings.updated_by is
  'Administrator who last changed the rate. Null on the original 5% preview default.';

alter table public.platform_commission_settings enable row level security;

-- Founder-approved starting rate: 5%.
insert into public.platform_commission_settings (id, commission_bps)
values ('active', 500);

create or replace function public.platform_commission_settings_before_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_setting('prizespark.allow_commission_rate_change', true) is distinct from '1' then
    raise exception 'the seller commission rate can only be changed by update_platform_commission'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id then
    raise exception 'the platform commission row cannot be replaced'
      using errcode = '42501';
  end if;

  if new.commission_bps is null or new.commission_bps < 0 or new.commission_bps > 5000 then
    raise exception 'seller commission must be from 0%% to 50%%'
      using errcode = '22023';
  end if;

  new.updated_at := clock_timestamp();
  return new;
end;
$$;

create trigger platform_commission_settings_before_update
  before update on public.platform_commission_settings
  for each row
  execute function public.platform_commission_settings_before_update();

create or replace function public.platform_commission_settings_after_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.write_audit_event(
    coalesce(auth.uid(), new.updated_by),
    'commission.rate.update',
    'platform_commission_settings',
    'active',
    jsonb_build_object('commission_bps', old.commission_bps),
    jsonb_build_object(
      'commission_bps', new.commission_bps,
      'admin_id', coalesce(auth.uid(), new.updated_by),
      'simulated', true
    )
  );
  return null;
end;
$$;

create trigger platform_commission_settings_after_update
  after update on public.platform_commission_settings
  for each row
  execute function public.platform_commission_settings_after_update();

create or replace function public.reject_platform_commission_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'platform_commission_settings cannot be %', lower(tg_op)
    using errcode = '42501';
end;
$$;

create trigger platform_commission_settings_no_insert
  before insert on public.platform_commission_settings
  for each row
  execute function public.reject_platform_commission_mutation();

create trigger platform_commission_settings_no_delete
  before delete on public.platform_commission_settings
  for each row
  execute function public.reject_platform_commission_mutation();

create trigger platform_commission_settings_no_truncate
  before truncate on public.platform_commission_settings
  for each statement
  execute function public.reject_platform_commission_mutation();

create or replace function public.update_platform_commission(p_commission_bps integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  current_bps integer;
begin
  if actor is null or not public.is_admin() then
    raise exception 'only an admin can change the seller commission rate'
      using errcode = '42501';
  end if;

  if p_commission_bps is null or p_commission_bps < 0 or p_commission_bps > 5000 then
    raise exception 'seller commission must be from 0%% to 50%%'
      using errcode = '22023';
  end if;

  select commission_bps
    into current_bps
  from public.platform_commission_settings
  where id = 'active'
  for update;

  if current_bps is null then
    raise exception 'platform seller commission rate is not configured'
      using errcode = 'P0002';
  end if;

  if current_bps = p_commission_bps then
    return false;
  end if;

  perform set_config('prizespark.allow_commission_rate_change', '1', true);

  update public.platform_commission_settings
  set commission_bps = p_commission_bps,
      updated_by = actor
  where id = 'active';

  perform set_config('prizespark.allow_commission_rate_change', '0', true);
  return true;
end;
$$;

comment on function public.update_platform_commission(integer) is
  'Administrator-only. Changes the seller commission rate for auctions created after this call, and writes the activity log. Does not change locked auction rates or existing commission records. Returns true when the rate changed.';

revoke all on function public.update_platform_commission(integer) from public;
grant execute on function public.update_platform_commission(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Lock the rate onto each auction at creation. Existing rows get 5%.
-- ---------------------------------------------------------------------------

alter table public.auctions
  add column commission_bps integer;

update public.auctions
set commission_bps = 500
where commission_bps is null;

alter table public.auctions
  alter column commission_bps set not null;

alter table public.auctions
  add constraint auctions_commission_bps_check
  check (commission_bps between 0 and 5000);

comment on column public.auctions.commission_bps is
  'Seller commission locked when the auction is created, in basis points. Copied from platform_commission_settings. It cannot be changed later. 500 = 5.00%. Buyers pay no platform fee.';

create or replace function public.auctions_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  top_bid public.bids%rowtype;
  reserve_cents integer;
  bid_total integer;
  expected_outcome text;
  expected_met boolean;
  locked_bps integer;
begin
  if tg_op = 'INSERT' then
    if current_setting('prizespark.allow_auction_create', true) is distinct from '1' then
      raise exception 'auctions can only be created by create_auction'
        using errcode = '42501';
    end if;

    -- The locked rate always comes from the current platform setting. A caller
    -- cannot choose a different percentage, including through create_auction.
    select s.commission_bps
      into locked_bps
    from public.platform_commission_settings s
    where s.id = 'active';

    if locked_bps is null or locked_bps < 0 or locked_bps > 5000 then
      raise exception 'platform seller commission rate is not configured'
        using errcode = 'P0002';
    end if;

    new.commission_bps := locked_bps;
    return new;
  end if;

  if new.id is distinct from old.id
     or new.listing_id is distinct from old.listing_id
     or new.seller_id is distinct from old.seller_id
     or new.created_at is distinct from old.created_at
     or new.listing_title is distinct from old.listing_title then
    raise exception 'auction owner and listing cannot be changed'
      using errcode = '42501';
  end if;

  -- Locked at creation. A later platform-rate change, a term edit before the
  -- first bid, a bid, settlement, and the local seed flag cannot change it.
  if new.commission_bps is distinct from old.commission_bps then
    raise exception 'the locked commission rate cannot be changed'
      using errcode = '42501';
  end if;

  -- The local seed script may move an end time so sample auctions can already
  -- be finished. It cannot change bids, the reserve flag, or the winner.
  -- The website cannot set this flag.
  if current_setting('prizespark.allow_seed', true) = '1'
     and current_setting('prizespark.allow_auction_bid', true) is distinct from '1'
     and current_setting('prizespark.allow_auction_settle', true) is distinct from '1'
     and current_setting('prizespark.allow_auction_terms', true) is distinct from '1'
     and current_setting('prizespark.allow_auction_create', true) is distinct from '1' then
    if new.starting_bid_cents is distinct from old.starting_bid_cents
       or new.min_increment_cents is distinct from old.min_increment_cents
       or new.has_reserve is distinct from old.has_reserve
       or new.reserve_met is distinct from old.reserve_met
       or new.status is distinct from old.status
       or new.outcome is distinct from old.outcome
       or new.high_bid_cents is distinct from old.high_bid_cents
       or new.high_bidder_id is distinct from old.high_bidder_id
       or new.bid_count is distinct from old.bid_count
       or new.terms_locked is distinct from old.terms_locked
       or new.winning_bid_id is distinct from old.winning_bid_id
       or new.winner_id is distinct from old.winner_id
       or new.winner_name is distinct from old.winner_name
       or new.settled_at is distinct from old.settled_at
       or new.ends_at is not distinct from old.ends_at then
      raise exception 'seed may only move the auction end time'
        using errcode = '42501';
    end if;
    new.updated_at := now();
    return new;
  end if;

  if current_setting('prizespark.allow_auction_terms', true) = '1' then
    if old.terms_locked or old.bid_count > 0 or old.status is distinct from 'open' or now() >= old.ends_at then
      raise exception 'auction terms are locked'
        using errcode = '42501';
    end if;

    if new.status is distinct from old.status
       or new.outcome is distinct from old.outcome
       or new.high_bid_cents is distinct from old.high_bid_cents
       or new.high_bidder_id is distinct from old.high_bidder_id
       or new.bid_count is distinct from old.bid_count
       or new.terms_locked is distinct from old.terms_locked
       or new.reserve_met is distinct from old.reserve_met
       or new.winning_bid_id is distinct from old.winning_bid_id
       or new.winner_id is distinct from old.winner_id
       or new.winner_name is distinct from old.winner_name
       or new.settled_at is distinct from old.settled_at then
      raise exception 'auction terms are locked'
        using errcode = '42501';
    end if;

    new.updated_at := now();
    return new;
  end if;

  if current_setting('prizespark.allow_auction_bid', true) = '1' then
    if old.status is distinct from 'open' then
      raise exception 'bidding has ended'
        using errcode = '42501';
    end if;

    if new.starting_bid_cents is distinct from old.starting_bid_cents
       or new.min_increment_cents is distinct from old.min_increment_cents
       or new.ends_at is distinct from old.ends_at
       or new.has_reserve is distinct from old.has_reserve
       or new.status is distinct from old.status
       or new.outcome is distinct from old.outcome
       or new.winning_bid_id is distinct from old.winning_bid_id
       or new.winner_id is distinct from old.winner_id
       or new.winner_name is distinct from old.winner_name
       or new.settled_at is distinct from old.settled_at then
      raise exception 'a bid cannot change auction terms or the winner'
        using errcode = '42501';
    end if;

    select *
      into top_bid
    from public.bids
    where auction_id = new.id
    order by amount_cents desc, created_at asc, id asc
    limit 1;

    select count(*)
      into bid_total
    from public.bids
    where auction_id = new.id;

    select r.reserve_cents
      into reserve_cents
    from public.auction_reserves r
    where r.auction_id = new.id;

    expected_met := reserve_cents is not null and new.high_bid_cents >= reserve_cents;

    if top_bid.id is null
       or new.high_bid_cents is distinct from top_bid.amount_cents
       or new.high_bidder_id is distinct from top_bid.bidder_id
       or new.bid_count is distinct from bid_total
       or new.terms_locked is distinct from true
       or new.reserve_met is distinct from expected_met then
      raise exception 'a bid cannot change auction terms or the winner'
        using errcode = '42501';
    end if;

    new.updated_at := now();
    return new;
  end if;

  if current_setting('prizespark.allow_auction_settle', true) = '1' then
    if old.status is distinct from 'open' or new.status is distinct from 'settled' then
      raise exception 'settlement has already run'
        using errcode = '42501';
    end if;

    if new.starting_bid_cents is distinct from old.starting_bid_cents
       or new.min_increment_cents is distinct from old.min_increment_cents
       or new.ends_at is distinct from old.ends_at
       or new.has_reserve is distinct from old.has_reserve
       or new.high_bid_cents is distinct from old.high_bid_cents
       or new.high_bidder_id is distinct from old.high_bidder_id
       or new.bid_count is distinct from old.bid_count
       or new.terms_locked is distinct from old.terms_locked then
      raise exception 'settlement cannot change auction terms or bids'
        using errcode = '42501';
    end if;

    select *
      into top_bid
    from public.bids
    where auction_id = new.id
    order by amount_cents desc, created_at asc, id asc
    limit 1;

    select r.reserve_cents
      into reserve_cents
    from public.auction_reserves r
    where r.auction_id = new.id;

    if top_bid.id is null and reserve_cents is null then
      expected_outcome := 'no_bids';
      expected_met := false;
    elsif top_bid.id is null or (reserve_cents is not null and top_bid.amount_cents < reserve_cents) then
      expected_outcome := 'reserve_not_met';
      expected_met := false;
    else
      expected_outcome := 'won';
      expected_met := reserve_cents is not null;
    end if;

    if new.outcome is distinct from expected_outcome
       or new.reserve_met is distinct from expected_met
       or new.settled_at is null then
      raise exception 'settlement cannot choose a different winner'
        using errcode = '42501';
    end if;

    if expected_outcome = 'won' then
      if new.winner_id is distinct from top_bid.bidder_id
         or new.winning_bid_id is distinct from top_bid.id
         or new.winner_name is distinct from top_bid.bidder_name then
        raise exception 'settlement cannot choose a different winner'
          using errcode = '42501';
      end if;
    elsif new.winner_id is not null
          or new.winning_bid_id is not null
          or new.winner_name is not null then
      raise exception 'settlement cannot choose a different winner'
        using errcode = '42501';
    end if;

    new.updated_at := now();
    return new;
  end if;

  raise exception 'auction rows can only be changed by the auction functions'
    using errcode = '42501';
end;
$$;


comment on function public.settle_auction(uuid) is
  'Settles an auction once, after the end time. The caller cannot choose the winner. Highest bid wins only if any reserve is met. A won auction writes one simulated commission record in the same transaction. No real payment is taken. Writes the activity log without the reserve amount.';

-- ---------------------------------------------------------------------------
-- Append-only commission records. One per won auction. Buyer fee is always 0.
-- ---------------------------------------------------------------------------

create table public.commission_records (
  id uuid primary key default gen_random_uuid(),
  auction_id uuid not null,
  seller_id uuid not null,
  buyer_id uuid not null,
  gross_amount_cents integer not null,
  commission_bps integer not null,
  commission_amount_cents integer not null,
  seller_net_cents integer not null,
  buyer_fee_cents integer not null default 0,
  created_at timestamptz not null default clock_timestamp(),
  constraint commission_records_auction_unique unique (auction_id),
  constraint commission_records_auction_fk
    foreign key (auction_id) references public.auctions (id) on delete restrict,
  constraint commission_records_parties_check check (seller_id is distinct from buyer_id),
  constraint commission_records_bps_check check (commission_bps between 0 and 5000),
  constraint commission_records_gross_check check (gross_amount_cents between 1 and 100000000),
  constraint commission_records_buyer_fee_check check (buyer_fee_cents = 0),
  constraint commission_records_split_check check (
    commission_amount_cents >= 0
    and seller_net_cents >= 0
    and gross_amount_cents = commission_amount_cents + seller_net_cents
  ),
  constraint commission_records_rounding_check check (
    commission_amount_cents = ((gross_amount_cents::bigint * commission_bps + 5000) / 10000)::integer
  )
);

comment on table public.commission_records is
  'Append-only simulated seller commission. One row per won auction. Buyers pay no platform fee. Rows cannot be updated or deleted. Not a real payment or payout.';

comment on column public.commission_records.gross_amount_cents is
  'Winning bid in exact integer cents. The buyer pays this amount and no platform fee.';

comment on column public.commission_records.commission_bps is
  'The auction locked rate, in basis points, copied at settlement. Not the platform rate at read time.';

comment on column public.commission_records.commission_amount_cents is
  'Half-up integer cents: (gross_amount_cents * commission_bps + 5000) / 10000. Half a cent rounds up.';

comment on column public.commission_records.seller_net_cents is
  'gross_amount_cents minus commission_amount_cents. Simulated seller payout. No real payout is sent.';

comment on column public.commission_records.buyer_fee_cents is
  'Always 0. Buyers pay no PrizeSpark platform fee. The check constraint rejects any other value.';

comment on constraint commission_records_rounding_check on public.commission_records is
  'Half-up to the nearest cent. (gross * bps + 5000) / 10000, using integer division. A remainder of exactly 0.5 rounds up.';

create index commission_records_seller_created_idx
  on public.commission_records (seller_id, created_at desc);

create index commission_records_created_idx
  on public.commission_records (created_at desc);

alter table public.commission_records enable row level security;

create or replace function public.commission_records_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  auction public.auctions%rowtype;
begin
  if current_setting('prizespark.allow_commission_record', true) is distinct from '1'
     and current_setting('prizespark.allow_seed', true) is distinct from '1' then
    raise exception 'commission records are created when a won auction is settled'
      using errcode = '42501';
  end if;

  select *
    into auction
  from public.auctions
  where id = new.auction_id;

  if auction.id is null
     or auction.status is distinct from 'settled'
     or auction.outcome is distinct from 'won'
     or auction.winner_id is null
     or auction.high_bid_cents is null then
    raise exception 'commission is recorded only for a won auction'
      using errcode = '42501';
  end if;

  if new.seller_id is distinct from auction.seller_id
     or new.buyer_id is distinct from auction.winner_id
     or new.gross_amount_cents is distinct from auction.high_bid_cents
     or new.commission_bps is distinct from auction.commission_bps
     or new.buyer_fee_cents is distinct from 0 then
    raise exception 'commission record does not match the settled auction'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger commission_records_before_insert
  before insert on public.commission_records
  for each row
  execute function public.commission_records_before_insert();

create or replace function public.reject_commission_record_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'commission_records is append-only: % is not allowed', tg_op
    using errcode = '42501';
end;
$$;

create trigger commission_records_no_update
  before update on public.commission_records
  for each row
  execute function public.reject_commission_record_mutation();

create trigger commission_records_no_delete
  before delete on public.commission_records
  for each row
  execute function public.reject_commission_record_mutation();

create trigger commission_records_no_truncate
  before truncate on public.commission_records
  for each statement
  execute function public.reject_commission_record_mutation();

create or replace function public.write_commission_for_auction(p_auction_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  auction public.auctions%rowtype;
  existing_id uuid;
  commission_cents integer;
  net_cents integer;
  new_id uuid;
  seeding boolean := current_setting('prizespark.allow_seed', true) = '1';
begin
  if current_setting('prizespark.allow_commission_record', true) is distinct from '1'
     and not seeding then
    raise exception 'commission records are created when a won auction is settled'
      using errcode = '42501';
  end if;

  select *
    into auction
  from public.auctions
  where id = p_auction_id;

  if not found then
    raise exception 'auction not found'
      using errcode = 'P0002';
  end if;

  select id
    into existing_id
  from public.commission_records
  where auction_id = auction.id;

  if existing_id is not null then
    return existing_id;
  end if;

  if auction.status is distinct from 'settled'
     or auction.outcome is distinct from 'won'
     or auction.winner_id is null
     or auction.high_bid_cents is null then
    return null;
  end if;

  commission_cents := ((auction.high_bid_cents::bigint * auction.commission_bps + 5000) / 10000)::integer;
  net_cents := auction.high_bid_cents - commission_cents;

  perform set_config('prizespark.allow_commission_record', '1', true);

  insert into public.commission_records (
    auction_id,
    seller_id,
    buyer_id,
    gross_amount_cents,
    commission_bps,
    commission_amount_cents,
    seller_net_cents,
    buyer_fee_cents
  )
  values (
    auction.id,
    auction.seller_id,
    auction.winner_id,
    auction.high_bid_cents,
    auction.commission_bps,
    commission_cents,
    net_cents,
    0
  )
  on conflict (auction_id) do nothing
  returning id into new_id;

  perform set_config('prizespark.allow_commission_record', '0', true);

  if new_id is null then
    select id
      into existing_id
    from public.commission_records
    where auction_id = auction.id;
    return existing_id;
  end if;

  perform public.write_audit_event(
    coalesce(auth.uid(), auction.seller_id),
    'commission.record',
    'commission_record',
    new_id::text,
    null,
    jsonb_strip_nulls(jsonb_build_object(
      'auction_id', auction.id,
      'seller_id', auction.seller_id,
      'buyer_id', auction.winner_id,
      'gross_amount_cents', auction.high_bid_cents,
      'commission_bps', auction.commission_bps,
      'commission_amount_cents', commission_cents,
      'seller_net_cents', net_cents,
      'buyer_fee_cents', 0,
      'simulated', true,
      'via', case when seeding then 'local-seed' else null end
    ))
  );

  return new_id;
end;
$$;

comment on function public.write_commission_for_auction(uuid) is
  'Writes one simulated commission record for a won auction, or returns the existing row. Not granted to API roles. Settlement calls it in the same transaction. The local seed script may call it for a sample that was already settled.';

revoke all on function public.write_commission_for_auction(uuid)
  from public, anon, authenticated, service_role;

create or replace function public.commission_record_on_auction_settle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status is distinct from 'settled'
     and new.status = 'settled'
     and new.outcome = 'won'
     and new.winner_id is not null
     and new.high_bid_cents is not null then
    perform set_config('prizespark.allow_commission_record', '1', true);
    perform public.write_commission_for_auction(new.id);
    perform set_config('prizespark.allow_commission_record', '0', true);
  end if;
  return null;
end;
$$;

create trigger commission_record_on_auction_settle
  after update on public.auctions
  for each row
  execute function public.commission_record_on_auction_settle();

comment on function public.commission_record_on_auction_settle() is
  'When settlement marks an auction won, writes the one commission record in that same transaction. Reserve-not-met and no-bids write nothing.';

create or replace function public.commission_summary()
returns table (
  gross_cents bigint,
  commission_cents bigint,
  seller_net_cents bigint,
  record_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in to read commission totals'
      using errcode = '42501';
  end if;

  return query
  select
    coalesce(sum(r.gross_amount_cents), 0)::bigint,
    coalesce(sum(r.commission_amount_cents), 0)::bigint,
    coalesce(sum(r.seller_net_cents), 0)::bigint,
    count(r.id)::bigint
  from public.commission_records r
  where public.is_admin() or r.seller_id = auth.uid();
end;
$$;

comment on function public.commission_summary() is
  'Simulated totals. An administrator sees every commission record. A seller sees only their own. Everyone else sees zeros. Not a real payout.';

revoke all on function public.commission_summary() from public;
grant execute on function public.commission_summary() to authenticated;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on table public.platform_commission_settings from public, anon, authenticated, service_role;
revoke all on table public.commission_records from public, anon, authenticated, service_role;

grant select on table public.platform_commission_settings to authenticated, service_role;
grant select on table public.commission_records to authenticated, service_role;

create policy platform_commission_select_authenticated
  on public.platform_commission_settings
  for select
  to authenticated
  using (true);

create policy commission_records_select_own
  on public.commission_records
  for select
  to authenticated
  using (seller_id = auth.uid());

create policy commission_records_select_admin
  on public.commission_records
  for select
  to authenticated
  using (public.is_admin());

-- No insert, update, or delete policies. API roles are not granted those
-- statements. Triggers reject commission-record edits even for the database owner.

grant execute on function public.platform_commission_settings_before_update() to anon, authenticated;
grant execute on function public.platform_commission_settings_after_update() to anon, authenticated;
grant execute on function public.reject_platform_commission_mutation() to anon, authenticated;
grant execute on function public.commission_records_before_insert() to anon, authenticated;
grant execute on function public.reject_commission_record_mutation() to anon, authenticated;
grant execute on function public.commission_record_on_auction_settle() to anon, authenticated;
