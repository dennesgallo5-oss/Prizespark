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
];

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

  const seller = people.find((person) => person.email === "ben.seller@example.test");
  for (const sample of sampleListings) {
    const listingId = await ensureListing(seller.id, sample);
    if (sample.status === "published" && sample.color) {
      await ensurePhoto(seller.id, listingId, sample.color);
    }
  }
} finally {
  await db.end();
}

console.log("Fake local accounts are ready. They only work on this computer.");
console.log("Password for every fake account: LocalPreview-Only-1");
for (const person of people) {
  const extra = person.application ? ", pending application" : "";
  console.log(`- ${person.email} (${person.role}${extra})`);
}
console.log("Ben also has two published sample listings and one draft. They are not for sale.");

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
