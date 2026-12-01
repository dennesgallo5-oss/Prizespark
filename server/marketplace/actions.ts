"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isMissingSupabaseEnv } from "@/lib/supabase/env";
import { getSessionProfile } from "@/server/auth/session";
import {
  isUuid,
  readString,
  validateApplicationDescription,
  validateBusinessName,
  validateContactInfo,
  validateDecisionReason,
  validateListingCategory,
  validateListingCondition,
  validateListingDescription,
  validateListingIntent,
  validateListingTitle,
} from "@/server/validation";
import {
  isListingPhotoType,
  MAX_LISTING_PHOTO_BYTES,
  MAX_LISTING_PHOTOS,
  type FormState,
  type ListingPhotoType,
} from "@/lib/types";

const NOT_CONNECTED =
  "This preview is not connected to a database yet. Add the Supabase settings from .env.example and restart the site.";

const PHOTO_EXTENSION: Record<ListingPhotoType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

function friendlyMarketplaceError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("own application") || lower.includes("review your own")) {
    return "You cannot review your own application.";
  }
  if (lower.includes("only an admin")) {
    return "Only an administrator can review applications.";
  }
  if (lower.includes("administrator account")) {
    return "An administrator account is not approved through this queue.";
  }
  if (lower.includes("reason is required")) {
    return "Enter a reason.";
  }
  if (lower.includes("only a pending")) {
    return "That application is no longer waiting for review.";
  }
  if (lower.includes("application not found")) {
    return "That application could not be found.";
  }
  if (lower.includes("more information was requested")) {
    return "You can update this application only after an administrator asks for more information.";
  }
  if (lower.includes("already") || lower.includes("duplicate") || lower.includes("unique")) {
    return "You already have an application.";
  }
  if (lower.includes("only a buyer")) {
    return "Only a buyer can apply to sell.";
  }
  if (lower.includes("open auction cannot be unpublished")) {
    return "This listing has an open auction, so it cannot be taken down yet.";
  }
  if (lower.includes("only a verified seller can publish")) {
    return "Only a verified seller can publish a listing.";
  }
  if (lower.includes("only a verified seller") || lower.includes("verified seller can")) {
    return "Only a verified seller can change listings.";
  }
  if (lower.includes("own listings") || lower.includes("listing owner")) {
    return "You can only change your own listings.";
  }
  if (lower.includes("at most 4")) {
    return "A listing can have up to 4 photos.";
  }
  if (
    lower.includes("5 mb") ||
    lower.includes("5 mib") ||
    lower.includes("file size") ||
    lower.includes("too large") ||
    lower.includes("maximum allowed size") ||
    lower.includes("exceeded")
  ) {
    return "Photos must be 5 MB or smaller.";
  }
  if (
    lower.includes("mime") ||
    lower.includes("file type") ||
    lower.includes("content type") ||
    lower.includes("not supported")
  ) {
    return "Use a JPEG, PNG, WEBP, or GIF.";
  }
  return "That could not be saved.";
}

export async function saveSellerApplication(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const businessName = readString(formData.get("businessName"));
  const contactInfo = readString(formData.get("contactInfo"));
  const description = readString(formData.get("description"));
  const fieldErrors = {
    businessName: validateBusinessName(businessName) ?? undefined,
    contactInfo: validateContactInfo(contactInfo) ?? undefined,
    description: validateApplicationDescription(description) ?? undefined,
  };

  if (fieldErrors.businessName || fieldErrors.contactInfo || fieldErrors.description) {
    return { fieldErrors };
  }

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in again to apply." };
    }
    if (session.profile?.role !== "buyer") {
      return { error: "Only a buyer can apply to sell." };
    }

    const supabase = await createClient();
    const existing = await supabase
      .from("seller_applications")
      .select("id, status")
      .eq("user_id", session.userId)
      .maybeSingle();

    if (existing.error) {
      return { error: "The application could not be saved." };
    }

    if (!existing.data) {
      const inserted = await supabase.from("seller_applications").insert({
        user_id: session.userId,
        business_name: businessName,
        contact_info: contactInfo,
        description,
      });
      if (inserted.error) {
        return { error: friendlyMarketplaceError(inserted.error.message) };
      }
    } else if (existing.data.status === "more_info") {
      const updated = await supabase
        .from("seller_applications")
        .update({
          business_name: businessName,
          contact_info: contactInfo,
          description,
          status: "pending",
        })
        .eq("id", existing.data.id)
        .eq("user_id", session.userId);
      if (updated.error) {
        return { error: friendlyMarketplaceError(updated.error.message) };
      }
    } else {
      return { error: "You already have an application." };
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidatePath("/sell/apply");
  revalidatePath("/admin/applications");
  return { message: "Application submitted. An administrator will review it." };
}

export async function decideSellerApplication(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const applicationId = readString(formData.get("applicationId"));
  const decision = readString(formData.get("decision"));
  const reason = readString(formData.get("reason"));

  if (!isUuid(applicationId) || !["approved", "rejected", "more_info"].includes(decision)) {
    return { error: "Choose approve, reject, or ask for more information." };
  }

  if (decision !== "approved") {
    const reasonError = validateDecisionReason(reason);
    if (reasonError) {
      return { fieldErrors: { reason: reasonError } };
    }
  } else if (reason.length > 500) {
    return { fieldErrors: { reason: "Use 500 characters or fewer." } };
  }

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in again to review applications." };
    }
    if (session.profile?.role !== "admin") {
      return { error: "Only an administrator can review applications." };
    }

    const supabase = await createClient();
    const { error } = await supabase.rpc("decide_seller_application", {
      application_id: applicationId,
      decision,
      reason,
    });

    if (error) {
      return { error: friendlyMarketplaceError(error.message) };
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidatePath("/admin/applications");
  revalidatePath("/admin");
  revalidatePath("/sell/apply");
  revalidatePath("/account");

  if (decision === "approved") {
    return { message: "Application approved. That person can now publish listings." };
  }
  if (decision === "rejected") {
    return { message: "Application rejected." };
  }
  return { message: "More information requested." };
}

export async function saveListing(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const listingId = readString(formData.get("listingId"));
  const title = readString(formData.get("title"));
  const description = readString(formData.get("description"));
  const category = validateListingCategory(readString(formData.get("category")));
  const condition = validateListingCondition(readString(formData.get("condition")));
  const intent = validateListingIntent(readString(formData.get("intent")));
  const fieldErrors = {
    title: validateListingTitle(title) ?? undefined,
    description: validateListingDescription(description) ?? undefined,
    category: category ? undefined : "Choose a category.",
    condition: condition ? undefined : "Choose a condition.",
  };

  if (!intent) {
    return { error: "Choose save draft, publish, or unpublish.", fieldErrors };
  }
  if (fieldErrors.title || fieldErrors.description || fieldErrors.category || fieldErrors.condition) {
    return { fieldErrors };
  }
  if (listingId && !isUuid(listingId)) {
    return { error: "That listing could not be found." };
  }

  const status = intent === "publish" ? "published" : "draft";
  let createdId: string | null = null;

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in again to save this listing." };
    }
    if (session.profile?.role !== "seller") {
      return { error: "Only a verified seller can save a listing." };
    }

    const supabase = await createClient();
    const payload = {
      title,
      description,
      category,
      condition,
      status,
    };

    if (listingId) {
      const updated = await supabase
        .from("listings")
        .update(payload)
        .eq("id", listingId)
        .eq("seller_id", session.userId)
        .select("id");

      if (updated.error) {
        return { error: friendlyMarketplaceError(updated.error.message) };
      }
      if (!updated.data || updated.data.length === 0) {
        return { error: "That listing could not be saved." };
      }
    } else {
      const inserted = await supabase
        .from("listings")
        .insert({ ...payload, seller_id: session.userId })
        .select("id")
        .single();

      if (inserted.error || !inserted.data) {
        return { error: friendlyMarketplaceError(inserted.error?.message ?? "insert failed") };
      }
      createdId = inserted.data.id;
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidatePath("/sell");
  revalidatePath("/listings");

  if (createdId) {
    revalidatePath(`/sell/listings/${createdId}`);
    revalidatePath(`/listings/${createdId}`);
    redirect(`/sell/listings/${createdId}`);
  }

  revalidatePath(`/sell/listings/${listingId}`);
  revalidatePath(`/listings/${listingId}`);

  if (intent === "publish") {
    return { message: "Listing published. Visitors can see it." };
  }
  if (intent === "unpublish") {
    return { message: "Listing unpublished. It is a draft again." };
  }
  return { message: "Draft saved." };
}

export async function addListingPhoto(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const listingId = readString(formData.get("listingId"));
  const photo = formData.get("photo");

  if (!isUuid(listingId)) {
    return { error: "That listing could not be found." };
  }
  if (!(photo instanceof File) || photo.size === 0) {
    return { error: "Choose a photo." };
  }
  if (!isListingPhotoType(photo.type)) {
    return { error: "Use a JPEG, PNG, WEBP, or GIF." };
  }
  if (photo.size > MAX_LISTING_PHOTO_BYTES) {
    return { error: "Photos must be 5 MB or smaller." };
  }

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in again to add a photo." };
    }
    if (session.profile?.role !== "seller") {
      return { error: "Only a verified seller can add photos." };
    }

    const supabase = await createClient();
    const listing = await supabase
      .from("listings")
      .select("id")
      .eq("id", listingId)
      .eq("seller_id", session.userId)
      .maybeSingle();

    if (listing.error || !listing.data) {
      return { error: "That listing could not be found." };
    }

    const existing = await supabase
      .from("listing_photos")
      .select("id")
      .eq("listing_id", listingId);

    if (existing.error) {
      return { error: "The photo could not be saved." };
    }
    if ((existing.data ?? []).length >= MAX_LISTING_PHOTOS) {
      return { error: "A listing can have up to 4 photos." };
    }

    const path = `${session.userId}/${listingId}/${randomUUID()}.${PHOTO_EXTENSION[photo.type]}`;
    const bytes = new Uint8Array(await photo.arrayBuffer());
    const uploaded = await supabase.storage.from("listing-photos").upload(path, bytes, {
      contentType: photo.type,
      upsert: false,
    });

    if (uploaded.error) {
      return { error: friendlyMarketplaceError(uploaded.error.message) };
    }

    const inserted = await supabase.from("listing_photos").insert({
      listing_id: listingId,
      storage_path: path,
      content_type: photo.type,
      byte_size: photo.size,
    });

    if (inserted.error) {
      await supabase.storage.from("listing-photos").remove([path]);
      return { error: friendlyMarketplaceError(inserted.error.message) };
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidatePath(`/sell/listings/${listingId}`);
  revalidatePath(`/listings/${listingId}`);
  revalidatePath("/listings");
  revalidatePath("/sell");
  return { message: "Photo added." };
}

export async function removeListingPhoto(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const photoId = readString(formData.get("photoId"));
  const listingId = readString(formData.get("listingId"));

  if (!isUuid(photoId) || !isUuid(listingId)) {
    return { error: "That photo could not be removed." };
  }

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in again to remove a photo." };
    }
    if (session.profile?.role !== "seller") {
      return { error: "Only a verified seller can remove photos." };
    }

    const supabase = await createClient();
    const listing = await supabase
      .from("listings")
      .select("id")
      .eq("id", listingId)
      .eq("seller_id", session.userId)
      .maybeSingle();

    if (listing.error || !listing.data) {
      return { error: "That photo could not be removed." };
    }

    const photo = await supabase
      .from("listing_photos")
      .select("id, storage_path")
      .eq("id", photoId)
      .eq("listing_id", listingId)
      .maybeSingle();

    if (photo.error || !photo.data) {
      return { error: "That photo could not be removed." };
    }

    const removed = await supabase
      .from("listing_photos")
      .delete()
      .eq("id", photoId)
      .eq("listing_id", listingId);

    if (removed.error) {
      return { error: "That photo could not be removed." };
    }

    await supabase.storage.from("listing-photos").remove([photo.data.storage_path]);
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidatePath(`/sell/listings/${listingId}`);
  revalidatePath(`/listings/${listingId}`);
  revalidatePath("/listings");
  revalidatePath("/sell");
  return { message: "Photo removed." };
}
