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
  buyer: `spk-buyer-${stamp}@example.test`,
  entrant: `spk-entrant-${stamp}@example.test`,
  seller: `spk-seller-${stamp}@example.test`,
  admin: `spk-admin-${stamp}@example.test`,
  stranger: `spk-stranger-${stamp}@example.test`,
  brand: `spk-brand-${stamp}@example.test`,
};

const ids = {};
let db;
let adminApi;
let buyer;
let entrant;
let seller;
let admin;
let stranger;
let brand;

const defaultRules = [
  { action_key: "giveaway_entry", amount: "10", enabled: true },
  { action_key: "giveaway_win", amount: "100", enabled: true },
  { action_key: "auction_win", amount: "50", enabled: true },
  { action_key: "account_verified", amount: "250", enabled: true },
];

describe("simulated SPK wallet", { concurrency: false }, () => {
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

    buyer = await signIn(emails.buyer, password);
    entrant = await signIn(emails.entrant, password);
    seller = await signIn(emails.seller, password);
    admin = await signIn(emails.admin, password);
    stranger = await signIn(emails.stranger, password);
    brand = await signIn(emails.brand, password);

    await restoreDefaultRules();
  });

  after(async () => {
    const userIds = Object.values(ids);
    try {
      await restoreDefaultRules();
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

  test("a balance is the sum of ledger rows and there is no editable balance column", async () => {
    const columns = await db.query(
      `select table_name, column_name
       from information_schema.columns
       where table_schema = 'public'
         and column_name ilike '%balance%'`,
    );
    assert.equal(columns.rows.length, 0);

    const rules = await db.query(
      "select action_key, amount::bigint as amount, enabled from public.spk_reward_rules order by action_key",
    );
    assert.deepEqual(
      rules.rows.map((row) => ({
        action_key: row.action_key,
        amount: Number(row.amount),
        enabled: row.enabled,
      })),
      [
        { action_key: "account_verified", amount: 250, enabled: true },
        { action_key: "auction_win", amount: 50, enabled: true },
        { action_key: "giveaway_entry", amount: 10, enabled: true },
        { action_key: "giveaway_win", amount: 100, enabled: true },
      ],
    );

    for (const userId of Object.values(ids)) {
      assert.equal(await functionBalance(userId), await summedBalance(userId));
    }
  });

  test("entering a giveaway awards the configured SPK once", async () => {
    const giveaway = await publishDraft(seller, ids.seller, {
      title: `SPK entry ${stamp}`,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const before = await summedBalance(ids.buyer);
    const entered = await buyer.rpc("enter_giveaway", { p_giveaway_id: giveaway.id });
    assert.equal(entered.error, null, entered.error?.message);

    const rows = await ledgerRows(ids.buyer, "giveaway_entry", entered.data);
    assert.equal(rows.length, 1);
    assert.equal(Number(rows[0].amount), 10);
    assert.equal(rows[0].giveaway_id, giveaway.id);
    assert.equal(await summedBalance(ids.buyer), before + 10);
    assert.equal(await functionBalance(ids.buyer), before + 10);

    const again = await buyer.rpc("enter_giveaway", { p_giveaway_id: giveaway.id });
    assert.ok(again.error);
    assert.equal(await summedBalance(ids.buyer), before + 10);

    await db.query("begin");
    try {
      await db.query("select set_config('prizespark.allow_seed', '1', true)");
      const replay = await db.query(
        "select public.issue_spk_reward($1, 'giveaway_entry', $2, $3, null) as id",
        [ids.buyer, entered.data, giveaway.id],
      );
      assert.equal(replay.rows[0].id, null);
      await db.query("commit");
    } catch (error) {
      await db.query("rollback");
      throw error;
    }
    assert.equal((await ledgerRows(ids.buyer, "giveaway_entry", entered.data)).length, 1);

    await db.query("begin");
    try {
      await db.query("select set_config('prizespark.allow_seed', '1', true)");
      await db.query(
        `insert into public.spk_ledger_entries (user_id, action_type, source_id, amount, giveaway_id)
         values ($1, 'giveaway_entry', $2, 10, $3)`,
        [ids.buyer, entered.data, giveaway.id],
      );
      throw new Error("duplicate ledger insert should have failed");
    } catch (error) {
      await db.query("rollback");
      assert.match(error.message, /duplicate key|spk_ledger_source_unique/);
    }

    const minted = await buyer.rpc("issue_spk_reward", {
      p_user_id: ids.buyer,
      p_action_type: "giveaway_entry",
      p_source_id: randomUUID(),
      p_giveaway_id: giveaway.id,
      p_auction_id: null,
    });
    assert.ok(minted.error);

    const audit = await db.query(
      `select count(*)::int as count
       from public.audit_events
       where action = 'spk.issue'
         and after_state->>'source_id' = $1`,
      [entered.data],
    );
    assert.equal(audit.rows[0].count, 1);
  });

  test("winning a giveaway awards the configured SPK once, and a second draw does not", async () => {
    const starts = new Date(Date.now() - 3 * 86_400_000);
    const ends = new Date(Date.now() - 60_000);
    const giveaway = await publishDraft(seller, ids.seller, {
      title: `SPK draw ${stamp}`,
      starts_at: starts.toISOString(),
      ends_at: ends.toISOString(),
    });
    await seedEntry(giveaway.id, ids.buyer, new Date(starts.getTime() + 60 * 60 * 1000));
    await seedEntry(giveaway.id, ids.entrant, new Date(starts.getTime() + 2 * 60 * 60 * 1000));

    const beforeBuyer = await summedBalance(ids.buyer);
    const beforeEntrant = await summedBalance(ids.entrant);
    const drawn = await admin.rpc("draw_giveaway", { p_giveaway_id: giveaway.id });
    assert.equal(drawn.error, null, drawn.error?.message);

    const winners = await db.query(
      "select user_id from public.giveaway_winners where giveaway_id = $1",
      [giveaway.id],
    );
    assert.equal(winners.rows.length, 1);
    const winnerId = winners.rows[0].user_id;
    const winRows = await db.query(
      `select user_id, amount::bigint as amount
       from public.spk_ledger_entries
       where action_type = 'giveaway_win' and source_id = $1`,
      [giveaway.id],
    );
    assert.equal(winRows.rows.length, 1);
    assert.equal(winRows.rows[0].user_id, winnerId);
    assert.equal(Number(winRows.rows[0].amount), 100);

    const buyerDelta = (await summedBalance(ids.buyer)) - beforeBuyer;
    const entrantDelta = (await summedBalance(ids.entrant)) - beforeEntrant;
    if (winnerId === ids.buyer) {
      assert.equal(buyerDelta, 100);
      assert.equal(entrantDelta, 0);
    } else {
      assert.equal(entrantDelta, 100);
      assert.equal(buyerDelta, 0);
    }

    const again = await seller.rpc("draw_giveaway", { p_giveaway_id: giveaway.id });
    assert.ok(again.error);
    const still = await db.query(
      "select count(*)::int as count from public.spk_ledger_entries where action_type = 'giveaway_win' and source_id = $1",
      [giveaway.id],
    );
    assert.equal(still.rows[0].count, 1);
  });

  test("an auction pays SPK only when the reserve is met", async () => {
    const missedListing = await publishListing(seller, ids.seller, `SPK reserve miss ${stamp}`);
    const missed = await createAuction(seller, missedListing, { reserve: 50000 });
    const bid = await buyer.rpc("place_bid", { p_auction_id: missed, p_amount_cents: 1000 });
    assert.equal(bid.error, null, bid.error?.message);
    await endAuction(missed);
    const beforeMiss = await summedBalance(ids.buyer);
    const missedSettle = await seller.rpc("settle_auction", { p_auction_id: missed });
    assert.equal(missedSettle.error, null, missedSettle.error?.message);
    const missedOutcome = await db.query("select outcome, winner_id from public.auctions where id = $1", [missed]);
    assert.equal(missedOutcome.rows[0].outcome, "reserve_not_met");
    assert.equal(missedOutcome.rows[0].winner_id, null);
    assert.equal(await summedBalance(ids.buyer), beforeMiss);
    const missedReward = await db.query(
      "select count(*)::int as count from public.spk_ledger_entries where action_type = 'auction_win' and source_id = $1",
      [missed],
    );
    assert.equal(missedReward.rows[0].count, 0);

    const wonListing = await publishListing(seller, ids.seller, `SPK reserve met ${stamp}`);
    const won = await createAuction(seller, wonListing, { reserve: 1500 });
    const winningBid = await buyer.rpc("place_bid", { p_auction_id: won, p_amount_cents: 1500 });
    assert.equal(winningBid.error, null, winningBid.error?.message);
    await endAuction(won);
    const beforeWin = await summedBalance(ids.buyer);
    const wonSettle = await seller.rpc("settle_auction", { p_auction_id: won });
    assert.equal(wonSettle.error, null, wonSettle.error?.message);
    const wonRows = await ledgerRows(ids.buyer, "auction_win", won);
    assert.equal(wonRows.length, 1);
    assert.equal(Number(wonRows[0].amount), 50);
    assert.equal(wonRows[0].auction_id, won);
    assert.equal(await summedBalance(ids.buyer), beforeWin + 50);

    const settledAgain = await admin.rpc("settle_auction", { p_auction_id: won });
    assert.ok(settledAgain.error);
    assert.equal((await ledgerRows(ids.buyer, "auction_win", won)).length, 1);
  });

  test("seller verification and brand verification each award the configured SPK once", async () => {
    const beforeSeller = await summedBalance(ids.entrant);
    const application = await entrant
      .from("seller_applications")
      .insert({
        user_id: ids.entrant,
        business_name: "SPK Sample Shop",
        contact_info: emails.entrant,
        description: "A fake shop used only to check the simulated SPK verification reward.",
      })
      .select("id")
      .single();
    assert.equal(application.error, null, application.error?.message);

    const approved = await admin.rpc("decide_seller_application", {
      application_id: application.data.id,
      decision: "approved",
      reason: "",
    });
    assert.equal(approved.error, null, approved.error?.message);
    const sellerRows = await ledgerRows(ids.entrant, "account_verified", application.data.id);
    assert.equal(sellerRows.length, 1);
    assert.equal(Number(sellerRows[0].amount), 250);
    assert.equal(await summedBalance(ids.entrant), beforeSeller + 250);

    await db.query("begin");
    try {
      await db.query("select set_config('prizespark.allow_seed', '1', true)");
      const replay = await db.query(
        "select public.issue_spk_reward($1, 'account_verified', $2, null, null) as id",
        [ids.entrant, application.data.id],
      );
      assert.equal(replay.rows[0].id, null);
      await db.query("commit");
    } catch (error) {
      await db.query("rollback");
      throw error;
    }
    assert.equal(await summedBalance(ids.entrant), beforeSeller + 250);

    const beforeBrand = await summedBalance(ids.brand);
    const brandApplication = await brand
      .from("brand_applications")
      .insert({
        user_id: ids.brand,
        company_name: "SPK Test Co.",
        website: "https://spk-brand.example.test",
      })
      .select("id")
      .single();
    assert.equal(brandApplication.error, null, brandApplication.error?.message);
    await attachLogo(ids.brand, brandApplication.data.id);

    const brandApproved = await admin.rpc("decide_brand_application", {
      application_id: brandApplication.data.id,
      decision: "approved",
      reason: "",
    });
    assert.equal(brandApproved.error, null, brandApproved.error?.message);
    const brandRows = await ledgerRows(ids.brand, "account_verified", brandApplication.data.id);
    assert.equal(brandRows.length, 1);
    assert.equal(Number(brandRows[0].amount), 250);
    assert.equal(await summedBalance(ids.brand), beforeBrand + 250);
    assert.equal(await functionBalance(ids.brand), beforeBrand + 250);
  });

  test("ledger rows cannot be updated or deleted, even by an administrator or the database owner", async () => {
    const existing = await db.query(
      "select id, amount::bigint as amount from public.spk_ledger_entries where user_id = $1 limit 1",
      [ids.buyer],
    );
    assert.ok(existing.rows[0], "expected a ledger row to protect");
    const id = existing.rows[0].id;
    const amount = Number(existing.rows[0].amount);

    await assert.rejects(
      db.query("update public.spk_ledger_entries set amount = amount + 1 where id = $1", [id]),
      /append-only/,
    );
    await assert.rejects(
      db.query("delete from public.spk_ledger_entries where id = $1", [id]),
      /append-only/,
    );
    await assert.rejects(db.query("truncate public.spk_ledger_entries"), /append-only/);

    const adminUpdate = await admin.from("spk_ledger_entries").update({ amount: 1 }).eq("id", id);
    const adminDelete = await admin.from("spk_ledger_entries").delete().eq("id", id);
    assert.ok(adminUpdate.error);
    assert.ok(adminDelete.error);

    const service = serviceClient();
    const serviceUpdate = await service.from("spk_ledger_entries").update({ amount: 1 }).eq("id", id);
    const serviceDelete = await service.from("spk_ledger_entries").delete().eq("id", id);
    assert.ok(serviceUpdate.error);
    assert.ok(serviceDelete.error);

    const still = await db.query("select amount::bigint as amount from public.spk_ledger_entries where id = $1", [id]);
    assert.equal(Number(still.rows[0].amount), amount);
  });

  test("a person can read only their own ledger, and a visitor cannot read any", async () => {
    const giveaway = await publishDraft(seller, ids.seller, {
      title: `SPK privacy ${stamp}`,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const hiddenEntry = await stranger.rpc("enter_giveaway", { p_giveaway_id: giveaway.id });
    assert.equal(hiddenEntry.error, null, hiddenEntry.error?.message);
    assert.ok((await summedBalance(ids.stranger)) > 0);

    const own = await buyer.from("spk_ledger_entries").select("id, user_id");
    assert.equal(own.error, null, own.error?.message);
    assert.ok(own.data.length > 0);
    assert.ok(own.data.every((row) => row.user_id === ids.buyer));

    const peeked = await buyer.from("spk_ledger_entries").select("id").eq("user_id", ids.stranger);
    assert.equal(peeked.error, null);
    assert.equal(peeked.data.length, 0);

    const anon = publicClient();
    const visitor = await anon.from("spk_ledger_entries").select("id");
    assert.ok(visitor.error);
    const visitorBalance = await anon.rpc("my_spk_balance");
    assert.ok(visitorBalance.error);

    const supply = await buyer.rpc("spk_supply_issued");
    assert.ok(supply.error);

    const adminRows = await admin.from("spk_ledger_entries").select("user_id").in("user_id", [ids.buyer, ids.stranger]);
    assert.equal(adminRows.error, null, adminRows.error?.message);
    assert.ok(adminRows.data.some((row) => row.user_id === ids.buyer));
    assert.ok(adminRows.data.some((row) => row.user_id === ids.stranger));

    const adminSupply = await admin.rpc("spk_supply_issued");
    const cap = await admin.rpc("spk_supply_cap");
    assert.equal(adminSupply.error, null, adminSupply.error?.message);
    assert.equal(Number(cap.data), 10_000_000_000);
    const summed = await db.query("select coalesce(sum(amount), 0)::bigint as issued from public.spk_ledger_entries");
    assert.equal(Number(adminSupply.data), Number(summed.rows[0].issued));
  });

  test("the database rejects a ledger insert that would pass 10,000,000,000 simulated SPK", async () => {
    const before = await db.query("select coalesce(sum(amount), 0)::bigint as issued from public.spk_ledger_entries");
    const cap = 10_000_000_000;
    const over = cap - Number(before.rows[0].issued) + 1;

    await db.query("begin");
    try {
      await db.query("select set_config('prizespark.allow_seed', '1', true)");
      await db.query(
        `insert into public.spk_ledger_entries (user_id, action_type, source_id, amount, giveaway_id)
         values ($1, 'giveaway_entry', $2, $3, $4)`,
        [ids.buyer, randomUUID(), over, randomUUID()],
      );
      throw new Error("cap insert should have failed");
    } catch (error) {
      await db.query("rollback");
      assert.match(error.message, /test supply cap/);
    }

    await db.query("begin");
    try {
      await db.query("select set_config('prizespark.allow_seed', '1', true)");
      await db.query(
        `insert into public.spk_ledger_entries (user_id, action_type, source_id, amount, giveaway_id)
         values ($1, 'giveaway_entry', $2, 1, $3)`,
        [ids.buyer, randomUUID(), randomUUID()],
      );
      await db.query("rollback");
    } catch (error) {
      await db.query("rollback");
      throw error;
    }

    const after = await db.query("select coalesce(sum(amount), 0)::bigint as issued from public.spk_ledger_entries");
    assert.equal(after.rows[0].issued, before.rows[0].issued);
  });

  test("an administrator can change a reward rule for future rewards only", async () => {
    const past = await db.query(
      `select id, amount::bigint as amount
       from public.spk_ledger_entries
       where user_id = $1 and action_type = 'giveaway_entry'
       order by created_at asc
       limit 1`,
      [ids.buyer],
    );
    assert.ok(past.rows[0]);
    const pastAmount = Number(past.rows[0].amount);

    const denied = await buyer.rpc("update_spk_reward_rules", {
      p_rules: rulesWith({ giveaway_entry: { amount: "15", enabled: true } }),
    });
    assert.ok(denied.error);
    assert.match(denied.error.message, /only an admin/i);

    const direct = db.query(
      "update public.spk_reward_rules set amount = 15 where action_key = 'giveaway_entry'",
    );
    await assert.rejects(direct, /update_spk_reward_rules/);

    const fractional = await admin.rpc("update_spk_reward_rules", {
      p_rules: rulesWith({ giveaway_entry: { amount: "10.5", enabled: true } }),
    });
    assert.ok(fractional.error);
    assert.match(fractional.error.message, /whole number/i);

    const negative = await admin.rpc("update_spk_reward_rules", {
      p_rules: rulesWith({ giveaway_entry: { amount: "-1", enabled: true } }),
    });
    assert.ok(negative.error);

    try {
      const updated = await admin.rpc("update_spk_reward_rules", {
        p_rules: rulesWith({ giveaway_entry: { amount: "15", enabled: true } }),
      });
      assert.equal(updated.error, null, updated.error?.message);

      const audit = await db.query(
        `select actor_id, before_state->>'amount' as before_amount, after_state->>'amount' as after_amount
         from public.audit_events
         where action = 'spk.rule.update' and entity_id = 'giveaway_entry'
         order by chain_position desc
         limit 1`,
      );
      assert.equal(audit.rows[0].actor_id, ids.admin);
      assert.equal(audit.rows[0].before_amount, "10");
      assert.equal(audit.rows[0].after_amount, "15");

      const unchanged = await db.query(
        "select amount::bigint as amount from public.spk_ledger_entries where id = $1",
        [past.rows[0].id],
      );
      assert.equal(Number(unchanged.rows[0].amount), pastAmount);

      const giveaway = await publishDraft(seller, ids.seller, {
        title: `SPK new amount ${stamp}`,
        starts_at: new Date(Date.now() - 60_000).toISOString(),
        ends_at: new Date(Date.now() + 86_400_000).toISOString(),
      });
      const before = await summedBalance(ids.stranger);
      const entered = await stranger.rpc("enter_giveaway", { p_giveaway_id: giveaway.id });
      assert.equal(entered.error, null, entered.error?.message);
      const rows = await ledgerRows(ids.stranger, "giveaway_entry", entered.data);
      assert.equal(Number(rows[0].amount), 15);
      assert.equal(await summedBalance(ids.stranger), before + 15);
      assert.equal(Number(unchanged.rows[0].amount), pastAmount);

      const off = await admin.rpc("update_spk_reward_rules", {
        p_rules: rulesWith({ giveaway_entry: { amount: "15", enabled: false } }),
      });
      assert.equal(off.error, null, off.error?.message);
      const quietGiveaway = await publishDraft(seller, ids.seller, {
        title: `SPK off ${stamp}`,
        starts_at: new Date(Date.now() - 60_000).toISOString(),
        ends_at: new Date(Date.now() + 86_400_000).toISOString(),
      });
      const beforeOff = await summedBalance(ids.buyer);
      const quietEntry = await buyer.rpc("enter_giveaway", { p_giveaway_id: quietGiveaway.id });
      assert.equal(quietEntry.error, null, quietEntry.error?.message);
      assert.equal(await summedBalance(ids.buyer), beforeOff);
      assert.equal((await ledgerRows(ids.buyer, "giveaway_entry", quietEntry.data)).length, 0);

      const offAudit = await db.query(
        `select after_state->>'enabled' as enabled
         from public.audit_events
         where action = 'spk.rule.update' and entity_id = 'giveaway_entry'
         order by chain_position desc
         limit 1`,
      );
      assert.equal(offAudit.rows[0].enabled, "false");
    } finally {
      await restoreDefaultRules();
    }

    const restored = await db.query(
      "select amount::bigint as amount, enabled from public.spk_reward_rules where action_key = 'giveaway_entry'",
    );
    assert.equal(Number(restored.rows[0].amount), 10);
    assert.equal(restored.rows[0].enabled, true);
    const stillPast = await db.query(
      "select amount::bigint as amount from public.spk_ledger_entries where id = $1",
      [past.rows[0].id],
    );
    assert.equal(Number(stillPast.rows[0].amount), pastAmount);
  });

  test("the activity log chain stays intact after simulated SPK rewards", async () => {
    for (const userId of Object.values(ids)) {
      assert.equal(await functionBalance(userId), await summedBalance(userId));
    }

    const chain = await admin.rpc("verify_audit_chain");
    assert.equal(chain.error, null, chain.error?.message);
    assert.equal(chain.data[0].is_valid, true);
    assert.ok(Number(chain.data[0].checked_count) > 0);
  });
});

function rulesWith(overrides) {
  return defaultRules.map((rule) => {
    const override = overrides[rule.action_key];
    if (!override) {
      return rule;
    }
    return {
      action_key: rule.action_key,
      amount: override.amount ?? rule.amount,
      enabled: override.enabled ?? rule.enabled,
    };
  });
}

async function restoreDefaultRules() {
  await db.query("begin");
  try {
    await setJwt(ids.admin);
    await db.query("select public.update_spk_reward_rules($1::jsonb)", [JSON.stringify(defaultRules)]);
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function summedBalance(userId) {
  const row = await db.query(
    "select coalesce(sum(amount), 0)::bigint as balance from public.spk_ledger_entries where user_id = $1",
    [userId],
  );
  return Number(row.rows[0].balance);
}

async function functionBalance(userId) {
  await db.query("begin");
  try {
    await setJwt(userId);
    const row = await db.query("select public.my_spk_balance() as balance");
    await db.query("commit");
    return Number(row.rows[0].balance);
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function ledgerRows(userId, actionType, sourceId) {
  const rows = await db.query(
    `select amount, giveaway_id, auction_id
     from public.spk_ledger_entries
     where user_id = $1 and action_type = $2 and source_id = $3`,
    [userId, actionType, sourceId],
  );
  return rows.rows;
}

async function setJwt(userId) {
  await db.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
  await db.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: userId, role: "authenticated" }),
  ]);
  await db.query("select set_config('request.jwt.claim.role', 'authenticated', true)");
}

function draftBody(hostId, overrides = {}) {
  return {
    host_id: hostId,
    title: overrides.title ?? `Sample ${randomUUID().slice(0, 8)}`,
    prize_description: "A fake prize for the simulated SPK check. It is not real.",
    eligibility_text: "Any preview account except the host.",
    cancellation_rules: "The host may cancel before the draw if the sample is withdrawn. No real prize is offered.",
    starts_at: overrides.starts_at ?? new Date(Date.now() - 60_000).toISOString(),
    ends_at: overrides.ends_at ?? new Date(Date.now() + 86_400_000).toISOString(),
    max_entries: null,
    winner_count: 1,
  };
}

async function publishDraft(client, hostId, overrides) {
  const inserted = await client.from("giveaways").insert(draftBody(hostId, overrides)).select("id").single();
  assert.equal(inserted.error, null, inserted.error?.message);
  const published = await client.rpc("publish_giveaway", { p_giveaway_id: inserted.data.id });
  assert.equal(published.error, null, published.error?.message);
  return inserted.data;
}

async function seedEntry(giveawayId, userId, createdAt) {
  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_seed', '1', true)");
    await db.query("select public.seed_giveaway_entry($1, $2, $3)", [giveawayId, userId, createdAt]);
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function publishListing(client, sellerId, title) {
  const inserted = await client
    .from("listings")
    .insert({
      seller_id: sellerId,
      title,
      description: "A fake item used only by the simulated SPK check. It is not for sale.",
      category: "other",
      condition: "good",
      status: "published",
    })
    .select("id")
    .single();
  assert.equal(inserted.error, null, inserted.error?.message);
  return inserted.data.id;
}

async function createAuction(client, listingId, { reserve }) {
  const created = await client.rpc("create_auction", {
    p_listing_id: listingId,
    p_starting_bid_cents: 1000,
    p_min_increment_cents: 100,
    p_ends_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    p_reserve_cents: reserve,
  });
  assert.equal(created.error, null, created.error?.message);
  return created.data;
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

async function attachLogo(userId, applicationId) {
  const path = `${userId}/${applicationId}/logo.png`;
  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_brand_logo', '1', true)");
    await db.query(
      `update public.brand_applications
       set logo_path = $2, logo_content_type = 'image/png', logo_byte_size = 68
       where id = $1`,
      [applicationId, path],
    );
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}
