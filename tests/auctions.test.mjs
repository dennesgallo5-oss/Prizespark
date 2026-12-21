import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import {
  bootstrapRole,
  connectDatabase,
  createConfirmedUser,
  loadEnv,
  publicClient,
  serviceClient,
  signIn,
} from "./helpers.mjs";

loadEnv();

const password = "Test-only-pass-1";
const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const emails = {
  buyer: `auction-buyer-${stamp}@example.test`,
  seller: `auction-seller-${stamp}@example.test`,
  other: `auction-other-${stamp}@example.test`,
  admin: `auction-admin-${stamp}@example.test`,
  bidder: `auction-bidder-${stamp}@example.test`,
};

const ids = {};
let db;
let adminApi;
let buyer;
let seller;
let other;
let admin;
let bidder;

describe("auctions", { concurrency: false }, () => {
  before(async () => {
    adminApi = serviceClient();
    db = await connectDatabase();

    for (const key of Object.keys(emails)) {
      const user = await createConfirmedUser(adminApi, {
        email: emails[key],
        password,
        displayName: `Fake ${key}`,
      });
      ids[key] = user.id;
    }

    await bootstrapRole(db, ids.admin, "admin");
    await bootstrapRole(db, ids.seller, "seller");
    await bootstrapRole(db, ids.other, "seller");

    buyer = await signIn(emails.buyer, password);
    seller = await signIn(emails.seller, password);
    other = await signIn(emails.other, password);
    admin = await signIn(emails.admin, password);
    bidder = await signIn(emails.bidder, password);
  });

  after(async () => {
    const userIds = Object.values(ids);
    try {
      await db.query("begin");
      try {
        await db.query("alter table public.commission_records disable trigger user");
        await db.query(
          `delete from public.commission_records
           where seller_id = any($1::uuid[])
              or buyer_id = any($1::uuid[])
              or auction_id in (select id from public.auctions where seller_id = any($1::uuid[]))`,
          [userIds],
        );
        await db.query("alter table public.commission_records enable trigger user");
        await db.query("alter table public.bids disable trigger user");
        await db.query("alter table public.auction_reserves disable trigger user");
        await db.query("alter table public.auctions disable trigger user");
        await db.query(
          `update public.auctions
           set status = 'open',
             outcome = null,
             settled_at = null,
             winning_bid_id = null,
             winner_id = null,
             winner_name = null
           where seller_id = any($1::uuid[])`,
          [userIds],
        );
        await db.query(
          `delete from public.bids
           where bidder_id = any($1::uuid[])
              or auction_id in (select id from public.auctions where seller_id = any($1::uuid[]))`,
          [userIds],
        );
        await db.query("delete from public.auction_reserves where seller_id = any($1::uuid[])", [userIds]);
        await db.query("delete from public.auctions where seller_id = any($1::uuid[])", [userIds]);
        await db.query("alter table public.bids enable trigger user");
        await db.query("alter table public.auction_reserves enable trigger user");
        await db.query("alter table public.auctions enable trigger user");
        await db.query("commit");
      } catch (error) {
        await db.query("rollback");
        throw error;
      }

      for (const id of userIds) {
        await adminApi.auth.admin.deleteUser(id);
      }
    } finally {
      await db.end();
    }
  });

  test("a buyer cannot start an auction, and a seller cannot auction a draft or someone else's listing", async () => {
    const own = await publishListing(seller, ids.seller, "Seller auction item");
    const foreign = await publishListing(other, ids.other, "Other seller item");
    const draft = await seller.from("listings").insert(listingBody(ids.seller, "draft", "Draft auction item")).select("id").single();
    assert.equal(draft.error, null);

    const buyerAttempt = await buyer.rpc("create_auction", auctionArgs(own));
    assert.ok(buyerAttempt.error);
    assert.match(buyerAttempt.error.message, /verified seller|own published listing/i);

    const foreignAttempt = await seller.rpc("create_auction", auctionArgs(foreign));
    assert.ok(foreignAttempt.error);
    assert.match(foreignAttempt.error.message, /own published listing/i);

    const draftAttempt = await seller.rpc("create_auction", auctionArgs(draft.data.id));
    assert.ok(draftAttempt.error);
    assert.match(draftAttempt.error.message, /published listing/i);

    await bootstrapRole(db, ids.seller, "buyer");
    const demoted = await seller.rpc("create_auction", auctionArgs(own));
    assert.ok(demoted.error);
    assert.match(demoted.error.message, /verified seller/i);
    await bootstrapRole(db, ids.seller, "seller");

    const direct = await seller.from("auctions").insert({
      listing_id: own,
      seller_id: ids.seller,
      listing_title: "Direct insert",
      starting_bid_cents: 1000,
      min_increment_cents: 100,
      ends_at: futureIso(),
    });
    assert.ok(direct.error);
  });

  test("low bids are rejected and a later bid must clear the high bid plus the increment", async () => {
    const listingId = await publishListing(seller, ids.seller, "Low bid item");
    const auctionId = await createAuction(seller, listingId, { starting: 1000, increment: 100 });

    const tooLow = await buyer.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 999 });
    assert.ok(tooLow.error);
    assert.match(tooLow.error.message, /below the minimum/i);

    const first = await buyer.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 1000 });
    assert.equal(first.error, null);

    const short = await bidder.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 1099 });
    assert.ok(short.error);
    assert.match(short.error.message, /below the minimum/i);

    const raised = await bidder.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 1100 });
    assert.equal(raised.error, null);

    const row = await db.query(
      "select high_bid_cents, high_bidder_id, bid_count, terms_locked from public.auctions where id = $1",
      [auctionId],
    );
    assert.equal(row.rows[0].high_bid_cents, 1100);
    assert.equal(row.rows[0].high_bidder_id, ids.bidder);
    assert.equal(row.rows[0].bid_count, 2);
    assert.equal(row.rows[0].terms_locked, true);

    const retract = await buyer.from("bids").delete().eq("auction_id", auctionId);
    assert.ok(retract.error);
  });

  test("the seller cannot bid on their own auction", async () => {
    const listingId = await publishListing(seller, ids.seller, "Own bid item");
    const auctionId = await createAuction(seller, listingId);

    const ownBid = await seller.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 1000 });
    assert.ok(ownBid.error);
    assert.match(ownBid.error.message, /own auction/i);

    const count = await db.query("select count(*)::int as count from public.bids where auction_id = $1", [auctionId]);
    assert.equal(count.rows[0].count, 0);
  });

  test("bids after the end time are rejected", async () => {
    const listingId = await publishListing(seller, ids.seller, "Late bid item");
    const auctionId = await createAuction(seller, listingId);
    await endAuction(db, auctionId);

    const late = await buyer.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 1000 });
    assert.ok(late.error);
    assert.match(late.error.message, /bidding has ended/i);

    const listingWithBids = await publishListing(seller, ids.seller, "Late bid after a bid");
    const liveId = await createAuction(seller, listingWithBids);
    const placed = await buyer.rpc("place_bid", { p_auction_id: liveId, p_amount_cents: 1000 });
    assert.equal(placed.error, null);
    await endAuction(db, liveId);
    const later = await bidder.rpc("place_bid", { p_auction_id: liveId, p_amount_cents: 1200 });
    assert.ok(later.error);
    assert.match(later.error.message, /bidding has ended/i);
  });

  test("terms, including the reserve, cannot change after the first bid", async () => {
    const listingId = await publishListing(seller, ids.seller, "Locked terms item");
    const auctionId = await createAuction(seller, listingId, { reserve: 424242 });

    const revised = await seller.rpc("update_auction_terms", {
      p_auction_id: auctionId,
      p_starting_bid_cents: 1500,
      p_min_increment_cents: 250,
      p_ends_at: futureIso(2 * 60 * 60 * 1000),
      p_reserve_cents: 500000,
    });
    assert.equal(revised.error, null);

    const before = await seller.from("auction_reserves").select("reserve_cents").eq("auction_id", auctionId).single();
    assert.equal(before.error, null);
    assert.equal(before.data.reserve_cents, 500000);

    const bid = await buyer.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 1500 });
    assert.equal(bid.error, null);

    const locked = await seller.rpc("update_auction_terms", {
      p_auction_id: auctionId,
      p_starting_bid_cents: 2000,
      p_min_increment_cents: 300,
      p_ends_at: futureIso(),
      p_reserve_cents: 900000,
    });
    assert.ok(locked.error);
    assert.match(locked.error.message, /locked/i);

    const columnAttempts = [
      ["starting_bid_cents", 2000],
      ["min_increment_cents", 300],
      ["ends_at", futureIso()],
      ["has_reserve", false],
    ];
    for (const [column, value] of columnAttempts) {
      const attempt = await seller.from("auctions").update({ [column]: value }).eq("id", auctionId);
      assert.ok(attempt.error, column);
    }

    const reserveUpdate = await seller
      .from("auction_reserves")
      .update({ reserve_cents: 900000 })
      .eq("auction_id", auctionId);
    assert.ok(reserveUpdate.error);

    await assert.rejects(
      db.query("update public.auctions set starting_bid_cents = 2000 where id = $1", [auctionId]),
      /auction rows can only be changed|locked/i,
    );
    await assert.rejects(
      db.query("update public.auction_reserves set reserve_cents = 900000 where auction_id = $1", [auctionId]),
      /reserve can only be changed|locked/i,
    );

    await db.query("begin");
    try {
      await db.query("select set_config('prizespark.allow_seed', '1', true)");
      await assert.rejects(
        db.query("update public.auctions set starting_bid_cents = 2000 where id = $1", [auctionId]),
        /seed may only move the auction end time/i,
      );
      await db.query("rollback");
    } catch (error) {
      await db.query("rollback");
      throw error;
    }

    const stored = await db.query(
      "select starting_bid_cents, min_increment_cents from public.auctions where id = $1",
      [auctionId],
    );
    assert.equal(stored.rows[0].starting_bid_cents, 1500);
    assert.equal(stored.rows[0].min_increment_cents, 250);
    const reserve = await db.query("select reserve_cents from public.auction_reserves where auction_id = $1", [
      auctionId,
    ]);
    assert.equal(reserve.rows[0].reserve_cents, 500000);
  });

  test("the reserve amount is not readable by non-owner clients", async () => {
    const listingId = await publishListing(seller, ids.seller, "Hidden reserve item");
    const auctionId = await createAuction(seller, listingId, { reserve: 424242 });
    const secret = "424242";

    const anon = publicClient();
    const anonAuction = await anon.from("auctions").select("*").eq("id", auctionId).single();
    assert.equal(anonAuction.error, null);
    assert.equal(Object.hasOwn(anonAuction.data, "reserve_cents"), false);
    assert.equal(JSON.stringify(anonAuction.data).includes(secret), false);
    assert.equal(anonAuction.data.has_reserve, true);
    assert.equal(anonAuction.data.reserve_met, false);

    const anonReserve = await anon.from("auction_reserves").select("*");
    assert.ok(anonReserve.error);

    for (const client of [buyer, other, admin]) {
      const hidden = await client.from("auction_reserves").select("reserve_cents").eq("auction_id", auctionId);
      assert.equal(hidden.error, null);
      assert.equal(hidden.data.length, 0);
      const embedded = await client.from("auctions").select("id, auction_reserves(reserve_cents)").eq("id", auctionId);
      assert.equal(JSON.stringify(embedded.data ?? embedded.error).includes(secret), false);
    }

    const service = serviceClient();
    const serviceReserve = await service.from("auction_reserves").select("*").eq("auction_id", auctionId);
    assert.ok(serviceReserve.error);
    assert.equal(JSON.stringify(serviceReserve).includes(secret), false);

    const owner = await seller.from("auction_reserves").select("reserve_cents").eq("auction_id", auctionId).single();
    assert.equal(owner.error, null);
    assert.equal(owner.data.reserve_cents, 424242);

    const audit = await db.query(
      `select coalesce(before_state::text, '') || coalesce(after_state::text, '') as payload
       from public.audit_events
       where entity_id = $1`,
      [auctionId],
    );
    for (const row of audit.rows) {
      assert.equal(row.payload.includes(secret), false);
    }
  });

  test("concurrent bids cannot both take the same slot", async () => {
    const listingId = await publishListing(seller, ids.seller, "Concurrent bid item");
    const auctionId = await createAuction(seller, listingId, { starting: 5000, increment: 1000, reserve: null });
    const opening = await buyer.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 5000 });
    assert.equal(opening.error, null);

    const first = await connectDatabase();
    const second = await connectDatabase();
    try {
      await first.query("begin");
      await second.query("begin");
      await setJwt(first, ids.buyer);
      await setJwt(second, ids.bidder);
      const firstBid = first.query("select public.place_bid($1, $2)", [auctionId, 6000]);
      await waitForAuctionLock(db, auctionId);
      const secondBid = second.query("select public.place_bid($1, $2)", [auctionId, 6000]);
      await firstBid;
      await first.query("commit");

      await assert.rejects(secondBid, /below the minimum|bids cannot be changed|duplicate/i);
      await second.query("rollback");
    } finally {
      await first.end();
      await second.end();
    }

    const row = await db.query(
      "select high_bid_cents, bid_count from public.auctions where id = $1",
      [auctionId],
    );
    assert.equal(row.rows[0].high_bid_cents, 6000);
    assert.equal(row.rows[0].bid_count, 2);
    const amounts = await db.query(
      "select count(*)::int as count from public.bids where auction_id = $1 and amount_cents = 6000",
      [auctionId],
    );
    assert.equal(amounts.rows[0].count, 1);
  });

  test("settlement runs only after the end, only once, and the caller cannot pick the winner", async () => {
    const listingId = await publishListing(seller, ids.seller, "Settlement item");
    const auctionId = await createAuction(seller, listingId, { reserve: null });
    const bid = await buyer.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 1000 });
    assert.equal(bid.error, null);
    const higher = await bidder.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 1500 });
    assert.equal(higher.error, null);

    const early = await admin.rpc("settle_auction", { p_auction_id: auctionId });
    assert.ok(early.error);
    assert.match(early.error.message, /only after the end/i);

    const unchanged = await db.query("select status, winner_id from public.auctions where id = $1", [auctionId]);
    assert.equal(unchanged.rows[0].status, "open");
    assert.equal(unchanged.rows[0].winner_id, null);

    await endAuction(db, auctionId);
    const settled = await buyer.rpc("settle_auction", { p_auction_id: auctionId });
    assert.equal(settled.error, null);

    const again = await seller.rpc("settle_auction", { p_auction_id: auctionId });
    assert.ok(again.error);
    assert.match(again.error.message, /already/i);

    const row = await db.query(
      "select status, outcome, winner_id, winning_bid_id, winner_name from public.auctions where id = $1",
      [auctionId],
    );
    assert.equal(row.rows[0].status, "settled");
    assert.equal(row.rows[0].outcome, "won");
    assert.equal(row.rows[0].winner_id, ids.bidder);
    assert.equal(row.rows[0].winner_name, "Fake bidder");

    await assert.rejects(
      db.query(
        "update public.auctions set winner_id = $2, winner_name = 'Not the bidder' where id = $1",
        [auctionId, ids.buyer],
      ),
      /auction rows can only be changed|cannot choose a different winner/i,
    );

    await db.query("begin");
    try {
      await db.query("select set_config('prizespark.allow_auction_settle', '1', true)");
      await assert.rejects(
        db.query(
          "update public.auctions set winner_id = $2, winner_name = 'Not the bidder' where id = $1",
          [auctionId, ids.buyer],
        ),
        /cannot choose a different winner|already run/i,
      );
      await db.query("rollback");
    } catch (error) {
      await db.query("rollback");
      throw error;
    }
  });

  test("reserve not met ends with no winner", async () => {
    const listingId = await publishListing(seller, ids.seller, "Reserve miss item");
    const auctionId = await createAuction(seller, listingId, { starting: 1000, increment: 100, reserve: 5000 });
    assert.equal((await buyer.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 1000 })).error, null);
    assert.equal((await bidder.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 1200 })).error, null);
    await endAuction(db, auctionId);

    const settled = await admin.rpc("settle_auction", { p_auction_id: auctionId });
    assert.equal(settled.error, null);

    const row = await db.query(
      "select outcome, winner_id, winning_bid_id, reserve_met, high_bid_cents from public.auctions where id = $1",
      [auctionId],
    );
    assert.equal(row.rows[0].outcome, "reserve_not_met");
    assert.equal(row.rows[0].winner_id, null);
    assert.equal(row.rows[0].winning_bid_id, null);
    assert.equal(row.rows[0].reserve_met, false);
    assert.equal(row.rows[0].high_bid_cents, 1200);

    const quietListing = await publishListing(seller, ids.seller, "Reserve with no bids");
    const quietId = await createAuction(seller, quietListing, { reserve: 2500 });
    await endAuction(db, quietId);
    const quiet = await seller.rpc("settle_auction", { p_auction_id: quietId });
    assert.equal(quiet.error, null);
    const quietRow = await db.query("select outcome, winner_id from public.auctions where id = $1", [quietId]);
    assert.equal(quietRow.rows[0].outcome, "reserve_not_met");
    assert.equal(quietRow.rows[0].winner_id, null);
  });

  test("the highest bid wins when the reserve is met", async () => {
    const listingId = await publishListing(seller, ids.seller, "Reserve met item");
    const auctionId = await createAuction(seller, listingId, { starting: 1000, increment: 100, reserve: 1500 });
    assert.equal((await buyer.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 1000 })).error, null);
    assert.equal((await bidder.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 1600 })).error, null);

    const visible = await buyer.from("auctions").select("has_reserve, reserve_met").eq("id", auctionId).single();
    assert.equal(visible.data.has_reserve, true);
    assert.equal(visible.data.reserve_met, true);
    assert.equal(JSON.stringify(visible.data).includes("1500"), false);

    await endAuction(db, auctionId);
    const settled = await other.rpc("settle_auction", { p_auction_id: auctionId });
    assert.equal(settled.error, null);

    const row = await db.query("select outcome, winner_id, winner_name from public.auctions where id = $1", [auctionId]);
    assert.equal(row.rows[0].outcome, "won");
    assert.equal(row.rows[0].winner_id, ids.bidder);
    assert.equal(row.rows[0].winner_name, "Fake bidder");
  });

  test("an auction with no bids and no reserve settles with no winner", async () => {
    const listingId = await publishListing(seller, ids.seller, "No bid item");
    const auctionId = await createAuction(seller, listingId, { reserve: null });
    await endAuction(db, auctionId);
    const settled = await buyer.rpc("settle_auction", { p_auction_id: auctionId });
    assert.equal(settled.error, null);
    const row = await db.query("select outcome, winner_id, bid_count from public.auctions where id = $1", [auctionId]);
    assert.equal(row.rows[0].outcome, "no_bids");
    assert.equal(row.rows[0].winner_id, null);
    assert.equal(row.rows[0].bid_count, 0);
  });

  test("administrators and the database owner cannot change bids or winners", async () => {
    const listingId = await publishListing(seller, ids.seller, "Protected bid item");
    const auctionId = await createAuction(seller, listingId, { reserve: null });
    const placed = await buyer.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: 1000 });
    assert.equal(placed.error, null);
    const bidId = placed.data;

    const adminUpdate = await admin.from("bids").update({ amount_cents: 999999 }).eq("id", bidId);
    assert.ok(adminUpdate.error);
    const adminDelete = await admin.from("bids").delete().eq("id", bidId);
    assert.ok(adminDelete.error);
    const adminInsert = await admin.from("bids").insert({
      auction_id: auctionId,
      bidder_id: ids.admin,
      bidder_name: "Casey",
      amount_cents: 5000,
    });
    assert.ok(adminInsert.error);
    const adminWinner = await admin
      .from("auctions")
      .update({ outcome: "won", winner_id: ids.admin, winner_name: "Casey", status: "settled" })
      .eq("id", auctionId);
    assert.ok(adminWinner.error);

    await assert.rejects(db.query("update public.bids set amount_cents = 50 where id = $1", [bidId]), /cannot be changed/i);

    await db.query("begin");
    try {
      await db.query("select set_config('prizespark.allow_seed', '1', true)");
      await assert.rejects(
        db.query("update public.bids set amount_cents = 50 where id = $1", [bidId]),
        /cannot be changed/i,
      );
      await db.query("rollback");
    } catch (error) {
      await db.query("rollback");
      throw error;
    }
    await assert.rejects(db.query("delete from public.bids where id = $1", [bidId]), /cannot be changed/i);
    await assert.rejects(
      db.query("truncate public.bids"),
      /cannot be changed|foreign key/i,
    );

    const still = await db.query("select amount_cents from public.bids where id = $1", [bidId]);
    assert.equal(still.rows[0].amount_cents, 1000);
    const auction = await db.query("select status, winner_id from public.auctions where id = $1", [auctionId]);
    assert.equal(auction.rows[0].status, "open");
    assert.equal(auction.rows[0].winner_id, null);
  });

  test("a listing with an open auction cannot be unpublished", async () => {
    const listingId = await publishListing(seller, ids.seller, "Stay published item");
    const auctionId = await createAuction(seller, listingId);
    const blocked = await seller.from("listings").update({ status: "draft" }).eq("id", listingId);
    assert.ok(blocked.error);
    assert.match(blocked.error.message, /open auction/i);

    await endAuction(db, auctionId);
    const settled = await seller.rpc("settle_auction", { p_auction_id: auctionId });
    assert.equal(settled.error, null);
    const unpublished = await seller.from("listings").update({ status: "draft" }).eq("id", listingId).select("status").single();
    assert.equal(unpublished.error, null);
    assert.equal(unpublished.data.status, "draft");
  });

  test("every bid and settlement is in the activity log, and the hash chain stays intact", async () => {
    const bids = await db.query(
      "select count(*)::int as count from public.audit_events where action = 'auction.bid' and entity_id in (select id::text from public.auctions where seller_id = $1)",
      [ids.seller],
    );
    const settlements = await db.query(
      "select count(*)::int as count from public.audit_events where action = 'auction.settle' and entity_id in (select id::text from public.auctions where seller_id = $1)",
      [ids.seller],
    );
    assert.ok(bids.rows[0].count >= 1);
    assert.ok(settlements.rows[0].count >= 1);

    const chain = await admin.rpc("verify_audit_chain");
    assert.equal(chain.error, null);
    assert.equal(chain.data[0].is_valid, true);
    assert.ok(Number(chain.data[0].checked_count) > 0);
  });
});

function listingBody(sellerId, status, title) {
  return {
    seller_id: sellerId,
    title,
    description: "A fake item used only by the automated auction check. It is not for sale.",
    category: "other",
    condition: "good",
    status,
  };
}

async function publishListing(client, sellerId, title) {
  const inserted = await client.from("listings").insert(listingBody(sellerId, "published", title)).select("id").single();
  assert.equal(inserted.error, null, inserted.error?.message);
  return inserted.data.id;
}

function futureIso(offsetMs = 60 * 60 * 1000) {
  return new Date(Date.now() + offsetMs).toISOString();
}

function auctionArgs(listingId, { starting = 1000, increment = 100, reserve = null, endsInMs = 60 * 60 * 1000 } = {}) {
  return {
    p_listing_id: listingId,
    p_starting_bid_cents: starting,
    p_min_increment_cents: increment,
    p_ends_at: futureIso(endsInMs),
    p_reserve_cents: reserve,
  };
}

async function createAuction(client, listingId, options) {
  const created = await client.rpc("create_auction", auctionArgs(listingId, options));
  assert.equal(created.error, null, created.error?.message);
  assert.equal(typeof created.data, "string");
  return created.data;
}

async function endAuction(database, auctionId) {
  await database.query("begin");
  try {
    await database.query("select set_config('prizespark.allow_seed', '1', true)");
    await database.query("update public.auctions set ends_at = now() - interval '1 minute' where id = $1", [
      auctionId,
    ]);
    await database.query("commit");
  } catch (error) {
    await database.query("rollback");
    throw error;
  }
}

async function setJwt(client, userId) {
  await client.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
  await client.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: userId, role: "authenticated" }),
  ]);
}

async function waitForAuctionLock(database, auctionId) {
  const started = Date.now();
  while (Date.now() - started < 5000) {
    const locked = await database.query(
      `select 1
       from pg_locks
       where locktype = 'advisory'
         and classid = 84264021
         and granted`,
    );
    if (locked.rows.length > 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for the auction lock on ${auctionId}.`);
}
