import { randomUUID } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";

loadEnvFile(new URL("../.env.local", import.meta.url));

const url = required("NEXT_PUBLIC_SUPABASE_URL");
const serviceKey = required("SUPABASE_SERVICE_ROLE_KEY");
const databaseUrl = required("DATABASE_URL");

assertLoopback(url, "NEXT_PUBLIC_SUPABASE_URL");
assertLoopback(databaseUrl, "DATABASE_URL");

const FAKE_PASSWORD = "LocalPreview-Only-1";

const people = [
  {
    email: "ada.buyer@example.test",
    displayName: "Ada Buyer (fake)",
    role: "buyer",
  },
  {
    email: "ben.seller@example.test",
    displayName: "Ben Seller (fake)",
    role: "seller",
  },
  {
    email: "casey.admin@example.test",
    displayName: "Casey Admin (fake)",
    role: "admin",
  },
  {
    email: "riley.applicant@example.test",
    displayName: "Riley Applicant (fake)",
    role: "buyer",
    application: {
      businessName: "Riley Sample Shop",
      contactInfo: "riley.applicant@example.test",
      description: "A fake shop used only in the local preview. No real goods are offered.",
    },
  },
  {
    email: "morgan.brand@example.test",
    displayName: "Morgan Brand (fake)",
    role: "buyer",
    brand: {
      companyName: "Brightline Test Co.",
      website: "https://brightline.example.test",
      approve: true,
      color: [28, 159, 255],
    },
  },
  {
    email: "quinn.applicant@example.test",
    displayName: "Quinn Applicant (fake)",
    role: "buyer",
    brand: {
      companyName: "Quinn Pending Goods",
      website: "https://quinn.example.test",
      approve: false,
      color: [255, 176, 122],
    },
  },
];

const sampleListings = [
  {
    title: "Navy desk lamp",
    description: "A fake lamp for the local preview. It is not for sale and has no price.",
    category: "home",
    condition: "good",
    status: "published",
    color: [20, 48, 86],
  },
  {
    title: "Orange canvas tote",
    description: "A fake tote for the local preview. It is not for sale and has no price.",
    category: "fashion",
    condition: "new",
    status: "published",
    color: [255, 110, 26],
  },
  {
    title: "Boxed board game",
    description: "A fake draft listing. Visitors should not see this. It is not for sale.",
    category: "collectibles",
    condition: "like_new",
    status: "draft",
    color: null,
  },
  {
    title: "Blue preview headphones",
    description:
      "A fake pair of headphones for a finished sample auction where the reserve is not met. It is not for sale.",
    category: "electronics",
    condition: "good",
    status: "published",
    color: [28, 159, 255],
  },
  {
    title: "White preview kettle",
    description:
      "A fake kettle with no auction yet, so a seller can try the auction form. It is not for sale.",
    category: "home",
    condition: "new",
    status: "published",
    color: [230, 236, 244],
  },
];

const sampleAuctions = [
  {
    listingTitle: "Navy desk lamp",
    starting: 1000,
    increment: 200,
    reserve: 4000,
    ended: false,
    bids: [
      { who: "ada", amount: 1200 },
      { who: "riley", amount: 1600 },
    ],
  },
  {
    listingTitle: "Orange canvas tote",
    starting: 500,
    increment: 100,
    reserve: 1500,
    ended: true,
    bids: [
      { who: "ada", amount: 800 },
      { who: "riley", amount: 1200 },
      { who: "ada", amount: 1800 },
    ],
  },
  {
    listingTitle: "Blue preview headphones",
    starting: 1000,
    increment: 500,
    reserve: 8000,
    ended: true,
    bids: [
      { who: "riley", amount: 2000 },
      { who: "ada", amount: 3000 },
    ],
  },
];

const sampleGiveaways = [
  {
    title: "Navy mug preview draw",
    prizeDescription:
      "A fake navy mug for the local preview. It is not a real prize and cannot be claimed.",
    eligibility: "Any preview account except the host. This is not a real promotion.",
    cancellationRules:
      "The host may cancel before the draw if this sample is withdrawn. No real prize is offered, and entries stay on record.",
    starts: "now() - interval '1 day'",
    ends: "now() + interval '7 days'",
    entryAt: "now() - interval '1 hour'",
    maxEntries: 50,
    winnerCount: 1,
    color: [20, 48, 86],
  },
  {
    title: "Orange notebook preview draw",
    prizeDescription:
      "A fake orange notebook for the local preview. The draw has not run yet. It is not a real prize.",
    eligibility: "Any preview account except the host. This is not a real promotion.",
    cancellationRules:
      "The host may cancel before the draw if this sample is withdrawn. No real prize is offered, and entries stay on record.",
    starts: "now() - interval '7 days'",
    ends: "now() - interval '1 hour'",
    entryAt: "now() - interval '2 days'",
    maxEntries: 20,
    winnerCount: 1,
    color: [255, 110, 26],
  },
];

const sampleSponsoredGiveaways = [
  {
    title: "Brightline blue bottle preview",
    prizeDescription:
      "A fake blue bottle from Brightline Test Co. It is not a real prize and cannot be claimed.",
    eligibility: "Any preview account except the host. This is not a real promotion.",
    cancellationRules:
      "The host may cancel before the draw if this sample is withdrawn. No real prize is offered, and entries stay on record.",
    starts: "now() - interval '1 day'",
    ends: "now() + interval '7 days'",
    entryAt: "now() - interval '1 hour'",
    maxEntries: 40,
    winnerCount: 1,
    color: [28, 159, 255],
    draw: false,
  },
  {
    title: "Brightline orange cap preview",
    prizeDescription:
      "A fake orange cap from Brightline Test Co. The sample draw has a result. It is not a real prize.",
    eligibility: "Any preview account except the host. This is not a real promotion.",
    cancellationRules:
      "The host may cancel before the draw if this sample is withdrawn. No real prize is offered, and entries stay on record.",
    starts: "now() - interval '7 days'",
    ends: "now() - interval '1 hour'",
    entryAt: "now() - interval '2 days'",
    maxEntries: 20,
    winnerCount: 1,
    color: [255, 110, 26],
    draw: true,
  },
];

const spkBalances = [];

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const db = new pg.Client({ connectionString: databaseUrl });
await db.connect();

try {
  for (const person of people) {
    person.id = await ensureUser(person);
    if (person.role !== "buyer") {
      await assignRole(person.id, person);
    }
  }

  const applicant = people.find((person) => person.application);
  await ensureApplication(applicant.id, applicant.application);

  for (const person of people) {
    if (!person.brand) {
      continue;
    }
    const applicationId = await ensureBrandApplication(person.id, person.brand);
    await ensureBrandLogo(person.id, applicationId, person.brand.color);
    if (person.brand.approve) {
      await approveBrand(applicationId);
      person.role = "brand";
    }
  }

  const seller = people.find((person) => person.email === "ben.seller@example.test");
  for (const sample of sampleListings) {
    const listingId = await ensureListing(seller.id, sample);
    if (sample.status === "published" && sample.color) {
      await ensurePhoto(seller.id, listingId, sample.color);
    }
  }

  const ada = people.find((person) => person.email === "ada.buyer@example.test");
  const riley = people.find((person) => person.email === "riley.applicant@example.test");
  for (const sample of sampleAuctions) {
    await ensureAuction(seller.id, sample, { ada: ada.id, riley: riley.id });
  }
  for (const sample of sampleGiveaways) {
    const giveawayId = await ensureGiveaway(seller.id, sample);
    await ensureGiveawayPhoto(seller.id, giveawayId, sample.color);
    await publishGiveaway(giveawayId);
    await ensureGiveawayEntry(giveawayId, ada.id, sample.entryAt);
    await ensureGiveawayEntry(giveawayId, riley.id, sample.entryAt);
  }

  const brandHost = people.find((person) => person.email === "morgan.brand@example.test");
  for (const sample of sampleSponsoredGiveaways) {
    const giveawayId = await ensureGiveaway(brandHost.id, sample);
    await ensureGiveawayPhoto(brandHost.id, giveawayId, sample.color);
    await publishGiveaway(giveawayId);
    await ensureGiveawayEntry(giveawayId, ada.id, sample.entryAt);
    await ensureGiveawayEntry(giveawayId, riley.id, sample.entryAt);
    if (sample.draw) {
      await drawGiveaway(giveawayId, ada.id);
    }
  }

  await ensureSampleSpkRewards(people.map((person) => person.id));
} finally {
  await db.end();
}

console.log("Fake local accounts are ready. They only work on this computer.");
console.log("Password for every fake account: LocalPreview-Only-1");
for (const person of people) {
  const extra = person.application
    ? ", pending application"
    : person.brand && !person.brand.approve
      ? ", pending brand application"
      : "";
  console.log(`- ${person.email} (${person.role}${extra})`);
}
console.log("Ben also has four published sample listings and one draft. They are not for sale.");
console.log("Three of them have sample auctions: one still open, one settled with the reserve met, and one settled with the reserve not met.");
console.log("The sold auction has one simulated commission record. The reserve-not-met auction has none. Buyers pay $0 in platform fees.");
console.log("The white kettle has no auction yet. Bids are simulated.");
console.log("Ben hosts a live sample giveaway and an ended sample giveaway that is ready to draw.");
console.log("Ada and Riley each have an entry in both. These are not real prizes.");
console.log("Morgan is Brightline Test Co., a verified brand, with one live sponsored giveaway and one drawn sponsored giveaway.");
console.log("Quinn has a pending brand application. These are not real companies.");
console.log("Simulated SPK balances (test tokens only, no cash value):");
for (const row of spkBalances) {
  console.log(`- ${row.email}: ${row.balance} SPK`);
}

async function ensureUser(person) {
  const existing = await db.query("select id from auth.users where email = $1", [person.email]);
  if (existing.rows[0]) {
    return existing.rows[0].id;
  }

  const { data, error } = await admin.auth.admin.createUser({
    email: person.email,
    password: FAKE_PASSWORD,
    email_confirm: true,
    user_metadata: { display_name: person.displayName },
  });

  if (error || !data.user) {
    throw new Error(`Could not create ${person.email}: ${error?.message ?? "no user returned"}`);
  }

  return data.user.id;
}

async function ensureBrandApplication(userId, brand) {
  const existing = await db.query("select id from public.brand_applications where user_id = $1", [userId]);
  if (existing.rows[0]) {
    return existing.rows[0].id;
  }

  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_seed', '1', true)");
    const inserted = await db.query(
      `insert into public.brand_applications (user_id, company_name, website)
       values ($1, $2, $3)
       returning id`,
      [userId, brand.companyName, brand.website],
    );
    await db.query("commit");
    return inserted.rows[0].id;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function ensureBrandLogo(userId, applicationId, color) {
  const existing = await db.query("select logo_path from public.brand_applications where id = $1", [applicationId]);
  if (existing.rows[0]?.logo_path) {
    return;
  }

  const path = `${userId}/${applicationId}/logo.png`;
  const body = solidPng(64, 64, color[0], color[1], color[2]);
  const uploaded = await admin.storage.from("brand-logos").upload(path, body, {
    contentType: "image/png",
    upsert: false,
  });
  if (uploaded.error && !/already exists|duplicate/i.test(uploaded.error.message)) {
    throw new Error(`Could not store a sample brand logo: ${uploaded.error.message}`);
  }

  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_brand_logo', '1', true)");
    await db.query(
      `update public.brand_applications
       set logo_path = $2, logo_content_type = 'image/png', logo_byte_size = $3
       where id = $1 and logo_path is null`,
      [applicationId, path, body.length],
    );
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function approveBrand(applicationId) {
  const existing = await db.query("select status from public.brand_applications where id = $1", [applicationId]);
  if (existing.rows[0]?.status === "approved") {
    return;
  }

  const casey = people.find((person) => person.email === "casey.admin@example.test");
  await db.query("begin");
  try {
    await setJwt(casey.id);
    await db.query("select public.decide_brand_application($1, 'approved', '')", [applicationId]);
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function drawGiveaway(giveawayId, actorId) {
  const status = await db.query("select status from public.giveaways where id = $1", [giveawayId]);
  if (status.rows[0]?.status !== "published") {
    return;
  }

  await db.query("begin");
  try {
    await setJwt(actorId);
    await db.query("select public.draw_giveaway($1)", [giveawayId]);
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function ensureApplication(userId, application) {
  const existing = await db.query(
    "select id from public.seller_applications where user_id = $1",
    [userId],
  );
  if (existing.rows[0]) {
    return existing.rows[0].id;
  }

  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_seed', '1', true)");
    const inserted = await db.query(
      `insert into public.seller_applications (user_id, business_name, contact_info, description)
       values ($1, $2, $3, $4)
       returning id`,
      [userId, application.businessName, application.contactInfo, application.description],
    );
    await db.query("commit");
    return inserted.rows[0].id;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function ensureListing(sellerId, sample) {
  const existing = await db.query(
    "select id from public.listings where seller_id = $1 and title = $2",
    [sellerId, sample.title],
  );
  if (existing.rows[0]) {
    return existing.rows[0].id;
  }

  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_seed', '1', true)");
    const inserted = await db.query(
      `insert into public.listings (seller_id, title, description, category, condition, status)
       values ($1, $2, $3, $4, $5, $6)
       returning id`,
      [sellerId, sample.title, sample.description, sample.category, sample.condition, sample.status],
    );
    await db.query("commit");
    return inserted.rows[0].id;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function ensurePhoto(sellerId, listingId, color) {
  const existing = await db.query(
    "select id from public.listing_photos where listing_id = $1",
    [listingId],
  );
  if (existing.rows[0]) {
    return;
  }

  const path = `${sellerId}/${listingId}/${randomUUID()}.png`;
  const body = solidPng(64, 48, color[0], color[1], color[2]);
  const uploaded = await admin.storage.from("listing-photos").upload(path, body, {
    contentType: "image/png",
    upsert: false,
  });
  if (uploaded.error) {
    throw new Error(`Could not store a sample photo: ${uploaded.error.message}`);
  }

  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_seed', '1', true)");
    await db.query(
      `insert into public.listing_photos (listing_id, storage_path, content_type, byte_size)
       values ($1, $2, 'image/png', $3)`,
      [listingId, path, body.length],
    );
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

function solidPng(width, height, red, green, blue) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const index = row + 1 + x * 3;
      raw[index] = red;
      raw[index + 1] = green;
      raw[index + 2] = blue;
    }
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", pngHeader(width, height)),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function pngHeader(width, height) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return header;
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])) >>> 0);
  return Buffer.concat([length, typeBuffer, data, checksum]);
}

async function ensureGiveaway(hostId, sample) {
  const existing = await db.query(
    "select id from public.giveaways where host_id = $1 and title = $2",
    [hostId, sample.title],
  );
  if (existing.rows[0]) {
    return existing.rows[0].id;
  }

  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_seed', '1', true)");
    const inserted = await db.query(
      `insert into public.giveaways (
         host_id, title, prize_description, eligibility_text, cancellation_rules,
         starts_at, ends_at, max_entries, winner_count
       )
       values ($1, $2, $3, $4, $5, ${sample.starts}, ${sample.ends}, $6, $7)
       returning id`,
      [
        hostId,
        sample.title,
        sample.prizeDescription,
        sample.eligibility,
        sample.cancellationRules,
        sample.maxEntries,
        sample.winnerCount,
      ],
    );
    await db.query("commit");
    return inserted.rows[0].id;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function ensureGiveawayPhoto(hostId, giveawayId, color) {
  const existing = await db.query(
    "select id from public.giveaway_photos where giveaway_id = $1",
    [giveawayId],
  );
  if (existing.rows[0]) {
    return;
  }

  const status = await db.query("select status from public.giveaways where id = $1", [giveawayId]);
  if (status.rows[0]?.status !== "draft") {
    return;
  }

  const path = `${hostId}/${giveawayId}/${randomUUID()}.png`;
  const body = solidPng(64, 48, color[0], color[1], color[2]);
  const uploaded = await admin.storage.from("giveaway-photos").upload(path, body, {
    contentType: "image/png",
    upsert: false,
  });
  if (uploaded.error) {
    throw new Error(`Could not store a sample prize photo: ${uploaded.error.message}`);
  }

  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_seed', '1', true)");
    await db.query(
      `insert into public.giveaway_photos (giveaway_id, storage_path, content_type, byte_size)
       values ($1, $2, 'image/png', $3)`,
      [giveawayId, path, body.length],
    );
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function publishGiveaway(giveawayId) {
  const status = await db.query("select status from public.giveaways where id = $1", [giveawayId]);
  if (status.rows[0]?.status !== "draft") {
    return;
  }

  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_seed', '1', true)");
    await db.query("select public.publish_giveaway($1)", [giveawayId]);
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function ensureGiveawayEntry(giveawayId, userId, entryAtSql) {
  const existing = await db.query(
    "select id from public.giveaway_entries where giveaway_id = $1 and user_id = $2",
    [giveawayId, userId],
  );
  if (existing.rows[0]) {
    return;
  }

  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_seed', '1', true)");
    await db.query(
      `select public.seed_giveaway_entry($1, $2, ${entryAtSql})`,
      [giveawayId, userId],
    );
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function ensureAuction(sellerId, sample, bidders) {
  const listing = await db.query(
    "select id from public.listings where seller_id = $1 and title = $2",
    [sellerId, sample.listingTitle],
  );
  const listingId = listing.rows[0]?.id;
  if (!listingId) {
    throw new Error(`Sample listing missing: ${sample.listingTitle}`);
  }

  const existing = await db.query("select id from public.auctions where listing_id = $1", [listingId]);
  if (existing.rows[0]) {
    await ensureSampleCommission(existing.rows[0].id, sample);
    return existing.rows[0].id;
  }

  const endsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
  let auctionId;

  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_seed', '1', true)");
    await setJwt(sellerId);
    const created = await db.query(
      "select public.create_auction($1, $2, $3, $4, $5) as id",
      [listingId, sample.starting, sample.increment, endsAt, sample.reserve],
    );
    auctionId = created.rows[0].id;

    for (const bid of sample.bids) {
      await setJwt(bidders[bid.who]);
      await db.query("select public.place_bid($1, $2)", [auctionId, bid.amount]);
    }

    if (sample.ended) {
      await db.query(
        `update public.bids b
         set created_at = now() - interval '2 hours' + (s.n * interval '1 minute')
         from (
           select id, (row_number() over (order by amount_cents asc) - 1) as n
           from public.bids
           where auction_id = $1
         ) s
         where b.id = s.id`,
        [auctionId],
      );
      await db.query(
        "update public.auctions set ends_at = now() - interval '1 hour' where id = $1",
        [auctionId],
      );
      await setJwt(sellerId);
      await db.query("select public.settle_auction($1)", [auctionId]);
    }

    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }

  await ensureSampleCommission(auctionId, sample);
  return auctionId;
}

async function ensureSampleCommission(auctionId, sample) {
  const auction = await db.query(
    `select status, outcome, commission_bps, high_bid_cents
     from public.auctions
     where id = $1`,
    [auctionId],
  );
  const row = auction.rows[0];
  if (!row) {
    throw new Error(`Sample auction missing: ${sample.listingTitle}`);
  }
  if (row.commission_bps === null || row.commission_bps === undefined) {
    throw new Error(`Sample auction ${sample.listingTitle} has no locked commission rate.`);
  }

  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_seed', '1', true)");
    if (row.outcome === "won") {
      await db.query("select public.write_commission_for_auction($1)", [auctionId]);
    }

    const records = await db.query(
      `select gross_amount_cents, commission_bps, commission_amount_cents, seller_net_cents, buyer_fee_cents
       from public.commission_records
       where auction_id = $1`,
      [auctionId],
    );
    const expected = row.outcome === "won" ? 1 : 0;
    if (records.rows.length !== expected) {
      throw new Error(
        `${sample.listingTitle} should have ${expected} simulated commission record(s), found ${records.rows.length}.`,
      );
    }

    if (expected === 1) {
      const record = records.rows[0];
      const gross = Number(record.gross_amount_cents);
      const bps = Number(record.commission_bps);
      const commission = Number(record.commission_amount_cents);
      const net = Number(record.seller_net_cents);
      const expectedCommission = Math.floor((gross * bps + 5000) / 10000);
      if (
        Number(record.buyer_fee_cents) !== 0 ||
        bps !== Number(row.commission_bps) ||
        gross !== Number(row.high_bid_cents) ||
        commission !== expectedCommission ||
        gross !== commission + net
      ) {
        throw new Error(`${sample.listingTitle} commission record does not match the locked rate.`);
      }
    }

    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function ensureSampleSpkRewards(userIds) {
  await db.query("begin");
  try {
    await db.query("select set_config('prizespark.allow_seed', '1', true)");

    const entries = await db.query(
      `select e.id, e.user_id, e.giveaway_id
       from public.giveaway_entries e
       where e.user_id = any($1::uuid[])
         and not exists (
           select 1
           from public.spk_ledger_entries l
           where l.user_id = e.user_id
             and l.action_type = 'giveaway_entry'
             and l.source_id = e.id
         )`,
      [userIds],
    );
    for (const row of entries.rows) {
      await db.query("select public.issue_spk_reward($1, 'giveaway_entry', $2, $3, null)", [
        row.user_id,
        row.id,
        row.giveaway_id,
      ]);
    }

    const winners = await db.query(
      `select w.user_id, w.giveaway_id
       from public.giveaway_winners w
       where w.user_id = any($1::uuid[])
         and not exists (
           select 1
           from public.spk_ledger_entries l
           where l.user_id = w.user_id
             and l.action_type = 'giveaway_win'
             and l.source_id = w.giveaway_id
         )`,
      [userIds],
    );
    for (const row of winners.rows) {
      await db.query("select public.issue_spk_reward($1, 'giveaway_win', $2, $2, null)", [
        row.user_id,
        row.giveaway_id,
      ]);
    }

    const auctions = await db.query(
      `select a.id, a.winner_id
       from public.auctions a
       where a.outcome = 'won'
         and a.winner_id = any($1::uuid[])
         and not exists (
           select 1
           from public.spk_ledger_entries l
           where l.user_id = a.winner_id
             and l.action_type = 'auction_win'
             and l.source_id = a.id
         )`,
      [userIds],
    );
    for (const row of auctions.rows) {
      await db.query("select public.issue_spk_reward($1, 'auction_win', $2, null, $2)", [
        row.winner_id,
        row.id,
      ]);
    }

    const applications = await db.query(
      `select id, user_id from public.seller_applications
       where status = 'approved' and user_id = any($1::uuid[])
       union all
       select id, user_id from public.brand_applications
       where status = 'approved' and user_id = any($1::uuid[])`,
      [userIds],
    );
    for (const row of applications.rows) {
      await db.query("select public.issue_spk_reward($1, 'account_verified', $2, null, null)", [
        row.user_id,
        row.id,
      ]);
    }

    const directSellers = await db.query(
      `select p.id
       from public.profiles p
       where p.id = any($1::uuid[])
         and p.role = 'seller'
         and not exists (
           select 1
           from public.spk_ledger_entries l
           where l.user_id = p.id
             and l.action_type = 'account_verified'
         )`,
      [userIds],
    );
    for (const row of directSellers.rows) {
      await db.query("select public.issue_spk_reward($1, 'account_verified', $1, null, null)", [row.id]);
    }

    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }

  const balances = await db.query(
    `select p.email, coalesce(sum(l.amount), 0)::bigint as balance
     from public.profiles p
     left join public.spk_ledger_entries l on l.user_id = p.id
     where p.id = any($1::uuid[])
     group by p.email
     order by p.email`,
    [userIds],
  );
  spkBalances.splice(0, spkBalances.length, ...balances.rows);
}

async function setJwt(userId) {
  await db.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
  await db.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: userId, role: "authenticated" }),
  ]);
}

async function assignRole(userId, person) {
  const current = await db.query("select role from public.profiles where id = $1", [userId]);
  if (!current.rows[0]) {
    throw new Error(`Profile missing for ${person.email}. The sign-up trigger may have failed.`);
  }
  if (current.rows[0].role === person.role) {
    return;
  }

  await db.query("begin");
  try {
    const before = current.rows[0].role;
    await db.query("select set_config('prizespark.allow_role_change', '1', true)");
    await db.query("update public.profiles set role = $1 where id = $2", [person.role, userId]);
    await db.query("select set_config('prizespark.allow_role_change', '0', true)");
    await db.query(
      "select public.write_audit_event($1, 'role.change', 'profile', $2, $3::jsonb, $4::jsonb)",
      [
        null,
        userId,
        JSON.stringify({ role: before, email: person.email }),
        JSON.stringify({ role: person.role, email: person.email, via: "local-seed" }),
      ],
    );
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing ${name}. Run npm run env:local first.`);
  }
  return value;
}

function assertLoopback(value, name) {
  const host = hostnameOf(value);
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error(`Refusing to seed ${name} because ${host} is not this computer.`);
  }
}

function hostnameOf(value) {
  if (value.includes("://")) {
    return new URL(value).hostname;
  }
  const withoutAuth = value.replace(/^postgres(?:ql)?:\/\/(?:[^@]+@)?/, "");
  return withoutAuth.split(":")[0].split("/")[0];
}

function loadEnvFile(fileUrl) {
  const path = fileUrl.pathname;
  if (!existsSync(path)) {
    return;
  }
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const separator = trimmed.indexOf("=");
    if (separator === -1) {
      continue;
    }
    const key = trimmed.slice(0, separator);
    if (!process.env[key]) {
      process.env[key] = trimmed.slice(separator + 1);
    }
  }
}
