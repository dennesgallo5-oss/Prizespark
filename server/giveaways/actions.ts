"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  isListingPhotoType,
  MAX_GIVEAWAY_PHOTO_BYTES,
  MAX_GIVEAWAY_PHOTOS,
  type FormState,
  type ListingPhotoType,
} from "@/lib/types";
import { isMissingSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/server/auth/session";
import {
  isUuid,
  parseUtcDateTimeLocal,
  readString,
  validateCancellationRules,
  validateEligibility,
  validateGiveawayIntent,
  validateListingTitle,
  validateMaxEntries,
  validatePrizeDescription,
  validateWinnerCount,
} from "@/server/validation";

const NOT_CONNECTED =
  "This preview is not connected to a database yet. Add the Supabase settings from .env.example and restart the site.";

const PHOTO_EXTENSION: Record<ListingPhotoType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

function friendlyGiveawayError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("published giveaway rules cannot be changed") || lower.includes("rules cannot be changed")) {
    return "Those rules are locked. Publishing froze the prize, dates, eligibility, entry limit, and draw.";
  }
  if (lower.includes("only a verified brand can publish")) {
    return "Only a verified brand can publish a sponsored giveaway.";
  }
  if (lower.includes("only a verified seller can publish")) {
    return "Only a verified seller can publish a giveaway.";
  }
  if (lower.includes("sponsor label cannot be changed")) {
    return "The Sponsored by label cannot be removed.";
  }
  if (lower.includes("only a verified brand can sponsor") || lower.includes("only sponsor a giveaway it hosts")) {
    return "A brand can only sponsor a giveaway it hosts itself.";
  }
  if (lower.includes("only a verified brand")) {
    return "Only a verified brand can manage a sponsored giveaway.";
  }
  if (lower.includes("only a verified seller") || lower.includes("verified host") || lower.includes("verified seller can")) {
    return "Only a verified seller can manage giveaways.";
  }
  if (lower.includes("own giveaway") || lower.includes("giveaway host")) {
    return "You can only change your own giveaway.";
  }
  if (lower.includes("hosts cannot enter")) {
    return "Hosts cannot enter their own giveaway.";
  }
  if (lower.includes("already have an entry")) {
    return "You already have an entry in this giveaway.";
  }
  if (lower.includes("not open yet")) {
    return "Entries are not open yet.";
  }
  if (lower.includes("entries are closed")) {
    return "Entries are closed.";
  }
  if (lower.includes("entry limit")) {
    return "This giveaway has reached its entry limit.";
  }
  if (lower.includes("not open for entries")) {
    return "This giveaway is not open for entries.";
  }
  if (lower.includes("only after the end")) {
    return "The draw can run only after the end time.";
  }
  if (lower.includes("only once")) {
    return "The draw has already run.";
  }
  if (lower.includes("only a published giveaway can be cancelled")) {
    return "Only a published giveaway can be cancelled, and only before the draw.";
  }
  if (lower.includes("only the host or an administrator")) {
    return "Only the host or an administrator can cancel this giveaway.";
  }
  if (lower.includes("reason is required")) {
    return "Enter a reason.";
  }
  if (lower.includes("photos cannot be changed") || lower.includes("after publish")) {
    return "Prize photos cannot be changed after the giveaway is published.";
  }
  if (lower.includes("at most 4")) {
    return "A giveaway can have up to 4 photos.";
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
  if (lower.includes("sign in")) {
    return "Sign in again to continue.";
  }
  return "That could not be saved.";
}

function revalidateGiveaway(id: string) {
  revalidatePath("/giveaways");
  revalidatePath(`/giveaways/${id}`);
  revalidatePath(`/giveaways/${id}/edit`);
  revalidatePath("/host");
  revalidatePath("/entries");
  revalidatePath("/brands");
  revalidatePath("/admin/brands");
  revalidatePath("/admin/giveaways");
  revalidatePath(`/admin/giveaways/${id}`);
}

export async function saveGiveaway(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const giveawayId = readString(formData.get("giveawayId"));
  const title = readString(formData.get("title"));
  const prizeDescription = readString(formData.get("prizeDescription"));
  const eligibility = readString(formData.get("eligibility"));
  const cancellationRules = readString(formData.get("cancellationRules"));
  const startsAt = parseUtcDateTimeLocal(readString(formData.get("startsAt")));
  const endsAt = parseUtcDateTimeLocal(readString(formData.get("endsAt")));
  const winnerCount = validateWinnerCount(readString(formData.get("winnerCount")));
  const maxEntries =
    winnerCount === null
      ? "invalid"
      : validateMaxEntries(readString(formData.get("maxEntries")), winnerCount);
  const intent = validateGiveawayIntent(readString(formData.get("intent")));

  const fieldErrors = {
    title: validateListingTitle(title) ?? undefined,
    prizeDescription: validatePrizeDescription(prizeDescription) ?? undefined,
    eligibility: validateEligibility(eligibility) ?? undefined,
    cancellationRules: validateCancellationRules(cancellationRules) ?? undefined,
    startsAt: startsAt ? undefined : "Enter a start date and time in UTC.",
    endsAt: endsAt ? undefined : "Enter an end date and time in UTC.",
    winnerCount: winnerCount === null ? "Enter 1 to 100 winners." : undefined,
    maxEntries:
      maxEntries === "invalid"
        ? "Leave this blank for no limit, or enter a whole number at least as large as the winner count."
        : undefined,
    window:
      startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()
        ? "The end must be after the start."
        : undefined,
  };

  if (!intent) {
    return { error: "Choose save draft or publish.", fieldErrors };
  }
  if (
    fieldErrors.title ||
    fieldErrors.prizeDescription ||
    fieldErrors.eligibility ||
    fieldErrors.cancellationRules ||
    fieldErrors.startsAt ||
    fieldErrors.endsAt ||
    fieldErrors.winnerCount ||
    fieldErrors.maxEntries ||
    fieldErrors.window ||
    !startsAt ||
    !endsAt ||
    winnerCount === null ||
    maxEntries === "invalid"
  ) {
    return {
      fieldErrors,
      error: fieldErrors.window,
    };
  }
  if (giveawayId && !isUuid(giveawayId)) {
    return { error: "That giveaway could not be found." };
  }

  const payload = {
    title,
    prize_description: prizeDescription,
    eligibility_text: eligibility,
    cancellation_rules: cancellationRules,
    starts_at: startsAt,
    ends_at: endsAt,
    max_entries: maxEntries,
    winner_count: winnerCount,
  };

  let savedId = giveawayId;
  let publishError: string | null = null;

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in again to save this giveaway." };
    }
    if (session.profile?.role !== "seller" && session.profile?.role !== "brand") {
      return { error: "Only a verified seller or a verified brand can save a giveaway." };
    }

    const supabase = await createClient();

    if (giveawayId) {
      const updated = await supabase
        .from("giveaways")
        .update(payload)
        .eq("id", giveawayId)
        .eq("host_id", session.userId)
        .select("id");

      if (updated.error) {
        return { error: friendlyGiveawayError(updated.error.message) };
      }
      if (!updated.data || updated.data.length === 0) {
        return { error: "That giveaway could not be saved." };
      }
    } else {
      const inserted = await supabase
        .from("giveaways")
        .insert({ ...payload, host_id: session.userId })
        .select("id")
        .single();

      if (inserted.error || !inserted.data) {
        return { error: friendlyGiveawayError(inserted.error?.message ?? "insert failed") };
      }
      savedId = inserted.data.id;
    }

    if (intent === "publish" && savedId) {
      const published = await supabase.rpc("publish_giveaway", { p_giveaway_id: savedId });
      if (published.error) {
        publishError = friendlyGiveawayError(published.error.message);
      }
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  if (!savedId) {
    return { error: "That giveaway could not be saved." };
  }

  revalidateGiveaway(savedId);

  if (!giveawayId) {
    redirect(`/giveaways/${savedId}/edit`);
  }

  if (publishError) {
    return { error: publishError };
  }
  if (intent === "publish") {
    return { message: "Giveaway published. The rules are now locked, and the seed fingerprint is public." };
  }
  return { message: "Draft saved." };
}

export async function addGiveawayPhoto(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const giveawayId = readString(formData.get("giveawayId"));
  const photo = formData.get("photo");

  if (!isUuid(giveawayId)) {
    return { error: "That giveaway could not be found." };
  }
  if (!(photo instanceof File) || photo.size === 0) {
    return { error: "Choose a photo." };
  }
  if (!isListingPhotoType(photo.type)) {
    return { error: "Use a JPEG, PNG, WEBP, or GIF." };
  }
  if (photo.size > MAX_GIVEAWAY_PHOTO_BYTES) {
    return { error: "Photos must be 5 MB or smaller." };
  }

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in again to add a photo." };
    }
    if (session.profile?.role !== "seller" && session.profile?.role !== "brand") {
      return { error: "Only a verified seller or a verified brand can add photos." };
    }

    const supabase = await createClient();
    const giveaway = await supabase
      .from("giveaways")
      .select("id, status")
      .eq("id", giveawayId)
      .eq("host_id", session.userId)
      .maybeSingle();

    if (giveaway.error || !giveaway.data) {
      return { error: "That giveaway could not be found." };
    }
    if (giveaway.data.status !== "draft") {
      return { error: "Prize photos cannot be changed after the giveaway is published." };
    }

    const existing = await supabase.from("giveaway_photos").select("id").eq("giveaway_id", giveawayId);
    if (existing.error) {
      return { error: "The photo could not be saved." };
    }
    if ((existing.data ?? []).length >= MAX_GIVEAWAY_PHOTOS) {
      return { error: "A giveaway can have up to 4 photos." };
    }

    const path = `${session.userId}/${giveawayId}/${randomUUID()}.${PHOTO_EXTENSION[photo.type]}`;
    const bytes = new Uint8Array(await photo.arrayBuffer());
    const uploaded = await supabase.storage.from("giveaway-photos").upload(path, bytes, {
      contentType: photo.type,
      upsert: false,
    });

    if (uploaded.error) {
      return { error: friendlyGiveawayError(uploaded.error.message) };
    }

    const inserted = await supabase.from("giveaway_photos").insert({
      giveaway_id: giveawayId,
      storage_path: path,
      content_type: photo.type,
      byte_size: photo.size,
    });

    if (inserted.error) {
      await supabase.storage.from("giveaway-photos").remove([path]);
      return { error: friendlyGiveawayError(inserted.error.message) };
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidateGiveaway(giveawayId);
  return { message: "Photo added." };
}

export async function removeGiveawayPhoto(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const photoId = readString(formData.get("photoId"));
  const giveawayId = readString(formData.get("giveawayId"));

  if (!isUuid(photoId) || !isUuid(giveawayId)) {
    return { error: "That photo could not be removed." };
  }

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in again to remove a photo." };
    }
    if (session.profile?.role !== "seller" && session.profile?.role !== "brand") {
      return { error: "Only a verified seller or a verified brand can remove photos." };
    }

    const supabase = await createClient();
    const giveaway = await supabase
      .from("giveaways")
      .select("id, status")
      .eq("id", giveawayId)
      .eq("host_id", session.userId)
      .maybeSingle();

    if (giveaway.error || !giveaway.data || giveaway.data.status !== "draft") {
      return { error: "Prize photos cannot be changed after the giveaway is published." };
    }

    const photo = await supabase
      .from("giveaway_photos")
      .select("id, storage_path")
      .eq("id", photoId)
      .eq("giveaway_id", giveawayId)
      .maybeSingle();

    if (photo.error || !photo.data) {
      return { error: "That photo could not be removed." };
    }

    const removed = await supabase.from("giveaway_photos").delete().eq("id", photoId).eq("giveaway_id", giveawayId);
    if (removed.error) {
      return { error: friendlyGiveawayError(removed.error.message) };
    }

    await supabase.storage.from("giveaway-photos").remove([photo.data.storage_path]);
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidateGiveaway(giveawayId);
  return { message: "Photo removed." };
}

export async function enterGiveaway(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const giveawayId = readString(formData.get("giveawayId"));
  if (!isUuid(giveawayId)) {
    return { error: "That giveaway could not be found." };
  }

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in to enter this giveaway." };
    }

    const supabase = await createClient();
    const { error } = await supabase.rpc("enter_giveaway", { p_giveaway_id: giveawayId });
    if (error) {
      return { error: friendlyGiveawayError(error.message) };
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidateGiveaway(giveawayId);
  return { message: "You have one entry. It is free, and it is in the activity log." };
}

export async function runGiveawayDraw(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const giveawayId = readString(formData.get("giveawayId"));
  if (!isUuid(giveawayId)) {
    return { error: "That giveaway could not be found." };
  }

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in to run the draw." };
    }

    const supabase = await createClient();
    const { error } = await supabase.rpc("draw_giveaway", { p_giveaway_id: giveawayId });
    if (error) {
      return { error: friendlyGiveawayError(error.message) };
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidateGiveaway(giveawayId);
  return {
    message: "The draw is finished. The seed is now public, and the winners were computed from it. You did not choose them.",
  };
}

export async function cancelGiveaway(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const giveawayId = readString(formData.get("giveawayId"));
  const reason = readString(formData.get("reason"));

  if (!isUuid(giveawayId)) {
    return { error: "That giveaway could not be found." };
  }
  if (!reason) {
    return { fieldErrors: { reason: "Enter a reason." } };
  }
  if (reason.length > 500) {
    return { fieldErrors: { reason: "Use 500 characters or fewer." } };
  }

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in to cancel this giveaway." };
    }
    const role = session.profile?.role;
    if (role !== "seller" && role !== "brand" && role !== "admin") {
      return { error: "Only the host or an administrator can cancel this giveaway." };
    }

    const supabase = await createClient();
    const { error } = await supabase.rpc("cancel_giveaway", {
      p_giveaway_id: giveawayId,
      p_reason: reason,
    });
    if (error) {
      return { error: friendlyGiveawayError(error.message) };
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidateGiveaway(giveawayId);
  revalidatePath("/admin");
  return { message: "Giveaway cancelled. The reason is in the activity log. Entries were kept." };
}
