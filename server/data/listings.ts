import "server-only";

import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  isListingCategory,
  isListingCondition,
  type Listing,
  type ListingPhoto,
  type ListingPhotoView,
} from "@/lib/types";

const LISTING_COLUMNS =
  "id, seller_id, title, description, category, condition, status, published_at, created_at, updated_at";

const PHOTO_COLUMNS = "id, listing_id, storage_path, content_type, byte_size, created_at";

const SIGNED_URL_SECONDS = 60 * 60;

export type ListingWithPhotos = Listing & {
  photos: ListingPhotoView[];
};

function asListing(row: Listing): Listing | null {
  if (!isListingCategory(row.category) || !isListingCondition(row.condition)) {
    return null;
  }
  if (row.status !== "draft" && row.status !== "published") {
    return null;
  }
  return row;
}

async function signPhotoPaths(
  photos: ListingPhoto[],
): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  if (photos.length === 0) {
    return urls;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.storage
    .from("listing-photos")
    .createSignedUrls(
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

async function attachPhotos(listings: Listing[]): Promise<ListingWithPhotos[]> {
  if (listings.length === 0) {
    return [];
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("listing_photos")
    .select(PHOTO_COLUMNS)
    .in(
      "listing_id",
      listings.map((listing) => listing.id),
    )
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error("Could not load listing photos.");
  }

  const photos = (data ?? []) as ListingPhoto[];
  const urls = await signPhotoPaths(photos);
  const byListing = new Map<string, ListingPhotoView[]>();

  for (const photo of photos) {
    const views = byListing.get(photo.listing_id) ?? [];
    views.push({ id: photo.id, url: urls.get(photo.storage_path) ?? null });
    byListing.set(photo.listing_id, views);
  }

  return listings.map((listing) => ({
    ...listing,
    photos: byListing.get(listing.id) ?? [],
  }));
}

export async function listPublishedListings(): Promise<ListingWithPhotos[]> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("listings")
    .select(LISTING_COLUMNS)
    .eq("status", "published")
    .order("published_at", { ascending: false })
    .limit(100);

  if (error) {
    throw new Error("Could not load listings.");
  }

  const listings = (data as Listing[]).flatMap((row) => {
    const listing = asListing(row);
    return listing ? [listing] : [];
  });

  return attachPhotos(listings);
}

export async function getPublishedListing(id: string): Promise<ListingWithPhotos | null> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("listings")
    .select(LISTING_COLUMNS)
    .eq("id", id)
    .eq("status", "published")
    .maybeSingle();

  if (error) {
    throw new Error("Could not load that listing.");
  }

  if (!data) {
    return null;
  }

  const listing = asListing(data as Listing);
  if (!listing) {
    return null;
  }

  const [withPhotos] = await attachPhotos([listing]);
  return withPhotos ?? null;
}

export async function listOwnListings(sellerId: string): Promise<ListingWithPhotos[]> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("listings")
    .select(LISTING_COLUMNS)
    .eq("seller_id", sellerId)
    .order("updated_at", { ascending: false })
    .limit(100);

  if (error) {
    throw new Error("Could not load your listings.");
  }

  const listings = (data as Listing[]).flatMap((row) => {
    const listing = asListing(row);
    return listing ? [listing] : [];
  });

  return attachPhotos(listings);
}

export async function getOwnListing(id: string, sellerId: string): Promise<ListingWithPhotos | null> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("listings")
    .select(LISTING_COLUMNS)
    .eq("id", id)
    .eq("seller_id", sellerId)
    .maybeSingle();

  if (error) {
    throw new Error("Could not load that listing.");
  }

  if (!data) {
    return null;
  }

  const listing = asListing(data as Listing);
  if (!listing) {
    return null;
  }

  const [withPhotos] = await attachPhotos([listing]);
  return withPhotos ?? null;
}
