import "server-only";

import { parseSimulatedMoney } from "@/lib/money";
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

export function validateCompanyName(value: string): string | null {
  return validateBoundedText(value, "Enter a company name.", 120, false);
}

const WEBSITE_PATTERN =
  /^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}(\/[a-z0-9._~:/?#\[\]@!$&'()*+,;=%-]*)?$/i;

export function validateWebsite(value: string): string | null {
  if (!value) {
    return "Enter a website.";
  }
  if (value.length > 200) {
    return "Use 200 characters or fewer.";
  }
  if (!WEBSITE_PATTERN.test(value)) {
    return "Enter a full https website, such as https://brand.example.test.";
  }
  return null;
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

export function validatePrizeDescription(value: string): string | null {
  return validateBoundedText(value, "Enter the prize description.", 4000, true);
}

export function validateEligibility(value: string): string | null {
  return validateBoundedText(value, "Enter who can enter.", 2000, true);
}

export function validateCancellationRules(value: string): string | null {
  return validateBoundedText(value, "Enter the cancellation rules.", 2000, true);
}

export function validateGiveawayIntent(value: string): "draft" | "publish" | null {
  if (value === "draft" || value === "publish") {
    return value;
  }
  return null;
}

const DATE_TIME_LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

export function parseUtcDateTimeLocal(value: string): string | null {
  const match = DATE_TIME_LOCAL.exec(value);
  if (!match) {
    return null;
  }

  const [, year, month, day, hour, minute] = match;
  const iso = `${year}-${month}-${day}T${hour}:${minute}:00.000Z`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() + 1 !== Number(month) ||
    date.getUTCDate() !== Number(day) ||
    date.getUTCHours() !== Number(hour) ||
    date.getUTCMinutes() !== Number(minute)
  ) {
    return null;
  }
  return iso;
}

function parseWholeNumber(value: string): number | null {
  if (!/^[0-9]+$/.test(value)) {
    return null;
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number)) {
    return null;
  }
  return number;
}

export function validateWinnerCount(value: string): number | null {
  const number = parseWholeNumber(value);
  if (number === null || number < 1 || number > 100) {
    return null;
  }
  return number;
}

export function validateAuctionMoney(value: string): number | null {
  return parseSimulatedMoney(value);
}

export function validateOptionalReserve(value: string, startingBidCents: number): number | null | "invalid" {
  if (!value) {
    return null;
  }
  const cents = parseSimulatedMoney(value);
  if (cents === null || cents < startingBidCents) {
    return "invalid";
  }
  return cents;
}

export function validateAuctionEnd(iso: string | null, now = Date.now()): string | null {
  if (!iso) {
    return "Enter an end date and time in UTC.";
  }
  const ends = new Date(iso).getTime();
  if (ends <= now + 2 * 60 * 1000) {
    return "The end time must be at least 2 minutes from now, in UTC.";
  }
  if (ends >= now + 366 * 24 * 60 * 60 * 1000) {
    return "The end time must be within a year.";
  }
  return null;
}

export function validateMaxEntries(value: string, winnerCount: number): number | null | "invalid" {
  if (!value) {
    return null;
  }
  const number = parseWholeNumber(value);
  if (number === null || number < 1 || number > 1_000_000 || number < winnerCount) {
    return "invalid";
  }
  return number;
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
