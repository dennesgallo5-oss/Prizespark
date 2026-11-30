import "server-only";

import {
  isListingCategory,
  isListingCondition,
  isUserRole,
  type ListingCategory,
  type ListingCondition,
  type UserRole,
} from "@/lib/types";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function readString(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value.trim() : "";
}

export function validateEmail(email: string): string | null {
  if (!email) {
    return "Enter an email address.";
  }
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return "Enter a valid email address.";
  }
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) {
    return "Enter a password.";
  }
  if (password.length < 8) {
    return "Use at least 8 characters.";
  }
  if (password.length > 72) {
    return "Use 72 characters or fewer.";
  }
  return null;
}

export function validateDisplayName(name: string): string | null {
  if (!name) {
    return "Enter a name.";
  }
  if (name.length > 80) {
    return "Use 80 characters or fewer.";
  }
  if ([...name].some((char) => {
    const code = char.charCodeAt(0);
    return code < 32 || code === 127;
  })) {
    return "Name cannot include control characters.";
  }
  return null;
}

export function validateRole(value: string): UserRole | null {
  return isUserRole(value) ? value : null;
}

function hasDisallowedControls(value: string, allowNewlines: boolean): boolean {
  return [...value].some((char) => {
    const code = char.charCodeAt(0);
    if (code === 9 || code === 10 || code === 13) {
      return !allowNewlines;
    }
    return code < 32 || code === 127;
  });
}

function validateBoundedText(
  value: string,
  emptyMessage: string,
  max: number,
  allowNewlines: boolean,
): string | null {
  if (!value) {
    return emptyMessage;
  }
  if (value.length > max) {
    return `Use ${max} characters or fewer.`;
  }
  if (hasDisallowedControls(value, allowNewlines)) {
    return "Remove control characters.";
  }
  return null;
}

export function validateBusinessName(value: string): string | null {
  return validateBoundedText(value, "Enter a business name.", 120, false);
}

export function validateContactInfo(value: string): string | null {
  return validateBoundedText(value, "Enter contact information.", 200, false);
}

export function validateApplicationDescription(value: string): string | null {
  return validateBoundedText(value, "Enter a short description.", 1000, true);
}

export function validateDecisionReason(value: string): string | null {
  return validateBoundedText(value, "Enter a reason.", 500, true);
}

export function validateListingTitle(value: string): string | null {
  return validateBoundedText(value, "Enter a title.", 120, false);
}

export function validateListingDescription(value: string): string | null {
  return validateBoundedText(value, "Enter a description.", 4000, true);
}

export function validateListingCategory(value: string): ListingCategory | null {
  return isListingCategory(value) ? value : null;
}

export function validateListingCondition(value: string): ListingCondition | null {
  return isListingCondition(value) ? value : null;
}

export function validateListingIntent(value: string): "draft" | "publish" | "unpublish" | null {
  if (value === "draft" || value === "publish" || value === "unpublish") {
    return value;
  }
  return null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function safeNextPath(value: FormDataEntryValue | null): string | null {
  if (typeof value !== "string") {
    return null;
  }
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return null;
  }
  return value;
}
