"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { isListingPhotoType, MAX_LISTING_PHOTO_BYTES, type FormState, type ListingPhotoType } from "@/lib/types";
import { isMissingSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/server/auth/session";
import {
  isUuid,
  readString,
  validateCompanyName,
  validateDecisionReason,
  validateWebsite,
} from "@/server/validation";

const NOT_CONNECTED =
  "This preview is not connected to a database yet. Add the Supabase settings from .env.example and restart the site.";

const PHOTO_EXTENSION: Record<ListingPhotoType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

function friendlyBrandError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("own application") || lower.includes("review your own")) {
    return "You cannot review your own application.";
  }
  if (lower.includes("only an admin")) {
    return "Only an administrator can do that.";
  }
  if (lower.includes("only a buyer can be approved")) {
    return "Only a buyer can be approved as a brand. A seller or administrator needs a separate account.";
  }
  if (lower.includes("logo is required")) {
    return "A logo is required before this brand can be approved.";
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
    return "You already have a brand application.";
  }
  if (lower.includes("only a buyer")) {
    return "Only a buyer can apply as a brand.";
  }
  if (lower.includes("not a brand")) {
    return "That account is not a brand.";
  }
  if (
    lower.includes("5 mb") ||
    lower.includes("5 mib") ||
    lower.includes("file size") ||
    lower.includes("too large") ||
    lower.includes("maximum allowed size") ||
    lower.includes("exceeded")
  ) {
    return "The logo must be 5 MB or smaller.";
  }
  if (
    lower.includes("mime") ||
    lower.includes("file type") ||
    lower.includes("content type") ||
    lower.includes("not supported") ||
    lower.includes("jpeg")
  ) {
    return "Use a JPEG, PNG, WEBP, or GIF logo.";
  }
  return "That could not be saved.";
}

function revalidateBrandPaths() {
  revalidatePath("/brand/apply");
  revalidatePath("/brand");
  revalidatePath("/brands");
  revalidatePath("/admin");
  revalidatePath("/admin/applications");
  revalidatePath("/admin/brands");
  revalidatePath("/giveaways");
}

function readLogo(formData: FormData): { file: File } | { error: string } | { file: null } {
  const logo = formData.get("logo");
  if (!(logo instanceof File) || logo.size === 0) {
    return { file: null };
  }
  if (!isListingPhotoType(logo.type)) {
    return { error: "Use a JPEG, PNG, WEBP, or GIF logo." };
  }
  if (logo.size > MAX_LISTING_PHOTO_BYTES) {
    return { error: "The logo must be 5 MB or smaller." };
  }
  return { file: logo };
}

async function storeLogo(
  applicationId: string,
  userId: string,
  file: File,
): Promise<string | null> {
  const supabase = await createClient();
  const path = `${userId}/${applicationId}/${randomUUID()}.${PHOTO_EXTENSION[file.type as ListingPhotoType]}`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const uploaded = await supabase.storage.from("brand-logos").upload(path, bytes, {
    contentType: file.type,
    upsert: false,
  });
  if (uploaded.error) {
    return friendlyBrandError(uploaded.error.message);
  }

  const attached = await supabase.rpc("attach_brand_application_logo", {
    p_application_id: applicationId,
    p_storage_path: path,
    p_content_type: file.type,
    p_byte_size: file.size,
  });
  if (attached.error) {
    await supabase.storage.from("brand-logos").remove([path]);
    return friendlyBrandError(attached.error.message);
  }
  return null;
}

export async function saveBrandApplication(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const companyName = readString(formData.get("companyName"));
  const website = readString(formData.get("website"));
  const fieldErrors = {
    companyName: validateCompanyName(companyName) ?? undefined,
    website: validateWebsite(website) ?? undefined,
  };
  if (fieldErrors.companyName || fieldErrors.website) {
    return { fieldErrors };
  }

  const logo = readLogo(formData);
  if ("error" in logo) {
    return { fieldErrors: { logo: logo.error } };
  }

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in again to apply." };
    }
    if (session.profile?.role !== "buyer") {
      return { error: "Only a buyer can apply as a brand." };
    }

    const supabase = await createClient();
    const existing = await supabase
      .from("brand_applications")
      .select("id, status, logo_path")
      .eq("user_id", session.userId)
      .maybeSingle();

    if (existing.error) {
      return { error: "The application could not be saved." };
    }

    if (!existing.data) {
      if (!logo.file) {
        return { fieldErrors: { logo: "Choose a logo. JPEG, PNG, WEBP, or GIF, up to 5 MB." } };
      }
      const inserted = await supabase
        .from("brand_applications")
        .insert({
          user_id: session.userId,
          company_name: companyName,
          website,
        })
        .select("id")
        .single();
      if (inserted.error || !inserted.data) {
        return { error: friendlyBrandError(inserted.error?.message ?? "insert failed") };
      }
      const logoError = await storeLogo(inserted.data.id, session.userId, logo.file);
      if (logoError) {
        return {
          error: `${logoError} The application is saved. Choose the logo again below.`,
        };
      }
    } else if (existing.data.status === "more_info") {
      if (logo.file) {
        const logoError = await storeLogo(existing.data.id, session.userId, logo.file);
        if (logoError) {
          return { error: logoError };
        }
      } else if (!existing.data.logo_path) {
        return { fieldErrors: { logo: "Choose a logo. JPEG, PNG, WEBP, or GIF, up to 5 MB." } };
      }
      const updated = await supabase
        .from("brand_applications")
        .update({
          company_name: companyName,
          website,
          status: "pending",
        })
        .eq("id", existing.data.id)
        .eq("user_id", session.userId);
      if (updated.error) {
        return { error: friendlyBrandError(updated.error.message) };
      }
    } else if (existing.data.status === "pending" && !existing.data.logo_path && logo.file) {
      const logoError = await storeLogo(existing.data.id, session.userId, logo.file);
      if (logoError) {
        return { error: logoError };
      }
    } else {
      return { error: "You already have a brand application." };
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidateBrandPaths();
  return { message: "Application submitted. An administrator will review it." };
}

export async function decideBrandApplication(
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
    const { error } = await supabase.rpc("decide_brand_application", {
      application_id: applicationId,
      decision,
      reason,
    });
    if (error) {
      return { error: friendlyBrandError(error.message) };
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidateBrandPaths();
  if (decision === "approved") {
    return { message: "Brand approved. That account can now publish sponsored giveaways." };
  }
  if (decision === "rejected") {
    return { message: "Brand application rejected." };
  }
  return { message: "More information requested." };
}

export async function removeBrandStatus(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const userId = readString(formData.get("userId"));
  if (!isUuid(userId)) {
    return { error: "That person could not be found." };
  }

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in again to update brand status." };
    }
    if (session.profile?.role !== "admin") {
      return { error: "Only an administrator can remove brand status." };
    }

    const supabase = await createClient();
    const { error } = await supabase.rpc("remove_brand_status", { target_user_id: userId });
    if (error) {
      return { error: friendlyBrandError(error.message) };
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidateBrandPaths();
  revalidatePath("/account");
  return { message: "Brand status removed. The change is in the activity log." };
}
