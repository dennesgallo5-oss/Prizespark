import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
  buyer: `commission-buyer-${stamp}@example.test`,
  seller: `commission-seller-${stamp}@example.test`,
  other: `commission-other-${stamp}@example.test`,
  admin: `commission-admin-${stamp}@example.test`,
};

const ids = {};
let db;
let adminApi;
let buyer;
let seller;
let other;
let admin;

const kept = {
  wonAuctionId: null,
  wonRecord: null,
};

function commissionCents(gross, bps) {
  return Math.floor((gross * bps + 5000) / 10000);
}

describe("seller commission", { concurrency: false }, () => {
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

    await restoreDefaultRate();
  });

  after(async () => {
    const userIds = Object.values(ids);
    try {
      await restoreDefaultRate();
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
        await db.query("alter table public.giveaway_winners disable trigger user");
        await db.query("alter table public.giveaway_entries disable trigger user");
        await db.query("alter table public.bids disable trigger user");
        await db.query("alter table public.auction_reserves disable trigger user");
        await db.query("alter table public.auctions disable trigger user");
        await db.query(
          `delete from public.giveaway_winners
           where user_id = any($1::uuid[])
              or giveaway_id in (select id from public.giveaways where host_id = any($1::uuid[]))`,
          [userIds],
        );
        await db.query(
          `delete from public.giveaway_entries
           where user_id = any($1::uuid[])
              or giveaway_id in (select id from public.giveaways where host_id = any($1::uuid[]))`,
          [userIds],
        );
        await db.query("delete from public.giveaways where host_id = any($1::uuid[])", [userIds]);
        await db.query(
          `update public.auctions
           set status = 'open', outcome = null, settled_at = null, winning_bid_id = null,
               winner_id = null, winner_name = null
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
        await db.query("delete from public.listings where seller_id = any($1::uuid[])", [userIds]);
        await db.query("alter table public.giveaway_winners enable trigger user");
        await db.query("alter table public.giveaway_entries enable trigger user");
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

  test("the starting rate is 5% and a non-admin cannot change it", async () => {
    const rate = await db.query(
      "select commission_bps from public.platform_commission_settings where id = 'active'",
    );
    assert.equal(rate.rows[0].commission_bps, 500);

    const buyerAttempt = await buyer.rpc("update_platform_commission", { p_commission_bps: 1000 });
    assert.ok(buyerAttempt.error);
    assert.match(buyerAttempt.error.message, /only an admin/i);

    const sellerAttempt = await seller.rpc("update_platform_commission", { p_commission_bps: 1000 });
    assert.ok(sellerAttempt.error);
    assert.match(sellerAttempt.error.message, /only an admin/i);

    await assert.rejects(
      db.query("update public.platform_commission_settings set commission_bps = 1000 where id = 'active'"),
      /update_platform_commission/i,
    );

    const tooHigh = await admin.rpc("update_platform_commission", { p_commission_bps: 5001 });
    assert.ok(tooHigh.error);
    assert.match(tooHigh.error.message, /0% to 50%/i);

    const negative = await admin.rpc("update_platform_commission", { p_commission_bps: -1 });
    assert.ok(negative.error);
    assert.match(negative.error.message, /0% to 50%/i);

    const still = await db.query(
      "select commission_bps from public.platform_commission_settings where id = 'active'",
    );
    assert.equal(still.rows[0].commission_bps, 500);
  });

  test("a won auction records one commission with exact cents and a $0 buyer fee", async () => {
    const check = await db.query(
      `select pg_get_constraintdef(oid) as definition
       from pg_constraint
       where conname = 'commission_records_buyer_fee_check'`,
    );
    assert.match(check.rows[0].definition, /buyer_fee_cents = 0/);

    const halfUpId = await settleWon({ gross: 10, reserve: null });
    const halfUp = await readRecord(halfUpId);
    assert.equal(halfUp.rows.length, 1);
    assertRecord(halfUp.rows[0], { gross: 10, bps: 500, commission: 1, net: 9 });

    const roundDownId = await settleWon({ gross: 9, reserve: null });
    const roundDown = await readRecord(roundDownId);
    assert.equal(roundDown.rows.length, 1);
    assertRecord(roundDown.rows[0], { gross: 9, bps: 500, commission: 0, net: 9 });

    const mainId = await settleWon({ gross: 12345, reserve: 12345 });
    const main = await readRecord(mainId);
    assert.equal(main.rows.length, 1);
    assertRecord(main.rows[0], {
      gross: 12345,
      bps: 500,
      commission: commissionCents(12345, 500),
      net: 12345 - commissionCents(12345, 500),
    });
    assert.equal(main.rows[0].seller_id, ids.seller);
    assert.equal(main.rows[0].buyer_id, ids.buyer);

    const audit = await db.query(
      `select after_state
       from public.audit_events
       where action = 'commission.record' and entity_id = $1`,
      [main.rows[0].id],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].after_state.buyer_fee_cents, 0);
    assert.equal(audit.rows[0].after_state.gross_amount_cents, 12345);
    assert.equal(audit.rows[0].after_state.commission_bps, 500);
    assert.equal(
      audit.rows[0].after_state.gross_amount_cents,
      audit.rows[0].after_state.commission_amount_cents + audit.rows[0].after_state.seller_net_cents,
    );

    const again = await buyer.rpc("settle_auction", { p_auction_id: mainId });
    assert.ok(again.error);
    assert.equal((await readRecord(mainId)).rows.length, 1);

    kept.wonAuctionId = mainId;
    kept.wonRecord = main.rows[0];

    await db.query("begin");
    try {
      await db.query("alter table public.commission_records disable trigger user");
      await db.query(
        "update public.commission_records set buyer_fee_cents = 1 where auction_id = $1",
        [halfUpId],
      );
      throw new Error("a non-zero buyer fee should have been rejected");
    } catch (error) {
      assert.match(error.message, /buyer_fee|check constraint/i);
    } finally {
      await db.query("rollback");
    }

    const triggers = await db.query(
      `select tgenabled
       from pg_trigger
       where tgrelid = 'public.commission_records'::regclass
         and tgname = 'commission_records_before_insert'`,
    );
    assert.equal(triggers.rows[0].tgenabled, "O");
    assert.equal((await readRecord(halfUpId)).rows[0].buyer_fee_cents, 0);
  });

  test("the locked rate cannot be changed, including before the first bid", async () => {
    const listingId = await publishListing(seller, ids.seller, `Unlocked ${stamp}`);
    const created = await seller.rpc("create_auction", auctionArgs(listingId, { starting: 500 }));
    assert.equal(created.error, null, created.error?.message);
    const auctionId = created.data;

    const locked = await db.query("select commission_bps, bid_count from public.auctions where id = $1", [
      auctionId,
    ]);
    assert.equal(locked.rows[0].commission_bps, 500);
    assert.equal(locked.rows[0].bid_count, 0);

    await assert.rejects(
      db.query("update public.auctions set commission_bps = 250 where id = $1", [auctionId]),
      /locked commission rate/i,
    );

    await db.query("begin");
    try {
      await db.query("select set_config('prizespark.allow_auction_terms', '1', true)");
      await db.query("update public.auctions set commission_bps = 250 where id = $1", [auctionId]);
      throw new Error("terms flag should not unlock the commission rate");
    } catch (error) {
      assert.match(error.message, /locked commission rate/i);
    } finally {
      await db.query("rollback");
    }

    const still = await db.query("select commission_bps from public.auctions where id = $1", [auctionId]);
    assert.equal(still.rows[0].commission_bps, 500);
  });

  test("reserve not met and no bids create no commission record", async () => {
    const missed = await settleWon({ gross: 1000, reserve: 5000, expectWon: false });
    const missedAuction = await db.query("select outcome from public.auctions where id = $1", [missed]);
    assert.equal(missedAuction.rows[0].outcome, "reserve_not_met");
    assert.equal((await readRecord(missed)).rows.length, 0);

    const quietListing = await publishListing(seller, ids.seller, `No bids ${stamp}`);
    const quiet = await seller.rpc("create_auction", auctionArgs(quietListing, { reserve: null }));
    assert.equal(quiet.error, null, quiet.error?.message);
    await endAuction(quiet.data);
    const settled = await buyer.rpc("settle_auction", { p_auction_id: quiet.data });
    assert.equal(settled.error, null, settled.error?.message);
    const outcome = await db.query("select outcome from public.auctions where id = $1", [quiet.data]);
    assert.equal(outcome.rows[0].outcome, "no_bids");
    assert.equal((await readRecord(quiet.data)).rows.length, 0);
  });

  test("a giveaway creates no commission record", async () => {
    const before = await db.query("select count(*)::int as n from public.commission_records");
    const starts = new Date(Date.now() - 3 * 86_400_000);
    const ends = new Date(Date.now() - 60_000);
    const inserted = await seller
      .from("giveaways")
      .insert({
        host_id: ids.seller,
        title: `Commission giveaway ${stamp}`,
        prize_description: "A fake prize for the commission check. It is not real.",
        eligibility_text: "Any preview account except the host.",
        cancellation_rules: "The host may cancel before the draw. No real prize is offered.",
        starts_at: starts.toISOString(),
        ends_at: ends.toISOString(),
        max_entries: null,
        winner_count: 1,
      })
      .select("id")
      .single();
    assert.equal(inserted.error, null, inserted.error?.message);
    const published = await seller.rpc("publish_giveaway", { p_giveaway_id: inserted.data.id });
    assert.equal(published.error, null, published.error?.message);

    await db.query("begin");
    try {
      await db.query("select set_config('prizespark.allow_seed', '1', true)");
      await db.query("select public.seed_giveaway_entry($1, $2, $3)", [
        inserted.data.id,
        ids.buyer,
        new Date(starts.getTime() + 60 * 60 * 1000).toISOString(),
      ]);
      await db.query("commit");
    } catch (error) {
      await db.query("rollback");
      throw error;
    }

    const drawn = await admin.rpc("draw_giveaway", { p_giveaway_id: inserted.data.id });
    assert.equal(drawn.error, null, drawn.error?.message);

    const after = await db.query("select count(*)::int as n from public.commission_records");
    assert.equal(after.rows[0].n, before.rows[0].n);
    const winners = await db.query(
      "select count(*)::int as n from public.giveaway_winners where giveaway_id = $1",
      [inserted.data.id],
    );
    assert.equal(winners.rows[0].n, 1);
  });

  test("an admin rate change is logged and applies only to auctions created afterward", async () => {
    assert.ok(kept.wonRecord);
    const beforeRecord = { ...kept.wonRecord };
    const beforeAuction = await db.query("select commission_bps from public.auctions where id = $1", [
      kept.wonAuctionId,
    ]);

    try {
      const updated = await admin.rpc("update_platform_commission", { p_commission_bps: 1250 });
      assert.equal(updated.error, null, updated.error?.message);
      assert.equal(updated.data, true);

      const audit = await db.query(
        `select actor_id,
                before_state->>'commission_bps' as before_bps,
                after_state->>'commission_bps' as after_bps,
                after_state->>'admin_id' as admin_id
         from public.audit_events
         where action = 'commission.rate.update'
         order by chain_position desc
         limit 1`,
      );
      assert.equal(audit.rows[0].actor_id, ids.admin);
      assert.equal(audit.rows[0].before_bps, "500");
      assert.equal(audit.rows[0].after_bps, "1250");
      assert.equal(audit.rows[0].admin_id, ids.admin);

      const oldAuction = await db.query("select commission_bps from public.auctions where id = $1", [
        kept.wonAuctionId,
      ]);
      assert.equal(oldAuction.rows[0].commission_bps, beforeAuction.rows[0].commission_bps);
      const oldRecord = await readRecord(kept.wonAuctionId);
      assert.equal(oldRecord.rows.length, 1);
      assert.equal(oldRecord.rows[0].commission_bps, beforeRecord.commission_bps);
      assert.equal(oldRecord.rows[0].commission_amount_cents, beforeRecord.commission_amount_cents);
      assert.equal(oldRecord.rows[0].seller_net_cents, beforeRecord.seller_net_cents);
      assert.equal(oldRecord.rows[0].gross_amount_cents, beforeRecord.gross_amount_cents);
      assert.equal(oldRecord.rows[0].buyer_fee_cents, 0);

      const freshId = await settleWon({ gross: 100, reserve: null, rateBps: 1250 });
      const fresh = await readRecord(freshId);
      assertRecord(fresh.rows[0], {
        gross: 100,
        bps: 1250,
        commission: commissionCents(100, 1250),
        net: 100 - commissionCents(100, 1250),
      });

      const zero = await admin.rpc("update_platform_commission", { p_commission_bps: 0 });
      assert.equal(zero.error, null, zero.error?.message);
      const zeroListing = await publishListing(seller, ids.seller, `Zero rate ${stamp}`);
      const zeroAuction = await seller.rpc("create_auction", auctionArgs(zeroListing, { starting: 400 }));
      assert.equal(zeroAuction.error, null, zeroAuction.error?.message);
      const zeroLocked = await db.query("select commission_bps from public.auctions where id = $1", [
        zeroAuction.data,
      ]);
      assert.equal(zeroLocked.rows[0].commission_bps, 0);
      assert.equal(
        (await db.query("select commission_bps from public.auctions where id = $1", [kept.wonAuctionId])).rows[0]
          .commission_bps,
        500,
      );

      const full = await admin.rpc("update_platform_commission", { p_commission_bps: 5000 });
      assert.equal(full.error, null, full.error?.message);
      const fullId = await settleWon({ gross: 1, reserve: null, rateBps: 5000 });
      const fullRecord = await readRecord(fullId);
      assertRecord(fullRecord.rows[0], { gross: 1, bps: 5000, commission: 1, net: 0 });
      assert.equal((await readRecord(kept.wonAuctionId)).rows[0].commission_amount_cents, beforeRecord.commission_amount_cents);
      assert.equal(zeroLocked.rows[0].commission_bps, 0);
    } finally {
      await restoreDefaultRate();
    }

    const restored = await db.query(
      "select commission_bps from public.platform_commission_settings where id = 'active'",
    );
    assert.equal(restored.rows[0].commission_bps, 500);
    assert.equal(
      (await db.query("select commission_bps from public.auctions where id = $1", [kept.wonAuctionId])).rows[0]
        .commission_bps,
      500,
    );
  });

  test("an auction cannot produce two commission records", async () => {
    assert.ok(kept.wonAuctionId);
    const before = await readRecord(kept.wonAuctionId);
    assert.equal(before.rows.length, 1);

    await db.query("begin");
    try {
      await db.query("select set_config('prizespark.allow_seed', '1', true)");
      const replay = await db.query("select public.write_commission_for_auction($1) as id", [kept.wonAuctionId]);
      assert.equal(replay.rows[0].id, before.rows[0].id);
      await db.query("commit");
    } catch (error) {
      await db.query("rollback");
      throw error;
    }
    assert.equal((await readRecord(kept.wonAuctionId)).rows.length, 1);

    const audits = await db.query(
      "select count(*)::int as n from public.audit_events where action = 'commission.record' and entity_id = $1",
      [before.rows[0].id],
    );
    assert.equal(audits.rows[0].n, 1);

    await db.query("begin");
    try {
      await db.query("select set_config('prizespark.allow_commission_record', '1', true)");
      await db.query(
        `insert into public.commission_records (
           auction_id, seller_id, buyer_id, gross_amount_cents, commission_bps,
           commission_amount_cents, seller_net_cents, buyer_fee_cents
         )
         values ($1, $2, $3, $4, $5, $6, $7, 0)`,
        [
          kept.wonAuctionId,
          ids.seller,
          ids.buyer,
          before.rows[0].gross_amount_cents,
          before.rows[0].commission_bps,
          before.rows[0].commission_amount_cents,
          before.rows[0].seller_net_cents,
        ],
      );
      throw new Error("a second commission record should have been rejected");
    } catch (error) {
      assert.match(error.message, /duplicate|unique/i);
    } finally {
      await db.query("rollback");
    }

    assert.equal((await readRecord(kept.wonAuctionId)).rows.length, 1);
  });

  test("commission records cannot be updated or deleted, including by an admin", async () => {
    const row = (await readRecord(kept.wonAuctionId)).rows[0];
    await assert.rejects(
      db.query("update public.commission_records set buyer_fee_cents = 0 where id = $1", [row.id]),
      /append-only/,
    );
    await assert.rejects(
      db.query("delete from public.commission_records where id = $1", [row.id]),
      /append-only/,
    );
    await assert.rejects(db.query("truncate public.commission_records"), /append-only/);

    const adminUpdate = await admin.from("commission_records").update({ buyer_fee_cents: 0 }).eq("id", row.id);
    const adminDelete = await admin.from("commission_records").delete().eq("id", row.id);
    assert.ok(adminUpdate.error);
    assert.ok(adminDelete.error);

    const service = serviceClient();
    const serviceUpdate = await service.from("commission_records").update({ commission_bps: 0 }).eq("id", row.id);
    const serviceDelete = await service.from("commission_records").delete().eq("id", row.id);
    assert.ok(serviceUpdate.error);
    assert.ok(serviceDelete.error);

    const still = await readRecord(kept.wonAuctionId);
    assert.equal(still.rows.length, 1);
    assert.equal(still.rows[0].commission_amount_cents, row.commission_amount_cents);
    assert.equal(still.rows[0].buyer_fee_cents, 0);
  });

  test("sellers read only their own records, and buyers and visitors cannot read them", async () => {
    const otherId = await settleWon({
      gross: 2500,
      reserve: null,
      sellerClient: other,
      sellerId: ids.other,
      rateBps: 500,
    });

    const own = await seller.from("commission_records").select("id, seller_id, auction_id");
    assert.equal(own.error, null, own.error?.message);
    assert.ok(own.data.length > 0);
    assert.ok(own.data.every((row) => row.seller_id === ids.seller));
    assert.equal(own.data.some((row) => row.auction_id === otherId), false);

    const otherRows = await other.from("commission_records").select("id, seller_id, auction_id");
    assert.equal(otherRows.error, null, otherRows.error?.message);
    assert.ok(otherRows.data.every((row) => row.seller_id === ids.other));
    assert.equal(otherRows.data.some((row) => row.auction_id === kept.wonAuctionId), false);

    const buyerRows = await buyer.from("commission_records").select("id");
    assert.equal(buyerRows.error, null, buyerRows.error?.message);
    assert.equal(buyerRows.data.length, 0);

    const anon = publicClient();
    const visitor = await anon.from("commission_records").select("id");
    assert.ok(visitor.error);
    const visitorRate = await anon.from("platform_commission_settings").select("commission_bps");
    assert.ok(visitorRate.error);

    const adminRows = await admin
      .from("commission_records")
      .select("auction_id, seller_id")
      .in("auction_id", [kept.wonAuctionId, otherId]);
    assert.equal(adminRows.error, null, adminRows.error?.message);
    assert.equal(adminRows.data.length, 2);

    const sellerSummary = await seller.rpc("commission_summary");
    assert.equal(sellerSummary.error, null, sellerSummary.error?.message);
    const sellerGross = await db.query(
      "select coalesce(sum(gross_amount_cents), 0)::int as gross from public.commission_records where seller_id = $1",
      [ids.seller],
    );
    assert.equal(Number(sellerSummary.data[0].gross_cents), sellerGross.rows[0].gross);

    const adminSummary = await admin.rpc("commission_summary");
    assert.equal(adminSummary.error, null, adminSummary.error?.message);
    const allGross = await db.query(
      "select coalesce(sum(gross_amount_cents), 0)::int as gross from public.commission_records",
    );
    assert.equal(Number(adminSummary.data[0].gross_cents), allGross.rows[0].gross);
    assert.ok(Number(adminSummary.data[0].gross_cents) > Number(sellerSummary.data[0].gross_cents));
  });

  test("the activity log chain stays intact", async () => {
    const chain = await admin.rpc("verify_audit_chain");
    assert.equal(chain.error, null, chain.error?.message);
    assert.equal(chain.data[0].is_valid, true);
    assert.ok(Number(chain.data[0].checked_count) > 0);

    const rate = await db.query(
      "select commission_bps from public.platform_commission_settings where id = 'active'",
    );
    assert.equal(rate.rows[0].commission_bps, 500);
  });
});

function assertRecord(row, { gross, bps, commission, net }) {
  assert.equal(Number(row.gross_amount_cents), gross);
  assert.equal(Number(row.commission_bps), bps);
  assert.equal(Number(row.commission_amount_cents), commission);
  assert.equal(Number(row.seller_net_cents), net);
  assert.equal(Number(row.buyer_fee_cents), 0);
  assert.equal(Number(row.gross_amount_cents), Number(row.commission_amount_cents) + Number(row.seller_net_cents));
  assert.equal(row.seller_id === row.buyer_id, false);
}

async function readRecord(auctionId) {
  return db.query("select * from public.commission_records where auction_id = $1", [auctionId]);
}

async function restoreDefaultRate() {
  const current = await db.query(
    "select commission_bps from public.platform_commission_settings where id = 'active'",
  );
  if (current.rows[0]?.commission_bps === 500) {
    return;
  }
  const restored = await admin.rpc("update_platform_commission", { p_commission_bps: 500 });
  if (restored.error) {
    throw new Error(restored.error.message);
  }
}

function listingBody(sellerId, title) {
  return {
    seller_id: sellerId,
    title,
    description: "A fake item used only by the commission check. It is not for sale.",
    category: "other",
    condition: "good",
    status: "published",
  };
}

async function publishListing(client, sellerId, title) {
  const inserted = await client.from("listings").insert(listingBody(sellerId, title)).select("id").single();
  assert.equal(inserted.error, null, inserted.error?.message);
  return inserted.data.id;
}

function auctionArgs(listingId, { starting = 1000, reserve = null } = {}) {
  return {
    p_listing_id: listingId,
    p_starting_bid_cents: starting,
    p_min_increment_cents: 1,
    p_ends_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    p_reserve_cents: reserve,
  };
}

async function endAuction(auctionId) {
  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_seed', '1', true)");
    await db.query("update public.auctions set ends_at = now() - interval '1 minute' where id = $1", [auctionId]);
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function settleWon({
  gross,
  reserve,
  expectWon = true,
  sellerClient = seller,
  sellerId = ids.seller,
  rateBps = null,
}) {
  const listingId = await publishListing(sellerClient, sellerId, `Sale ${gross} ${randomUUID().slice(0, 8)}`);
  const created = await sellerClient.rpc(
    "create_auction",
    auctionArgs(listingId, { starting: gross, reserve }),
  );
  assert.equal(created.error, null, created.error?.message);
  const auctionId = created.data;

  if (rateBps !== null) {
    const locked = await db.query("select commission_bps from public.auctions where id = $1", [auctionId]);
    assert.equal(locked.rows[0].commission_bps, rateBps);
  }

  if (expectWon || reserve !== null) {
    const bid = await buyer.rpc("place_bid", { p_auction_id: auctionId, p_amount_cents: gross });
    assert.equal(bid.error, null, bid.error?.message);
  }

  await endAuction(auctionId);
  const settled = await buyer.rpc("settle_auction", { p_auction_id: auctionId });
  assert.equal(settled.error, null, settled.error?.message);
  return auctionId;
}
