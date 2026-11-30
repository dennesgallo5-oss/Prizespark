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
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const emails = {
  buyer: `buyer-${stamp}@example.test`,
  sellerA: `seller-a-${stamp}@example.test`,
  sellerB: `seller-b-${stamp}@example.test`,
  admin: `admin-${stamp}@example.test`,
  rejected: `rejected-${stamp}@example.test`,
  needsInfo: `info-${stamp}@example.test`,
  approved: `approved-${stamp}@example.test`,
  selfReview: `self-${stamp}@example.test`,
  demoted: `demoted-${stamp}@example.test`,
};

const ids = {};
let db;
let adminApi;
let buyer;
let sellerA;
let sellerB;
let admin;
let rejectedUser;
let needsInfoUser;
let approvedUser;
let selfReview;
let demoted;

describe("seller applications, listings, and photos", { concurrency: false }, () => {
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
    await bootstrapRole(db, ids.sellerA, "seller");
    await bootstrapRole(db, ids.sellerB, "seller");
    await bootstrapRole(db, ids.demoted, "seller");

    buyer = await signIn(emails.buyer, password);
    sellerA = await signIn(emails.sellerA, password);
    sellerB = await signIn(emails.sellerB, password);
    admin = await signIn(emails.admin, password);
    rejectedUser = await signIn(emails.rejected, password);
    needsInfoUser = await signIn(emails.needsInfo, password);
    approvedUser = await signIn(emails.approved, password);
    selfReview = await signIn(emails.selfReview, password);
    demoted = await signIn(emails.demoted, password);
  });

  after(async () => {
    for (const id of Object.values(ids)) {
      await adminApi.auth.admin.deleteUser(id);
    }
    await db.end();
  });

  test("an unverified buyer cannot create or publish a listing", async () => {
    const published = await buyer.from("listings").insert(listingBody(ids.buyer, "published"));
    assert.ok(published.error, "publishing as a buyer should be rejected");

    const draft = await buyer.from("listings").insert(listingBody(ids.buyer, "draft"));
    assert.ok(draft.error, "a buyer should not be able to save a listing");

    const rows = await db.query("select id from public.listings where seller_id = $1", [ids.buyer]);
    assert.equal(rows.rows.length, 0);
  });

  test("a seller can publish and unpublish, and each change is logged", async () => {
    const created = await sellerA.from("listings").insert(listingBody(ids.sellerA, "draft")).select("id, status").single();
    assert.equal(created.error, null);
    assert.equal(created.data.status, "draft");
    const listingId = created.data.id;

    const anon = publicClient();
    const hidden = await anon.from("listings").select("id").eq("id", listingId);
    assert.equal(hidden.error, null);
    assert.equal(hidden.data.length, 0);

    const published = await sellerA
      .from("listings")
      .update({ status: "published" })
      .eq("id", listingId)
      .select("status")
      .single();
    assert.equal(published.error, null);
    assert.equal(published.data.status, "published");

    const visible = await anon.from("listings").select("id, status").eq("id", listingId);
    assert.equal(visible.error, null);
    assert.equal(visible.data.length, 1);
    assert.equal(visible.data[0].status, "published");

    const publishAudit = await db.query(
      "select actor_id, action from public.audit_events where entity_id = $1 and action = 'listing.publish'",
      [listingId],
    );
    assert.equal(publishAudit.rows.length, 1);
    assert.equal(publishAudit.rows[0].actor_id, ids.sellerA);

    const unpublished = await sellerA
      .from("listings")
      .update({ status: "draft" })
      .eq("id", listingId)
      .select("status")
      .single();
    assert.equal(unpublished.error, null);
    assert.equal(unpublished.data.status, "draft");

    const hiddenAgain = await anon.from("listings").select("id").eq("id", listingId);
    assert.equal(hiddenAgain.data.length, 0);

    const unpublishAudit = await db.query(
      "select actor_id from public.audit_events where entity_id = $1 and action = 'listing.unpublish'",
      [listingId],
    );
    assert.equal(unpublishAudit.rows.length, 1);
    assert.equal(unpublishAudit.rows[0].actor_id, ids.sellerA);

    const chain = await admin.rpc("verify_audit_chain");
    assert.equal(chain.error, null);
    assert.equal(chain.data[0].is_valid, true);
  });

  test("a seller cannot edit another seller's listing", async () => {
    const owned = await sellerB.from("listings").insert(listingBody(ids.sellerB, "draft", "Seller B item")).select("id").single();
    assert.equal(owned.error, null);

    const tamper = await sellerA
      .from("listings")
      .update({ title: "Taken over", status: "published" })
      .eq("id", owned.data.id);
    assert.equal(tamper.error, null);

    const row = await db.query("select title, status, seller_id from public.listings where id = $1", [owned.data.id]);
    assert.equal(row.rows[0].title, "Seller B item");
    assert.equal(row.rows[0].status, "draft");
    assert.equal(row.rows[0].seller_id, ids.sellerB);

    const foreignInsert = await sellerA.from("listings").insert(listingBody(ids.sellerB, "published", "Not mine"));
    assert.ok(foreignInsert.error);
  });

  test("a seller who is changed back to a buyer cannot publish", async () => {
    const created = await demoted
      .from("listings")
      .insert(listingBody(ids.demoted, "draft", "Demoted draft"))
      .select("id")
      .single();
    assert.equal(created.error, null);

    await bootstrapRole(db, ids.demoted, "buyer");

    const attempt = await demoted
      .from("listings")
      .update({ title: "Should not stick", status: "published" })
      .eq("id", created.data.id);

    const row = await db.query("select title, status from public.listings where id = $1", [created.data.id]);
    assert.equal(row.rows[0].status, "draft");
    assert.equal(row.rows[0].title, "Demoted draft");
    assert.ok(attempt.error || row.rows[0].status === "draft");
  });

  test("only an administrator can approve or reject, and a reason is required to reject", async () => {
    const applicationId = await submitApplication(rejectedUser, ids.rejected, "Reject Shop");

    const buyerDecision = await buyer.rpc("decide_seller_application", {
      application_id: applicationId,
      decision: "rejected",
      reason: "No",
    });
    assert.ok(buyerDecision.error);
    assert.match(buyerDecision.error.message, /only an admin/i);

    const sellerDecision = await sellerA.rpc("decide_seller_application", {
      application_id: applicationId,
      decision: "approved",
      reason: "",
    });
    assert.ok(sellerDecision.error);
    assert.match(sellerDecision.error.message, /only an admin/i);

    const missingReason = await admin.rpc("decide_seller_application", {
      application_id: applicationId,
      decision: "rejected",
      reason: "   ",
    });
    assert.ok(missingReason.error);
    assert.match(missingReason.error.message, /reason is required/i);

    const direct = await admin
      .from("seller_applications")
      .update({ status: "approved" })
      .eq("id", applicationId);
    assert.equal(direct.error, null);
    const stillPending = await db.query("select status from public.seller_applications where id = $1", [applicationId]);
    assert.equal(stillPending.rows[0].status, "pending");

    const rejected = await admin.rpc("decide_seller_application", {
      application_id: applicationId,
      decision: "rejected",
      reason: "The description was not enough for this preview.",
    });
    assert.equal(rejected.error, null);

    const row = await db.query(
      "select status, decision_reason, decided_by from public.seller_applications where id = $1",
      [applicationId],
    );
    assert.equal(row.rows[0].status, "rejected");
    assert.equal(row.rows[0].decision_reason, "The description was not enough for this preview.");
    assert.equal(row.rows[0].decided_by, ids.admin);

    const audit = await db.query(
      "select actor_id, action, after_state->>'reason' as reason from public.audit_events where entity_id = $1 and action = 'application.reject'",
      [applicationId],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].actor_id, ids.admin);
    assert.match(audit.rows[0].reason, /not enough/);

    const role = await db.query("select role from public.profiles where id = $1", [ids.rejected]);
    assert.equal(role.rows[0].role, "buyer");
  });

  test("a user cannot approve their own application", async () => {
    const applicationId = await submitApplication(selfReview, ids.selfReview, "Own Shop");
    await bootstrapRole(db, ids.selfReview, "admin");

    const own = await selfReview.rpc("decide_seller_application", {
      application_id: applicationId,
      decision: "approved",
      reason: "",
    });
    assert.ok(own.error);
    assert.match(own.error.message, /own application/i);

    const row = await db.query("select status from public.seller_applications where id = $1", [applicationId]);
    assert.equal(row.rows[0].status, "pending");

    const closed = await admin.rpc("decide_seller_application", {
      application_id: applicationId,
      decision: "rejected",
      reason: "Closed by the other administrator.",
    });
    assert.equal(closed.error, null);
  });

  test("more information can be requested, and the applicant can resubmit only then", async () => {
    const applicationId = await submitApplication(needsInfoUser, ids.needsInfo, "Info Shop");

    const asked = await admin.rpc("decide_seller_application", {
      application_id: applicationId,
      decision: "more_info",
      reason: "Add a clearer description of what you would list.",
    });
    assert.equal(asked.error, null);

    const blocked = await needsInfoUser
      .from("seller_applications")
      .update({
        business_name: "Info Shop",
        contact_info: emails.needsInfo,
        description: "Trying to approve myself.",
        status: "approved",
      })
      .eq("id", applicationId);
    assert.ok(blocked.error);

    const resubmitted = await needsInfoUser
      .from("seller_applications")
      .update({
        business_name: "Info Shop Revised",
        contact_info: emails.needsInfo,
        description: "I would list sample home goods in this preview only.",
        status: "pending",
      })
      .eq("id", applicationId);
    assert.equal(resubmitted.error, null);

    const row = await db.query(
      "select status, business_name, decision_reason from public.seller_applications where id = $1",
      [applicationId],
    );
    assert.equal(row.rows[0].status, "pending");
    assert.equal(row.rows[0].business_name, "Info Shop Revised");
    assert.equal(row.rows[0].decision_reason, null);

    const secondEdit = await needsInfoUser
      .from("seller_applications")
      .update({
        business_name: "Should stay",
        contact_info: emails.needsInfo,
        description: "Another edit while pending.",
        status: "pending",
      })
      .eq("id", applicationId);
    assert.ok(secondEdit.error);

    const unchanged = await db.query("select business_name from public.seller_applications where id = $1", [applicationId]);
    assert.equal(unchanged.rows[0].business_name, "Info Shop Revised");

    const audit = await db.query(
      "select actor_id from public.audit_events where entity_id = $1 and action = 'application.moreinfo'",
      [applicationId],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].actor_id, ids.admin);
  });

  test("approval sets the role to seller through the admin path and then publishing works", async () => {
    const beforePublish = await approvedUser.from("listings").insert(listingBody(ids.approved, "published", "Too soon"));
    assert.ok(beforePublish.error);

    const applicationId = await submitApplication(approvedUser, ids.approved, "Approved Shop");
    const decided = await admin.rpc("decide_seller_application", {
      application_id: applicationId,
      decision: "approved",
      reason: "",
    });
    assert.equal(decided.error, null);

    const profile = await db.query("select role from public.profiles where id = $1", [ids.approved]);
    assert.equal(profile.rows[0].role, "seller");

    const decisionAudit = await db.query(
      "select actor_id from public.audit_events where entity_id = $1 and action = 'application.approve'",
      [applicationId],
    );
    assert.equal(decisionAudit.rows.length, 1);
    assert.equal(decisionAudit.rows[0].actor_id, ids.admin);

    const roleAudit = await db.query(
      "select actor_id, after_state->>'role' as role from public.audit_events where entity_id = $1 and action = 'role.change' order by chain_position desc limit 1",
      [ids.approved],
    );
    assert.equal(roleAudit.rows.length, 1);
    assert.equal(roleAudit.rows[0].actor_id, ids.admin);
    assert.equal(roleAudit.rows[0].role, "seller");

    const published = await approvedUser
      .from("listings")
      .insert(listingBody(ids.approved, "published", "Now allowed"))
      .select("id, status")
      .single();
    assert.equal(published.error, null);
    assert.equal(published.data.status, "published");
  });

  test("anonymous visitors and buyers see only published listings", async () => {
    const draft = await sellerA.from("listings").insert(listingBody(ids.sellerA, "draft", "Hidden draft")).select("id").single();
    const published = await sellerA
      .from("listings")
      .insert(listingBody(ids.sellerA, "published", "Visible item"))
      .select("id")
      .single();
    assert.equal(draft.error, null);
    assert.equal(published.error, null);

    for (const client of [publicClient(), buyer]) {
      const rows = await client.from("listings").select("id, status");
      assert.equal(rows.error, null);
      assert.equal(rows.data.every((row) => row.status === "published"), true);
      assert.equal(rows.data.some((row) => row.id === draft.data.id), false);
      assert.equal(rows.data.some((row) => row.id === published.data.id), true);

      const photos = await client.from("listing_photos").select("listing_id").eq("listing_id", draft.data.id);
      assert.equal(photos.error, null);
      assert.equal(photos.data.length, 0);
    }
  });

  test("bad file types and oversized photos are rejected, and sellers cannot write another seller's folder", async () => {
    const listing = await sellerA
      .from("listings")
      .insert(listingBody(ids.sellerA, "published", "Photo item"))
      .select("id")
      .single();
    assert.equal(listing.error, null);
    const listingId = listing.data.id;
    const ownPath = `${ids.sellerA}/${listingId}/${randomUUID()}.png`;

    const good = await sellerA.storage.from("listing-photos").upload(ownPath, png, {
      contentType: "image/png",
      upsert: false,
    });
    assert.equal(good.error, null);

    const textFile = await sellerA.storage.from("listing-photos").upload(
      `${ids.sellerA}/${listingId}/${randomUUID()}.txt`,
      Buffer.from("not an image"),
      { contentType: "text/plain", upsert: false },
    );
    assert.ok(textFile.error, "a text file should be rejected");

    const pdf = await sellerA.storage.from("listing-photos").upload(
      `${ids.sellerA}/${listingId}/${randomUUID()}.pdf`,
      Buffer.from("%PDF-1.4 fake"),
      { contentType: "application/pdf", upsert: false },
    );
    assert.ok(pdf.error, "a PDF should be rejected");

    const oversized = await sellerA.storage.from("listing-photos").upload(
      `${ids.sellerA}/${listingId}/${randomUUID()}.jpg`,
      Buffer.alloc(5 * 1024 * 1024 + 1, 7),
      { contentType: "image/jpeg", upsert: false },
    );
    assert.ok(oversized.error, "a photo over 5 MB should be rejected");

    const otherFolder = await sellerA.storage.from("listing-photos").upload(
      `${ids.sellerB}/${listingId}/${randomUUID()}.png`,
      png,
      { contentType: "image/png", upsert: false },
    );
    assert.ok(otherFolder.error, "a seller cannot upload into another seller's folder");

    const buyerUpload = await buyer.storage.from("listing-photos").upload(
      `${ids.buyer}/${listingId}/${randomUUID()}.png`,
      png,
      { contentType: "image/png", upsert: false },
    );
    assert.ok(buyerUpload.error);

    const badRow = await sellerA.from("listing_photos").insert({
      listing_id: listingId,
      storage_path: `${ids.sellerA}/${listingId}/notes.txt`,
      content_type: "text/plain",
      byte_size: 12,
    });
    assert.ok(badRow.error);

    const hugeRow = await sellerA.from("listing_photos").insert({
      listing_id: listingId,
      storage_path: `${ids.sellerA}/${listingId}/${randomUUID()}.png`,
      content_type: "image/png",
      byte_size: 5 * 1024 * 1024 + 1,
    });
    assert.ok(hugeRow.error);

    const otherRow = await sellerB.from("listing_photos").insert({
      listing_id: listingId,
      storage_path: `${ids.sellerB}/${listingId}/${randomUUID()}.png`,
      content_type: "image/png",
      byte_size: png.length,
    });
    assert.ok(otherRow.error);

    const saved = await sellerA.from("listing_photos").insert({
      listing_id: listingId,
      storage_path: ownPath,
      content_type: "image/png",
      byte_size: png.length,
    });
    assert.equal(saved.error, null);

    const anon = publicClient();
    const signed = await anon.storage.from("listing-photos").createSignedUrl(ownPath, 60);
    assert.equal(signed.error, null);
    assert.ok(signed.data?.signedUrl);

    const draft = await sellerA.from("listings").insert(listingBody(ids.sellerA, "draft", "Draft photo item")).select("id").single();
    const draftPath = `${ids.sellerA}/${draft.data.id}/${randomUUID()}.png`;
    const draftUpload = await sellerA.storage.from("listing-photos").upload(draftPath, png, {
      contentType: "image/png",
      upsert: false,
    });
    assert.equal(draftUpload.error, null);
    const draftSigned = await anon.storage.from("listing-photos").createSignedUrl(draftPath, 60);
    assert.ok(draftSigned.error || !draftSigned.data?.signedUrl);
  });

  test("the activity log stays intact after application decisions and listing changes", async () => {
    const chain = await admin.rpc("verify_audit_chain");
    assert.equal(chain.error, null);
    assert.equal(chain.data[0].is_valid, true);
    assert.ok(Number(chain.data[0].checked_count) > 0);

    const actions = await db.query(
      "select action from public.audit_events where action in ('application.approve', 'application.reject', 'application.moreinfo', 'listing.publish', 'listing.unpublish')",
    );
    const names = new Set(actions.rows.map((row) => row.action));
    for (const name of [
      "application.approve",
      "application.reject",
      "application.moreinfo",
      "listing.publish",
      "listing.unpublish",
    ]) {
      assert.equal(names.has(name), true, `missing ${name}`);
    }
  });
});

function listingBody(sellerId, status, title = "Preview lamp") {
  return {
    seller_id: sellerId,
    title,
    description: "A fake item used only by the automated check. It has no price.",
    category: "home",
    condition: "good",
    status,
  };
}

async function submitApplication(client, userId, businessName) {
  const inserted = await client
    .from("seller_applications")
    .insert({
      user_id: userId,
      business_name: businessName,
      contact_info: `${businessName.replaceAll(" ", ".").toLowerCase()}@example.test`,
      description: "A fake application used only by the automated check.",
    })
    .select("id")
    .single();
  assert.equal(inserted.error, null, inserted.error?.message);
  return inserted.data.id;
}
