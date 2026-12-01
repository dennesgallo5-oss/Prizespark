-- PrizeSpark phase 4: sample auctions with simulated bids.
--
-- Security model, in plain terms:
--   * A verified seller can turn one of their own published listings into one auction.
--   * Buyers see the starting bid, the minimum raise, the end time, whether a
--     reserve exists, and whether that reserve has been met. They never see the
--     reserve amount.
--   * The reserve amount lives in auction_reserves. Only the seller can read that
--     table. It is not granted to visitors, other accounts, administrators, or
--     the service key. The amount is also kept out of the activity log.
--   * Terms, including the reserve, can change only before the first bid and
--     only before the end time. The database rejects later changes, including
--     from the database owner, unless the local seed flag is moving the end
--     time for sample data.
--   * Bids are append-only. They cannot be updated, deleted, or truncated.
--   * place_bid locks the auction row so two bids cannot both take the same slot.
--   * settle_auction runs only after the end time, only once, and does not take
--     a winner from the caller. The highest bid wins only when any reserve is met.
--   * Administrators have no function that edits bids or chooses a winner.
--   * A published listing cannot be taken down while its auction is still open.

-- ---------------------------------------------------------------------------
-- Auctions
-- ---------------------------------------------------------------------------

create table public.auctions (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null unique references public.listings (id) on delete cascade,
  seller_id uuid not null references public.profiles (id) on delete cascade,
  listing_title text not null,
  starting_bid_cents integer not null,
  min_increment_cents integer not null,
  ends_at timestamptz not null,
  has_reserve boolean not null default false,
  reserve_met boolean not null default false,
  status text not null default 'open' check (status in ('open', 'settled')),
  outcome text,
  high_bid_cents integer,
  high_bidder_id uuid,
  bid_count integer not null default 0,
  terms_locked boolean not null default false,
  winning_bid_id uuid,
  winner_id uuid,
  winner_name text,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint auctions_title_length check (
    char_length(listing_title) between 1 and 120
    and listing_title = btrim(listing_title)
  ),
  constraint auctions_starting_bid_check check (starting_bid_cents between 1 and 100000000),
  constraint auctions_increment_check check (min_increment_cents between 1 and 100000000),
  constraint auctions_bid_count_check check (bid_count >= 0),
  constraint auctions_high_bid_check check (
    (
      bid_count = 0
      and high_bid_cents is null
      and high_bidder_id is null
      and terms_locked = false
    )
    or (
      bid_count > 0
      and high_bid_cents between 1 and 100000000
      and high_bidder_id is not null
      and terms_locked = true
      and high_bidder_id is distinct from seller_id
    )
  ),
  constraint auctions_reserve_met_check check (not reserve_met or has_reserve),
  constraint auctions_outcome_value_check check (
    outcome is null or outcome in ('won', 'reserve_not_met', 'no_bids')
  ),
  constraint auctions_winner_name_length check (
    winner_name is null or char_length(winner_name) between 1 and 80
  ),
  constraint auctions_settlement_check check (
    (
      status = 'open'
      and outcome is null
      and settled_at is null
      and winning_bid_id is null
      and winner_id is null
      and winner_name is null
    )
    or (
      status = 'settled'
      and settled_at is not null
      and (
        (
          outcome = 'won'
          and winning_bid_id is not null
          and winner_id is not null
          and winner_name is not null
          and high_bid_cents is not null
          and (reserve_met or not has_reserve)
        )
        or (
          outcome = 'reserve_not_met'
          and winning_bid_id is null
          and winner_id is null
          and winner_name is null
          and has_reserve
          and not reserve_met
        )
        or (
          outcome = 'no_bids'
          and winning_bid_id is null
          and winner_id is null
          and winner_name is null
          and bid_count = 0
          and not reserve_met
        )
      )
    )
  )
);

comment on table public.auctions is
  'One sample auction per listing. Bids are simulated. The reserve amount is not stored here.';

comment on column public.auctions.has_reserve is
  'True when a hidden reserve exists. The amount is in auction_reserves.';

comment on column public.auctions.reserve_met is
  'True when a bid has reached the hidden reserve. Public. Does not reveal the amount.';

comment on column public.auctions.terms_locked is
  'True after the first bid. Starting bid, increment, end time, and reserve cannot change.';

create index auctions_seller_id_idx on public.auctions (seller_id);
create index auctions_ends_at_idx on public.auctions (ends_at);

alter table public.auctions enable row level security;

-- The hidden reserve. No privilege for visitors, administrators, or the service key.
create table public.auction_reserves (
  auction_id uuid primary key references public.auctions (id) on delete cascade,
  seller_id uuid not null references public.profiles (id) on delete cascade,
  reserve_cents integer not null,
  created_at timestamptz not null default now(),
  constraint auction_reserves_amount_check check (reserve_cents between 1 and 100000000)
);

comment on table public.auction_reserves is
  'Hidden reserve amounts. Only the seller who owns the auction can read this table. The activity log does not store the amount.';

alter table public.auction_reserves enable row level security;

create table public.bids (
  id uuid primary key default gen_random_uuid(),
  auction_id uuid not null references public.auctions (id) on delete cascade,
  bidder_id uuid not null,
  bidder_name text not null,
  amount_cents integer not null,
  created_at timestamptz not null default clock_timestamp(),
  constraint bids_amount_check check (amount_cents between 1 and 100000000),
  constraint bids_name_length check (char_length(bidder_name) between 1 and 80),
  constraint bids_amount_unique unique (auction_id, amount_cents)
);

comment on table public.bids is
  'Append-only simulated bids. bidder_name is the display name at bid time. Rows cannot be updated or deleted.';

comment on column public.bids.bidder_id is
  'The bidder. Not a cascading foreign key, so a bid can outlive a deleted account when the triggers allow a cleanup.';

create index bids_auction_amount_idx on public.bids (auction_id, amount_cents desc);
create index bids_bidder_idx on public.bids (bidder_id, created_at desc);

alter table public.bids enable row level security;

alter table public.auctions
  add constraint auctions_winning_bid_fk
  foreign key (winning_bid_id) references public.bids (id);

-- ---------------------------------------------------------------------------
-- Locks and term checks
-- ---------------------------------------------------------------------------

create or replace function public.auction_lock(p_auction_id uuid)
returns void
language plpgsql
as $$
begin
  perform pg_advisory_xact_lock(84264021, hashtext(p_auction_id::text));
end;
$$;

comment on function public.auction_lock(uuid) is
  'Serializes bids and settlement for one auction. Not granted to API roles.';

create or replace function public.auction_terms_ok(
  p_starting integer,
  p_increment integer,
  p_ends_at timestamptz,
  p_reserve integer
)
returns void
language plpgsql
set search_path = public
as $$
begin
  if p_starting is null or p_starting < 1 or p_starting > 100000000 then
    raise exception 'starting bid must be between $0.01 and $1,000,000.00'
      using errcode = '22023';
  end if;

  if p_increment is null or p_increment < 1 or p_increment > 100000000 then
    raise exception 'minimum raise must be between $0.01 and $1,000,000.00'
      using errcode = '22023';
  end if;

  if p_reserve is not null and (p_reserve < 1 or p_reserve > 100000000) then
    raise exception 'reserve must be between $0.01 and $1,000,000.00'
      using errcode = '22023';
  end if;

  if p_reserve is not null and p_reserve < p_starting then
    raise exception 'reserve must be at least the starting bid'
      using errcode = '22023';
  end if;

  if p_ends_at is null or p_ends_at <= now() + interval '1 minute' then
    raise exception 'the end time must be at least one minute away'
      using errcode = '22023';
  end if;

  if p_ends_at >= now() + interval '366 days' then
    raise exception 'the end time is too far away'
      using errcode = '22023';
  end if;
end;
$$;

comment on function public.auction_terms_ok(integer, integer, timestamptz, integer) is
  'Checks starting bid, minimum raise, optional reserve, and end time. Not granted to API roles.';

-- ---------------------------------------------------------------------------
-- Row guards
-- ---------------------------------------------------------------------------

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
begin
  if tg_op = 'INSERT' then
    if current_setting('prizespark.allow_auction_create', true) is distinct from '1' then
      raise exception 'auctions can only be created by create_auction'
        using errcode = '42501';
    end if;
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

create trigger auctions_before_write
  before insert or update on public.auctions
  for each row
  execute function public.auctions_before_write();

create or replace function public.auction_reserve_row_ok()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  reserve_count integer;
begin
  select count(*)
    into reserve_count
  from public.auction_reserves
  where auction_id = new.id;

  if new.has_reserve and reserve_count is distinct from 1 then
    raise exception 'reserve row missing'
      using errcode = '42501';
  end if;

  if not new.has_reserve and reserve_count is distinct from 0 then
    raise exception 'unexpected reserve row'
      using errcode = '42501';
  end if;

  if new.has_reserve then
    select reserve_cents
      into reserve_count
    from public.auction_reserves
    where auction_id = new.id;

    if reserve_count < new.starting_bid_cents then
      raise exception 'reserve must be at least the starting bid'
        using errcode = '22023';
    end if;
  end if;

  return null;
end;
$$;

create constraint trigger auctions_reserve_row_ok
  after insert or update on public.auctions
  deferrable initially deferred
  for each row
  execute function public.auction_reserve_row_ok();

create or replace function public.auction_reserves_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  auction public.auctions%rowtype;
begin
  if current_setting('prizespark.allow_auction_reserve', true) is distinct from '1' then
    raise exception 'reserve can only be changed by the auction functions'
      using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    select *
      into auction
    from public.auctions
    where id = old.auction_id;

    if auction.id is not null and (
      auction.terms_locked
      or auction.bid_count > 0
      or auction.status is distinct from 'open'
      or now() >= auction.ends_at
    ) then
      raise exception 'auction terms are locked'
        using errcode = '42501';
    end if;

    return old;
  end if;

  if tg_op = 'UPDATE' and (
    new.auction_id is distinct from old.auction_id
    or new.seller_id is distinct from old.seller_id
  ) then
    raise exception 'reserve owner cannot be changed'
      using errcode = '42501';
  end if;

  select *
    into auction
  from public.auctions
  where id = new.auction_id;

  if auction.id is null then
    raise exception 'auction not found'
      using errcode = 'P0002';
  end if;

  if new.seller_id is distinct from auction.seller_id then
    raise exception 'reserve owner cannot be changed'
      using errcode = '42501';
  end if;

  if auction.terms_locked
     or auction.bid_count > 0
     or auction.status is distinct from 'open'
     or now() >= auction.ends_at then
    raise exception 'auction terms are locked'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger auction_reserves_before_write
  before insert or update or delete on public.auction_reserves
  for each row
  execute function public.auction_reserves_before_write();

create or replace function public.bids_before_insert()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_setting('prizespark.allow_auction_bid', true) is distinct from '1' then
    raise exception 'bids can only be created by place_bid'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger bids_before_insert
  before insert on public.bids
  for each row
  execute function public.bids_before_insert();

create or replace function public.bids_no_change()
returns trigger
language plpgsql
as $$
begin
  -- The local seed script may stamp a sample bid earlier than the moment it
  -- was inserted, so a finished sample does not show a bid after its end time.
  -- Amount, bidder, and auction cannot change. The website cannot set this flag.
  if tg_op = 'UPDATE'
     and current_setting('prizespark.allow_seed', true) = '1'
     and new.id is not distinct from old.id
     and new.auction_id is not distinct from old.auction_id
     and new.bidder_id is not distinct from old.bidder_id
     and new.bidder_name is not distinct from old.bidder_name
     and new.amount_cents is not distinct from old.amount_cents
     and new.created_at is distinct from old.created_at then
    return new;
  end if;

  raise exception 'bids cannot be changed'
    using errcode = '42501';
end;
$$;

create trigger bids_no_update
  before update on public.bids
  for each row
  execute function public.bids_no_change();

create trigger bids_no_delete
  before delete on public.bids
  for each row
  execute function public.bids_no_change();

create trigger bids_no_truncate
  before truncate on public.bids
  for each statement
  execute function public.bids_no_change();

create or replace function public.listings_block_open_auction_unpublish()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and old.status = 'published'
     and new.status is distinct from 'published'
     and exists (
       select 1
       from public.auctions
       where listing_id = old.id
         and status = 'open'
     ) then
    raise exception 'a listing with an open auction cannot be unpublished'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger listings_block_open_auction_unpublish
  before update on public.listings
  for each row
  execute function public.listings_block_open_auction_unpublish();

-- ---------------------------------------------------------------------------
-- Create, update terms, bid, settle
-- ---------------------------------------------------------------------------

create or replace function public.create_auction(
  p_listing_id uuid,
  p_starting_bid_cents integer,
  p_min_increment_cents integer,
  p_ends_at timestamptz,
  p_reserve_cents integer
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  seeding boolean := current_setting('prizespark.allow_seed', true) = '1';
  listing public.listings%rowtype;
  owner_is_seller boolean;
  new_id uuid;
begin
  if actor is null then
    raise exception 'sign in to start an auction'
      using errcode = '42501';
  end if;

  perform public.auction_lock(p_listing_id);

  select *
    into listing
  from public.listings
  where id = p_listing_id
  for update;

  if not found then
    raise exception 'listing not found'
      using errcode = 'P0002';
  end if;

  if listing.status is distinct from 'published' then
    raise exception 'only a published listing can be auctioned'
      using errcode = '42501';
  end if;

  if actor is distinct from listing.seller_id then
    raise exception 'you can only auction your own published listing'
      using errcode = '42501';
  end if;

  select role = 'seller'
    into owner_is_seller
  from public.profiles
  where id = listing.seller_id;

  if not coalesce(owner_is_seller, false) then
    raise exception 'only a verified seller can start an auction'
      using errcode = '42501';
  end if;

  if exists (select 1 from public.auctions where listing_id = listing.id) then
    raise exception 'this listing already has an auction'
      using errcode = '42501';
  end if;

  perform public.auction_terms_ok(
    p_starting_bid_cents,
    p_min_increment_cents,
    p_ends_at,
    p_reserve_cents
  );

  perform set_config('prizespark.allow_auction_create', '1', true);

  insert into public.auctions (
    listing_id,
    seller_id,
    listing_title,
    starting_bid_cents,
    min_increment_cents,
    ends_at,
    has_reserve
  )
  values (
    listing.id,
    listing.seller_id,
    listing.title,
    p_starting_bid_cents,
    p_min_increment_cents,
    p_ends_at,
    p_reserve_cents is not null
  )
  returning id into new_id;

  perform set_config('prizespark.allow_auction_create', '0', true);

  if p_reserve_cents is not null then
    perform set_config('prizespark.allow_auction_reserve', '1', true);
    insert into public.auction_reserves (auction_id, seller_id, reserve_cents)
    values (new_id, listing.seller_id, p_reserve_cents);
    perform set_config('prizespark.allow_auction_reserve', '0', true);
  end if;

  perform public.write_audit_event(
    actor,
    'auction.create',
    'auction',
    new_id::text,
    null,
    jsonb_strip_nulls(jsonb_build_object(
      'listing_id', listing.id,
      'seller_id', listing.seller_id,
      'listing_title', listing.title,
      'starting_bid_cents', p_starting_bid_cents,
      'min_increment_cents', p_min_increment_cents,
      'ends_at', p_ends_at,
      'has_reserve', p_reserve_cents is not null,
      'via', case when seeding then 'local-seed' else null end
    ))
  );

  return new_id;
end;
$$;

comment on function public.create_auction(uuid, integer, integer, timestamptz, integer) is
  'Starts one auction on the caller''s published listing. Stores a reserve without putting the amount in the activity log.';

create or replace function public.update_auction_terms(
  p_auction_id uuid,
  p_starting_bid_cents integer,
  p_min_increment_cents integer,
  p_ends_at timestamptz,
  p_reserve_cents integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  auction public.auctions%rowtype;
begin
  if actor is null then
    raise exception 'sign in to change auction terms'
      using errcode = '42501';
  end if;

  perform public.auction_lock(p_auction_id);

  select *
    into auction
  from public.auctions
  where id = p_auction_id
  for update;

  if not found then
    raise exception 'auction not found'
      using errcode = 'P0002';
  end if;

  if actor is distinct from auction.seller_id then
    raise exception 'you can only change your own auction'
      using errcode = '42501';
  end if;

  if auction.terms_locked or auction.bid_count > 0 or auction.status is distinct from 'open' or now() >= auction.ends_at then
    raise exception 'auction terms are locked'
      using errcode = '42501';
  end if;

  perform public.auction_terms_ok(
    p_starting_bid_cents,
    p_min_increment_cents,
    p_ends_at,
    p_reserve_cents
  );

  perform set_config('prizespark.allow_auction_reserve', '1', true);

  if p_reserve_cents is null then
    delete from public.auction_reserves where auction_id = auction.id;
  else
    insert into public.auction_reserves (auction_id, seller_id, reserve_cents)
    values (auction.id, auction.seller_id, p_reserve_cents)
    on conflict (auction_id) do update
      set reserve_cents = excluded.reserve_cents;
  end if;

  perform set_config('prizespark.allow_auction_reserve', '0', true);
  perform set_config('prizespark.allow_auction_terms', '1', true);

  update public.auctions
  set starting_bid_cents = p_starting_bid_cents,
      min_increment_cents = p_min_increment_cents,
      ends_at = p_ends_at,
      has_reserve = p_reserve_cents is not null
  where id = auction.id;

  perform set_config('prizespark.allow_auction_terms', '0', true);
end;
$$;

comment on function public.update_auction_terms(uuid, integer, integer, timestamptz, integer) is
  'Seller-only term change before the first bid and before the end time. Rejected after that.';

create or replace function public.place_bid(
  p_auction_id uuid,
  p_amount_cents integer
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  seeding boolean := current_setting('prizespark.allow_seed', true) = '1';
  auction public.auctions%rowtype;
  bidder_name text;
  reserve_cents integer;
  minimum integer;
  next_reserve_met boolean;
  new_id uuid;
  previous_high integer;
begin
  if actor is null then
    raise exception 'sign in to bid'
      using errcode = '42501';
  end if;

  perform public.auction_lock(p_auction_id);

  select *
    into auction
  from public.auctions
  where id = p_auction_id
  for update;

  if not found then
    raise exception 'auction not found'
      using errcode = 'P0002';
  end if;

  if auction.status is distinct from 'open' then
    raise exception 'this auction is already settled'
      using errcode = '42501';
  end if;

  if actor = auction.seller_id then
    raise exception 'sellers cannot bid on their own auction'
      using errcode = '42501';
  end if;

  if now() >= auction.ends_at then
    raise exception 'bidding has ended'
      using errcode = '42501';
  end if;

  if auction.bid_count = 0 then
    minimum := auction.starting_bid_cents;
  else
    minimum := auction.high_bid_cents + auction.min_increment_cents;
  end if;

  if minimum > 100000000 or p_amount_cents is null or p_amount_cents < minimum or p_amount_cents > 100000000 then
    raise exception 'bid is below the minimum'
      using errcode = '22023';
  end if;

  select left(display_name, 80)
    into bidder_name
  from public.profiles
  where id = actor;

  if bidder_name is null or char_length(btrim(bidder_name)) = 0 then
    bidder_name := 'Bidder';
  end if;

  select r.reserve_cents
    into reserve_cents
  from public.auction_reserves r
  where r.auction_id = auction.id;

  next_reserve_met := auction.reserve_met
    or (reserve_cents is not null and p_amount_cents >= reserve_cents);

  previous_high := auction.high_bid_cents;

  perform set_config('prizespark.allow_auction_bid', '1', true);

  insert into public.bids (auction_id, bidder_id, bidder_name, amount_cents)
  values (auction.id, actor, bidder_name, p_amount_cents)
  returning id into new_id;

  update public.auctions
  set high_bid_cents = p_amount_cents,
      high_bidder_id = actor,
      bid_count = auction.bid_count + 1,
      terms_locked = true,
      reserve_met = next_reserve_met
  where id = auction.id;

  perform set_config('prizespark.allow_auction_bid', '0', true);

  perform public.write_audit_event(
    actor,
    'auction.bid',
    'auction',
    auction.id::text,
    case
      when previous_high is null then null
      else jsonb_build_object('high_bid_cents', previous_high)
    end,
    jsonb_strip_nulls(jsonb_build_object(
      'bid_id', new_id,
      'bidder_id', actor,
      'bidder_name', bidder_name,
      'amount_cents', p_amount_cents,
      'bid_count', auction.bid_count + 1,
      'via', case when seeding then 'local-seed' else null end
    ))
  );

  return new_id;
end;
$$;

comment on function public.place_bid(uuid, integer) is
  'Places a simulated bid. Locks the auction, rejects the seller, rejects low bids and late bids, and writes the activity log. The bid cannot be taken back.';

create or replace function public.settle_auction(p_auction_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  seeding boolean := current_setting('prizespark.allow_seed', true) = '1';
  auction public.auctions%rowtype;
  win public.bids%rowtype;
  reserve_cents integer;
  outcome_name text;
  next_reserve_met boolean;
begin
  perform public.auction_lock(p_auction_id);

  select *
    into auction
  from public.auctions
  where id = p_auction_id
  for update;

  if not found then
    raise exception 'auction not found'
      using errcode = 'P0002';
  end if;

  if actor is null then
    if seeding then
      actor := auction.seller_id;
    else
      raise exception 'sign in to settle the auction'
        using errcode = '42501';
    end if;
  end if;

  if auction.status is distinct from 'open' then
    raise exception 'settlement has already run'
      using errcode = '42501';
  end if;

  if now() < auction.ends_at then
    raise exception 'settlement can run only after the end time'
      using errcode = '42501';
  end if;

  select *
    into win
  from public.bids
  where auction_id = auction.id
  order by amount_cents desc, created_at asc, id asc
  limit 1;

  if win.id is null then
    if auction.bid_count <> 0 or auction.high_bid_cents is not null then
      raise exception 'auction high bid does not match the bid list'
        using errcode = '42501';
    end if;
  elsif auction.high_bid_cents is distinct from win.amount_cents
        or auction.high_bidder_id is distinct from win.bidder_id
        or auction.bid_count < 1 then
    raise exception 'auction high bid does not match the bid list'
      using errcode = '42501';
  end if;

  select r.reserve_cents
    into reserve_cents
  from public.auction_reserves r
  where r.auction_id = auction.id;

  if auction.has_reserve is distinct from (reserve_cents is not null) then
    raise exception 'auction reserve flag does not match the reserve row'
      using errcode = '42501';
  end if;

  if win.id is null and reserve_cents is null then
    outcome_name := 'no_bids';
    next_reserve_met := false;
  elsif win.id is null or (reserve_cents is not null and win.amount_cents < reserve_cents) then
    outcome_name := 'reserve_not_met';
    next_reserve_met := false;
  else
    outcome_name := 'won';
    next_reserve_met := reserve_cents is not null;
  end if;

  perform set_config('prizespark.allow_auction_settle', '1', true);

  update public.auctions
  set status = 'settled',
      outcome = outcome_name,
      settled_at = now(),
      reserve_met = next_reserve_met,
      winning_bid_id = case when outcome_name = 'won' then win.id else null end,
      winner_id = case when outcome_name = 'won' then win.bidder_id else null end,
      winner_name = case when outcome_name = 'won' then win.bidder_name else null end
  where id = auction.id;

  perform set_config('prizespark.allow_auction_settle', '0', true);

  perform public.write_audit_event(
    actor,
    'auction.settle',
    'auction',
    auction.id::text,
    jsonb_build_object('status', 'open', 'bid_count', auction.bid_count),
    jsonb_strip_nulls(jsonb_build_object(
      'status', 'settled',
      'outcome', outcome_name,
      'bid_count', auction.bid_count,
      'has_reserve', auction.has_reserve,
      'reserve_met', next_reserve_met,
      'winning_bid_id', case when outcome_name = 'won' then win.id else null end,
      'winner_id', case when outcome_name = 'won' then win.bidder_id else null end,
      'winning_amount_cents', case when outcome_name = 'won' then win.amount_cents else null end,
      'via', case when seeding then 'local-seed' else null end
    ))
  );
end;
$$;

comment on function public.settle_auction(uuid) is
  'Settles an auction once, after the end time. The caller cannot choose the winner. Highest bid wins only if any reserve is met. Writes the activity log without the reserve amount.';

create or replace function public.auction_seller_names(p_ids uuid[])
returns table (
  auction_id uuid,
  display_name text,
  verified boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select a.id, p.display_name, (p.role = 'seller')
  from public.auctions a
  join public.profiles p on p.id = a.seller_id
  where a.id = any(p_ids);
$$;

comment on function public.auction_seller_names(uuid[]) is
  'Display name and whether the seller is currently verified. Does not return the email or the reserve.';

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on table public.auctions from public, anon, authenticated, service_role;
revoke all on table public.auction_reserves from public, anon, authenticated, service_role;
revoke all on table public.bids from public, anon, authenticated, service_role;

grant select on table public.auctions to anon, authenticated, service_role;
grant select on table public.bids to anon, authenticated, service_role;
grant select on table public.auction_reserves to authenticated;

revoke all on function public.auction_lock(uuid) from public, anon, authenticated, service_role;
revoke all on function public.auction_terms_ok(integer, integer, timestamptz, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.auctions_before_write() from public, anon, authenticated, service_role;
revoke all on function public.auction_reserve_row_ok() from public, anon, authenticated, service_role;
revoke all on function public.auction_reserves_before_write() from public, anon, authenticated, service_role;
revoke all on function public.bids_before_insert() from public, anon, authenticated, service_role;
revoke all on function public.bids_no_change() from public, anon, authenticated, service_role;
revoke all on function public.listings_block_open_auction_unpublish() from public, anon, authenticated, service_role;

revoke all on function public.create_auction(uuid, integer, integer, timestamptz, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.update_auction_terms(uuid, integer, integer, timestamptz, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.place_bid(uuid, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.settle_auction(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.auction_seller_names(uuid[])
  from public, anon, authenticated, service_role;

grant execute on function public.create_auction(uuid, integer, integer, timestamptz, integer) to authenticated;
grant execute on function public.update_auction_terms(uuid, integer, integer, timestamptz, integer) to authenticated;
grant execute on function public.place_bid(uuid, integer) to authenticated;
grant execute on function public.settle_auction(uuid) to authenticated;
grant execute on function public.auction_seller_names(uuid[]) to anon, authenticated;

grant execute on function public.auctions_before_write() to anon, authenticated;
grant execute on function public.auction_reserve_row_ok() to anon, authenticated;
grant execute on function public.auction_reserves_before_write() to anon, authenticated;
grant execute on function public.bids_before_insert() to anon, authenticated;
grant execute on function public.bids_no_change() to anon, authenticated;
grant execute on function public.listings_block_open_auction_unpublish() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

create policy auctions_select_public
  on public.auctions
  for select
  to anon, authenticated
  using (true);

create policy bids_select_public
  on public.bids
  for select
  to anon, authenticated
  using (true);

create policy auction_reserves_select_own
  on public.auction_reserves
  for select
  to authenticated
  using (seller_id = auth.uid());

-- No insert, update, or delete policies. API roles cannot write these tables
-- directly. create_auction, update_auction_terms, place_bid, and settle_auction
-- are the only supported writes.
