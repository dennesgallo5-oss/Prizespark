import { commitmentForSeed, drawWinners } from "../lib/draw-algorithm.mjs";

const args = readArgs(process.argv.slice(2));

if (!args.seed || !args.entries) {
  console.error(
    "Usage: node scripts/verify-draw.mjs --seed <64 hex> --entries <id,id,...> --winner-count <n> [--commitment <64 hex>] [--winners <id,id,...>]",
  );
  process.exit(1);
}

const entryIds = args.entries.split(",").filter((id) => id.length > 0);
const winnerCount = Number(args["winner-count"] ?? "1");
const winners = drawWinners(args.seed, entryIds, winnerCount);
const commitment = commitmentForSeed(args.seed);

console.log(`Commitment: ${commitment}`);
for (const winner of winners) {
  console.log(
    `Place ${winner.place}: entry ${winner.entry_id} (index ${winner.entry_index})`,
  );
}

let failed = false;

if (args.commitment && args.commitment !== commitment) {
  console.error("The commitment does not match this seed.");
  failed = true;
}

if (args.winners) {
  const expected = args.winners.split(",").filter((id) => id.length > 0);
  const actual = winners.map((winner) => winner.entry_id);
  if (expected.join(",") !== actual.join(",")) {
    console.error(`Winners do not match. Expected ${expected.join(",")} but computed ${actual.join(",")}.`);
    failed = true;
  }
}

if (failed) {
  process.exit(1);
}

console.log("Draw check passed.");

function readArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) {
      continue;
    }
    const key = token.slice(2);
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      result[key] = "";
      continue;
    }
    result[key] = value;
    index += 1;
  }
  return result;
}
