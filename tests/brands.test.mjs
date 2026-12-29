import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { commitmentForSeed, drawWinners } from "../lib/draw-algorithm.mjs";
import {
  bootstrapRole,
  connectDatabase,
  createConfirmedUser,
  loadEnv,
  serviceClient,
  signIn,
} from "./helpers.mjs";

loadEnv();

const password = "Test-only-pass-1";
const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;

const emails = {
  buyer: `brand-buyer-${stamp}@example.test`,
  seller: `brand-seller-${stamp}@example.test`,
  pending: `brand-pending-${stamp}@example.test`,
  rejected: `brand-rejected-${stamp}@example.test`,
  brand: `brand-host-${stamp}@example.test`,
  otherBrand: `brand-other-${stamp}@example.test`,
  removable: `brand-removed-${stamp}@example.test`,
  admin: `brand-admin-${stamp}@example.test`,
  entrant: `brand-entrant-${stamp}@example.test`,
};

const ids = {};
let db;
let adminApi;
let buyer;
let seller;
let pending;
let rejected;
let brand;
let otherBrand;
let removable;
let admin;
let entrant;
let brandId;
let otherBrandId;

describe("brand sponsors", { concurrency: false }, () => {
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
    seller = await signIn(emails.seller, password);
    pending = await signIn(emails.pending, password);
    rejected = await signIn(emails.rejected, password);
    brand = await signIn(emails.brand, password);
    otherBrand = await signIn(emails.otherBrand, password);
    removable = await signIn(emails.removable, password);
    admin = await signIn(emails.admin, password);
    entrant = await signIn(emails.entrant, password);

    await submitApplication(pending, ids.pending, "Pending Test Co.", "https://pending.example.test");
    const rejectedApplication = await submitApplication(
      rejected,
      ids.rejected,
      "Rejected Test Co.",
      "https://rejected.example.test",
    );
    const brandApplication = await submitApplication(
      brand,
      ids.brand,
      "Approved Test Co.",
      "https://approved.example.test",
    );
    const otherApplication = await submitApplication(
      otherBrand,
      ids.otherBrand,
      "Other Test Co.",
      "https://other.example.test",
    );
    const removableApplication = await submitApplication(
      removable,
      ids.removable,
      "Removable Test Co.",
      "https://removable.example.test",
    );

    await attachLogo(db, ids.rejected, rejectedApplication);
    await attachLogo(db, ids.brand, brandApplication);
    await attachLogo(db, ids.otherBrand, otherApplication);
    await attachLogo(db, ids.removable, removableApplication);

    const rejectedDecision = await admin.rpc("decide_brand_application", {
      application_id: rejectedApplication,
      decision: "rejected",
      reason: "Sample rejection for the automated check.",
    });
    assert.equal(rejectedDecision.error, null, rejectedDecision.error?.message);

    const approved = await admin.rpc("decide_brand_application", {
      application_id: brandApplication,
      decision: "approved",
      reason: "",
    });
    assert.equal(approved.error, null, approved.error?.message);
    brandId = await brandRowId(ids.brand);

    const otherApproved = await admin.rpc("decide_brand_application", {
      application_id: otherApplication,
      decision: "approved",
      reason: "",
    });
    assert.equal(otherApproved.error, null, otherApproved.error?.message);
    otherBrandId = await brandRowId(ids.otherBrand);

    const removableApproved = await admin.rpc("decide_brand_application", {
      application_id: removableApplication,
      decision: "approved",
      reason: "",
    });
    assert.equal(removableApproved.error, null, removableApproved.error?.message);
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

  test("an unverified buyer cannot publish a sponsored giveaway or set a sponsor", async () => {
    const plain = await buyer.from("giveaways").insert(draftBody(ids.buyer)).select("id");
    assert.ok(plain.error);

    const sponsored = await buyer
      .from("giveaways")
      .insert({ ...draftBody(ids.buyer), sponsor_brand_id: brandId })
      .select("id");
    assert.ok(sponsored.error);
    assert.match(sponsored.error.message, /verified brand|verified seller/i);
  });

  test("a pending brand application cannot publish a sponsored giveaway", async () => {
    const inserted = await pending
      .from("giveaways")
      .insert({ ...draftBody(ids.pending), sponsor_brand_id: brandId })
      .select("id");
    assert.ok(inserted.error);
    assert.match(inserted.error.message, /verified brand/i);

    const role = await db.query("select role from public.profiles where id = $1", [ids.pending]);
    assert.equal(role.rows[0].role, "buyer");
  });

  test("a rejected brand application cannot publish a sponsored giveaway or apply again", async () => {
    const inserted = await rejected.from("giveaways").insert(draftBody(ids.rejected)).select("id");
    assert.ok(inserted.error);

    const again = await rejected.from("brand_applications").insert({
      user_id: ids.rejected,
      company_name: "Rejected Test Co. Again",
      website: "https://rejected-again.example.test",
    });
    assert.ok(again.error);

    const role = await db.query("select role from public.profiles where id = $1", [ids.rejected]);
    assert.equal(role.rows[0].role, "buyer");
  });

  test("a seller cannot set a sponsor, and a brand cannot sponsor someone else's giveaway", async () => {
    const sellerGiveaway = await createDraft(seller, ids.seller, { title: "Seller giveaway" });
    const sellerRow = await db.query("select sponsor_brand_id from public.giveaways where id = $1", [
      sellerGiveaway.id,
    ]);
    assert.equal(sellerRow.rows[0].sponsor_brand_id, null);

    const stamped = await seller
      .from("giveaways")
      .update({ sponsor_brand_id: brandId })
      .eq("id", sellerGiveaway.id);
    assert.ok(stamped.error);

    const createdWithSponsor = await seller
      .from("giveaways")
      .insert({ ...draftBody(ids.seller, { title: "Seller tried to sponsor" }), sponsor_brand_id: brandId })
      .select("id");
    assert.ok(createdWithSponsor.error);
    assert.match(createdWithSponsor.error.message, /verified brand/i);

    const hijack = await brand
      .from("giveaways")
      .update({ sponsor_brand_id: brandId })
      .eq("id", sellerGiveaway.id);
    assert.ok(hijack.error);

    await assert.rejects(insertAs(ids.brand, ids.seller, brandId));

    const wrongBrand = await brand
      .from("giveaways")
      .insert({ ...draftBody(ids.brand, { title: "Wrong sponsor" }), sponsor_brand_id: otherBrandId })
      .select("id");
    assert.ok(wrongBrand.error);
    assert.match(wrongBrand.error.message, /only sponsor a giveaway it hosts|verified brand/i);
  });

  test("a verified brand's giveaway is sponsored by that brand, and the label cannot be removed", async () => {
    const draft = await createDraft(brand, ids.brand, { title: "Sponsored draft" });
    const row = await db.query("select sponsor_brand_id, host_id from public.giveaways where id = $1", [draft.id]);
    assert.equal(row.rows[0].host_id, ids.brand);
    assert.equal(row.rows[0].sponsor_brand_id, brandId);

    await assert.rejects(
      db.query("update public.giveaways set sponsor_brand_id = null where id = $1", [draft.id]),
    );
    await assert.rejects(
      db.query("update public.giveaways set sponsor_brand_id = $2 where id = $1", [draft.id, otherBrandId]),
    );

    const still = await db.query("select sponsor_brand_id from public.giveaways where id = $1", [draft.id]);
    assert.equal(still.rows[0].sponsor_brand_id, brandId);

    const created = await db.query(
      "select after_state->>'sponsor_brand_id' as sponsor_brand_id, after_state->>'sponsored' as sponsored from public.audit_events where entity_id = $1 and action = 'giveaway.create'",
      [draft.id],
    );
    assert.equal(created.rows.length, 1);
    assert.equal(created.rows[0].sponsor_brand_id, brandId);
    assert.equal(created.rows[0].sponsored, "true");
  });

  test("a removed brand cannot publish a sponsored giveaway", async () => {
    const draft = await createDraft(removable, ids.removable, { title: "Before removal" });
    const removableBrandId = await brandRowId(ids.removable);
    const linked = await db.query("select sponsor_brand_id from public.giveaways where id = $1", [draft.id]);
    assert.equal(linked.rows[0].sponsor_brand_id, removableBrandId);

    const removed = await admin.rpc("remove_brand_status", { target_user_id: ids.removable });
    assert.equal(removed.error, null, removed.error?.message);

    const role = await db.query("select role from public.profiles where id = $1", [ids.removable]);
    assert.equal(role.rows[0].role, "buyer");
    const brandRow = await db.query("select status from public.brands where id = $1", [removableBrandId]);
    assert.equal(brandRow.rows[0].status, "removed");

    const published = await removable.rpc("publish_giveaway", { p_giveaway_id: draft.id });
    assert.ok(published.error);
    assert.match(published.error.message, /verified brand/i);

    const again = await removable.from("giveaways").insert(draftBody(ids.removable)).select("id");
    assert.ok(again.error);

    const audit = await db.query(
      "select action from public.audit_events where entity_id = $1 and action = 'brand.remove'",
      [removableBrandId],
    );
    assert.equal(audit.rows.length, 1);
  });

  test("a sponsored draw uses the same tamper-proof rules, and an admin cannot change winners or entries", async () => {
    const starts = new Date(Date.now() - 3 * 86_400_000);
    const ends = new Date(Date.now() - 60_000);
    const giveaway = await publishDraft(brand, ids.brand, {
      title: "Sponsored draw",
      starts_at: starts.toISOString(),
      ends_at: ends.toISOString(),
      winner_count: 1,
      max_entries: null,
    });

    const sponsor = await db.query("select sponsor_brand_id from public.giveaways where id = $1", [giveaway.id]);
    assert.equal(sponsor.rows[0].sponsor_brand_id, brandId);

    const hidden = await adminApi.from("giveaway_seeds").select("seed").eq("giveaway_id", giveaway.id);
    assert.ok(hidden.error);
    const publicSeed = await buyer.from("giveaways").select("revealed_seed").eq("id", giveaway.id).single();
    assert.equal(publicSeed.error, null);
    assert.equal(publicSeed.data.revealed_seed, null);

    await seedEntry(db, giveaway.id, ids.entrant, new Date(starts.getTime() + 60 * 60 * 1000));
    await seedEntry(db, giveaway.id, ids.buyer, new Date(starts.getTime() + 2 * 60 * 60 * 1000));

    const drawn = await entrant.rpc("draw_giveaway", { p_giveaway_id: giveaway.id });
    assert.equal(drawn.error, null, drawn.error?.message);

    const again = await admin.rpc("draw_giveaway", { p_giveaway_id: giveaway.id });
    assert.ok(again.error);

    const secret = await db.query("select seed from public.giveaway_seeds where giveaway_id = $1", [giveaway.id]);
    const entries = await db.query(
      "select id from public.giveaway_entries where giveaway_id = $1 order by created_at asc, id asc",
      [giveaway.id],
    );
    const row = await db.query(
      "select revealed_seed, seed_commitment, winner_count from public.giveaways where id = $1",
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

    const entryUpdate = await admin.from("giveaway_entries").update({ created_at: new Date().toISOString() }).eq("giveaway_id", giveaway.id);
    assert.ok(entryUpdate.error);
    const winnerUpdate = await admin.from("giveaway_winners").update({ display_name: "Chosen by admin" }).eq("giveaway_id", giveaway.id);
    assert.ok(winnerUpdate.error);
    await assert.rejects(db.query("delete from public.giveaway_winners where giveaway_id = $1", [giveaway.id]));
    await assert.rejects(db.query("update public.giveaways set revealed_seed = repeat('ab', 32) where id = $1", [giveaway.id]));

    const audit = await db.query(
      "select after_state->>'sponsor_brand_id' as sponsor_brand_id from public.audit_events where entity_id = $1 and action = 'giveaway.draw'",
      [giveaway.id],
    );
    assert.equal(audit.rows[0].sponsor_brand_id, brandId);

    const owned = await db.query(
      "select count(*)::int as count from public.giveaways where sponsor_brand_id = $1 and host_id <> $2",
      [brandId, ids.brand],
    );
    assert.equal(owned.rows[0].count, 0);
  });

  test("an administrator can only approve or reject a brand application", async () => {
    const asked = await admin.rpc("decide_brand_application", {
      application_id: await pendingApplicationId(ids.pending),
      decision: "more_info",
      reason: "Please add a clearer company description.",
    });
    assert.ok(asked.error);
    assert.match(asked.error.message, /invalid application decision/i);

    const stillPending = await db.query(
      "select status, decision_reason from public.brand_applications where user_id = $1",
      [ids.pending],
    );
    assert.equal(stillPending.rows[0].status, "pending");
    assert.equal(stillPending.rows[0].decision_reason, null);

    const edited = await pending
      .from("brand_applications")
      .update({
        company_name: "Pending Test Co. Revised",
        website: "https://pending-revised.example.test",
        status: "pending",
      })
      .eq("user_id", ids.pending);
    assert.ok(edited.error);

    const unchanged = await db.query(
      "select company_name, website, status from public.brand_applications where user_id = $1",
      [ids.pending],
    );
    assert.equal(unchanged.rows[0].company_name, "Pending Test Co.");
    assert.equal(unchanged.rows[0].website, "https://pending.example.test");
    assert.equal(unchanged.rows[0].status, "pending");

    await assert.rejects(
      db.query("update public.brand_applications set status = 'more_info' where user_id = $1", [ids.pending]),
    );

    const moreInfoRows = await db.query(
      "select count(*)::int as count from public.brand_applications where status = 'more_info'",
    );
    assert.equal(moreInfoRows.rows[0].count, 0);
  });

  test("brand application decisions are logged and the activity chain stays intact", async () => {
    const submitted = await db.query(
      "select count(*)::int as count from public.audit_events where action = 'brand.application.submit' and after_state->>'user_id' = $1",
      [ids.brand],
    );
    assert.equal(submitted.rows[0].count, 1);

    const approved = await db.query(
      "select count(*)::int as count from public.audit_events where action = 'brand.application.approve' and after_state->>'user_id' = $1",
      [ids.brand],
    );
    assert.equal(approved.rows[0].count, 1);

    const rejectedAudit = await db.query(
      "select count(*)::int as count from public.audit_events where action = 'brand.application.reject' and after_state->>'user_id' = $1",
      [ids.rejected],
    );
    assert.equal(rejectedAudit.rows[0].count, 1);

    const directGrant = await admin.rpc("set_user_role", {
      target_user_id: ids.buyer,
      new_role: "brand",
    });
    assert.ok(directGrant.error);
    assert.match(directGrant.error.message, /brand application/i);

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

async function pendingApplicationId(userId) {
  const row = await db.query("select id from public.brand_applications where user_id = $1", [userId]);
  assert.ok(row.rows[0], "pending brand application missing");
  return row.rows[0].id;
}

async function submitApplication(client, userId, companyName, website) {
  const inserted = await client
    .from("brand_applications")
    .insert({ user_id: userId, company_name: companyName, website })
    .select("id")
    .single();
  assert.equal(inserted.error, null, inserted.error?.message);
  return inserted.data.id;
}

async function attachLogo(database, userId, applicationId) {
  const path = `${userId}/${applicationId}/logo.png`;
  await database.query("begin");
  try {
    await database.query("select set_config('prizespark.allow_brand_logo', '1', true)");
    await database.query(
      `update public.brand_applications
       set logo_path = $2, logo_content_type = 'image/png', logo_byte_size = 68
       where id = $1`,
      [applicationId, path],
    );
    await database.query("commit");
  } catch (error) {
    await database.query("rollback");
    throw error;
  }
}

async function brandRowId(userId) {
  const row = await db.query("select id from public.brands where user_id = $1", [userId]);
  assert.ok(row.rows[0], "brand row missing");
  return row.rows[0].id;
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

async function insertAs(actorId, hostId, sponsorId) {
  await db.query("begin");
  try {
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [actorId]);
    await db.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: actorId, role: "authenticated" }),
    ]);
    await db.query(
      `insert into public.giveaways (
         host_id, sponsor_brand_id, title, prize_description, eligibility_text, cancellation_rules,
         starts_at, ends_at, winner_count
       )
       values ($1, $2, 'Cross host', 'A fake prize.', 'Preview accounts.', 'Cancel before the draw. No real prize.', now() - interval '1 hour', now() + interval '1 day', 1)`,
      [hostId, sponsorId],
    );
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}
