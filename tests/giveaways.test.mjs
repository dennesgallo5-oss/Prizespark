import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { commitmentForSeed, drawWinners } from "../lib/draw-algorithm.mjs";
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
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const emails = {
  buyer: `giveaway-buyer-${stamp}@example.test`,
  host: `giveaway-host-${stamp}@example.test`,
  entrant: `giveaway-entrant-${stamp}@example.test`,
  other: `giveaway-other-${stamp}@example.test`,
  admin: `giveaway-admin-${stamp}@example.test`,
};

const ids = {};
let db;
let adminApi;
let buyer;
let host;
let entrant;
let other;
let admin;

describe("draw algorithm", () => {
  test("a known seed and entry list always pick the same winners", () => {
    const seed = "0123456789abcdef".repeat(4);
    const entryIds = [
      "00000000-0000-4000-8000-00000000000a",
      "00000000-0000-4000-8000-00000000000b",
      "00000000-0000-4000-8000-00000000000c",
      "00000000-0000-4000-8000-00000000000d",
    ];

    assert.equal(
      commitmentForSeed(seed),
      "a8ae6e6ee929abea3afcfc5258c8ccd6f85273e0d4626d26c7279f3250f77c8e",
    );
    assert.deepEqual(drawWinners(seed, entryIds, 2), [
      { place: 1, entry_id: entryIds[1], entry_index: 1 },
      { place: 2, entry_id: entryIds[0], entry_index: 0 },
    ]);
  });
});

describe("giveaways", { concurrency: false }, () => {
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
    await bootstrapRole(db, ids.host, "seller");

    buyer = await signIn(emails.buyer, password);
    host = await signIn(emails.host, password);
    entrant = await signIn(emails.entrant, password);
    other = await signIn(emails.other, password);
    admin = await signIn(emails.admin, password);
  });

  after(async () => {
    const userIds = Object.values(ids);
    await db.query("begin");
    try {
      await db.query("alter table public.giveaway_winners disable trigger user");
      await db.query("alter table public.giveaway_entries disable trigger user");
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
      await db.query("alter table public.giveaway_winners enable trigger user");
      await db.query("alter table public.giveaway_entries enable trigger user");
      await db.query("commit");
    } catch (error) {
      await db.query("rollback");
      throw error;
    }

    for (const id of userIds) {
      await adminApi.auth.admin.deleteUser(id);
    }
    await db.end();
  });

  test("the admin page no longer offers a change-role control", () => {
    const page = readFileSync(new URL("../app/admin/page.tsx", import.meta.url), "utf8");
    const form = readFileSync(new URL("../components/remove-seller-form.tsx", import.meta.url), "utf8");
    assert.doesNotMatch(page, /RoleForm|changeUserRole|Save role|Change role/);
    assert.match(page, /RemoveSellerForm/);
    assert.match(form, /Remove seller status/);
  });

  test("only a verified seller can publish a giveaway", async () => {
    const buyerInsert = await buyer.from("giveaways").insert(draftBody(ids.buyer)).select("id");
    assert.ok(buyerInsert.error);

    const draft = await createDraft(host, ids.host, { title: "Publish check" });
    await bootstrapRole(db, ids.host, "buyer");
    const demoted = await host.rpc("publish_giveaway", { p_giveaway_id: draft.id });
    assert.ok(demoted.error);
    assert.match(demoted.error.message, /verified seller/i);

    await bootstrapRole(db, ids.host, "seller");
    const published = await host.rpc("publish_giveaway", { p_giveaway_id: draft.id });
    assert.equal(published.error, null);

    const row = await db.query(
      "select status, seed_commitment, revealed_seed from public.giveaways where id = $1",
      [draft.id],
    );
    assert.equal(row.rows[0].status, "published");
    assert.match(row.rows[0].seed_commitment, /^[0-9a-f]{64}$/);
    assert.equal(row.rows[0].revealed_seed, null);

    const audit = await db.query(
      "select actor_id from public.audit_events where entity_id = $1 and action = 'giveaway.publish'",
      [draft.id],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].actor_id, ids.host);
  });

  test("published rules cannot be changed by the host, an admin, or the database owner", async () => {
    const draft = await createDraft(host, ids.host, { title: "Locked rules" });
    const renamed = await host
      .from("giveaways")
      .update({ title: "Locked rules renamed" })
      .eq("id", draft.id)
      .select("title")
      .single();
    assert.equal(renamed.error, null);
    assert.equal(renamed.data.title, "Locked rules renamed");

    const published = await host.rpc("publish_giveaway", { p_giveaway_id: draft.id });
    assert.equal(published.error, null);

    const before = await db.query("select * from public.giveaways where id = $1", [draft.id]);
    const lockedFields = {
      title: "Changed title",
      prize_description: "Changed prize",
      eligibility_text: "Changed eligibility",
      cancellation_rules: "Changed cancellation rules",
      starts_at: new Date(Date.now() - 86_400_000).toISOString(),
      ends_at: new Date(Date.now() + 86_400_000).toISOString(),
      max_entries: 3,
      winner_count: 2,
    };

    for (const [column, value] of Object.entries(lockedFields)) {
      const attempt = await host.from("giveaways").update({ [column]: value }).eq("id", draft.id);
      assert.ok(attempt.error, `${column} should be rejected`);
    }

    const adminAttempt = await admin
      .from("giveaways")
      .update({ title: "Admin rewrite" })
      .eq("id", draft.id)
      .select("id");
    assert.equal(adminAttempt.data?.length ?? 0, 0);

    await assert.rejects(db.query("update public.giveaways set title = 'Owner rewrite' where id = $1", [draft.id]));
    await assert.rejects(
      db.query("update public.giveaways set revealed_seed = $2 where id = $1", [draft.id, "ab".repeat(32)]),
    );

    const after = await db.query("select * from public.giveaways where id = $1", [draft.id]);
    for (const column of Object.keys(lockedFields)) {
      assert.equal(String(after.rows[0][column]), String(before.rows[0][column]), column);
    }
    assert.equal(after.rows[0].revealed_seed, null);

    const photo = await host.storage.from("giveaway-photos").upload(`${ids.host}/${draft.id}/${randomUUID()}.png`, png, {
      contentType: "image/png",
      upsert: false,
    });
    assert.ok(photo.error);
  });

  test("one entry per account, and not before the start, after the end, over the limit, or by the host", async () => {
    const open = await publishDraft(host, ids.host, {
      title: "Open draw",
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 86_400_000).toISOString(),
      max_entries: null,
    });

    const first = await entrant.rpc("enter_giveaway", { p_giveaway_id: open.id });
    assert.equal(first.error, null);
    const second = await entrant.rpc("enter_giveaway", { p_giveaway_id: open.id });
    assert.ok(second.error);
    assert.match(second.error.message, /already have an entry/i);

    const hostEntry = await host.rpc("enter_giveaway", { p_giveaway_id: open.id });
    assert.ok(hostEntry.error);
    assert.match(hostEntry.error.message, /hosts cannot enter/i);

    const early = await publishDraft(host, ids.host, {
      title: "Not open yet",
      starts_at: new Date(Date.now() + 86_400_000).toISOString(),
      ends_at: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    });
    const tooSoon = await entrant.rpc("enter_giveaway", { p_giveaway_id: early.id });
    assert.ok(tooSoon.error);
    assert.match(tooSoon.error.message, /not open yet/i);

    const closed = await publishDraft(host, ids.host, {
      title: "Already closed",
      starts_at: new Date(Date.now() - 2 * 86_400_000).toISOString(),
      ends_at: new Date(Date.now() - 60_000).toISOString(),
    });
    const tooLate = await entrant.rpc("enter_giveaway", { p_giveaway_id: closed.id });
    assert.ok(tooLate.error);
    assert.match(tooLate.error.message, /closed/i);

    const limited = await publishDraft(host, ids.host, {
      title: "One seat",
      max_entries: 1,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const seat = await entrant.rpc("enter_giveaway", { p_giveaway_id: limited.id });
    assert.equal(seat.error, null);
    const overflow = await other.rpc("enter_giveaway", { p_giveaway_id: limited.id });
    assert.ok(overflow.error);
    assert.match(overflow.error.message, /entry limit/i);

    const count = await db.query("select count(*)::int as count from public.giveaway_entries where giveaway_id = $1", [
      limited.id,
    ]);
    assert.equal(count.rows[0].count, 1);

    const logged = await db.query(
      "select count(*)::int as count from public.audit_events where entity_id = $1 and action = 'giveaway.entry'",
      [open.id],
    );
    assert.equal(logged.rows[0].count, 1);
  });

  test("the seed is not readable by any client role before the draw", async () => {
    const giveaway = await publishDraft(host, ids.host, { title: "Hidden seed" });
    const secret = await db.query("select seed from public.giveaway_seeds where giveaway_id = $1", [giveaway.id]);
    assert.match(secret.rows[0].seed, /^[0-9a-f]{64}$/);

    const clients = [publicClient(), buyer, host, admin, serviceClient()];
    for (const client of clients) {
      const seeds = await client.from("giveaway_seeds").select("*");
      assert.ok(seeds.error, "seed table should reject this client");
      assert.equal(JSON.stringify(seeds).includes(secret.rows[0].seed), false);

      const row = await client.from("giveaways").select("*").eq("id", giveaway.id);
      assert.equal(JSON.stringify(row.data ?? row.error).includes(secret.rows[0].seed), false);
      if (row.data?.[0]) {
        assert.equal(row.data[0].revealed_seed, null);
        assert.equal(row.data[0].seed_commitment, commitmentForSeed(secret.rows[0].seed));
      }
    }
  });

  test("the draw runs only after the end, only once, and the revealed seed reproduces the winners", async () => {
    const future = await publishDraft(host, ids.host, {
      title: "Draw too early",
      ends_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const early = await admin.rpc("draw_giveaway", { p_giveaway_id: future.id });
    assert.ok(early.error);
    assert.match(early.error.message, /after the end/i);
    const stillHidden = await db.query("select revealed_seed from public.giveaways where id = $1", [future.id]);
    assert.equal(stillHidden.rows[0].revealed_seed, null);

    const starts = new Date(Date.now() - 3 * 86_400_000);
    const ends = new Date(Date.now() - 60_000);
    const giveaway = await publishDraft(host, ids.host, {
      title: "Ready to draw",
      starts_at: starts.toISOString(),
      ends_at: ends.toISOString(),
      winner_count: 2,
      max_entries: null,
    });

    const entryTimes = [1, 2, 3].map((day) => new Date(starts.getTime() + day * 60 * 60 * 1000));
    await seedEntry(db, giveaway.id, ids.entrant, entryTimes[0]);
    await seedEntry(db, giveaway.id, ids.other, entryTimes[1]);
    await seedEntry(db, giveaway.id, ids.buyer, entryTimes[2]);

    const blocked = await admin.rpc("seed_giveaway_entry", {
      p_giveaway_id: giveaway.id,
      p_user_id: ids.admin,
      p_created_at: entryTimes[0].toISOString(),
    });
    assert.ok(blocked.error);

    const drawn = await admin.rpc("draw_giveaway", { p_giveaway_id: giveaway.id });
    assert.equal(drawn.error, null);

    const again = await host.rpc("draw_giveaway", { p_giveaway_id: giveaway.id });
    assert.ok(again.error);
    assert.match(again.error.message, /only once/i);

    const secret = await db.query("select seed from public.giveaway_seeds where giveaway_id = $1", [giveaway.id]);
    const entries = await db.query(
      "select id from public.giveaway_entries where giveaway_id = $1 order by created_at asc, id asc",
      [giveaway.id],
    );
    const row = await db.query(
      "select revealed_seed, seed_commitment, winner_count, draw_proof from public.giveaways where id = $1",
      [giveaway.id],
    );
    const winners = await db.query(
      "select place, entry_id, entry_index from public.giveaway_winners where giveaway_id = $1 order by place",
      [giveaway.id],
    );

    const entryIds = entries.rows.map((entry) => entry.id);
    const computed = drawWinners(secret.rows[0].seed, entryIds, row.rows[0].winner_count);
    assert.equal(row.rows[0].revealed_seed, secret.rows[0].seed);
    assert.equal(row.rows[0].seed_commitment, commitmentForSeed(secret.rows[0].seed));
    assert.deepEqual(
      winners.rows.map((winner) => ({
        place: winner.place,
        entry_id: winner.entry_id,
        entry_index: winner.entry_index,
      })),
      computed,
    );
    assert.deepEqual(row.rows[0].draw_proof.entry_ids, entryIds);

    const output = execFileSync(
      process.execPath,
      [
        "scripts/verify-draw.mjs",
        "--seed",
        secret.rows[0].seed,
        "--entries",
        entryIds.join(","),
        "--winner-count",
        String(row.rows[0].winner_count),
        "--commitment",
        row.rows[0].seed_commitment,
        "--winners",
        computed.map((winner) => winner.entry_id).join(","),
      ],
      { encoding: "utf8" },
    );
    assert.match(output, /Draw check passed/);

    const winnerCount = await db.query(
      "select count(*)::int as count from public.giveaway_winners where giveaway_id = $1",
      [giveaway.id],
    );
    assert.equal(winnerCount.rows[0].count, computed.length);
  });

  test("an administrator cannot alter winners or entries", async () => {
    const giveaway = await publishDraft(host, ids.host, {
      title: "Protected entries",
      starts_at: new Date(Date.now() - 86_400_000).toISOString(),
      ends_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const entered = await entrant.rpc("enter_giveaway", { p_giveaway_id: giveaway.id });
    assert.equal(entered.error, null);

    const entryUpdate = await admin
      .from("giveaway_entries")
      .update({ created_at: new Date().toISOString() })
      .eq("giveaway_id", giveaway.id);
    assert.ok(entryUpdate.error);
    const entryDelete = await admin.from("giveaway_entries").delete().eq("giveaway_id", giveaway.id);
    assert.ok(entryDelete.error);
    const winnerInsert = await admin.from("giveaway_winners").insert({
      giveaway_id: giveaway.id,
      entry_id: randomUUID(),
      user_id: ids.admin,
      place: 1,
      entry_index: 0,
      display_name: "Chosen by admin",
    });
    assert.ok(winnerInsert.error);

    await assert.rejects(
      db.query("update public.giveaway_entries set created_at = now() where giveaway_id = $1", [giveaway.id]),
    );
    await assert.rejects(db.query("delete from public.giveaway_entries where giveaway_id = $1", [giveaway.id]));

    const remaining = await db.query("select count(*)::int as count from public.giveaway_entries where giveaway_id = $1", [
      giveaway.id,
    ]);
    assert.equal(remaining.rows[0].count, 1);
  });

  test("cancellation records a reason, keeps the entries, and the audit chain stays intact", async () => {
    const giveaway = await publishDraft(host, ids.host, {
      title: "Cancel me",
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const entered = await entrant.rpc("enter_giveaway", { p_giveaway_id: giveaway.id });
    assert.equal(entered.error, null);

    const buyerCancel = await buyer.rpc("cancel_giveaway", {
      p_giveaway_id: giveaway.id,
      p_reason: "I am not the host.",
    });
    assert.ok(buyerCancel.error);

    const reason = "Sample prize withdrawn before the draw.";
    const cancelled = await host.rpc("cancel_giveaway", {
      p_giveaway_id: giveaway.id,
      p_reason: reason,
    });
    assert.equal(cancelled.error, null);

    const row = await db.query(
      "select status, cancellation_reason from public.giveaways where id = $1",
      [giveaway.id],
    );
    assert.equal(row.rows[0].status, "cancelled");
    assert.equal(row.rows[0].cancellation_reason, reason);

    const entries = await db.query("select count(*)::int as count from public.giveaway_entries where giveaway_id = $1", [
      giveaway.id,
    ]);
    assert.equal(entries.rows[0].count, 1);

    const later = await other.rpc("enter_giveaway", { p_giveaway_id: giveaway.id });
    assert.ok(later.error);

    const audit = await db.query(
      "select actor_id, after_state->>'reason' as reason from public.audit_events where entity_id = $1 and action = 'giveaway.cancel'",
      [giveaway.id],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].actor_id, ids.host);
    assert.equal(audit.rows[0].reason, reason);

    const chain = await admin.rpc("verify_audit_chain");
    assert.equal(chain.error, null);
    assert.equal(chain.data[0].is_valid, true);
  });
});

function draftBody(hostId, overrides = {}) {
  return {
    host_id: hostId,
    title: overrides.title ?? `Sample ${randomUUID().slice(0, 8)}`,
    prize_description: "A fake prize for the automated check. It is not real.",
    eligibility_text: "Any preview account except the host.",
    cancellation_rules: "The host may cancel before the draw if the sample is withdrawn. No real prize is offered.",
    starts_at: overrides.starts_at ?? new Date(Date.now() - 60_000).toISOString(),
    ends_at: overrides.ends_at ?? new Date(Date.now() + 86_400_000).toISOString(),
    max_entries: overrides.max_entries === undefined ? null : overrides.max_entries,
    winner_count: overrides.winner_count ?? 1,
  };
}

async function createDraft(client, hostId, overrides) {
  const inserted = await client.from("giveaways").insert(draftBody(hostId, overrides)).select("id").single();
  assert.equal(inserted.error, null, inserted.error?.message);
  return inserted.data;
}

async function publishDraft(client, hostId, overrides) {
  const draft = await createDraft(client, hostId, overrides);
  const published = await client.rpc("publish_giveaway", { p_giveaway_id: draft.id });
  assert.equal(published.error, null, published.error?.message);
  return draft;
}

async function seedEntry(database, giveawayId, userId, createdAt) {
  await database.query("begin");
  try {
    await database.query("select set_config('prizespark.allow_seed', '1', true)");
    await database.query("select public.seed_giveaway_entry($1, $2, $3)", [giveawayId, userId, createdAt]);
    await database.query("commit");
  } catch (error) {
    await database.query("rollback");
    throw error;
  }
}
