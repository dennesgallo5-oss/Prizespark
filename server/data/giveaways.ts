import "server-only";

import { connection } from "next/server";
import { asGiveaway } from "@/lib/giveaway";
import type { BrandSponsorView, Giveaway, GiveawayPhoto, ListingPhotoView } from "@/lib/types";
import { createClient } from "@/lib/supabase/server";
import { loadBrandsById } from "@/server/data/brands";

const GIVEAWAY_COLUMNS =
  "id, host_id, sponsor_brand_id, title, prize_description, eligibility_text, cancellation_rules, starts_at, ends_at, max_entries, winner_count, selection_method, status, seed_commitment, revealed_seed, draw_proof, published_at, drawn_at, cancelled_at, cancellation_reason, cancelled_by, created_at, updated_at";

const PHOTO_COLUMNS = "id, giveaway_id, storage_path, content_type, byte_size, created_at";

const SIGNED_URL_SECONDS = 60 * 60;

export type GiveawayHost = {
  displayName: string;
  verified: boolean;
};

export type GiveawayWithPhotos = Giveaway & {
  photos: ListingPhotoView[];
  entryCount: number;
  host: GiveawayHost | null;
  sponsor: BrandSponsorView | null;
};

export type MyEntryView = {
  entryId: string;
  createdAt: string;
  place: number | null;
  giveaway: Giveaway;
  sponsor: BrandSponsorView | null;
};

async function signPhotoPaths(photos: GiveawayPhoto[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  if (photos.length === 0) {
    return urls;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.storage.from("giveaway-photos").createSignedUrls(
    photos.map((photo) => photo.storage_path),
    SIGNED_URL_SECONDS,
  );

  if (error || !data) {
    return urls;
  }

  for (const row of data) {
    if (row.path && row.signedUrl && !row.error) {
      urls.set(row.path, row.signedUrl);
    }
  }

  return urls;
}

async function entryCounts(ids: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (ids.length === 0) {
    return counts;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("giveaway_entry_counts", { p_ids: ids });
  if (error) {
    throw new Error("Could not load entry counts.");
  }

  for (const row of (data ?? []) as { giveaway_id: string; entry_count: number }[]) {
    counts.set(row.giveaway_id, row.entry_count);
  }
  return counts;
}

async function publicHost(id: string): Promise<GiveawayHost | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("giveaway_public_host", { p_giveaway_id: id });
  if (error) {
    throw new Error("Could not load the host.");
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row.display_name !== "string") {
    return null;
  }
  return { displayName: row.display_name, verified: Boolean(row.verified) };
}

async function attachPhotos(giveaways: Giveaway[]): Promise<Map<string, ListingPhotoView[]>> {
  const byGiveaway = new Map<string, ListingPhotoView[]>();
  if (giveaways.length === 0) {
    return byGiveaway;
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("giveaway_photos")
    .select(PHOTO_COLUMNS)
    .in(
      "giveaway_id",
      giveaways.map((giveaway) => giveaway.id),
    )
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error("Could not load prize photos.");
  }

  const photos = (data ?? []) as GiveawayPhoto[];
  const urls = await signPhotoPaths(photos);
  for (const photo of photos) {
    const views = byGiveaway.get(photo.giveaway_id) ?? [];
    views.push({ id: photo.id, url: urls.get(photo.storage_path) ?? null });
    byGiveaway.set(photo.giveaway_id, views);
  }
  return byGiveaway;
}

async function hydrate(
  rows: Giveaway[],
  hosts: Map<string, GiveawayHost | null>,
): Promise<GiveawayWithPhotos[]> {
  const giveaways = rows.flatMap((row) => {
    const giveaway = asGiveaway(row);
    return giveaway ? [giveaway] : [];
  });
  const [photos, counts] = await Promise.all([
    attachPhotos(giveaways),
    entryCounts(giveaways.map((giveaway) => giveaway.id)),
  ]);

  const sponsors = await loadBrandsById(
    giveaways.flatMap((giveaway) => (giveaway.sponsor_brand_id ? [giveaway.sponsor_brand_id] : [])),
  );

  return giveaways.map((giveaway) => ({
    ...giveaway,
    photos: photos.get(giveaway.id) ?? [],
    entryCount: counts.get(giveaway.id) ?? 0,
    host: hosts.get(giveaway.id) ?? null,
    sponsor: giveaway.sponsor_brand_id ? (sponsors.get(giveaway.sponsor_brand_id) ?? null) : null,
  }));
}

function rowsOf(data: Giveaway[] | null): Giveaway[] {
  return data ?? [];
}

export async function listBrandGiveaways(
  brandId: string,
  includeDrafts: boolean,
): Promise<GiveawayWithPhotos[]> {
  await connection();
  const supabase = await createClient();
  let query = supabase.from("giveaways").select(GIVEAWAY_COLUMNS).eq("sponsor_brand_id", brandId);
  if (!includeDrafts) {
    query = query.neq("status", "draft");
  }

  const { data, error } = await query.order("created_at", { ascending: false }).limit(100);
  if (error) {
    throw new Error("Could not load sponsored giveaways.");
  }

  const rows = rowsOf(data as Giveaway[] | null);
  const hosts = new Map<string, GiveawayHost | null>();
  if (includeDrafts) {
    return hydrate(rows, hosts);
  }
  await Promise.all(
    rows.map(async (row) => {
      hosts.set(row.id, await publicHost(row.id));
    }),
  );
  return hydrate(rows, hosts);
}

export async function listPublicGiveaways(): Promise<GiveawayWithPhotos[]> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("giveaways")
    .select(GIVEAWAY_COLUMNS)
    .neq("status", "draft")
    .order("published_at", { ascending: false })
    .limit(100);

  if (error) {
    throw new Error("Could not load giveaways.");
  }

  const rows = rowsOf(data as Giveaway[] | null);
  const hosts = new Map<string, GiveawayHost | null>();
  await Promise.all(
    rows.map(async (row) => {
      hosts.set(row.id, await publicHost(row.id));
    }),
  );
  return hydrate(rows, hosts);
}

export async function getPublicGiveaway(id: string): Promise<GiveawayWithPhotos | null> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("giveaways")
    .select(GIVEAWAY_COLUMNS)
    .eq("id", id)
    .neq("status", "draft")
    .maybeSingle();

  if (error) {
    throw new Error("Could not load that giveaway.");
  }
  if (!data) {
    return null;
  }

  const hosts = new Map<string, GiveawayHost | null>([[id, await publicHost(id)]]);
  const [giveaway] = await hydrate([data as Giveaway], hosts);
  return giveaway ?? null;
}

export async function listHostGiveaways(hostId: string): Promise<GiveawayWithPhotos[]> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("giveaways")
    .select(GIVEAWAY_COLUMNS)
    .eq("host_id", hostId)
    .order("updated_at", { ascending: false })
    .limit(100);

  if (error) {
    throw new Error("Could not load your giveaways.");
  }

  const rows = rowsOf(data as Giveaway[] | null);
  const hosts = new Map<string, GiveawayHost | null>();
  return hydrate(rows, hosts);
}

export async function getHostGiveaway(id: string, hostId: string): Promise<GiveawayWithPhotos | null> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("giveaways")
    .select(GIVEAWAY_COLUMNS)
    .eq("id", id)
    .eq("host_id", hostId)
    .maybeSingle();

  if (error) {
    throw new Error("Could not load that giveaway.");
  }
  if (!data) {
    return null;
  }

  const [giveaway] = await hydrate([data as Giveaway], new Map());
  return giveaway ?? null;
}

export async function listAdminGiveaways(): Promise<GiveawayWithPhotos[]> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("giveaways")
    .select(GIVEAWAY_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) {
    throw new Error("Could not load giveaways.");
  }

  const rows = rowsOf(data as Giveaway[] | null);
  const hostIds = [...new Set(rows.map((row) => row.host_id))];
  const profiles = hostIds.length
    ? await supabase.from("profiles").select("id, display_name, role").in("id", hostIds)
    : { data: [], error: null };

  if (profiles.error) {
    throw new Error("Could not load hosts.");
  }

  const byUser = new Map(
    (profiles.data ?? []).map((profile) => [
      profile.id as string,
      {
        displayName: profile.display_name as string,
        verified: profile.role === "seller",
      } satisfies GiveawayHost,
    ]),
  );
  const hosts = new Map<string, GiveawayHost | null>();
  for (const row of rows) {
    hosts.set(row.id, byUser.get(row.host_id) ?? null);
  }
  return hydrate(rows, hosts);
}

export async function getAdminGiveaway(id: string): Promise<GiveawayWithPhotos | null> {
  await connection();
  const giveaways = await listAdminGiveaways();
  return giveaways.find((giveaway) => giveaway.id === id) ?? null;
}

export async function userHasEntry(giveawayId: string, userId: string): Promise<boolean> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("giveaway_entries")
    .select("id")
    .eq("giveaway_id", giveawayId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw new Error("Could not check your entry.");
  }
  return Boolean(data);
}

export async function listMyEntries(userId: string): Promise<MyEntryView[]> {
  await connection();
  const supabase = await createClient();
  const entries = await supabase
    .from("giveaway_entries")
    .select("id, giveaway_id, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (entries.error) {
    throw new Error("Could not load your entries.");
  }

  const rows = entries.data ?? [];
  if (rows.length === 0) {
    return [];
  }

  const ids = rows.map((row) => row.giveaway_id as string);
  const giveaways = await supabase.from("giveaways").select(GIVEAWAY_COLUMNS).in("id", ids);
  if (giveaways.error) {
    throw new Error("Could not load your entries.");
  }

  const winners = await supabase
    .from("giveaway_winners")
    .select("giveaway_id, place, user_id")
    .eq("user_id", userId);

  if (winners.error) {
    throw new Error("Could not load your entries.");
  }

  const byId = new Map<string, Giveaway>();
  for (const row of (giveaways.data ?? []) as Giveaway[]) {
    const giveaway = asGiveaway(row);
    if (giveaway) {
      byId.set(giveaway.id, giveaway);
    }
  }

  const placeByGiveaway = new Map<string, number>();
  for (const winner of winners.data ?? []) {
    placeByGiveaway.set(winner.giveaway_id as string, winner.place as number);
  }

  const sponsors = await loadBrandsById(
    [...byId.values()].flatMap((giveaway) => (giveaway.sponsor_brand_id ? [giveaway.sponsor_brand_id] : [])),
  );

  return rows.flatMap((row) => {
    const giveaway = byId.get(row.giveaway_id as string);
    if (!giveaway) {
      return [];
    }
    return [
      {
        entryId: row.id as string,
        createdAt: row.created_at as string,
        place: placeByGiveaway.get(giveaway.id) ?? null,
        giveaway,
        sponsor: giveaway.sponsor_brand_id ? (sponsors.get(giveaway.sponsor_brand_id) ?? null) : null,
      },
    ];
  });
}
