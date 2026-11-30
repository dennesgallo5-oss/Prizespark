import { createHash } from "node:crypto";

// prizespark-draw-v1
// This must match public.draw_offset and public.draw_giveaway in
// supabase/migrations/20251130200000_giveaways.sql.
//
// The seed is 64 lowercase hex characters (the text, not the raw bytes).
// The commitment is SHA-256 of that UTF-8 text, as lowercase hex.
// Entries stay in the order they were recorded. The message for each place is:
//   prizespark-draw-v1\n<seed>\n<place>\n<remaining ids joined by commas>
// The offset is the first 8 bytes of SHA-256(message), big-endian unsigned,
// modulo the number of ids still in the pool. Offset 0 is the first id.

export const DRAW_VERSION = "prizespark-draw-v1";

export function commitmentForSeed(seed) {
  assertSeed(seed);
  return createHash("sha256").update(seed, "utf8").digest("hex");
}

export function drawWinners(seed, entryIds, winnerCount) {
  assertSeed(seed);
  if (!Number.isInteger(winnerCount) || winnerCount < 1) {
    throw new Error("Winner count must be a positive integer.");
  }

  const ordered = entryIds.map((id) => {
    if (typeof id !== "string" || id !== id.toLowerCase()) {
      throw new Error("Entry ids must be lowercase strings.");
    }
    return id;
  });
  const pool = [...ordered];
  const winners = [];
  const count = Math.min(winnerCount, pool.length);

  for (let place = 1; place <= count; place += 1) {
    const message = `${DRAW_VERSION}\n${seed}\n${place}\n${pool.join(",")}`;
    const digest = createHash("sha256").update(message, "utf8").digest();
    let value = 0n;
    for (let byte = 0; byte < 8; byte += 1) {
      value = (value << 8n) + BigInt(digest[byte]);
    }
    const offset = Number(value % BigInt(pool.length));
    const entryId = pool[offset];
    winners.push({
      place,
      entry_id: entryId,
      entry_index: ordered.indexOf(entryId),
    });
    pool.splice(offset, 1);
  }

  return winners;
}

function assertSeed(seed) {
  if (typeof seed !== "string" || !/^[0-9a-f]{64}$/.test(seed)) {
    throw new Error("Seed must be 64 lowercase hex characters.");
  }
}
