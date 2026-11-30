import {
  isGiveawayStatus,
  type DrawProof,
  type DrawWinnerProof,
  type Giveaway,
  type GiveawayStatus,
} from "@/lib/types";

export type GiveawayPhase = "draft" | "scheduled" | "open" | "ended" | "drawn" | "cancelled";

export function giveawayPhase(
  giveaway: { status: string; starts_at: string; ends_at: string },
  now = Date.now(),
): GiveawayPhase {
  if (giveaway.status === "cancelled") {
    return "cancelled";
  }
  if (giveaway.status === "drawn") {
    return "drawn";
  }
  if (giveaway.status === "draft") {
    return "draft";
  }
  const start = new Date(giveaway.starts_at).getTime();
  const end = new Date(giveaway.ends_at).getTime();
  if (now < start) {
    return "scheduled";
  }
  if (now >= end) {
    return "ended";
  }
  return "open";
}

export function formatUtc(iso: string): string {
  return new Date(iso)
    .toISOString()
    .replace("T", " ")
    .replace(".000Z", " UTC")
    .replace(/\.\d+Z$/, " UTC");
}

export function toUtcDateTimeLocal(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

export function formatEntryLimit(maxEntries: number | null): string {
  if (maxEntries === null) {
    return "No maximum";
  }
  return String(maxEntries);
}

function asWinner(value: unknown): DrawWinnerProof | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const row = value as Record<string, unknown>;
  if (
    typeof row.place !== "number" ||
    typeof row.entry_id !== "string" ||
    typeof row.entry_index !== "number" ||
    typeof row.display_name !== "string"
  ) {
    return null;
  }
  return {
    place: row.place,
    entry_id: row.entry_id,
    entry_index: row.entry_index,
    display_name: row.display_name,
  };
}

export function asDrawProof(value: unknown): DrawProof | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const row = value as Record<string, unknown>;
  if (typeof row.version !== "string" || !Array.isArray(row.entry_ids) || !Array.isArray(row.winners)) {
    return null;
  }
  if (!row.entry_ids.every((id) => typeof id === "string")) {
    return null;
  }
  const winners = row.winners.map(asWinner);
  if (winners.some((winner) => winner === null)) {
    return null;
  }
  return {
    version: row.version,
    entry_ids: row.entry_ids as string[],
    winners: winners as DrawWinnerProof[],
  };
}

export function asGiveaway(row: Giveaway): Giveaway | null {
  if (!isGiveawayStatus(row.status) || row.selection_method !== "random_draw") {
    return null;
  }
  return {
    ...row,
    max_entries: row.max_entries === null ? null : Number(row.max_entries),
    winner_count: Number(row.winner_count),
    draw_proof: row.draw_proof ? asDrawProof(row.draw_proof) : null,
  };
}

export function isGiveawayStatusValue(value: string): value is GiveawayStatus {
  return isGiveawayStatus(value);
}
